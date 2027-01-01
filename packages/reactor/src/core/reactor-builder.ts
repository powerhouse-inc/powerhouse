import type { IndexLocalWriter } from "./local-worker.js";
import { localIndexWriter } from "../indexes/local.js";
import {
  admitIndexStore,
  getIndexAdmission,
} from "../indexes/recovery/index.js";
import { enrollErasureJournals } from "../indexes/erasure-intent.js";
import { indexHosts } from "../indexes/host-api.js";
import { installIndexBarriers } from "../indexes/barrier.js";
import { bindIndexFlusher } from "../indexes/durability.js";
import { ModelIndexReadModel } from "../indexes/read-model.js";
import type { IndexHostPolicy, ModelIndexPackage } from "../indexes/catalog.js";
import type {
  ISigner,
  PeerCapability,
  UpgradeManifest,
} from "@powerhousedao/shared/document-model";
import {
  isPurgeMarker,
  localSupports,
  mergePeerCapabilities,
  PEER_CAPABILITIES,
} from "@powerhousedao/shared/document-model";
import type { ILogger } from "document-model";
import { ConsoleLogger } from "document-model";
import type { Kysely } from "kysely";
import type {
  DbConfig,
  FactorySpec,
  ModelManifestEntry,
  WorkerPoolConfig,
} from "../executor/worker/protocol.js";
import { WorkerPoolJobExecutorManager } from "../executor/worker-pool-job-executor-manager.js";
import { DocumentPurgeService } from "../admin/document-purge-service.js";
import type { WorkerFactory } from "../executor/worker-pool-job-executor-manager.js";
import { CollectionMembershipCache } from "../cache/collection-membership-cache.js";
import { DocumentMetaCache } from "../cache/document-meta-cache.js";
import { StartupYield } from "../storage/kysely/startup-yield.js";
import { KyselyOperationIndex } from "../cache/kysely-operation-index.js";
import { KyselyWriteCache } from "../cache/kysely-write-cache.js";
import { CatchUpScheduler, isCatchUpConsumer } from "../catch-up/scheduler.js";
import {
  createKyselyWatermarkProbe,
  describeWaitingSessions,
  SettledWatermark,
} from "../catch-up/settled-watermark.js";
import {
  defaultCatchUpConfig,
  type CatchUpConfig,
  type CatchUpStatus,
  type ICatchUpConsumer,
} from "../catch-up/types.js";
import type { IOperationIndex } from "../cache/operation-index-types.js";
import { KeyframeCleanupService } from "../admin/keyframe-cleanup-service.js";
import type { IStoreMaintenance } from "../admin/keyframe-cleanup-types.js";
import type { WriteCacheConfig } from "../cache/write-cache-types.js";
import {
  DEFAULT_KEYFRAME_RULE,
  type KeyframeSettings,
} from "../storage/keyframes/keyframe-settings.js";
import type { IWriteCache } from "../cache/write/interfaces.js";
import { EventBus } from "../events/event-bus.js";
import { resolveFeatureFlags } from "./feature-flags.js";
import {
  checkStoredProtocols,
  storedModelRefusals,
  type UnsupportedStoredDocuments,
} from "./stored-protocol-check.js";
import type { IEventBus } from "../events/interfaces.js";
import {
  ReactorEventTypes,
  type JobWriteReadyEvent,
  type StoredModelRefusedEvent,
} from "../events/types.js";
import { storedRefusalName } from "../shared/errors.js";
import {
  KyselyExecutionScope,
  type IExecutionScope,
} from "../executor/execution-scope.js";
import type { IJobExecutorManager } from "../executor/interfaces.js";
import { SimpleJobExecutorManager } from "../executor/simple-job-executor-manager.js";
import { SimpleJobExecutor } from "../executor/simple-job-executor.js";
import {
  DEFAULT_JOB_TIMEOUT_MS,
  type JobExecutorConfig,
} from "../executor/types.js";
import type { SignatureTrustPolicy } from "../signer/types.js";
import { InMemoryJobTracker } from "../job-tracker/in-memory-job-tracker.js";
import { ProcessorManager } from "../processors/processor-manager.js";
import type { IQueue } from "../queue/interfaces.js";
import { InMemoryQueue } from "../queue/queue.js";
import type {
  BuiltInReadModelKind,
  ProjectionWorkerFactory,
} from "../projection/index.js";
// Imported from the leaf module, not the projection barrel: the barrel pulls
// in worker_threads transports that this file otherwise only reaches through
// a dynamic import.
import { BUILT_IN_READ_MODEL_KINDS } from "../projection/read-model-kinds.js";
import type {
  ProjectionShardHooks,
  ProjectionShardManager,
} from "../projection/projection-shard-manager.js";
import {
  DEFAULT_COMMIT_CHUNK_SIZE,
  DEFAULT_READ_MODEL_YIELD_DEADLINE_MS,
  type ReadModelIndexingConfig,
} from "../read-models/base-read-model.js";
import { ReadModelCoordinator } from "../read-models/coordinator.js";
import type { DocumentViewDatabase } from "../read-models/types.js";
import {
  DeletedDocumentRead,
  KyselyDocumentView,
} from "../read-models/document-view.js";
import type {
  IReadModel,
  IReadModelCoordinator,
} from "../read-models/interfaces.js";
import {
  DocumentModelResolver,
  NullDocumentModelResolver,
  type IDocumentModelResolver,
} from "../registry/document-model-resolver.js";
import { DocumentModelRegistry } from "../registry/implementation.js";
import type {
  IDocumentModelLoader,
  IDocumentModelRegistry,
} from "../registry/interfaces.js";
import {
  ConsistencyTracker,
  type IConsistencyTracker,
} from "../shared/consistency-tracker.js";
import {
  KyselyDocumentIndexer,
  type IndexerDatabase,
} from "../storage/kysely/document-indexer.js";
import { KyselyKeyframeStore } from "../storage/kysely/keyframe-store.js";
import { KyselyWriteIdentityStore } from "../storage/kysely/write-identity-store.js";
import { DEFAULT_FLUSH_SYNC_TIMEOUT_MS } from "../storage/kysely/group-commit-pglite-client.js";
import {
  createGroupCommitStorage,
  type GroupCommitPGliteOptions,
  type GroupCommitStorage,
} from "../storage/kysely/group-commit-storage.js";
import { DEFAULT_STATEMENT_TIMEOUT_MS } from "../storage/kysely/pglite-dialect.js";
import { KyselyOperationStore } from "../storage/kysely/store.js";
import type { Database as StorageDatabase } from "../storage/kysely/types.js";
import {
  createForwardingPoolInstrumentation,
  instrumentPgPool,
  type ForwardingPoolInstrumentation,
  type PoolInstrumentation,
} from "../storage/pool-instrumentation.js";
import {
  checkMigrationFloor,
  MigrationFloorError,
  recordMigrationRelease,
} from "../storage/migration-floor.js";
import {
  REACTOR_SCHEMA,
  runMigrations,
} from "../storage/migrations/migrator.js";
import type { MigrationStrategy } from "../storage/migrations/types.js";
import { DefaultSubscriptionErrorHandler } from "../subs/default-error-handler.js";
import { ReactorSubscriptionManager } from "../subs/react-subscription-manager.js";
import { SubscriptionNotificationReadModel } from "../subs/subscription-notification-read-model.js";
import { GroupReevaluationTrigger } from "./group-reevaluation-trigger.js";
import { CompositeChannelFactory } from "../sync/channels/composite-channel-factory.js";
import {
  GqlRequestChannelFactory,
  GQL_CHANNEL_TYPE,
} from "../sync/channels/gql-request-channel-factory.js";
import {
  GqlResponseChannelFactory,
  POLLING_CHANNEL_TYPE,
} from "../sync/channels/gql-response-channel-factory.js";
import type { IChannelFactory } from "../sync/interfaces.js";
import { SyncBuilder } from "../sync/sync-builder.js";
import type {
  JwtHandler,
  LocalPeer,
  SyncRefusalHandler,
} from "../sync/types.js";
import { ChannelScheme } from "../sync/types.js";
import { createDefaultDatabase } from "./create-default-database.js";
import {
  IN_MEMORY_PGLITE_STORAGE_FACTS,
  POSTGRES_STORAGE_FACTS,
  UNKNOWN_STORAGE_FACTS,
} from "../inspector/storage-facts.js";
import type { ReactorStorageFacts } from "../inspector/types.js";
import { CatchUpPriority } from "../processors/catch-up-priority.js";
import { ProcessorTimingSettings } from "../processors/processor-stats.js";
import { SyncManager } from "../sync/sync-manager.js";
import type { MemoryTelemetry } from "../telemetry/memory-telemetry.js";
import { DEFAULT_DRIVE_CONTAINER_TYPES } from "./drive-container-types.js";
import { resolveModelSources } from "./model-sources.js";
import type { DocumentModelSource } from "./model-sources.js";
import { Reactor } from "./reactor.js";
import { CreateProtocolSelector } from "../client/create-protocol.js";
import type {
  Database,
  DegradedComponent,
  InProcessReactorModule,
  InProcessSyncModule,
  IReactor,
  ReactorFeatures,
} from "./types.js";
import { createProtocolGate } from "../protocol/gate.js";

/**
 * Dependencies provided to read-model factories registered via
 * `withReadModelFactory`. These are constructed inside `buildModule()`, which
 * is why factory-based registration is needed for read models that depend on
 * them (`BaseReadModel` subclasses, in particular).
 */
export interface ReadModelFactoryDeps {
  documentModelRegistry: IDocumentModelRegistry;
  operationIndex: IOperationIndex;
  writeCache: IWriteCache;
  processorManagerConsistencyTracker: IConsistencyTracker;
}

/**
 * Factory that builds a pre-ready read model from internal reactor
 * dependencies once they are available. Awaited during `buildModule()`.
 */
export type ReadModelFactory = (
  deps: ReadModelFactoryDeps,
) => IReadModel | Promise<IReadModel>;

/**
 * Dependencies handed to a coordinator factory registered via
 * `withReadModelCoordinatorFactory`. All constructed inside `buildModule()`.
 */
export interface ReadModelCoordinatorFactoryDeps {
  /** Host bus: subscribe to JOB_WRITE_READY, emit JOB_READ_READY. */
  eventBus: IEventBus;
  logger: ILogger;
  /**
   * `withReadModel` + `withReadModelFactory` models, in registration order.
   * Excludes documentView/documentIndexer so a worker owner cannot
   * double-index them.
   */
  readModels: IReadModel[];
  /** Post-ready: runs after JOB_READ_READY so callbacks see fresh reads. */
  subscriptionNotificationReadModel: IReadModel;
  /** Post-ready: every package-installed processor. */
  processorManager: IReadModel;
  /** Host document view; lookup surface only, never indexed by the factory. */
  documentView: IReadModel;
  /** Host document indexer; lookup surface only, never indexed by the factory. */
  documentIndexer: IReadModel;
  /**
   * Builds and starts a projection shard manager on this event bus with the
   * host consistency trackers wired. Registers no shutdown hook: the factory
   * owns the manager's lifecycle through `registerShutdownHook`.
   */
  createProjectionShardManager: (
    config: ProjectionShardBuilderConfig & ProjectionShardHooks,
  ) => Promise<ProjectionShardManager>;
  /** Appends to the list `withShutdownHook` uses; hooks run in order. */
  registerShutdownHook: (hook: () => Promise<void>) => void;
}

/**
 * Factory that builds the read-model coordinator from reactor internals.
 * Awaited during `buildModule()`.
 */
export type ReadModelCoordinatorFactory = (
  deps: ReadModelCoordinatorFactoryDeps,
) => IReadModelCoordinator | Promise<IReadModelCoordinator>;

export type {
  DocumentModelSource,
  FileModelSource,
  PackageModelSource,
  ResolvedModelSources,
} from "./model-sources.js";

type WorkerPoolBase = {
  /** Number of worker threads to spawn; also the sticky-routing modulus. */
  numWorkers: number;
};

/**
 * Executor worker-pool configuration. Either `db` (default thread
 * transport; each worker opens its own Postgres pool) or a custom
 * `factory` transport is required by construction — an enabled pool
 * without connection info is unrepresentable.
 */
export type WorkerPoolOptions =
  | (WorkerPoolBase & { db: DbConfig; factory?: WorkerFactory })
  | (WorkerPoolBase & { db?: DbConfig; factory: WorkerFactory });

/**
 * Caller-facing config for {@link ReactorBuilder.withProjectionShards}.
 * When set, the builder replaces the in-process
 * {@link ReadModelCoordinator} with a {@link ProjectionShardManager} that
 * fans JOB_WRITE_READY events to N projection workers sharded by
 * documentId.
 *
 * @see Sharded projection workers sub-feature brief
 *   (Powerhouse board wiki id: eb26f01f-8f68-4918-a6f6-ac7a4679b533)
 */
export type ProjectionShardBuilderConfig = {
  shardCount: number;
  /**
   * Kinds each shard indexes before its job reaches READ_READY.
   *
   * Together with {@link postReadyKinds} these must name every
   * {@link BuiltInReadModelKind} exactly once — the host's own copies of
   * those models never index under sharding, so a kind named in neither
   * list is indexed by nobody, and one named in both is indexed twice.
   * `buildModule` rejects any other combination.
   */
  preReadyKinds: BuiltInReadModelKind[];
  /** Kinds each shard indexes after READ_READY. See {@link preReadyKinds}. */
  postReadyKinds: BuiltInReadModelKind[];
  /**
   * Connection info for the projection workers' own pools. Falls back to
   * the executor worker pool's `db` when {@link ReactorBuilder.withWorkerPool}
   * is configured with one.
   */
  db?: DbConfig;
  poolSize?: number;
  initTimeoutMs?: number;
  shutdownGraceMs?: number;
  drainTimeoutMs?: number;
  chainDepthReportIntervalMs?: number;
};

/** One contiguous cursor per read model cannot serve shards that each see part of the stream. */
function validateShardCount(shardCount: number): void {
  if (shardCount !== 1) {
    throw new Error(
      `shardCount ${shardCount} is not supported: read-side catch-up keeps one cursor per read model, so projection runs in exactly one worker (shardCount: 1)`,
    );
  }
}

/** A coordinator whose models sweep in a worker reports that status. */
function hasCatchUpStatuses(
  coordinator: IReadModelCoordinator,
): coordinator is IReadModelCoordinator & {
  catchUpStatuses(): CatchUpStatus[];
} {
  return (
    "catchUpStatuses" in coordinator &&
    typeof coordinator.catchUpStatuses === "function"
  );
}

function sameDatabaseTarget(a: DbConfig, b: DbConfig): boolean {
  return a.host === b.host && a.port === b.port && a.database === b.database;
}

/**
 * Requires each built-in kind exactly once across both lists. A kind in
 * neither list is indexed by nobody (host copies never index under a
 * worker), so its reads go stale and its consistency-token waits never
 * resolve; a kind in both is indexed twice per operation.
 */
function validateBuiltInKindCoverage(
  preReadyKinds: BuiltInReadModelKind[],
  postReadyKinds: BuiltInReadModelKind[],
): void {
  const named = [...preReadyKinds, ...postReadyKinds];
  const missing = BUILT_IN_READ_MODEL_KINDS.filter(
    (kind) => !named.includes(kind),
  );
  const duplicated = BUILT_IN_READ_MODEL_KINDS.filter(
    (kind) => named.filter((entry) => entry === kind).length > 1,
  );
  if (missing.length === 0 && duplicated.length === 0) {
    return;
  }
  const problems = [
    missing.length > 0
      ? `never named: ${missing.join(", ")} (would be indexed by no shard, leaving those reads permanently stale and their consistency-token waits unresolvable)`
      : undefined,
    duplicated.length > 0
      ? `named more than once: ${duplicated.join(", ")} (would be indexed twice per operation)`
      : undefined,
  ].filter((problem) => problem !== undefined);
  throw new Error(
    `withProjectionShards requires preReadyKinds and postReadyKinds to name each built-in read model (${BUILT_IN_READ_MODEL_KINDS.join(", ")}) exactly once between them; ${problems.join("; ")}`,
  );
}

/**
 * What the builder builds a channel factory from at build time: what the
 * scheme's own factory gets, the job queue included (a request channel's poll
 * timer runs on it, and only the builder has it).
 */
export type ChannelFactoryContext = {
  readonly logger: ILogger;
  /** From {@link ReactorBuilder.withJwtHandler}. */
  readonly jwtHandler: JwtHandler | undefined;
  readonly queue: IQueue;
  /** From {@link ReactorBuilder.withSyncRefusalHandler}. */
  readonly onRefused: SyncRefusalHandler | undefined;
};

/** A channel factory the builder creates at build time, from its {@link ChannelFactoryContext}. */
export type ChannelFactoryCallback = (
  context: ChannelFactoryContext,
) => IChannelFactory;

/** One row per scheme, so its channel type and its factory cannot disagree. */
type SchemeChannelDescriptor = {
  readonly type: string;
  /** Takes the job queue the CONNECT poll timer needs; only the builder has it. */
  readonly create: (
    logger: ILogger,
    jwtHandler: JwtHandler | undefined,
    queue: IQueue,
    onRefused: SyncRefusalHandler | undefined,
  ) => IChannelFactory;
};

function schemeChannelDescriptor(
  scheme: ChannelScheme,
): SchemeChannelDescriptor {
  switch (scheme) {
    case ChannelScheme.CONNECT:
      return {
        type: GQL_CHANNEL_TYPE,
        create: (logger, jwtHandler, queue, onRefused) =>
          new GqlRequestChannelFactory(logger, jwtHandler, queue, onRefused),
      };
    case ChannelScheme.SWITCHBOARD:
      return {
        type: POLLING_CHANNEL_TYPE,
        create: (logger) => new GqlResponseChannelFactory(logger),
      };
    default: {
      const unsupported: never = scheme;
      throw new Error(
        `Unsupported channel scheme: ${JSON.stringify(unsupported)}`,
      );
    }
  }
}

export class ReactorBuilder {
  private logger?: ILogger;
  private readonly indexPackages: ModelIndexPackage[] = [];
  private indexPolicy: IndexHostPolicy = { revision: "1", tenant: "default" };

  withModelIndexes(...packages: ModelIndexPackage[]): this {
    this.indexPackages.push(...packages);
    return this;
  }

  withIndexPolicy(policy: IndexHostPolicy): this {
    if (!policy.tenant.trim() || !policy.revision.trim())
      throw new Error("Index policies require a tenant and revision.");
    this.indexPolicy = policy;
    return this;
  }

  private documentModelSources: DocumentModelSource[] = [];
  private upgradeManifests: UpgradeManifest<readonly number[]>[] = [];
  private features: ReactorFeatures = {
    legacyProcessorIds: true,
  };
  private readModels: IReadModel[] = [];
  private readModelFactories: ReadModelFactory[] = [];
  private executorManager: IJobExecutorManager | undefined;
  private executorConfig: JobExecutorConfig = {};
  private writeCacheConfig?: Partial<WriteCacheConfig>;
  private keyframeSettings?: KeyframeSettings;
  private storeMaintenance?: IStoreMaintenance;
  private migrationStrategy: MigrationStrategy = "auto";
  private hostRecordsMigrationRelease = false;
  private unsupportedStoredDocuments: UnsupportedStoredDocuments = "refuse";
  private syncBuilder?: SyncBuilder;
  private eventBus?: IEventBus;
  private readModelCoordinator?: IReadModelCoordinator;
  private readModelCoordinatorFactory?: ReadModelCoordinatorFactory;
  private kyselyInstance?: Kysely<Database>;
  private storageFactsOverride?: ReactorStorageFacts;
  private groupCommitPGlite?: GroupCommitPGliteOptions;
  private signer?: ISigner;
  private workerSigner?: FactorySpec;
  private trustPolicy?: SignatureTrustPolicy;
  private workerTrustPolicy?: FactorySpec;
  private signalHandlersEnabled = false;
  private queueInstance?: IQueue;
  private channelScheme?: ChannelScheme;
  private readonly additionalChannelFactories = new Map<
    string,
    IChannelFactory | ChannelFactoryCallback
  >();
  private jwtHandler?: JwtHandler;
  private syncRefusalHandler?: SyncRefusalHandler;
  private documentModelLoader?: IDocumentModelLoader;
  private shutdownHooks: Array<() => Promise<void>> = [];
  private driveContainerTypes: ReadonlySet<string> =
    DEFAULT_DRIVE_CONTAINER_TYPES;
  private workerPool?: WorkerPoolOptions;
  private resolvedModelManifest?: ModelManifestEntry[];
  private modelResolver?: DocumentModelResolver;
  private moduleOnlyModelKeys: string[] = [];
  private projectionShardConfig?: ProjectionShardBuilderConfig;
  private projectionWorkerFactory?: ProjectionWorkerFactory;
  private instrumentedPools: PoolInstrumentation[] = [];
  private catchUpConfig: CatchUpConfig = defaultCatchUpConfig;
  private catchUpPriority: CatchUpPriority = new CatchUpPriority();
  private processorTiming: ProcessorTimingSettings =
    new ProcessorTimingSettings();
  private memoryTelemetry: MemoryTelemetry | undefined;
  private extraPeerCapabilities: PeerCapability[] = [];

  withLogger(logger: ILogger): this {
    this.logger = logger;
    return this;
  }

  /**
   * Register document-model sources: live modules, importable files, or
   * importable packages. Appends across calls. At `buildModule()` every
   * source is resolved host-side and registered on the registry; file and
   * package sources additionally form the worker manifest when the worker
   * pool is enabled (live modules cannot cross a thread boundary).
   */
  withDocumentModelSources(sources: DocumentModelSource[]): this {
    this.documentModelSources.push(...sources);
    return this;
  }

  /** Capabilities beyond the registry, for tests and hosts that ship their own. */
  withPeerCapabilities(extra: readonly PeerCapability[]): this {
    this.extraPeerCapabilities = mergePeerCapabilities(
      this.extraPeerCapabilities,
      extra,
    );
    return this;
  }

  /** The registry plus any capabilities added with withPeerCapabilities. */
  /** The loader-backed resolver the CREATE gate uses; undefined without a loader. */
  getModelResolver(): IDocumentModelResolver | undefined {
    return this.modelResolver;
  }

  getPeerCapabilities(): readonly PeerCapability[] {
    return mergePeerCapabilities(PEER_CAPABILITIES, this.extraPeerCapabilities);
  }

  withUpgradeManifests(manifests: UpgradeManifest<readonly number[]>[]): this {
    this.upgradeManifests = manifests;
    return this;
  }

  withFeatures(features: ReactorFeatures): this {
    this.features = { ...this.features, ...features };
    return this;
  }

  withReadModel(readModel: IReadModel): this {
    this.readModels.push(readModel);
    return this;
  }

  /**
   * Register a factory that builds a pre-ready read model after the reactor's
   * internal `operationIndex`, `writeCache`, and processor-manager consistency
   * tracker are constructed. Use this for read models (e.g. `BaseReadModel`
   * subclasses) that need those dependencies and therefore cannot be built
   * before calling `buildModule()`.
   */
  withReadModelFactory(factory: ReadModelFactory): this {
    this.readModelFactories.push(factory);
    return this;
  }

  withReadModelCoordinator(readModelCoordinator: IReadModelCoordinator): this {
    this.readModelCoordinator = readModelCoordinator;
    return this;
  }

  /**
   * Register a factory that builds the coordinator once the subscription
   * read model, processor manager and host read models exist. Use this, not
   * `withReadModelCoordinator`, for coordinators that compose those internals.
   */
  withReadModelCoordinatorFactory(factory: ReadModelCoordinatorFactory): this {
    this.readModelCoordinatorFactory = factory;
    return this;
  }

  withExecutor(executor: IJobExecutorManager): this {
    this.executorManager = executor;
    return this;
  }

  withExecutorConfig(config: Partial<JobExecutorConfig>): this {
    this.executorConfig = { ...this.executorConfig, ...config };
    return this;
  }

  withWriteCacheConfig(config: Partial<WriteCacheConfig>): this {
    this.writeCacheConfig = config;
    return this;
  }

  /**
   * Interval and keep per document type, plus a default. Workers get the same
   * settings. Without this call: a keyframe every 10 revisions, all kept.
   */
  withKeyframes(settings: KeyframeSettings): this {
    this.keyframeSettings = settings;
    return this;
  }

  /** How a host that owns the store's connection rewrites a table of it. */
  withStoreMaintenance(maintenance: IStoreMaintenance): this {
    this.storeMaintenance = maintenance;
    return this;
  }

  withDriveContainerTypes(types: string[]): this {
    this.driveContainerTypes = new Set(types);
    return this;
  }

  withMigrationStrategy(strategy: MigrationStrategy): this {
    this.migrationStrategy = strategy;
    return this;
  }

  /**
   * For a host that runs one-shot migrations of its own after the build. The
   * build then leaves the store's migration release as it is, and the host
   * calls `recordMigrationRelease` once its migrations have completed.
   * Without this call the build records the release itself.
   */
  withHostMigrations(): this {
    this.hostRecordsMigrationRelease = true;
    return this;
  }

  /**
   * Stored documents at protocol versions this build does not run: "refuse"
   * (the default) fails buildModule; "read-only" starts with a warning, and
   * every job and received row into them is refused.
   */
  withUnsupportedStoredDocuments(mode: UnsupportedStoredDocuments): this {
    this.unsupportedStoredDocuments = mode;
    return this;
  }

  /** Mutually exclusive with {@link withChannelScheme}; setting both fails the build. */
  withSync(syncBuilder: SyncBuilder): this {
    this.syncBuilder = syncBuilder;
    return this;
  }

  /** Tunes the read-side catch-up sweep. */
  withCatchUp(config: Partial<CatchUpConfig>): this {
    this.catchUpConfig = { ...this.catchUpConfig, ...config };
    return this;
  }

  /**
   * Paces processor backfills against requests. Defaults to dynamic with no
   * load source, which holds level 4; a host feeds load through the
   * priority's `setLoadSource` and ticks it.
   */
  withCatchUpPriority(priority: CatchUpPriority): this {
    this.catchUpPriority = priority;
    return this;
  }

  /** Records where processors spend their time. Defaults to off. */
  withProcessorTiming(settings: ProcessorTimingSettings): this {
    this.processorTiming = settings;
    return this;
  }

  /**
   * Gives `telemetry` this reactor's gauges and event counts and puts it on the
   * module. It is never started here; the host decides.
   */
  withMemoryTelemetry(telemetry: MemoryTelemetry): this {
    this.memoryTelemetry = telemetry;
    return this;
  }

  withEventBus(eventBus: IEventBus): this {
    this.eventBus = eventBus;
    return this;
  }

  /**
   * Signs the operations the executor synthesizes: the NOOP an UNDO becomes and
   * the action a REDO rebuilds. Without one they are stored unsigned. Pooled
   * workers import `workerSigner` to build the same signer.
   */
  withSigner(signer: ISigner, workerSigner?: FactorySpec): this {
    this.signer = signer;
    this.workerSigner = workerSigner;
    return this;
  }

  /** Whether {@link withSigner} was called. */
  hasSigner(): boolean {
    return this.signer !== undefined;
  }

  /**
   * Decides at admission whether a key may sign as the user it claims; see
   * {@link SignatureTrustPolicy} for the contract and the default. Pooled
   * workers import `workerTrustPolicy` to build the same policy.
   */
  withTrustPolicy(
    trustPolicy: SignatureTrustPolicy,
    workerTrustPolicy?: FactorySpec,
  ): this {
    this.trustPolicy = trustPolicy;
    this.workerTrustPolicy = workerTrustPolicy;
    return this;
  }

  /** Whether {@link withTrustPolicy} was called. */
  hasTrustPolicy(): boolean {
    return this.trustPolicy !== undefined;
  }

  /**
   * For PGlite pass a single Kysely owner per client. Use that same instance
   * (or its schema views) for every query, including while the reactor starts.
   * A second dialect or a raw client call can run inside a migration and
   * commit or roll back another caller's work.
   */
  withKysely(kysely: Kysely<Database>): this {
    this.kyselyInstance = kysely;
    return this;
  }

  /** Declares the store's facts; without it a caller-supplied store is unknown. */
  withStorageFacts(facts: ReactorStorageFacts): this {
    this.storageFactsOverride = facts;
    return this;
  }

  /**
   * Runs the reactor on an embedded PGlite with group commit: statements stop
   * syncing the filesystem, and the flush moves to a job's write-ready and
   * every sync cursor write. A poisoned session goes to `onUnrecoverable`,
   * since a fallback would leave in-memory read-model positions ahead of the
   * store. The caller keeps `pg` if the build fails; once built, the module's
   * `groupCommitStorage` closes it.
   */
  withGroupCommitPGlite(options: GroupCommitPGliteOptions): this {
    this.groupCommitPGlite = options;
    return this;
  }

  /**
   * Register an externally-constructed pg.Pool's {@link PoolInstrumentation}
   * so it surfaces through {@link ReactorModule.pools}. Use this when the
   * caller built the pool itself (e.g. the in-process bench host wiring) so
   * pool acquire-wait and pool-stat metrics still emit. The builder also
   * registers any pool it constructs internally via {@link createPostgresDatabase}.
   */
  withInstrumentedPool(instrumentation: PoolInstrumentation): this {
    this.instrumentedPools.push(instrumentation);
    return this;
  }

  withQueue(queue: IQueue): this {
    this.queueInstance = queue;
    return this;
  }

  /**
   * Mutually exclusive with {@link withSync}; setting both fails the build.
   * Compose further transports onto the scheme with {@link withAdditionalChannelFactory}.
   */
  withChannelScheme(scheme: ChannelScheme): this {
    this.channelScheme = scheme;
    return this;
  }

  /**
   * Routes `type` to `factory` beside the {@link withChannelScheme} scheme's
   * own factory, through a {@link CompositeChannelFactory}. Build refuses it
   * without a scheme, or when `type` is the scheme's own.
   *
   * `factory` is an instance, or a {@link ChannelFactoryCallback} the build
   * calls with what the scheme's own factory gets (logger, JWT handler, job
   * queue, refusal handler): the form a factory needing the builder's queue
   * takes, such as a `GqlRequestChannelFactory` on a SWITCHBOARD reactor.
   * Remotes rehydrated at sync startup go through the same composite.
   */
  withAdditionalChannelFactory(
    type: string,
    factory: IChannelFactory | ChannelFactoryCallback,
  ): this {
    if (this.additionalChannelFactories.has(type)) {
      throw new Error(
        `A channel factory for the type "${type}" is already registered on this ReactorBuilder`,
      );
    }
    this.additionalChannelFactories.set(type, factory);
    return this;
  }

  withJwtHandler(handler: JwtHandler): this {
    this.jwtHandler = handler;
    return this;
  }

  /** Told when a remote refuses a sync channel's request (HTTP 401 or 403). */
  withSyncRefusalHandler(handler: SyncRefusalHandler): this {
    this.syncRefusalHandler = handler;
    return this;
  }

  withDocumentModelLoader(loader: IDocumentModelLoader): this {
    this.documentModelLoader = loader;
    return this;
  }

  withSignalHandlers(): this {
    this.signalHandlersEnabled = true;
    return this;
  }

  /**
   * Register an async cleanup hook to run during graceful shutdown. Hooks fire
   * after `reactor.kill()` resolves and before `database.destroy()`, so callers
   * that depend on the reactor (e.g. an HTTP API layered on top) can drain
   * cleanly before the underlying kysely instance is torn down. Hook errors are
   * logged and otherwise ignored — one bad hook cannot strand the rest of the
   * shutdown chain.
   */
  withShutdownHook(hook: () => Promise<void>): this {
    this.shutdownHooks.push(hook);
    return this;
  }

  /**
   * Enable the executor worker pool: N `node:worker_threads` workers with
   * sticky per-document routing, replacing the in-process executor. Calling
   * this enables the pool — there is no `enabled` flag. Provide `db`
   * (each worker opens its own Postgres pool; the parent database is built
   * from it too unless {@link withKysely} is set) or a custom `factory`
   * transport.
   */
  withWorkerPool(options: WorkerPoolOptions): this {
    this.workerPool = options;
    return this;
  }

  /**
   * Configure N sharded projection workers. When set, the builder replaces
   * the default in-process {@link ReadModelCoordinator} with a
   * {@link ProjectionShardManager}.
   *
   * Projection workers open their own Postgres pools from `config.db`,
   * falling back to the executor worker pool's `db` when
   * {@link withWorkerPool} is configured with one; only the `poolSize` is
   * overridden by {@link ProjectionShardBuilderConfig.poolSize}. The same
   * model manifest resolved from {@link withDocumentModelSources} is
   * forwarded.
   */
  withProjectionShards(config: ProjectionShardBuilderConfig): this {
    this.projectionShardConfig = config;
    return this;
  }

  /**
   * Inject a custom {@link ProjectionWorkerFactory}. When set, the builder
   * skips default thread-transport wiring for the projection shards and
   * hands the factory directly to {@link ProjectionShardManager}.
   */
  withProjectionWorkerFactory(factory: ProjectionWorkerFactory): this {
    this.projectionWorkerFactory = factory;
    return this;
  }

  getResolvedModelManifest(): ModelManifestEntry[] | undefined {
    return this.resolvedModelManifest;
  }

  /**
   * Importable entries for a type: the boot manifest's, plus those the
   * document model loader added at run time once built.
   */
  getImportableEntries(documentType: string): ModelManifestEntry[] {
    return (
      this.modelResolver?.getImportableEntries(documentType) ??
      (this.resolvedModelManifest ?? []).filter(
        (entry) => entry.documentType === documentType,
      )
    );
  }

  async build(): Promise<IReactor> {
    const module = await this.buildModule();
    return module.reactor;
  }

  async buildModule(): Promise<InProcessReactorModule> {
    this.assertStorageConfiguration();
    const groupCommit = this.groupCommitPGlite
      ? createGroupCommitStorage<Database>(this.groupCommitPGlite)
      : undefined;
    const firstAssemblyHook = this.shutdownHooks.length;
    const startup = new StartupYield();
    try {
      return await this.assembleModule(groupCommit, startup);
    } catch (error) {
      for (const close of this.shutdownHooks
        .splice(firstAssemblyHook)
        .reverse()) {
        try {
          await close();
        } catch (closeError) {
          this.logger?.warn(
            "Reactor startup cleanup failed: @error",
            closeError,
          );
        }
      }
      try {
        await groupCommit?.abandon();
      } catch (closeError) {
        this.logger?.warn(
          "Group commit startup cleanup failed: @error",
          closeError,
        );
      }
      throw error;
    } finally {
      startup.finish();
    }
  }

  /** Refuses what would bypass the flush or leave a poison with no owner. */
  private assertStorageConfiguration(): void {
    const options = this.groupCommitPGlite;
    if (options === undefined) {
      return;
    }
    if (
      typeof (options as Partial<typeof options>).onUnrecoverable !== "function"
    ) {
      throw new Error(
        "withGroupCommitPGlite needs onUnrecoverable: a poisoned session is never reused, so without it the store stays wedged",
      );
    }
    if (this.kyselyInstance !== undefined) {
      throw new Error(
        "withGroupCommitPGlite and withKysely are mutually exclusive: both supply the reactor's database",
      );
    }
    if (this.workerPool !== undefined || this.projectionShardConfig) {
      throw new Error(
        "withGroupCommitPGlite cannot be combined with withWorkerPool or withProjectionShards: those open their own Postgres connections and never see the embedded store or its flush",
      );
    }
    if (this.executorManager !== undefined) {
      throw new Error(
        "withExecutor cannot be combined with withGroupCommitPGlite: only the executor this builder constructs flushes before announcing a job write-ready",
      );
    }
    this.fitJobTimeoutToDurability(options);
  }

  /**
   * A committed job waits for its flush, the statement in flight then one
   * sync, and withholds past that wait. Statements before the commit queue
   * behind the same flush, so the job timeout outlasts the wait too.
   */
  private fitJobTimeoutToDurability(options: GroupCommitPGliteOptions): void {
    const requested = this.executorConfig.durabilityWaitMs;
    const durabilityWaitMs =
      requested ??
      (options.dialect?.statementTimeoutMs ?? DEFAULT_STATEMENT_TIMEOUT_MS) +
        (options.client?.flushSyncTimeoutMs ?? DEFAULT_FLUSH_SYNC_TIMEOUT_MS);
    if (!(Number.isFinite(durabilityWaitMs) && durabilityWaitMs > 0)) {
      throw new Error(
        requested === undefined
          ? `withGroupCommitPGlite needs a positive, finite durabilityWaitMs when its statement and flush sync bounds add up to ${durabilityWaitMs}: otherwise a committed job whose flush never lands waits forever`
          : `withGroupCommitPGlite needs a positive, finite durabilityWaitMs (got ${requested}): otherwise a committed job whose flush never lands waits forever`,
      );
    }
    const configured = this.executorConfig.jobTimeoutMs;
    if (configured !== undefined && configured <= durabilityWaitMs) {
      throw new Error(
        `jobTimeoutMs (${configured}) must exceed withGroupCommitPGlite's durability wait (${durabilityWaitMs}ms: statement + flush sync bounds): statements before a job's commit queue behind the same flush`,
      );
    }
    this.executorConfig = {
      ...this.executorConfig,
      durabilityWaitMs,
      jobTimeoutMs: configured ?? durabilityWaitMs + DEFAULT_JOB_TIMEOUT_MS,
    };
  }

  private async assembleModule(
    groupCommit: GroupCommitStorage<Database> | undefined,
    startup: StartupYield,
  ): Promise<InProcessReactorModule> {
    if (!this.logger) {
      this.logger = new ConsoleLogger(["reactor"]);
    }

    const featureFlags = resolveFeatureFlags(this.executorConfig.featureFlags);
    if (this.executorConfig.protocolSupport === undefined) {
      this.executorConfig = {
        ...this.executorConfig,
        protocolSupport: localSupports(this.getPeerCapabilities(), featureFlags)
          .protocols,
      };
    }

    if (this.channelScheme !== undefined && this.syncBuilder !== undefined) {
      throw new Error(
        "withChannelScheme and withSync are mutually exclusive; use one (the scheme builds its own SyncBuilder)",
      );
    }

    if (
      this.readModelCoordinator !== undefined &&
      this.readModelCoordinatorFactory !== undefined
    ) {
      throw new Error(
        "withReadModelCoordinator and withReadModelCoordinatorFactory are mutually exclusive; register one coordinator source",
      );
    }

    this.assertAdditionalChannelFactories();

    if (
      this.projectionShardConfig !== undefined &&
      this.readModelCoordinatorFactory !== undefined
    ) {
      throw new Error(
        "withProjectionShards and withReadModelCoordinatorFactory are mutually exclusive; the factory owns the projection worker through its createProjectionShardManager dependency",
      );
    }

    if (
      this.projectionShardConfig !== undefined &&
      this.readModelFactories.length > 0
    ) {
      throw new Error(
        "withProjectionShards does not support read models registered through withReadModelFactory; projection workers cannot receive host-only factory dependencies",
      );
    }

    // Same class of bug, quieter: `readModelInstances` is handed to the
    // in-process ReadModelCoordinator only, so anything registered through
    // withReadModel is dropped on the floor under sharding rather than
    // rejected. Fail here instead.
    //
    // `withProjectionShards` replaces the coordinator wholesale, so it also
    // orphans subscriptionNotificationReadModel and processorManager — both
    // built unconditionally below, with no caller registration to guard on.
    // Under bare sharding they are built, initialized, and never fed an
    // operation, which silently disables GraphQL subscriptions and every
    // package-installed processor. (Consistency-token reads are fine: the
    // manager advances the host trackers from the shards' readmodel-indexed
    // reports.) Hosts that need subscriptions, processors or host read
    // models must use `withReadModelCoordinatorFactory` with the hybrid
    // coordinator (`createHybridProjectionCoordinatorFactory`) instead.
    if (
      this.projectionShardConfig !== undefined &&
      this.readModels.length > 0
    ) {
      throw new Error(
        "withProjectionShards does not support read models registered through withReadModel; projection workers build their own read models from the shard config and would silently omit these",
      );
    }

    // Third instance of the same bug, and the quietest: a built-in kind
    // absent from both lists is indexed by nobody. Checked here, before any
    // pool opens, and again in createProjectionShardManager for the
    // coordinator-factory path.
    if (this.projectionShardConfig !== undefined) {
      validateShardCount(this.projectionShardConfig.shardCount);
      validateBuiltInKindCoverage(
        this.projectionShardConfig.preReadyKinds,
        this.projectionShardConfig.postReadyKinds,
      );
    }

    // One resolution pass feeds both sides: the host registry gets every
    // resolved module (in both executor modes), and importable sources form
    // the worker manifest.
    const resolvedSources = await resolveModelSources(
      this.documentModelSources,
    );
    if (this.workerPool) {
      if (resolvedSources.manifest.length === 0) {
        throw new Error(
          "withWorkerPool requires at least one worker-importable document-model source ({ filePath } or { packageName }).",
        );
      }
      if (resolvedSources.moduleOnlyKeys.length > 0) {
        throw new Error(
          `withWorkerPool requires worker-importable sources, but these models were registered only as live modules: ${resolvedSources.moduleOnlyKeys.join(", ")}. Provide a { filePath } or { packageName } source for each.`,
        );
      }
    }
    this.resolvedModelManifest =
      resolvedSources.manifest.length > 0
        ? resolvedSources.manifest
        : undefined;
    this.moduleOnlyModelKeys = resolvedSources.moduleOnlyKeys;

    const documentModelRegistry = new DocumentModelRegistry();
    documentModelRegistry.registerIndexPackages(
      ...(resolvedSources.indexPackages ?? []),
      ...this.indexPackages,
    );
    const protocolGate = createProtocolGate(
      this.executorConfig.protocolSupport ?? {},
      documentModelRegistry,
      this.logger,
    );
    if (this.upgradeManifests.length > 0) {
      const results = documentModelRegistry.registerUpgradeManifests(
        ...this.upgradeManifests,
      );
      for (const result of results) {
        if (result.status === "error") {
          this.logger.error(
            "Failed to register upgrade manifest: @error",
            result.error.message,
          );
        }
      }
    }
    if (resolvedSources.modules.length > 0) {
      const results = documentModelRegistry.registerModules(
        ...resolvedSources.modules,
      );
      for (const result of results) {
        if (result.status === "error") {
          this.logger.error(
            "Failed to register document model: @error",
            result.error.message,
          );
        }
      }
    }

    const reactorDbConfig = this.resolveReactorDbConfig();
    const baseDatabase =
      this.kyselyInstance ??
      groupCommit?.db ??
      (reactorDbConfig
        ? await this.createPostgresDatabase(reactorDbConfig)
        : await createDefaultDatabase());
    const storageFacts =
      this.storageFactsOverride ??
      (this.kyselyInstance || groupCommit
        ? UNKNOWN_STORAGE_FACTS
        : reactorDbConfig
          ? POSTGRES_STORAGE_FACTS
          : IN_MEMORY_PGLITE_STORAGE_FACTS);

    if (this.migrationStrategy === "auto") {
      const result = await runMigrations(baseDatabase, REACTOR_SCHEMA);
      if (!result.success && result.error) {
        if (result.error instanceof MigrationFloorError) {
          throw result.error;
        }
        throw new Error(`Database migration failed: ${result.error.message}`);
      }
    } else {
      await checkMigrationFloor(
        baseDatabase.withPlugin(startup),
        REACTOR_SCHEMA,
      );
    }
    // The schema is no acknowledgment, but nothing would re-pull it.
    await groupCommit?.flusher.flush();

    const scoped = baseDatabase.withSchema(REACTOR_SCHEMA);
    // Injected stores can also be embedded, even when their engine is unknown.
    const database =
      storageFacts.engine === "postgres" ? scoped : scoped.withPlugin(startup);
    if (groupCommit) bindIndexFlusher(database, groupCommit.flusher);
    const admission = await admitIndexStore(
      database,
      this.indexPolicy.tenant,
      this.indexPolicy.recovery,
      this.indexPolicy,
    );
    let assembled = false;
    this.shutdownHooks.push(async () => {
      if (!assembled) await admission.close(false);
    });
    const deferredStoredModels = await checkStoredProtocols(
      baseDatabase,
      REACTOR_SCHEMA,
      this.executorConfig.protocolSupport ?? {},
      this.unsupportedStoredDocuments,
      this.logger,
      (documentType) => protocolGate.registeredModules(documentType),
    );

    const operationStore = new KyselyOperationStore(
      database as unknown as Kysely<StorageDatabase>,
    );
    const keyframeStore = new KyselyKeyframeStore(
      database as unknown as Kysely<StorageDatabase>,
    );

    const eventBus = this.eventBus || new EventBus();
    const resolver = this.documentModelLoader
      ? new DocumentModelResolver(
          documentModelRegistry,
          this.documentModelLoader,
        )
      : new NullDocumentModelResolver(documentModelRegistry);
    if (resolver instanceof DocumentModelResolver) {
      const logger = this.logger;
      resolver.setModelLoadedHook(async (documentType) => {
        // Reported first, so a failing MODEL_LOADED subscriber cannot hide it;
        // a failing refusal subscriber cannot hide MODEL_LOADED either.
        let refusedError: Error | undefined;
        const refusals = storedModelRefusals(
          documentType,
          deferredStoredModels,
          protocolGate.support,
          protocolGate.registeredModules(documentType),
        );
        if (refusals.length > 0) {
          // Writes are refused per job; this only tells the operator.
          logger.error(
            "Loaded model @documentType cannot run its stored documents (@refusals); they stay read-only",
            documentType,
            refusals.map(storedRefusalName).join(", "),
          );
          try {
            await eventBus.emit(ReactorEventTypes.STORED_MODEL_REFUSED, {
              documentType,
              refusals,
            } satisfies StoredModelRefusedEvent);
          } catch (error) {
            refusedError =
              error instanceof Error ? error : new Error(String(error));
          }
        }
        await eventBus.emit(ReactorEventTypes.MODEL_LOADED, { documentType });
        if (refusedError !== undefined) {
          throw refusedError;
        }
      });
      resolver.rememberManifest(this.resolvedModelManifest ?? []);
      this.modelResolver = resolver;
    }
    const queue =
      this.queueInstance ?? new InMemoryQueue(eventBus, resolver, protocolGate);
    const jobTracker = new InMemoryJobTracker(eventBus);

    const cacheConfig: WriteCacheConfig = {
      maxDocuments: this.writeCacheConfig?.maxDocuments ?? 100,
      ringBufferSize: this.writeCacheConfig?.ringBufferSize ?? 10,
      keyframeInterval:
        this.writeCacheConfig?.keyframeInterval ??
        DEFAULT_KEYFRAME_RULE.interval,
      keyframes: this.resolveKeyframeSettings(),
      gate: protocolGate,
    };

    const writeCache = new KyselyWriteCache(
      keyframeStore,
      operationStore,
      documentModelRegistry,
      cacheConfig,
    );
    await writeCache.startup();

    const operationIndex = new KyselyOperationIndex(
      database as unknown as Kysely<StorageDatabase>,
    );

    const settledWatermark = new SettledWatermark(
      createKyselyWatermarkProbe(
        database as unknown as Kysely<StorageDatabase>,
      ),
      this.logger,
    );
    const catchUp = new CatchUpScheduler(
      settledWatermark,
      operationIndex,
      this.catchUpConfig,
      this.logger,
      {
        onSwept: (result, thread) =>
          void eventBus
            .emit(ReactorEventTypes.CATCHUP_SWEPT, { ...result, thread })
            .catch(() => {}),
        describeSessions: (xids) => describeWaitingSessions(database, xids),
      },
    );

    const documentMetaCache = new DocumentMetaCache(operationStore, {
      maxDocuments: 1000,
    });
    await documentMetaCache.startup();

    // Worker executors evict only their own caches; these are the host's.
    const unsubscribeMarkerEviction = eventBus.subscribe<JobWriteReadyEvent>(
      ReactorEventTypes.JOB_WRITE_READY,
      (_type, event) => {
        for (const item of event.operations) {
          if (!isPurgeMarker(item)) continue;
          writeCache.invalidate(item.context.documentId);
          documentMetaCache.invalidate(item.context.documentId);
        }
      },
    );

    const collectionMembershipCache = new CollectionMembershipCache(
      operationIndex,
    );

    const writeIdentityStore = new KyselyWriteIdentityStore(
      database as unknown as Kysely<StorageDatabase>,
    );

    const executionScope: IExecutionScope = new KyselyExecutionScope(
      database as unknown as Kysely<StorageDatabase>,
      operationStore,
      operationIndex,
      keyframeStore,
      writeCache,
      documentMetaCache,
      collectionMembershipCache,
      writeIdentityStore,
    );

    let executorManager = this.executorManager;
    let executorStartCount = this.executorConfig.maxConcurrency ?? 1;
    if (!executorManager) {
      if (this.workerPool) {
        const pool = this.workerPool;
        let factory = pool.factory;
        if (!factory) {
          if (pool.db === undefined) {
            throw new Error(
              "unreachable: worker pool configured without db or factory",
            );
          }
          if (this.signer && !this.workerSigner) {
            this.logger!.warn(
              "Worker pool has no signer spec; pooled workers store synthesized operations unsigned",
            );
          }
          if (this.trustPolicy && !this.workerTrustPolicy) {
            this.logger!.warn(
              "Worker pool has no trust policy spec; pooled workers apply the default trust policy",
            );
          }
          factory = await this.createDefaultWorkerFactory(
            pool.numWorkers,
            pool.db,
            admission.writer || undefined,
          );
        }
        const writer = admission.local && localIndexWriter(admission.local);
        const poolManager = new WorkerPoolJobExecutorManager(
          writer ? (index) => factory(index, writer) : factory,
          eventBus,
          queue,
          jobTracker,
          this.logger,
          resolver,
          operationIndex,
          this.executorConfig.jobTimeoutMs,
          this.executorConfig.deferredJobTtlMs,
          protocolGate,
          admission.writer ? database : undefined,
        );
        executorManager = poolManager;
        executorStartCount = pool.numWorkers;
        if (resolver instanceof DocumentModelResolver) {
          resolver.setBroadcastHook((entry) => poolManager.loadModel(entry));
        }
      } else {
        executorManager = new SimpleJobExecutorManager(
          () =>
            new SimpleJobExecutor(
              this.logger!,
              documentModelRegistry,
              operationStore,
              eventBus,
              writeCache,
              operationIndex,
              documentMetaCache,
              collectionMembershipCache,
              this.driveContainerTypes,
              this.executorConfig,
              executionScope,
              this.signer,
              this.trustPolicy,
              groupCommit?.flusher,
            ),
          eventBus,
          queue,
          jobTracker,
          this.logger,
          resolver,
          this.executorConfig.jobTimeoutMs,
          this.executorConfig.deferredJobTtlMs,
          protocolGate,
        );
      }
    }

    await enrollErasureJournals(database, this.indexPolicy);
    await installIndexBarriers(database, {
      tenant: this.indexPolicy.tenant,
      ...this.indexPolicy.barriers,
    });
    await executorManager.start(executorStartCount);

    // withReadModel + withReadModelFactory models only. Excludes
    // documentView/documentIndexer so a caller-supplied coordinator cannot
    // double-index them alongside a projection worker.
    const callerReadModels: IReadModel[] = Array.from(
      new Set([...this.readModels]),
    );

    // Initializing degraded must not take the reactor down -- a read model that
    // cannot reach its database should not stop the writes. But a bare
    // `console.error` and an absent component is how an operator finds out from
    // a user report instead of from the server: the process reports healthy
    // while answering from an index that stopped at boot. Each failure is now
    // logged against the component that failed and recorded on the module, so a
    // host can refuse readiness on a non-empty list.
    const degradedComponents: DegradedComponent[] = [];
    const startDegraded = (component: string, error: unknown): void => {
      degradedComponents.push({
        component,
        error: error instanceof Error ? error : new Error(String(error)),
      });
      this.logger?.error(
        "Reactor component started degraded: @component",
        component,
        error,
      );
    };

    const readModelIndexing: ReadModelIndexingConfig = {
      commitChunkSize: DEFAULT_COMMIT_CHUNK_SIZE,
      yieldDeadlineMs:
        this.executorConfig.yieldDeadlineMs ??
        DEFAULT_READ_MODEL_YIELD_DEADLINE_MS,
    };

    const documentViewConsistencyTracker = new ConsistencyTracker();
    const documentView = new KyselyDocumentView(
      // @ts-expect-error - Database type is a superset that includes all required tables
      database,
      operationStore,
      operationIndex,
      writeCache,
      documentViewConsistencyTracker,
      featureFlags.documentDecisions
        ? DeletedDocumentRead.StateAtDeletion
        : DeletedDocumentRead.NotFound,
      readModelIndexing,
    );
    documentView.attachCatchUp(
      settledWatermark,
      this.catchUpConfig.maxTrackedAboveCursor,
    );

    try {
      await documentView.init();
    } catch (error) {
      startDegraded("document view", error);
    }

    const modelIndexes = new ModelIndexReadModel(
      database,
      documentModelRegistry,
      this.indexPolicy,
      protocolGate,
      (issue) =>
        this.logger?.error(
          "Selector refused: @code at @path. @reason @repair",
          issue.code,
          JSON.stringify(issue.path),
          issue.message,
          issue.repair,
        ),
    );
    let closingModule = false;
    this.shutdownHooks.push(() => modelIndexes.shutdown());
    await modelIndexes.start(documentView, eventBus);
    indexHosts.register(documentView);
    indexHosts.register(database);

    const documentIndexerConsistencyTracker = new ConsistencyTracker();
    const documentIndexer = new KyselyDocumentIndexer(
      database as unknown as Kysely<IndexerDatabase>,
      operationIndex,
      writeCache,
      documentIndexerConsistencyTracker,
      readModelIndexing,
    );
    documentIndexer.attachCatchUp(
      settledWatermark,
      this.catchUpConfig.maxTrackedAboveCursor,
    );

    try {
      await documentIndexer.init();
    } catch (error) {
      startDegraded("document indexer", error);
    }

    const subscriptionManager = new ReactorSubscriptionManager(
      new DefaultSubscriptionErrorHandler(),
    );

    const subscriptionNotificationReadModel =
      new SubscriptionNotificationReadModel(subscriptionManager, documentView);

    const processorManagerConsistencyTracker = new ConsistencyTracker();
    const processorManager = new ProcessorManager(
      // @ts-expect-error - Database type is a superset that includes all required tables
      database,
      operationIndex,
      writeCache,
      processorManagerConsistencyTracker,
      this.logger!,
      this.driveContainerTypes,
      {
        legacyProcessorIds: this.features.legacyProcessorIds !== false,
        catchUpPriority: this.catchUpPriority,
        processorTiming: this.processorTiming,
      },
    );
    processorManager.attachCatchUp(
      settledWatermark,
      this.catchUpConfig.maxTrackedAboveCursor,
    );

    try {
      await processorManager.init();
    } catch (error) {
      startDegraded("processor manager", error);
    }

    for (const [index, factory] of this.readModelFactories.entries()) {
      // A read model that cannot build or catch up must not take the reactor
      // down with it: log and start degraded, as the indexers above do.
      //
      // A factory carries no id, and a failure has no instance to ask for one,
      // so it is named by registration order plus the function's own name when
      // it has one -- otherwise the log cannot say which of them failed.
      try {
        const readModel = await factory({
          documentModelRegistry,
          operationIndex,
          writeCache,
          processorManagerConsistencyTracker,
        });
        callerReadModels.push(readModel);
      } catch (error) {
        startDegraded(
          `read model ${index}${factory.name ? ` (${factory.name})` : ""}`,
          error,
        );
      }
    }

    const readModelInstances: IReadModel[] = [
      ...callerReadModels,
      documentView,
      documentIndexer,
    ];

    const hostTrackers = {
      "document-view": documentViewConsistencyTracker,
      "document-indexer": documentIndexerConsistencyTracker,
    };
    const readModelCoordinator = this.readModelCoordinator
      ? this.readModelCoordinator
      : this.readModelCoordinatorFactory
        ? await this.readModelCoordinatorFactory({
            eventBus,
            logger: this.logger,
            readModels: callerReadModels,
            subscriptionNotificationReadModel,
            processorManager,
            documentView,
            documentIndexer,
            createProjectionShardManager: (config) =>
              this.createProjectionShardManager(
                config,
                eventBus,
                hostTrackers,
                readModelIndexing,
                false,
                admission.local && localIndexWriter(admission.local),
              ),
            registerShutdownHook: (hook) => this.shutdownHooks.push(hook),
          })
        : this.projectionShardConfig
          ? await this.createProjectionShardManager(
              this.projectionShardConfig,
              eventBus,
              hostTrackers,
              readModelIndexing,
              true,
              admission.local && localIndexWriter(admission.local),
            )
          : new ReadModelCoordinator(eventBus, readModelInstances, [
              subscriptionNotificationReadModel,
              processorManager,
            ]);

    if (hasCatchUpStatuses(readModelCoordinator)) {
      catchUp.addStatusSource(() =>
        readModelCoordinator
          .catchUpStatuses()
          .flatMap((status) => status.consumers),
      );
    }
    const indexedReadModels =
      readModelCoordinator.indexedReadModels?.bind(readModelCoordinator);
    if (indexedReadModels) {
      catchUp.addSource(
        () =>
          indexedReadModels().filter(
            (model): model is IReadModel & ICatchUpConsumer =>
              isCatchUpConsumer(model),
          ),
        "host",
      );
    } else {
      this.logger.warn(
        "The read model coordinator does not report indexedReadModels; the host runs no read-side catch-up sweep",
      );
    }

    const reactor = new Reactor(
      this.logger,
      documentModelRegistry,
      queue,
      jobTracker,
      readModelCoordinator,
      this.features,
      documentView,
      documentIndexer,
      operationStore,
      eventBus,
      executorManager,
      catchUp,
      [unsubscribeMarkerEviction],
      [
        () => processorManager.shutdown(),
        async () => {
          try {
            await modelIndexes.shutdown();
          } finally {
            if (!closingModule) await admission.close(false);
          }
        },
      ],
      protocolGate,
    );
    const createModelResolver = this.modelResolver;
    reactor.setCreateProtocol(
      new CreateProtocolSelector({
        selection: {
          capabilities: this.getPeerCapabilities(),
          flags: featureFlags,
          collectionsOf: () => Promise.resolve({}),
          loadModel: createModelResolver
            ? (documentType) =>
                createModelResolver.ensureModelLoaded(documentType)
            : undefined,
        },
        resolveParent: () => Promise.resolve(undefined),
        modules: async (documentType, signal) =>
          (await reactor.getDocumentModels(documentType, undefined, signal))
            .results,
        logger: this.logger,
      }),
    );

    const localPeer: LocalPeer = {
      capabilities: this.getPeerCapabilities(),
      flags: featureFlags,
      appKey: this.signer?.app?.key,
      protocolVersionsOf: async (documentId, branch) => {
        try {
          const meta = await documentMetaCache.getDocumentMeta(
            documentId,
            branch,
          );
          return meta.protocolVersions;
        } catch {
          return undefined;
        }
      },
      forgetDocument: (documentId) => {
        documentMetaCache.invalidate(documentId);
      },
      modelRefusal: (documentType, versions) =>
        protocolGate.refusalOf(versions, documentType),
    };
    let syncModule: InProcessSyncModule | undefined = undefined;
    if (this.channelScheme) {
      const syncBuilder = new SyncBuilder().withChannelFactory(
        this.buildSchemeChannelFactory(this.channelScheme, this.logger, queue),
      );
      if (groupCommit) syncBuilder.withStorageFlusher(groupCommit.flusher);
      syncModule = syncBuilder.buildModule(
        reactor,
        this.logger,
        operationIndex,
        eventBus,
        database as unknown as Kysely<StorageDatabase>,
        this.driveContainerTypes,
        settledWatermark,
        localPeer,
      );
      await syncModule.syncManager.startup();
    } else if (this.syncBuilder) {
      if (groupCommit) this.syncBuilder.withStorageFlusher(groupCommit.flusher);
      syncModule = this.syncBuilder.buildModule(
        reactor,
        this.logger,
        operationIndex,
        eventBus,
        database as unknown as Kysely<StorageDatabase>,
        this.driveContainerTypes,
        settledWatermark,
        localPeer,
      );
      await syncModule.syncManager.startup();
    }

    let groupReevaluationTrigger: GroupReevaluationTrigger | undefined;
    if (featureFlags.authGroups) {
      groupReevaluationTrigger = new GroupReevaluationTrigger(
        this.logger,
        eventBus,
        queue,
        operationIndex,
        database as unknown as Kysely<DocumentViewDatabase>,
        operationStore,
        documentMetaCache,
        protocolGate,
      );
      groupReevaluationTrigger.attachCatchUp(
        settledWatermark,
        this.catchUpConfig.maxTrackedAboveCursor,
      );
      await groupReevaluationTrigger.startup();
      catchUp.addConsumer(groupReevaluationTrigger, "host");
    }

    const keyframeCleanup = new KeyframeCleanupService(database, {
      schema: REACTOR_SCHEMA,
      settings: this.resolveKeyframeSettings(),
      priority: this.catchUpPriority,
      maintenance: this.storeMaintenance,
    });

    const module: InProcessReactorModule = {
      eventBus,
      documentModelRegistry,
      featureFlags,
      protocolSupport: this.executorConfig.protocolSupport ?? {},
      loadsModelsOnDemand: this.documentModelLoader !== undefined,
      queue,
      jobTracker,
      executorManager,
      database,
      operationStore,
      keyframeStore,
      writeIdentityStore,
      writeCache,
      operationIndex,
      documentView,
      documentViewConsistencyTracker,
      documentIndexer,
      documentIndexerConsistencyTracker,
      readModelCoordinator,
      subscriptionManager,
      processorManager,
      processorManagerConsistencyTracker,
      syncModule,
      reactor,
      groupReevaluationTrigger,
      pools: this.instrumentedPools,
      degradedComponents,
      catchUp,
      catchUpPriority: this.catchUpPriority,
      processorTiming: this.processorTiming,
      memoryTelemetry: this.memoryTelemetry,
      settledWatermark,
      documentPurgeService: new DocumentPurgeService(
        queue,
        jobTracker,
        eventBus,
        modelIndexes,
      ),
      keyframeCleanup,
      storageFacts: { ...storageFacts },
      groupCommitStorage: groupCommit && {
        health: groupCommit.health,
        close: () => groupCommit.close(),
      },
      shutdown: this.createShutdown(reactor, database, () => {
        closingModule = true;
        return Promise.allSettled([modelIndexes.shutdown(), catchUp.stop()]);
      }),
    };
    this.shutdownHooks.push(() => keyframeCleanup.shutdown());

    catchUp.start();

    if (degradedComponents.length > 0) {
      // buildModule assigns a default logger before anything here runs.
      this.logger.warn(
        "Reactor started with @count degraded component(s): @components",
        degradedComponents.length,
        degradedComponents.map(({ component }) => component).join(", "),
      );
    } else if (!this.hostRecordsMigrationRelease) {
      // A degraded start may have skipped a one-shot migration, so only a
      // clean one is recorded. The next clean start records it.
      try {
        await recordMigrationRelease(baseDatabase, REACTOR_SCHEMA);
      } catch (error) {
        this.logger.warn(
          "Could not record the store's migration release: @error",
          error,
        );
      }
    }

    if (this.signalHandlersEnabled) {
      this.attachSignalHandlers(module);
    }

    this.attachMemoryTelemetry(module, eventBus, collectionMembershipCache);
    assembled = true;

    return module;
  }

  /** Module gauges, only for a host that gave a telemetry instance. */
  private attachMemoryTelemetry(
    module: InProcessReactorModule,
    eventBus: IEventBus,
    collectionMembership: CollectionMembershipCache,
  ): void {
    const telemetry = this.memoryTelemetry;
    if (!telemetry) return;
    telemetry.attachEventBus(eventBus);
    const {
      documentIndexerConsistencyTracker,
      documentViewConsistencyTracker,
      executorManager,
      jobTracker,
      processorManager,
      processorManagerConsistencyTracker,
      queue,
      syncModule,
      writeCache,
    } = module;
    if (jobTracker instanceof InMemoryJobTracker) {
      telemetry.addGauge("jobTracker", () => jobTracker.stats());
    }
    if (queue instanceof InMemoryQueue) {
      telemetry.addGauge("queue", () => queue.stats());
    }
    if (
      executorManager instanceof SimpleJobExecutorManager ||
      executorManager instanceof WorkerPoolJobExecutorManager
    ) {
      telemetry.addGauge("deferredJobs", () => executorManager.deferredStats());
    }
    if (processorManager instanceof ProcessorManager) {
      telemetry.addGauge(
        "processors",
        () => processorManager.queueStats().totals,
      );
    }
    const trackers = [
      documentViewConsistencyTracker,
      documentIndexerConsistencyTracker,
      processorManagerConsistencyTracker,
    ].filter(
      (tracker): tracker is ConsistencyTracker =>
        tracker instanceof ConsistencyTracker,
    );
    telemetry.addGauge("consistency", () => {
      const totals = { keys: 0, waiters: 0 };
      for (const tracker of trackers) {
        const { keys = 0, waiters = 0 } = tracker.stats();
        totals.keys += keys;
        totals.waiters += waiters;
      }
      return totals;
    });
    telemetry.addGauge("collectionMembership", () =>
      collectionMembership.stats(),
    );
    if (writeCache instanceof KyselyWriteCache) {
      telemetry.addGauge("writeCache", () => writeCache.stats());
    }
    const syncManager = syncModule?.syncManager;
    if (syncManager instanceof SyncManager) {
      telemetry.addGauge("sync", () => syncManager.stats());
    }
  }

  private assertAdditionalChannelFactories(): void {
    if (this.additionalChannelFactories.size === 0) {
      return;
    }
    if (!this.channelScheme) {
      const types = [...this.additionalChannelFactories.keys()].join(", ");
      throw new Error(
        `withAdditionalChannelFactory([${types}]) needs a withChannelScheme to compose with: without a scheme there is no factory to compose, and a withSync SyncBuilder owns its own. Pass a CompositeChannelFactory to that SyncBuilder instead.`,
      );
    }
    const { type } = schemeChannelDescriptor(this.channelScheme);
    if (this.additionalChannelFactories.has(type)) {
      throw new Error(
        `withAdditionalChannelFactory("${type}", ...) collides with the "${this.channelScheme}" channel scheme, which already serves that channel type`,
      );
    }
  }

  /** Bare without additional factories, so an existing reactor routes as before. */
  private buildSchemeChannelFactory(
    scheme: ChannelScheme,
    logger: ILogger,
    queue: IQueue,
  ): IChannelFactory {
    const { type, create } = schemeChannelDescriptor(scheme);
    const schemeFactory = create(
      logger,
      this.jwtHandler,
      queue,
      this.syncRefusalHandler,
    );

    if (this.additionalChannelFactories.size === 0) {
      return schemeFactory;
    }
    const context: ChannelFactoryContext = {
      logger,
      jwtHandler: this.jwtHandler,
      queue,
      onRefused: this.syncRefusalHandler,
    };
    return new CompositeChannelFactory([
      [type, schemeFactory],
      ...[...this.additionalChannelFactories].map(
        ([additionalType, factory]) =>
          [
            additionalType,
            typeof factory === "function" ? factory(context) : factory,
          ] as const,
      ),
    ]);
  }

  /**
   * The single Postgres config for the parent, executor workers, and
   * projection shards. They must share one physical database (the parent
   * writes operations; workers and shards read them), so divergent
   * worker/shard targets throw. `withKysely` overrides the parent and is not
   * validated against a worker/shard `db`.
   */
  private resolveReactorDbConfig(): DbConfig | undefined {
    const workerDb = this.workerPool?.db;
    const projectionDb = this.projectionShardConfig?.db;
    if (
      workerDb &&
      projectionDb &&
      !sameDatabaseTarget(workerDb, projectionDb)
    ) {
      throw new Error(
        "withWorkerPool({ db }) and withProjectionShards({ db }) must address the same Postgres database (same host, port, and database); the parent writes operations there and the projection shards read them.",
      );
    }
    return workerDb ?? projectionDb;
  }

  /**
   * Constructs a {@link ProjectionShardManager} bound to the host event
   * bus. Builds the default thread-transport factory unless one was
   * injected via {@link withProjectionWorkerFactory}. Calls
   * `manager.startup()` so all N workers reach READY before the reactor
   * is returned to the caller.
   *
   * @param consistencyTrackers The host's trackers for the built-in read
   *   models, keyed by kind. Under sharding the host's own copies of those
   *   models never index an operation, so the manager advances these from the
   *   shards' relayed indexing reports; without them every read carrying a
   *   consistency token waits forever.
   * @param indexing The chunking bounds the host's own read models index
   *   under. The shards' read models are built inside the worker, so without
   *   this they would fall back to the library default and a host that tuned
   *   the cadence would silently get it on the in-process path only.
   * @param registerShutdownHook Whether the builder owns `manager.shutdown()`
   *   at signal time. False for the coordinator-factory path, whose factory
   *   registers its own hook so host chains drain before the worker stops.
   */
  private async createProjectionShardManager(
    config: ProjectionShardBuilderConfig & ProjectionShardHooks,
    eventBus: IEventBus,
    consistencyTrackers: Partial<
      Record<BuiltInReadModelKind, IConsistencyTracker>
    >,
    indexing: ReadModelIndexingConfig,
    registerShutdownHook: boolean,
    indexLocalWriter?: IndexLocalWriter,
  ): Promise<ProjectionShardManager> {
    const parentDb = this.resolveReactorDbConfig();
    const baseDb = config.db ?? parentDb;
    // withProjectionShards and withReadModelCoordinatorFactory are mutually
    // exclusive, so the configured one names the caller in every message here.
    const caller =
      this.projectionShardConfig !== undefined
        ? "withProjectionShards"
        : "withReadModelCoordinatorFactory";
    if (!baseDb) {
      throw new Error(
        `${caller} requires a db (or an executor worker pool configured with one); projection workers need connection info to open their own pools.`,
      );
    }
    const workerDb = this.workerPool?.db;
    if (config.db && workerDb && !sameDatabaseTarget(workerDb, config.db)) {
      throw new Error(
        "withWorkerPool({ db }) and the projection worker db must address the same Postgres database (same host, port, and database); the parent writes operations there and the projection shards read them.",
      );
    }
    // The parent serves reads from the tables the worker writes, so the
    // worker's db must name the parent's database too. A `db` that reached
    // this method through the coordinator factory contributed nothing to
    // `resolveReactorDbConfig`: the factory does not run until long after the
    // parent database is built, so without this guard the parent silently
    // falls back to the default embedded database while the worker projects
    // into Postgres, and the parent's read models never see a projected row.
    // `withKysely` owns the parent connection outright and is not validated.
    if (config.db && this.kyselyInstance === undefined) {
      if (!parentDb) {
        throw new Error(
          `The projection worker db passed to ${caller} must also be the parent reactor's database, but nothing configures the parent: it would fall back to the default embedded database while the worker projects into Postgres. Pass the same { db } to withWorkerPool, or give the parent its connection with withKysely.`,
        );
      }
      if (!sameDatabaseTarget(config.db, parentDb)) {
        throw new Error(
          `The projection worker db passed to ${caller} and the parent reactor database must address the same Postgres database (same host, port, and database); the parent writes operations there and the projection shards read them.`,
        );
      }
    }
    validateShardCount(config.shardCount);
    validateBuiltInKindCoverage(config.preReadyKinds, config.postReadyKinds);
    // The executor pool guard in buildModule only runs with a worker pool.
    if (this.moduleOnlyModelKeys.length > 0) {
      throw new Error(
        `projection workers require worker-importable sources, but these models were registered only as live modules: ${this.moduleOnlyModelKeys.join(", ")}. Provide a { filePath } or { packageName } source for each.`,
      );
    }
    const models = this.resolvedModelManifest ?? [];
    const db: DbConfig = {
      ...baseDb,
      poolSize: config.poolSize ?? baseDb.poolSize,
      applicationName: config.db?.applicationName ?? "reactor-projection-shard",
    };
    const factory =
      this.projectionWorkerFactory ??
      (await this.createDefaultProjectionWorkerFactory());
    const poolInstrumentations: ForwardingPoolInstrumentation[] = [];
    for (let i = 0; i < config.shardCount; i++) {
      const forwarder = createForwardingPoolInstrumentation(
        `projection-shard-${i}`,
      );
      poolInstrumentations.push(forwarder);
      this.instrumentedPools.push(forwarder);
    }
    const { ProjectionShardManager } =
      await import("../projection/projection-shard-manager.js");
    const manager = new ProjectionShardManager({
      indexLocalWriter,
      shardCount: config.shardCount,
      db,
      models,
      preReadyKinds: config.preReadyKinds,
      postReadyKinds: config.postReadyKinds,
      indexing,
      catchUp: this.catchUpConfig,
      protocolSupport: this.executorConfig.protocolSupport,
      keyframes: this.resolveKeyframeSettings(),
      factory,
      logger: this.logger!,
      hostBus: eventBus,
      initTimeoutMs: config.initTimeoutMs,
      shutdownGraceMs: config.shutdownGraceMs,
      drainTimeoutMs: config.drainTimeoutMs,
      chainDepthReportIntervalMs: config.chainDepthReportIntervalMs,
      poolInstrumentations,
      consistencyTrackers,
      onReadReady: config.onReadReady,
      onShardFatal: config.onShardFatal,
    });
    try {
      await manager.startup();
    } catch (error) {
      // A shard that never reached READY leaves a live worker thread behind,
      // which keeps the process alive after the boot error propagates.
      try {
        await manager.shutdown();
      } catch (shutdownError) {
        this.logger!.warn(
          "projection shard manager shutdown after a failed startup also failed: @error",
          shutdownError,
        );
      }
      throw error;
    }
    if (registerShutdownHook) {
      this.shutdownHooks.push(() => manager.shutdown());
    }
    return manager;
  }

  private async createDefaultProjectionWorkerFactory(): Promise<ProjectionWorkerFactory> {
    const [{ createProjectionThreadTransport }, { projectionWorkerEntryPath }] =
      await Promise.all([
        import("../projection/transport.js"),
        import("../projection/projection-worker/index.js"),
      ]);
    return () => createProjectionThreadTransport(projectionWorkerEntryPath);
  }

  /**
   * Default {@link WorkerFactory} used when the pool options carry no
   * custom `factory`. Each worker spawns a real `node:worker_threads`
   * Worker pointing at the compiled `worker/entry.js`.
   */
  private async createDefaultWorkerFactory(
    numWorkers: number,
    db: DbConfig,
    indexRecoveryWriter?: string,
  ): Promise<WorkerFactory> {
    const [{ WorkerHandle }, { createThreadTransport }, { workerEntryPath }] =
      await Promise.all([
        import("../executor/worker/worker-handle.js"),
        import("../executor/worker/transport.js"),
        import("../executor/worker/index.js"),
      ]);
    // The wire protocol keeps its full shape; only "thread" is implemented.
    const poolConfig: WorkerPoolConfig = {
      enabled: true,
      numWorkers,
      workerType: "thread",
    };
    const models = this.resolvedModelManifest ?? [];
    const logger = this.logger!;
    return (index: number, indexLocalWriter?: IndexLocalWriter) => {
      const workerId = `reactor-worker-${index}`;
      const poolInstrumentation = createForwardingPoolInstrumentation(workerId);
      this.instrumentedPools.push(poolInstrumentation);
      return new WorkerHandle({
        workerId,
        index,
        transport: createThreadTransport(workerEntryPath),
        initPayload: {
          poolConfig,
          indexLocalWriter,
          indexBarrierTenant: this.indexPolicy.tenant,
          ...(indexRecoveryWriter && { indexRecoveryWriter }),
          ...(this.indexPolicy.barriers?.route && {
            indexBarrierRoute: this.indexPolicy.barriers.route,
          }),
          ...(this.indexPolicy.barriers?.lifetimeMs && {
            indexBarrierLifetimeMs: this.indexPolicy.barriers.lifetimeMs,
          }),
          db,
          models,
          executorConfig: this.executorConfig,
          signer: this.workerSigner,
          trustPolicy: this.workerTrustPolicy,
          keyframes: this.resolveKeyframeSettings(),
        },
        logger,
        poolInstrumentation,
      });
    };
  }

  /** One answer for every writer: the main thread and all its workers. */
  private resolveKeyframeSettings(): KeyframeSettings {
    const settings = this.keyframeSettings ?? {};
    const interval = this.writeCacheConfig?.keyframeInterval;
    return interval === undefined
      ? settings
      : { ...settings, default: { interval, ...settings.default } };
  }

  /**
   * Builds the parent Kysely instance against a real Postgres server using
   * the same {@link DbConfig} the workers receive at init. Used in the
   * worker-pool path so the parent reactor and each worker thread share
   * storage; PGlite cannot be shared across threads. The constructed pool
   * is wrapped with {@link instrumentPgPool} and the resulting
   * {@link PoolInstrumentation} is pushed onto {@link instrumentedPools} so
   * the reactor module exposes acquire-wait and pool-stat surfaces.
   */
  private async createPostgresDatabase(
    config: DbConfig,
  ): Promise<Kysely<Database>> {
    const { Kysely, PostgresDialect } = await import("kysely");
    const pgModule = await import("pg");
    const Pool = pgModule.default.Pool;
    const pool = new Pool({
      host: config.host,
      port: config.port,
      database: config.database,
      user: config.user,
      password: config.password,
      ssl: config.ssl ? { rejectUnauthorized: false } : undefined,
      application_name: config.applicationName,
      max: config.poolSize,
      connectionTimeoutMillis: config.connectionTimeoutMillis,
      idleTimeoutMillis: config.idleTimeoutMillis,
    });
    this.instrumentedPools.push(
      instrumentPgPool(pool, config.applicationName ?? "reactor-host"),
    );
    return new Kysely<Database>({
      dialect: new PostgresDialect({ pool }),
    });
  }

  /**
   * The module's `shutdown`: one memoized teardown shared by programmatic
   * callers and the signal handlers, so neither path re-kills the reactor,
   * re-runs a hook or re-destroys the database after the other. Reads
   * `shutdownHooks` when it runs, as the signal path always has.
   */
  private createShutdown(
    reactor: IReactor,
    database: Kysely<Database>,
    stopMaintenance: () => Promise<unknown>,
  ): () => Promise<void> {
    const logger = this.logger!;
    const hooks = this.shutdownHooks;
    let shutdown: Promise<void> | undefined;

    const run = async () => {
      try {
        await Promise.all([stopMaintenance(), reactor.kill().completed]);
      } catch (error) {
        await getIndexAdmission(database)?.close(false);
        logger.error("Shutdown failed waiting for reactor:", error);
        throw error;
      }

      let clean = true;
      for (const hook of hooks) {
        try {
          await hook();
        } catch (error) {
          clean = false;
          logger.error("Shutdown hook failed:", error);
        }
      }

      try {
        await getIndexAdmission(database)?.close(clean);
      } finally {
        await database.destroy();
      }

      logger.info("Shutdown complete");
    };

    return () => {
      if (!shutdown) {
        const completion = Promise.withResolvers<void>();
        shutdown = completion.promise;
        void run().then(completion.resolve, completion.reject);
      }
      return shutdown;
    };
  }

  private attachSignalHandlers(module: InProcessReactorModule): void {
    if (
      typeof globalThis === "undefined" ||
      !("process" in globalThis) ||
      typeof globalThis.process.on !== "function"
    ) {
      return;
    }

    const nodeProcess = globalThis.process;
    const realExit = nodeProcess.exit.bind(nodeProcess);
    let shutdownInProgress = false;
    let pendingExitCode: number | undefined;

    // process.exit is a recording shim until teardown finishes: peer SIGINT
    // handlers (vite's bindCLIShortcuts, on by default) would otherwise exit
    // the process before database.destroy(), leaving PGlite's WAL dirty and
    // its data-dir lock held.
    //
    // module.shutdown() is memoized, so a signal during or after a
    // programmatic shutdown waits for that teardown and then exits.
    const handler = async (signal: string) => {
      if (shutdownInProgress) {
        this.logger!.warn(
          `Received ${signal} again, continuing graceful shutdown...`,
        );
        return;
      }

      shutdownInProgress = true;
      nodeProcess.exit = ((code?: number) => {
        pendingExitCode ??= code ?? 0;
        return undefined as never;
      }) as typeof nodeProcess.exit;

      this.logger!.info(`Received ${signal}, starting graceful shutdown...`);

      try {
        await module.shutdown();
      } catch {
        // module.shutdown() logged which step failed.
        nodeProcess.exit = realExit;
        realExit(1);
        return;
      }

      nodeProcess.exit = realExit;
      // A failure code set before the signal (a fatal-error handler) wins
      // over a peer handler's exit(0).
      realExit(pendingExitCode || Number(nodeProcess.exitCode ?? 0));
    };

    nodeProcess.prependListener("SIGINT", () => void handler("SIGINT"));
    nodeProcess.prependListener("SIGTERM", () => void handler("SIGTERM"));
  }
}
