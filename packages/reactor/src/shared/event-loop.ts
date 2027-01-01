// Captured at load, so a simulated clock cannot freeze startup or backfills.
const realSetImmediate: ((run: () => void) => unknown) | undefined =
  typeof globalThis.setImmediate === "function"
    ? globalThis.setImmediate.bind(globalThis)
    : undefined;
const realSetTimeout = globalThis.setTimeout.bind(globalThis);
const realClearTimeout = globalThis.clearTimeout.bind(globalThis);

/** Lets timers and I/O run before the next work unit. */
export function yieldToEventLoop(): Promise<void> {
  return new Promise((resolve) => {
    if (realSetImmediate) realSetImmediate(resolve);
    else realSetTimeout(resolve, 0);
  });
}

/** Waits `ms` on the real clock, or until `cancel` aborts. */
export function pauseFor(ms: number, cancel?: AbortSignal): Promise<void> {
  if (cancel?.aborted) return Promise.resolve();
  return new Promise((resolve) => {
    const onAbort = () => {
      realClearTimeout(timer);
      resolve();
    };
    const timer = realSetTimeout(() => {
      cancel?.removeEventListener("abort", onAbort);
      resolve();
    }, ms);
    cancel?.addEventListener("abort", onAbort, { once: true });
  });
}
