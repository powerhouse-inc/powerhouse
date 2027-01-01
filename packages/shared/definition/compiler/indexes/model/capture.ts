import type { DefinitionPath } from "../../../../document-model/index.js";
import type { IndexField, IndexPath, IndexScalar } from "../contract.js";
import { array, ModelIndexError, record } from "./error.js";

export type ReferenceBinding = {
  readonly alias: string;
  readonly path: IndexPath;
  readonly field: IndexField;
  readonly optional?: readonly number[];
};
export type IndexReference = { readonly kind: "reference" } & ReferenceBinding;
export type IndexExpression =
  | IndexReference
  | {
      readonly kind: "literal";
      readonly value: IndexScalar;
      readonly field: IndexField;
    }
  | {
      readonly kind: "operation";
      readonly op: string;
      readonly args: readonly IndexExpression[];
      readonly field: IndexField;
      readonly version: 1;
      readonly timeZoneDatabase?: string;
    };

export type ExpressionDraft =
  | IndexReference
  | { readonly kind: "literal"; readonly value: IndexScalar }
  | {
      readonly kind: "operation";
      readonly op: string;
      readonly args: readonly ExpressionDraft[];
    };

export type ResolveIndexReference = (
  table: string | undefined,
  name: string,
  node: unknown,
) => ReferenceBinding;

function invalid(message: string, path: DefinitionPath): never {
  throw new ModelIndexError("EXPRESSION", message, path);
}

function expect(
  node: unknown,
  kind: string,
  keys: readonly string[],
  path: DefinitionPath,
) {
  const data = record(node, path, ["kind", ...keys], "EXPRESSION");
  if (data.kind !== kind) invalid(`Expected ${kind}.`, path);
  return data;
}

function identifier(value: unknown, path: DefinitionPath): string {
  const { name } = expect(value, "IdentifierNode", ["name"], path);
  if (typeof name !== "string" || !name)
    invalid("Expected a static column or source name.", path);
  return name;
}

function literal(value: unknown, path: DefinitionPath): ExpressionDraft {
  if (
    value !== null &&
    typeof value !== "string" &&
    typeof value !== "boolean" &&
    (typeof value !== "number" || !Number.isFinite(value))
  ) {
    invalid("Expected a scalar literal.", path);
  }
  return { kind: "literal", value };
}

function operation(
  op: string,
  args: readonly ExpressionDraft[],
): ExpressionDraft {
  return { kind: "operation", op, args };
}

const binary = new Set([
  "=",
  "!=",
  "<>",
  "<",
  ">",
  "<=",
  ">=",
  "is",
  "is not",
  "+",
  "-",
  "*",
  "/",
  "in",
  "not in",
  "and",
  "or",
]);
const textFunctions = [
  "lower",
  "upper",
  "trim",
  "concat",
  "calendar_day",
  "to_decimal",
  "divide_decimal",
] as const;
const numberFunctions = ["year", "to_float"] as const;
export type TextFunction = (typeof textFunctions)[number];
export type NumberFunction = (typeof numberFunctions)[number];

const functions = new Set([
  "is_missing",
  "coalesce",
  ...textFunctions,
  ...numberFunctions,
]);

export function captureIndexExpression(
  node: unknown,
  resolve: ResolveIndexReference,
): ExpressionDraft {
  let remaining = 4096;
  function visit(value: unknown, path: DefinitionPath): ExpressionDraft {
    if (path.length > 96 || --remaining < 0)
      throw new ModelIndexError(
        "LIMIT",
        "Expression exceeds the supported depth or node count.",
        path,
      );
    const { kind } = record(value, path, undefined, "EXPRESSION");
    if (typeof kind !== "string")
      invalid("Expected a Kysely expression node.", path);
    const shape = (...keys: string[]) => expect(value, kind, keys, path);
    const child = (entry: unknown, name: string | number) =>
      visit(entry, [...path, name]);
    switch (kind) {
      case "ReferenceNode": {
        const { column, table } = shape("column", "table");
        const field = identifier(
          expect(column, "ColumnNode", ["column"], path).column,
          path,
        );
        const source =
          table === undefined
            ? undefined
            : identifier(
                expect(
                  expect(table, "TableNode", ["table"], path).table,
                  "SchemableIdentifierNode",
                  ["identifier"],
                  path,
                ).identifier,
                path,
              );
        return { kind: "reference", ...resolve(source, field, value) };
      }
      case "ValueNode": {
        const { value: scalar, immediate } = shape("value", "immediate");
        if (immediate !== undefined && typeof immediate !== "boolean")
          invalid("Invalid immediate literal marker.", path);
        return literal(scalar, path);
      }
      case "ParensNode":
        return child(shape("node").node, "node");
      case "AndNode":
      case "OrNode": {
        const { left, right } = shape("left", "right");
        return operation(kind === "AndNode" ? "and" : "or", [
          child(left, "left"),
          child(right, "right"),
        ]);
      }
      case "UnaryOperationNode": {
        const { operator, operand } = shape("operator", "operand");
        if (
          expect(operator, "OperatorNode", ["operator"], path).operator !==
          "not"
        )
          invalid("Only Boolean negation is supported.", path);
        return operation("not", [child(operand, "operand")]);
      }
      case "BinaryOperationNode": {
        const { leftOperand, rightOperand, operator } = shape(
          "leftOperand",
          "rightOperand",
          "operator",
        );
        const op = expect(
          operator,
          "OperatorNode",
          ["operator"],
          path,
        ).operator;
        if (typeof op !== "string" || !binary.has(op))
          invalid(`Unsupported binary operator ${String(op)}.`, path);
        const left = child(leftOperand, "leftOperand");
        if (op === "in" || op === "not in") {
          const list = record(
            rightOperand,
            [...path, "rightOperand"],
            ["kind", "values"],
            "EXPRESSION",
          );
          if (
            list.kind !== "PrimitiveValueListNode" &&
            list.kind !== "ValueListNode"
          )
            invalid("Use a finite value list for membership.", path);
          const items = array(list.values, path, "EXPRESSION");
          if (items.length > remaining)
            throw new ModelIndexError(
              "LIMIT",
              "Too many membership values.",
              path,
            );
          const args =
            list.kind === "PrimitiveValueListNode"
              ? items.map((entry, index) => literal(entry, [...path, index]))
              : items.map(child);
          if (list.kind === "PrimitiveValueListNode") remaining -= items.length;
          return operation(op, [left, ...args]);
        }
        return operation(op === "<>" ? "!=" : op, [
          left,
          child(rightOperand, "rightOperand"),
        ]);
      }
      case "FunctionNode": {
        const { func, arguments: args } = shape("func", "arguments");
        if (typeof func !== "string" || !functions.has(func))
          invalid(
            `Unsupported function ${String(func)}. Use a registered function or index.compute.`,
            path,
          );
        return operation(func, array(args, path, "EXPRESSION").map(child));
      }
      case "CaseNode": {
        const data = shape("value", "when", "else", "isStatement");
        if (data.isStatement !== false && data.isStatement !== undefined)
          invalid("Use a case expression ending with .end().", path);
        const subject =
          data.value === undefined ? undefined : child(data.value, "value");
        const args: ExpressionDraft[] = [];
        for (const [i, branch] of array(
          data.when,
          path,
          "EXPRESSION",
        ).entries()) {
          const { condition, result } = expect(
            branch,
            "WhenNode",
            ["condition", "result"],
            [...path, "when", i],
          );
          const test = visit(condition, [...path, "when", i, "condition"]);
          args.push(
            subject ? operation("=", [subject, test]) : test,
            visit(result, [...path, "when", i, "result"]),
          );
        }
        args.push(
          data.else === undefined
            ? literal(null, path)
            : child(data.else, "else"),
        );
        return operation("case", args);
      }
      default:
        return invalid(
          `Unsupported expression node ${kind}. Use references, eb.val or a registered expression.`,
          path,
        );
    }
  }
  return visit(node, []);
}
