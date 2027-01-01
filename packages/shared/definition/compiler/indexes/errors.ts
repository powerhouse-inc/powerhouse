const failures = {
  INDEX_INVALID_QUERY: [
    "inspectSignature",
    "The query does not match the index signature. Check required arguments, key order, types and case-sensitive enum values.",
  ],
  INDEX_PLAN_MISMATCH: [
    "reloadPackage",
    "The installed index and requested plan differ.",
  ],
  INDEX_BUILDING: ["retryRead", "The index is still building."],
  INDEX_TIMEOUT: [
    "retryRead",
    "The read was canceled or reached its time or retry limit.",
  ],
  INDEX_INCOMPLETE: [
    "checkFailure",
    "The index cannot provide complete results.",
  ],
  INDEX_EVALUATION_FAILED: [
    "reviewCalculation",
    "The index could not evaluate this query.",
  ],
  INDEX_OVERFLOW: [
    "reviewCalculation",
    "An index calculation exceeded its domain.",
  ],
  INDEX_CURSOR_STALE: [
    "restartPages",
    "Restart the query from its first page.",
  ],
  INDEX_DENIED: ["stop", "This index request is not allowed."],
  INDEX_UNAVAILABLE: ["stop", "The index is unavailable."],
  INDEX_CAPABILITY_MISSING: [
    "checkCapabilities",
    "A required index capability is unavailable.",
  ],
  INDEX_LIMIT: ["checkLimits", "The request exceeds an index limit."],
} as const;
export type IndexErrorCode = keyof typeof failures;
export type IndexRepair = (typeof failures)[IndexErrorCode][0] | "checkOutcome";
export interface IndexError {
  readonly code: IndexErrorCode;
  readonly message: string;
  readonly retryable: boolean;
  readonly repair: IndexRepair;
}
export function isIndexErrorCode(value: unknown): value is IndexErrorCode {
  return typeof value === "string" && Object.hasOwn(failures, value);
}
export function isIndexError(error: unknown): error is IndexError {
  if (
    !error ||
    typeof error !== "object" ||
    !("code" in error) ||
    !isIndexErrorCode(error.code) ||
    !("message" in error) ||
    typeof error.message !== "string" ||
    !("repair" in error) ||
    !("retryable" in error)
  )
    return false;
  const [repair] = failures[error.code];
  return error.repair === "checkOutcome"
    ? error.retryable === false
    : error.repair === repair && error.retryable === (repair === "retryRead");
}

export class IndexQueryError extends Error implements IndexError {
  readonly repair: IndexRepair;
  readonly retryable: boolean;
  constructor(
    readonly code: IndexErrorCode,
    mayHaveWritten = false,
  ) {
    const [repair, message] = failures[code];
    super(message);
    this.name = "IndexQueryError";
    this.repair = mayHaveWritten ? "checkOutcome" : repair;
    this.retryable = this.repair === "retryRead";
  }
  toJSON(): IndexError {
    return {
      code: this.code,
      message: this.message,
      retryable: this.retryable,
      repair: this.repair,
    };
  }
}

export function indexFailure(
  error: unknown,
  fallback: IndexErrorCode = "INDEX_UNAVAILABLE",
): IndexQueryError {
  if (isIndexError(error))
    return new IndexQueryError(error.code, error.repair === "checkOutcome");
  return new IndexQueryError(
    error &&
      typeof error === "object" &&
      "code" in error &&
      isIndexErrorCode(error.code)
      ? error.code
      : fallback,
  );
}
