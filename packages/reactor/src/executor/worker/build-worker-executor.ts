import { attachLocalWorker } from "../../core/local-worker.js";
import type {
  DocumentModelModule,
  ISigner,
  OperationWithContext,
} from "@powerhousedao/shared/document-model";
import {
  capturedGrant,
  installIndexBarriers,
  type IndexBarrierGrant,
} from "../../indexes/barrier.js";
import type { ILogger } from "document-model";
import type { Kysely } from "kysely";
import { CollectionMembershipCache } from "../../cache/collection-membership-cache.js";
import { DocumentMetaCache } from "../../cache/document-meta-cache.js";
import { KyselyOperationIndex } from "../../cache/kysely-operation-index.js";
import { KyselyWriteCache } from "../../cache/kysely-write-cache.js";
import type { WriteCacheConfig } from "../../cache/write-cache-types.js";
import { DEFAULT_KEYFRAME_RULE } from "../../storage/keyframes/keyframe-settings.js";
import { DEFAULT_DRIVE_CONTAINER_TYPES } from "../../core/drive-container-types.js";
import type { Database } from "../../core/types.js";
import { EventBus } from "../../events/event-bus.js";
import {
  ReactorEventTypes,
  type JobWriteReadyEvent,
  type SignatureRefusedEvent,
} from "../../events/types.js";
import { DocumentModelRegistry } from "../../registry/implementation.js";
import type { JobMeta } from "../../shared/types.js";
import { KyselyKeyframeStore } from "../../storage/kysely/keyframe-store.js";
import { KyselyOperationStore } from "../../storage/kysely/store.js";
import type { Database as StorageDatabase } from "../../storage/kysely/types.js";
import { REACTOR_SCHEMA } from "../../storage/migrations/migrator.js";
import { KyselyExecutionScope } from "../execution-scope.js";
import { SimpleJobExecutor } from "../simple-job-executor.js";
import type { SignatureTrustPolicy } from "../../signer/types.js";
import type { JobExecutorConfig } from "../types.js";
import type {
  FactorySpec,
  InitMessage,
  ModelManifestEntry,
} from "./protocol.js";
import { defaultLoadFactory } from "./load-spec.js";
import { createProtocolGate } from "../../protocol/gate.js";

/**
 * In-worker capture of the JOB_WRITE_READY event emitted by the executor.
 * The worker forwards `operations` and `jobMeta` back to the parent; the
 * parent re-enriches `collectionMemberships` at emit time.
 */
export type WorkerWriteReadyCapture = {
  indexBarrier?: IndexBarrierGrant;
  operations: OperationWithContext[];
  jobMeta: JobMeta;
};

export type WorkerExecutorStack = {
  executor: SimpleJobExecutor;
  registry: DocumentModelRegistry;
  /**
   * Synchronously pops the most-recent JOB_WRITE_READY captured on this
   * worker's local event bus and clears it. Returns null if the executor
   * did not produce one for this job.
   */
  takeLastWriteReady(): WorkerWriteReadyCapture | null;
  /** Drains the refusals this worker's executor emitted since the last call. */
  takeSignatureRefusals(): SignatureRefusedEvent[];
  /** Drops purged ids from this worker's write and meta caches. */
  evictPurged(documentIds: string[]): void;
};

export type BuildWorkerExecutorOptions = {
  init: InitMessage;
  database: Kysely<Database>;
  logger: ILogger;
  executorConfig?: JobExecutorConfig;
  driveContainerTypes?: ReadonlySet<string>;
  /**
   * Override the module loader used to materialize factory specs. Tests
   * can inject a deterministic resolver instead of touching the real
   * Node module loader.
   */
  loadFactory?: (spec: FactorySpec) => Promise<unknown>;
};

async function loadModelManifest(
  entries: ModelManifestEntry[],
  loadFactory: (spec: FactorySpec) => Promise<unknown>,
  registry: DocumentModelRegistry,
  logger: ILogger,
): Promise<void> {
  for (const entry of entries) {
    let module: DocumentModelModule;
    try {
      module = (await loadFactory(entry.spec)) as DocumentModelModule;
    } catch (error) {
      logger.error(
        "worker failed to load document model: @entry @error",
        entry,
        error,
      );
      throw error;
    }
    const [result] = registry.registerModules(module);
    if (result.status === "error") {
      logger.error(
        "worker failed to register document model: @entry @error",
        entry,
        result.error,
      );
      throw result.error;
    }
  }
}

/**
 * Assembles the in-worker storage stack plus a {@link SimpleJobExecutor}
 * bound to a pre-built Kysely instance. The parent owns the wire protocol
 * and routing; the worker owns everything below `SimpleJobExecutor`.
 *
 * The local event bus exists only to satisfy the executor's contract: its
 * JOB_WRITE_READY emissions are captured here and shipped to the parent
 * via {@link WorkerExecutorStack.takeLastWriteReady}.
 */
export async function buildWorkerExecutor(
  options: BuildWorkerExecutorOptions,
): Promise<WorkerExecutorStack> {
  const { init, database: baseDatabase, logger } = options;
  const driveContainerTypes =
    options.driveContainerTypes ?? DEFAULT_DRIVE_CONTAINER_TYPES;
  const loadFactory = options.loadFactory ?? defaultLoadFactory;

  const registry = new DocumentModelRegistry();
  await loadModelManifest(init.models, loadFactory, registry, logger);

  let signer: ISigner | undefined;
  if (init.signer) {
    try {
      signer = (await loadFactory(init.signer)) as ISigner;
    } catch (error) {
      logger.error(
        "worker failed to load signer: @spec @error",
        init.signer.module,
        error,
      );
      throw error;
    }
  }

  let trustPolicy: SignatureTrustPolicy | undefined;
  if (init.trustPolicy) {
    try {
      trustPolicy = (await loadFactory(
        init.trustPolicy,
      )) as SignatureTrustPolicy;
    } catch (error) {
      logger.error(
        "worker failed to load trust policy: @spec @error",
        init.trustPolicy.module,
        error,
      );
      throw error;
    }
  }

  const database = baseDatabase.withSchema(REACTOR_SCHEMA);
  await attachLocalWorker(database, init.indexLocalWriter);
  if (init.indexBarrierTenant)
    await installIndexBarriers(
      database,
      {
        tenant: init.indexBarrierTenant,
        route: init.indexBarrierRoute,
        lifetimeMs: init.indexBarrierLifetimeMs,
      },
      init.indexRecoveryWriter,
    );
  const operationStore = new KyselyOperationStore(
    database as unknown as Kysely<StorageDatabase>,
  );
  const keyframeStore = new KyselyKeyframeStore(
    database as unknown as Kysely<StorageDatabase>,
  );

  const cacheConfig: WriteCacheConfig = {
    maxDocuments: 100,
    ringBufferSize: 10,
    keyframeInterval: DEFAULT_KEYFRAME_RULE.interval,
    keyframes: init.keyframes,
    gate:
      options.executorConfig?.protocolSupport &&
      createProtocolGate(
        options.executorConfig.protocolSupport,
        registry,
        logger,
      ),
  };
  const writeCache = new KyselyWriteCache(
    keyframeStore,
    operationStore,
    registry,
    cacheConfig,
  );
  await writeCache.startup();

  const operationIndex = new KyselyOperationIndex(
    database as unknown as Kysely<StorageDatabase>,
  );

  const documentMetaCache = new DocumentMetaCache(operationStore, {
    maxDocuments: 1000,
  });
  await documentMetaCache.startup();

  const collectionMembershipCache = new CollectionMembershipCache(
    operationIndex,
  );

  const executionScope = new KyselyExecutionScope(
    database as unknown as Kysely<StorageDatabase>,
    operationStore,
    operationIndex,
    keyframeStore,
    writeCache,
    documentMetaCache,
    collectionMembershipCache,
  );

  const eventBus = new EventBus();
  let lastWriteReady: WorkerWriteReadyCapture | null = null;
  eventBus.subscribe(
    ReactorEventTypes.JOB_WRITE_READY,
    (_t: number, event: JobWriteReadyEvent) => {
      const indexBarrier = capturedGrant(event);
      lastWriteReady = {
        ...(indexBarrier && { indexBarrier }),
        operations: event.operations,
        jobMeta: event.jobMeta,
      };
    },
  );

  let signatureRefusals: SignatureRefusedEvent[] = [];
  eventBus.subscribe(
    ReactorEventTypes.SIGNATURE_REFUSED,
    (_t: number, event: SignatureRefusedEvent) => {
      signatureRefusals.push(event);
    },
  );

  const executorConfig = options.executorConfig ?? {};
  const executor = new SimpleJobExecutor(
    logger,
    registry,
    operationStore,
    eventBus,
    writeCache,
    operationIndex,
    documentMetaCache,
    collectionMembershipCache,
    driveContainerTypes,
    executorConfig,
    executionScope,
    signer,
    trustPolicy,
  );

  return {
    executor,
    registry,
    takeLastWriteReady(): WorkerWriteReadyCapture | null {
      const captured = lastWriteReady;
      lastWriteReady = null;
      return captured;
    },
    takeSignatureRefusals(): SignatureRefusedEvent[] {
      const captured = signatureRefusals;
      signatureRefusals = [];
      return captured;
    },
    evictPurged(documentIds: string[]): void {
      for (const documentId of documentIds) {
        writeCache.invalidate(documentId);
        documentMetaCache.invalidate(documentId);
      }
    },
  };
}
