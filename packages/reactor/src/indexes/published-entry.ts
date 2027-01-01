import {
  validateIndexHit,
  type IndexContribution,
  type IndexHandle,
  type IndexHit,
  type NormalizedIndexQuery,
} from "document-model";
import { rowKey } from "./keys.js";

function record(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function identity(value: unknown) {
  return typeof value === "string" && value.length > 0;
}

function contribution(
  row: unknown,
  documentId: string,
  branch: string,
): row is IndexContribution {
  if (
    !record(row) ||
    row.documentId !== documentId ||
    row.branch !== branch ||
    !record(row.columns)
  )
    return false;
  if (Object.hasOwn(row.columns, "$id") && row.columns.$id !== documentId)
    return false;
  if (row.setKey !== undefined && typeof row.setKey !== "string") return false;
  const { itemId } = row;
  return (
    itemId === undefined ||
    identity(itemId) ||
    (Array.isArray(itemId) && itemId.length > 0 && itemId.every(identity))
  );
}

export function readPublishedEntry(
  handle: IndexHandle,
  query: NormalizedIndexQuery,
  documentId: string,
  entry: string,
  sortKey?: Uint8Array,
): { hit: IndexHit } | { contribution: IndexContribution } | undefined {
  try {
    const value: unknown = JSON.parse(entry);
    if (handle.source === "package") {
      return contribution(value, documentId, query.branch)
        ? { contribution: value }
        : undefined;
    }
    validateIndexHit(handle, { ...query, prefix: [], range: undefined }, value);
    if (value.documentId !== documentId || !sortKey) return;
    const actual = rowKey(handle, value);
    if (
      actual.length !== sortKey.length ||
      actual.some((byte, i) => byte !== sortKey[i])
    )
      return;
    return { hit: value };
  } catch {
    return;
  }
}
