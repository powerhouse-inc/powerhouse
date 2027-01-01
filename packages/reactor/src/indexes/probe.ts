import { IndexQueryError, type IndexHandle } from "document-model";
import { dataRecord } from "./records.js";
import type { IndexFailureProbe, IndexProbe } from "./types.js";

export interface IndexProbeTarget {
  readonly documentId: string;
  readonly alias: string;
}

function capture(input: IndexProbe | undefined): IndexProbe | null | undefined {
  if (input === undefined) return undefined;
  try {
    const probe = dataRecord(input);
    const { documentId, arm } = probe;
    if (
      !Object.hasOwn(probe, "documentId") ||
      typeof documentId !== "string" ||
      !documentId.trim() ||
      Object.keys(probe).some((k) => k !== "documentId" && k !== "arm")
    )
      return null;
    if (!Object.hasOwn(probe, "arm") || arm === undefined)
      return { documentId };
    if (typeof arm !== "number" || !Number.isSafeInteger(arm) || arm < 0)
      return null;
    return { documentId, arm };
  } catch {
    return null;
  }
}

/** Snapshot plain probe data synchronously. Resolve the public arm only after admission. */
export function captureIndexProbe(input?: IndexProbe) {
  const probe = capture(input);
  return (handle: IndexHandle): IndexProbeTarget | undefined => {
    if (probe === undefined) return;
    if (
      probe === null ||
      (handle.mode === "union") !== (probe.arm !== undefined)
    )
      throw new IndexQueryError("INDEX_INVALID_QUERY");
    const source = handle.arms?.[probe.arm ?? 0];
    const alias =
      handle.source === "model"
        ? handle.dependencies[0].alias
        : source?.mode === "row"
          ? source.alias
          : undefined;
    if (!alias) throw new IndexQueryError("INDEX_INVALID_QUERY");
    return { documentId: probe.documentId, alias };
  };
}

export function indexFailureProbe(
  code: string | null | undefined,
): IndexFailureProbe | null {
  switch (code) {
    case "PH-DM-INDEX-IDENTITY":
    case "PH-DM-INDEX-INPUT":
      return { code, repair: "correctInput" };
    case "PH-DM-INDEX-SELECTOR":
    case "PH-DM-INDEX-EXPRESSION":
      return { code, repair: "reviewProjection" };
    case "PH-DM-INDEX-LIMIT":
      return { code, repair: "checkLimits" };
    default:
      return null;
  }
}
