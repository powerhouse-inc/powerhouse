import {
  encodeIndexKey,
  matchesIndexQuery,
  type IndexHandle,
  type IndexHit,
  type IndexKeyField,
  type NormalizedIndexQuery,
} from "document-model";

const identityField: IndexKeyField = {
  type: "String",
  codec: "text-v1",
  direction: "asc",
  nulls: "first",
  nullable: true,
};

export function rowKey(handle: IndexHandle, hit: IndexHit): Uint8Array {
  const key = encodeIndexKey(handle.key, hit.key);
  const id =
    hit.itemId === undefined
      ? []
      : typeof hit.itemId === "string"
        ? [hit.itemId]
        : hit.itemId;
  const identity = [hit.documentId ?? null, ...id];
  const suffix = encodeIndexKey(
    identity.map(() => identityField),
    identity,
  );
  const result = new Uint8Array(key.length + suffix.length);
  result.set(key);
  result.set(suffix, key.length);
  return result;
}

function successor(prefix: Uint8Array) {
  for (let i = prefix.length - 1; i >= 0; i--) {
    if (prefix[i] === 255) continue;
    const result = prefix.slice(0, i + 1);
    result[i]++;
    return result;
  }
  return undefined;
}

interface Window {
  start?: Uint8Array;
  end?: Uint8Array;
}

export function seekBounds(
  handle: IndexHandle,
  query: NormalizedIndexQuery,
): Window[] {
  const prefix = encodeIndexKey(handle.key, query.prefix);
  const values: Window = {
    start: prefix.length ? prefix : undefined,
    end: successor(prefix),
  };
  if (!query.range) return [values];
  const field = handle.key[query.prefix.length];
  const windows: Window[] = [];
  if (field.nullable && field.nulls !== "skip") {
    const key = [...query.prefix, null];
    const start = encodeIndexKey(handle.key, key);
    const end = successor(start);
    if (matchesIndexQuery(handle, { key }, query)) windows.push({ start, end });
    if (field.nulls === "first") values.start = end;
    else values.end = start;
  }
  for (const [op, value] of Object.entries(query.range)) {
    const larger = op === "gt" || op === "gte";
    if (value === null) {
      if (larger !== (field.nulls === "first")) return windows;
      continue;
    }
    const bytes = encodeIndexKey(handle.key, [...query.prefix, value]);
    const lower = larger !== (field.direction === "desc");
    const exclusive = op === "gt" || op === "lt";
    const boundary = lower === exclusive ? successor(bytes) : bytes;
    if (lower) values.start = boundary;
    else values.end = boundary;
  }
  return [...windows, values];
}
