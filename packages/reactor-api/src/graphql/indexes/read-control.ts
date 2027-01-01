import {
  IndexQueryError,
  isIndexError,
  type IndexLimits,
} from "document-model";
import type { IndexRequest } from "./request.js";

export function scopedIndexLimits(
  installed: IndexLimits,
  request: IndexRequest,
): IndexLimits {
  const maxPageSize = Math.min(
    installed.maxPageSize,
    request.limits.maxPageSize,
  );
  return {
    ...installed,
    maxPageSize,
    defaultPageSize: Math.min(installed.defaultPageSize, maxPageSize),
    maxTimeoutMs: Math.min(installed.maxTimeoutMs, request.limits.maxTimeoutMs),
  };
}

const liveChange = Symbol.for("powerhouse.graphql.liveIndexChange.v1");

export function isLiveIndexChange(error: unknown) {
  return (
    isIndexError(error) &&
    error.code === "INDEX_UNAVAILABLE" &&
    liveChange in error &&
    error[liveChange] === true
  );
}

export function retryIndexRead(): never {
  throw Object.assign(new IndexQueryError("INDEX_UNAVAILABLE"), {
    [liveChange]: true,
  });
}

export async function checkDelivery<T>(
  check: () => Promise<T>,
  query: { snapshot?: boolean; cursor?: string },
): Promise<T> {
  try {
    return await check();
  } catch (error) {
    if (
      query.snapshot &&
      !query.cursor &&
      isIndexError(error) &&
      error.code === "INDEX_CURSOR_STALE"
    )
      retryIndexRead();
    throw error;
  }
}

// Timers cannot fire while synchronous resolvers and their microtasks are
// running. Preserve the earliest elapsed budget through composition and retry.
const expires = new WeakMap<AbortSignal, number>();

export function indexDeadline(timeoutMs: number) {
  const end = performance.now() + timeoutMs;
  const signal = AbortSignal.timeout(timeoutMs);
  expires.set(signal, end);
  return signal;
}

export function mergeIndexSignals(signals: AbortSignal[]) {
  if (signals.length === 1) return signals[0];
  const signal = AbortSignal.any(signals);
  const end = Math.min(...signals.map((s) => expires.get(s) ?? Infinity));
  if (end !== Infinity) expires.set(signal, end);
  return signal;
}

export function requireTime(signal: AbortSignal) {
  const end = expires.get(signal);
  if (signal.aborted || (end !== undefined && performance.now() >= end))
    throw new IndexQueryError("INDEX_TIMEOUT");
}

export async function withinDeadline<T>(
  signal: AbortSignal,
  run: () => Promise<T>,
): Promise<T> {
  requireTime(signal);
  let abort: () => void;
  const timeout = new Promise<never>((_, reject) => {
    abort = () => reject(new IndexQueryError("INDEX_TIMEOUT"));
    signal.addEventListener("abort", abort, { once: true });
  });
  try {
    const result = await Promise.race([run(), timeout]);
    requireTime(signal);
    return result;
  } catch (error) {
    requireTime(signal);
    throw error;
  } finally {
    signal.removeEventListener("abort", abort!);
  }
}
