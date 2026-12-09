import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import ts from "typescript";
import type { Check } from "../check.ts";
import { bindingNames } from "../fences.ts";
import {
  allPages,
  REPO_DIR,
  type Docs,
  type Finding,
  type Page,
} from "../pages.ts";
import { workspacePackages } from "../workspace.ts";
import type { Claim } from "./cli.ts";

type Package = { name: string; dir: string; exports: Record<string, unknown> };

let cachedPackages: Map<string, Package> | undefined;

/** Every workspace package with an `exports` map, by name. */
export function exportingPackages(): Map<string, Package> {
  if (cachedPackages) return cachedPackages;
  cachedPackages = new Map();
  for (const [name, dir] of workspacePackages()) {
    const { exports } = JSON.parse(
      readFileSync(join(dir, "package.json"), "utf-8"),
    ) as { exports?: unknown };
    if (!exports) continue;
    cachedPackages.set(name, {
      name,
      dir,
      exports:
        typeof exports === "string"
          ? { ".": exports }
          : (exports as Record<string, unknown>),
    });
  }
  return cachedPackages;
}

/** A specifier's package and subpath: `@scope/pkg/sub` gives `@scope/pkg` and `./sub`. */
export function splitSpecifier(
  specifier: string,
): { name: string; subpath: string } | undefined {
  const match = /^((?:@[^/]+\/)?[^/@.][^/]*)(\/.*)?$/.exec(specifier);
  if (!match) return undefined;
  return { name: match[1], subpath: `.${match[2] ?? ""}` };
}

/** The `source` condition of an exports entry, or a path into `src`. */
function sourceTarget(value: unknown): string | undefined {
  if (typeof value === "string") {
    return /^\.\/(dist|build)\//.test(value) ? undefined : value;
  }
  if (value && typeof value === "object") {
    const conditions = value as Record<string, unknown>;
    if (typeof conditions.source === "string") return conditions.source;
    if (conditions.import) return sourceTarget(conditions.import);
  }
  return undefined;
}

/** The source file a workspace specifier resolves to through its package's `source` condition. */
export function sourceEntry(specifier: string): string | undefined {
  const parts = splitSpecifier(specifier);
  const pkg = parts && exportingPackages().get(parts.name);
  if (!pkg || !parts) return undefined;
  const exact = pkg.exports[parts.subpath];
  if (exact !== undefined) {
    const target = sourceTarget(exact);
    return target && resolve(pkg.dir, target);
  }
  for (const [key, value] of Object.entries(pkg.exports)) {
    const star = key.indexOf("*");
    if (star === -1) continue;
    const before = key.slice(0, star);
    const after = key.slice(star + 1);
    const { subpath } = parts;
    if (
      subpath.startsWith(before) &&
      subpath.endsWith(after) &&
      subpath.length >= key.length - 1
    ) {
      const target = sourceTarget(value);
      const matched = subpath.slice(
        before.length,
        subpath.length - after.length,
      );
      if (target) return resolve(pkg.dir, target.replace("*", matched));
    }
  }
  return undefined;
}

/** The specifiers of a package's non-pattern subpaths. */
export function packageSpecifiers(name: string): string[] {
  const pkg = exportingPackages().get(name);
  if (!pkg) return [];
  return Object.keys(pkg.exports)
    .filter((key) => !key.includes("*") && !key.endsWith(".json"))
    .map((key) => (key === "." ? name : `${name}${key.slice(1)}`))
    .filter((specifier) => sourceEntry(specifier));
}

export type ExportInfo = {
  /** The `@deprecated` text, when every declaration is deprecated. */
  deprecated?: string;
};

type Exports = Map<string, ExportInfo>;

/** Each module's exports, by name. */
export type ExportIndex = Map<string, Exports | undefined>;

const OPTIONS: ts.CompilerOptions = {
  allowJs: true,
  allowImportingTsExtensions: true,
  allowArbitraryExtensions: true,
  customConditions: ["source"],
  module: ts.ModuleKind.ESNext,
  moduleResolution: ts.ModuleResolutionKind.Bundler,
  resolveJsonModule: true,
};

const resolutionCache = ts.createModuleResolutionCache(
  REPO_DIR,
  (name) => name,
  OPTIONS,
);

function resolveModule(specifier: string, from: string): string | undefined {
  return ts.resolveModuleName(specifier, from, OPTIONS, ts.sys, resolutionCache)
    .resolvedModule?.resolvedFileName;
}

function deprecationOf(declarations: ts.Node[]): string | undefined {
  const signatures = declarations.filter(
    (node) => !(ts.isFunctionDeclaration(node) && node.body),
  );
  const relevant = signatures.length > 0 ? signatures : declarations;
  const tags = relevant.map((node) => ts.getJSDocDeprecatedTag(node));
  if (tags.length === 0 || !tags.every(Boolean)) return undefined;
  const text = ts.getTextOfJSDocComment(tags[0]?.comment);
  return text?.replace(/\s+/g, " ").trim() || "deprecated";
}

const hasExport = (node: ts.Node) =>
  ts.canHaveModifiers(node) &&
  !!ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.ExportKeyword);
const hasDefault = (node: ts.Node) =>
  ts.canHaveModifiers(node) &&
  !!ts.getModifiers(node)?.some((m) => m.kind === ts.SyntaxKind.DefaultKeyword);

const fileExports = new Map<string, Exports>();

/**
 * A module's exports, following `export ... from`, `export *` and re-exported
 * imports with the TypeScript parser and module resolver. Parses only the
 * files on those chains, unlike a program, which loads every import.
 */
export function exportsOfFile(file: string): Exports {
  const cached = fileExports.get(file);
  if (cached) return cached;
  const exports: Exports = new Map();
  fileExports.set(file, exports);
  if (!ts.sys.fileExists(file) || file.endsWith(".json")) return exports;
  const source = ts.createSourceFile(
    file,
    ts.sys.readFile(file) ?? "",
    ts.ScriptTarget.ESNext,
    true,
  );

  const declarations = new Map<string, ts.Node[]>();
  const imports = new Map<string, { specifier: string; name: string }>();
  const declare = (name: string, node: ts.Node) =>
    declarations.set(name, [...(declarations.get(name) ?? []), node]);
  const exported = new Map<string, () => ExportInfo>();
  const stars: string[] = [];

  const fromModule = (specifier: string, name: string): ExportInfo => {
    const target = resolveModule(specifier, file);
    return (target ? exportsOfFile(target).get(name) : undefined) ?? {};
  };
  const local =
    (name: string, own?: ts.Node): (() => ExportInfo) =>
    () => {
      const ownTag = own && deprecationOf([own]);
      if (ownTag) return { deprecated: ownTag };
      const nodes = declarations.get(name);
      if (nodes) {
        const deprecated = deprecationOf(nodes);
        return deprecated ? { deprecated } : {};
      }
      const imported = imports.get(name);
      return imported ? fromModule(imported.specifier, imported.name) : {};
    };

  for (const statement of source.statements) {
    if (ts.isImportDeclaration(statement)) {
      const clause = statement.importClause;
      const specifier = (statement.moduleSpecifier as ts.StringLiteral).text;
      if (clause?.name) {
        imports.set(clause.name.text, { specifier, name: "default" });
      }
      const bindings = clause?.namedBindings;
      if (bindings && ts.isNamedImports(bindings)) {
        for (const element of bindings.elements) {
          imports.set(element.name.text, {
            specifier,
            name: (element.propertyName ?? element.name).text,
          });
        }
      }
      continue;
    }
    if (ts.isExportDeclaration(statement)) {
      const specifier =
        statement.moduleSpecifier &&
        ts.isStringLiteral(statement.moduleSpecifier)
          ? statement.moduleSpecifier.text
          : undefined;
      const clause = statement.exportClause;
      if (!clause && specifier) stars.push(specifier);
      else if (clause && ts.isNamespaceExport(clause)) {
        exported.set(clause.name.text, () => ({}));
      } else if (clause && ts.isNamedExports(clause)) {
        for (const element of clause.elements) {
          const name = (element.propertyName ?? element.name).text;
          const own =
            deprecationOf([element]) ??
            (clause.elements.length === 1
              ? deprecationOf([statement])
              : undefined);
          exported.set(
            element.name.text,
            specifier
              ? () => (own ? { deprecated: own } : fromModule(specifier, name))
              : local(name, own ? statement : element),
          );
        }
      }
      continue;
    }
    if (ts.isExportAssignment(statement)) {
      exported.set("default", () => ({}));
      continue;
    }
    const names: string[] = [];
    if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        for (const name of bindingNames(declaration.name)) {
          names.push(name);
          declare(name, declaration);
        }
      }
    } else if (
      (ts.isFunctionDeclaration(statement) ||
        ts.isClassDeclaration(statement) ||
        ts.isInterfaceDeclaration(statement) ||
        ts.isTypeAliasDeclaration(statement) ||
        ts.isEnumDeclaration(statement) ||
        ts.isModuleDeclaration(statement)) &&
      statement.name &&
      ts.isIdentifier(statement.name)
    ) {
      names.push(statement.name.text);
      declare(statement.name.text, statement);
    }
    if (!hasExport(statement)) continue;
    if (hasDefault(statement)) exported.set("default", local(names[0] ?? ""));
    else for (const name of names) exported.set(name, local(name));
  }

  for (const specifier of stars) {
    const target = resolveModule(specifier, file);
    if (!target) continue;
    for (const [name, info] of exportsOfFile(target)) {
      if (name !== "default" && !exported.has(name)) exports.set(name, info);
    }
  }
  for (const [name, info] of exported) exports.set(name, info());
  return exports;
}

/**
 * The exports of each workspace specifier, from the source file its package's
 * `source` condition names. A specifier with no source entry maps to
 * undefined. Files are parsed once per process.
 */
export function exportIndex(specifiers: Iterable<string>): ExportIndex {
  const index: ExportIndex = new Map();
  for (const specifier of specifiers) {
    const file = sourceEntry(specifier);
    index.set(specifier, file ? exportsOfFile(file) : undefined);
  }
  return index;
}

const CODE = new Set([
  "ts",
  "tsx",
  "typescript",
  "js",
  "jsx",
  "javascript",
  "mjs",
]);

/** An imported name: `default`, `*` or the exported name. */
export type Import = {
  specifier: string;
  name: string;
  line: number;
};

/** The static imports and re-exports of a page's code fences, with page lines. */
export function fenceImports(page: Page): Import[] {
  const imports: Import[] = [];
  for (const fence of page.fences) {
    if (!CODE.has(fence.lang)) continue;
    const source = ts.createSourceFile(
      "fence.tsx",
      fence.value,
      ts.ScriptTarget.ESNext,
      true,
      ts.ScriptKind.TSX,
    );
    const lineOf = (node: ts.Node) =>
      fence.line +
      1 +
      source.getLineAndCharacterOfPosition(node.getStart(source)).line;
    for (const statement of source.statements) {
      if (
        !(
          ts.isImportDeclaration(statement) || ts.isExportDeclaration(statement)
        ) ||
        !statement.moduleSpecifier ||
        !ts.isStringLiteral(statement.moduleSpecifier)
      ) {
        continue;
      }
      const specifier = statement.moduleSpecifier.text;
      const add = (name: string, node: ts.Node) =>
        imports.push({ specifier, name, line: lineOf(node) });
      if (ts.isImportDeclaration(statement)) {
        const clause = statement.importClause;
        if (!clause) continue;
        if (clause.name) add("default", clause.name);
        const bindings = clause.namedBindings;
        if (bindings && ts.isNamespaceImport(bindings)) add("*", bindings);
        if (bindings && ts.isNamedImports(bindings)) {
          for (const element of bindings.elements) {
            add((element.propertyName ?? element.name).text, element);
          }
        }
      } else if (
        statement.exportClause &&
        ts.isNamedExports(statement.exportClause)
      ) {
        for (const element of statement.exportClause.elements) {
          add((element.propertyName ?? element.name).text, element);
        }
      }
    }
  }
  return imports;
}

const PACKAGE_NAME = /@powerhousedao\/[\w.-]+(?:\/[\w.$/-]+)?/g;

/** The workspace specifiers a page imports in its fences or names in its text. */
export function pageSpecifiers(page: Page): {
  imported: string[];
  named: string[];
} {
  const isWorkspace = (specifier: string) =>
    exportingPackages().has(splitSpecifier(specifier)?.name ?? "");
  const imported = [
    ...new Set(fenceImports(page).map((i) => i.specifier)),
  ].filter(isWorkspace);
  const named = new Set<string>();
  for (const match of page.body.matchAll(PACKAGE_NAME)) {
    const specifier = match[0].replace(/[./]+$/, "");
    if (!isWorkspace(specifier)) continue;
    const parts = splitSpecifier(specifier);
    if (parts?.subpath === "." || !sourceEntry(specifier)) {
      for (const s of packageSpecifiers(parts?.name ?? "")) named.add(s);
    } else named.add(specifier);
  }
  for (const specifier of imported) named.add(specifier);
  return { imported, named: [...named] };
}

/** An identifier in inline code, optionally called: `useDocument()`. */
const IDENTIFIER = /^([A-Za-z_$][\w$]*?)(?:\(\))?$/;

/** Edit distance, stopping early past `limit`. */
function distance(a: string, b: string, limit: number): number {
  if (Math.abs(a.length - b.length) > limit) return limit + 1;
  let previous = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const current = [i];
    for (let j = 1; j <= b.length; j++) {
      current[j] = Math.min(
        previous[j] + 1,
        current[j - 1] + 1,
        previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1),
      );
    }
    previous = current;
  }
  return previous[b.length];
}

/**
 * The export an identifier most likely means, when it's a near miss: one edit
 * away, or two in a name of ten or more letters, with the same first-letter
 * case. `reducer` beside `Reducer` is a value beside its type, not a typo.
 */
export function nearMiss(name: string, exports: Iterable<string>) {
  if (/^[A-Z0-9_]+$/.test(name) || name.length < 6) return undefined;
  const upper = (word: string) => word[0] === word[0].toUpperCase();
  const limit = name.length >= 10 ? 2 : 1;
  for (const candidate of exports) {
    if (candidate === name) return undefined;
  }
  for (const candidate of exports) {
    if (upper(candidate) !== upper(name)) continue;
    if (distance(name, candidate, limit) <= limit) return candidate;
  }
  return undefined;
}

type Result = { findings: Finding[]; claims: Claim[] };

/** The `@deprecated` check and the inline-identifier lookup over every page. */
export function checkExports(docs: Docs): Result {
  const perPage = allPages(docs).map((page) => ({
    page,
    imports: fenceImports(page),
    specifiers: pageSpecifiers(page),
  }));
  const index = exportIndex(
    perPage.flatMap(({ specifiers }) => specifiers.named),
  );
  const out: Result = { findings: [], claims: [] };
  for (const { page, imports, specifiers } of perPage) {
    for (const { specifier, name, line } of imports) {
      const text = `import { ${name} } from "${specifier}"`;
      const claim = (fields: Partial<Claim>) =>
        out.claims.push({
          page: page.path,
          line,
          kind: "import",
          text,
          ...fields,
        });
      const exports = index.get(specifier);
      if (!exportingPackages().has(splitSpecifier(specifier)?.name ?? "")) {
        claim({ note: "not a workspace package, not checked" });
        continue;
      }
      if (!exports) {
        claim({ note: "no source entry; left to the type-check" });
        continue;
      }
      if (name === "*") {
        claim({ resolution: `${specifier} (namespace)` });
        continue;
      }
      const found = exports.get(name);
      if (!found) {
        claim({ note: "not exported; left to the type-check" });
        continue;
      }
      claim({ resolution: `${specifier}#${name}` });
      if (found.deprecated) {
        out.findings.push({
          page: page.path,
          line,
          severity: "error",
          message: `${name} from ${specifier} is deprecated: ${found.deprecated}`,
        });
      }
    }

    if (specifiers.named.length === 0) continue;
    const exported = new Set(
      specifiers.named.flatMap((s) => [...(index.get(s)?.keys() ?? [])]),
    );
    const inFences = page.fences.map((fence) => fence.value).join("\n");
    for (const code of page.inlineCode) {
      const name = IDENTIFIER.exec(code.value)?.[1];
      if (!name || exported.has(name)) continue;
      if (new RegExp(`\\b${name.replace(/\$/g, "\\$")}\\b`).test(inFences)) {
        continue;
      }
      const meant = nearMiss(name, exported);
      if (!meant) continue;
      out.findings.push({
        page: page.path,
        line: code.line,
        severity: "report",
        message: `\`${name}\` isn't an export of the packages this page uses; did you mean \`${meant}\`?`,
      });
    }
  }
  return out;
}

let cachedRepo: { docs: Docs; result: Result } | undefined;

/** `checkExports` once per process for the same docs. */
export function exportsResult(docs: Docs): Result {
  if (cachedRepo?.docs !== docs) {
    cachedRepo = { docs, result: checkExports(docs) };
  }
  return cachedRepo.result;
}

export const deprecatedImports: Check = {
  name: "imports aren't deprecated",
  category: "names",
  run: (docs) =>
    exportsResult(docs).findings.filter((f) => f.severity !== "report"),
};
