import type { FetchHandler, SubgraphHandler } from "./types.js";

/** A handler can be retired by a hot reload or by shutdown, including both at once. */
export class SubgraphHandlers {
  readonly #live = new Set<() => Promise<void>>();

  track(handler: FetchHandler, stop: () => Promise<void>): SubgraphHandler {
    let stopping: Promise<void> | undefined;
    const dispose = (): Promise<void> =>
      (stopping ??= Promise.resolve()
        .then(stop)
        .finally(() => {
          this.#live.delete(dispose);
        }));
    this.#live.add(dispose);
    return Object.assign(handler, { dispose });
  }

  async stop() {
    await Promise.all([...this.#live].map((dispose) => dispose()));
  }
}

// A build owns the first reference. Each route and in-flight request adds one.
// Start tracking outside middleware so slow authentication can finish on reload.
export function handlerLifetime(retire: () => void) {
  let holds = 1;
  const release = () => {
    if (--holds === 0) retire();
  };
  return {
    release,
    mount() {
      holds++;
      return release;
    },
    wrap(handle: FetchHandler): FetchHandler {
      return async (request) => {
        holds++;
        try {
          return await handle(request);
        } finally {
          release();
        }
      };
    },
  };
}
