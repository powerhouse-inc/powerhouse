import { REACTOR_API_PACKAGE } from "@powerhousedao/shared/clis";
import { isAbsolute, join, relative, resolve, sep } from "node:path";
import { ts } from "ts-morph";
import type { ReadSourceText } from "./subgraph-style.js";

const FACTORY = "defineIndexSubgraph";
const REMOVED = [
  FACTORY,
  "assertIndexAccessComplete",
  "IndexRowShape",
  "IndexFieldAccess",
  "IndexAccess",
  "IndexQuery",
  "IndexQueryHandler",
  "IndexSubgraphDefinition",
];

function isApi(name: string) {
  return (
    name === REACTOR_API_PACKAGE || name === REACTOR_API_PACKAGE + "/graphql"
  );
}

export type LegacyIndexReference = {
  readonly file: string;
  readonly line: number;
  readonly name: string;
  readonly call?: ts.CallExpression;
};

export function lineNumber(node: ts.Node): number {
  const file = node.getSourceFile();
  return file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
}

export function originalSymbol(checker: ts.TypeChecker, node: ts.Node) {
  const symbol = ts.isShorthandPropertyAssignment(node.parent)
    ? checker.getShorthandAssignmentValueSymbol(node.parent)
    : checker.getSymbolAtLocation(node);
  return symbol && symbol.flags & ts.SymbolFlags.Alias
    ? checker.getAliasedSymbol(symbol)
    : symbol;
}

export function staticValue(
  checker: ts.TypeChecker,
  expression: ts.Expression,
): ts.Expression {
  const visited = new Set<ts.Node>();
  let node = expression;
  while (!visited.has(node)) {
    visited.add(node);
    if (
      ts.isParenthesizedExpression(node) ||
      ts.isAsExpression(node) ||
      ts.isSatisfiesExpression(node) ||
      ts.isNonNullExpression(node) ||
      ts.isTypeAssertionExpression(node)
    ) {
      node = node.expression;
      continue;
    }
    if (!ts.isIdentifier(node) && !ts.isPropertyAccessExpression(node)) break;
    const declaration = originalSymbol(checker, node)?.valueDeclaration;
    if (
      !declaration ||
      !ts.isVariableDeclaration(declaration) ||
      !ts.isVariableDeclarationList(declaration.parent) ||
      !(declaration.parent.flags & ts.NodeFlags.Const) ||
      !declaration.initializer
    )
      break;
    node = declaration.initializer;
  }
  return node;
}

function apiNamespace(
  checker: ts.TypeChecker,
  node: ts.Expression,
  api: string,
  seen = new Set<ts.Node>(),
): boolean {
  const value = staticValue(checker, node);
  if (seen.has(value)) return false;
  seen.add(value);
  if (ts.isAwaitExpression(value))
    return apiNamespace(checker, value.expression, api, seen);
  if (ts.isCallExpression(value)) {
    const argument = value.arguments.at(0);
    return (
      (value.expression.kind === ts.SyntaxKind.ImportKeyword ||
        (ts.isIdentifier(value.expression) &&
          value.expression.text === "require")) &&
      argument !== undefined &&
      ts.isStringLiteralLike(argument) &&
      isApi(argument.text)
    );
  }
  return (
    originalSymbol(checker, value)?.valueDeclaration?.getSourceFile()
      .fileName === api
  );
}

function removedName(
  checker: ts.TypeChecker,
  expression: ts.Expression,
  api: string,
  seen = new Set<ts.Node>(),
): string | undefined {
  const node = staticValue(checker, expression);
  if (seen.has(node)) return;
  seen.add(node);
  if (
    ts.isBinaryExpression(node) &&
    node.operatorToken.kind === ts.SyntaxKind.CommaToken
  ) {
    return removedName(checker, node.right, api, seen);
  }
  const symbol = originalSymbol(checker, node);
  const declaration = symbol?.valueDeclaration;
  if (declaration?.getSourceFile().fileName === api) return symbol?.getName();
  if (declaration && ts.isBindingElement(declaration)) {
    const variable = declaration.parent.parent;
    const key = declaration.propertyName ?? declaration.name;
    if (
      ts.isVariableDeclaration(variable) &&
      variable.initializer &&
      (ts.isIdentifier(key) || ts.isStringLiteralLike(key)) &&
      apiNamespace(checker, variable.initializer, api)
    )
      return key.text;
  }
  if (
    ts.isElementAccessExpression(node) &&
    apiNamespace(checker, node.expression, api)
  ) {
    const key = staticValue(checker, node.argumentExpression);
    if (ts.isStringLiteralLike(key)) return key.text;
  }
  if (
    ts.isPropertyAccessExpression(node) &&
    apiNamespace(checker, node.expression, api)
  )
    return node.name.text;
  return undefined;
}

export function legacyIndexGraph(
  root: string,
  entries: readonly string[],
  read: ReadSourceText,
) {
  const packageRoot = resolve(root);
  const api = join(packageRoot, ".ph-removed-api.d.ts").replaceAll("\\", "/");
  const text = new Map<string, string | undefined>([
    [
      api,
      REMOVED.map((name) => `export declare const ${name}: unknown;`).join(
        "\n",
      ),
    ],
  ]);
  const load = (path: string) => {
    const file = resolve(path).replaceAll("\\", "/");
    const local = relative(packageRoot, file);
    if (
      local.startsWith(".." + sep) ||
      isAbsolute(local) ||
      local.split(sep).includes("node_modules")
    )
      return;
    if (!text.has(file)) text.set(file, read(resolve(path)));
    return text.get(file);
  };
  const configFile = join(packageRoot, "tsconfig.json");
  const config = load(configFile);
  const parsed: unknown =
    config && ts.parseConfigFileTextToJson(configFile, config).config;
  const options: ts.CompilerOptions = {
    ...(parsed && typeof parsed === "object" && "compilerOptions" in parsed
      ? ts.convertCompilerOptionsFromJson(parsed.compilerOptions, packageRoot)
          .options
      : {}),
    allowJs: true,
    noLib: true,
    types: [],
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
    customConditions: ["source"],
    preserveSymlinks: true,
  };
  const host: ts.CompilerHost = {
    ...ts.createCompilerHost(options),
    getCurrentDirectory: () => packageRoot,
    fileExists: (path) => load(path) !== undefined,
    readFile: load,
    directoryExists: () => true,
    getSourceFile: (path, target) => {
      const source = load(path);
      return source === undefined
        ? undefined
        : ts.createSourceFile(path, source, target, true);
    },
    resolveModuleNames: (names, from) =>
      names.map((name) => {
        if (isApi(name)) {
          return { resolvedFileName: api, extension: ts.Extension.Dts };
        }
        return ts.resolveModuleName(name, from, options, host).resolvedModule;
      }),
  };
  const program = ts.createProgram(
    entries.map((entry) => resolve(packageRoot, entry)),
    options,
    host,
  );
  const checker = program.getTypeChecker();
  const references: LegacyIndexReference[] = [];
  for (const file of program.getSourceFiles()) {
    if (file.fileName === api) continue;
    const add = (node: ts.Node, name: string, call?: ts.CallExpression) => {
      references.push({
        file: relative(packageRoot, file.fileName).replaceAll("\\", "/"),
        line: lineNumber(node),
        name,
        ...(call && { call }),
      });
    };
    function visit(node: ts.Node) {
      if (
        ts.isCallExpression(node) &&
        removedName(checker, node.expression, api) === FACTORY
      ) {
        add(node, FACTORY, node);
      } else if (ts.isBindingElement(node) && ts.isIdentifier(node.name)) {
        const name = removedName(checker, node.name, api);
        if (name && REMOVED.includes(name)) add(node, name);
      } else if (
        ts.isQualifiedName(node) &&
        ts.isIdentifier(node.left) &&
        REMOVED.includes(node.right.text) &&
        apiNamespace(checker, node.left, api)
      ) {
        add(node, node.right.text);
      } else if (
        ts.isImportSpecifier(node) ||
        ts.isExportSpecifier(node) ||
        ts.isPropertyAccessExpression(node) ||
        ts.isElementAccessExpression(node)
      ) {
        const name =
          ts.isImportSpecifier(node) || ts.isExportSpecifier(node)
            ? removedName(checker, node.name, api)
            : removedName(checker, node, api);
        if (name && REMOVED.includes(name)) add(node, name);
      } else if (
        ts.isImportTypeNode(node) &&
        node.qualifier &&
        ts.isIdentifier(node.qualifier) &&
        ts.isLiteralTypeNode(node.argument) &&
        ts.isStringLiteralLike(node.argument.literal) &&
        isApi(node.argument.literal.text) &&
        REMOVED.includes(node.qualifier.text)
      ) {
        add(node, node.qualifier.text);
      } else if (
        ts.isStringLiteralLike(node) &&
        node.text === "powerhouse.subgraph.index" &&
        ts.isCallExpression(node.parent) &&
        ts.isPropertyAccessExpression(node.parent.expression) &&
        node.parent.expression.name.text === "for" &&
        ts.isIdentifier(node.parent.expression.expression) &&
        node.parent.expression.expression.text === "Symbol"
      ) {
        add(node, "powerhouse.subgraph.index");
      }
      ts.forEachChild(node, visit);
    }
    visit(file);
  }
  return { checker, references, program, api };
}
