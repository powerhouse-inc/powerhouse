import type { ConsistencyToken } from "@powerhousedao/reactor";
import {
  canonicalIndexJson,
  captureIndexOptions,
  defaultIndexLimits,
  indexFailure,
  IndexQueryError,
  isIndexError,
  type IndexErrorCode,
} from "document-model";

export type CapturedQuery = {
  readonly options: Readonly<Record<string, unknown>>;
  readonly token?: unknown;
  readonly signal?: AbortSignal;
};

export type ReadBudget = {
  readonly signal: AbortSignal;
  readonly deadline: number;
  readonly expiresAt: number;
  constrain(expiresAt: number, timeoutMs?: number): void;
  /** The synchronous handoff and cursor rotation form one delivery. */
  deliver<T>(commit: () => T): T;
};

export function unrefTimer(timer: { unref?: () => unknown }): void {
  timer.unref?.();
}

export function snapshot<T>(value: T): T {
  return JSON.parse(canonicalIndexJson(value)) as T;
}

export function immutable<T>(value: T): T {
  if (value && typeof value === "object" && !Object.isFrozen(value)) {
    for (const member of Object.values(value)) immutable(member);
    Object.freeze(value);
  }
  return value;
}

export function capture(input: unknown = {}): CapturedQuery | undefined {
  try {
    if (
      !input ||
      typeof input !== "object" ||
      (Object.getPrototypeOf(input) !== null &&
        Object.getPrototypeOf(input) !== Object.prototype) ||
      Object.getOwnPropertySymbols(input).length ||
      Object.values(Object.getOwnPropertyDescriptors(input)).some(
        (d) => !d.enumerable || !("value" in d),
      )
    )
      return;
    const { signal, consistencyToken, ...options } = input as Record<
      string,
      unknown
    >;
    if (signal !== undefined && !(signal instanceof AbortSignal)) return;
    return {
      signal,
      options: immutable(captureIndexOptions(options)),
      ...(consistencyToken !== undefined && {
        token: snapshot(consistencyToken),
      }),
    };
  } catch {
    return;
  }
}

export function proofReferences(
  previous: readonly string[],
  token: unknown,
): readonly string[] {
  if (token === undefined) return previous;
  if (
    !token ||
    typeof token !== "object" ||
    !("version" in token) ||
    token.version !== 1 ||
    !("indexBarrier" in token) ||
    token.indexBarrier === undefined
  )
    throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
  if (typeof token.indexBarrier !== "string" || !token.indexBarrier.trim())
    throw new IndexQueryError("INDEX_UNAVAILABLE");
  return previous.includes(token.indexBarrier)
    ? previous
    : [...previous, token.indexBarrier];
}

export function opaqueToken(indexBarrier: string): ConsistencyToken {
  return { version: 1, createdAtUtcIso: "", coordinates: [], indexBarrier };
}

export function checkBudget({ signal, deadline, expiresAt }: ReadBudget): void {
  if (expiresAt <= deadline && Date.now() >= expiresAt)
    throw new IndexQueryError("INDEX_DENIED");
  if (signal.aborted || Date.now() >= deadline)
    throw new IndexQueryError("INDEX_TIMEOUT");
}

export async function withinBudget<T>(
  read: CapturedQuery | undefined,
  run: (budget: ReadBudget) => Promise<T>,
): Promise<T> {
  const requested = read?.options.timeoutMs;
  const duration =
    typeof requested === "number" &&
    Number.isSafeInteger(requested) &&
    requested > 0
      ? Math.min(requested, defaultIndexLimits.maxTimeoutMs)
      : defaultIndexLimits.maxTimeoutMs;
  const timeout = new AbortController();
  const signal = read?.signal
    ? AbortSignal.any([timeout.signal, read.signal])
    : timeout.signal;
  const started = Date.now();
  let alarm = setTimeout(() => timeout.abort(), duration);
  const { promise, reject } = Promise.withResolvers<never>();
  const abort = () => reject(new IndexQueryError("INDEX_TIMEOUT"));
  const budget = {
    delivered: false,
    signal,
    deadline: started + duration,
    expiresAt: Infinity,
    constrain(expiresAt: number, timeoutMs = duration) {
      this.expiresAt = Math.min(this.expiresAt, expiresAt);
      const deadline = Math.min(
        this.deadline,
        this.expiresAt,
        started + timeoutMs,
      );
      if (deadline === this.deadline) return;
      this.deadline = deadline;
      checkBudget(this);
      clearTimeout(alarm);
      alarm = setTimeout(() => timeout.abort(), deadline - Date.now());
    },
    deliver<Value>(commit: () => Value): Value {
      checkBudget(this);
      // Replacing a cursor can synchronously disconnect an old observer.
      // Cancellation during teardown must not orphan the new position.
      signal.removeEventListener("abort", abort);
      const value = commit();
      this.delivered = true;
      return value;
    },
  };
  try {
    checkBudget(budget);
    signal.addEventListener("abort", abort, { once: true });
    const value = await Promise.race([
      Promise.resolve().then(() => {
        checkBudget(budget);
        return run(budget);
      }),
      promise,
    ]);
    if (!budget.delivered) checkBudget(budget);
    return value;
  } catch (error) {
    try {
      checkBudget(budget);
    } finally {
      timeout.abort();
    }
    throw isIndexError(error)
      ? indexFailure(error)
      : new IndexQueryError("INDEX_UNAVAILABLE");
  } finally {
    clearTimeout(alarm);
    signal.removeEventListener("abort", abort);
  }
}

const precedence: readonly IndexErrorCode[] = [
  "INDEX_UNAVAILABLE",
  "INDEX_PLAN_MISMATCH",
  "INDEX_CAPABILITY_MISSING",
  "INDEX_CURSOR_STALE",
];

export async function together<T>(work: readonly Promise<T>[]): Promise<T[]> {
  const results = await Promise.all(
    work.map(async (task) => {
      try {
        return { value: await task };
      } catch (error) {
        const code = isIndexError(error) ? error.code : "INDEX_UNAVAILABLE";
        if (code === "INDEX_DENIED") throw new IndexQueryError(code);
        return { code };
      }
    }),
  );
  const codes: IndexErrorCode[] = results.flatMap((result) =>
    result.code ? [result.code] : [],
  );
  if (codes.length) {
    throw new IndexQueryError(
      precedence.find((code) => codes.includes(code)) ?? codes[0],
    );
  }
  return results.map((result) => result.value!);
}
