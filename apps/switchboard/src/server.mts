#!/usr/bin/env node
import { metrics, trace } from "@opentelemetry/api";
import { getConfig } from "@powerhousedao/config/node";
import { ReactorInstrumentation } from "@powerhousedao/opentelemetry-instrumentation-reactor";
import {
  CatchUpPriority,
  computeProcessorTiming,
  EventBus,
  IN_MEMORY_PGLITE_STORAGE_FACTS,
  PGLITE_PATH_STORAGE_FACTS,
  POSTGRES_STORAGE_FACTS,
  REACTOR_SCHEMA,
  ReactorBuilder,
  ReactorClientBuilder,
  createHybridProjectionCoordinatorFactory,
  instrumentPgPool,
  MemoryTelemetry,
  parseDriveUrl,
  ProcessorTimingSettings,
  parseKeyframeSettings,
  recordMigrationRelease,
  type Database,
  type InProcessReactorClientModule,
  type InProcessReactorModule,
  type IStoreMaintenance,
  type JwtHandler,
  type KeyframeSettings,
  type PoolInstrumentation,
  type ReactorStorageFacts,
  type SyncRefusalHandler,
  UnsupportedStoredProtocolError,
  withProgressHeartbeat,
} from "@powerhousedao/reactor";
import {
  attachRemoteDrive,
  createDataFolderSyncSession,
  createHeapSnapshotWriter,
  HttpPackageLoader,
  ImportPackageLoader,
  memoryFileSink,
  NodeMemorySampler,
  PackageManagementService,
  PackagesSubgraph,
  initializeAndStartAPI,
  NodeEventLoopDelay,
  RequestLoadRecorder,
  reportFailure,
  resolveRenownConfig,
  runDetached,
  SYNC_SESSION_LABEL,
  telemetryDir,
  type CanonicalDocumentId,
  type ClientInitializerDependencies,
  type DocumentPermissionDatabase,
  type IPackageLoader,
  type PgliteFactory,
  type ResolvedRenownConfig,
  type SyncSessionHandle,
} from "@powerhousedao/reactor-api";
import { httpsHooksPath } from "@powerhousedao/reactor-api/https-hooks";
import {
  disableWasmWrapperTiering,
  maintenanceOf,
  pgliteWorkerEntryPath,
  ThreadedPGlite,
  type PGliteLike,
} from "@powerhousedao/reactor-api/pglite-node";
import type { VitePackageLoader } from "@powerhousedao/reactor-api/vite";
import type { createRemoteAttachmentService } from "@powerhousedao/reactor-attachments";
import { createAttachmentClient } from "@powerhousedao/reactor-attachments/client";
import {
  createReactorDriveWriteStrategy,
  DriveNodeView,
  NodeProcessor,
  REACTOR_DRIVE_DOCUMENT_TYPE,
  ReactorDriveClient,
  type ReactorDriveDatabase,
} from "@powerhousedao/reactor-drive";
import {
  createReactorDriveResolvers,
  REACTOR_DRIVE_SUBGRAPH_NAME,
  reactorDriveSubgraphTypeDefs,
} from "@powerhousedao/reactor-drive/subgraph";
import type { DocumentModelModule } from "@powerhousedao/shared/document-model";
import {
  RENOWN_READ_MODEL_SUBGRAPH,
  type IRenown,
  type SwitchboardRequestFn,
} from "@renown/sdk/node";
import { childLogger, setLogLevel, type ILogger } from "document-model";
import dotenv from "dotenv";
import { Kysely, PostgresDialect } from "kysely";
import { backfillPermissionTables } from "./permissions-backfill.mjs";
import { register } from "node:module";
import type http from "node:http";
import net from "node:net";
import path from "path";
import { Pool } from "pg";
import type { ViteDevServer } from "vite";
import {
  parseOAuthApps,
  type OAuthAppConfig,
} from "./workflow/oauth-apps-config.js";
import {
  registerAttachmentReferenceReadModel,
  registerAttachmentReferenceReadModelOnModule,
} from "./attachment-reference-read-model.mjs";
import { installFatalErrorShutdown, raiseSigterm } from "./fatal-shutdown.mjs";
import {
  removeLegacyRemoteDriveRecords,
  removeLegacyRemoteDrives,
} from "./legacy-remote-drives.mjs";
import type { RunningPrivacy } from "./privacy.mjs";
import { applySwitchboardReactorDefaults } from "./builder-defaults.mjs";
import {
  configFileWorkflowsNotice,
  createSwitchboardPluginHost,
  defaultSwitchboardPlugins,
} from "./plugin-host.mjs";
import {
  assertProjectionWorkerSupported,
  resolveProjectionWorkerOptions,
} from "./projection-worker.mjs";
import {
  buildWorkerDbConfig,
  keepImportableSources,
  resolveWorkerModelSources,
  resolveWorkerPoolOptions,
} from "./worker-pool.mjs";
import { initProfilerFromEnv } from "./profiler.js";
import { switchboardConfigFromEnv } from "./config/from-env.js";
import { startProcessorTimingLog } from "./processor-timing-log.mjs";
import {
  mergeSwitchboardConfig,
  switchboardConfigSchema,
  type SwitchboardConfig,
  type SwitchboardConfigInput,
} from "./config/schema.js";
import {
  WORKFLOW_PACKAGE_NAME,
  WORKFLOW_TELEMETRY_SCOPE,
  composeWorkflowRuntime,
  modelManifestSource,
  assertWorkflowPackageLoadable,
  workflowSingletonLossHandler,
  type WorkflowSingletonRetry,
  type ComposedWorkflowRuntime,
  type ModelManifestSource,
} from "./workflow-runtime.mjs";
import {
  ClosablePGliteDialect,
  reactorPgliteDialectOptions,
} from "./pglite-dialect.js";
import { runPglitePreflight } from "./pglite-preflight.js";
import {
  createPgliteStoreFactory,
  openStoresTogether,
  READ_STORE,
  REACTOR_STORE,
  terminateOnPoisoned,
  vacuumFullTimingOf,
  type PgliteStoreSettings,
  type StoresOpening,
} from "./pglite-store.mjs";
import {
  CURRENT_PG_MAJOR,
  isSupportedMajor,
  type SupportedPgMajor,
} from "./pglite-version.js";
import { reactorFeatureFlagsOf } from "./reactor-feature-flags.mjs";
import { createSignaturePolicyFor } from "./create-signature-policy.mjs";
import { workerPoolIssues } from "./boot-preconditions.mjs";
import { renownLayers } from "./renown-layers.mjs";
import {
  getDelegationTrustPolicyConfig,
  getRenownSignerConfig,
  getRenownTrustPolicyConfig,
  initRenown,
} from "./renown.js";
import type {
  StartServerOptions,
  SwitchboardDeps,
  SwitchboardReactor,
} from "./types.js";
import {
  StoredDocumentsRefusedError,
  resolveUnsupportedStoredDocuments,
} from "./unsupported-stored-documents.mjs";
import { ensureDrive, isPostgresUrl } from "./utils.mjs";
import { acquireStoreLocks } from "./store-lock.mjs";
import {
  defaultStoreDirs,
  resolvePhDir,
} from "@powerhousedao/shared/clis/ph-dir";
import { isDotenvDisabled } from "@powerhousedao/shared/clis/project-env";

const defaultLogger = childLogger(["switchboard"]);

// Edges map process.env after importing this, so the cwd .env is in it by then.
if (!isDotenvDisabled()) dotenv.config();

/** Process-wide settings an edge applies once, before its first `startSwitchboard`. */
export function initSwitchboardProcess(
  options: Pick<SwitchboardConfigInput, "logLevel"> = {},
): void {
  setLogLevel(options.logLevel ?? "info");
}

// Module hooks are process-wide; registering them per server would stack them.
let httpsHooksRegistered = false;
function registerHttpsHooks(): void {
  if (httpsHooksRegistered) return;
  httpsHooksRegistered = true;
  register(httpsHooksPath, import.meta.url);
}

// How many ports forward from the requested one we will try before giving up.
const PORT_FALLBACK_ATTEMPTS = 20;

// Retired with the snapshot store; PGlite writes through NodeFS now.
let flushIntervalWarned = false;
function warnIgnoredFlushInterval(logger: ILogger): void {
  if (flushIntervalWarned) return;
  if (process.env.PGLITE_FLUSH_INTERVAL_MS === undefined) return;
  flushIntervalWarned = true;
  logger.warn(
    "PGLITE_FLUSH_INTERVAL_MS is set but ignored: PGlite stores no longer snapshot on a timer.",
  );
}

/**
 * Attempt to bind a throwaway TCP server to the given port. Resolves true if
 * the port is free, false if the OS reports it in use. Any other error is
 * surfaced so we don't silently mask real issues (permissions, bad host, …).
 */
export async function isPortAvailable(
  port: number,
  host?: string,
): Promise<boolean> {
  // The host the server binds, first: on Windows a wildcard bind succeeds
  // beside another process's listener on one address (127.0.0.1).
  if (host !== undefined && host !== "::" && host !== "0.0.0.0") {
    let free: boolean;
    try {
      free = await probePort(port, host);
    } catch (error) {
      throw portProbeError(port, error);
    }
    if (!free) return false;
  }
  try {
    // `::` is dual-stack on most systems, so it sees IPv6 and IPv4 listeners.
    return await probePort(port, "::");
  } catch (error) {
    // A host without IPv6, e.g. a container, can only probe IPv4.
    if (!isNoIpv6Error(error)) throw portProbeError(port, error);
    try {
      return await probePort(port, "0.0.0.0");
    } catch (ipv4Error) {
      throw portProbeError(port, ipv4Error);
    }
  }
}

const isNoIpv6Error = (error: unknown) =>
  ["EAFNOSUPPORT", "EADDRNOTAVAIL"].includes(
    (error as NodeJS.ErrnoException).code ?? "",
  );

const portProbeError = (port: number, error: unknown) =>
  new Error(
    `Could not check whether port ${port} is free: ${error instanceof Error ? error.message : String(error)}`,
    { cause: error },
  );

function probePort(port: number, host: string): Promise<boolean> {
  return new Promise((resolve, reject) => {
    const tester = net.createServer();
    tester.once("error", (err: NodeJS.ErrnoException) => {
      if (err.code === "EADDRINUSE" || err.code === "EACCES") {
        resolve(false);
      } else {
        reject(err);
      }
    });
    tester.once("listening", () => {
      tester.close(() => resolve(true));
    });
    tester.listen({ port, host });
  });
}

/** The powerhouse.config.json this run reads, defaulting to the cwd copy. */
function resolveConfigPath(configFile: string | undefined): string {
  return configFile ?? path.join(process.cwd(), "powerhouse.config.json");
}

/**
 * The config file's `workflows.oauthApps`, client file paths made absolute
 * from the config file's folder. An unreadable file or a malformed entry
 * means none: a missing app is reported when a sign-in asks for it.
 */
function readConfigOAuthApps(
  configPath: string,
  logger: ILogger,
): OAuthAppConfig[] {
  let raw: unknown;
  try {
    raw = (getConfig(configPath) as { workflows?: { oauthApps?: unknown } })
      .workflows?.oauthApps;
  } catch {
    return [];
  }
  return parseOAuthApps(
    raw,
    path.dirname(path.resolve(configPath)),
    (id, relay) =>
      logger.warn(
        `workflows.oauthApps "${id}": relay ${JSON.stringify(relay)} is not an object with clientId, redirectUri and tokenUrl; ignored`,
      ),
  );
}

/** `PH_KEYFRAMES` (or a caller's layer) wins whole over the project config. */
export function resolveKeyframes(
  configured: SwitchboardConfig["storage"]["keyframes"],
  fromFile: unknown,
  configPath: string,
): KeyframeSettings | undefined {
  if (configured) return configured;
  return fromFile === undefined
    ? undefined
    : parseKeyframeSettings(fromFile, `${configPath} reactor.keyframes`);
}

async function resolveServerPort(
  requested: number,
  strictPort: boolean,
  logger: ILogger,
  host?: string,
): Promise<number> {
  // 0 asks the OS for a free port at bind time: nothing to probe.
  if (requested === 0 || strictPort) return requested;
  for (let i = 0; i < PORT_FALLBACK_ATTEMPTS; i++) {
    const candidate = requested + i;
    if (await isPortAvailable(candidate, host)) {
      if (candidate !== requested) {
        logger.info(
          `Port ${requested} is in use. Falling back to port ${candidate}.`,
        );
      }
      return candidate;
    }
  }
  // Couldn't find a free port in the window; let the caller surface the
  // original EADDRINUSE when the real bind attempts runs.
  return requested;
}

/**
 * The reactor's storage handle, plus the pool instrumentation when that
 * storage is Postgres. The PGlite branch has no `pg.Pool` at all, so the
 * instrumentation is absent rather than optional-by-convention.
 */
type ReactorStorage = {
  kysely: Kysely<Database>;
  poolInstrumentation: PoolInstrumentation | undefined;
  storageFacts: ReactorStorageFacts;
  /** Absent on Postgres, where the host does not own the connection. */
  storeMaintenance?: IStoreMaintenance;
};

export async function createReactorKysely(opts: {
  reactorDbUrl: string | undefined;
  reactorPgliteDir: string | null;
  reactorPgliteMajor: SupportedPgMajor | null;
  inMemory: boolean;
  /** Called only on the Postgres branch, the one with a host pool. */
  hostPoolSize: () => number;
  /** Open the PGlite store in its own worker thread. */
  pgliteWorkers: boolean;
  pgliteSettings?: PgliteStoreSettings;
  /** The store, when it's already opening. */
  openingStore?: PGliteLike;
  logger: ILogger;
}): Promise<ReactorStorage> {
  const {
    reactorDbUrl,
    reactorPgliteDir,
    reactorPgliteMajor,
    inMemory,
    hostPoolSize,
    pgliteWorkers,
    pgliteSettings,
    openingStore,
    logger,
  } = opts;

  if (reactorDbUrl && isPostgresUrl(reactorDbUrl)) {
    const connectionString = reactorDbUrl.includes("?")
      ? reactorDbUrl
      : `${reactorDbUrl}?sslmode=disable`;
    const poolSize = hostPoolSize();
    const pool = new Pool({ connectionString, max: poolSize });
    // Named to match the reactor's own convention for the pools it opens
    // itself (`reactor-worker-N`, `projection-shard-N`).
    const poolInstrumentation = instrumentPgPool(pool, "reactor-host");
    logger.info(
      `Using PostgreSQL for reactor storage (host pool max ${poolSize})`,
    );
    return {
      kysely: new Kysely<Database>({ dialect: new PostgresDialect({ pool }) }),
      poolInstrumentation,
      storageFacts: POSTGRES_STORAGE_FACTS,
    };
  }

  if (!reactorPgliteDir || reactorPgliteMajor === null) {
    throw new Error("Reactor PGLite directory not resolved");
  }
  const pglite =
    openingStore ??
    (
      await createPgliteStoreFactory({
        ...REACTOR_STORE,
        major: reactorPgliteMajor,
        inMemory,
        threaded: pgliteWorkers,
        settings: pgliteSettings,
        logger,
      })
    )(reactorPgliteDir);
  const dialectOptions =
    pglite instanceof ThreadedPGlite
      ? terminateOnPoisoned(reactorPgliteDialectOptions(logger), pglite)
      : reactorPgliteDialectOptions(logger);
  return {
    kysely: new Kysely<Database>({
      dialect: new ClosablePGliteDialect(pglite, dialectOptions),
    }),
    poolInstrumentation: undefined,
    storageFacts: inMemory
      ? IN_MEMORY_PGLITE_STORAGE_FACTS
      : PGLITE_PATH_STORAGE_FACTS,
    storeMaintenance:
      pglite instanceof ThreadedPGlite
        ? pglite
        : maintenanceOf(pglite as { fs?: unknown }),
  };
}

export interface PgliteStorageDirs {
  /** Read-model store: a Postgres URL or a PGlite dir. */
  readModelPath: string;
  /** Reactor store: a Postgres URL or a PGlite dir. */
  reactorPath: string;
  /** PGlite dir for the reactor, null for Postgres or a caller-owned reactor. */
  reactorPgliteDir: string | null;
  /** PGlite dir for the read model, null for Postgres. */
  readModelPgliteDir: string | null;
  /** The PGlite dirs for the pre-flight, as before (not deduplicated). */
  pgliteDirs: string[];
  /** Set when BOTH stores are PGlite on one dir (see resolvePgliteStorageDirs). */
  sharedPgliteDir: string | null;
}

/**
 * Where the two stores live — the classic resolution, relocated verbatim.
 * Classic layout: `./.ph/reactor-storage` for the reactor and
 * `.ph/read-storage` for the read model (the same names inside
 * `${userData}/.ph` under a shell's PH_USER_DATA_DIR). `dbPath` also names
 * the reactor store unless PH_REACTOR_DATABASE_URL does: with `dbPath` alone
 * both stores share one location. That is the long-standing contract of
 * `--db-path` and fine for one Postgres database, but for PGlite it is two
 * postmasters on one data dir — reported via `sharedPgliteDir` so the caller
 * warns. Not refused: changing that contract is a separate decision.
 */
export function resolvePgliteStorageDirs(opts: {
  dbPath: string | undefined;
  reactorDbUrl: string | undefined;
  /** The caller passed its own reactor — the reactor-side dir is unused. */
  callerReactor: boolean;
  /** The relocated `.ph` root (PH_USER_DATA_DIR at the edge). */
  userDataDir?: string;
  phDir?: string;
}): PgliteStorageDirs {
  const { dbPath, reactorDbUrl, callerReactor } = opts;
  const defaults = defaultStoreDirs(
    { PH_USER_DATA_DIR: opts.userDataDir },
    opts.phDir,
  );
  const readModelPath = dbPath || defaults.readModel;
  const reactorPath = reactorDbUrl || defaults.reactor;
  const reactorPgliteDir = callerReactor
    ? null
    : !reactorDbUrl || !isPostgresUrl(reactorDbUrl)
      ? reactorPath
      : null;
  const readModelPgliteDir =
    !dbPath || !isPostgresUrl(dbPath) ? readModelPath : null;
  const sharedPgliteDir =
    reactorPgliteDir !== null &&
    readModelPgliteDir !== null &&
    path.resolve(reactorPgliteDir) === path.resolve(readModelPgliteDir)
      ? path.resolve(reactorPgliteDir)
      : null;
  const pgliteDirs = [reactorPgliteDir, readModelPgliteDir].filter(
    (d): d is string => d !== null,
  );
  return {
    readModelPath,
    reactorPath,
    reactorPgliteDir,
    readModelPgliteDir,
    pgliteDirs,
    sharedPgliteDir,
  };
}

/** The remote attachment service config for switchboard's own `/attachments/*` API; `attachments.serviceUrl` carries PH_SWITCHBOARD_PUBLIC_URL. */
export function deriveAttachmentServiceConfig(
  options: Pick<StartServerOptions, "attachmentServiceUrl" | "https">,
  serverPort: number,
  renown: IRenown | null,
): { remoteUrl: string; jwtHandler: JwtHandler | undefined } {
  const protocol = options.https ? "https" : "http";
  const remoteUrl =
    options.attachmentServiceUrl ?? `${protocol}://localhost:${serverPort}`;
  return { remoteUrl, jwtHandler: renownJwtHandler(renown) };
}

/**
 * Bearers as the switchboard's Renown user, for the URL they are sent to;
 * undefined (anonymous) while no user is signed in. Its attachment client and
 * its outgoing sync (unless a launcher passes `syncJwtHandler`) sign with it.
 */
export function renownJwtHandler(
  renown: IRenown | null,
): JwtHandler | undefined {
  return renown
    ? async (url: string) =>
        renown.user
          ? renown.getBearerToken({ expiresIn: 10, aud: url })
          : undefined
    : undefined;
}

/** The `.ph` dir of the switchboard's data folder: its auth files and sessions. */
function authStateDirOf(config: SwitchboardConfig): string {
  return resolvePhDir(
    undefined,
    config.storage.userDataDir
      ? { PH_USER_DATA_DIR: config.storage.userDataDir }
      : process.env,
  );
}

/**
 * With `sync.session: data-folder`, the session outgoing sync signs as: the
 * app's founding key (`<sync.projectDir>/.ph/app.key.json`, the working
 * directory's when unset) under the credential a person approves for it at
 * the switchboard's Renown (`syncSessionApproval`, label `sync`), kept in the
 * switchboard's data folder. Undefined otherwise.
 */
export function dataFolderSyncSession(
  config: SwitchboardConfig,
  renownConfig: ResolvedRenownConfig,
  logger: ILogger,
): SyncSessionHandle | undefined {
  if (config.sync.session !== "data-folder") return undefined;
  const projectDir = path.resolve(config.sync.projectDir ?? process.cwd());
  const dataDir = path.dirname(authStateDirOf(config));
  logger.info(
    "Outgoing sync signs as the app key of @project, under the @label credential a person approves at @renown, kept in @dir",
    projectDir,
    JSON.stringify(SYNC_SESSION_LABEL),
    renownConfig.url ?? "the default Renown",
    dataDir,
  );
  return createDataFolderSyncSession({
    projectDir,
    dataDir,
    ...(renownConfig.url ? { renownUrl: renownConfig.url } : {}),
    logger,
  });
}

/**
 * Who signs outgoing sync, its channels and its drive-info reads alike: a
 * launcher's `syncJwtHandler`, else the app key under the credential a person
 * approves (`sync.session`, with the session `syncSessionApproval` asks for),
 * else the Renown user, which a switchboard never has, so anonymous. Never
 * the instance key: renown.user is never set here. A caller-provided reactor
 * built its channels itself, so `sync.session` could not sign them while its
 * approval reported `approved`: it is refused there.
 */
export function outgoingSyncSigner(
  options: Pick<StartServerOptions, "reactor" | "syncJwtHandler">,
  config: SwitchboardConfig,
  renownConfig: ResolvedRenownConfig,
  renown: IRenown | null,
  logger: ILogger,
): { session?: SyncSessionHandle; jwtHandler: JwtHandler | undefined } {
  if (options.syncJwtHandler) return { jwtHandler: options.syncJwtHandler };
  if (options.reactor && config.sync.session === "data-folder") {
    throw new Error(
      "sync.session data-folder (PH_SWITCHBOARD_SYNC_SESSION) signs the sync channels the switchboard builds, and this switchboard was given a reactor whose channels its caller built. Leave sync.session unset, or pass the session's jwtHandler (dataFolderSyncSession) to applySwitchboardReactorDefaults and as syncJwtHandler.",
    );
  }
  const session = dataFolderSyncSession(config, renownConfig, logger);
  return session
    ? { session, jwtHandler: session.jwtHandler }
    : { jwtHandler: renownJwtHandler(renown) };
}

/** {@link removeLegacyRemoteDrives} on a reactor whose sync has started; never throws. */
async function stopLegacyRemoteDrives(
  module: InProcessReactorClientModule,
  logger: ILogger,
): Promise<void> {
  const sync = module.reactorModule?.syncModule;
  if (!sync) return;
  try {
    await removeLegacyRemoteDrives(
      sync.syncManager,
      sync.syncInspector,
      logger,
    );
  } catch (error) {
    logger.warn(
      "Could not remove the remotes earlier boots added for --remote-drive: @error",
      error,
    );
  }
}

/**
 * Logs a peer's refusal of outgoing sync once per remote URL and reason as a
 * warning, and its repeats (every poll is refused again) at debug.
 */
export function syncRefusalLogger(logger: ILogger): SyncRefusalHandler {
  const lastByUrl = new Map<string, string>();
  return (url, refusal) => {
    const key = `${refusal.status}:${refusal.reason ?? ""}`;
    const repeated = lastByUrl.get(url) === key;
    lastByUrl.set(url, key);
    const log = repeated ? logger.debug : logger.warn;
    log.call(
      logger,
      "Sync remote @url refused this switchboard: HTTP @status@reason",
      url,
      refusal.status,
      refusal.reason ? ` (${refusal.reason})` : "",
    );
  };
}

/** Sentry starts only under SENTRY_DSN (observability.mts), and is a lot to load. */
async function captureInSentry(error: unknown): Promise<void> {
  if (!process.env.SENTRY_DSN) return;
  const Sentry = await import("@sentry/node");
  Sentry.captureException(error);
}

interface OpeningSwitchboard {
  stores?: StoresOpening;
  abort?: () => Promise<void>;
}

async function initServer(
  requestedPort: number,
  options: StartServerOptions,
  config: SwitchboardConfig,
  renown: IRenown | null,
  renownConfig: ResolvedRenownConfig,
  reportError: (error: unknown) => void,
  opening: OpeningSwitchboard,
  {
    indexPolicy,
    indexAccess,
  }: Pick<SwitchboardDeps, "indexPolicy" | "indexAccess">,
) {
  const indexes = {
    ...structuredClone(config.indexes),
    authorizationRevision: indexAccess?.authorizationRevision,
    admit: indexAccess?.admit,
    authorize: indexAccess?.authorize,
    resolvePolicy: indexAccess?.resolvePolicy,
  };
  const {
    dev,
    packages = [],
    modelsOnlyPackages = [],
    remoteDrives = [],
    logger = defaultLogger,
  } = options;
  // A models-only package is a package like the others, so workers and
  // workflow pieces get its models; the package manager leaves out its
  // subgraphs, processors and pieces.
  for (const name of modelsOnlyPackages) {
    if (!packages.includes(name)) packages.push(name);
  }
  // Outgoing sync signs as one identity for its channels and drive-info reads.
  const { session: syncSession, jwtHandler: syncJwtHandler } =
    outgoingSyncSigner(options, config, renownConfig, renown, logger);
  const syncRefusalHandler =
    options.syncRefusalHandler ?? syncRefusalLogger(logger);

  // R2 plugin pipeline: the carved subsystems run as built-in plugins through
  // the hook moments marked along this function. A caller's
  // `pluginComposition` is the declared composition; without one the default
  // composition boots, built from the switches startSwitchboard resolved.
  const pluginHost = createSwitchboardPluginHost(
    {
      logger,
      options: options as unknown as Record<string, unknown>,
      config,
      renown,
    },
    options.pluginComposition ??
      defaultSwitchboardPlugins({
        mcp: options.mcp !== false,
        workflows: options.workflows?.enabled === true,
      }),
  );
  options = await pluginHost.transformOptions(options);
  // Presence is activation: whatever no plugin (or explicit option) set
  // stays OFF. The mcp/workflows plugins set these true at
  // transformServerOptions; their absence must actually deactivate. The
  // default composition arrives with both already resolved.
  options.mcp ??= false;
  options.workflows = {
    ...options.workflows,
    enabled: options.workflows?.enabled === true,
  };
  logger.level = config.logLevel;
  const dbPath = config.storage.readModel.url;
  const reactorDbUrl = config.storage.reactor.url;
  const inMemory = config.storage.inMemory;
  const pgliteSettings: PgliteStoreSettings = {
    fsync: config.storage.pglite.fsync,
    maintenance: vacuumFullTimingOf(config.storage.pglite.vacuumFull),
    workerMemoryMb: config.storage.pglite.workerMemoryMb,
  };
  // Postgres URLs or local PGlite dirs under the project's .ph tree. When
  // the caller passes in a reactor, the reactor-side PGLite dir is unused —
  // the caller owns its own storage. Only the read-model dir is still needed
  // by reactor-api itself. Refuses one PGlite dir for both stores.
  const {
    readModelPath,
    reactorPgliteDir,
    readModelPgliteDir,
    pgliteDirs,
    sharedPgliteDir,
  } = resolvePgliteStorageDirs({
    dbPath,
    reactorDbUrl,
    callerReactor: options.reactor !== undefined,
    userDataDir: config.storage.userDataDir,
  });
  if (sharedPgliteDir !== null) {
    logger.warn(
      `The reactor and read-model PGlite stores share one directory (${sharedPgliteDir}): ` +
        "two PGlite instances on one data dir can abort at the first checkpoint and leave the store unopenable. " +
        "Set PH_REACTOR_DATABASE_URL to a separate directory, or leave dbPath unset for the classic " +
        "./.ph/reactor-storage + .ph/read-storage layout.",
    );
  }

  // PGLite pre-flight: convert legacy single-file snapshot stores, clear
  // stale lock and WAL temp files, then detect PG_VERSION and migrate or
  // warn. Under PH_FORCE_PG_VERSION the dirs are wiped instead.
  // One process per PGlite store, before anything (the pre-flight included)
  // touches it: hosts share one .ph tree, so a second `ph run …` / `ph dev`
  // in the same project must fail here instead of tearing the store.
  if (!inMemory) acquireStoreLocks(pgliteDirs);
  warnIgnoredFlushInterval(logger);
  const detectedMajors = await runPglitePreflight({
    dirs: pgliteDirs,
    forcePgVersion: options.forcePgVersion,
    migratePglite: options.migratePglite,
    inMemory,
    logger,
  });

  function resolvePgliteMajorForDir(dir: string): SupportedPgMajor {
    if (options.forcePgVersion !== undefined) return options.forcePgVersion;
    const detected = detectedMajors.get(dir);
    if (detected === undefined) return CURRENT_PG_MAJOR;
    if (!isSupportedMajor(detected)) {
      throw new Error(
        `Unsupported PGLite data dir at ${dir}: PG_VERSION=${detected}`,
      );
    }
    return detected;
  }

  const reactorPgliteMajor = reactorPgliteDir
    ? resolvePgliteMajorForDir(reactorPgliteDir)
    : null;
  const readModelPgliteMajor = readModelPgliteDir
    ? resolvePgliteMajorForDir(readModelPgliteDir)
    : null;

  const inspectionThrottle =
    config.inspection.callsPerMinute === undefined
      ? {}
      : { callsPerMinute: config.inspection.callsPerMinute };
  // The env is empty: the edges mapped it into the config.
  let workerPool = resolveWorkerPoolOptions(options.workerPool, {});
  if (workerPool && options.reactor) {
    logger.warn(
      "Worker pool configuration ignored: the caller-provided reactor owns its own executor",
    );
    workerPool = null;
  }
  if (workerPool) {
    const issue = workerPoolIssues({
      dev: dev === true,
      workers: workerPool.numWorkers,
      projectionWorker: false,
      reactorDbUrl,
      authEnforcement: config.protocol.featureFlags.authEnforcement,
    }).at(0);
    if (issue) throw new Error(issue);
  }

  const unsupportedStoredDocuments = resolveUnsupportedStoredDocuments(
    options.unsupportedStoredDocuments,
    {},
  );

  let projectionWorker = resolveProjectionWorkerOptions(
    options.projectionWorker,
    {},
  );
  if (projectionWorker && options.reactor) {
    logger.warn(
      "Projection worker configuration ignored: the caller-provided reactor owns its own read-model coordinator",
    );
    projectionWorker = null;
  }
  if (projectionWorker) {
    assertProjectionWorkerSupported({ dev: dev === true, reactorDbUrl });
  }

  // The reactor-api owns its own PGlite/HTTP/WS resources but has no shutdown
  // path of its own; we register `api.dispose` as a reactor shutdown hook so
  // those resources drain inside the reactor's SIGINT chain. The reference
  // is forward — `initializeClient` runs (and registers the hook) before
  // `initializeAndStartAPI` returns the api — so the closure reads `apiRef`
  // at hook-fire time, not at registration time.
  const apiRef: { current: { dispose: () => Promise<void> } | undefined } = {
    current: undefined,
  };
  let driveNodeView: DriveNodeView | undefined;

  // HTTP registry package loading
  const configPath = resolveConfigPath(options.configFile);
  const fileConfig = getConfig(configPath);
  const registryUrl = options.registryUrl ?? fileConfig.packageRegistryUrl;
  const registryPackages = config.packages.registryPackages;
  const dynamicModelLoading = options.dynamicModelLoading === true;
  let httpLoader: HttpPackageLoader | undefined;

  if (registryUrl) {
    // Register HTTP/HTTPS module loader hooks for dynamic package imports
    registerHttpsHooks();
    httpLoader = new HttpPackageLoader({
      registryUrl,
      cacheDir: path.join(
        resolvePhDir(undefined, {
          PH_USER_DATA_DIR: config.storage.userDataDir,
        }),
        "registry-packages",
      ),
    });
    for (const name of registryPackages) {
      if (!packages.includes(name)) {
        packages.push(name);
      }
    }
  }

  // Registry packages import from the on-disk cache, which workers can read.
  const registryPackageNames = new Set(registryPackages.filter(Boolean));
  const resolveRegistryModels = async (
    identifier: string,
  ): Promise<string | null> =>
    httpLoader && registryPackageNames.has(identifier)
      ? ((await httpLoader.cachePackage(identifier)).entries.documentModels ??
        null)
      : null;

  const reactorLogger = logger.child(["reactor"]);
  // Latched: dropWriteReady reports the fatal once per dropped job.
  let projectionWorkerFatalFired = false;
  const onProjectionWorkerFatal = (shardId: string, reason: Error) => {
    if (projectionWorkerFatalFired) {
      return;
    }
    projectionWorkerFatalFired = true;
    reactorLogger.error(
      `Projection worker ${shardId} died; shutting down so the supervisor restarts a healthy process`,
      reason,
    );
    // SIGTERM takes the builder's withSignalHandlers() path: kill, hooks, db.
    raiseSigterm();
  };
  // Resolved in startSwitchboard, which owns the flag mechanism; initServer
  // only reads the answer.
  const workflowsEnabled = options.workflows?.enabled === true;
  // The privacy plugin resolved its config in transformServerOptions above,
  // before the reactor is built: a bad secret fails the boot early.

  // Through the package manager like any other, so one route carries the
  // models, the subgraphs and the piece.
  if (workflowsEnabled) {
    await assertWorkflowPackageLoadable();
    if (!packages.includes(WORKFLOW_PACKAGE_NAME)) {
      packages.push(WORKFLOW_PACKAGE_NAME);
    }
  }

  // Set only when we build the reactor ourselves; a caller-provided one keeps
  // its own lifecycle and must not be torn down here.
  let ownedReactorModule: InProcessReactorClientModule | undefined;
  // Paces an owned reactor's processor backfills; fed by this server's load.
  const catchUpPriority = new CatchUpPriority(
    config.protocol.catchUpPriority === "dynamic"
      ? { mode: "dynamic" }
      : { mode: "fixed", level: config.protocol.catchUpPriority },
  );
  const processorTiming = new ProcessorTimingSettings({
    level: config.protocol.processorTiming,
    windowMs: config.protocol.processorTimingWindowMs,
    slowBatchMs: config.protocol.processorSlowBatchMs,
  });
  const memoryTelemetry = createMemoryTelemetry(config, reactorLogger);
  // The models workers and workflow pieces import; only on a reactor built here.
  let workerModels: ModelManifestSource | undefined;
  const initializeClient = async (
    documentModels: DocumentModelModule[],
    {
      attachmentReferenceWriter,
      upgradeManifests,
      indexPackages,
      readModelDb,
    }: ClientInitializerDependencies,
  ) => {
    // When the caller hands us a pre-built reactor module, reuse it
    // instead of constructing one. The caller owns the reactor lifecycle
    // and must call `switchboard.shutdown()` from their own teardown to
    // drain /graphql, MCP, attachments, etc.
    if (options.reactor) {
      const attachmentReferenceProjection =
        await registerAttachmentReferenceReadModelOnModule(
          options.reactor,
          attachmentReferenceWriter,
        );
      if (options.reactor.reactorModule) {
        const instrumentation = new ReactorInstrumentation(
          options.reactor.reactorModule,
        );
        instrumentation.start();
        reactorLogger.info(
          "Reactor metrics instrumentation started (using caller-provided reactor)",
        );
      }
      // Its sync has started: the legacy remotes are stopped here, before
      // packages load, as the earliest point this server reaches them.
      await stopLegacyRemoteDrives(options.reactor, logger);
      return {
        module: options.reactor,
        attachmentReferenceProjection,
      };
    }

    const {
      kysely: baseKysely,
      poolInstrumentation,
      storageFacts,
      storeMaintenance,
    } = await createReactorKysely({
      reactorDbUrl,
      reactorPgliteDir,
      reactorPgliteMajor,
      inMemory,
      hostPoolSize: () => config.workers.hostPoolSize,
      pgliteWorkers: options.pgliteWorkers === true,
      pgliteSettings,
      openingStore: opening.stores?.reactor,
      logger,
    });

    // The build starts sync, whose startup dials every stored `gql` remote:
    // the remotes earlier boots added for --remote-drive go before it. A store
    // this cannot read is swept through the sync manager after the build.
    let legacyRemotesLeft = false;
    if (!inMemory) {
      try {
        await removeLegacyRemoteDriveRecords(
          baseKysely as unknown as Kysely<unknown>,
          logger,
        );
      } catch (error) {
        legacyRemotesLeft = true;
        logger.warn(
          "Could not remove the remotes earlier boots added for --remote-drive before the reactor started: @error",
          error,
        );
      }
    }

    const maxSkipThreshold = config.protocol.maxSkipThreshold;
    const hasSkipThreshold = maxSkipThreshold !== undefined;
    if (hasSkipThreshold) {
      logger.info(`Reactor maxSkipThreshold set to ${maxSkipThreshold}`);
    }

    // Flip these per document-sharing fleet, never per node: replay decisions
    // are consensus outcomes, so nodes that disagree on the flags diverge.
    const { flags: reactorFeatureFlags, enabled: enabledFeatureFlags } =
      reactorFeatureFlagsOf(config.protocol.featureFlags);
    if (enabledFeatureFlags.length > 0) {
      logger.info(
        `Reactor feature flags enabled: ${enabledFeatureFlags.join(", ")}`,
      );
    }
    if (reactorFeatureFlags.undoV3 === false) {
      logger.info("Reactor undoV3 is off: new documents take base-reducer 2");
    }

    const reactorBuilder = new ReactorBuilder()
      .withEventBus(new EventBus())
      .withKysely(baseKysely)
      .withStorageFacts(storageFacts)
      .withFeatures({
        legacyProcessorIds: config.protocol.legacyProcessorIds,
      })
      .withUnsupportedStoredDocuments(unsupportedStoredDocuments)
      .withCatchUpPriority(catchUpPriority)
      .withProcessorTiming(processorTiming)
      .withMemoryTelemetry(memoryTelemetry)
      // The permission tables backfill below runs after the build.
      .withHostMigrations();

    const keyframes = resolveKeyframes(
      config.storage.keyframes,
      fileConfig.reactor?.keyframes,
      configPath,
    );
    if (keyframes) {
      logger.info(
        `Keyframes: default ${JSON.stringify(keyframes.default ?? {})}, ${Object.keys(keyframes.types ?? {}).length} document type(s) with their own rule`,
      );
      reactorBuilder.withKeyframes(keyframes);
    }
    if (storeMaintenance) {
      reactorBuilder.withStoreMaintenance(storeMaintenance);
    }

    // Feeds `module.pools`, which ReactorInstrumentation reads to emit
    // reactor.db.pool.{acquire.wait_duration,size,idle,waiting}. Without this
    // the host pool is the one pool the reactor opens that nobody can see.
    // Note the gauges observe pg-pool only: behind a transaction-mode
    // pgbouncer, `waiting` can read 0 while requests queue in the pooler.
    if (poolInstrumentation) {
      reactorBuilder.withInstrumentedPool(poolInstrumentation);
    }

    if (indexPolicy) reactorBuilder.withIndexPolicy(indexPolicy);
    reactorBuilder.withModelIndexes(...indexPackages);
    const clientBuilder = new ReactorClientBuilder().withReactorBuilder(
      reactorBuilder,
    );

    applySwitchboardReactorDefaults(reactorBuilder, clientBuilder, {
      signalHandlers: options.signalHandlers,
      documentModels,
      upgradeManifests,
      syncJwtHandler,
      syncRefusalHandler,
      // Always: an explicit undoV3 false enables nothing but must still reach
      // the reactor.
      executorConfig: {
        ...(hasSkipThreshold ? { maxSkipThreshold } : {}),
        featureFlags: reactorFeatureFlags,
      },
      documentModelLoader:
        httpLoader && dynamicModelLoading
          ? httpLoader.documentModelLoader
          : undefined,
      logger: reactorLogger,
      signer: renown
        ? getRenownSignerConfig(renown, options.identity?.keypairPath)
        : undefined,
      createSignaturePolicy: createSignaturePolicyFor(
        config.protocol.createSignaturePolicy,
        { hasSigner: renown !== null, logger },
      ),
      // Renown at its URL, for workers too; F4 moves the reactor onto the
      // door's verifier.
      trustPolicy: reactorFeatureFlags.authEnforcement
        ? await getRenownTrustPolicyConfig(
            {
              source: "remote",
              renownUrl: renownConfig.url,
              switchboardUrl: renownConfig.switchboardUrl,
            },
            renown,
          )
        : getDelegationTrustPolicyConfig(renown),
    });

    // File sources give workers and workflow pieces importable paths for the
    // models registered above; the builder dedupes them.
    if (workerPool || projectionWorker || workflowsEnabled) {
      const sources = await resolveWorkerModelSources(packages, reactorLogger, {
        resolveRemote: resolveRegistryModels,
      });
      // Workers need every model; workflow pieces can do without a broken one.
      reactorBuilder.withDocumentModelSources(
        workerPool || projectionWorker
          ? sources
          : await keepImportableSources(sources, reactorLogger),
      );
    }
    workerModels = modelManifestSource(reactorBuilder);

    if (workerPool) {
      if (!reactorDbUrl) {
        throw new Error(
          "unreachable: worker pool enabled without a reactor database URL",
        );
      }
      // The builder fails the boot if a model lacks an importable source.
      reactorBuilder.withWorkerPool({
        numWorkers: workerPool.numWorkers,
        db: buildWorkerDbConfig(reactorDbUrl, workerPool),
      });
      reactorLogger.info(
        `Executor worker pool enabled: ${workerPool.numWorkers} worker threads${
          workerPool.mode === "auto" ? " (auto-sized from cores)" : ""
        }`,
      );
    }

    reactorBuilder.withReadModelFactory(
      async ({
        operationIndex,
        writeCache,
        processorManagerConsistencyTracker,
      }) => {
        const nodeProcessor = new NodeProcessor(
          baseKysely as unknown as Kysely<unknown>,
          REACTOR_SCHEMA,
          operationIndex,
          writeCache,
          processorManagerConsistencyTracker,
        );
        await nodeProcessor.init();
        return nodeProcessor;
      },
    );

    registerAttachmentReferenceReadModel(reactorBuilder, {
      baseKysely: baseKysely as unknown as Kysely<unknown>,
      attachmentReferenceWriter,
    });

    if (projectionWorker) {
      if (!reactorDbUrl) {
        throw new Error(
          "unreachable: projection worker enabled without a reactor database URL",
        );
      }
      const db = {
        ...buildWorkerDbConfig(reactorDbUrl, {
          dbPoolSizePerWorker: projectionWorker.dbPoolSize,
          acquireTimeoutMs: workerPool?.acquireTimeoutMs ?? 5000,
        }),
        applicationName: "switchboard-projection",
      };
      reactorBuilder.withReadModelCoordinatorFactory(
        createHybridProjectionCoordinatorFactory({
          shardCount: 1,
          poolSize: projectionWorker.dbPoolSize,
          db,
          onFatal: onProjectionWorkerFatal,
        }),
      );
      reactorLogger.info(
        `Projection worker enabled: 1 worker thread, pool size ${projectionWorker.dbPoolSize}`,
      );
    }

    reactorBuilder.withShutdownHook(async () => {
      if (apiRef.current) await apiRef.current.dispose();
    });

    const reactorDriveSchemaDb = baseKysely.withSchema(
      REACTOR_SCHEMA,
    ) as unknown as Kysely<ReactorDriveDatabase>;
    const nodeView = new DriveNodeView(reactorDriveSchemaDb);
    driveNodeView = nodeView;
    clientBuilder
      .withDriveNodeSource(nodeView)
      .withDriveWriteStrategy(
        REACTOR_DRIVE_DOCUMENT_TYPE,
        createReactorDriveWriteStrategy,
      );

    let module: InProcessReactorClientModule;
    try {
      module = await withProgressHeartbeat(
        {
          logger,
          label:
            "Starting the reactor (migrations, document view, indexer, processors)",
        },
        () => clientBuilder.buildModule(),
      );
    } catch (error) {
      try {
        await baseKysely.destroy();
      } catch (destroyError) {
        logger.error(
          "Aborting boot: reactor database destroy failed: @error",
          destroyError,
        );
      }
      if (UnsupportedStoredProtocolError.isError(error)) {
        throw new StoredDocumentsRefusedError(error);
      }
      throw error;
    }

    ownedReactorModule = module;
    if (bootAborted) {
      await abortBoot();
      throw new Error(
        "Switchboard startup stopped while the reactor was opening.",
      );
    }
    if (module.reactorModule) {
      const instrumentation = new ReactorInstrumentation(module.reactorModule);
      instrumentation.start();
      reactorLogger.info("Reactor metrics instrumentation started");
      memoryTelemetry.addGauge("otel", () => instrumentation.stats());
    }

    const reactorDriveClient = new ReactorDriveClient({
      read: module.read,
      write: module.write,
      readModel: nodeView,
    });

    if (legacyRemotesLeft) await stopLegacyRemoteDrives(module, logger);
    if (options.fatalErrorShutdown) {
      installFatalErrorShutdown(logger);
    }

    // The permission tables live in the reactor store (reactor migration 029,
    // applied by buildModule above); move what the read-model store still
    // holds before the permission service serves a check. A reactor-api that
    // predates the move hands over no read-model store and keeps its tables
    // there, so nothing is moved.
    const permissionsDb = baseKysely.withSchema(REACTOR_SCHEMA);
    let permissionsBackfillRefused = false;
    try {
      if (readModelDb) {
        const outcome = await withProgressHeartbeat(
          { logger, label: "Moving the permission tables" },
          () =>
            backfillPermissionTables(
              readModelDb,
              permissionsDb as unknown as Kysely<unknown>,
              logger,
            ),
        );
        permissionsBackfillRefused = outcome.status === "refused";
      }
    } catch (error) {
      logger.error(
        "Aborting boot: permission tables backfill failed: @error",
        error,
      );
      throw error;
    }

    // Every one-shot migration of this release has now run. A refused backfill
    // or a degraded reactor leaves the record for the next clean boot.
    const degraded = (module.reactorModule?.degradedComponents.length ?? 0) > 0;
    if (!permissionsBackfillRefused && !degraded) {
      try {
        await recordMigrationRelease(baseKysely, REACTOR_SCHEMA);
      } catch (error) {
        logger.warn(
          "Could not record the store's migration release: @error",
          error,
        );
      }
    }

    return {
      module,
      reactorDriveClient,
      driveNodes: nodeView,
      attachmentReferenceProjection: { status: "available" as const },
      permissionsDb:
        permissionsDb as unknown as Kysely<DocumentPermissionDatabase>,
    };
  };

  let vite: ViteDevServer | undefined;
  let closingVite: Promise<void> | undefined;
  const closeVite = () =>
    (closingVite ??= (async () => {
      try {
        await vite?.close();
      } catch (error) {
        logger.error("Could not close the dev server: @error", error);
      }
    })());

  // Tear down a partially booted stack in the reactor's own order: reactor
  // first, then the api's HTTP/WS/db handles, then the database pool. An
  // owned reactor goes through its module's shutdown, so the other hooks run
  // too and a later signal joins this teardown instead of repeating it.
  let bootAborted = false;
  const abortBoot = async () => {
    bootAborted = true;
    settleInProcessRenown(undefined);
    const api = apiRef.current;
    let disposed: Promise<void> | undefined;
    const disposeApi = () => (disposed ??= api?.dispose() ?? Promise.resolve());
    apiRef.current = { dispose: disposeApi };
    const owned = ownedReactorModule;
    if (owned?.reactorModule) {
      try {
        await owned.reactorModule.shutdown();
      } catch (error) {
        logger.error("Aborting boot: reactor shutdown failed: @error", error);
      }
    } else if (owned) {
      try {
        await owned.reactor.kill().completed;
      } catch (error) {
        logger.error("Aborting boot: reactor shutdown failed: @error", error);
      }
    }
    // Already done by the shutdown hook unless the reactor failed to stop.
    try {
      await disposeApi();
    } catch (error) {
      logger.error("Aborting boot: api dispose failed: @error", error);
    }
    await closeVite();
  };

  // Whether this switchboard serves the renown read model is known once the
  // api is up; a credential check that reaches Renown before then waits.
  let settleInProcessRenown: (
    request: SwitchboardRequestFn | undefined,
  ) => void = () => {};
  const inProcessRenown = new Promise<SwitchboardRequestFn | undefined>(
    (resolve) => {
      settleInProcessRenown = resolve;
    },
  );

  let defaultDriveUrl: undefined | string = undefined;

  // TODO get path from powerhouse config
  const basePath = process.cwd();

  const reporting = { logger, report: reportError };

  // Own Vite as soon as it starts, including failure inside loader construction.
  opening.abort = abortBoot;
  let viteLoader: VitePackageLoader | undefined;
  if (dev) {
    const { VitePackageLoader, createViteLogger, startViteServer } =
      await import("@powerhousedao/reactor-api/vite");
    vite = await startViteServer(process.cwd(), createViteLogger(logger));
    // Packages switchboard brings, like the workflow package, resolve from
    // here when the project does not install them itself.
    viteLoader = VitePackageLoader.build(vite, {
      resolveFrom: [import.meta.url],
      reportError,
    });
  }

  // get paths to local document models
  if (!options.disableLocalPackages) {
    packages.push(basePath);
  }

  // create loaders
  const packageLoaders: IPackageLoader[] = [];
  if (viteLoader) {
    packageLoaders.push(viteLoader);
  } else {
    packageLoaders.push(new ImportPackageLoader());
  }
  if (httpLoader) {
    packageLoaders.push(httpLoader);
    for (const name of registryPackages) {
      if (!packages.includes(name)) {
        packages.push(name);
      }
    }
  }

  const apiLogger = logger.child(["reactor-api"]);
  // When the read-model store is on disk, hand reactor-api a factory that
  // constructs the matching PGLite (current or legacy) for the detected
  // PG_VERSION. reactor-api calls the factory synchronously, so the legacy
  // module is preloaded above.
  let pgliteFactory: PgliteFactory | undefined;
  let storeFailed: (error: unknown) => void = () => undefined;
  const storesFailed = new Promise<never>((_, reject) => {
    storeFailed = reject;
  });
  storesFailed.catch(() => undefined);
  if (readModelPgliteDir && readModelPgliteMajor !== null) {
    const storeOptions = {
      inMemory,
      threaded: options.pgliteWorkers === true,
      settings: pgliteSettings,
      logger,
    };
    const openReadStore = await createPgliteStoreFactory({
      ...storeOptions,
      ...READ_STORE,
      major: readModelPgliteMajor,
    });
    // With a thread each, the stores needn't take turns. Two on one dir must,
    // and in the main thread nothing would overlap.
    const openReactorStore =
      storeOptions.threaded &&
      pgliteWorkerEntryPath !== null &&
      sharedPgliteDir === null &&
      reactorPgliteDir &&
      reactorPgliteMajor !== null
        ? await createPgliteStoreFactory({
            ...storeOptions,
            ...REACTOR_STORE,
            major: reactorPgliteMajor,
          })
        : undefined;
    pgliteFactory = (connectionString) => {
      const dir = connectionString ?? readModelPgliteDir;
      if (
        !openReactorStore ||
        !reactorPgliteDir ||
        dir !== readModelPgliteDir
      ) {
        return openReadStore(dir);
      }
      // Here, not any sooner: reactor-api refuses what it won't run before it
      // reaches for this store, and a refused boot touches neither.
      opening.stores ??= openStoresTogether(
        () => openReactorStore(reactorPgliteDir),
        () => openReadStore(dir),
      );
      opening.stores.failed.catch(storeFailed);
      return opening.stores.readModel;
    };
  }

  const startingApi = initializeAndStartAPI(
    initializeClient,
    {
      port: requestedPort,
      dbPath: readModelPath,
      pgliteFactory,
      https: options.https,
      packageLoaders: packageLoaders.length > 0 ? packageLoaders : undefined,
      packages: packages,
      indexes,
      modelsOnlyPackages,
      devProject: dev ? basePath : undefined,
      processorConfig: options.processorConfig,
      ...(renown ? { hostSigner: renown.signer } : {}),
      sync: {
        jwtHandler: syncJwtHandler,
        ...(syncSession ? { session: syncSession } : {}),
      },
      configFile: configPath,
      server: {
        basePath: config.server.basePath,
        gatewayAdapter: config.server.gatewayAdapter,
        publicUrl: config.server.publicUrl,
        audienceUrl: config.server.audienceUrl,
        publicUrlAliases: config.server.publicUrlAliases,
        host: config.server.host,
      },
      auth: {
        ...authSectionOf(config.auth),
        stateDir: authStateDirOf(config),
      },
      attachments: { storage: config.attachments.storage },
      mcp: options.mcp ?? true,
      inspection:
        options.inspection === false
          ? false
          : { throttle: inspectionThrottle, admin: config.inspection.admin },
      logger: apiLogger,
      reportError,
      enableDocumentModelSubgraphs: options.enableDocumentModelSubgraphs,
      hostValidation: options.hostValidation,
      // The final update before readiness picks up everything added until then.
      hostRefreshesSupergraph: true,
      // Already resolved for this reactor's own identity; reuse it so a
      // RENOWN_SOURCE still set is reported once, not once per resolution.
      renown: renownConfig,
      inProcessRenown: () => inProcessRenown,
    },
    "switchboard",
  );
  // A store that can't open ends the boot now, with its own error, rather
  // than as a closed store's error once something reaches for the other one.
  const api = await Promise.race([startingApi, storesFailed]);
  apiRef.current = api;
  const serverPort = api.port;

  // A switchboard serving the renown read model (a loaded package's) is
  // Renown: credential checks ask that read model in process.
  const { graphqlManager: manager } = api;
  if (manager.getSubgraphByName(RENOWN_READ_MODEL_SUBGRAPH)) {
    // Credentials are checked from the first request, before the router update
    // that readiness waits for: the read model gets its handler now.
    if (!manager.hasSubgraphHandler(RENOWN_READ_MODEL_SUBGRAPH)) {
      await manager.updateRouter(true);
    }
    if (!manager.hasSubgraphHandler(RENOWN_READ_MODEL_SUBGRAPH)) {
      throw new Error(
        `A loaded package registers the "${RENOWN_READ_MODEL_SUBGRAPH}" subgraph, but it has no handler: credentials cannot be checked against it.`,
      );
    }
    const request: SwitchboardRequestFn = async (query, variables) => {
      try {
        return await manager.executeSubgraphQuery(
          RENOWN_READ_MODEL_SUBGRAPH,
          query,
          variables,
        );
      } catch (error) {
        logger.error("Renown read model query failed: @error", error);
        throw error;
      }
    };
    settleInProcessRenown(request);
    logger.info(
      "This switchboard serves the renown read model: credentials are checked " +
        "against it in process",
    );
  } else {
    settleInProcessRenown(undefined);
  }

  // R2.3: the attachments plugin owns the route mount + service creation at
  // onHttpMounting.
  pluginHost.ctx.api = api;
  pluginHost.ctx.serverPort = serverPort;
  await pluginHost.observe("onHttpMounting");
  const attachmentService = pluginHost.ctx.attachmentService as
    | ReturnType<typeof createRemoteAttachmentService>
    | undefined;

  if (process.env.SENTRY_DSN) {
    // Register Sentry error handler after all routes are established.
    // The adapter calls the framework-specific Sentry setup internally.
    api.httpAdapter.setupSentryErrorHandler(await import("@sentry/node"));
  }

  // The framework wiring takes the halves; `client` (the facade) stays for
  // the consumers that have not moved.
  const { client, read, write, graphqlManager, documentModelRegistry } = api;

  const lateSubgraphs: Promise<unknown>[] = [];
  pluginHost.ctx.client = client;
  pluginHost.ctx.read = read;
  pluginHost.ctx.write = write;
  pluginHost.ctx.graphqlManager = graphqlManager;
  pluginHost.ctx.lateSubgraphs = lateSubgraphs;
  pluginHost.ctx.reactorClientModule = options.reactor ?? ownedReactorModule;
  await pluginHost.observe("onReactorReady");

  // The workflow runtime is a switchboard component: composed from what the
  // api handed back, registered like any other late subgraph. The workflows
  // plugin drives both closures at onSubgraphsRegistering.
  const composeWorkflows = () =>
    composeWorkflowRuntime({
      reactorClient: client,
      clientModule: options.reactor ?? ownedReactorModule,
      relationalDb: api.relationalDb,
      // A Postgres read model outlives the pod; a key file beside it would not.
      secretsKeyFile: readModelPgliteDir === null ? false : undefined,
      // The stable half of the default singleton owner name. Absolute, so
      // two Switchboards in different working directories differ.
      storageId:
        readModelPgliteDir === null
          ? readModelPath
          : path.resolve(readModelPath),
      attachments: createAttachmentClient(api.attachments.service),
      attachmentAccess: api.attachmentAccess,
      // The workflow package's own HTTP namespace: its webhook endpoints live
      // under it, not under the reactor's.
      webhooks: api.httpRoutes.scopeFor(WORKFLOW_PACKAGE_NAME).webhooks,
      http: api.httpRoutes.scopeFor(WORKFLOW_PACKAGE_NAME),
      // The host's option, else the config file's: under uniform runners the
      // plugins own the workflows switch and the classic config read is skipped.
      oauthApps:
        options.workflows?.oauthApps ??
        readConfigOAuthApps(resolveConfigPath(options.configFile), logger),
      authorizationService: api.authorizationService,
      // The manager that serves this reactor's subgraphs: a piece's index read
      // runs through it in process, as the run's user.
      indexQueries: api.graphqlManager,
      // A run a host session published acts as that session: no admin's.
      ...(api.hostSessionOfKey
        ? { hostSessionOfKey: api.hostSessionOfKey }
        : {}),
      // The manager that already loads this reactor's packages: the project it
      // runs in is one of them, so its own pieces arrive with the rest.
      pieces: api.packageManager,
      pieceRegistryUrl: registryUrl,
      models: workerModels,
      // The piece pool leaves the reactor's threads their share of the cores.
      reactorThreads:
        (workerPool?.numWorkers ?? 0) + (projectionWorker ? 1 : 0),
      logger: logger.child(["workflow-runtime"]),
      exclusiveJournal: readModelPgliteDir !== null,
      onSingletonLost: workflowSingletonLossHandler(logger),
      // The providers observability.mts registered before this module loaded.
      telemetry: {
        tracer: trace.getTracer(WORKFLOW_TELEMETRY_SCOPE),
        meter: metrics.getMeter(WORKFLOW_TELEMETRY_SCOPE),
      },
    });
  const registerWorkflowSubgraph = (composed: ComposedWorkflowRuntime) => {
    const WorkflowRuntimeSubgraph = composed.subgraph;
    const workflowSubgraph = new WorkflowRuntimeSubgraph({
      readClient: read,
      http: graphqlManager.scopeForPackage(WORKFLOW_PACKAGE_NAME),
      relationalDb: api.relationalDb,
      analyticsStore: undefined as never,
      graphqlManager,
      syncManager: api.syncManager,
      authorizationService: graphqlManager.getAuthorizationService(),
      path: graphqlManager.getBasePath(),
      attachments: api.attachmentClientProvider,
    });
    return graphqlManager
      .registerSubgraphInstance(workflowSubgraph, "graphql", false)
      .catch((error: unknown) => {
        reportFailure(
          reporting,
          error,
          "Failed to register workflow-runtime subgraph: @error",
        );
      });
  };

  // Plugins register their subgraphs here (push into lateSubgraphs, or mount
  // directly like privacy). A failure stops what already started, aborts the
  // partial boot and rethrows.
  pluginHost.ctx.workflowsOrchestration = {
    enabled: options.workflows?.enabled === true,
    composeWorkflows,
    registerWorkflowSubgraph,
    updateRouter: () => graphqlManager.updateRouter(true),
    reportMountFailure: (error: unknown) =>
      reportFailure(
        reporting,
        error,
        "Mounting the late workflow-runtime subgraph failed: @error",
      ),
    setWorkflowsFact: () => api.inspection?.facts.setWorkflows(true),
  };
  try {
    await pluginHost.observe("onSubgraphsRegistering");
  } catch (error) {
    await (
      pluginHost.ctx.workflowsRetry as WorkflowSingletonRetry | undefined
    )?.stop();
    await (
      pluginHost.ctx.workflows as ComposedWorkflowRuntime | undefined
    )?.stop();
    // Privacy starts ahead of workflows here, so a workflows failure finds
    // it running.
    await (pluginHost.ctx.privacy as RunningPrivacy | undefined)?.stop();
    throw error;
  }

  // Ahead of the api: the runtime's store lives in the read-model database
  // that dispose closes, and its children outlive the reactor otherwise.
  // Memoized: the reactor's shutdown hook and a caller can both reach it.
  const stopCatchUpLoad = ownedReactorModule
    ? feedCatchUpPriority(catchUpPriority, api.httpServer)
    : () => {};
  const stopTimingLog = startOwnedTimingLog(
    ownedReactorModule?.reactorModule,
    processorTiming,
    config.protocol.processorTimingLogMs,
    reactorLogger,
  );
  if (ownedReactorModule?.reactorModule && config.telemetry.memory.enabled) {
    memoryTelemetry.start();
  }
  const disposeServer = async () => {
    try {
      await api.dispose();
    } finally {
      await closeVite();
    }
  };
  let apiDrained: Promise<void> | undefined;
  const drainApi = () =>
    (apiDrained ??= (async () => {
      stopCatchUpLoad();
      stopTimingLog();
      memoryTelemetry.stop();
      try {
        await pluginHost.observe("onShutdown");
      } finally {
        await disposeServer();
      }
    })());
  apiRef.current = { dispose: drainApi };
  // An owned reactor's shutdown drains the api through the hook above, in the
  // signal path's order: kill, hooks, database. A caller's reactor is the
  // caller's to stop, so only the api is drained.
  const ownedReactor = ownedReactorModule?.reactorModule;
  const shutdown = ownedReactor ? () => ownedReactor.shutdown() : drainApi;

  // Wire up dynamic package management if HTTP loader is configured
  if (httpLoader) {
    const packageManagementService = new PackageManagementService({
      defaultRegistryUrl: registryUrl,
      httpLoader,
      documentModelRegistry,
      packageManager: api.packageManager,
    });

    packageManagementService.setOnModelsChanged(() => {
      graphqlManager
        .regenerateDocumentModelSubgraphs()
        .catch((error: unknown) => {
          reportFailure(
            reporting,
            error,
            "Failed to regenerate document model subgraphs: @error",
          );
        });
    });

    const packagesSubgraph = new PackagesSubgraph({
      relationalDb: undefined as never,
      analyticsStore: undefined as never,
      readClient: read,
      graphqlManager,
      syncManager: api.syncManager,
      path: graphqlManager.getBasePath(),
      authorizationService: graphqlManager.getAuthorizationService(),
      packageManagementService,
      http: graphqlManager.scopeForPackage("@powerhousedao/switchboard"),
      attachments: api.attachmentClientProvider,
    });

    lateSubgraphs.push(
      graphqlManager
        .registerSubgraphInstance(packagesSubgraph, "graphql", false)
        .catch((error: unknown) => {
          reportFailure(
            reporting,
            error,
            "Failed to register packages subgraph: @error",
          );
        }),
    );
  }

  if (driveNodeView) {
    graphqlManager.setAdditionalContextFields({
      readModel: driveNodeView,
    });

    const authorizationService = graphqlManager.getAuthorizationService();
    const reactorDriveSubgraph = {
      name: REACTOR_DRIVE_SUBGRAPH_NAME,
      path: graphqlManager.getBasePath(),
      resolvers: createReactorDriveResolvers({
        reactorClient: client,
        readModel: driveNodeView,
        hostCanRead: (documentId, address) =>
          authorizationService.canRead(
            documentId as CanonicalDocumentId,
            address,
          ),
      }),
      typeDefs: reactorDriveSubgraphTypeDefs,
      readClient: read,
      relationalDb: undefined as never,
    };

    lateSubgraphs.push(
      graphqlManager
        .registerSubgraphInstance(reactorDriveSubgraph, "graphql", false)
        .catch((error: unknown) => {
          reportFailure(
            reporting,
            error,
            "Failed to register reactor-drive subgraph: @error",
          );
        }),
    );
  }

  // Create default drive if provided
  if (options.drive) {
    if (!renown) {
      throw new Error("Cannot create default drive without Renown identity");
    }

    defaultDriveUrl = await ensureDrive(
      client,
      options.drive,
      serverPort,
      logger,
    );
  }

  // Ready once this server serves its own drives. Remote drives stay out: they
  // replicate from another server, which may be down.
  void runDetached(
    "Marking the API ready",
    async () => {
      await Promise.allSettled(lateSubgraphs);
      try {
        await graphqlManager.updateRouter(true);
      } catch (error) {
        reportFailure(
          reporting,
          error,
          "Final router update before readiness failed: @error",
        );
      }
      try {
        await options.readyAfter;
      } catch (error) {
        reportFailure(
          reporting,
          error,
          "Not ready: the drives seeded after start failed: @error",
        );
        return;
      }
      api.readiness.markReady();
    },
    reporting,
  );

  // add vite middleware after express app is initialized if applicable
  if (vite) {
    api.httpAdapter.mountRawMiddleware(vite.middlewares);
  }

  // Connect to remote drives AFTER packages are loaded. A remote is named
  // remote-drive-<driveId>, and one already syncing the drive with that peer
  // (rehydrated from the store) is kept, so a restart adds nothing. The ones
  // earlier boots added under a fresh name went before the reactor started.
  if (remoteDrives.length > 0) {
    const { syncManager } = api;
    const syncInspector = (options.reactor ?? ownedReactorModule)?.reactorModule
      ?.syncModule?.syncInspector;
    for (const remoteDriveUrl of remoteDrives) {
      let driveId: string | undefined;

      try {
        const parsed = parseDriveUrl(remoteDriveUrl);
        driveId = parsed.driveId;
        const { remote, added } = await attachRemoteDrive(
          syncManager,
          syncInspector,
          driveId,
          parsed.graphqlEndpoint,
        );
        if (!added) {
          logger.debug(
            "Remote drive already added: @remoteDriveUrl",
            remoteDriveUrl,
          );
        } else if (remote.state === "error" || remote.state === "refused") {
          logger.warn(
            "Remote drive @remoteDriveUrl added as @name, but it is @state: @error",
            remoteDriveUrl,
            remote.name,
            remote.state,
            remote.error,
          );
        } else {
          logger.info(
            "Remote drive @remoteDriveUrl added as @name",
            remoteDriveUrl,
            remote.name,
          );
        }
      } catch (error) {
        if (
          error instanceof Error &&
          error.message.includes("already exists")
        ) {
          logger.debug(
            "Remote drive already added: @remoteDriveUrl",
            remoteDriveUrl,
          );
          driveId = remoteDriveUrl.split("/").pop();
        } else {
          logger.error(
            "Failed to connect to remote drive @remoteDriveUrl: @error",
            remoteDriveUrl,
            error,
          );
        }
      } finally {
        // Construct local URL once in finally block
        if (!defaultDriveUrl && driveId) {
          const protocol = options.https ? "https" : "http";
          defaultDriveUrl = `${protocol}://localhost:${serverPort}/d/${driveId}`;
        }
      }
    }
  }

  // Drives exist (default created, remotes attached) — the barrier after the
  // future core drive seeding (R2 step 2 replaces the two blocks above).
  await pluginHost.observe("onDrivesReady");

  return {
    defaultDriveUrl,
    api,
    reactor: client,
    attachmentService,
    attachmentReferenceProjection: api.attachmentReferenceProjection,
    // Read live: losing the singleton turns it unavailable.
    get workflowTriggers() {
      return (pluginHost.ctx.workflows as ComposedWorkflowRuntime | undefined)
        ?.triggers;
    },
    workflowsEnabled,
    modelManifest: () => workerModels?.modelManifest() ?? [],
    privacy: (() => {
      const running = pluginHost.ctx.privacy as RunningPrivacy | undefined;
      return running ? { erasure: running.erasure } : undefined;
    })(),
    mcpEnabled: options.mcp !== false,
    inspectionEnabled: options.inspection !== false,
    inspector: api.inspection?.inspector,
    renown,
    port: serverPort,
    shutdown,
  };
}

/**
 * Boot the switchboard HTTP/GraphQL/MCP stack on top of a reactor.
 *
 * If `options.reactor` is provided, the switchboard reuses it instead of
 * building its own — the caller then owns the reactor's lifecycle and is
 * responsible for invoking `SwitchboardReactor.shutdown()` from their own
 * teardown / SIGINT path. The switchboard will not reach into the caller's
 * reactor; killing the reactor alone leaves the api/GraphQL/MCP resources
 * dangling until the process exits.
 *
 * When `options.reactor` is omitted, the switchboard builds and owns the
 * reactor. `shutdown()` on the returned handle then runs the reactor
 * module's `shutdown()`: `kill()`, the `withShutdownHook` chain that drains
 * the api (HTTP server, GraphQL, MCP, attachments, read-model db), then the
 * reactor database. It does not exit the process. It is the same memoized
 * teardown the SIGINT/SIGTERM handlers (`withSignalHandlers`) run, so calling
 * it twice, or receiving a signal around it, tears down once.
 */
export const startSwitchboard = async (
  input: SwitchboardConfigInput = {},
  deps: SwitchboardDeps = {},
): Promise<SwitchboardReactor> => {
  assertConfigShape(input);
  if (deps.reactor && deps.indexPolicy) {
    throw new Error(
      "Configure indexPolicy on the supplied reactor before starting Switchboard.",
    );
  }
  const configPath = resolveConfigPath(input.configFile);
  const fileConfig = getConfig(configPath);
  // The file's auth lies under the env and the caller, as under the env vars.
  const config = switchboardConfigSchema.parse(
    mergeSwitchboardConfig(
      {
        auth: {
          enabled: fileConfig.auth?.enabled,
          admins: fileConfig.auth?.admins,
        },
      },
      input,
    ),
  );
  const logger = deps.logger ?? defaultLogger;
  if (disableWasmWrapperTiering()) {
    logger.info("Wasm wrapper tier-up off on Node 24 (nodejs/node#66366)");
  }
  // Here as well as in index.mts, so a host embedding the server is profiled.
  if (process.env.PYROSCOPE_SERVER_ADDRESS) {
    await initProfilerFromEnv(process.env).catch((error: unknown) =>
      logger.error("Error starting profiler: @error", error),
    );
  }
  const serverPort = await resolveServerPort(
    config.server.port,
    config.server.strictPort,
    logger,
    config.server.host,
  );

  const options = serverOptionsOf(config, deps);
  // CLASSIC resolution of the carved subsystems' switches, for the default
  // composition, which lists the plugins these turn on (initServer). Under a
  // declared composition (`deps.pluginComposition`) the plugins own them
  // (presence is activation): an ABSENT plugin can actually deactivate its
  // subsystem (initServer normalizes unset values to off after
  // transformServerOptions). An explicit config value always wins on every
  // path. The inspection switch is a core capability (not carved).
  if (options.pluginComposition === undefined) {
    options.mcp = config.features.mcp ?? true;
    options.workflows = { enabled: config.features.workflows ?? false };
  }
  const workflowsNotice = configFileWorkflowsNotice({
    declaredComposition: options.pluginComposition !== undefined,
    workflows: config.features.workflows,
    configFileEnabled: fileConfig.workflows?.enabled,
  });
  if (workflowsNotice) logger.warn(workflowsNotice);
  // This switchboard's own identity authenticates against the same Renown
  // instance it verifies incoming credentials against, unless told otherwise.
  const renownConfig = resolveRenownConfig(
    renownLayers(fileConfig.auth?.renown, config.auth.renown),
    {},
    logger,
  );
  const userDataDir = config.storage.userDataDir;
  options.identity = {
    ...options.identity,
    baseUrl: options.identity?.baseUrl ?? renownConfig.url,
    // Under a relocated .ph tree the identity lives in the user's .ph tree
    // with the stores, never in the install dir. Unset: unchanged — renown's
    // own `<cwd>/.ph/.keypair.json` default applies. No Renown user file is
    // read (initRenown warns of one left from before 6.4).
    keypairPath:
      options.identity?.keypairPath ??
      (userDataDir
        ? path.join(
            resolvePhDir(undefined, { PH_USER_DATA_DIR: userDataDir }),
            ".keypair.json",
          )
        : undefined),
  };

  logger.info(
    "Feature flags: @flags",
    JSON.stringify(
      {
        DOCUMENT_MODEL_SUBGRAPHS_ENABLED: options.enableDocumentModelSubgraphs,
        MCP_ENABLED: options.mcp,
        INSPECTION_ENABLED: options.inspection,
        PH_PGLITE_WORKERS: options.pgliteWorkers,
        PH_WORKFLOWS_ENABLED: options.workflows?.enabled,
      },
      null,
      2,
    ),
  );

  // Initialize Renown if identity options are provided or keypair exists
  let renown: IRenown | null = null;
  try {
    renown = await initRenown({ ...options.identity, userDataDir });
  } catch (e) {
    logger.warn("Failed to initialize ConnectCrypto: @error", e);
    if (options.identity.requireExisting) {
      throw new Error(
        'Identity required but failed to initialize. Run "ph login" first.',
        { cause: e },
      );
    }
  }

  const reportError =
    deps.reportError ??
    ((error: unknown) => {
      void captureInSentry(error);
    });
  const opening: OpeningSwitchboard = {};
  try {
    return await initServer(
      serverPort,
      options,
      config,
      renown,
      renownConfig,
      reportError,
      opening,
      deps,
    );
  } catch (e) {
    await opening.abort?.();
    await opening.stores?.close();
    await captureInSentry(e);
    if (StoredDocumentsRefusedError.isError(e)) {
      logger.error(e.message);
    } else {
      logger.error("App crashed: @error", e);
    }
    throw e;
  }
};

// Parsing strips unknown keys, so a caller still passing the old options would boot on defaults.
function assertConfigShape(input: SwitchboardConfigInput): void {
  const unknown = Object.keys(input).filter(
    (key) => !(key in switchboardConfigSchema.shape),
  );
  if (unknown.length > 0) {
    throw new Error(
      `startSwitchboard(config, deps) got unknown config keys: ${unknown.join(", ")}. ` +
        "It takes the @powerhousedao/switchboard/config shape; runtime objects go in deps.",
    );
  }
}

/** The options view plugins transform, from the config and deps. */
function serverOptionsOf(
  config: SwitchboardConfig,
  deps: SwitchboardDeps,
): StartServerOptions {
  const { executor, projection } = config.workers;
  return {
    reactor: deps.reactor,
    fatalErrorShutdown: deps.fatalErrorShutdown,
    signalHandlers: deps.signalHandlers,
    readyAfter: deps.readyAfter,
    pluginComposition: deps.pluginComposition,
    logger: deps.logger,
    syncJwtHandler: deps.syncJwtHandler,
    syncRefusalHandler: deps.syncRefusalHandler,
    registryUrl: config.packages.registryUrl,
    configFile: config.configFile,
    port: config.server.port,
    strictPort: config.server.strictPort,
    dev: config.server.dev,
    dbPath: config.storage.readModel.url,
    drive: config.drive as StartServerOptions["drive"],
    packages: [...config.packages.list],
    modelsOnlyPackages: [...config.packages.modelsOnly],
    remoteDrives: [...config.remoteDrives],
    https: config.server.https,
    identity: config.identity,
    attachmentServiceUrl: config.attachments.serviceUrl,
    mcp: config.features.mcp,
    inspection: config.inspection.enabled,
    pgliteWorkers: config.storage.pglite.workers,
    workflows:
      config.features.workflows === undefined
        ? undefined
        : { enabled: config.features.workflows },
    privacy: {
      enabled: config.features.privacy.enabled,
      deploymentSecret: config.features.privacy.deploymentSecret,
      intervalMs: config.features.privacy.intervalMs,
      deadlineMs: config.features.privacy.deadlineMs,
      markerGraceMs: config.features.privacy.markerGraceMs,
      purgeTimeoutMs: config.features.privacy.purgeTimeoutMs,
      signer: deps.privacySigner,
    },
    processorConfig: config.processorConfig,
    disableLocalPackages: config.packages.disableLocal,
    enableDocumentModelSubgraphs: config.features.documentModelSubgraphs,
    dynamicModelLoading: config.packages.dynamic,
    hostValidation: config.packages.hostValidation,
    migratePglite: config.storage.migratePglite,
    forcePgVersion: config.storage.forcePgVersion,
    workerPool: {
      numWorkers: executor.count,
      dbPoolSizePerWorker: executor.poolSize,
      acquireTimeoutMs: executor.acquireTimeoutMs,
    },
    projectionWorker: {
      enabled: projection.enabled,
      dbPoolSize: projection.poolSize,
    },
    unsupportedStoredDocuments: config.protocol.unsupportedStoredDocuments,
  };
}

/** reactor-api's auth section; renown is resolved here, not there. */
function authSectionOf(auth: SwitchboardConfig["auth"]) {
  const { renown: _renown, ...section } = auth;
  return section;
}

export {
  applySwitchboardReactorDefaults,
  type SwitchboardReactorDefaultsOptions,
} from "./builder-defaults.mjs";
export * from "./types.js";
export {
  StoredDocumentsRefusedError,
  resolveUnsupportedStoredDocuments,
} from "./unsupported-stored-documents.mjs";

if (import.meta.main) {
  const config = switchboardConfigFromEnv(process.env);
  initSwitchboardProcess(config);
  await startSwitchboard(config, { fatalErrorShutdown: true });
}

/** Off in config, no timers or observers exist; a lever can still start it. */
function createMemoryTelemetry(
  config: SwitchboardConfig,
  logger: ILogger,
): MemoryTelemetry {
  const { memory, dir, heapSnapshotDir } = config.telemetry;
  const directory = dir ?? telemetryDir();
  return new MemoryTelemetry({
    sampler: new NodeMemorySampler(),
    config: {
      enabled: memory.enabled,
      intervalMs: memory.intervalMs,
      outputs: memory.outputs,
      filePath: memory.file.path,
      fileMaxMb: memory.file.maxMb,
      fileKeep: memory.file.keep,
      ringSize: memory.ringSize,
      consoleIntervalMs: memory.consoleIntervalMs,
      workers: memory.workers,
      windowMin: memory.windowMin,
    },
    fileSink: (settings) =>
      memoryFileSink(settings, { dir: directory, logger }),
    heapSnapshot: createHeapSnapshotWriter({
      dir: heapSnapshotDir ?? directory,
    }),
    logger,
  });
}

/** For a host with no ph-cli display: the slowest processors, through the log. */
function startOwnedTimingLog(
  module: InProcessReactorModule | undefined,
  settings: ProcessorTimingSettings,
  intervalMs: number,
  logger: ILogger,
): () => void {
  if (!module || intervalMs <= 0) return () => {};
  return startProcessorTimingLog({
    intervalMs,
    read: () =>
      computeProcessorTiming(
        module.processorManager.getAll(),
        module.catchUp.status(),
        settings.level,
        settings.windowMs,
      ),
    log: (line) => logger.info("@Line", line),
  });
}

/**
 * Feeds the priority this server's request load and main-thread event-loop
 * delay, and ticks its controller every second. Returns the stop.
 */
function feedCatchUpPriority(
  priority: CatchUpPriority,
  server: http.Server,
): () => void {
  const recorder = new RequestLoadRecorder({
    eventLoopDelay: new NodeEventLoopDelay(),
  });
  recorder.attach(server);
  priority.setLoadSource(recorder);
  const stopTicking = priority.startTicking();
  return () => {
    stopTicking();
    priority.setLoadSource(undefined);
    recorder.stop();
  };
}
