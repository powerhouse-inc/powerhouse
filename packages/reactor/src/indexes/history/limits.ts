import {
  canonicalIndexJson,
  effectiveIndexLimits,
  type IndexContribution,
} from "document-model";
import { limit } from "./policy.js";
import type { HistorySession } from "./session.js";

const encoder = new TextEncoder();

export function encodedSize(value: unknown) {
  return encoder.encode(canonicalIndexJson(value)).byteLength;
}

export class HistoryProjection {
  readonly rows: IndexContribution[] = [];
  private readonly sizes = new Map<string, { rows: number; bytes: number }>();
  private readonly maxRows: number;
  private readonly rowsPerDocument: number;
  private readonly bytesPerDocument: number;

  constructor(session: HistorySession) {
    const { plan } = session.visibility;
    const limits =
      plan.limits ?? effectiveIndexLimits(plan.handle, plan.projection.limits);
    this.maxRows = limits.maxRows;
    this.rowsPerDocument = Math.min(limits.items, limits.rows);
    this.bytesPerDocument = limits.bytes;
  }

  add(row: IndexContribution) {
    const { documentId } = row;
    const size = this.sizes.get(documentId) ?? { rows: 0, bytes: 0 };
    size.rows++;
    size.bytes += encodedSize(row);
    if (
      this.rows.length >= this.maxRows ||
      size.rows > this.rowsPerDocument ||
      size.bytes > this.bytesPerDocument
    )
      limit();
    this.sizes.set(documentId, size);
    this.rows.push(row);
  }
}
