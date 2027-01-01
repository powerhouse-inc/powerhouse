import type { PGliteInterface, Results } from "@electric-sql/pglite";
import type { Change, LiveNamespace } from "@electric-sql/pglite/live";

import { LiveQueries } from "./live-query.js";

export function observeLiveTask(
  operation: "refresh" | "unsubscribe",
  run: () => Promise<void>,
) {
  void Promise.resolve()
    .then(run)
    .catch((error: unknown) => {
      console.warn(`PGlite live query ${operation} failed`, error);
    });
}

type Listener<T> = (value: T) => void;
type Request<T> = {
  query: string;
  callback?: Listener<T>;
  signal?: AbortSignal;
};
type Subscription<T> = {
  refresh(): Promise<void>;
  subscribe(callback: Listener<T>): void;
  unsubscribe(callback?: Listener<T>): Promise<void>;
} & ({ initialResults: T } | { initialChanges: T });

// Both supported PGlite versions discard the promise inside their NOTIFY
// listener and their abort handler. Capture the public handle instead so
// detached work has an error observer. Explicit refresh/unsubscribe still reject.
export class LiveSubscriptions {
  readonly queries = new LiveQueries();
  private opening?: { notify: () => void; query: string };
  private queue = Promise.resolve();
  private active = Promise.resolve();
  private closing = false;

  // The extension close hook runs before PostgreSQL exits. Drain the current
  // lease through its protocol check, without waiting on queued acquisitions.
  admit() {
    if (this.closing) throw new Error("PGlite is closing");
    let finish!: () => void;
    this.active = new Promise<void>((resolve) => {
      finish = resolve;
    });
    return finish;
  }

  close() {
    this.closing = true;
    return this.active;
  }

  listener(fallback: (payload: string) => void) {
    return this.opening?.notify ?? fallback;
  }

  get registeringQuery() {
    return this.opening?.query;
  }

  // Only serialize registration. Each LISTEN must capture its own watch,
  // including PG16's LISTEN calls after the initial transaction has ended.
  private register<T, Watch extends Subscription<T>>(
    { query, callback: initial, signal }: Request<T>,
    create: () => Promise<Watch>,
  ) {
    let closed: Promise<void> | undefined;
    const pending: Promise<Watch> = this.queue.then(async () => {
      // PG16 and PG17 both drop every listener on unsubscribe(callback).
      // Use one native subscription and detach it when our last listener leaves.
      let listeners = initial ? [initial] : [];
      const stopped = () =>
        this.closing || closed !== undefined || signal?.aborted;
      const deliver = (value: T) => {
        for (const listener of listeners) {
          if (stopped()) break;
          listener(value);
        }
      };
      // Registration can itself deliver a notification before create resolves.
      let refreshing = false;
      let dirty = false;
      const notify = () => {
        if (stopped()) return;
        if (refreshing) {
          dirty = true;
          return;
        }
        refreshing = true;
        observeLiveTask("refresh", async () => {
          try {
            const current = await pending;
            dirty = false;
            if (!stopped()) await current.refresh();
          } finally {
            refreshing = false;
            if (dirty) {
              dirty = false;
              notify();
            }
          }
        });
      };
      this.opening = { notify, query };
      let watch: Watch;
      try {
        watch = await create();
      } finally {
        this.opening = undefined;
      }
      const subscribe = watch.subscribe.bind(watch);
      const unsubscribe = watch.unsubscribe.bind(watch);
      const abort = () =>
        observeLiveTask("unsubscribe", () => watch.unsubscribe());
      watch.subscribe = (listener) => {
        if (stopped()) throw new Error("Live query is no longer active.");
        if (!listeners.length) subscribe(deliver);
        listeners.push(listener);
      };
      watch.unsubscribe = async (listener) => {
        if (closed) return closed;
        if (listener) {
          if (!listeners.includes(listener)) return;
          listeners = listeners.filter((candidate) => candidate !== listener);
          if (listeners.length) return;
        }
        listeners = [];
        signal?.removeEventListener("abort", abort);
        closed = this.closing ? Promise.resolve() : unsubscribe();
        return closed;
      };
      // All three native methods deliver before returning their handle.
      // Own the handle first so a throwing listener can be torn down.
      if (initial && !stopped()) {
        try {
          subscribe(deliver);
          deliver(
            "initialChanges" in watch
              ? watch.initialChanges
              : watch.initialResults,
          );
        } catch (error) {
          await watch.unsubscribe();
          throw error;
        }
      }
      if (stopped()) await watch.unsubscribe();
      else signal?.addEventListener("abort", abort, { once: true });
      return watch;
    });
    this.queue = pending.then(
      () => undefined,
      () => undefined,
    );
    return pending;
  }

  wrap(
    live: LiveNamespace,
    session: Pick<PGliteInterface, "query" | "transaction">,
  ): LiveNamespace {
    return {
      query: <T>(
        input: string | Parameters<typeof live.query<T>>[0],
        params?: unknown[] | null,
        callback?: (result: Results<T>) => void,
      ) => {
        const query =
          typeof input === "string"
            ? { query: input, params, callback }
            : input;
        const options = { ...query, callback: undefined, signal: undefined };
        return this.register(query, () =>
          this.queries.open<T>(session, live, options),
        );
      },
      changes: <T>(
        input: string | Parameters<typeof live.changes<T>>[0],
        params?: unknown[] | null,
        key?: string,
        callback?: (changes: Change<T>[]) => void,
      ) => {
        const query =
          typeof input === "string"
            ? { query: input, params, key, callback }
            : input;
        if (query.key === undefined)
          return Promise.reject(new Error("Missing live changes key"));
        const options = {
          ...query,
          key: query.key,
          callback: undefined,
          signal: undefined,
        };
        return this.register(query, () => live.changes<T>(options));
      },
      incrementalQuery: <T>(
        input: string | Parameters<typeof live.incrementalQuery<T>>[0],
        params?: unknown[] | null,
        key?: string,
        callback?: (result: Results<T>) => void,
      ) => {
        const query =
          typeof input === "string"
            ? { query: input, params, key, callback }
            : input;
        if (query.key === undefined)
          return Promise.reject(new Error("Missing incremental query key"));
        const options = {
          ...query,
          key: query.key,
          callback: undefined,
          signal: undefined,
        };
        return this.register(query, () => live.incrementalQuery<T>(options));
      },
    };
  }
}
