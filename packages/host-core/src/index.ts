/**
 * @powerhousedao/host-core — the uniform-runners host framework.
 *
 * Phase 1 (in progress): the host.js loader and runner resolver move here
 * from ph-cli, followed by the generic compound runner (supervision,
 * instance-fact projection, run records, locks). Plan of record:
 * docs/plans/2026-10-13-uniform-runners.md.
 */

export {
  findNonStaticValue,
  HostLoadError,
  lintHostImports,
  loadHost,
  loadHostFresh,
  moduleRootOf,
  probeHostsFolder,
  stripComments,
  withoutHostsMessage,
  type HostsFolderStatus,
  type LoadedHost,
  type LoadHostOptions,
} from "./host-loader.js";
// D5: hosts an installed package supplies (`<package>/<host>`).
export {
  findHostPackage,
  formatHostRef,
  hostFileLabel,
  locateHost,
  parseHostRef,
  resolvePackageRoot,
  type HostLocation,
  type HostPackage,
  type HostRef,
} from "./host-ref.js";
export {
  CONNECT_RUNNER,
  getVerb,
  hostSchemaIssues,
  isSchemaLike,
  kindShapeIssues,
  knownVerbIssues,
  listVerbs,
  ONE_SHOT_VERBS,
  packageBuildRefusal,
  resolveRunnerModule,
  RunnerError,
  STORE_VERBS,
  validateDeclaredHost,
  validateHost,
  type BootCheckContext,
  type BootIssue,
  type DeclaredHostOptions,
  type ForegroundContext,
  type MemberStatus,
  type HostSchemaIssue,
  type HostSchemaIssues,
  type HostSchemaLike,
  type RunnerContext,
  type RunnerIssue,
  type RunnerModule,
  type RunnerVerb,
  type SchemaIssue,
  type ValidateHostOptions,
} from "./runner-resolver.js";
export {
  checkRunnerArgv,
  isRunnerArgsSchema,
  runnerReads,
  splitCompoundArgv,
  splitRunArgv,
  verbsReading,
  type CompoundArgvMember,
  type RunnerArgsSchema,
  type RunnerArgvTarget,
  type SplitRunArgv,
} from "./runner-args.js";
export {
  clearRunRecord,
  isPidAlive,
  listRunRecords,
  probeRun,
  readProjectName,
  readRunRecord,
  recordKeyOf,
  runRecordKey,
  runRecordPath,
  writeRunRecord,
  type RunProbe,
} from "./run-record.js";
export {
  describeInstance,
  findRunningInstance,
  instanceDataDir,
  instanceKey,
  instanceOfRecord,
  instancePhDir,
  instanceRunDir,
  instanceServicesDir,
  isAlreadyRunning,
  listRunningInstances,
  restartDecision,
  runningInstance,
  supervisedFactLines,
  type AlreadyRunning,
  type FindInstanceOptions,
  type InstanceDrive,
  type InstanceKey,
  type RestartDecision,
  type RestartPolicy,
  type RestartState,
  type RunningInstance,
} from "./instance.js";
export {
  announceSignInLinks,
  signInLinksOf,
  signInMembersOf,
  signInSecretOf,
  type SignInLink,
} from "./local-sign-in.js";
export {
  askToStop,
  installStopChannel,
  listenForStop,
  requestStop,
  STOP_RUN_TIMEOUT_MS,
  stopChannelPath,
  stopRun,
  type StopRunOptions,
  type StopRunResult,
} from "./stop-channel.js";
export {
  ASK_TIMEOUT_MS,
  callControl,
  closeProcessControlChannel,
  CONTROL_PROTOCOL,
  ControlError,
  controlProtocolOf,
  controlRecordOf,
  controlRecordSchema,
  ensureProcessControlChannel,
  MAX_LINE_BYTES,
  openControlChannel,
  ownerOnlyPipeAccess,
  pipeAccessList,
  processControlChannel,
  protocolMismatch,
  type CallControlOptions,
  type ControlCall,
  type ControlChannel,
  type ControlErrorCode,
  type ControlHandler,
  type ControlRecord,
  type ControlStream,
  type OpenControlChannelOptions,
} from "./control-channel.js";
export {
  createOwnerOnlyFile,
  fileAccessList,
  restrictFileToOwner,
  writeOwnerOnlyFile,
} from "./owner-only.js";
export { killTree } from "./kill-tree.js";
export {
  SPAWN_STOPPING_NOTE,
  spawnHost,
  SpawnHostError,
  type HostExit,
  type SpawnedHost,
  type SpawnHostOptions,
  type SpawnHostPhase,
} from "./spawn-host.js";
export {
  holdStopRequests,
  memberCycle,
  memberProcessOf,
  planForeground,
  runCompound,
  STOP_ON_STDIN_ENV,
  STOP_STREAM_LIMIT_MS,
  stopStreamOf,
  type ForegroundCandidate,
  type ForegroundPlan,
  type HoldStopOptions,
  type RunCompoundOptions,
  type RunCompoundResult,
} from "./compound.js";
export {
  COMPOUND_MEMBER_ENV,
  takeCompoundMember,
  type CompoundMemberHost,
} from "./compound-member.js";
export {
  checkHost,
  type CheckDeferred,
  type CheckHostOptions,
  type CheckHostResult,
} from "./check-host.js";
export type { CheckStage, HostIssue } from "./host-issues.js";
export { exportHost } from "./host-export.js";
export {
  defaultUserDataDir,
  resolveUserDataPlaceholders,
} from "./placeholders.js";
// R1 — the plugin framework + core drive declarations (rewire plan).
export {
  PluginError,
  pluginEntrySchema,
  normalizePluginEntry,
  normalizePluginEntries,
  entryActiveForVerb,
  registerHostType,
  hostTypeSatisfies,
  resolveOrder,
  runProvideHook,
  runTransformHook,
  runObserveHook,
  runObserveHookSequential,
  mergeContributions,
  type NormalizedPluginEntry,
  type HostPlugin,
  type HostPluginModule,
  type ResolvedPlugin,
  type Contributions,
  type Provide,
  type Transform,
  type Observe,
  type ContributionSource,
  type MergedContribution,
} from "./plugins.js";
export {
  resolveHostPlugins,
  resolvePluginContributions,
  type ContributedDrive,
  type PluginContributionsPlan,
} from "./plugins-resolve.js";
export {
  projectDriveId,
  resolveDriveDeclaration,
  seedDrives,
  mergeDrivePlan,
  explainDrivePlan,
  type ResolvedDrive,
  type DriveSeederClient,
  type SeedResult,
  type DrivePlanEntry,
} from "./drives.js";

// typed-host-configs: the neutral entries, re-exported for node consumers.
export {
  childrenSchema,
  childWrapperSchema,
  compoundHostSchema,
  CONNECT_PRIMARY_MESSAGE,
  compoundWiringSchema,
  connectReactorIssues,
  declaredGenericCompoundHostSchema,
  declaredHostSchemas,
  defineHostSchemas,
  emitHostJsonSchema,
  emittedHostSchemas,
  genericCompoundHostSchema,
  HOST_NAME_MAX_LENGTH,
  HOST_NAME_MESSAGE,
  HOST_NAME_PATTERN,
  HOST_REF_MESSAGE,
  HOST_REF_PATTERN,
  hostNameSchema,
  makeHostSchemas,
  PACKAGE_NAME_PATTERN,
  memberProcessSchema,
  placementKeyIssues,
  profileSchema,
  reactorBackendKindSchema,
  originOrUrlSchema,
  reactorBackendSchema,
  reactorHostSchema,
  reactorProtocolSchema,
  reactorSchema,
  refineConnectReactor,
  refineStartOrder,
  runnerBaseSchema,
  runnerKindSchema,
  type ChildWrapper,
  type CompoundHost,
  type CompoundHostInput,
  type CompoundWiring,
  type HostDefinition,
  type HostSchemas,
  type MemberProcess,
  type PlacementKeyIssue,
  type Profile,
  type ReactorBackend,
  type ReactorBackendKind,
  type ReactorConfig,
  type ReactorHost,
  type ReactorHostInput,
  type ReactorPackageConfig,
  type ReactorProtocol,
  type ReactorRemoteConfig,
  type ReactorStorageConfig,
  type RunnerBase,
  type RunnerKind,
} from "./host-schemas.js";
export { hostExportSchema, type HostExport } from "./host-export-schema.js";
export {
  driveAddressMessage,
  switchboardOfDrive,
  type SwitchboardDrive,
} from "@powerhousedao/shared/host-tokens";
export {
  buildDriveDeclarationSchema,
  driveDeclarationSchema,
  drivesSchema,
  projectDriveIdWith,
  type DriveDeclaration,
} from "./drive-schema.js";
export {
  BUILTIN_ENV_NAMES,
  isBuiltinEnvName,
  substituteBuiltinEnv,
  type BuiltinEnv,
} from "./env-substitution.js";
export {
  concatTokenSchema,
  envTokenSchema,
  findToken,
  forbidRef,
  isToken,
  itemTokenSchema,
  keyTokenSchema,
  mapTokenSchema,
  outputTokenSchema,
  envTokenable,
  ref,
  tokenable,
  tokenKeyOf,
  tokenSchema,
  TOKEN_ESCAPE_KEY,
  TOKEN_KEYS,
  type ConcatToken,
  type EnvToken,
  type ItemToken,
  type KeyToken,
  type MapToken,
  type OutputPath,
  type OutputToken,
  type RefFn,
  type Token,
  type TokenableSchema,
  type TokenKey,
  type TokenMode,
} from "./tokens.js";
export {
  runnerHandleSchema,
  toStartedHandle,
  type RunnerHandle,
  type RunnerHandleData,
  type StartedHandle,
} from "./runner-handle.js";
export { pluginEntryObjectSchema, type PluginEntryData } from "./plugins.js";
export type { PHHost, PHHostOutputs, PluginEntry } from "./host-types.js";

export {
  assertProtocolConsistency,
  browserBackend,
  primaryBackend,
  projectReactorToConnect,
  protocolConflicts,
  protocolEnvAgrees,
  protocolEnv,
  reactorBlockToSwitchboardConfig,
  reactorClientMode,
  unservedConnectStorage,
  type ConnectReactorProjection,
  type ConnectRouterSettings,
  type ConnectStorageKind,
  type ReactorClientMode,
  type SwitchboardReactorLayer,
} from "./reactor-config.js";
export {
  backendsToDescriptors,
  backendToDescriptor,
  isStructuralMultiReactor,
  remoteBackends,
  remoteBackendUrls,
  type ProjectedDescriptor,
  type ProjectedStorage,
  type ServedRemoteBackend,
} from "./backend-projection.js";
export { applyChildWrapper, type MemberDraft } from "./child-wrapper.js";
export {
  mergeDefaultDrives,
  placeConnectDrives,
  projectDrivesIntoConnect,
  rebaseDriveUrl,
  type DriveProjectionInput,
  type PlacedConnectDrives,
} from "./connect-projection.js";
export {
  runRecordMemberSchema,
  runRecordSchema,
  type RunRecord,
  type RunRecordMember,
} from "./run-record-schema.js";
export {
  CONNECT_PLUGIN_OWNED_SLICES,
  defaultConnectComposition,
  findDeadConnectConfig,
  type ConnectPluginSlices,
  type DeadConfigWarning,
  type OwnedConfigSlice,
} from "./plugins-resolve.js";

// typed-host-configs T3: the output-token resolver (neutral part, also in
// ./projection) and its node adapters.
export * from "./resolve/index.js";
export {
  loadProducers,
  OUTPUT_DATA_DIRS_ENV,
  processResolveEnv,
  producerOutputsSchemas,
  runRecordOutputSource,
  runnerOutputsSchema,
  type ProducerInfo,
  type ProducerMap,
} from "./resolve/node.js";
// typed-host-configs T3 lane C: generated outputs.js (+ `process.` ban).
export {
  computeOutputsHash,
  describeHostOutputs,
  lintHostImportGraph,
  lintOutputsFile,
  OUTPUTS_FILE,
  readOutputsFileHash,
  scanHostImports,
  type HostImports,
  type HostOutputsDescription,
} from "./host-loader.js";

// typed-host-configs T4: $map field typing.
export type {
  ArrayMapToken,
  RecordMapToken,
  Template,
  TokenFor,
} from "./tokens.js";

// typed-host-configs T4 lane B: per-host expectations (fixtures, monitor).
export {
  expectHost,
  type ConsumedOutput,
  type ContributedDriveInput,
  type ExpectedBackend,
  type ExpectedDrive,
  type ExpectHostInput,
  type HostExpectation,
  type MemberExpectation,
  type MemberInput,
} from "./expect-host.js";

// The origin placeholder (`${origin}`) a proxied member's served config
// carries, and the switchboard paths a fronting server proxies; defined in
// shared (browser-safe), re-exported for Node consumers.
export {
  isHtmlNavigation,
  isOriginPlaceholderUrl,
  isSwitchboardProxyPath,
  ORIGIN_PLACEHOLDER,
  resolveOriginPlaceholders,
  SWITCHBOARD_PROXY_PATHS,
  toOriginPlaceholder,
  withOriginPlaceholders,
} from "@powerhousedao/shared/connect/origin-placeholder";
export type {
  ConnectDevHooks,
  ConnectDevPlugin,
  ConnectDevRun,
  ConnectDevServerContext,
} from "./connect-dev.js";
