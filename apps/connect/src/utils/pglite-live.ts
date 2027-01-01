import type { PGliteInterface } from "@electric-sql/pglite";
import type { live } from "@electric-sql/pglite/live";
import {
  markPGliteSessionClosing,
  runPGliteOperation,
  type PGliteNativeOperation,
} from "@powerhousedao/reactor";
import type { Kysely } from "kysely";
import { LiveSubscriptions } from "./live-subscriptions.js";
import type { SupportedPgMajor } from "./pglite-major.js";

type Owner = () => Kysely<unknown>;

// Analytics needs raw multi-statement results. Live runs native transactions
// that can otherwise commit an unrelated Kysely transaction on this session.
// Both borrow the owner's connection and leave closing the store to its owner.
export function borrowRelationalSession(
  pg: PGliteInterface,
  owner: Owner,
  subscriptions?: LiveSubscriptions,
): Pick<
  PGliteInterface,
  "query" | "exec" | "close" | "transaction" | "listen"
> {
  const run = async <T>(
    op: PGliteNativeOperation,
    call: (assertActive: () => void) => Promise<T>,
  ) => {
    let finish: (() => void) | undefined;
    try {
      return await runPGliteOperation(owner(), pg, op, (assertActive) => {
        finish = subscriptions?.admit();
        return call(assertActive);
      });
    } finally {
      finish?.();
    }
  };
  return {
    query: <Row>(...args: Parameters<PGliteInterface["query"]>) =>
      run({ kind: "query", sql: args[0] }, () => pg.query<Row>(...args)),
    exec: (...args) =>
      run({ kind: "exec", sql: args[0] }, (assertActive) =>
        subscriptions
          ? subscriptions.queries.exec(pg, assertActive)(...args)
          : pg.exec(...args),
      ),
    close: () => Promise.resolve(),
    transaction: (callback) =>
      run({ kind: "transaction" }, (assertActive) =>
        pg.transaction(async (tx) => {
          assertActive();
          const result = await callback(
            subscriptions
              ? {
                  ...tx,
                  query: subscriptions.queries.query(
                    tx,
                    subscriptions.registeringQuery,
                  ),
                  exec: subscriptions.queries.exec(tx, assertActive),
                  get closed() {
                    return tx.closed;
                  },
                  listen: (channel, listener) =>
                    tx.listen(channel, subscriptions.listener(listener)),
                }
              : tx,
          );
          assertActive();
          return result;
        }),
      ),
    // PG16's extension registers its listeners outside the live transaction.
    async listen(channel, callback, tx) {
      const listener = subscriptions?.listener(callback) ?? callback;
      if (tx) return pg.listen(channel, listener, tx);
      const off = await run({ kind: "listen" }, () =>
        pg.listen(channel, listener),
      );
      return (tx) => (tx ? off(tx) : run({ kind: "unlisten" }, () => off()));
    },
  };
}

export function loadPgLive(major: SupportedPgMajor) {
  return major === 16
    ? import("pglite-legacy-02/live")
    : import("@electric-sql/pglite/live");
}

export function queuedLive<Extension extends typeof live>(
  extension: Extension,
  owner?: (pg: PGliteInterface) => Kysely<unknown>,
): Extension {
  if (!owner) return extension;
  return {
    ...extension,
    async setup(pg: PGliteInterface, options: unknown) {
      const subscriptions = new LiveSubscriptions();
      const queued = borrowRelationalSession(
        pg,
        () => owner(pg),
        subscriptions,
      );
      const session = new Proxy(pg, {
        get(target, key): unknown {
          if (Object.hasOwn(queued, key)) return Reflect.get(queued, key);
          // Parameter formatting uses the native protocol inside the lease.
          const value: unknown = Reflect.get(target, key);
          return typeof value === "function" ? value.bind(target) : value;
        },
      });
      const setup = await extension.setup(session, options);
      return {
        ...setup,
        close: () => {
          markPGliteSessionClosing(pg);
          return subscriptions.close();
        },
        namespaceObj: subscriptions.wrap(setup.namespaceObj, queued),
      };
    },
  };
}
