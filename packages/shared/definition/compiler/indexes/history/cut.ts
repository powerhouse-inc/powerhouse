import {
  snapshotArray,
  snapshotRecord,
} from "../../../kernel/data-properties.js";
import type { IndexHandle } from "../contract.js";
import { IndexQueryError } from "../errors.js";
import type { HistoryCut, HistoryStreamCut } from "./contract.js";

function invalid(): never {
  throw new IndexQueryError("INDEX_INVALID_QUERY");
}

function text(value: unknown): string {
  if (
    typeof value !== "string" ||
    !value ||
    value.trim() !== value ||
    value.includes("\0")
  )
    invalid();
  return value;
}

export function normalizeHistoryCut(
  handle: IndexHandle,
  value: unknown,
): HistoryCut | undefined {
  const sources = new Map(
    handle.dependencies
      .filter((dep) => dep.kind === "operations" || dep.kind === "external")
      .map((dep) => [
        dep.alias,
        dep.paths.find((path) => path[0] === "state")?.[1],
      ]),
  );
  if (!sources.size) {
    if (value !== undefined) invalid();
    return;
  }
  if (value === undefined) throw new IndexQueryError("INDEX_UNAVAILABLE");
  const cut = snapshotRecord(value, ["kind", "snapshot", "streams"], ["cut"]);
  if (!cut.ok || Object.keys(cut.value).length !== 2) invalid();
  if (cut.value.kind === "snapshot") {
    return { kind: "snapshot", snapshot: text(cut.value.snapshot) };
  }
  if (cut.value.kind !== "streams") invalid();
  const members = snapshotArray(cut.value.streams, ["cut", "streams"]);
  if (!members.ok || !members.value.length) invalid();
  const seen = new Set<string>();
  const streams = members.value.map((entry, i): HistoryStreamCut => {
    const input = snapshotRecord(
      entry,
      ["source", "documentId", "branch", "scope", "through", "evidence"],
      ["cut", "streams", i],
    );
    if (!input.ok) invalid();
    const { scope, through } = input.value;
    const source = text(input.value.source);
    const documentId = text(input.value.documentId);
    const branch = text(input.value.branch);
    const key = JSON.stringify([source, documentId, branch, scope]);
    if (
      sources.get(source) !== scope ||
      seen.has(key) ||
      (scope !== "global" && scope !== "local") ||
      typeof through !== "number" ||
      !Number.isSafeInteger(through) ||
      through < -1
    )
      invalid();
    seen.add(key);
    return {
      source,
      documentId,
      branch,
      scope,
      through,
      evidence: text(input.value.evidence),
    };
  });
  return { kind: "streams", streams };
}
