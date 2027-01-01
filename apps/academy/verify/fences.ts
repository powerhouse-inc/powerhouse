import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import { createRequire } from "node:module";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import ts from "typescript";
import {
  ACADEMY_DIR,
  allPages,
  REPO_DIR,
  type Docs,
  type Fence,
  type Page,
} from "./pages.ts";
import { workspacePackages } from "./workspace.ts";

export const FENCE_LANGS = new Set(["ts", "typescript", "tsx"]);
export const FENCE_DIR = join(ACADEMY_DIR, "node_modules", ".cache", "fences");
export const FENCE_CONFIG = join(ACADEMY_DIR, "verify", "tsconfig.fences.json");
/** Stand-ins for what a `ph init` project generates, copied next to the fences so they resolve the same packages. */
const PROJECT_TYPES = join(ACADEMY_DIR, "verify", "snippets", "project.d.ts");
/**
 * The repository's `tsc`, which runs with `node`: the `.bin` shim is a shell
 * script, and Windows can't spawn it. Resolved on use, because the release's
 * structure check loads this module with only the Academy installed.
 */
export const tscPath = () =>
  join(
    dirname(
      createRequire(join(REPO_DIR, "package.json")).resolve(
        "typescript/package.json",
      ),
    ),
    "bin",
    "tsc",
  );

/** The first 12 hex digits of the fence's SHA-256. */
export const fenceHash = (fence: Fence) =>
  createHash("sha256").update(fence.value).digest("hex").slice(0, 12);

/** `// editors/todo-editor/editor.tsx` gives the path; `// a.ts, inside X` gives nothing. */
export function filePathComment(fence: Fence): string | undefined {
  const first = fence.value.split("\n", 1)[0].trim();
  return /^\/\/\s*([\w$@.<>[\]/-]+\.tsx?)$/.exec(first)?.[1];
}

/** Whether a fence is TSX: a `tsx` fence, or a `// x.tsx` path comment. */
export const isTsx = (fence: Fence) =>
  fence.lang === "tsx" || !!filePathComment(fence)?.endsWith(".tsx");

/** A fence's lines inside a module, starting at the module's 1-based `start`. */
export type Part = { page: string; fence: Fence; hash: string; start: number };

/** One generated file of the program: a fence, or the fences that share a file-path comment. */
export type Module = {
  page: string;
  /** Relative to the program's `src` directory, with `/` separators. */
  file: string;
  parts: Part[];
  /** Lines of the prelude on top. */
  preludeLines: number;
  text: string;
};

/** The names a binding declares: `a`, or each name in `{ a, b: [c] }`. */
export function bindingNames(name: ts.BindingName): string[] {
  if (ts.isIdentifier(name)) return [name.text];
  return name.elements.flatMap((element) =>
    ts.isBindingElement(element) ? bindingNames(element.name) : [],
  );
}

/** The names a fence declares or imports at its top level. */
export function topLevelNames(text: string, tsx = false): Set<string> {
  const source = ts.createSourceFile(
    tsx ? "f.tsx" : "f.ts",
    text,
    ts.ScriptTarget.ESNext,
    false,
    tsx ? ts.ScriptKind.TSX : ts.ScriptKind.TS,
  );
  const names = new Set<string>();
  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement)) {
      const clause = statement.importClause;
      if (clause?.name) names.add(clause.name.text);
      const bindings = clause?.namedBindings;
      if (bindings && ts.isNamespaceImport(bindings)) {
        names.add(bindings.name.text);
      } else if (bindings) {
        for (const element of bindings.elements) names.add(element.name.text);
      }
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        for (const name of bindingNames(declaration.name)) names.add(name);
      }
    } else if (
      (ts.isFunctionDeclaration(statement) ||
        ts.isClassDeclaration(statement) ||
        ts.isInterfaceDeclaration(statement) ||
        ts.isTypeAliasDeclaration(statement) ||
        ts.isEnumDeclaration(statement) ||
        ts.isModuleDeclaration(statement) ||
        ts.isImportEqualsDeclaration(statement)) &&
      statement.name &&
      ts.isIdentifier(statement.name)
    ) {
      names.add(statement.name.text);
    }
  }
  return names;
}

/** The syntax errors of a module, which stop `tsc` from type-checking any file. */
export function syntaxErrors(text: string, tsx: boolean): ts.Diagnostic[] {
  return (
    ts.transpileModule(text, {
      reportDiagnostics: true,
      fileName: tsx ? "f.tsx" : "f.ts",
      compilerOptions: { jsx: ts.JsxEmit.Preserve },
    }).diagnostics ?? []
  );
}

/** Whether a fence has statements that only a module's top level allows. */
export const hasModuleSyntax = (text: string) =>
  /^(?:import|export|declare)\b/m.test(text);

/**
 * A fragment of a function body is checked inside one, and inside a loop, so
 * `return`, `await`, `continue` and `this` mean what they mean where it goes.
 */
const BODY = [
  "export async function fence(this: any) {",
  "for (const _ of [0]) {",
];

export type ModuleOptions = {
  /**
   * Declarations of names earlier steps set up, one statement per line, on top
   * of every module. A line that declares a name the module declares is left out.
   */
  prelude?: string;
  /** Leaves a fence out. */
  skip?: (part: Part) => boolean;
  /** Checks a fence as a function body. It gets its own module. */
  body?: (part: Part) => boolean;
};

/**
 * The modules of a page's TypeScript fences. Fences that start with the same
 * file-path comment are joined, unless a later one declares a name again: then
 * it shows a new version of the file and starts its own module.
 */
export function pageModules(
  page: Page,
  { prelude = "", skip = () => false, body = () => false }: ModuleOptions = {},
): Module[] {
  const base = page.path.replace(/\.mdx?$/, "");
  type Open = {
    file: string;
    parts: Part[];
    lines: string[];
    names: Set<string>;
    closed: boolean;
  };
  const modules: Open[] = [];
  const byPath = new Map<string, Open>();
  for (const fence of page.fences) {
    if (!FENCE_LANGS.has(fence.lang)) continue;
    const part = { page: page.path, fence, hash: fenceHash(fence), start: 0 };
    if (skip(part)) continue;
    const path = filePathComment(fence);
    const asBody = body(part) && !hasModuleSyntax(fence.value);
    const ext = isTsx(fence) ? "tsx" : "ts";
    const names = topLevelNames(fence.value, ext === "tsx");
    let module = path && !asBody ? byPath.get(path) : undefined;
    if (
      !module ||
      module.closed ||
      [...names].some((n) => module!.names.has(n))
    ) {
      module = {
        file: `${base}/L${fence.line}.${ext}`,
        parts: [],
        lines: [],
        names: new Set(),
        closed: asBody,
      };
      modules.push(module);
      if (path && !asBody) byPath.set(path, module);
    }
    if (asBody) module.lines.push(...BODY);
    part.start = module.lines.length + 1;
    module.parts.push(part);
    module.lines.push(...fence.value.split("\n"));
    if (asBody) module.lines.push("}", "}");
    for (const name of names) module.names.add(name);
  }
  return modules.map(({ file, parts, lines, names }) => {
    const top = (prelude ? prelude.split("\n") : []).filter(
      (line) => ![...topLevelNames(line)].some((name) => names.has(name)),
    );
    return {
      page: page.path,
      file,
      preludeLines: top.length,
      parts: parts.map((part) => ({ ...part, start: part.start + top.length })),
      text: [...top, ...lines, "export {};", ""].join("\n"),
    };
  });
}

/**
 * Where a module line comes from: a fence and its page line, or the prelude
 * (no part). A wrapper line maps to the fence's opening or closing line.
 */
export function locate(
  module: Module,
  line: number,
): { part?: Part; pageLine: number } {
  const first = module.parts[0];
  if (line <= module.preludeLines) return { pageLine: first.fence.line };
  const part = module.parts.findLast((p) => p.start <= line) ?? first;
  const closing = part.fence.line + part.fence.value.split("\n").length + 1;
  const pageLine = part.fence.line + 1 + (line - part.start);
  return {
    part,
    pageLine: Math.min(Math.max(pageLine, part.fence.line), closing),
  };
}

/** `@scope/name/sub` gives `@scope/name`; `name/sub` gives `name`. */
export const packageName = (specifier: string) =>
  specifier
    .split("/")
    .slice(0, specifier.startsWith("@") ? 2 : 1)
    .join("/");

/** Whether a specifier names a workspace package or one of its subpaths. */
export const isWorkspaceSpecifier = (specifier: string) =>
  workspacePackages().has(packageName(specifier));

const IMPORT =
  /(?:^|[\s;])(?:import|export)\s[^'"]*?from\s*["']([^"']+)["']|import\s*\(\s*["']([^"']+)["']\s*\)|^\s*import\s*["']([^"']+)["']/gm;

/** The bare package names a program's modules import. */
export function importedPackages(modules: Module[]): Set<string> {
  const names = new Set<string>();
  for (const module of modules) {
    for (const match of module.text.matchAll(IMPORT)) {
      const specifier = match[1] ?? match[2] ?? match[3];
      if (!specifier.startsWith(".") && !specifier.startsWith("/")) {
        names.add(packageName(specifier));
      }
    }
  }
  return names;
}

type FenceConfig = { references: { path: string }[] };

/** The `references` of the fence config, as absolute directories. */
export function referencedDirs(): string[] {
  const config = JSON.parse(readFileSync(FENCE_CONFIG, "utf8")) as FenceConfig;
  return config.references.map(({ path }) =>
    resolve(dirname(FENCE_CONFIG), path),
  );
}

export class MissingDeclarations extends Error {}

/** Throws when a referenced package has no `.tsbuild` declarations. */
export function assertDeclarations(references = referencedDirs()) {
  const missing = references
    .filter((dir) => !existsSync(join(dir, ".tsbuild")))
    .map((dir) => relative(REPO_DIR, dir).split("\\").join("/"));
  if (missing.length > 0) {
    throw new MissingDeclarations(
      `The fence type-check needs the packages' declarations, and ${missing.join(", ")} ${missing.length === 1 ? "has" : "have"} none. Run \`node scripts/build-declarations.mjs\` at the repository root, then run \`pnpm verify\` again.`,
    );
  }
}

/**
 * The program's `node_modules`: every workspace package, and each third-party
 * package the fences import (with its `@types`), taken from the first
 * referenced package that has it.
 */
function linkModules(dir: string, modules: Module[], references: string[]) {
  const link = (name: string, target: string) => {
    const path = join(dir, "node_modules", name);
    mkdirSync(dirname(path), { recursive: true });
    symlinkSync(target, path, "junction");
  };
  const workspace = workspacePackages();
  for (const [name, target] of workspace) link(name, target);
  const wanted = new Set(["react", "node"]);
  for (const name of importedPackages(modules)) {
    if (!workspace.has(name)) wanted.add(name);
  }
  for (const name of wanted) {
    const types = `@types/${name.replace(/^@/, "").replace("/", "__")}`;
    for (const candidate of name === "node" ? [types] : [name, types]) {
      const from = [...references, REPO_DIR]
        .map((base) => join(base, "node_modules", candidate))
        .find(existsSync);
      if (from) link(candidate, from);
    }
  }
}

/** A compiler diagnostic. `file` is a module's, relative to the program's `src`. */
export type Diagnostic = {
  file?: string;
  /** The file, or `(no file)`, when it isn't one of the modules. */
  outside?: string;
  line: number;
  column: number;
  code: number;
  message: string;
};

const DIAGNOSTIC =
  /^(?<file>.+?)\((?<line>\d+),(?<column>\d+)\): error TS(?<code>\d+): (?<message>.*)$/;
const GLOBAL = /^error TS(?<code>\d+): (?<message>.*)$/;

/**
 * Writes the modules as a program in its own directory under the cache, runs
 * the repository's `tsc --build` on it, and removes it. The program's config
 * extends `verify/tsconfig.fences.json` and takes its references, so each
 * workspace import resolves to that package's `.tsbuild` declarations.
 *
 * The config resolves with `NodeNext`, and the program is an ES module
 * package. Under `bundler`, the declarations resolve a dual-format package such
 * as `@tanstack/react-router` to its CommonJS types and the fences to its ESM
 * types, so the two don't match.
 */
export function typeCheck(
  modules: Module[],
  projectImports: Record<string, string> = {},
): {
  diagnostics: Diagnostic[];
  ms: number;
} {
  const paths: Record<string, string[]> = {};
  for (const [specifier, target] of Object.entries(projectImports)) {
    const file = `projects/${target}`;
    if (
      !/^[\w-]+(?:\/[\w-]+)*$/u.test(specifier) ||
      isWorkspaceSpecifier(specifier) ||
      !modules.some((module) => module.file === file)
    ) {
      throw new Error(
        `Invalid snippet project import ${specifier} from ${target}`,
      );
    }
    paths[specifier] = [`./src/${file}`];
  }
  if (modules.length === 0) return { diagnostics: [], ms: 0 };
  const references = referencedDirs();
  assertDeclarations(references);
  const dir = join(FENCE_DIR, String(process.pid));
  const src = join(dir, "src");
  rmSync(dir, { recursive: true, force: true });
  try {
    for (const module of modules) {
      const path = join(src, module.file);
      mkdirSync(dirname(path), { recursive: true });
      writeFileSync(path, module.text);
    }
    copyFileSync(PROJECT_TYPES, join(dir, "project.d.ts"));
    writeFileSync(join(dir, "package.json"), '{ "type": "module" }\n');
    const config = {
      extends: FENCE_CONFIG,
      compilerOptions: { paths, tsBuildInfoFile: "fences.tsbuildinfo" },
      include: ["src/**/*", "project.d.ts"],
      references: references.map((path) => ({ path })),
    };
    writeFileSync(join(dir, "tsconfig.json"), JSON.stringify(config, null, 2));
    linkModules(dir, modules, references);

    const started = performance.now();
    const result = spawnSync(
      process.execPath,
      [tscPath(), "--build", dir, "--pretty", "false"],
      {
        cwd: dir,
        encoding: "utf8",
        maxBuffer: 64 * 1024 * 1024,
      },
    );
    const ms = Math.round(performance.now() - started);
    if (result.error) throw result.error;
    const diagnostics: Diagnostic[] = [];
    for (const line of `${result.stdout}${result.stderr}`.split("\n")) {
      const match = DIAGNOSTIC.exec(line) ?? GLOBAL.exec(line);
      if (match?.groups) {
        const { file, code, message } = match.groups;
        const inside = file && relative(src, resolve(dir, file));
        const isModule = !!inside && !inside.startsWith("..");
        diagnostics.push({
          file: isModule ? inside.split("\\").join("/") : undefined,
          outside: isModule ? undefined : (file ?? "(no file)"),
          line: Number(match.groups.line ?? 0),
          column: Number(match.groups.column ?? 0),
          code: Number(code),
          message,
        });
      } else if (line.startsWith("  ") && diagnostics.length > 0) {
        diagnostics[diagnostics.length - 1].message += ` ${line.trim()}`;
      }
    }
    if (result.status !== 0 && diagnostics.length === 0) {
      throw new Error(
        `tsc --build exited with ${result.status}:\n${result.stdout}${result.stderr}`,
      );
    }
    return { diagnostics, ms };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** The modules of every page, the index included, in page order. */
export function docsModules(
  docs: Docs,
  options: (page: Page) => ModuleOptions = () => ({}),
): Module[] {
  return allPages(docs).flatMap((page) => pageModules(page, options(page)));
}
