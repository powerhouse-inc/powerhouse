import type { IndexField, IndexScalar } from "../contract.js";
import { compareIndexValues, normalizeIndexScalar } from "../values.js";
import { checkKeys, fail, reject, same } from "./checks.js";
import type { Aggregate, Measure } from "./plan.js";

const integerString = { type: "integerString", codec: "bigint-v1" };
const int32 = { type: "Int", codec: "int-v1" };

export function measureField(
  fn: Aggregate["fn"],
  input: IndexField | undefined,
  grouped: boolean,
  options: Measure = {},
): IndexField {
  checkKeys(
    options,
    ["unit", "encoding", "scale", "precision", "rounding"],
    ["measures"],
    "GRAIN",
  );
  if (!["count", "min", "max", "sum", "avg"].includes(fn))
    fail("EXPRESSION", `Unsupported aggregate ${fn}.`);
  if (
    options.unit !== undefined &&
    (typeof options.unit !== "string" || !options.unit || fn === "count")
  )
    fail("GRAIN", "A measure unit must reference a selected grouping column.", [
      "measures",
    ]);
  if (
    options.encoding !== undefined &&
    (!["int32", "integerString"].includes(options.encoding) ||
      (fn !== "count" &&
        !(
          fn === "sum" && ["int-v1", "bigint-v1"].includes(input?.codec ?? "")
        )))
  )
    fail("GRAIN", "Only integer sums and counts accept an encoding override.", [
      "measures",
    ]);
  const exactAverage = fn === "avg" && input?.codec !== "float-v1";
  if (
    !exactAverage &&
    (options.rounding !== undefined ||
      options.scale !== undefined ||
      options.precision !== undefined)
  )
    fail("GRAIN", "Scale, precision and rounding apply to exact averages.", [
      "measures",
    ]);
  const integer = options.encoding === "int32" ? int32 : integerString;
  if (fn === "count") return { ...integer, nullable: false };
  if (!input) fail("EXPRESSION", `${fn} needs one measure input.`);
  const nullable = !grouped || input.nullable;
  if (fn === "min" || fn === "max") return { ...input, nullable };
  if (!["int-v1", "bigint-v1", "decimal-v1", "float-v1"].includes(input.codec))
    fail("GRAIN", `${fn} needs a numeric input.`, ["measures"]);
  if (input.codec === "float-v1") return { ...input, nullable };
  if (exactAverage) {
    const { rounding, scale, precision = 1000 } = options;
    if (
      rounding !== "halfEven" ||
      scale === undefined ||
      !Number.isSafeInteger(scale) ||
      scale < 0 ||
      !Number.isSafeInteger(precision) ||
      precision < 1 ||
      precision > 1000 ||
      scale > precision
    )
      fail(
        "GRAIN",
        "An exact average needs scale within precision 1..1000 and halfEven rounding.",
        ["measures"],
      );
    return { type: "Decimal", codec: "decimal-v1", precision, scale, nullable };
  }
  if (input.codec === "decimal-v1") return { ...input, nullable };
  return { ...integer, nullable };
}

function rounded(numerator: bigint, denominator: bigint): bigint {
  const positive = numerator < 0n ? -numerator : numerator;
  const q = positive / denominator;
  const remainder = (positive % denominator) * 2n;
  const adjusted =
    remainder > denominator || (remainder === denominator && q % 2n === 1n)
      ? q + 1n
      : q;
  return numerator < 0n ? -adjusted : adjusted;
}

function decimal(value: bigint, scale: number): string {
  if (!scale) return value.toString();
  const digits = (value < 0n ? -value : value)
    .toString()
    .padStart(scale + 1, "0");
  return (
    (value < 0n ? "-" : "") +
    digits.slice(0, -scale) +
    "." +
    digits.slice(-scale)
  );
}

function subnormalUnits(view: DataView, value: number): bigint {
  view.setFloat64(0, value);
  const bits = view.getBigUint64(0);
  const exponent = Number((bits >> 52n) & 2047n);
  const fraction = bits & ((1n << 52n) - 1n);
  const units = exponent
    ? ((1n << 52n) + fraction) << BigInt(exponent - 1)
    : fraction;
  return value < 0 ? -units : units;
}

function binary64(units: bigint, count: bigint): number {
  if (units === 0n) return 0;
  const magnitude = units < 0n ? -units : units;
  let shift = Math.max(
    0,
    magnitude.toString(2).length - count.toString(2).length - 52,
  );
  if (shift > 0 && magnitude < count << BigInt(shift + 52)) shift--;
  const roundedUnits = rounded(units, count << BigInt(shift));
  const result = Number(roundedUnits) * 2 ** (shift - 1074);
  if (!Number.isFinite(result)) reject("INDEX_OVERFLOW");
  return result === 0 ? 0 : result;
}

export type MeasureInput = IndexScalar | readonly IndexScalar[];

export class MeasureAccumulator {
  private readonly distinct?: Map<string, MeasureInput>;
  private readonly floats?: DataView;
  private count = 0n;
  private total = 0n;
  private extreme: IndexScalar = null;

  constructor(private readonly aggregate: Aggregate) {
    if (aggregate.distinct) this.distinct = new Map();
    if (
      aggregate.input?.field.codec === "float-v1" &&
      (aggregate.fn === "sum" || aggregate.fn === "avg")
    )
      this.floats = new DataView(new ArrayBuffer(8));
  }

  private consider(value: IndexScalar): void {
    if (value === null) return;
    const { field, fn } = this.aggregate;
    if (
      this.extreme === null ||
      compareIndexValues(field, value, this.extreme) * (fn === "min" ? -1 : 1) >
        0
    )
      this.extreme = value;
  }

  add(value: MeasureInput): void {
    if (value === null || (Array.isArray(value) && value.includes(null)))
      return;
    if (this.distinct) {
      const encoded = JSON.stringify(value);
      if (this.distinct.has(encoded)) return;
      this.distinct.set(encoded, value);
    }
    this.count++;
    const { fn } = this.aggregate;
    if (fn === "count") return;
    const scalar = value as IndexScalar;
    if (fn === "max" || fn === "min") this.consider(scalar);
    else
      this.total += this.floats
        ? subnormalUnits(this.floats, scalar as number)
        : BigInt(String(scalar).replace(".", ""));
  }

  merge(other: MeasureAccumulator): void {
    if (!same(this.aggregate, other.aggregate))
      reject("INDEX_EVALUATION_FAILED");
    if (other.distinct) {
      for (const value of other.distinct.values()) this.add(value);
      return;
    }
    this.count += other.count;
    this.total += other.total;
    this.consider(other.extreme);
  }

  finish(): IndexScalar {
    const { field, input, fn } = this.aggregate;
    if (fn === "min" || fn === "max") return this.extreme;
    if (fn !== "count" && !this.count) return null;
    let total = fn === "count" ? this.count : this.total;
    if (field.codec === "float-v1")
      return binary64(total, fn === "avg" ? this.count : 1n);
    if (field.codec === "int-v1") {
      if (total < -2147483648n || total > 2147483647n) reject("INDEX_OVERFLOW");
      return Number(total);
    }
    if (field.codec === "decimal-v1") {
      const scale = field.scale!;
      if (fn === "avg")
        total = rounded(
          total * 10n ** BigInt(scale),
          this.count * 10n ** BigInt(input?.field.scale ?? 0),
        );
      try {
        return normalizeIndexScalar(field, decimal(total, scale));
      } catch {
        return reject("INDEX_OVERFLOW");
      }
    }
    return total.toString();
  }
}
