import type { PGlite } from "@electric-sql/pglite";
import {
  ChannelScheme,
  createReactorInspector,
  HardenedPGliteDialect,
  IN_MEMORY_PGLITE_STORAGE_FACTS,
  LOCAL_CHANNEL_TYPE,
  LocalChannelFactory,
  LocalChannelPortRegistry,
  PGLITE_IDB_STORAGE_FACTS,
  PGLITE_PATH_STORAGE_FACTS,
  queryThroughDialect,
  ReactorBuilder,
  ReactorClientBuilder,
  ReactorInspector,
  SyncBuilder,
  type Database,
  type IDocumentModelLoader,
  type IInspectorStorageHealthProvider,
  type InspectorAccess,
  type InProcessReactorClientModule,
  type IReactorDbQuery,
  type JwtHandler,
  type ReactorFeatureFlags,
} from "@powerhousedao/reactor";
import { baseDocumentModels } from "@powerhousedao/reactor-browser/base-document-models";
import type {
  DocumentModelModule,
  ISigner,
  UpgradeManifest,
} from "@powerhousedao/shared/document-model";
import { childLogger } from "document-model";
import { Kysely } from "kysely";
import {
  buildAttachmentModule,
  type AttachmentModule,
} from "./attachments/index.js";
import { createLocalSigner } from "./signer.js";
import type { StoreLocks } from "./store-lock.js";
import { DEFAULT_REACTOR_STORAGE, openReactorStore } from "./store.js";
import type { ReactorAttachmentsConfig } from "./attachments/types.js";
import { isLocalOnlySync } from "./sync-mode.js";
import type { ReactorStorageConfig } from "./types.js";

/** Everything the realm-local reactor graph is built from. */
export type BuildReactorOptions = {
  /** Store namespace; `reactorStorageNamespace(descriptor.name)`. */
  namespace: string;
  storage?: ReactorStorageConfig;
  /**
   * Models registered directly. Defaults to `baseDocumentModels` so drives
   * work out of the box; pass `[]` for a reactor with no models at all.
   */
  documentModelModules?: DocumentModelModule[];
  upgradeManifests?: UpgradeManifest<readonly number[]>[];
  featureFlags?: Partial<ReactorFeatureFlags>;
  /** `null` builds no sync module; omitted means {@link ChannelScheme.CONNECT}. */
  channelScheme?: ChannelScheme | null;
  /** A lone local factory, no gql; a gql scheme composes a local factory anyway. */
  localSync?: boolean;
  jwtHandler?: JwtHandler;
  /** Defaults to a fresh {@link LocalSigner}. */
  signer?: ISigner;
  /** Resolves models on demand; the worker path passes its package loader. */
  documentModelLoader?: IDocumentModelLoader;
  /** Attachment byte movement; absent, no attachment store and no replicator. */
  attachments?: ReactorAttachmentsConfig;
  /** The store's session is poisoned and never reused; the host restarts. */
  onUnrecoverable?: (cause: Error) => void;
  /** Bound on stopping sync and the reactor at shutdown; the store closes after. */
  stopTimeoutMs?: number;
  /** Held on a persistent store from open to close, across realms. */
  storeLocks?: StoreLocks;
};

/** A built reactor plus the handles a host needs to inspect and tear it down. */
export type BuiltReactor = {
  module: InProcessReactorClientModule;
  pg: PGlite;
  /** In-process inspector over this module's live components. */
  inspector: ReactorInspector;
  /** Raw SQL against this reactor's own store. */
  dbQuery: IReactorDbQuery;
  /** Brokered local-sync ports; absent only without a sync module. */
  localChannelPorts?: LocalChannelPortRegistry;
  /** Present when the build asked for attachments. */
  attachments?: AttachmentModule;
  /** Stops sync, kills the reactor, closes the store. */
  shutdown: () => Promise<void>;
  /** True once {@link shutdown} has been entered. */
  isShutdown: () => boolean;
};

const MONITOR_ACCESS: InspectorAccess = { admin: true, sql: true };

/** As Connect's worker: a poisoned statement can hold up the reactor's stop. */
const REACTOR_STOP_MS = 5_000;

async function settleWithin(
  work: Promise<boolean>,
  timeoutMs: number,
): Promise<boolean> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<boolean>((resolve) => {
    timer = setTimeout(() => {
      console.error(
        `[reactor-monitor] reactor stop did not finish within ${timeoutMs}ms`,
      );
      resolve(false);
    }, timeoutMs);
  });
  try {
    return await Promise.race([work, expired]);
  } finally {
    clearTimeout(timer);
  }
}

/** True only when the store is known closed; as Connect's `closeWithin`. */
async function closeStore(close: () => Promise<void>): Promise<boolean> {
  try {
    await close();
    return true;
  } catch (error) {
    console.error("[reactor-monitor] store close failed:", error);
    return false;
  }
}

function reportUnrecoverable(cause: Error): void {
  console.error("[reactor-monitor] reactor store poisoned:", cause);
}

/** A poisoned memory or path session reports unhealthy, as group commit does. */
function dialectHealth(): IInspectorStorageHealthProvider & {
  markPoisoned(): void;
} {
  let healthy = true;
  return {
    markPoisoned: () => {
      healthy = false;
    },
    getStorageHealth: () => ({
      tracked: true,
      healthy,
      everRecreated: false,
      recreateCount: 0,
    }),
  };
}

/** One reactor in this realm; the in-process and worker kinds both build here. */
export async function buildMonitorReactor(
  options: BuildReactorOptions,
): Promise<BuiltReactor> {
  const storage = options.storage ?? DEFAULT_REACTOR_STORAGE;
  const onUnrecoverable = options.onUnrecoverable ?? reportUnrecoverable;
  // Before the lock: a throw here must not leave the store held.
  const signer = options.signer ?? (await createLocalSigner());
  const lock = storage.kind === "memory" ? undefined : options.storeLocks;
  const unlock = () => lock?.release(options.namespace);
  // A store that did not close may still be open: no other owner may open it.
  const releaseAfterClose = (closed: boolean): void => {
    if (closed) {
      unlock();
    } else if (lock) {
      lock.keep(options.namespace);
      console.error(
        `[reactor-monitor] ${options.namespace} stays held until this realm ends`,
      );
    }
  };
  await lock?.acquire(options.namespace);
  let pg: PGlite;
  try {
    pg = await openReactorStore(options.namespace, storage);
  } catch (error) {
    unlock();
    throw error;
  }

  let storageHealth: IInspectorStorageHealthProvider | undefined;
  let db: Kysely<Database> | undefined;
  let localChannelPorts: LocalChannelPortRegistry | undefined;
  let module: InProcessReactorClientModule;
  let syncStopped = Promise.resolve();
  try {
    const models = options.documentModelModules ?? baseDocumentModels;
    const localOnly = isLocalOnlySync(options.localSync);
    const scheme = localOnly
      ? null
      : options.channelScheme === undefined
        ? ChannelScheme.CONNECT
        : options.channelScheme;
    localChannelPorts =
      localOnly || scheme !== null
        ? new LocalChannelPortRegistry({
            logger: childLogger(["reactor-monitor", "local-sync"]),
          })
        : undefined;

    const reactorBuilder = new ReactorBuilder()
      .withShutdownHook(() => syncStopped)
      .withDocumentModelSources(models)
      .withExecutorConfig({ featureFlags: options.featureFlags ?? {} });

    if (storage.kind === "idb") {
      reactorBuilder.withGroupCommitPGlite({
        pg,
        onUnrecoverable,
        onDiagnostic: (message, error) =>
          console.error(`[reactor-monitor] pglite: ${message}`, error),
      });
      reactorBuilder.withStorageFacts(PGLITE_IDB_STORAGE_FACTS);
    } else {
      const health = dialectHealth();
      storageHealth = health;
      db = new Kysely<Database>({
        dialect: new HardenedPGliteDialect(pg, {
          onPoisoned: (cause) => {
            health.markPoisoned();
            onUnrecoverable(cause);
          },
        }),
      });
      reactorBuilder
        .withKysely(db)
        .withStorageFacts(
          storage.kind === "memory"
            ? IN_MEMORY_PGLITE_STORAGE_FACTS
            : PGLITE_PATH_STORAGE_FACTS,
        );
    }

    if (options.upgradeManifests && options.upgradeManifests.length > 0) {
      reactorBuilder.withUpgradeManifests(options.upgradeManifests);
    }
    const localFactory = localChannelPorts
      ? new LocalChannelFactory(
          childLogger(["reactor-monitor", "local-channel"]),
          localChannelPorts.provider,
        )
      : undefined;
    if (localOnly && localFactory) {
      reactorBuilder.withSync(
        new SyncBuilder().withChannelFactory(localFactory),
      );
    } else if (scheme !== null && localFactory) {
      reactorBuilder
        .withChannelScheme(scheme)
        .withAdditionalChannelFactory(LOCAL_CHANNEL_TYPE, localFactory);
    }
    if (options.jwtHandler) {
      reactorBuilder.withJwtHandler(options.jwtHandler);
    }

    const clientBuilder = new ReactorClientBuilder()
      .withReactorBuilder(reactorBuilder)
      .withSigner(signer);
    if (options.documentModelLoader) {
      clientBuilder.withDocumentModelLoader(options.documentModelLoader);
    }

    module = await clientBuilder.buildModule();
  } catch (error) {
    releaseAfterClose(await closeStore(() => pg.close()));
    throw error;
  }

  const rm = module.reactorModule;
  const database = rm?.database ?? db;
  const dbQuery: IReactorDbQuery = {
    queryDb: (sql, params) => {
      if (!database) {
        return Promise.reject(new Error("This reactor has no database"));
      }
      return queryThroughDialect(database, sql, params);
    },
  };
  let attachments: AttachmentModule | undefined;
  let shuttingDown: Promise<void> | undefined;
  const shutdown = (): Promise<void> => {
    shuttingDown ??= (async () => {
      if (attachments) {
        try {
          await attachments.shutdown();
        } catch (error) {
          console.error("[reactor-monitor] attachment shutdown failed:", error);
        }
      }
      syncStopped = (async () => {
        const sync = rm?.syncModule?.syncManager;
        if (sync) {
          try {
            await sync.shutdown().completed;
          } catch (error) {
            console.error("[reactor-monitor] sync shutdown failed:", error);
          }
        }
        localChannelPorts?.close();
      })();
      const stopping = (async () => {
        try {
          if (rm) {
            await rm.shutdown();
            return true;
          }
          await Promise.all([syncStopped, module.reactor.kill().completed]);
        } catch (error) {
          console.error("[reactor-monitor] reactor shutdown failed:", error);
        }
        return false;
      })();
      const destroyed = await settleWithin(
        stopping,
        options.stopTimeoutMs ?? REACTOR_STOP_MS,
      );
      try {
        if (!destroyed) await database?.destroy();
      } catch (error) {
        console.error("[reactor-monitor] database destroy failed:", error);
      }
      // Group commit flushes, then closes pg itself.
      const store = rm?.groupCommitStorage ?? pg;
      releaseAfterClose(await closeStore(() => store.close()));
    })();
    return shuttingDown;
  };

  let inspector: ReactorInspector;
  try {
    inspector = rm
      ? createReactorInspector(rm, { storageHealth, access: MONITOR_ACCESS })
      : new ReactorInspector({});

    if (options.attachments) {
      if (!rm) {
        throw new Error(
          "attachments were requested but this reactor build has no reactor module to attach a byte store to; attachment byte movement is in-process only",
        );
      }
      attachments = buildAttachmentModule({
        config: options.attachments,
        namespace: options.namespace,
        eventBus: module.eventBus,
        documentModelRegistry: rm.documentModelRegistry,
        ...(rm.syncModule ? { syncManager: rm.syncModule.syncManager } : {}),
        ...(options.jwtHandler ? { jwtHandler: options.jwtHandler } : {}),
      });
      attachments.replicator.start();
    }
  } catch (error) {
    await shutdown();
    throw error;
  }

  return {
    module,
    pg,
    inspector,
    dbQuery,
    ...(localChannelPorts ? { localChannelPorts } : {}),
    ...(attachments ? { attachments } : {}),
    shutdown,
    isShutdown: () => shuttingDown !== undefined,
  };
}
