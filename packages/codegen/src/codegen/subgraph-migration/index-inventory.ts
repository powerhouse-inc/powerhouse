import { buildSchema, getNamedType, isObjectType, parse } from "graphql";
import { relative, resolve, sep } from "node:path";
import { ts } from "ts-morph";
import {
  legacyIndexGraph,
  lineNumber,
  staticValue,
  type LegacyIndexReference,
} from "../../utils/legacy-index-source.js";
import {
  literal,
  readLegacyQuery,
  returned,
  type LegacyIndexQuery,
} from "./index-query.js";
import { sortedSchemaText } from "./sdl.js";

export type LegacyIndexField = {
  readonly coordinate: string;
  readonly line: number;
  readonly rows?: "document" | "derived" | "public";
  readonly column?: string;
  readonly declaredColumn?: string;
  readonly drive?: string;
  readonly passWhen: boolean;
  readonly query: LegacyIndexQuery;
};

export type LegacyIndexSource = {
  readonly source: `./${string}`;
  readonly line: number;
  readonly name?: string;
  readonly className?: string;
  readonly exports: readonly string[];
  readonly sdl?: string;
  readonly namespace?: string;
  readonly fields: readonly LegacyIndexField[];
  readonly declarationsOnly?: true;
  readonly refusal?: string;
};

function properties(checker: ts.TypeChecker, node: ts.Node | undefined) {
  if (!node || !ts.isObjectLiteralExpression(node)) return;
  const fields = new Map<string, ts.Node>();
  for (const item of node.properties) {
    if (
      !item.name ||
      !(ts.isIdentifier(item.name) || ts.isStringLiteralLike(item.name)) ||
      fields.has(item.name.text)
    )
      return;
    const value = ts.isPropertyAssignment(item)
      ? staticValue(checker, item.initializer)
      : ts.isShorthandPropertyAssignment(item)
        ? staticValue(checker, item.name)
        : ts.isMethodDeclaration(item)
          ? item
          : undefined;
    if (!value) return;
    fields.set(item.name.text, value);
  }
  return fields;
}

function previousSchema(checker: ts.TypeChecker, source: ts.Node | undefined) {
  if (
    !source ||
    !(ts.isTaggedTemplateExpression(source) || ts.isCallExpression(source))
  )
    return;
  const tag = ts.isCallExpression(source) ? source.expression : source.tag;
  const declaration = checker.getSymbolAtLocation(tag)?.declarations?.[0];
  if (
    !declaration ||
    !(ts.isImportSpecifier(declaration) || ts.isImportClause(declaration))
  )
    return;
  const statement = ts.isImportClause(declaration)
    ? declaration.parent
    : declaration.parent.parent.parent;
  const name = ts.isImportSpecifier(declaration)
    ? (declaration.propertyName ?? declaration.name).text
    : "default";
  if (!ts.isImportDeclaration(statement)) return;
  const module = literal(statement.moduleSpecifier);
  if (
    !(
      module === "graphql" &&
      name === "parse" &&
      ts.isCallExpression(source)
    ) &&
    !(module === "graphql-tag" && (name === "gql" || name === "default"))
  )
    return;
  const input = ts.isCallExpression(source)
    ? source.arguments.at(0)
    : source.template;
  const text = input && literal(staticValue(checker, input));
  if (!text) return;
  const schema = buildSchema(text);
  const containers = new Map<string, string>();
  for (const root of Object.values(schema.getQueryType()?.getFields() ?? {})) {
    const type = getNamedType(root.type);
    if (!isObjectType(type)) continue;
    for (const field of Object.keys(type.getFields()))
      containers.set(type.name + "." + field, root.name);
  }
  return { sdl: sortedSchemaText(parse(text)), containers };
}

function driveNamespace(node: ts.Node | undefined) {
  if (
    !node ||
    !(
      ts.isArrowFunction(node) ||
      ts.isMethodDeclaration(node) ||
      ts.isFunctionExpression(node)
    )
  )
    return;
  const [drive, db] = node.parameters;
  const body = returned(node);
  if (
    !plainReturn(node) ||
    node.parameters.length !== 2 ||
    !ts.isIdentifier(drive.name) ||
    !ts.isIdentifier(db.name) ||
    !body ||
    !ts.isCallExpression(body) ||
    body.arguments.length !== 1 ||
    body.questionDotToken ||
    !ts.isPropertyAccessExpression(body.expression) ||
    body.expression.questionDotToken ||
    body.expression.name.text !== "queryNamespace" ||
    !ts.isIdentifier(body.expression.expression) ||
    body.expression.expression.text !== db.name.text
  )
    return;
  const template = body.arguments[0];
  if (!ts.isTemplateExpression(template) || template.templateSpans.length !== 1)
    return;
  const span = template.templateSpans[0];
  if (
    !ts.isIdentifier(span.expression) ||
    span.expression.text !== drive.name.text
  )
    return;
  return template.head.text + "{drive}" + span.literal.text;
}

function plainReturn(handler: ts.FunctionLikeDeclaration) {
  return (
    !!handler.body &&
    !handler.asteriskToken &&
    (!ts.isBlock(handler.body) || handler.body.statements.length === 1) &&
    handler.parameters.every(
      (parameter) => !parameter.initializer && ts.isIdentifier(parameter.name),
    )
  );
}

function containerOnly(
  checker: ts.TypeChecker,
  node: ts.Node | undefined,
  containers: ReadonlyMap<string, string>,
) {
  const resolvers = properties(checker, node);
  if (!resolvers || resolvers.size !== 1) return false;
  const queries = properties(checker, resolvers.get("Query"));
  if (!queries || queries.size !== new Set(containers.values()).size)
    return false;
  for (const name of containers.values()) {
    const handler = queries.get(name);
    if (
      !handler ||
      !(
        ts.isArrowFunction(handler) ||
        ts.isFunctionExpression(handler) ||
        ts.isMethodDeclaration(handler)
      )
    )
      return false;
    const result = returned(handler);
    if (
      !plainReturn(handler) ||
      !result ||
      properties(checker, staticValue(checker, result))?.size !== 0
    )
      return false;
  }
  return true;
}

function exportedNames(checker: ts.TypeChecker, call: ts.CallExpression) {
  const file = checker.getSymbolAtLocation(call.getSourceFile());
  if (!file) return { exports: [] };
  const exports = checker
    .getExportsOfModule(file)
    .map((symbol) => symbol.getName())
    .sort();
  const variable = call.parent;
  if (!ts.isVariableDeclaration(variable) || !ts.isIdentifier(variable.name))
    return { exports };
  const name = variable.name.text;
  return { exports, ...(exports.includes(name) && { className: name }) };
}

function mutableDefinition(checker: ts.TypeChecker, call: ts.CallExpression) {
  const objects = new Set<ts.Node>();
  const collect = (node: ts.Node) => {
    if (!ts.isObjectLiteralExpression(node) || objects.has(node)) return;
    objects.add(node);
    for (const value of properties(checker, node)?.values() ?? [])
      collect(value);
  };
  collect(staticValue(checker, call.arguments[0]));
  if (!objects.size) return false;
  const usesInput = (expression: ts.Expression) => {
    const seen = new Set<ts.Node>();
    let current = staticValue(checker, expression);
    while (!seen.has(current)) {
      if (objects.has(current)) return true;
      seen.add(current);
      if (
        !ts.isPropertyAccessExpression(current) &&
        !ts.isElementAccessExpression(current)
      )
        break;
      current = staticValue(checker, current.expression);
    }
    return false;
  };
  const visit = (node: ts.Node): boolean | undefined => {
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind >= ts.SyntaxKind.FirstAssignment &&
      node.operatorToken.kind <= ts.SyntaxKind.LastAssignment &&
      usesInput(node.left)
    )
      return true;
    if (ts.isDeleteExpression(node) && usesInput(node.expression)) return true;
    if (
      (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
      (node.operator === ts.SyntaxKind.PlusPlusToken ||
        node.operator === ts.SyntaxKind.MinusMinusToken) &&
      usesInput(node.operand)
    )
      return true;
    if (
      (ts.isCallExpression(node) || ts.isNewExpression(node)) &&
      node !== call &&
      node.arguments?.some(usesInput)
    )
      return true;
    return ts.forEachChild(node, visit);
  };
  const files = new Set([...objects].map((object) => object.getSourceFile()));
  files.add(call.getSourceFile());
  return [...files].some(visit);
}

function inspectDefinition(
  checker: ts.TypeChecker,
  ref: LegacyIndexReference,
): LegacyIndexSource {
  const { call, line } = ref;
  const source = `./${ref.file}` as const;
  const base = { source, line, exports: [], fields: [] };
  if (!call || call.arguments.length !== 1) {
    return {
      ...base,
      refusal: `Replace the retired ${ref.name} reference and rebuild the package before loading it.`,
    };
  }
  const { exports, className } = exportedNames(checker, call);
  const definition = properties(
    checker,
    staticValue(checker, call.arguments[0]),
  );
  const name = literal(definition?.get("name"));
  const access = properties(checker, definition?.get("access"));
  const scope = properties(checker, access?.get("scope"));
  const drive = literal(scope?.get("drive"));
  const accessFields = properties(checker, access?.get("fields"));
  const queries = properties(checker, definition?.get("queries"));
  const namespace = driveNamespace(definition?.get("index"));
  let schema: ReturnType<typeof previousSchema>;
  let refusal: string | undefined;
  if (mutableDefinition(checker, call)) {
    refusal =
      "The configuration is changed or passed to another function. Supply an immutable definition whose source and access rules are explicit.";
  }
  try {
    schema = previousSchema(checker, definition?.get("typeDefs"));
  } catch (error) {
    refusal = `Repair the previous SDL. ${error instanceof Error ? error.message : String(error)}`;
  }
  if (!className || !name)
    refusal ??=
      "Export the original class under a stable name and declare a literal subgraph name.";
  if (
    definition &&
    [...definition.keys()].some(
      (key) =>
        ![
          "name",
          "typeDefs",
          "index",
          "access",
          "resolvers",
          "queries",
        ].includes(key),
    )
  ) {
    refusal ??=
      "Review additional definition properties before converting this subgraph.";
  }
  if (access?.size !== 2 || scope?.size !== 1 || !drive)
    refusal ??= "Declare exactly one drive scope and one field access map.";
  if (!schema || !schema.containers.size)
    refusal ??=
      "Provide a literal query schema using graphql parse or graphql-tag.";
  if (!accessFields || !queries)
    refusal ??= "Declare static access and query handlers for each coordinate.";
  if (
    schema &&
    !containerOnly(checker, definition?.get("resolvers"), schema.containers)
  ) {
    refusal ??=
      "Map custom resolvers explicitly. Automatic conversion requires plain query containers.";
  }
  const coordinates = new Set([
    ...(schema?.containers.keys() ?? []),
    ...(accessFields?.keys() ?? []),
    ...(queries?.keys() ?? []),
  ]);
  const fields = [...coordinates].sort().map((coordinate): LegacyIndexField => {
    const entry = properties(checker, accessFields?.get(coordinate));
    const handler = queries?.get(coordinate);
    if (!entry || !handler || !schema?.containers.has(coordinate)) {
      refusal ??=
        "Match each query field to exactly one access entry and one handler.";
    }
    const rows =
      entry?.get("public")?.kind === ts.SyntaxKind.TrueKeyword
        ? "public"
        : literal(entry?.get("rows"));
    const allowed =
      rows === "public" ? ["public"] : ["rows", "column", "passWhen"];
    if (entry && [...entry.keys()].some((key) => !allowed.includes(key))) {
      refusal ??=
        "Remove conflicting or unsupported field access rules before conversion.";
    }
    const declaredColumn = literal(entry?.get("column"));
    const query = readLegacyQuery(checker, handler);
    const column =
      (query.kind !== "constant" ? query.override : undefined) ??
      declaredColumn;
    return {
      coordinate,
      line: handler ? lineNumber(handler) : line,
      query,
      ...(rows === "document" || rows === "derived" || rows === "public"
        ? { rows }
        : {}),
      ...(rows !== "public" && drive && { drive }),
      ...(declaredColumn && { declaredColumn }),
      ...(column && { column }),
      passWhen: entry?.has("passWhen") ?? false,
    };
  });
  return {
    source,
    line,
    exports,
    fields,
    ...(className && { className }),
    ...(name && { name }),
    ...(namespace && { namespace }),
    ...(schema && { sdl: schema.sdl }),
    ...(refusal && { refusal }),
  };
}

export type LegacyIndexExport = {
  readonly name: string;
  readonly type: boolean;
  readonly value: boolean;
  readonly target?: { readonly file: string; readonly name: string };
};

/** Inspect legacy source, declarations and bundles without importing the project. */
export function inspectLegacyIndexSources(
  files: ReadonlyMap<string, string>,
  exported?: (path: string, symbols: readonly LegacyIndexExport[]) => void,
): readonly LegacyIndexSource[] {
  const root = resolve(sep);
  const paths = [...files.keys()].filter((path) =>
    /\.[cm]?[jt]sx?$/.test(path),
  );
  const local = (path: string) => relative(root, path).replaceAll("\\", "/");
  const { references, checker, program, api } = legacyIndexGraph(
    root,
    paths,
    (path) => files.get(local(path)),
  );
  if (exported) {
    for (const file of program.getSourceFiles()) {
      if (file.fileName === api) continue;
      const module = checker.getSymbolAtLocation(file);
      if (!module) continue;
      const symbols: LegacyIndexExport[] = [];
      for (const symbol of checker.getExportsOfModule(module)) {
        const target =
          symbol.flags & ts.SymbolFlags.Alias
            ? checker.getAliasedSymbol(symbol)
            : symbol;
        const declaration = target.declarations?.[0];
        if (declaration?.getSourceFile().fileName === api) continue;
        const typeOnly = symbol.declarations?.some(
          (node) =>
            ts.isExportSpecifier(node) &&
            (node.isTypeOnly || node.parent.parent.isTypeOnly),
        );
        symbols.push({
          name: symbol.name,
          type: !!(target.flags & ts.SymbolFlags.Type),
          value: !typeOnly && !!(target.flags & ts.SymbolFlags.Value),
          ...(declaration && {
            target: {
              file: local(declaration.getSourceFile().fileName),
              name: target.name,
            },
          }),
        });
      }
      exported(local(file.fileName), symbols);
    }
  }
  const calls = references.filter((ref) => ref.call !== undefined);
  const seen = new Set(calls.map(({ file }) => file));
  const sources = calls.map((ref) => inspectDefinition(checker, ref));
  for (const ref of references) {
    if (seen.has(ref.file)) continue;
    const file = program.getSourceFile(resolve(root, ref.file));
    const symbol = file && checker.getSymbolAtLocation(file);
    const declarationsOnly = file?.statements.every(
      (statement) =>
        ts.isImportDeclaration(statement) ||
        ts.isExportDeclaration(statement) ||
        ts.isTypeAliasDeclaration(statement) ||
        ts.isInterfaceDeclaration(statement) ||
        ts.isEmptyStatement(statement),
    );
    sources.push({
      ...inspectDefinition(checker, ref),
      exports: symbol
        ? checker
            .getExportsOfModule(symbol)
            .map((item) => item.name)
            .sort()
        : [],
      ...(declarationsOnly && { declarationsOnly: true }),
    });
    seen.add(ref.file);
  }
  return sources.sort((a, b) =>
    a.source < b.source ? -1 : a.source > b.source ? 1 : a.line - b.line,
  );
}
