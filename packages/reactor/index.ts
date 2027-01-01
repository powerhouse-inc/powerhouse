// Attachments
export type { AttachmentHash, AttachmentRef } from "./src/attachments/index.js";

// Action Creators
export {
  addRelationshipAction,
  createDocumentAction,
  deleteDocumentAction,
  documentActions,
  removeRelationshipAction,
  updateRelationshipAction,
  upgradeDocumentAction,
} from "./src/actions/index.js";

// Reactor Interface and Implementation
export {
  DriveClient,
  DriveClientFacade,
  type BatchSubmitter,
  type DriveClientDeps,
  type DriveNodeLookups,
} from "./src/client/drive-client.js";
export { collectAllPages } from "./src/shared/collect-all-pages.js";
export { warnOnce } from "./src/client/deprecations.js";
export {
  DriveReadClient,
  toLegacyNode,
  type DriveReadDeps,
} from "./src/client/drive-read-client.js";
export {
  DriveWriteClient,
  type DriveWriteHalf,
  type DriveWriteReads,
  type DriveWriteStrategies,
} from "./src/client/drive-write-client.js";
export type {
  DriveClientOptions,
  DriveNodeKind,
  DriveNodePage,
  DriveNodeRecord,
  DriveWriteStrategyContext,
  DriveWriteStrategyFactory,
  IDriveNodeSource,
  IDriveWriteStrategy,
} from "./src/client/drive-nodes.js";
export {
  buildCreateJobs,
  createEmptyDocument,
  selectDocumentModelModule,
  upgradeDocumentJob,
  upgradeDocumentWith,
  type UpgradeDocumentDeps,
  type UpgradeOutcome,
} from "./src/client/derivations.js";
export {
  ReactorClient,
  type ActionEvaluationConfig,
} from "./src/client/reactor-client.js";
export { ReactorReadClient } from "./src/client/read-client.js";
export {
  ReactorWriteClient,
  type SubmittedExecution,
} from "./src/client/write-client.js";
export {
  FacadeWriteClient,
  type ReactorClientSurface,
} from "./src/client/facade-write-client.js";
export {
  JobFailedError,
  JobBatchHandle,
  JobSetHandle,
  jobIdsOf,
  mergeConsistencyTokens,
  combineWriteReceipts,
  mergeWriteConsistencyTokens,
  placeholderJob,
  WriteHandleFactory,
  type HandleReader,
  type IJobStagePort,
} from "./src/client/internal/handles.js";
export type { ReactorClientParts } from "./src/client/internal/parts.js";
export type { WriteSideParts } from "./src/client/internal/targets.js";
export type {
  WireBatchWriteHandle,
  WireWriteHandle,
} from "./src/rpc/protocol.js";
export {
  RemoteWriteHandles,
  remoteStagePort,
  type RemoteReads,
} from "./src/rpc/write-handles.js";
export {
  completesSignedDeletes,
  DocumentChangeType,
  type ActionCandidate,
  type ActionEvaluations,
  type CreateDocumentOptions,
  type NewDocumentOptions,
  type CreateProtocolVersionsOptions,
  type DeleteAuthorizer,
  type DeleteAuthorizerRequest,
  type DocumentChangeEvent,
  type CopyNodeOptions,
  type IDriveClient,
  type IDriveReadClient,
  type IDriveWriteClient,
  type NodeWriteHandle,
  type IReactorClient,
  type BatchWriteHandle,
  type IReactorReadClient,
  type IReactorWriteClient,
  type ISignedDeleteWriteClient,
  type MoveRelationshipHandles,
  type SignedDeleteIntent,
  type WriteHandle,
  type WriteReceipt,
  type WriteTargetDescription,
  type ProtocolSelection,
  type UndoRedoAvailability,
  type UpgradeDocumentOptions,
} from "./src/client/types.js";
export {
  ReactorBuilder,
  type ChannelFactoryCallback,
  type ChannelFactoryContext,
  type DocumentModelSource,
  type FileModelSource,
  type PackageModelSource,
  type ProjectionShardBuilderConfig,
  type ReadModelCoordinatorFactory,
  type ReadModelCoordinatorFactoryDeps,
  type ReadModelFactory,
  type ReadModelFactoryDeps,
  type WorkerPoolOptions,
} from "./src/core/reactor-builder.js";
export type {
  BuiltInReadModelKind,
  IProjectionTransport,
  ProjectionShardHooks,
  ProjectionShardManagerConfig,
  ProjectionWorkerFactory,
} from "./src/projection/index.js";
// Leaf modules, not the projection barrel: the barrel pulls in worker_threads.
export {
  createHybridProjectionCoordinatorFactory,
  type HybridProjectionOptions,
} from "./src/projection/create-hybrid-projection-coordinator.js";
export {
  HybridProjectionCoordinator,
  type HybridProjectionCoordinatorOptions,
} from "./src/projection/hybrid-projection-coordinator.js";
export { ReactorClientBuilder } from "./src/core/reactor-client-builder.js";
export { DEFAULT_DRIVE_CONTAINER_TYPES } from "./src/core/drive-container-types.js";
export { Reactor } from "./src/core/reactor.js";
export {
  type BatchExecutionRequest,
  type BatchExecutionResult,
  type BatchLoadRequest,
  type BatchLoadResult,
  type DegradedComponent,
  type ExecutionJobPlan,
  type InProcessReactorClientModule,
  type InProcessReactorModule,
  type InProcessSyncModule,
  type IReactor,
  type LoadJobPlan,
  type ReactorClientModule,
  type ReactorFeatures,
  type ReactorModule,
  type SyncModule,
  type UndoRedoTargets,
} from "./src/core/types.js";
export {
  JobAwaiter,
  settlesStage,
  type IJobAwaiter,
  type IJobStageAwaiter,
  type JobStage,
} from "./src/shared/awaiter.js";
export {
  ConsistencyTracker,
  makeConsistencyKey,
  type IConsistencyTracker,
} from "./src/shared/consistency-tracker.js";
export {
  driveIdFromUrl,
  parseDriveUrl,
  type ParsedDriveUrl,
} from "./src/shared/drive-url.js";
export {
  AuthEnforcementDisabledError,
  BatchJobFailedError,
  InvalidSignatureError,
  InvalidSignedDeleteError,
  JOB_NOT_FOUND_ERROR_NAME,
  RelationshipNotFoundError,
  storedRefusalName,
  SubmittedUndoRefusedError,
  UndoOperationRefusedError,
  UnsupportedProtocolVersionError,
  UnsupportedStoredProtocolError,
  type StoredProtocolRefusal,
} from "./src/shared/errors.js";
export type { UnsupportedStoredDocuments } from "./src/core/stored-protocol-check.js";
export {
  featureFlagFingerprint,
  resolveFeatureFlags,
} from "./src/core/feature-flags.js";
export { createMutableShutdownStatus } from "./src/shared/factories.js";
export { parsePagingOptions, type ParsedPaging } from "./src/shared/utils.js";
export {
  JobStatus,
  PropagationMode,
  RelationshipChangeType,
  type ConsistencyCoordinate,
  type ConsistencyKey,
  type ConsistencyToken,
  type JobInfo,
  type JobResultSummary,
  type PagedResults,
  type PagingOptions,
  type SearchFilter,
  type ShutdownStatus,
  type SubmittedActionResult,
  type ViewFilter,
} from "./src/shared/types.js";
export {
  SIGNATURE_REFUSAL_CODES,
  type AdmissionPath,
  type SignatureRefusalCode,
  type SignatureScheme,
  type SignatureVerificationHandler,
  type SignatureTrustPolicy,
  type SignatureTrustContext,
  type SignatureVerificationMode,
  type SignerConfig,
} from "./src/signer/types.js";
export {
  verifyActionSignature,
  type VerificationTarget,
} from "./src/signer/verify-action-signature.js";
export {
  CallerSigner,
  isCallerSigner,
  UnsignedWriteError,
  type CallerSignerOptions,
  type CallerSignerResolver,
  type UnsignedWriteKind,
} from "./src/signer/caller-signer.js";

// Subscription Manager
export { DefaultSubscriptionErrorHandler } from "./src/subs/default-error-handler.js";
export { ReactorSubscriptionManager } from "./src/subs/react-subscription-manager.js";
export {
  type DocumentDeletedInfo,
  type IReactorSubscriptionManager,
  type ISubscriptionErrorHandler,
  type SubscriptionErrorContext,
} from "./src/subs/types.js";

// Event Bus
export { EventBus } from "./src/events/event-bus.js";
export { type IEventBus } from "./src/events/interfaces.js";
export {
  EventBusAggregateError,
  ReactorEventTypes,
  type ModelLoadedEvent,
  type StoredModelRefusedEvent,
  type JobPendingEvent,
  type JobReadReadyEvent,
  type JobRunningEvent,
  type JobWriteReadyEvent,
  type JobFailedEvent as ReactorJobFailedEvent,
  type ReadModelBatchCompletedEvent,
  type ReadModelIndexedEvent,
  type CatchUpSweptEvent,
  type PurgeMarkerContext,
  type ReadModelStage,
  type ReadModelIndexingStage,
  type SignatureRefusedEvent,
  type Unsubscribe,
} from "./src/events/types.js";

// Queue
export { type IQueue } from "./src/queue/interfaces.js";
export { InMemoryQueue } from "./src/queue/queue.js";
export {
  QueueEventTypes,
  RetryAccounting,
  type Job,
  type JobAvailableEvent,
  type JobKind,
  type PurgeJobOptions,
} from "./src/queue/types.js";

// Job Tracker
export { InMemoryJobTracker } from "./src/job-tracker/in-memory-job-tracker.js";
export { type IJobTracker } from "./src/job-tracker/interfaces.js";

// Job Executor
export {
  type IJobExecutor,
  type IJobExecutorManager,
} from "./src/executor/interfaces.js";
export {
  SimpleJobExecutorManager,
  type JobExecutorFactory,
} from "./src/executor/simple-job-executor-manager.js";
export {
  SimpleJobExecutor as InMemoryJobExecutor,
  SimpleJobExecutor,
} from "./src/executor/simple-job-executor.js";
export {
  JobExecutorEventTypes,
  type ExecutorStartedEvent,
  type ExecutorStoppedEvent,
  type JobCompletedEvent,
  type JobExecutorConfig,
  type JobFailedEvent,
  type JobResult,
  type JobStartedEvent,
  type ReactorFeatureFlags,
} from "./src/executor/types.js";

// The one placement hash: worker pool, projection shards and the router.
export {
  bucketFor,
  hashDocumentId,
} from "./src/executor/worker-pool-router.js";

// Executor Worker Utilities
export {
  createForwardingLogger,
  errorToInfo,
  loadDocumentModelSpec,
  sanitizeArg,
  workerEntryPath,
} from "./src/executor/worker/index.js";

// Executor Worker Protocol
export type {
  AbortMessage,
  DbConfig,
  DocumentModelSpec,
  ErrorInfo as WorkerErrorInfo,
  ExecuteMessage,
  FactorySpec,
  HeartbeatMessage,
  InitMessage,
  JobWriteReadyPayload,
  LoadModelMessage,
  LogMessage,
  MetricsMessage,
  ModelLoadFailedMessage,
  ModelLoadedMessage,
  ModelManifestEntry,
  ModuleRef,
  ParentMessage,
  ReadyMessage,
  ResultMessage,
  SanitizedArg,
  ShutdownMessage,
  WorkerMessage,
  WorkerPoolConfig,
} from "./src/executor/worker/protocol.js";

// Document Model Registry
export {
  DocumentModelRegistry,
  DocumentModelResolver,
  DuplicateManifestError,
  DuplicateModuleError,
  InvalidModuleError,
  ModelNotWorkerImportableError,
  ModuleNotFoundError,
  NullDocumentModelResolver,
  type IDocumentModelLoader,
  type IDocumentModelRegistry,
  type IDocumentModelResolver,
} from "./src/registry/index.js";

// Storage
export type {
  OperationContext,
  OperationWithContext,
} from "@powerhousedao/shared/document-model";
export type { Database } from "./src/core/types.js";
export {
  APPEND_CONDITION_FAILED_PREFIX,
  AppendConditionFailedError,
  DocumentAlreadyExistsError,
  DocumentExistence,
  DuplicateOperationError,
  OptimisticLockError,
  RevisionMismatchError,
  type AppendCondition,
  type AppendConditionStream,
  type AtomicTxn,
  type DocumentGraphEdge,
  type DocumentRelationship,
  type DocumentRevisions,
  type IDocumentGraph,
  type IDocumentIndexer,
  type IDocumentView,
  type IKeyframeStore,
  type IOperationStore,
  type IWriteIdentityStore,
  type OperationFilter,
  type WriteIdentityRecord,
  type WriteIdentityUpsert,
} from "./src/storage/interfaces.js";

// Decision Models
export { buildDecisionModel } from "./src/decision/build-decision-model.js";
export type {
  BuiltDecisionModel,
  DecisionContext,
  DecisionModel,
  DecisionTarget,
  Evaluation,
  IStreamStateReader,
  Projection,
  StreamQuery,
} from "./src/decision/types.js";
export {
  authDecisionModel,
  type AuthDecisionModel,
} from "./src/decision/auth-decision-model.js";
export {
  documentDecisionModel,
  type DocumentDecisionModel,
} from "./src/decision/document-decision-model.js";
export {
  decideAtHead,
  selectDecisionModel,
  type AdmissionDecision,
  type RegisteredDecisionModel,
} from "./src/decision/registered-model.js";
export {
  ALWAYS_READABLE_SCOPES,
  BareReadGate,
  ModelReadGate,
  readDecisionModel,
  SeededStateReader,
  type IReadGate,
  type ReadGateOptions,
  type SubjectScopePredicate,
} from "./src/decision/read-gate.js";
export { SyncScopeGate } from "./src/decision/sync-scope-gate.js";
export {
  firstOutOfOrderPair,
  type OutOfOrderPair,
} from "./src/decision/stream-order.js";
export { KyselyDocumentIndexer } from "./src/storage/kysely/document-indexer.js";
export { KyselyKeyframeStore } from "./src/storage/kysely/keyframe-store.js";
export { KyselyWriteIdentityStore } from "./src/storage/kysely/write-identity-store.js";
export {
  DEFAULT_LONG_STATEMENT_TIMEOUT_MS,
  DEFAULT_RECOVERY_TIMEOUT_MS,
  DEFAULT_STATEMENT_TIMEOUT_MS,
  getPGliteLiveQueryTemplate,
  HardenedPGliteDialect,
  isLongRunningStatement,
  markPGliteSessionClosing,
  PGliteAbortedTransactionError,
  PGliteAcquireTimeoutError,
  PGliteSessionError,
  PGliteSessionPoisonedError,
  PGliteStatementTimeoutError,
  queryThroughDialect,
  runPGliteOperation,
  type PGliteNativeOperation,
  type HardenedPGliteDialectOptions,
  type PGliteSession,
} from "./src/storage/kysely/pglite-dialect.js";
export {
  PGliteFlushSyncTimeoutError,
  type GroupCommitPGliteInstance,
} from "./src/storage/kysely/group-commit-pglite-client.js";
export type {
  GroupCommitPGliteOptions,
  IGroupCommitStorage,
} from "./src/storage/kysely/group-commit-storage.js";
export {
  StoragePoisonedError,
  type IStorageFlusher,
} from "./src/storage/storage-flush.js";
export type {
  IStorageHealthProvider,
  StorageHealth,
} from "./src/storage/storage-health.js";
export { KyselyOperationStore } from "./src/storage/kysely/store.js";
export {
  instrumentPgPool,
  type PoolInstrumentation,
  type PoolStats,
} from "./src/storage/pool-instrumentation.js";
export type {
  DocumentIndexerDatabase,
  OperationTable,
  Database as StorageDatabase,
} from "./src/storage/kysely/types.js";

// Read Models
export {
  BaseReadModel,
  DEFAULT_COMMIT_CHUNK_SIZE,
  DEFAULT_READ_MODEL_YIELD_DEADLINE_MS,
  defaultReadModelIndexingConfig,
  unchunkedReadModelIndexingConfig,
  type BaseReadModelConfig,
  type PurgeFence,
  type ReadModelIndexingConfig,
} from "./src/read-models/base-read-model.js";
export { ReadModelCoordinator } from "./src/read-models/coordinator.js";
export {
  DeletedDocumentRead,
  KyselyDocumentView,
} from "./src/read-models/document-view.js";
export {
  supportsLiveReadModelRegistration,
  type ILiveReadModelCoordinator,
  type IReadModel,
  type IReadModelCoordinator,
  type ReadModelRegistrationStage,
} from "./src/read-models/interfaces.js";
export type {
  DocumentViewDatabase,
  InsertableDocumentSnapshot,
} from "./src/read-models/types.js";
export {
  DOCUMENT_INDEXER_READ_MODEL,
  DOCUMENT_VIEW_READ_MODEL,
  type ReactorReadModels,
} from "./src/read-models/names.js";

// Cache
export { KyselyWriteCache } from "./src/cache/kysely-write-cache.js";
export {
  DriveCollectionId,
  type IOperationIndex,
  type OperationIndexEntry,
} from "./src/cache/operation-index-types.js";
export type {
  CachedSnapshot,
  DocumentStreamKey,
  KeyframeSnapshot,
  WriteCacheConfig,
} from "./src/cache/write-cache-types.js";
export { type IWriteCache } from "./src/cache/write/interfaces.js";
export {
  DEFAULT_KEYFRAME_RULE,
  parseKeyframeSettings,
  resolveKeyframeRule,
  type KeyframeRule,
  type KeyframeRuleOverride,
  type KeyframeSettings,
} from "./src/storage/keyframes/keyframe-settings.js";

// Migrations
export { finalizePGliteIndexMigration } from "./src/indexes/recovery/transaction-clock.js";
export {
  getMigrationStatus,
  REACTOR_SCHEMA,
  runMigrations,
} from "./src/storage/migrations/migrator.js";
export {
  checkMigrationFloor,
  compareReleases,
  MIGRATION_FLOOR,
  MigrationFloorError,
  PLATFORM_RELEASE,
  readMigrationState,
  recordMigrationRelease,
  type StoreMigrationState,
} from "./src/storage/migration-floor.js";

// Synchronization
export {
  KyselySyncCursorStorage,
  KyselySyncHoldStorage,
  KyselySyncPurgeRefusalStorage,
  KyselySyncReceivedMarkerStorage,
  KyselySyncRemoteStorage,
  type ISyncCursorStorage,
  type ISyncHoldStorage,
  type ISyncPurgeRefusalStorage,
  type ISyncReceivedMarkerStorage,
  type ISyncRemoteStorage,
  type PurgeRefusalRecord,
  type ReceivedMarkerRecord,
  type SyncHoldRecord,
} from "./src/storage/index.js";
export {
  batchOperationsByDocument,
  ChannelError,
  ChannelErrorSource,
  ChannelScheme,
  CompositeChannelFactory,
  consolidateSyncOperations,
  channelFactoryTypes,
  envelopesToSyncOperations,
  deriveConnectionHealth,
  GQL_CHANNEL_TYPE,
  GqlRequestChannel,
  GqlRequestChannelFactory,
  GqlResponseChannel,
  GqlResponseChannelFactory,
  IntervalPollTimer,
  LocalChannel,
  LocalChannelFactory,
  LOCAL_CHANNEL_TYPE,
  assertCollectionIdParts,
  collectionIdFromKey,
  DEFAULT_LOCAL_FILTER,
  LOCAL_REMOTE_OPTIONS,
  localChannelConfig,
  LocalChannelPortRegistry,
  registerLocalPeer,
  removeLocalPeer,
  POLLING_CHANNEL_TYPE,
  messagePortTransport,
  isLocalWireMessage,
  type LocalAckMessage,
  type LocalChannelPort,
  type LocalChannelTransportProvider,
  type LocalHelloMessage,
  type LocalChannelPortRegistryOptions,
  type LocalPeerSyncManager,
  type LocalRemoteSpec,
  type LocalRemoveSpec,
  type LocalPushMessage,
  type LocalResendMessage,
  type LocalWireKind,
  type LocalWireMessage,
  type MessagePortLike,
  type DeadLetterPage,
  type ISyncInspector,
  type MailboxDepths,
  type RemoteConnectionHealth,
  type RemoteCursorInfo,
  type RemoteSyncInspection,
  type UnconnectedRemoteInfo,
  DRIVE_AUTH_ERROR_MESSAGES,
  DriveRequestError,
  isDriveAuthError,
  isRecoverableGraphQLError,
  RECOVERABLE_GRAPHQL_ERROR_CODES,
  Mailbox,
  PollBehavior,
  PollingChannelError,
  RemotePersistence,
  SyncBuilder,
  InvalidDeadLetterCursorError,
  SyncRepairRefusedError,
  SyncEventTypes,
  SyncOperation,
  SyncOperationAggregateError,
  SyncOperationStatus,
  SyncStatus,
  SyncStatusTracker,
  trimMailboxFromAckOrdinal,
  type ChannelConfig,
  type ChannelHealth,
  type ChannelMeta,
  type ConnectionState,
  type ConnectionStateChangeCallback,
  type ConnectionStateChangedEvent,
  type ConnectionStateSnapshot,
  type DeadLetterAddedEvent,
  type GqlChannelConfig,
  type IChannel,
  type IChannelFactory,
  type IMailbox,
  type IPollTimer,
  type ISyncAdmin,
  type ISyncManager,
  type ISyncStatusTracker,
  type JwtHandler,
  type SyncRefusal,
  type SyncRefusalHandler,
  type OperationBatch,
  type PollDelegate,
  type Remote,
  type RemoteCursor,
  type RemoteMeta,
  classifyJobFailure,
  quarantinesDocument,
  syncOperationErrorType,
  type RemoteFilter,
  type LocalPeer,
  type RemoteOptions,
  type RemotePeer,
  type RemoteRecord,
  type RemoteStatus,
  type SyncEnvelope,
  type SyncHeldEvent,
  type SyncHold,
  type SyncPurgeRefusedEvent,
  type SyncReleasedEvent,
  type PurgeLookup,
  type DeliveryLookup,
  type DeliveryMembership,
  type DeliveryRow,
  type IDeliveryTracking,
  type PendingDelivery,
  supportsDeliveryTracking,
  supportsPurgeRefusals,
  type IPurgeRefusalRecorder,
  MAX_POLLED_REFUSALS,
  type PolledMarkerRefusal,
  InMemorySyncPurgeRefusalStorage,
  type IPeerAgreement,
  type PeerAgreementBasis,
  createPeerAgreement,
  InMemorySyncHoldStorage,
  InMemorySyncReceivedMarkerStorage,
  type SyncEnvelopeType,
  type SyncFailedEvent,
  type SyncOperationErrorType,
  type SyncPendingEvent,
  type SyncStatusChangeCallback,
  type SyncSucceededEvent,
} from "./src/sync/index.js";

// Processors
export {
  createRelationalDb,
  RelationalDbProcessor,
} from "@powerhousedao/shared/processors";
export type {
  IProcessor,
  IProcessorHostModuleBase,
  IProcessorManager,
  IRelationalDb,
  ProcessorApp,
  ProcessorFactory,
  ProcessorFactoryBuilder,
  ProcessorFilter,
  ProcessorRecord,
  ProcessorPhase,
  ProcessorQueueDepth,
  ProcessorStatus,
  ProcessorTiming,
  ProcessorTimingBatch,
  ProcessorTimingCounters,
  ProcessorTimingDocumentType,
  ProcessorTimingHorizon,
  ProcessorTimingLastRun,
  ProcessorTimingLevel,
  ProcessorTimingPath,
  ProcessorTimingRun,
  TrackedProcessor,
} from "@powerhousedao/shared/processors";
export {
  createReactorHostModuleBase,
  type IReactorProcessorHostModuleBase,
  type ReactorHostModuleBaseOptions,
} from "./src/processors/host-module.js";
export { DocumentIntegrityService } from "./src/admin/document-integrity-service.js";
export { KEYFRAME_ADMIN_OPERATIONS } from "./src/admin/keyframe-admin-operations.js";
export {
  DEFAULT_KEYFRAME_CLEANUP_LIMITS,
  KeyframeCleanupService,
  type KeyframeCleanupLimits,
  type KeyframeCleanupOptions,
} from "./src/admin/keyframe-cleanup-service.js";
export type {
  IKeyframeCleanup,
  IStoreMaintenance,
  KeyframeCleanupReason,
  KeyframeCleanupReasonReport,
  KeyframeCleanupRun,
  KeyframeCleanupState,
  KeyframeCleanupStreamReport,
  KeyframeCleanupTotals,
  KeyframeCleanupTypeReport,
  KeyframeReclaim,
  KeyframeReclaimState,
  TableRewriteRequest,
  TableRewriteResult,
} from "./src/admin/keyframe-cleanup-types.js";
export type {
  IDocumentIntegrityService,
  KeyframeValidationIssue,
  RebuildResult,
  SnapshotValidationIssue,
  StreamOrderIssue,
  ValidationResult,
} from "./src/admin/types.js";
export * from "./src/processors/index.js";
export * from "./src/telemetry/index.js";
export * from "./src/catch-up/index.js";
export * from "./src/inspector/index.js";

// Document erasure
export {
  isPurgeMarker,
  PURGE_DOCUMENT,
  type PurgeDocumentAction,
  type PurgeDocumentActionInput,
  type PurgeMarkerOperation,
} from "@powerhousedao/shared/document-model";
export {
  DocumentNotDeletedError,
  DocumentPurgedError,
  GroupInUseError,
  PurgeTooLargeError,
  ReservedActionError,
  RetractionRefusedError,
  type RetractionRefusalReason,
} from "./src/shared/errors.js";
export {
  acquirePurgeLocks,
  findPurged,
  listPurged,
  PURGE_LOCK_BUCKETS,
  PURGE_NS,
  type PurgeLockMode,
} from "./src/storage/kysely/document-purges.js";
export type {
  DocumentPurgeRow,
  PurgeRemovedRows,
} from "./src/storage/kysely/types.js";
export {
  appliedDelete,
  DEFAULT_PURGE_DELETE_BATCH,
  KyselyDocumentPurger,
  type CollectionMember,
  type PurgeStream,
} from "./src/storage/kysely/document-purger.js";
export {
  DEFAULT_MAX_PURGE_OPERATIONS,
  DocumentPurgeService,
  type EnqueuePurgeOptions,
} from "./src/admin/document-purge-service.js";
export {
  startProgressHeartbeat,
  withProgressHeartbeat,
  type ProgressHeartbeat,
  type ProgressHeartbeatLogger,
  type ProgressHeartbeatOptions,
} from "./src/utils/progress-heartbeat.js";
export { supportsModelIndexes } from "./src/indexes/types.js";
export type * from "./src/indexes/types.js";
export {
  IndexQueryError,
  isIndexError,
  isIndexErrorCode,
  indexFailure,
  defaultIndexLimits,
} from "document-model";
export type { IndexErrorCode, IndexError, IndexRepair } from "document-model";
export type {
  IndexRecoveryAuthority,
  IndexRecoveryCommit,
  IndexRecoveryContext,
  IndexRecoveryEvidence,
  IndexRecoveryInventory,
  IndexRecoveryLease,
  IndexRecoveryPolicy,
  IndexRecoveryRequest,
} from "./src/indexes/recovery/types.js";
export type { IndexLocalDisposal } from "./src/indexes/local-retirement.js";
export type { IndexLocalWriter } from "./src/core/local-worker.js";
export type { IndexLocalIdentity } from "./src/indexes/local.js";
export { measureIndexRecovery } from "./src/indexes/recovery/inventory.js";
export {
  captureIndexProbe,
  indexFailureProbe,
  type IndexProbeTarget,
} from "./src/indexes/probe.js";
export {
  embeddedIndexQuery,
  indexScoringDigest,
  type IndexEmbeddingProvider,
} from "./src/indexes/embeddings.js";
export {
  assertSameIndexExports,
  readIndexPackage,
  type ModelIndexPackage,
  type IndexHostPolicy,
  type IndexLocalPartition,
  type IndexStorageJournal,
  type IndexStorageWithdrawal,
} from "./src/indexes/catalog.js";
export {
  resolveIndexBarrier,
  combineIndexBarriers,
  filterIndexBarrier,
  revokeIndexBarrier,
  type IndexBarrierDelegate,
  type IndexBarrierMapping,
  type IndexBarrierDelegation,
  type IndexBarrierOccurrence,
  type IndexBarrierOrigin,
  type IndexBarrierPolicy,
} from "./src/indexes/barrier.js";
export {
  bindModelIndexes,
  captureIndexCatalogRevision,
  getIndexReadLimits,
  withdrawReaderIndexCursors,
  queryIndexForList,
  queryIndexForCheck,
  queryIndexForDelivery,
  subscribeIndexForCheck,
  subscribeIndexForDelivery,
  releaseIndexCursor,
  combineReadIndexBarriers,
  getInstalledIndexes,
  resolveIndexReference,
  openIndexPartition,
  readIndexCallerJob,
} from "./src/indexes/reader-api.js";
export {
  type IndexPartition,
  type IndexPartitionInput,
  type IndexPartitionRead,
} from "./src/indexes/partition.js";
export * from "./src/indexes/providers/index.js";
export type * from "./src/indexes/history/types.js";
export {
  initialFactReceipt,
  nextFactReceipt,
  occurrenceIdentity,
  pendingIndexHistoryPurges,
  drainIndexHistoryPurges,
} from "./src/indexes/history/index.js";
export type * from "./src/indexes/admin-types.js";
export {
  createIndexAdmin,
  retireLocalIndexStore,
} from "./src/indexes/host-api.js";

export type { IndexSelectorHostOptions } from "document-model/index-selector-host";

export {
  IndexCursorStore,
  indexRetentionBytes,
} from "./src/indexes/cursor-store.js";
