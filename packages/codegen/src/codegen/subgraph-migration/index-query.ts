import { ts } from "ts-morph";
import { staticValue } from "../../utils/legacy-index-source.js";

type Constant = string | number | boolean;

export type LegacyIndexQuery =
  | { readonly kind: "constant"; readonly constant: Constant }
  | {
      readonly kind: "list";
      readonly table: string;
      readonly select: Readonly<Record<string, string>>;
      readonly order: readonly { column: string; direction: "asc" | "desc" }[];
      readonly limit: { argument: string; max: number; error: string };
      readonly override?: string;
    }
  | {
      readonly kind: "unknown";
      readonly reason: string;
      readonly override?: string;
      readonly refused: boolean;
    };

export function literal(node: ts.Node | undefined): string | undefined {
  return node && ts.isStringLiteralLike(node) ? node.text : undefined;
}

function constant(node: ts.Expression): Constant | undefined {
  if (ts.isNumericLiteral(node)) return Number(node.text);
  if (node.kind === ts.SyntaxKind.TrueKeyword) return true;
  if (node.kind === ts.SyntaxKind.FalseKeyword) return false;
  return literal(node);
}

function member(node: ts.Node | undefined, object: string) {
  if (
    !node ||
    !ts.isPropertyAccessExpression(node) ||
    node.questionDotToken ||
    !ts.isIdentifier(node.expression) ||
    node.expression.text !== object
  )
    return;
  return node.name.text;
}

function limitGuard(node: ts.Statement, args: string, name: string) {
  if (!ts.isIfStatement(node) || node.elseStatement) return;
  const condition = node.expression;
  if (
    !ts.isBinaryExpression(condition) ||
    condition.operatorToken.kind !== ts.SyntaxKind.BarBarToken
  )
    return;
  const { left, right } = condition;
  if (
    !ts.isBinaryExpression(left) ||
    left.operatorToken.kind !== ts.SyntaxKind.LessThanToken ||
    member(left.left, args) !== name ||
    constant(left.right) !== 1 ||
    !ts.isBinaryExpression(right) ||
    right.operatorToken.kind !== ts.SyntaxKind.GreaterThanToken ||
    member(right.left, args) !== name ||
    !ts.isNumericLiteral(right.right)
  )
    return;
  const max = Number(right.right.text);
  const body = node.thenStatement;
  const statement =
    ts.isBlock(body) && body.statements.length === 1
      ? body.statements[0]
      : body;
  if (
    !ts.isThrowStatement(statement) ||
    !ts.isNewExpression(statement.expression) ||
    !ts.isIdentifier(statement.expression.expression) ||
    statement.expression.expression.text !== "Error"
  )
    return;
  const error = literal(statement.expression.arguments?.[0]);
  if (error === undefined || !Number.isSafeInteger(max) || max < 1) return;
  return { argument: name, max, error };
}

function parameterNames(handler: ts.FunctionLikeDeclaration) {
  const names = new Map<string, string>();
  const pattern = handler.parameters.at(0)?.name;
  if (!pattern || !ts.isObjectBindingPattern(pattern)) return names;
  for (const item of pattern.elements) {
    const key = item.propertyName ?? item.name;
    if (
      !ts.isIdentifier(item.name) ||
      !ts.isIdentifier(key) ||
      item.initializer ||
      item.dotDotDotToken
    )
      continue;
    names.set(key.text, item.name.text);
  }
  return names;
}

function selectColumns(node: ts.Expression | undefined) {
  if (!node || !ts.isArrayLiteralExpression(node)) return;
  const columns = new Map<string, string>();
  for (const element of node.elements) {
    const match = /^(?:(\w+)\.)?(\w+)(?: as (\w+))?$/.exec(
      literal(element) ?? "",
    );
    if (!match || columns.has(match.at(3) ?? match[2])) return;
    columns.set(
      match.at(3) ?? match[2],
      match[1] ? match[1] + "." + match[2] : match[2],
    );
  }
  if (columns.size > 0) return Object.fromEntries(columns);
}

function call(node: ts.Expression | undefined, method: string, arity: number) {
  if (
    !node ||
    !ts.isCallExpression(node) ||
    node.arguments.length !== arity ||
    !ts.isPropertyAccessExpression(node.expression) ||
    node.expression.name.text !== method ||
    node.expression.questionDotToken ||
    node.questionDotToken
  )
    return;
  return { target: node.expression.expression, args: node.arguments };
}

function listQuery(
  handler: ts.FunctionLikeDeclaration,
  expression: ts.Expression,
) {
  const names = parameterNames(handler);
  const args = names.get("args");
  const db = names.get("db");
  const restrict = names.get("restrict");
  const body = handler.body;
  if (
    !args ||
    !db ||
    !restrict ||
    !body ||
    !ts.isBlock(body) ||
    body.statements.length !== 2 ||
    handler.asteriskToken ||
    handler.parameters.length !== 1 ||
    handler.parameters[0].initializer ||
    !ts.isObjectBindingPattern(handler.parameters[0].name) ||
    handler.parameters[0].name.elements.length !== names.size
  )
    return;
  const limitCall = call(call(expression, "execute", 0)?.target, "limit", 1);
  if (!limitCall) return;
  const argument = member(limitCall.args[0], args);
  if (!argument) return;
  const limit = limitGuard(body.statements[0], args, argument);
  if (!limit) return;
  const order: { column: string; direction: "asc" | "desc" }[] = [];
  let target = limitCall.target;
  for (;;) {
    const item = call(target, "orderBy", 1) ?? call(target, "orderBy", 2);
    if (!item) break;
    const column = literal(item.args[0]);
    const direction = item.args.length === 1 ? "asc" : literal(item.args[1]);
    if (
      !column ||
      !/^(?:\w+\.)?\w+$/.test(column) ||
      (direction !== "asc" && direction !== "desc")
    )
      return;
    order.unshift({ column, direction });
    target = item.target;
  }
  const selected = call(target, "select", 1);
  const select = selectColumns(selected?.args[0]);
  if (!selected || !select) return;
  const restricted = selected.target;
  if (
    !ts.isCallExpression(restricted) ||
    restricted.questionDotToken ||
    !ts.isIdentifier(restricted.expression) ||
    restricted.expression.text !== restrict ||
    restricted.arguments.length < 1 ||
    restricted.arguments.length > 2
  )
    return;
  const override = literal(restricted.arguments[1]);
  if (restricted.arguments.length === 2 && !override) return;
  const from = call(restricted.arguments[0], "selectFrom", 1);
  const table = literal(from?.args[0]);
  if (
    !from ||
    !ts.isIdentifier(from.target) ||
    from.target.text !== db ||
    !table ||
    !/^(?:\w+\.)?\w+(?: as \w+)?$/.test(table)
  )
    return;
  const qualifier = table.split(/ as |\./).at(-1);
  for (const column of [
    ...Object.values(select),
    ...order.map((item) => item.column),
    ...(override ? [override] : []),
  ]) {
    if (column.includes(".") && !column.startsWith(qualifier + ".")) return;
  }
  return {
    kind: "list" as const,
    table,
    select,
    order,
    limit,
    ...(override && { override }),
  };
}

export function returned(node: ts.FunctionLikeDeclaration) {
  const body = node.body;
  if (!body || !ts.isBlock(body)) return body;
  const end = body.statements.at(-1);
  return end && ts.isReturnStatement(end) ? end.expression : undefined;
}

export function readLegacyQuery(
  checker: ts.TypeChecker,
  handler: ts.Node | undefined,
): LegacyIndexQuery {
  if (
    !handler ||
    !(
      ts.isArrowFunction(handler) ||
      ts.isFunctionExpression(handler) ||
      ts.isMethodDeclaration(handler)
    )
  ) {
    return {
      kind: "unknown",
      reason: "Use a static handler for this field.",
      refused: false,
    };
  }
  const value = returned(handler);
  if (value) {
    const node = staticValue(checker, value);
    const fixed = constant(node);
    if (
      fixed !== undefined &&
      handler.body &&
      (!ts.isBlock(handler.body) || handler.body.statements.length === 1) &&
      !handler.asteriskToken &&
      !handler.parameters.length
    ) {
      return { kind: "constant", constant: fixed };
    }
    const list = listQuery(handler, node);
    if (list) return list;
  }
  const restrict = parameterNames(handler).get("restrict");
  let override: string | undefined;
  const evidence = { refused: false };
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === restrict
    ) {
      override = literal(node.arguments[1]);
      if (node.arguments.length > 1 && !override) evidence.refused = true;
    }
    if (
      ts.isTaggedTemplateExpression(node) ||
      (ts.isCallExpression(node) &&
        ts.isPropertyAccessExpression(node.expression) &&
        /^(?:raw|selectFrom|execute|orderBy|\w*[Jj]oin)$/.test(
          node.expression.name.text,
        ))
    )
      evidence.refused = true;
    ts.forEachChild(node, visit);
  };
  visit(handler);
  return {
    kind: "unknown",
    refused: evidence.refused,
    ...(override && { override }),
    reason: evidence.refused
      ? "Replace dynamic SQL, joins or unchecked ordering with an explicit source plan and a bounded list."
      : "Provide a checked source and identity for this handler. A query builder alone cannot prove how rows are derived.",
  };
}
