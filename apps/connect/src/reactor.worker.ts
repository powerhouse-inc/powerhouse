import {
  createReactorInspector,
  DriveCollectionId,
  HardenedPGliteDialect,
  type GroupCommitPGliteInstance,
  IN_MEMORY_PGLITE_STORAGE_FACTS,
  InMemoryQueue,
  queryThroughDialect,
  PGLITE_IDB_STORAGE_FACTS,
  ReactorBuilder,
  ReactorClientBuilder,
  type ChannelConfig,
  type Database,
  type InspectorAccess,
  type ISyncManager,
  type JwtHandler,
  type ReactorFeatureFlags,
  type ReactorInspector,
  type Remote,
  type RemoteFilter,
  type RemoteOptions,
  type UnsupportedStoredDocuments,
} from "@powerhousedao/reactor";
import { baseDocumentModels } from "@powerhousedao/reactor-browser/base-document-models";
import {
  describeLoadFailure,
  dispatchInspectorOp,
  dispatchSyncInspectionOp,
  FORWARDED_EVENT_TYPES,
  isSyncInspectionOp,
  ReactorHost,
  SIGNING_IDENTITY_NEEDED_EVENT,
  SYNC_REFUSED_EVENT,
  SYNC_STATUS_CHANGED_EVENT,
  WorkerPackageLoader,
  type SyncInspectionOpTargets,
  type WorkerMigrationState,
  type WorkerPackageSource,
} from "@powerhousedao/reactor-browser/rpc";
import type {
  PeerManifest,
  SignaturePolicy,
} from "@powerhousedao/shared/document-model";
import {
  createRelationalDb,
  type IRelationalDb,
} from "@powerhousedao/shared/processors";
import * as commonDocumentModels from "@powerhousedao/powerhouse-vetra-packages/document-models";
import {
  loadFlaggedDocumentModels,
  bundledModels,
} from "./reactor-worker-models.js";
import { SelectorWorkers } from "./selector-workers.js";
import { createWorkerModelRegistrar } from "./reactor-worker-registry.js";
import { bearerAudiences } from "@renown/sdk/bearer-audience";
import {
  BrowserKeyStorage,
  RenownCryptoBuilder,
  type RenownCryptoSigner,
} from "@renown/sdk/crypto";
import { createWorkerIdentity } from "./reactor-worker-identity.js";
import { createWorkerSignerConfig } from "./reactor-worker-signer.js";
import { configureConnectChannelScheme } from "./utils/reactor-channel-scheme.js";
import type { RenownTrustEndpoints } from "./utils/renown-trust.js";
import { closeWithin } from "./utils/close-within.js";
import { createWorkerLocalPeers } from "./utils/worker-local-peers.js";
import { createWorkerStores } from "./utils/worker-stores.js";
import { reloadOnPoisonedStore } from "./utils/poisoned-store-reload.js";
import { createLazyStore } from "./utils/lazy-store.js";
import { createStoreLocks } from "./utils/store-lock.js";
import { toStoredDocumentsRefused } from "./utils/stored-documents-refused.js";
import type * as PgLiveModuleNs from "@electric-sql/pglite/live";
import { ConsoleLogger } from "document-model";
import { Kysely } from "kysely";
import { readPgVersionFile } from "./utils/pglite-idb.js";
import { observeLiveTask } from "./utils/live-subscriptions.js";
import { loadPgLive, queuedLive } from "./utils/pglite-live.js";
import {
  coerceMajor,
  CURRENT_PG_MAJOR,
  loadPGliteModule,
  resolvePgMajorForRuntime,
  type SupportedPgMajor,
} from "./utils/pglite-major.js";
import {
  type BackupStrategy,
  type FileDataEntry,
  clearFileData,
  migrateIdb,
  readFileData,
  writeFileData,
} from "./utils/pglite-migrate-core.js";

import { PROJECT_PACKAGE_SOURCE_NAME } from "./utils/worker-package-sources.js";

console.info("[reactor.worker] module evaluating");

// Common models the tab bundles as a local package; not CDN-loadable, so the
// worker imports them directly. Workflow is a flag-gated chunk.
const common = bundledModels("@powerhousedao/vetra", commonDocumentModels);

type WorkerConstruct = {
  namespace: string;
  relationalNamespace: string;
  cdnUrl: string;
  packageSpecs: string[];
  // Absolute-URL shared-deps import map from the main thread; lets package
  // sources that import shared deps load as blobs in the worker (import
  // maps don't apply here).
  sharedImports?: Record<string, string>;
  // Loads the workflow package's document models.
  workflowsEnabled?: boolean;
  // The worker has no runtime config, so the chain its bearer tokens are scoped
  // to is passed in; leaving it unset would sign for a chain nobody issues on.
  renownChainId?: number;
  // Same reason: enforcement flags arrive from the tab. Absent means all off,
  // which is what a tab on an older build sends.
  featureFlags?: Partial<ReactorFeatureFlags>;
  // Absent (an older tab) means off.
  multiReactor?: boolean;
  // Absent (an older tab) means IndexedDB.
  storeInMemory?: boolean;
  // What new documents are created as; absent means the reactor's default.
  createSignaturePolicy?: SignaturePolicy;
  // Absent means the reactor's default, refuse.
  unsupportedStoredDocuments?: UnsupportedStoredDocuments;
  // Where the trust policy verifies signers under authEnforcement.
  renownEndpoints?: RenownTrustEndpoints;
  // URL-addressed packages (local project models the registry cannot serve).
  packageSources?: WorkerPackageSource[];
};

let loader: WorkerPackageLoader | undefined;
let signer: RenownCryptoSigner | undefined;
let syncManager: ISyncManager | undefined;
let shutdownReactor: ((stopping?: Promise<void>) => Promise<void>) | undefined;
// The concrete queue: a deploy's drain reads `paused` and the executing jobs,
// which IQueue lacks.
let reactorQueue: InMemoryQueue | undefined;
let syncStopped: Promise<void> | undefined;
type RelationalStore = {
  pg: PgLiveModuleNs.PGliteWithLive;
  db: IRelationalDb;
  /** The Kysely `db` wraps; RPC SQL goes through its queue, not at the client. */
  kysely: Kysely<unknown>;
  close: () => Promise<void>;
};
type OwnedStorage = {
  reactorPg?: {
    close: () => Promise<void>;
  };
  /** The one Kysely over the reactor store; inspector SQL goes through its queue. */
  reactorDb?: Kysely<Database>;
  reactorIdb?: string;
  relationalIdb?: string;
  reactorNamespace?: string;
  relationalNamespace?: string;
};
const owned: OwnedStorage = {};
// Set from the construct before either store opens.
let storeInMemory = false;

function storeDataDir(namespace: string): string {
  return storeInMemory ? "memory://" : `idb://${namespace}`;
}

// An in-memory store has no data dir: always the current major.
async function readStoreMajor(namespace: string) {
  if (storeInMemory) return null;
  return coerceMajor(await readPgVersionFile(`/pglite/${namespace}`));
}
// Another worker (a retired one, or a second gen) may still have these stores open.
const storeLocks = createStoreLocks();
let inspector: ReactorInspector | undefined;
let syncInspection: SyncInspectionOpTargets | undefined;
const INSPECTOR_ACCESS: InspectorAccess = { admin: true, sql: true };
// Asks the tabs once `host` exists: only a signature asks.
const identity = createWorkerIdentity({
  askTabs: () => host.broadcastBusEvent(SIGNING_IDENTITY_NEEDED_EVENT, {}),
});
const localPeers = createWorkerLocalPeers(
  new ConsoleLogger(["reactor.worker", "local-sync"]),
);

// Cloneable projection of a Remote: meta (carries channelConfig) + connection snapshot.
function toWireRemote(remote: Remote) {
  return {
    meta: remote.meta,
    connectionState: remote.channel.getConnectionState(),
  };
}

// Rebuild renown crypto from the shared renownKeyDB keypair (origin-scoped IndexedDB).
async function buildWorkerCrypto(chainId: number | undefined) {
  const keyStorage = await BrowserKeyStorage.create();
  const builder = new RenownCryptoBuilder().withKeyPairStorage(keyStorage);
  if (chainId !== undefined) {
    builder.withChainId(chainId);
  }
  return builder.build();
}

// Open against the major already on disk so a legacy PG16 dir isn't read by PG17.
async function openReactorPglite(namespace: string) {
  await storeLocks.acquire(namespace);
  const detected = await readStoreMajor(namespace);
  const major = resolvePgMajorForRuntime(detected);
  if (major !== 17) {
    console.warn(
      `[reactor.worker] Running against legacy PGlite data dir (Postgres ${major}). Migrate to PG17 from the Connect banner or the Inspector.`,
    );
  }
  const { PGlite } = await loadPGliteModule(major);
  // Group commit relies on syncToFs waiting for IndexedDB.
  const pg = new PGlite(storeDataDir(namespace), { relaxedDurability: false });
  await pg.waitReady;
  return { pg, detected };
}

// Called only after boot, by which point `host` exists.
const onStorePoisoned = reloadOnPoisonedStore((reason, gen) =>
  host.retireAndReload(reason, gen),
);

// Opened on the first relational query: processors don't run in the worker, so
// most sessions never need it, nor its second PGlite download.
async function openRelational(namespace: string): Promise<RelationalStore> {
  let pg: { close: () => Promise<void> } | undefined;
  try {
    await storeLocks.acquire(namespace);
    const detected = await readStoreMajor(namespace);
    const major = resolvePgMajorForRuntime(detected);
    if (major !== 17) {
      console.warn(
        `[reactor.worker] Relational store opening legacy PGlite data dir (Postgres ${major}). Migrate to PG17 from the Connect banner or the Inspector.`,
      );
    }
    const [{ PGlite }, { live }] = await Promise.all([
      loadPGliteModule(major),
      loadPgLive(major),
    ]);
    // Chrome can terminate the worker as soon as the last tab receives its reply.
    const opened = new PGlite(storeDataDir(namespace), {
      relaxedDurability: false,
      extensions: { live: queuedLive(live, () => kysely) },
    });
    pg = opened;
    await opened.waitReady;
    const kysely: Kysely<unknown> = new Kysely<unknown>({
      dialect: new HardenedPGliteDialect(opened, {
        onPoisoned: onStorePoisoned,
      }),
    });
    console.info(
      `[reactor.worker] Relational store opened: ${storeDataDir(namespace)} (Postgres ${major}).`,
    );
    return {
      pg: opened as unknown as PgLiveModuleNs.PGliteWithLive,
      kysely,
      db: createRelationalDb(kysely),
      close: () => opened.close(),
    };
  } catch (error) {
    await stores.releaseFailedOpen(namespace, pg);
    throw error;
  }
}

const relational = createLazyStore({
  open: openRelational,
  discard: (namespace, store) => stores.releaseFailedOpen(namespace, store),
});

// An admin flow works on the relational files even when it was never opened.
async function lockRelationalFiles(): Promise<void> {
  await relational.settled();
  if (owned.relationalNamespace) {
    await storeLocks.acquire(owned.relationalNamespace);
  }
}

let migrationState: WorkerMigrationState = { status: "idle" };

function setMigration(state: WorkerMigrationState): void {
  migrationState = state;
  host.setMigrationState(state);
}

const inMemoryBackup: BackupStrategy = {
  snapshot: (idbName) => readFileData(idbName),
  rollback: (handle, idbName) =>
    writeFileData(idbName, handle as FileDataEntry[]),
  discard: () => Promise.resolve(),
  commit: () => Promise.resolve(),
};

async function closeUnbounded(
  store: { close: () => Promise<void> } | undefined,
): Promise<boolean> {
  try {
    await store?.close();
    return true;
  } catch (error) {
    console.error("[reactor.worker] closing a store failed:", error);
    return false;
  }
}

// Reads the store at call time; a retire clears it.
async function queryReactorDb(sql: string, params?: unknown[]) {
  if (!owned.reactorDb) {
    throw new Error("Reactor store not available");
  }
  return queryThroughDialect(owned.reactorDb, sql, params);
}

const RETIRE_STOP_MS = 5_000;

// Once only; the reactor's stop awaits the channels it closes.
function stopSync(): void {
  const manager = syncManager;
  syncManager = undefined;
  syncInspection = undefined;
  try {
    syncStopped = manager?.shutdown().completed ?? syncStopped;
  } catch (error) {
    console.error("[reactor.worker] stopping sync failed:", error);
  }
}

// A poisoned statement can hold up the reactor's stop, so it is bounded.
async function stopReactorWithin(timeoutMs: number): Promise<void> {
  stopSync();
  const stopping = Promise.allSettled([
    syncStopped,
    shutdownReactor?.(syncStopped),
  ]);
  syncStopped = undefined;
  shutdownReactor = undefined;
  reactorQueue = undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const expired = new Promise<void>((resolve) => {
    timer = setTimeout(() => {
      console.error(
        `[reactor.worker] reactor stop did not finish within ${timeoutMs}ms`,
      );
      resolve();
    }, timeoutMs);
  });
  await Promise.race([stopping, expired]);
  clearTimeout(timer);
}

const stores = createWorkerStores({
  locks: storeLocks,
  stopReactor: () => stopReactorWithin(RETIRE_STOP_MS),
  stopSync,
  queue: () => reactorQueue,
  relational: () => relational.snapshot(),
  reactor: () => ({
    namespace: owned.reactorNamespace,
    store: owned.reactorPg,
  }),
  forget: () => {
    inspector = undefined;
    relational.forget();
    owned.reactorPg = undefined;
    owned.reactorDb = undefined;
  },
  isRetired: () => host.retired,
  retireWorker: (reason) => host.retireAndReload(reason, crypto.randomUUID()),
});

const workerName = (self as { name?: string }).name ?? "";

const selectors =
  typeof Worker === "function" ? undefined : new SelectorWorkers();
const host = new ReactorHost({
  requireHello: true,
  namespace: workerName,
  onSelectorPort: selectors && ((port) => selectors.attach(port)),
  selectorRefusals: () => loader?.selectorRefusals,
  selectorApprovals: () => loader?.selectorApprovals,
  onJoin: async (raw) => {
    const project = (raw as WorkerConstruct | undefined)?.packageSources?.find(
      (source) => source.name === PROJECT_PACKAGE_SOURCE_NAME,
    );
    if (project) await loader?.offerSelectorRepair(project);
  },
  onRetire: localPeers.retiring(() => stores.retire()),
  drainBeforeReload: () => stores.drain(),
  onAdminRestart: () =>
    host.retireAndReload("admin restart", crypto.randomUUID()),
  onAdminClearStorage: () =>
    stores.runAdmin({
      close: closeWithin,
      run: async () => {
        await lockRelationalFiles();
        for (const idbName of [owned.reactorIdb, owned.relationalIdb]) {
          if (idbName) {
            await clearFileData(idbName);
          }
        }
        return "storage cleared";
      },
      failed: "clearing storage failed",
    }),
  onAdminMigrate: () =>
    stores.runAdmin({
      close: closeUnbounded,
      begin: () =>
        setMigration({
          status: "migrating",
          legacyMajor: migrationState.legacyMajor,
        }),
      run: async () => {
        try {
          await lockRelationalFiles();
          for (const idbName of [owned.reactorIdb, owned.relationalIdb]) {
            if (idbName) {
              await migrateIdb(
                idbName,
                (phase) =>
                  setMigration({
                    status: "migrating",
                    legacyMajor: migrationState.legacyMajor,
                    phase,
                  }),
                inMemoryBackup,
              );
            }
          }
          return "migration complete";
        } catch (error) {
          console.error("[reactor.worker] Migration failed:", error);
          setMigration({
            status: "failed",
            error: error instanceof Error ? error.message : String(error),
          });
          return "migration failed";
        }
      },
      failed: "migration failed",
    }),
  build: async (raw) => {
    let phase = "init";
    try {
      const construct = raw as WorkerConstruct;
      localPeers.serve(construct.multiReactor ?? false);
      phase = "loading packages";
      console.info(`[reactor.worker] boot: ${phase}`);
      loader = new WorkerPackageLoader({
        cdnUrl: construct.cdnUrl,
        importPackage: (url) =>
          import(/* @vite-ignore */ url) as Promise<Record<string, unknown>>,
        sharedImports: construct.sharedImports,
      });
      await loader.loadPackages(construct.packageSpecs);
      // URL-addressed packages: the project's own models in dev, prebuilt
      // bundles under __reactor_worker__/packages/ in production.
      await loader.loadSources(construct.packageSources ?? []);
      for (const failure of loader.loadFailures) {
        if (failure.invalidExports) throw failure.error;
        console.error(
          `[reactor.worker] failed to load package ${failure.name} from ${failure.url}:`,
          failure.error,
        );
      }
      const flaggedModels = await loadFlaggedDocumentModels({
        workflowsEnabled: construct.workflowsEnabled,
      });
      const staticModels = baseDocumentModels.concat(
        common.models,
        flaggedModels.models,
      );
      const models = staticModels.concat(loader.models);
      const staticIndexes = [...common.indexes, ...flaggedModels.indexes];
      const loadedIndexes = loader.indexPackages;
      phase = "opening pglite stores";
      console.info(`[reactor.worker] boot: ${phase}`);

      owned.reactorNamespace = construct.namespace;
      owned.relationalNamespace = construct.relationalNamespace;
      storeInMemory = construct.storeInMemory ?? false;
      // Armed only after this open: concurrent PGlite constructors consume the
      // same cached one-shot wasm "Response" object.
      const reactor = await openReactorPglite(construct.namespace);
      const pg = reactor.pg;
      owned.reactorPg = pg;
      // Unset in memory: admin clear and migrate then have no files to touch.
      if (!storeInMemory) {
        owned.reactorIdb = `/pglite/${construct.namespace}`;
        owned.relationalIdb = `/pglite/${construct.relationalNamespace}`;
      }
      const relationalMajor = await readStoreMajor(
        construct.relationalNamespace,
      );
      relational.arm(construct.relationalNamespace);
      // A store is migratable when coerceMajor kept it (a supported legacy
      // major) and it is not the current one; openers already read PG_VERSION.
      const legacyMajor = [reactor.detected, relationalMajor].find(
        (m): m is SupportedPgMajor => m !== null && m !== CURRENT_PG_MAJOR,
      );
      if (legacyMajor !== undefined) {
        setMigration({ status: "needed", legacyMajor });
      }
      phase = "building crypto";
      console.info(`[reactor.worker] boot: ${phase}`);
      const crypto = await buildWorkerCrypto(construct.renownChainId);
      phase = "building signer";
      const built = await createWorkerSignerConfig(
        crypto,
        construct,
        identity.signerUser,
      );
      signer = built.signer;
      signer.ensureUser = () => identity.ensure();
      // The bearer carries the user's credential: a host that keeps its
      // record (sign-in by link, an enrolled pseudonym) verifies it there.
      // It names the switchboard it goes to (F3g), unless that one answered
      // as pre-F3g (the refusal handler below).
      const jwtHandler: JwtHandler = async (url: string) => {
        const user = identity.current;
        if (!user) return undefined;
        const credential = identity.credential;
        const aud = bearerAudiences.audFor(url);
        return crypto.getBearerToken(user.address, {
          expiresIn: 10,
          ...(aud ? { aud } : {}),
          ...(credential ? { credential } : {}),
        });
      };
      phase = "building reactor module";
      console.info(`[reactor.worker] boot: ${phase}`);
      let stopped = Promise.resolve();
      const reactorBuilder = new ReactorBuilder()
        .withIndexPolicy({
          tenant: "default",
          revision: "1",
          selectorRevisionConflict: "isolate",
          selectorWorker: selectors?.spawn,
        })
        .withShutdownHook(() => stopped)
        .withDocumentModelSources(models)
        .withModelIndexes(...staticIndexes, ...loadedIndexes)
        .withExecutorConfig({ featureFlags: construct.featureFlags ?? {} })
        .withJwtHandler(jwtHandler)
        // The tabs hold the refusal handler and the sign-in gate. A pre-F3g
        // switchboard's refusal of a bearer that named it is retried without
        // aud at the next poll, and is not theirs.
        .withSyncRefusalHandler((url, refusal) => {
          if (
            bearerAudiences.refused(url, refusal, bearerAudiences.audFor(url))
          )
            return;
          host.broadcastBusEvent(SYNC_REFUSED_EVENT, { url, ...refusal });
        })
        .withGroupCommitPGlite({
          pg: pg as unknown as GroupCommitPGliteInstance,
          onUnrecoverable: onStorePoisoned,
          onDiagnostic: (message, error) =>
            console.error(`[reactor.worker] pglite: ${message}`, error),
        })
        .withStorageFacts(
          storeInMemory
            ? IN_MEMORY_PGLITE_STORAGE_FACTS
            : PGLITE_IDB_STORAGE_FACTS,
        );
      configureConnectChannelScheme(reactorBuilder, {
        multiReactor: construct.multiReactor ?? false,
        createLocalChannelFactory: () => localPeers.createChannelFactory(),
      });
      if (construct.unsupportedStoredDocuments) {
        reactorBuilder.withUnsupportedStoredDocuments(
          construct.unsupportedStoredDocuments,
        );
      }
      const builder = new ReactorClientBuilder()
        .withSigner(built.signerConfig)
        .withReactorBuilder(reactorBuilder);
      builder.withDocumentModelLoader(loader);
      if (construct.createSignaturePolicy) {
        builder.withCreateSignaturePolicy(construct.createSignaturePolicy);
      }
      const module = await builder.buildModule();
      const registry = module.reactorModule?.documentModelRegistry;
      if (registry) {
        const packages = loader;
        const registrar = createWorkerModelRegistrar(registry, staticModels);
        registrar.markRegistered(models);
        packages.bindIndexRegistry(registry, loadedIndexes, staticIndexes, {
          staticModels,
          onReplace(types) {
            registrar.replaceFamilies(types, packages.models);
            registrar.syncManifests(packages.upgradeManifests);
          },
        });
        // Discovery can have loaded more models while the reactor was opening.
        registrar.registerNew(packages.models);
        registrar.syncManifests(packages.upgradeManifests);
      }
      const syncModule = module.reactorModule?.syncModule;
      syncManager = syncModule?.syncManager;
      syncInspection = {
        inspector: syncModule?.syncInspector,
        admin: syncModule?.syncAdmin,
      };
      const queue = module.reactorModule?.queue;
      reactorQueue = queue instanceof InMemoryQueue ? queue : undefined;
      const rm = module.reactorModule;
      if (rm) {
        shutdownReactor = (stopping) => {
          stopped = stopping ?? Promise.resolve();
          return rm.shutdown();
        };
        owned.reactorPg = rm.groupCommitStorage ?? pg;
        owned.reactorDb = rm.database;
        inspector = createReactorInspector(rm, { access: INSPECTOR_ACCESS });
      }
      for (const type of FORWARDED_EVENT_TYPES) {
        module.eventBus.subscribe(type, (forwardedType, event) =>
          host.broadcastBusEvent(forwardedType, event),
        );
      }
      if (construct.multiReactor && syncManager) {
        localPeers.attach(syncManager);
      }
      syncManager?.onSyncStatusChange((documentId, status) =>
        host.broadcastBusEvent(SYNC_STATUS_CHANGED_EVENT, {
          documentId,
          status,
        }),
      );
      console.info("[reactor.worker] boot: complete");
      return module.client;
    } catch (error) {
      console.error(`[reactor.worker] boot failed at phase "${phase}":`, error);
      // The next hello rebuilds, unless a store did not close and the worker retired.
      await stores.releaseAfterBootFailure();
      throw toStoredDocumentsRefused(error);
    }
  },
  registerPackages: async (specs, sources) => {
    if (!loader) {
      return;
    }
    const packages = await loader.updatePackages(specs);
    const reloaded = await loader.reloadSources(sources ?? []);
    const failures = [...packages.failures, ...reloaded.failures];
    if (failures.length > 0) {
      throw new AggregateError(
        failures.map((failure) => failure.error),
        `Failed to load package(s): ${failures.map(describeLoadFailure).join("; ")}`,
      );
    }
  },
  unregisterPackages: (names) => {
    loader?.removePackages(names);
    return Promise.resolve();
  },
  // Read per message: the flag arrives with the construct, after the host exists.
  get onAdoptSyncPeer() {
    return localPeers.adoptHandler();
  },
  get onRemoveSyncPeer() {
    return localPeers.removeHandler();
  },
  onIdentity: (user) => {
    identity.set(user);
    if (signer) {
      signer.user = identity.signerUser;
    }
  },
  onSyncOp: async (method, args) => {
    if (!syncManager) {
      throw new Error("SyncManager not available");
    }
    if (isSyncInspectionOp(method)) {
      return dispatchSyncInspectionOp(
        syncInspection ?? {},
        INSPECTOR_ACCESS,
        method,
        args,
      );
    }
    switch (method) {
      case "list":
        return syncManager.list().map(toWireRemote);
      case "add": {
        const [name, collectionIdKey, channelConfig, filter, options] =
          args as [
            string,
            string,
            ChannelConfig,
            RemoteFilter | undefined,
            RemoteOptions | undefined,
          ];
        const remote = await syncManager.add(
          name,
          DriveCollectionId.fromKey(collectionIdKey),
          channelConfig,
          filter,
          options,
        );
        return toWireRemote(remote);
      }
      case "bindRemote":
        await syncManager.bindRemote(args[0] as string, args[1] as string);
        return undefined;
      case "setPeerManifest":
        await syncManager.setPeerManifest(
          args[0] as string,
          args[1] as PeerManifest | null,
        );
        return undefined;
      case "peerAgreementBasis":
        return syncManager.agreement().basis();
      case "listHolds":
        return syncManager.listHolds(
          args[0] as { remoteName?: string; documentId?: string } | undefined,
        );
      case "remove":
        await syncManager.remove(args[0] as string);
        return undefined;
      case "triggerPull":
        syncManager.triggerPull(args[0] as string);
        return undefined;
      default:
        throw new Error(`Unknown sync op: ${method}`);
    }
  },
  getRelationalDb: async () => {
    const store = await relational.get();
    if (!store) throw new Error("Relational store not available");
    return store.kysely;
  },
  onLiveQuery: async (sql, params, onResults) => {
    const store = await relational.get();
    if (!store) {
      throw new Error("Relational store not available");
    }
    const live = await store.pg.live.query(sql, params, (results) =>
      onResults(results),
    );
    return () => {
      observeLiveTask("unsubscribe", () => live.unsubscribe());
    };
  },
  onInspectorOp: async (method, args) => {
    if (!inspector) {
      throw new Error("Inspector not available");
    }
    return dispatchInspectorOp(
      { inspector, dbQuery: { queryDb: queryReactorDb } },
      INSPECTOR_ACCESS,
      method,
      args,
    );
  },
});

type WorkerGlobalErrorEvent = {
  message?: string;
  error?: unknown;
  reason?: unknown;
};

const globalScope = self as unknown as {
  addEventListener: (
    type: "error" | "unhandledrejection",
    listener: (event: WorkerGlobalErrorEvent) => void,
  ) => void;
  onconnect: ((event: MessageEvent) => void) | null;
};

globalScope.addEventListener("error", (event) => {
  console.error(
    "[reactor.worker] uncaught error",
    event.message ?? event.error ?? event,
  );
});
globalScope.addEventListener("unhandledrejection", (event) => {
  console.error("[reactor.worker] unhandled rejection", event.reason);
});

globalScope.onconnect = (event) => {
  const port = event.ports.at(0);
  if (port) {
    try {
      host.connectPort(port);
    } catch (error) {
      console.error("[reactor.worker] failed to connect port", error);
    }
  }
};
