import { REACTOR_API_PACKAGE } from "@powerhousedao/shared/clis";
import { readdirSync, statSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";
import { ts } from "ts-morph";
import {
  subgraphClassNames,
  readSourceTextFromDisk,
  type ReadSourceText,
} from "./subgraph-style.js";

/**
 * What a `subgraphs/<dir>/index.ts` exports, read statically.
 *
 * - `class`: a class whose `extends` chain reaches reactor-api's `Subgraph`.
 * - `index-subgraph`: a call to `defineIndexSubgraph` from reactor-api; `line` is the call's.
 * - `legacy-class`: a class whose `extends` chain reaches `BaseSubgraph`, or a
 *   value from a relative module outside the directory (`outside`).
 * - `plain-object`: an object with `typeDefs` and `resolvers`.
 * - `helpers`: none of these.
 */
export type SubgraphDirContent =
  | { readonly kind: "class" }
  | { readonly kind: "index-subgraph"; readonly line: number }
  | {
      readonly kind: "legacy-class";
      readonly outside?: {
        /** The exported names, joined by ", ", or `*`. */
        readonly name: string;
        readonly specifier: string;
        readonly line: number;
      };
    }
  | { readonly kind: "plain-object" }
  | { readonly kind: "helpers" };

/** What `subgraphs/<dirName>/` holds. */
export function subgraphDirContent(
  subgraphsDir: string,
  dirName: string,
  read: ReadSourceText = readSourceTextFromDisk,
): SubgraphDirContent {
  return subgraphClassNames(
    join(subgraphsDir, dirName, "index.ts"),
    subgraphsDir,
    read,
  ).length > 0
    ? { kind: "class" }
    : legacySubgraphContent(subgraphsDir, dirName, read);
}

/**
 * Each `subgraphs/<dir>/` on disk that holds an `index.ts`, sorted by name,
 * with what it holds.
 */
export function subgraphDirContents(
  subgraphsDir: string,
): { readonly dirName: string; readonly content: SubgraphDirContent }[] {
  if (
    !(statSync(subgraphsDir, { throwIfNoEntry: false })?.isDirectory() ?? false)
  )
    return [];
  return readdirSync(subgraphsDir, { withFileTypes: true })
    .filter(
      (entry) =>
        entry.isDirectory() &&
        (statSync(join(subgraphsDir, entry.name, "index.ts"), {
          throwIfNoEntry: false,
        })?.isFile() ??
          false),
    )
    .map(({ name }) => name)
    .sort()
    .map((dirName) => ({
      dirName,
      content: subgraphDirContent(subgraphsDir, dirName),
    }));
}

/**
 * What `subgraphs/<dirName>/` holds, without asking whether it is a
 * `Subgraph` class. `ph migrate` reads a directory this way.
 */
export function legacySubgraphContent(
  subgraphsDir: string,
  dirName: string,
  read: ReadSourceText = readSourceTextFromDisk,
): Exclude<SubgraphDirContent, { kind: "class" }> {
  const dir = new SubgraphDir(join(subgraphsDir, dirName), read);
  const index = dir.index;
  const sf = dir.source(index);
  if (sf === undefined) return { kind: "helpers" };
  const line = indexSubgraphLine(sf);
  if (line !== undefined) return { kind: "index-subgraph", line };
  if (dir.exportsBaseSubgraphClass(index)) return { kind: "legacy-class" };
  const outside = dir.outsideExport(index);
  if (outside !== undefined) return { kind: "legacy-class", outside };
  const values = dir.exportedValues(index);
  if (values.some((value) => dir.reachesSubgraph(value)))
    return { kind: "legacy-class" };
  if (values.some((value) => dir.isPlainObjectSubgraph(value)))
    return { kind: "plain-object" };
  return { kind: "helpers" };
}

type Import = {
  readonly specifier: string;
  /** `default`, or the name the module exports. */
  readonly imported: string;
  readonly typeOnly: boolean;
};

/** A value a module exports, and the file it is written in. */
type Value = {
  readonly file: string;
  readonly node: ts.ClassLikeDeclaration | ts.Expression;
};

/** An export of a module; `value` is undefined when it is not followed. */
type Export = { readonly name: string; readonly value: Value | undefined };

const lineOf = (sf: ts.SourceFile, node: ts.Node) =>
  sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;

const hasModifier = (node: ts.Node, kind: ts.SyntaxKind) =>
  ts.canHaveModifiers(node) &&
  (ts.getModifiers(node)?.some((modifier) => modifier.kind === kind) ?? false);

function unwrap(expression: ts.Expression): ts.Expression {
  let current = expression;
  while (
    ts.isParenthesizedExpression(current) ||
    ts.isAsExpression(current) ||
    ts.isSatisfiesExpression(current) ||
    ts.isNonNullExpression(current)
  ) {
    current = current.expression;
  }
  return current;
}

/** The import that binds `local` in `sf`. */
function importOf(sf: ts.SourceFile, local: string): Import | undefined {
  for (const statement of sf.statements) {
    if (
      !ts.isImportDeclaration(statement) ||
      !ts.isStringLiteral(statement.moduleSpecifier) ||
      statement.importClause === undefined
    )
      continue;
    const specifier = statement.moduleSpecifier.text;
    const { name, namedBindings, isTypeOnly } = statement.importClause;
    if (name?.text === local)
      return { specifier, imported: "default", typeOnly: isTypeOnly };
    if (namedBindings === undefined || !ts.isNamedImports(namedBindings))
      continue;
    const element = namedBindings.elements.find(
      (candidate) => candidate.name.text === local,
    );
    if (element !== undefined)
      return {
        specifier,
        imported: (element.propertyName ?? element.name).text,
        typeOnly: isTypeOnly || element.isTypeOnly,
      };
  }
  return undefined;
}

/** The line of the first call to `defineIndexSubgraph` imported from reactor-api. */
function indexSubgraphLine(sf: ts.SourceFile): number | undefined {
  let line: number | undefined;
  const visit = (node: ts.Node): void => {
    if (line !== undefined) return;
    if (ts.isCallExpression(node) && ts.isIdentifier(node.expression)) {
      const binding = importOf(sf, node.expression.text);
      if (
        binding?.specifier === REACTOR_API_PACKAGE &&
        binding.imported === "defineIndexSubgraph"
      ) {
        line = lineOf(sf, node);
        return;
      }
    }
    ts.forEachChild(node, visit);
  };
  visit(sf);
  return line;
}

function extendedExpression(
  declaration: ts.ClassLikeDeclaration,
): ts.Expression | undefined {
  return declaration.heritageClauses?.find(
    (clause) => clause.token === ts.SyntaxKind.ExtendsKeyword,
  )?.types[0]?.expression;
}

const hasProperty = (object: ts.ObjectLiteralExpression, name: string) =>
  object.properties.some(
    (property) =>
      (ts.isPropertyAssignment(property) ||
        ts.isShorthandPropertyAssignment(property)) &&
      (ts.isIdentifier(property.name) || ts.isStringLiteral(property.name)) &&
      property.name.text === name,
  );

/**
 * The modules of one `subgraphs/<dir>/`, parsed. Relative modules are
 * followed only inside the directory; nothing is run or resolved through
 * `node_modules`.
 */
class SubgraphDir {
  readonly index: string;
  readonly #dir: string;
  readonly #read: ReadSourceText;
  readonly #sources = new Map<string, ts.SourceFile | undefined>();
  /** Each module's exports by name; a module being read maps to none, which ends a cycle. */
  readonly #exportsOf = new Map<string, Export[]>();

  constructor(dir: string, read: ReadSourceText) {
    this.#dir = resolve(dir);
    this.#read = read;
    this.index = join(this.#dir, "index.ts");
  }

  source(file: string): ts.SourceFile | undefined {
    if (!this.#sources.has(file)) {
      const text = this.#read(file);
      this.#sources.set(
        file,
        text === undefined
          ? undefined
          : ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true),
      );
    }
    return this.#sources.get(file);
  }

  /** The module of the directory a relative specifier names, or undefined when there is none. */
  #module(from: string, specifier: string): string | undefined {
    if (!specifier.startsWith(".")) return undefined;
    const target = resolve(dirname(from), specifier).replace(
      /\.[cm]?jsx?$/,
      "",
    );
    return [".ts", ".tsx", ".mts", "/index.ts"]
      .map((suffix) => `${target}${suffix}`)
      .map((candidate) => resolve(candidate))
      .find(
        (candidate) =>
          this.#inside(candidate) && this.source(candidate) !== undefined,
      );
  }

  #isOutside(from: string, specifier: string) {
    return (
      specifier.startsWith(".") && this.#module(from, specifier) === undefined
    );
  }

  #inside(path: string) {
    const rel = relative(this.#dir, path);
    return rel !== "" && !rel.startsWith("..") && !isAbsolute(rel);
  }

  /** Whether `file` exports a class that extends `BaseSubgraph` imported from reactor-api. */
  exportsBaseSubgraphClass(file: string): boolean {
    const sf = this.source(file);
    if (sf === undefined) return false;
    const exportedLocals = new Set(
      sf.statements.flatMap((statement) => {
        if (
          ts.isExportDeclaration(statement) &&
          statement.moduleSpecifier === undefined &&
          statement.exportClause !== undefined &&
          ts.isNamedExports(statement.exportClause)
        )
          return statement.exportClause.elements.map(
            (element) => (element.propertyName ?? element.name).text,
          );
        if (
          ts.isExportAssignment(statement) &&
          ts.isIdentifier(statement.expression)
        )
          return [statement.expression.text];
        return [];
      }),
    );
    return sf.statements.some((statement) => {
      if (!ts.isClassDeclaration(statement)) return false;
      const exported =
        hasModifier(statement, ts.SyntaxKind.ExportKeyword) ||
        (statement.name !== undefined &&
          exportedLocals.has(statement.name.text));
      const extended = extendedExpression(statement);
      if (!exported || extended === undefined) return false;
      const base = unwrap(extended);
      if (!ts.isIdentifier(base)) return false;
      const binding = importOf(sf, base.text);
      return (
        binding?.specifier === REACTOR_API_PACKAGE &&
        binding.imported === "BaseSubgraph" &&
        !binding.typeOnly
      );
    });
  }

  /** The first value `file` exports from a relative module outside the directory. */
  outsideExport(
    file: string,
  ): { name: string; specifier: string; line: number } | undefined {
    const sf = this.source(file);
    if (sf === undefined) return undefined;
    for (const statement of sf.statements) {
      if (!ts.isExportDeclaration(statement)) continue;
      const clause = statement.exportClause;
      const elements =
        clause !== undefined && ts.isNamedExports(clause)
          ? clause.elements
          : [];
      const names = elements.map(
        (element) => (element.propertyName ?? element.name).text,
      );
      if (
        statement.moduleSpecifier !== undefined &&
        ts.isStringLiteral(statement.moduleSpecifier)
      ) {
        const specifier = statement.moduleSpecifier.text;
        if (this.#isOutside(file, specifier))
          return {
            name: names.join(", ") || "*",
            specifier,
            line: lineOf(sf, statement),
          };
        continue;
      }
      for (const [i, element] of elements.entries()) {
        const binding = importOf(sf, names[i]);
        if (binding !== undefined && this.#isOutside(file, binding.specifier))
          return {
            name: names[i],
            specifier: binding.specifier,
            line: lineOf(sf, element),
          };
      }
    }
    return undefined;
  }

  /** The values `file` exports, through `export … from` modules of the directory. */
  exportedValues(file: string): Value[] {
    return this.#exports(file).flatMap(({ value }) =>
      value === undefined ? [] : [value],
    );
  }

  #exports(file: string): Export[] {
    const known = this.#exportsOf.get(file);
    if (known !== undefined) return known;
    this.#exportsOf.set(file, []);
    const exports = this.#readExports(file);
    this.#exportsOf.set(file, exports);
    return exports;
  }

  #readExports(file: string): Export[] {
    const sf = this.source(file);
    if (sf === undefined) return [];
    return sf.statements.flatMap((statement): Export[] => {
      if (
        ts.isClassDeclaration(statement) &&
        hasModifier(statement, ts.SyntaxKind.ExportKeyword)
      ) {
        return [
          {
            name: hasModifier(statement, ts.SyntaxKind.DefaultKeyword)
              ? "default"
              : (statement.name?.text ?? "default"),
            value: { file, node: statement },
          },
        ];
      }
      if (
        ts.isVariableStatement(statement) &&
        hasModifier(statement, ts.SyntaxKind.ExportKeyword)
      ) {
        return statement.declarationList.declarations.flatMap((declaration) =>
          ts.isIdentifier(declaration.name) &&
          declaration.initializer !== undefined
            ? [
                {
                  name: declaration.name.text,
                  value: { file, node: declaration.initializer },
                },
              ]
            : [],
        );
      }
      if (ts.isExportAssignment(statement) && !statement.isExportEquals) {
        return [
          {
            name: "default",
            value: this.#local(file, statement.expression),
          },
        ];
      }
      if (!ts.isExportDeclaration(statement) || statement.isTypeOnly) return [];
      const specifier =
        statement.moduleSpecifier !== undefined &&
        ts.isStringLiteral(statement.moduleSpecifier)
          ? statement.moduleSpecifier.text
          : undefined;
      const target =
        specifier === undefined ? undefined : this.#module(file, specifier);
      const clause = statement.exportClause;
      if (clause === undefined) {
        // `export * from` never re-exports a default.
        return target === undefined
          ? []
          : this.#exports(target).filter(({ name }) => name !== "default");
      }
      if (!ts.isNamedExports(clause)) return [];
      return clause.elements
        .filter((element) => !element.isTypeOnly)
        .map((element) => {
          const local = (element.propertyName ?? element.name).text;
          return {
            name: element.name.text,
            value:
              specifier === undefined
                ? this.#binding(file, local)
                : target === undefined
                  ? undefined
                  : this.#exported(target, local),
          };
        });
    });
  }

  #exported(file: string, name: string): Value | undefined {
    return this.#exports(file).find((entry) => entry.name === name)?.value;
  }

  /** The value an expression of `file` names: itself, or the declaration an identifier binds. */
  #local(file: string, expression: ts.Expression): Value {
    const unwrapped = unwrap(expression);
    if (ts.isIdentifier(unwrapped)) {
      return this.#binding(file, unwrapped.text) ?? { file, node: expression };
    }
    return { file, node: expression };
  }

  /** The class or `const` initializer `local` names in `file`, or what an import of the directory binds it to. */
  #binding(file: string, local: string): Value | undefined {
    const sf = this.source(file);
    if (sf === undefined) return undefined;
    for (const statement of sf.statements) {
      if (ts.isClassDeclaration(statement) && statement.name?.text === local)
        return { file, node: statement };
      if (ts.isVariableStatement(statement)) {
        const declaration = statement.declarationList.declarations.find(
          (candidate) =>
            ts.isIdentifier(candidate.name) && candidate.name.text === local,
        );
        if (declaration?.initializer !== undefined)
          return { file, node: declaration.initializer };
      }
    }
    const binding = importOf(sf, local);
    if (binding === undefined || binding.typeOnly) return undefined;
    const target = this.#module(file, binding.specifier);
    return target === undefined
      ? undefined
      : this.#exported(target, binding.imported);
  }

  #asClass(value: Value): ts.ClassLikeDeclaration | undefined {
    if (ts.isClassLike(value.node)) return value.node;
    const node = unwrap(value.node as ts.Expression);
    return ts.isClassExpression(node) ? node : undefined;
  }

  /**
   * Whether `value` is a class whose `extends` chain reaches `BaseSubgraph`
   * (by name, or imported from reactor-api under another), or a base from a
   * relative module outside the directory.
   */
  reachesSubgraph(value: Value, seen = new Set<ts.Node>()): boolean {
    const cls = this.#asClass(value);
    if (cls === undefined || seen.has(cls)) return false;
    seen.add(cls);
    const extended = extendedExpression(cls);
    const sf = this.source(value.file);
    if (extended === undefined || sf === undefined) return false;
    if (extended.getText(sf).includes("BaseSubgraph")) return true;
    const base = unwrap(extended);
    if (!ts.isIdentifier(base)) return false;
    const binding = importOf(sf, base.text);
    if (binding !== undefined && !binding.typeOnly) {
      if (binding.specifier === REACTOR_API_PACKAGE)
        return binding.imported === "BaseSubgraph";
      if (this.#isOutside(value.file, binding.specifier)) return true;
    }
    const resolved = this.#binding(value.file, base.text);
    return resolved !== undefined && this.reachesSubgraph(resolved, seen);
  }

  /** Whether `value` is an object literal with `typeDefs` and `resolvers`, or a `const` of `file` bound to one. */
  isPlainObjectSubgraph(value: Value): boolean {
    if (ts.isClassLike(value.node)) return false;
    let node = unwrap(value.node);
    if (ts.isIdentifier(node)) {
      const bound = this.#binding(value.file, node.text);
      if (bound === undefined || ts.isClassLike(bound.node)) return false;
      node = unwrap(bound.node);
    }
    return (
      ts.isObjectLiteralExpression(node) &&
      hasProperty(node, "typeDefs") &&
      hasProperty(node, "resolvers")
    );
  }
}
