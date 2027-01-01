import type { PGlite } from "@electric-sql/pglite";
import {
  IN_MEMORY_PGLITE_STORAGE_FACTS,
  PGLITE_IDB_STORAGE_FACTS,
} from "@powerhousedao/reactor";
import {
  relationalKysely,
  subscribeRelationalPoisoned,
} from "@powerhousedao/reactor-browser/relational";
import {
  createRelationalDb,
  type IRelationalDb,
} from "@powerhousedao/shared/processors";
import { loadPgLive, queuedLive } from "./utils/pglite-live.js";
import {
  detectReactorPgMajor,
  detectRelationalPgMajor,
  loadPGliteModule,
  resolvePgMajorForRuntime,
  type DetectedMajor,
  type SupportedPgMajor,
} from "./utils/pglite-runtime.js";
import { reloadPageForPoisonedStore } from "./utils/poisoned-store-budget.js";
import {
  REACTOR_PGLITE_NAME,
  REACTOR_STORE_IN_MEMORY,
  RELATIONAL_PGLITE_NAME,
} from "./utils/storage-namespace.js";

// Separate reactor/relational instances so their transactions can't interleave
// on one session; the wasm download is still shared — PGlite memoizes the
// compiled module per JS realm.

// Off by default: workers hide `Module.FS` (the Inspector needs it) and each
// worker realm re-downloads the wasm.
export const PGLITE_USE_WORKER: boolean = false;

export const REACTOR_STORAGE_FACTS = REACTOR_STORE_IN_MEMORY
  ? IN_MEMORY_PGLITE_STORAGE_FACTS
  : PGLITE_IDB_STORAGE_FACTS;

async function createMainThreadPGlite(
  major: SupportedPgMajor,
  dbName: string,
  owner?: typeof relationalKysely,
): Promise<PGlite> {
  const [{ PGlite }, { live }] = await Promise.all([
    loadPGliteModule(major),
    loadPgLive(major),
  ]);
  const dataDir = REACTOR_STORE_IN_MEMORY ? "memory://" : `idb://${dbName}`;
  const pg = new PGlite(dataDir, {
    // Both stores must finish syncing before their last caller can leave.
    relaxedDurability: false,
    extensions: { live: queuedLive(live, owner) },
  }) as unknown as PGlite;
  // The tab publishes the live namespace as soon as getDb resolves.
  if (owner) await pg.waitReady;
  return pg;
}

async function createWorkerPGlite(
  major: SupportedPgMajor,
  dbName: string,
  owner?: typeof relationalKysely,
): Promise<PGlite> {
  // dbName is owned here so the namespace matches the other origin-scoped stores.
  const meta = { dbName };
  if (major === 16) {
    const [legacyWorker, legacyLive] = await Promise.all([
      import("pglite-legacy-02/worker"),
      import("pglite-legacy-02/live"),
    ]);
    const worker = new Worker(
      new URL("./pglite.worker.legacy.js", import.meta.url),
      { type: "module" },
    );
    return legacyWorker.PGliteWorker.create(worker, {
      meta,
      extensions: { live: queuedLive(legacyLive.live, owner) },
    }) as unknown as PGlite;
  }
  const [{ PGliteWorker }, { live }] = await Promise.all([
    import("@electric-sql/pglite/worker"),
    import("@electric-sql/pglite/live"),
  ]);
  const worker = new Worker(new URL("./pglite.worker.js", import.meta.url), {
    type: "module",
  });
  return PGliteWorker.create(worker, {
    meta,
    extensions: { live: queuedLive(live, owner) },
  }) as unknown as PGlite;
}

// Overlapping cold boots race on PGlite's un-cloned wasm fetch Response and
// re-fetch the fs bundle; chaining avoids both.
let bootChain: Promise<unknown> = Promise.resolve();

function chainedCreate(create: () => Promise<PGlite>): Promise<PGlite> {
  const pending = bootChain.then(create, create);
  bootChain = pending.catch(() => undefined);
  return pending;
}

const CLOSE_TIMEOUT_MS = 30_000;

type PGliteSingleton = {
  get: () => Promise<PGlite>;
  /**
   * Closes and forgets the instance; the next get reopens after the close. A
   * close that does not settle leaves the store unusable until a reload.
   */
  discard: () => Promise<void>;
};

function pgliteSingleton(opts: {
  dbName: string;
  detectMajor: () => Promise<DetectedMajor>;
  label: "reactor" | "relational";
}): PGliteSingleton {
  let cached: Promise<PGlite> | undefined;
  // A second idb:// instance beside one still closing would overwrite its pages.
  let unusable: Error | undefined;
  return {
    get(): Promise<PGlite> {
      if (cached) return cached;
      const pending = chainedCreate(async () => {
        if (unusable) throw unusable;
        const major = resolvePgMajorForRuntime(await opts.detectMajor());
        if (major !== 17) {
          console.warn(
            `[${opts.label}] Opening legacy Postgres ${major} data dir. Migrate to PG17 from the banner or the Inspector → Debug tab.`,
          );
        }
        const owner =
          opts.label === "relational" ? relationalKysely : undefined;
        // The PGlite worker always opens IndexedDB.
        return PGLITE_USE_WORKER && !REACTOR_STORE_IN_MEMORY
          ? createWorkerPGlite(major, opts.dbName, owner)
          : createMainThreadPGlite(major, opts.dbName, owner);
      });
      // Don't cache a rejection: let a later call retry a transient IDB/wasm failure.
      cached = pending;
      pending.catch(() => {
        if (cached === pending) cached = undefined;
      });
      return pending;
    },
    async discard(): Promise<void> {
      const pending = cached;
      if (!pending) return;
      cached = undefined;
      const closing = bootChain.then(async () => {
        const pg = await pending;
        let timer: ReturnType<typeof setTimeout> | undefined;
        try {
          await Promise.race([
            pg.close(),
            new Promise<void>((resolve) => {
              timer = setTimeout(() => {
                unusable = new Error(
                  `[${opts.label}] PGlite did not close within ${CLOSE_TIMEOUT_MS}ms; reload the page to reopen its store`,
                );
                console.warn(unusable.message);
                resolve();
              }, CLOSE_TIMEOUT_MS);
            }),
          ]);
        } finally {
          clearTimeout(timer);
        }
      });
      bootChain = closing.catch(() => undefined);
      try {
        await closing;
      } catch (error) {
        console.error(`[${opts.label}] closing PGlite failed:`, error);
      }
    },
  };
}

const reactorPGlite = pgliteSingleton({
  dbName: REACTOR_PGLITE_NAME,
  detectMajor: detectReactorPgMajor,
  label: "reactor",
});
export const getReactorPGlite = reactorPGlite.get;
export const discardReactorPGlite = reactorPGlite.discard;

const getRelationalPGlite = pgliteSingleton({
  dbName: RELATIONAL_PGLITE_NAME,
  detectMajor: detectRelationalPgMajor,
  label: "relational",
}).get;

let relationalDb: IRelationalDb | undefined;

export async function getDb() {
  const pgLite = await getRelationalPGlite();
  if (!relationalDb) {
    relationalDb = createRelationalDb(relationalKysely(pgLite));
    subscribeRelationalPoisoned(pgLite, reloadPageForPoisonedStore);
  }
  return { pgLite, relationalDb };
}
