import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";
import ts from "typescript";
import { formatFindings, type Check } from "./check.ts";
import {
  exportIndex,
  exportingPackages,
  packageSpecifiers,
} from "./checks/exports.ts";
import {
  docsModules,
  filePathComment,
  importedPackages,
  isTsx,
  locate,
  syntaxErrors,
  typeCheck,
  type Diagnostic,
  type Module,
  type Part,
} from "./fences.ts";
import {
  ACADEMY_DIR,
  allPages,
  repoDocs,
  type Docs,
  type Finding,
} from "./pages.ts";

export const SNIPPETS_FILE = join(ACADEMY_DIR, "verify", "snippets.json");

/**
 * - `full` (the default): every diagnostic fails.
 * - `partial`: the fence leaves out context an earlier step set up.
 * - `project-specific`: the fence needs a `ph init` project's generated code.
 * - `excluded`: the fence doesn't parse on its own, so it's left out.
 */
export type Mode = "full" | "partial" | "project-specific" | "excluded";

export type Coverage = { full: number; partial: number; excluded: number };

export type Snippets = {
  /** The counts the last `--write` recorded. The excluded count can't rise. */
  coverage: Coverage;
  /** One directory per example project. Each file comes from a page or a fixture under snippets/. */
  projects?: Record<string, Record<string, string>>;
  /** The package specifiers consumers import, mapped to a file in a linked example project. */
  projectImports?: Record<string, string>;
  /** Per page, a file in `verify/` declaring the names earlier steps set up. */
  preludes: Record<string, string>;
  /** Per page, per fence hash: a mode other than `full`. */
  fences: Record<string, Record<string, Entry>>;
};

export type Entry = {
  mode: Exclude<Mode, "full">;
  /** Required for `excluded` and for `ignore`. */
  reason?: string;
  /**
   * For a project-specific fence, more diagnostic codes that come only from
   * the project's generated types being absent.
   */
  ignore?: number[];
};

export const readSnippets = (): Snippets =>
  JSON.parse(readFileSync(SNIPPETS_FILE, "utf8"));

/** TS2304 and its forms for a near miss, test globals and shorthand properties. */
const UNBOUND = [2304, 2552, 2582, 2593, 18004];

/** The top folders of a `ph init` project that hold the reader's own modules. */
const PROJECT_FOLDERS = [
  "document-models",
  "editors",
  "processors",
  "subgraphs",
  "pieces",
  "scalars",
];

/** A relative path or a path into the project's own folders: the reader's code, which the fences can't see. */
export const isProjectSpecifier = (specifier: string) =>
  specifier.startsWith("./") ||
  specifier.startsWith("../") ||
  PROJECT_FOLDERS.includes(specifier.split("/")[0]);

/**
 * Diagnostics that partial and project-specific fences may raise: unbound
 * names, implicit `any`, and the reader's own modules. A package that doesn't
 * resolve fails in every mode, and so does an unbound name that a workspace
 * package exports (see `unboundExport`).
 */
export function isContextDiagnostic(code: number, message: string): boolean {
  if ([...UNBOUND, 7006, 7031].includes(code)) return true;
  if (code !== 2307) return false;
  const specifier = /^Cannot find module '([^']+)'/.exec(message)?.[1];
  return !!specifier && isProjectSpecifier(specifier);
}

const exportsCache = new Map<string, Map<string, string[]>>();

/**
 * The specifiers that export each name, from the entry points' source of the
 * workspace packages in `packages`: those the docs import. Other packages,
 * such as CLIs and test fixtures, export names a page uses for its own code.
 */
export function workspaceExports(
  packages: Iterable<string>,
): Map<string, string[]> {
  const wanted = new Set(packages);
  const key = [...wanted].sort().join(" ");
  const cached = exportsCache.get(key);
  if (cached) return cached;
  const specifiers = [...exportingPackages().values()]
    .filter(({ name }) => wanted.has(name))
    .flatMap(({ name }) => packageSpecifiers(name));
  const exported = new Map<string, string[]>();
  exportsCache.set(key, exported);
  for (const [specifier, exports] of exportIndex(specifiers)) {
    for (const name of exports?.keys() ?? []) {
      exported.set(name, [...(exported.get(name) ?? []), specifier]);
    }
  }
  return exported;
}

/**
 * For an unbound-name diagnostic whose name a workspace package exports, the
 * specifiers that export it. A fence that uses such a name must import it, or
 * the page's prelude must, so that renaming the export fails the check.
 */
export function unboundExport(
  code: number,
  message: string,
  packages: Iterable<string>,
): { name: string; specifiers: string[] } | undefined {
  if (!UNBOUND.includes(code)) return undefined;
  const name = /'([^']+)'/.exec(message)?.[1];
  const specifiers = name && workspaceExports(packages).get(name);
  return specifiers ? { name: name!, specifiers } : undefined;
}

export type FenceResult = Part & { mode: Mode };

export type SnippetsResult = {
  fences: FenceResult[];
  findings: Finding[];
  coverage: Coverage;
  /** Diagnostics in files other than the generated fence modules. */
  outside: string[];
  ms: number;
};

function linkProjectFiles(
  modules: Module[],
  projects: Snippets["projects"] = {},
) {
  const fixtures: Module[] = [];
  for (const [name, files] of Object.entries(projects)) {
    for (const [path, source] of Object.entries(files)) {
      const file = `projects/${name}/${path}`;
      if (
        !/^[\w-]+$/u.test(name) ||
        !/^(?:[\w-]+\/)*[\w.-]+\.tsx?$/u.test(path)
      )
        throw new Error(`Invalid snippet project path ${file}`);
      if (/^snippets\/[\w.-]+\.tsx?$/u.test(source)) {
        fixtures.push({
          file,
          page: source,
          text: readFileSync(join(ACADEMY_DIR, "verify", source), "utf8"),
          parts: [],
          preludeLines: 0,
        });
        continue;
      }
      const example = modules.find(
        (module) =>
          module.page === source &&
          filePathComment(module.parts[0].fence) === path,
      );
      if (!example) throw new Error(`Missing // ${path} in ${source}`);
      if (example.file.startsWith("projects/"))
        throw new Error(`${source} already supplies ${example.file}`);
      example.file = file;
    }
  }
  return fixtures;
}

/**
 * Type-checks every TypeScript fence and maps the diagnostics to page lines.
 * `node verify/snippets.ts` lists each fence's hash and mode;
 * `--write` also drops stale entries and records the coverage.
 */
export function checkSnippets(
  docs: Docs,
  snippets = readSnippets(),
): SnippetsResult {
  const pages = allPages(docs);
  const entryOf = (part: Part): Entry | undefined =>
    snippets.fences[part.page]?.[part.hash];
  const modeOf = (part: Part): Mode => entryOf(part)?.mode ?? "full";
  const excluded: Part[] = [];
  const modules = docsModules(docs, (page) => {
    const prelude = snippets.preludes[page.path];
    return {
      prelude:
        prelude &&
        readFileSync(join(ACADEMY_DIR, "verify", prelude), "utf8").trimEnd(),
      skip: (part) => {
        if (modeOf(part) !== "excluded") return false;
        excluded.push(part);
        return true;
      },
      body: (part) => modeOf(part) !== "full",
    };
  });
  const fixtures = linkProjectFiles(modules, snippets.projects);
  const parsing: Module[] = [];
  const diagnostics: Diagnostic[] = [];
  for (const module of modules) {
    const errors = syntaxErrors(module.text, module.file.endsWith(".tsx"));
    if (errors.length === 0) parsing.push(module);
    for (const error of errors) {
      const before = module.text.slice(0, error.start ?? 0).split("\n");
      diagnostics.push({
        file: module.file,
        line: before.length,
        column: before.at(-1)!.length + 1,
        code: error.code,
        message: ts.flattenDiagnosticMessageText(error.messageText, " "),
      });
    }
  }
  const checked = typeCheck([...parsing, ...fixtures], snippets.projectImports);
  diagnostics.push(...checked.diagnostics);

  const findings: Finding[] = [];
  const add = (page: string, line: number, message: string) =>
    findings.push({ page, line, message, severity: "error" });
  const byFile = new Map(modules.map((module) => [module.file, module]));
  const outside: string[] = [];
  const key = (part: Part) => `${part.page}#${part.hash}`;
  const docsPackages = importedPackages(modules);
  /** Each fence's ignored codes that a diagnostic used, as `page#hash#code`. */
  const usedIgnores = new Set<string>();
  for (const diagnostic of diagnostics) {
    const module = diagnostic.file ? byFile.get(diagnostic.file) : undefined;
    if (!module) {
      outside.push(
        `${diagnostic.outside ?? diagnostic.file}(${diagnostic.line},${diagnostic.column}): TS${diagnostic.code}: ${diagnostic.message}`,
      );
      continue;
    }
    const { part, pageLine } = locate(module, diagnostic.line);
    const text = `TS${diagnostic.code}: ${diagnostic.message}`;
    if (!part) {
      add(
        module.page,
        pageLine,
        `the prelude ${snippets.preludes[module.page]}: ${text}`,
      );
      continue;
    }
    const mode = modeOf(part);
    const ignored =
      mode === "project-specific" &&
      !!entryOf(part)?.ignore?.includes(diagnostic.code);
    if (ignored) usedIgnores.add(`${key(part)}#${diagnostic.code}`);
    const unbound =
      mode === "full"
        ? undefined
        : unboundExport(diagnostic.code, diagnostic.message, docsPackages);
    if (unbound) {
      add(
        part.page,
        pageLine,
        `${text} (in a ${mode} fence); \`${unbound.name}\` is an export of ${unbound.specifiers.join(", ")}. If the fence means that export, import it in the fence or in the page's prelude in verify/snippets.json, so that renaming it fails this check. If the name is the page's own, declare it in the prelude`,
      );
      continue;
    }
    if (
      mode !== "full" &&
      isContextDiagnostic(diagnostic.code, diagnostic.message)
    )
      continue;
    if (ignored) continue;
    add(
      part.page,
      pageLine,
      mode === "full" ? text : `${text} (in a ${mode} fence)`,
    );
  }

  const parses = ({ fence }: Part) =>
    syntaxErrors(fence.value, isTsx(fence)).length === 0;
  for (const { page, fence } of excluded.filter(parses)) {
    add(
      page,
      fence.line,
      "this fence parses, so it can't be excluded: give it the partial or project-specific mode in verify/snippets.json, or remove its entry",
    );
  }

  const fences: FenceResult[] = [];
  for (const module of modules) {
    for (const part of module.parts)
      fences.push({ ...part, mode: modeOf(part) });
  }
  for (const part of excluded) fences.push({ ...part, mode: "excluded" });
  fences.sort(
    (a, b) => a.page.localeCompare(b.page) || a.fence.line - b.fence.line,
  );

  const hashes = new Set(fences.map(key));
  // tsc skips semantic checks after a syntax or global error, so then no
  // ignore can be judged stale.
  const semantic =
    outside.length === 0 && checked.diagnostics.every((d) => d.code >= 2000);
  const typeChecked = new Set(
    semantic ? parsing.flatMap((module) => module.parts.map(key)) : [],
  );
  for (const [page, entries] of Object.entries(snippets.fences)) {
    for (const [hash, entry] of Object.entries(entries)) {
      if (!hashes.has(`${page}#${hash}`)) {
        add(
          page,
          1,
          `verify/snippets.json has a ${entry.mode} entry, ${hash}, for a fence this page no longer has: run \`node verify/snippets.ts --write\` to remove it`,
        );
      } else if ((entry.mode === "excluded" || entry.ignore) && !entry.reason) {
        const line = fences.find(
          (fence) => fence.page === page && fence.hash === hash,
        )!.fence.line;
        add(
          page,
          line,
          `verify/snippets.json gives this fence ${entry.ignore ? "ignored codes" : "the excluded mode"} without a reason`,
        );
      } else if (entry.ignore && entry.mode !== "project-specific") {
        const line = fences.find(
          (fence) => fence.page === page && fence.hash === hash,
        )!.fence.line;
        add(
          page,
          line,
          "verify/snippets.json ignores codes for this fence, which only a project-specific fence may do",
        );
      } else if (entry.ignore && typeChecked.has(`${page}#${hash}`)) {
        const stale = entry.ignore.filter(
          (code) => !usedIgnores.has(`${page}#${hash}#${code}`),
        );
        if (stale.length > 0) {
          const line = fences.find(
            (fence) => fence.page === page && fence.hash === hash,
          )!.fence.line;
          add(
            page,
            line,
            `verify/snippets.json ignores ${stale.map((code) => `TS${code}`).join(", ")} for this fence, which no longer raises ${stale.length === 1 ? "it" : "them"}: remove ${stale.length === 1 ? "it" : "them"} from \`ignore\``,
          );
        }
      }
    }
  }
  for (const page of Object.keys(snippets.preludes)) {
    if (!pages.some((p) => p.path === page)) {
      add(
        page,
        1,
        "verify/snippets.json names a prelude for a page that doesn't exist",
      );
    }
  }

  return {
    fences,
    findings,
    coverage: coverageOf(fences),
    outside,
    ms: checked.ms,
  };
}

/**
 * What `--write` records: the entries of fences the pages still have, and the
 * coverage. It refuses to raise the excluded count, which only a reviewed
 * hand edit of verify/snippets.json may do.
 */
export function writtenSnippets(
  current: Snippets,
  result: Pick<SnippetsResult, "fences" | "coverage">,
): Snippets {
  const recorded = current.coverage.excluded;
  if (result.coverage.excluded > recorded) {
    throw new Error(
      `${result.coverage.excluded} fences are excluded, more than the ${recorded} verify/snippets.json records, so --write wrote nothing. Make the new excluded fences parse, or check them as partial. If a fence can't parse on its own, raise "coverage.excluded" in verify/snippets.json by hand, with the entry's reason.`,
    );
  }
  const live = new Set(
    result.fences.map((fence) => `${fence.page}#${fence.hash}`),
  );
  const fences: Snippets["fences"] = {};
  for (const [page, entries] of Object.entries(current.fences).sort(
    ([a], [b]) => a.localeCompare(b),
  )) {
    const kept = Object.entries(entries).filter(([hash]) =>
      live.has(`${page}#${hash}`),
    );
    if (kept.length > 0) fences[page] = Object.fromEntries(kept);
  }
  return { ...current, coverage: result.coverage, fences };
}

export function coverageOf(fences: { mode: Mode }[]): Coverage {
  const count = (modes: Mode[]) =>
    fences.filter((fence) => modes.includes(fence.mode)).length;
  return {
    full: count(["full"]),
    partial: count(["partial", "project-specific"]),
    excluded: count(["excluded"]),
  };
}

export const formatCoverage = ({ full, partial, excluded }: Coverage) =>
  `${full} checked in full, ${partial} partial or project-specific, ${excluded} excluded`;

const results = new WeakMap<Docs, SnippetsResult>();

/** The snippet check's result for `docs`, computed once. */
export function snippetsResult(docs: Docs): SnippetsResult {
  let result = results.get(docs);
  if (!result) {
    result = checkSnippets(docs);
    results.set(docs, result);
  }
  return result;
}

export const snippets: Check = {
  name: "snippets",
  category: "snippets",
  run: (docs) => snippetsResult(docs).findings,
};

if (import.meta.main) {
  const { values } = parseArgs({ options: { write: { type: "boolean" } } });
  const current = readSnippets();
  const result = checkSnippets(repoDocs(), current);
  for (const { page, fence, hash, mode } of result.fences) {
    console.log(`docs-next/${page}:${fence.line}\t${hash}\t${mode}`);
  }
  if (result.findings.length > 0) console.log(formatFindings(result.findings));
  console.log(`${formatCoverage(result.coverage)} (${result.ms} ms)`);
  if (values.write) {
    let next: Snippets;
    try {
      next = writtenSnippets(current, result);
    } catch (error) {
      console.error((error as Error).message);
      process.exit(1);
    }
    const json = JSON.stringify(next, null, 2).replace(
      /\[\s+([\d,\s]+?)\s+\]/g,
      (_, codes: string) => `[${codes.split(/,\s*/).join(", ")}]`,
    );
    writeFileSync(SNIPPETS_FILE, `${json}\n`);
    console.log(`Wrote ${SNIPPETS_FILE}`);
  }
}
