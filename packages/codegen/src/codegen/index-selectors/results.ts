import type { IndexSelectorExpression as Expr } from "document-model";
import { ts } from "ts-morph";
import type { SourceGraph } from "./source.js";
import { SourceIssue, type Member, type SelectorFunction } from "./source.js";

function enumValues(graph: SourceGraph, field: ts.Expression) {
  let declaration = graph.resolve(field);
  if (
    ts.isCallExpression(declaration) &&
    ts.isPropertyAccessExpression(declaration.expression) &&
    declaration.expression.name.text === "ref" &&
    declaration.arguments.length > 0
  ) {
    declaration = graph.resolve(declaration.arguments[0]);
  }
  if (
    !ts.isCallExpression(declaration) ||
    !ts.isPropertyAccessExpression(declaration.expression) ||
    declaration.expression.name.text !== "enum" ||
    declaration.arguments.length < 2
  )
    return;
  const options = graph.resolve(declaration.arguments[1]);
  if (!ts.isObjectLiteralExpression(options)) return;
  const values = graph.fields(options).get("values");
  const list = values && graph.resolve(values);
  if (!list || !ts.isArrayLiteralExpression(list)) return;
  const domain = new Set<string>();
  // Only membership matters here. Visit a reused tuple once, even if
  // several nested spreads contribute it to the domain.
  const lists = new Set([list]);
  for (const tuple of lists) {
    for (const element of tuple.elements) {
      if (ts.isSpreadElement(element)) {
        const nested = graph.resolve(element.expression);
        if (!ts.isArrayLiteralExpression(nested)) return;
        lists.add(nested);
        continue;
      }
      let value = graph.resolve(element);
      if (ts.isObjectLiteralExpression(value)) {
        const name = graph.fields(value).get("name");
        if (!name) return;
        value = graph.resolve(name);
      }
      if (!ts.isStringLiteralLike(value)) return;
      domain.add(value.text);
    }
  }
  return domain;
}

export function checkReturn(
  graph: SourceGraph,
  fn: SelectorFunction,
  body: Expr,
  options: ReadonlyMap<string, Member>,
  many: boolean,
) {
  const key = options.get("key");
  const tuple = key && graph.resolve(key);
  const include = options.get("include");
  const payload = include && graph.fields(include);
  const id = options.get("id");
  const idType = id && graph.resolve(id);
  const identity =
    idType && ts.isArrayLiteralExpression(idType) ? idType.elements : undefined;
  const domains =
    tuple &&
    ts.isArrayLiteralExpression(tuple) &&
    !tuple.elements.some(ts.isSpreadElement)
      ? tuple.elements.map((field) => enumValues(graph, field))
      : undefined;

  function reject(message: string): never {
    throw new SourceIssue(
      fn,
      message,
      "SELECTOR",
      "Return the declared key tuple and include only the declared identity and value fields.",
    );
  }
  type Expected =
    | "list"
    | "flat"
    | "row"
    | "tuple"
    | "value"
    | "identity"
    | "id"
    | "scalar"
    | number;
  type Slots = readonly (Expr | undefined)[];
  let remaining = 8192;
  function check(expr: Expr, expected: Expected, slots: Slots) {
    if (--remaining < 0)
      throw new SourceIssue(
        fn,
        "Result analysis exceeded the selector budget.",
        "LIMIT",
      );
    if (expr[0] === "bind") {
      return check(expr[2], expected, [...slots, ...expr[1]]);
    }
    if (expr[0] === "slot") {
      const binding = slots[expr[1]];
      if (binding) check(binding, expected, slots.slice(0, expr[1]));
      return;
    }
    if (expr[0] === "if") {
      check(expr[2], expected, slots);
      check(expr[3], expected, slots);
      return;
    }
    if (expr[0] === "missing") reject("A selector cannot return undefined.");
    if (
      typeof expected === "number" ||
      expected === "id" ||
      expected === "scalar"
    ) {
      if (expr[0] === "object" || expr[0] === "array")
        reject("Expected a scalar selector component.");
      if (
        expected === "id" &&
        expr[0] === "literal" &&
        (typeof expr[1] !== "string" || !expr[1])
      )
        reject("A selector ID must be a nonempty string.");
      const domain =
        typeof expected === "number" ? domains?.[expected] : undefined;
      if (
        domain &&
        expr[0] === "literal" &&
        expr[1] !== null &&
        (typeof expr[1] !== "string" || !domain.has(expr[1]))
      ) {
        reject(
          "Key component " +
            expected +
            " is outside the enum domain " +
            [...domain].join(", ") +
            ".",
        );
      }
      return;
    }
    if (expected === "flat") expected = expr[0] === "object" ? "row" : "list";
    if (expr[0] === "literal") {
      if (!many && expr[1] === null && expected === (payload ? "row" : "tuple"))
        return;
      reject("Selector returned a scalar instead of a " + expected + ".");
    }
    if (expr[0] === "iterate" && expected === "list") {
      if (expr[1] === "some" || expr[1] === "every")
        reject("A computeMany selector must return a list of rows.");
      if (expr[1] === "map" || expr[1] === "flatMap") {
        check(expr[3], expr[1] === "map" ? "row" : "flat", [
          ...slots,
          undefined,
          undefined,
          undefined,
        ]);
      }
      return;
    }
    if (expr[0] === "array") {
      if (expected === "list") {
        for (const item of expr[1]) check(item, "row", slots);
      } else if (expected === "identity") {
        if (
          identity &&
          !identity.some(ts.isSpreadElement) &&
          identity.length !== expr[1].length
        )
          reject(
            "The selector returned an ID with the wrong number of components.",
          );
        for (const item of expr[1]) check(item, "id", slots);
      } else if (expected === "tuple") {
        if (domains && domains.length !== expr[1].length)
          reject(
            "The selector returned a key with the wrong number of components.",
          );
        expr[1].forEach((item, i) => check(item, i, slots));
      } else reject("Expected a selector " + expected + " record.");
    } else if (expr[0] === "object") {
      if (expected !== "row" && expected !== "value")
        reject("Expected a selector " + expected + ".");
      const names =
        expected === "value"
          ? [...(payload?.keys() ?? [])]
          : ["key", ...(many ? ["id"] : []), ...(payload ? ["value"] : [])];
      const fields = new Map(expr[1]);
      if (
        names.length !== fields.size ||
        names.some((name) => !fields.has(name))
      )
        reject(
          "Selector " +
            expected +
            " must have exactly " +
            names.join(", ") +
            ".",
        );
      if (expected === "row") {
        check(fields.get("key")!, "tuple", slots);
        if (many) check(fields.get("id")!, identity ? "identity" : "id", slots);
        if (payload) check(fields.get("value")!, "value", slots);
      } else for (const field of fields.values()) check(field, "scalar", slots);
    }
  }
  check(body, many ? "list" : payload ? "row" : "tuple", [undefined]);
}
