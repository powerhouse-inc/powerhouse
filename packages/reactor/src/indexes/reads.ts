type Load<T> = (signal: AbortSignal) => Promise<T>;
type Reader<T> = PromiseWithResolvers<T> & { load: Load<T> };
type Lane<T> = {
  waiting: Set<Reader<T>>;
  active?: { readers: Set<Reader<T>>; controller: AbortController };
};

/**
 * Only requests already waiting when a raw read starts can use its result.
 * A later release check must observe changes committed before it arrived.
 */
export class FreshReads<T> {
  private readonly lanes = new Map<string, Lane<T>>();

  async read(key: string, load: Load<T>, signal?: AbortSignal): Promise<T> {
    signal?.throwIfAborted();
    const lane: Lane<T> = this.lanes.get(key) ?? { waiting: new Set() };
    this.lanes.set(key, lane);
    const batch = lane.waiting;
    const request = { ...Promise.withResolvers<T>(), load };
    batch.add(request);
    const cancel = () => {
      if (!batch.delete(request)) return;
      request.reject(signal?.reason);
      const active = lane.active;
      if (batch.size || active?.readers !== batch) return;
      lane.active = undefined;
      void this.start(key, lane);
      active.controller.abort();
    };
    signal?.addEventListener("abort", cancel, { once: true });
    if (!lane.active) void this.start(key, lane);
    try {
      return await request.promise;
    } finally {
      signal?.removeEventListener("abort", cancel);
    }
  }

  private async start(key: string, lane: Lane<T>) {
    const readers = lane.waiting;
    const first = readers.values().next().value;
    if (!first) {
      this.lanes.delete(key);
      return;
    }
    lane.waiting = new Set();
    const controller = new AbortController();
    const active = { readers, controller };
    lane.active = active;
    try {
      const value = await first.load(controller.signal);
      // A custom read gate may mutate its copy of a document.
      let left = readers.size;
      for (const reader of readers)
        reader.resolve(--left ? structuredClone(value) : value);
    } catch (error) {
      for (const reader of readers) reader.reject(error);
    } finally {
      readers.clear();
      if (lane.active === active) {
        lane.active = undefined;
        void this.start(key, lane);
      }
    }
  }
}
