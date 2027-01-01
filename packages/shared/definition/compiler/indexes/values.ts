import { z } from "zod";
import type {
  IndexField,
  IndexHandle,
  IndexHit,
  IndexIdentity,
  IndexKeyField,
  IndexScalar,
} from "./contract.js";

const utcInstant = z.iso.datetime();
const calendarDay = z.iso.date();
const utf8 = new TextEncoder();
const integerPattern = /^(?:0|-?[1-9][0-9]*)$/;

function normalizeInstant(value: string): string {
  const time = value.slice(0, -1);
  if (!time.includes(".")) return time + "Z";
  const fraction = time.slice(20).replace(/0+$/u, "");
  return time.slice(0, 19) + (fraction ? "." + fraction : "") + "Z";
}

function validFixed(field: IndexField, value: string): boolean {
  const scale = field.scale;
  if (scale === undefined || !Number.isSafeInteger(scale) || scale < 0)
    return false;
  const parts = value.split(".");
  if (parts.length !== (scale === 0 ? 1 : 2)) return false;
  const [whole, fraction = ""] = parts;
  if (fraction.length !== scale || /[^0-9]/u.test(fraction)) return false;
  if (!/^-?(?:0|[1-9][0-9]*)$/u.test(whole)) return false;
  if (whole === "-0" && !/[1-9]/u.test(fraction)) return false;
  const digits = whole.replace(/^(-?0|-)/u, "").length + scale;
  return field.precision === undefined || digits <= field.precision;
}

export function normalizeIndexScalar(
  field: IndexField,
  value: unknown,
): IndexScalar {
  if (value === null && field.nullable) return null;
  switch (field.codec) {
    case "boolean-v1":
      if (typeof value === "boolean") return value;
      break;
    case "int-v1":
      if (
        typeof value === "number" &&
        Number.isInteger(value) &&
        value >= -2147483648 &&
        value <= 2147483647
      )
        return value === 0 ? 0 : value;
      break;
    case "float-v1":
      if (typeof value === "number" && Number.isFinite(value))
        return value === 0 ? 0 : value;
      break;
    case "text-v1":
      if (typeof value === "string" && !/[\uD800-\uDFFF]/u.test(value))
        return value;
      break;
    case "enum-v1":
      if (typeof value === "string" && field.enumValues?.includes(value))
        return value;
      break;
    case "date-v1":
    case "datetime-v1":
      if (typeof value === "string" && utcInstant.safeParse(value).success)
        return normalizeInstant(value);
      break;
    case "day-v1":
      if (typeof value === "string" && calendarDay.safeParse(value).success)
        return value;
      break;
    case "bigint-v1":
      if (typeof value === "string" && integerPattern.test(value)) return value;
      break;
    case "decimal-v1":
      if (typeof value === "string" && validFixed(field, value)) return value;
      break;
  }
  throw new TypeError("Invalid value for index codec " + field.codec);
}

function compareText(left: string, right: string): number {
  if (left === right) return 0;
  // UTF-8 sorts by scalar value. Match TextEncoder on unpaired surrogates.
  const end = Math.min(left.length, right.length);
  for (let i = 0; i < end; i++) {
    const a = left.codePointAt(i)!;
    const b = right.codePointAt(i)!;
    if (a !== b) {
      const x = a >= 0xd800 && a <= 0xdfff ? 0xfffd : a;
      const y = b >= 0xd800 && b <= 0xdfff ? 0xfffd : b;
      if (x !== y) return x - y;
    }
    if (a > 0xffff) i++;
  }
  return left.length - right.length;
}

export function compareIndexValues(
  field: IndexField,
  left: IndexScalar,
  right: IndexScalar,
): number {
  if (left === right) return 0;
  if (left === null || right === null) {
    const nullFirst = !("nulls" in field && field.nulls === "last");
    return (left === null) === nullFirst ? -1 : 1;
  }
  if (typeof left === "string" && typeof right === "string") {
    switch (field.codec) {
      case "enum-v1":
        if (field.enumOrder)
          return field.enumOrder.indexOf(left) - field.enumOrder.indexOf(right);
        break;
      case "bigint-v1":
      case "decimal-v1": {
        const a = BigInt(left.replace(".", ""));
        const b = BigInt(right.replace(".", ""));
        return a === b ? 0 : a < b ? -1 : 1;
      }
      case "date-v1":
      case "datetime-v1":
        return compareText(
          normalizeInstant(left).slice(0, -1),
          normalizeInstant(right).slice(0, -1),
        );
    }
    return compareText(left, right);
  }
  return left < right ? -1 : 1;
}

function compareIdentity(left?: IndexIdentity, right?: IndexIdentity): number {
  if (left === right) return 0;
  if (left === undefined || right === undefined)
    return left === undefined ? -1 : 1;
  const a = typeof left === "string" ? [left] : left;
  const b = typeof right === "string" ? [right] : right;
  for (let j = 0; j < Math.min(a.length, b.length); j++) {
    const compared = compareText(a[j], b[j]);
    if (compared) return compared;
  }
  return a.length - b.length;
}

const privateIdentities = new WeakMap<IndexHit, readonly string[]>();

export function identifyIndexHit(
  hit: IndexHit,
  identity: readonly string[] | IndexHit,
): IndexHit {
  const fields = "key" in identity ? privateIdentities.get(identity) : identity;
  if (fields?.length) privateIdentities.set(hit, fields);
  return hit;
}

/** Copy only the fields needed to resume a sorted traversal. */
export function indexHitPosition(hit: IndexHit): IndexHit {
  const { key, documentId, branch, itemId, arm, score, distance } = hit;
  return identifyIndexHit(
    {
      key: [...key],
      ...(documentId !== undefined && { documentId }),
      ...(branch !== undefined && { branch }),
      ...(itemId !== undefined && {
        itemId: typeof itemId === "string" ? itemId : [...itemId],
      }),
      ...(arm !== undefined && { arm }),
      ...(score !== undefined && { score }),
      ...(distance !== undefined && { distance }),
    },
    hit,
  );
}

/** Additional retained bytes for the private tie-breaker, excluding the public hit. */
export function indexHitRetentionBytes(hit: IndexHit): number {
  const fields = privateIdentities.get(hit);
  return (
    fields?.reduce((bytes, field) => bytes + 32 + 2 * field.length, 64) ?? 0
  );
}

export function compareIndexHits(
  handle: IndexHandle,
  left: IndexHit,
  right: IndexHit,
): number {
  if (
    left.score !== undefined &&
    right.score !== undefined &&
    left.score !== right.score
  )
    return right.score - left.score;
  if (
    left.distance !== undefined &&
    right.distance !== undefined &&
    left.distance !== right.distance
  )
    return left.distance - right.distance;
  for (let i = 0; i < handle.key.length; i++) {
    const field = handle.key[i];
    const a = left.key[i],
      b = right.key[i];
    const cmp = compareIndexValues(field, a, b);
    if (cmp)
      return a !== null && b !== null && field.direction === "desc"
        ? -cmp
        : cmp;
  }
  return (
    (left.arm ?? 0) - (right.arm ?? 0) ||
    compareIdentity(left.documentId, right.documentId) ||
    compareIdentity(left.itemId, right.itemId) ||
    compareIdentity(left.branch, right.branch) ||
    compareIdentity(privateIdentities.get(left), privateIdentities.get(right))
  );
}

function floatBytes(value: number): Uint8Array {
  const bytes = new Uint8Array(8);
  new DataView(bytes.buffer).setFloat64(0, value);
  if (value < 0) return bytes.map((b) => 255 - b);
  bytes[0] ^= 128;
  return bytes;
}

function exactBytes(value: string): Uint8Array {
  const negative = value[0] === "-";
  const digits = utf8.encode(value.replace(/^-/u, "").replace(".", ""));
  const bytes = new Uint8Array(5 + digits.length);
  bytes[0] = 1;
  new DataView(bytes.buffer).setUint32(1, digits.length);
  bytes.set(digits, 5);
  if (!negative) return bytes;
  bytes[0] = 255;
  return bytes.map((b) => 255 - b);
}

function valueBytes(
  field: IndexField,
  value: NonNullable<IndexScalar>,
): Uint8Array {
  if (typeof value === "number") return floatBytes(value);
  if (typeof value === "boolean") return Uint8Array.of(value ? 1 : 0);
  if (field.codec === "enum-v1" && field.enumOrder)
    return floatBytes(field.enumOrder.indexOf(value));
  if (field.codec === "bigint-v1" || field.codec === "decimal-v1")
    return exactBytes(value);
  if (field.codec === "date-v1" || field.codec === "datetime-v1")
    return utf8.encode(value.slice(0, -1));
  return utf8.encode(value);
}

/** A zero terminator sorts a prefix before its extensions. Escape embedded zero
 * bytes and invert the entire framed value for descending components. */
export function encodeIndexKey(
  fields: readonly IndexKeyField[],
  key: readonly IndexScalar[],
): Uint8Array {
  if (key.length > fields.length)
    throw new RangeError("Index key exceeds its declared length");
  const bytes: number[] = [];
  for (let i = 0; i < key.length; i++) {
    const field = fields[i];
    const value = normalizeIndexScalar(field, key[i]);
    if (value === null) {
      if (field.nulls === "skip")
        throw new TypeError("Null is not retained by this index");
      bytes.push(field.nulls === "first" ? 0 : 2);
      continue;
    }
    bytes.push(1);
    const mask = field.direction === "asc" ? 0 : 255;
    for (const b of valueBytes(field, value)) {
      bytes.push(b ^ mask);
      if (b === 0) bytes.push(255 ^ mask);
    }
    bytes.push(mask, mask);
  }
  return Uint8Array.from(bytes);
}
