import type { Expression } from "kysely";
import type {
  IndexField,
  IndexPath,
  IndexSourceDocument,
} from "../contract.js";
import { checkName, ModelIndexError, record } from "../model/error.js";
import type { IndexExpression, IndexReference } from "../model/expressions.js";
import { decodeScalar, readPath } from "../model/input.js";
import { ModelReferences } from "../model/references.js";
import { schemaForModule, type Location } from "../model/schema.js";
import { checkKeys, fail, isList, same } from "./checks.js";
import type { SourceModule } from "./plan.js";

declare const projectionValue: unique symbol;
export interface AmountPart {
  readonly [projectionValue]: "amount";
}
interface Conversion {
  readonly scale: number;
  readonly onNull?: "skip" | "reject";
}
export interface AmountContext {
  readonly amount: (
    field: { readonly value: Expression<number | null> },
    options: Conversion,
  ) => { readonly unit: AmountPart; readonly minor: AmountPart };
}
type Part = "unit" | "minor";
type AmountColumn = IndexReference & {
  readonly optional: readonly number[];
  readonly amount: {
    readonly version: 1;
    readonly part: Part;
    readonly scale: number;
    readonly onNull: "skip" | "reject";
  };
};

const unitField: IndexField = {
  type: "String",
  codec: "text-v1",
  nullable: false,
};
const minorField: IndexField = {
  type: "integerString",
  codec: "bigint-v1",
  nullable: false,
};

export function isAmountColumn(
  expr: IndexExpression | undefined,
): expr is AmountColumn {
  return expr?.kind === "reference" && Object.hasOwn(expr, "amount");
}

function checkScale(value: number, path: IndexPath) {
  if (
    !Number.isSafeInteger(value) ||
    value < 0 ||
    Number("1e-" + String(value)) === 0
  )
    fail(
      "INPUT",
      "An Amount scale must be a nonnegative integer within binary64's decimal range.",
      path,
    );
}

function requireAmount(location: Location) {
  if (
    location.alias !== "doc" ||
    location.type.kind !== "scalar" ||
    location.type.name !== "Amount"
  )
    fail("SOURCE", "Use an Amount scalar from the bound model.", location.path);
}

export function projectedColumns(
  model: SourceModule,
  callback: (context: never) => unknown,
): Record<string, IndexExpression> {
  const refs = new ModelReferences(schemaForModule(model));
  const conversions = new Map<unknown, AmountColumn>();
  function amount(field: unknown, options: Conversion) {
    const location = refs.locate(field);
    requireAmount(location);
    const { path, optional } = location;
    checkKeys(options, ["scale", "onNull"], path, "INPUT");
    checkScale(options.scale, path);
    if (
      options.onNull !== undefined &&
      !["skip", "reject"].includes(options.onNull)
    )
      fail("INPUT", "Choose skip or reject for a missing Amount.", path);
    const onNull = options.onNull ?? "reject";
    function slot(part: Part) {
      const token = Object.freeze({});
      conversions.set(token, {
        kind: "reference",
        alias: "doc",
        path,
        optional,
        field: part === "unit" ? unitField : minorField,
        amount: { version: 1, part, scale: options.scale, onNull },
      });
      return token;
    }
    return Object.freeze({ unit: slot("unit"), minor: slot("minor") });
  }
  const values = record(
    callback({ doc: refs.doc, eb: refs.eb, amount } as never),
    ["sources"],
    undefined,
    "REFERENCE",
  );
  if (!Object.keys(values).length)
    fail("SOURCE", "Expected at least one named expression.", ["sources"]);
  return Object.fromEntries(
    Object.entries(values).map(([name, value]) => {
      const path = ["sources", name];
      checkName(name, path);
      return [name, conversions.get(value) ?? refs.expression(value, path)];
    }),
  );
}

export function validateAmountColumn(
  column: AmountColumn,
  model?: SourceModule,
) {
  const path = ["sources", "amount"];
  checkKeys(
    column,
    ["kind", "alias", "path", "optional", "field", "amount"],
    path,
    "SOURCE",
  );
  checkKeys(
    column.amount,
    ["version", "part", "scale", "onNull"],
    path,
    "SOURCE",
  );
  const { part, version, scale, onNull } = column.amount;
  checkScale(scale, path);
  if (
    !Object.is(version, 1) ||
    !["minor", "unit"].includes(part) ||
    !["skip", "reject"].includes(onNull) ||
    !same(column.field, part === "unit" ? unitField : minorField) ||
    column.alias !== "doc" ||
    !isList(column.path) ||
    column.path.length < 3 ||
    column.path[0] !== "state" ||
    !["global", "local"].includes(column.path[1]) ||
    !isList(column.optional) ||
    column.optional.some(
      (index, i, all) =>
        !Number.isInteger(index) ||
        index < 1 ||
        index >= column.path.length ||
        (i > 0 && index <= all[i - 1]),
    )
  )
    fail("SOURCE", "Invalid Amount conversion or binding.", path);
  for (const name of column.path.slice(2)) checkName(name, path);
  if (model) {
    const location = schemaForModule(model).locate(column.path);
    requireAmount(location);
    if (!same(column.optional, location.optional))
      fail("SOURCE", "Amount nullability changed.", column.path);
  }
}

function minorUnits(value: unknown, scale: number, path: IndexPath): string {
  const invalid = (): never => {
    throw new ModelIndexError(
      "INPUT",
      "The Amount cannot be converted to minor units without precision loss.",
      [...path, "value"],
    );
  };
  if (typeof value !== "number" || !Number.isFinite(value)) return invalid();
  const [mantissa, exponent = "0"] = value.toString().split("e");
  const [whole, fraction = ""] = mantissa.split(".");
  const places = scale + Number(exponent) - fraction.length;
  if (places < 0) return invalid();
  const minor = BigInt(whole + fraction) * 10n ** BigInt(places);
  const major = (n: bigint) => Number(n.toString() + "e-" + String(scale));
  if (
    !Number.isSafeInteger(Number(minor)) ||
    major(minor) !== value ||
    major(minor - 1n) === value ||
    major(minor + 1n) === value
  )
    return invalid();
  return minor.toString();
}

export function amountValue(
  column: AmountColumn,
  doc: IndexSourceDocument,
): string | undefined {
  const { value } = readPath(doc, column);
  const { path, amount } = column;
  if (value == null && amount.onNull === "skip") return;
  const fields = record(value, path, ["unit", "value"]);
  const unit = decodeScalar(unitField, {
    value: fields.unit,
    path: [...path, "unit"],
  });
  if (typeof unit !== "string" || !unit || unit.trim() !== unit)
    throw new ModelIndexError(
      "INPUT",
      "An Amount needs a nonempty canonical unit.",
      [...path, "unit"],
    );
  const minor = minorUnits(fields.value, amount.scale, path);
  return amount.part === "unit" ? unit : minor;
}
