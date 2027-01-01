import type { ConsistencyToken } from "@powerhousedao/reactor";
import type { IndexHandle } from "document-model";
export const text = {
  type: "String",
  codec: "text-v1",
  nullable: false,
} as const;
export const key = {
  type: "Level",
  codec: "enum-v1",
  nullable: false,
  enumValues: ["HIGHER", "LOW"],
  direction: "asc",
  nulls: "skip",
} as const;
export const handle: IndexHandle = {
  formatVersion: 1,
  source: "model",
  name: "byRisk",
  documentType: "test/invoice",
  version: 2,
  kind: "ordered",
  mode: "item",
  scope: "global",
  planDigest: "installed",
  dependencies: [
    {
      alias: "root",
      documentType: "test/invoice",
      version: 2,
      paths: [["state", "global", "private"]],
    },
  ],
  key: [key],
  itemId: [text, text],
  include: { name: text },
  access: { scope: "drive", require: "read", audience: "private" },
};
export const hit = {
  documentId: "invoice",
  branch: "main",
  key: ["HIGHER"],
  itemId: ["order", "line"],
  value: { name: "A" },
};
export const complete = {
  results: [hit],
  coverage: "complete",
  partial: false,
  nextCursor: null,
  ranking: null,
};
export const token: ConsistencyToken = {
  version: 1,
  createdAtUtcIso: "2026-01-01T00:00:00.000Z",
  indexBarrier: "writer-only",
  coordinates: [
    {
      documentId: "hidden-parent",
      scope: "global",
      branch: "main",
      operationIndex: 8,
    },
  ],
};
export const options = {
  driveId: "drive",
  consistency: "complete",
  failOnProjectionError: true,
  limit: 1,
} as const;
