import {
  defaultIndexLimits,
  indexFailure,
  IndexQueryError,
} from "document-model";
import { sql, type Transaction } from "kysely";
import type { Database } from "../core/types.js";

interface Read {
  readonly options: Readonly<Record<string, unknown>>;
  readonly signal?: AbortSignal;
}

interface Deadline {
  readonly start: number;
  readonly timer: AbortController;
  alarm?: ReturnType<typeof setTimeout>;
  end: number;
}

const deadlines = new WeakMap<AbortSignal, Deadline>();

export function scheduleMaintenance(task: () => void, ms: number) {
  const timer = setTimeout(task, ms);
  if (typeof timer === "object" && typeof timer.unref === "function")
    timer.unref();
  return timer;
}

export function remaining(signal: AbortSignal) {
  if (signal.aborted) throw new IndexQueryError("INDEX_TIMEOUT");
  const deadline = deadlines.get(signal);
  if (!deadline) return defaultIndexLimits.maxTimeoutMs;
  const ms = deadline.end - performance.now();
  if (ms <= 0) {
    deadline.timer.abort();
    throw new IndexQueryError("INDEX_TIMEOUT");
  }
  return Math.ceil(ms);
}

export function limitDuration(signal: AbortSignal, duration: number) {
  const deadline = deadlines.get(signal);
  if (!deadline || deadline.start + duration >= deadline.end) return;
  deadline.end = deadline.start + duration;
  if (deadline.alarm !== undefined) clearTimeout(deadline.alarm);
  deadline.alarm = setTimeout(() => deadline.timer.abort(), remaining(signal));
}

export async function limitStatement(
  trx: Transaction<Database>,
  signal: AbortSignal,
) {
  // Transaction-local scope is required on shared and pooled connections.
  const timeout = remaining(signal);
  await sql`select set_config('statement_timeout',
    least(${timeout}::int, nullif(setting::int,0))::text,true)
    from pg_catalog.pg_settings where name='statement_timeout'`.execute(trx);
}

export async function withDeadline<T>(
  read: Read | undefined,
  run: (signal: AbortSignal) => Promise<T>,
): Promise<T> {
  const timeout = read?.options.timeoutMs;
  const duration =
    typeof timeout === "number" && Number.isSafeInteger(timeout) && timeout > 0
      ? Math.min(timeout, defaultIndexLimits.maxTimeoutMs)
      : defaultIndexLimits.maxTimeoutMs;
  const timer = new AbortController();
  const signal = read?.signal
    ? AbortSignal.any([read.signal, timer.signal])
    : timer.signal;
  const deadline: Deadline = { start: performance.now(), timer, end: Infinity };
  deadlines.set(signal, deadline);
  let onAbort = () => {};
  const canceled = new Promise<never>((_, reject) => {
    onAbort = () => reject(new IndexQueryError("INDEX_TIMEOUT"));
    signal.addEventListener("abort", onAbort, { once: true });
  });
  try {
    limitDuration(signal, duration);
    const result = await Promise.race([run(signal), canceled]);
    remaining(signal);
    return result;
  } catch (error) {
    if (
      signal.aborted ||
      performance.now() >= deadline.end ||
      (error instanceof Error && "code" in error && error.code === "57014")
    ) {
      timer.abort();
      throw new IndexQueryError("INDEX_TIMEOUT");
    }
    throw indexFailure(error);
  } finally {
    if (deadline.alarm !== undefined) clearTimeout(deadline.alarm);
    deadlines.delete(signal);
    signal.removeEventListener("abort", onAbort);
  }
}
