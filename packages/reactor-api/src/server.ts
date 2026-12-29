import type { PGlite } from "@electric-sql/pglite";
import type { IAnalyticsStore } from "@powerhousedao/analytics-engine-core";
import { PostgresAnalyticsStore } from "@powerhousedao/analytics-engine-pg";
import { getConfig } from "@powerhousedao/config/node";
import type {
  IDocumentModelRegistry,
  IDriveClient,
  IDriveNodeSource,
  IInspectableAttachmentStore,
  InspectorAttachmentInfo,
  IReadModel,
  IReactorClient,
  IReactorReadClient,
  IReactorWriteClient,
  InProcessReactorModule,
  IProcessorManager as IReactorProcessorManager,
  ISyncManager,
  InProcessReactorClientModule,
  ProcessorRecord as ReactorProcessorRecord,
} from "@powerhousedao/reactor";
import type { JwtHandler, SyncScopeGate } from "@powerhousedao/reactor";
import {
  AttachmentBuilder,
  AttachmentReferenceIndexBuilder,
} from "@powerhousedao/reactor-attachments";
import type {
  AttachmentBuildResult,
  AttachmentDatabase,
  AttachmentReferenceIndexBuildResult,
  IAttachmentReferenceWriter,
} from "@powerhousedao/reactor-attachments";
import { createAttachmentClient } from "@powerhousedao/reactor-attachments/client";
import { setupMcpServer } from "@powerhousedao/reactor-mcp";
import type {
  DocumentModelModule,
  UpgradeManifest,
} from "@powerhousedao/shared/document-model";
import type { Kysely } from "kysely";
import { existsSync } from "node:fs";
import { mkdir } from "node:fs/promises";
import type http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import type { Pool } from "pg";
import { WebSocketServer } from "ws";
import { createReactorHostModuleBase } from "@powerhousedao/reactor";
import type { ProcessorHostInfo } from "@powerhousedao/shared/processors";
import {
  createRelationalDb,
  type IRelationalDb,
  type ProcessorApp,
  type ProcessorFactory,
} from "@powerhousedao/shared/processors";
import { childLogger, type ILogger } from "document-model";
import type {
  ReactorApiAccessConfig,
  ReactorApiConfig,
  ReactorApiHostSessionsConfig,
} from "./api-config.js";
import { coreSubgraphClasses } from "./config.js";
import { createStartupAttachmentBackend } from "./attachment-backend.js";
import {
  AttachmentAccessService,
  type AttachmentReferenceProjectionCapability,
  type IAttachmentAccessService,
} from "./services/attachment-access.service.js";
import {
  AttachmentClientProvider,
  type IAttachmentClientProvider,
} from "./services/authorized-attachment.service.js";
import { createCanonicalDocumentIdResolver } from "./services/canonical-document-id.js";
import {
  createCredentialVerifier,
  type CredentialVerifier as HostCredentialVerifier,
  type SwitchboardRequestFn,
} from "@renown/sdk/node";
import { DEFAULT_RENOWN_URL } from "@powerhousedao/shared/constants";
import { hostSessionOfKey } from "@powerhousedao/shared/clis/host-sessions";
import { mountCredentialRoutes } from "./http/credential-routes.js";
import {
  assertPublicUrlAliases,
  AUDIENCE_URL_WITHOUT_PUBLIC_URL,
  AUDIENCE_WITHOUT_PUBLIC_URL,
  bindsBeyondLoopback,
  issuerOf,
  mcpResourceMetadataUrl,
  mountOAuthMetadata,
} from "./http/oauth-metadata.js";
import { mountOAuthRoutes } from "./http/oauth-routes.js";
import { runAsCaller } from "./services/host-session-scope.js";
import {
  CredentialRefresh,
  DEFAULT_CREDENTIAL_REFRESH_INTERVAL_MS,
} from "./services/credential-refresh.js";
import { HostSessions } from "./services/host-sessions.js";
import {
  identityKeyBesideLogin,
  OperatorSet,
  parseOperatorSource,
} from "./services/operator-set.js";
import {
  createAuthFetchMiddleware,
  type AuthFetchMiddleware,
} from "./graphql/gateway/auth-middleware.js";
import {
  createGatewayAdapter,
  createHttpAdapter,
  type GatewayAdapterType,
} from "./graphql/gateway/factory.js";
import {
  createRequireAuthFetchMiddleware,
  type RequireAuthFetchMiddleware,
} from "./graphql/gateway/require-auth-middleware.js";
import type { DriveStore } from "./graphql/gateway/drive-ownership-cache.js";
import type { IHttpAdapter, TlsOptions } from "./graphql/gateway/types.js";
import {
  GraphQLManager,
  type GraphQLManagerOptions,
} from "./graphql/graphql-manager.js";
import {
  createRequestCallerSigner,
  runCallerWrites,
  type DelegatedSignerResolver,
} from "./graphql/request-clients.js";
import {
  CORE_PACKAGE_NAME,
  HttpRouteService,
  RelationalWebhookStore,
  WEBHOOK_SEGMENT,
  WebhookService,
  type PublicOrigin,
} from "./http/index.js";
import {
  decodeExplorerUrlState,
  renderGraphqlPlayground,
} from "./graphql/playground.js";
import {
  createReactorInspectionSource,
  type IReactorInspectionSource,
  type ReactorInspectionOptions,
} from "./graphql/inspection/index.js";
import type { RemoteSyncSource, SubgraphClass } from "./graphql/types.js";
import { runMigrations } from "./migrations/index.js";
import { ImportPackageLoader } from "./packages/import-loader.js";
import { setupEventListeners } from "./packages/package-listeners.js";
import { PackageManager } from "./packages/package-manager.js";
import type { ScalarRegistry } from "./utils/scalar-types.js";
import {
  AuthService,
  type User,
  type CredentialVerifier,
} from "./services/auth.service.js";
import {
  createVetraAccessGate,
  type AccessGate,
} from "./services/access-gate.js";
import type {
  AuthorizationConfig,
  IAuthorizationService,
} from "./services/authorization.service.js";
import {
  AuthorizationPolicy,
  createAuthorizationService,
} from "./services/authorization.service.js";
import { DocumentPermissionService } from "./services/document-permission.service.js";
import {
  ReadableDocumentsProjection,
  type ReadableDocumentsLike,
} from "./services/readable-documents.js";
import {
  DEFAULT_PERMISSION_CACHE_OPTIONS,
  DEFAULT_PERMISSION_CACHE_TTL_MS,
} from "./services/permission-cache.js";
import { createGetParentIdsFn } from "./services/get-parent-ids.js";
import {
  createMcpRequestAuthorizer,
  mcpCallerContext,
  type McpRequestAuthorizerOptions,
} from "./services/mcp-request-authorizer.js";
import { buildSyncServingGate } from "./services/sync-serving-gate.js";
import type { SyncSessionHandle } from "./services/sync-session.js";
import {
  resolveRenownConfig,
  type RenownConfig,
  type ResolvedRenownConfig,
} from "./services/renown-config.js";
import type {
  API,
  IPackageLoader,
  IProcessorHostModule,
  Processor,
  ProcessorFactoryBuilder,
  ReadinessGate,
} from "./types.js";
import {
  getDbClient,
  initAnalyticsStoreSql,
  isPostgresConnectionString,
  type DocumentPermissionDatabase,
  type PgliteFactory,
} from "./utils/db.js";
import type { ReportError } from "./utils/detached.js";
import type { PGliteLike } from "./pglite/pglite-like.js";
import {
  openCurrentPgliteForVerify,
  preparePgliteDataDir,
} from "./pglite/pglite-node.js";

const defaultLogger = childLogger(["reactor-api", "server"]);

type Options = {
  port?: number;
  dbPath: string | undefined;
  client?: PGlite | typeof Pool | undefined;
  /**
   * Factory for the PGLite instance backing the read-model store. When set,
   * `getDbClient` uses it instead of constructing `new PGlite(dbPath)`. Used
   * by Switchboard to keep a legacy-version data dir readable while running
   * the newer Switchboard binary.
   */
  pgliteFactory?: PgliteFactory;
  configFile?: string;
  packages?: string[];
  /** Packages loaded for their models alone; see `IPackageManagerOptions.modelsOnly`. */
  modelsOnlyPackages?: string[];
  /** The entry of `packages` under development; see `IPackageManagerOptions`. */
  devProject?: string;
  /** Route prefix, gateway and public origin. Env is not read: map it at the
   *  edge with `reactorApiConfigFromEnv`. */
  server?: ReactorApiConfig["server"];
  /** `enabled` and `admins` win over the `configFile`'s. Env is not read. */
  auth?: {
    enabled?: boolean;
    admins?: string[];
    /** Read the bearer and populate `ctx.user` independently of `enabled`.
     *  Defaults to `enabled`. */
    resolveIdentity?: boolean;
    /** Reject anonymous callers with a 401 before any subgraph sees the
     *  request. Off by default. Requires identity resolution to be on —
     *  refused at boot without it. */
    requireAuthenticatedCaller?: boolean;
    /** Mounted paths that stay reachable anonymously while
     *  `requireAuthenticatedCaller` is on, for a flow that runs before
     *  sign-in. Matched against the request's pathname in full, never as a
     *  prefix. Each entry is a hole in the floor: only ever name
     *  a path serving operations that are safe without a caller. */
    requireAuthenticatedCallerExemptPaths?: string[];
    /** Decide an attachment read with the referencing document's own policy
     *  instead of the host permission tables. Off by default. Requires auth
     *  enforcement, which is what supplies the model — refused at boot
     *  without it. */
    attachmentReadsFollowDocumentPolicy?: boolean;
    defaultProtection?: boolean;
    documentPermissions?: { enabled?: boolean; cacheTtlMs?: number };
    skipCredentialVerification?: boolean;
    credentialCacheTtlMs?: number;
    wsRecheckMs?: number;
    /** How often the records in `credentials/` are re-checked at their
     *  Renown in the background (`PH_CREDENTIAL_REFRESH_INTERVAL`): a
     *  minute by default, `0` turns it off, else at least 10 s and at most
     *  24 h (clamped, with a warning). Never a gate: no request waits. */
    credentialRefreshMs?: number;
    /** No longer read (warned when on): no caller becomes the owner; the
     *  operator runs the instance (`operator`), or is in `admins`. */
    ownerClaim?: boolean;
    /** Who operates the instance besides `admins`, as its launcher says
     *  (`PH_OPERATOR`): `os-user`, addresses, or both, comma separated. */
    operator?: string;
    /** No longer read: Renown's answers are always kept, and a credential
     *  this host has no answer for is accepted on its signature while Renown
     *  cannot be reached (see `refuseUnseenOffline`). */
    offlineCredentials?: boolean;
    /** Renown unreachable: refuse a credential this host has no record of and
     *  no answer for, instead of accepting it on its signature. */
    refuseUnseenOffline?: boolean;
    /** The store's `.ph` folder: credential records (`credentials/`), Renown's
     *  answers and the store's pseudonym. Default: the working folder's. */
    stateDir?: string;
    /** `ACCESS=licensed`: admit only admins and holders of a live licence,
     *  as Vetra's gate answers. See {@link assertAccessConfig}. */
    access?: ReactorApiAccessConfig;
    /** Sessions callers delegate to this host (`phs_` tokens): on wherever
     *  the built-in credential check runs, unless `enabled: false`. */
    hostSessions?: ReactorApiHostSessionsConfig;
  };
  /** Renown coordinates the host already resolved, used verbatim instead of
   * resolving the config file's `auth.renown` again (which would warn twice). */
  renown?: ResolvedRenownConfig;
  /** Renown in this process: the host serves the renown read model. Awaited
   * per credential check, so it may be bound after boot. */
  inProcessRenown?: () => Promise<SwitchboardRequestFn | undefined>;
  /** Credential check replacing the built-in one (records, then Renown). */
  verifyCredential?: CredentialVerifier;
  https?:
    | {
        keyPath: string;
        certPath: string;
      }
    | boolean
    | undefined;
  packageLoaders?: IPackageLoader[];
  processors?: Record<string, ProcessorInitializer[]>;
  mcp?: boolean;
  processorConfig?: Map<string, unknown>;
  /** Read live, so a login shows; absent leaves processors without `host`. */
  hostSigner?: { app?: { key: string }; user?: { address: string } };
  /**
   * Outgoing sync. `jwtHandler` is the bearer this host presents to a peer
   * when an operator adds a remote drive (`GET /d/<drive>` before the
   * remote is registered): give the handler the reactor got from
   * `withJwtHandler`, so discovery and the channel sign as one identity.
   * Absent: drive info is read anonymously. `session`: the app key's sync
   * session `jwtHandler` mints from, whose approval an operator asks for
   * (`syncSessionApproval`, `syncSessionStatus`).
   */
  sync?: { jwtHandler?: JwtHandler; session?: SyncSessionHandle };
  /**
   * The signer a request's caller delegated to this host (a host session),
   * from the GraphQL context, or for HTTP `/mcp` from a context of the same
   * shape (`headers`, `user`); its caller writes sign with it. None: this
   * host signs no write for a caller, and refuses one nobody signed.
   */
  delegatedSigner?: DelegatedSignerResolver;
  /**
   * Document permission service instance.
   * When provided, the Auth subgraph is registered and document permission
   * checks are enforced on document operations.
   * If not provided, `auth.documentPermissions.enabled` creates one.
   */
  documentPermissionService?: DocumentPermissionService;
  enableDocumentModelSubgraphs?: boolean;
  /** The host refreshes the supergraph itself, once its last subgraphs are in. */
  hostRefreshesSupergraph?: boolean;
  /**
   * @experimental What admission does with a model host validation reports a
   * finding for: `log` (the default) serves it, `refuse` leaves it out.
   */
  hostValidation?: GraphQLManagerOptions["hostValidation"];
  logger?: ILogger;
  /** Receives failures in background work that is logged and skipped. */
  reportError?: ReportError;
  /**
   * Filesystem path for attachment binary storage.
   * Defaults to a sibling "attachments" directory next to dbPath,
   * or os.tmpdir() for in-memory DB deployments.
   */
  attachmentStoragePath?: string;
  /** Filesystem when unset. */
  attachments?: ReactorApiConfig["attachments"];
  /** Storage health and workflow facts for the inspection subgraph; `false`
   * leaves it unmounted and `api.inspection` undefined. On by default. */
  inspection?: ReactorInspectionOptions | false;
};

type ProcessorInitializer = ProcessorFactoryBuilder;

const DEFAULT_PORT = 4000;

/**
 * Doc-perms require auth: with auth off no `user` is ever resolved, so every
 * authorization check fails closed. Refuse to boot rather than run broken.
 */
export function assertAuthRequiredForDocumentPermissions(
  authEnabled: boolean,
  documentPermissionsRequested: boolean,
): void {
  if (!authEnabled && documentPermissionsRequested) {
    throw new Error(
      "Document permissions require authentication: AUTH_ENABLED is false but " +
        "document permissions were requested (DOCUMENT_PERMISSIONS_ENABLED=true " +
        "or a documentPermissionService was provided). Enable authentication " +
        "(AUTH_ENABLED=true, or auth.enabled in the config file) or disable " +
        "document permissions.",
    );
  }
}

/**
 * `ACCESS` fails closed at boot: an unknown mode, or `licensed` without a
 * usable gate, refuses to start rather than run a host that admits either
 * nobody or everybody. Returns whether the host runs licensed.
 */
export function assertAccessConfig(
  access: ReactorApiAccessConfig | undefined,
  skipCredentialVerification: boolean,
): boolean {
  const mode = access?.mode ?? "open";
  if (mode === "open") return false;
  if (mode === "members") {
    throw new Error(
      "ACCESS=members is not supported; use ACCESS=licensed with Vetra's gate",
    );
  }
  if (mode !== "licensed") {
    throw new Error(
      `ACCESS=${mode} is not supported: use ACCESS=open (the default) or ACCESS=licensed`,
    );
  }
  if (!access?.gateToken || !isGateUrl(access.gateUrl)) {
    throw new Error(
      "ACCESS=licensed needs VETRA_GATE_URL and VETRA_GATE_TOKEN " +
        "(VETRA_GATE_URL must be https, or http on localhost)",
    );
  }
  if (skipCredentialVerification) {
    throw new Error(
      "ACCESS=licensed refuses SKIP_CREDENTIAL_VERIFICATION: a licence " +
        "belongs to a verified address, and skipping the check lets a caller " +
        "claim any address.",
    );
  }
  return true;
}

function isGateUrl(raw: string | undefined): boolean {
  if (!raw) return false;
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    return false;
  }
  if (url.protocol === "https:") return true;
  return (
    url.protocol === "http:" &&
    (url.hostname === "localhost" || url.hostname === "127.0.0.1")
  );
}

/**
 * Refuses SKIP_CREDENTIAL_VERIFICATION at boot outside tests or an explicit
 * opt-in: it removes the only binding between a token's claimed address and its
 * signing key. Fail-closed — unset NODE_ENV counts as production.
 */
export function assertSkipCredentialVerificationAllowed(
  resolvesCallerIdentity: boolean,
  skipCredentialVerification: boolean,
  env: NodeJS.ProcessEnv,
): void {
  if (!resolvesCallerIdentity || !skipCredentialVerification) {
    return;
  }
  const inAutomatedTest = env.VITEST === "true" || env.NODE_ENV === "test";
  const acknowledged =
    env.ALLOW_INSECURE_SKIP_CREDENTIAL_VERIFICATION === "true";
  if (!inAutomatedTest && !acknowledged) {
    throw new Error(
      "SKIP_CREDENTIAL_VERIFICATION is set but refused: it disables the live " +
        "Renown credential check — the only check binding a token's claimed " +
        "address to the key that signed it — so honoring it allows identity " +
        "spoofing, including of admins. It is never safe in production. For " +
        "local or sandbox use, also set " +
        "ALLOW_INSECURE_SKIP_CREDENTIAL_VERIFICATION=true to acknowledge the " +
        "risk; automated test runs (VITEST=true or NODE_ENV=test) are exempt.",
    );
  }
}

/**
 * Requiring an authenticated caller requires identity resolution to exist at
 * all: with neither AUTH_ENABLED nor RESOLVE_CALLER_IDENTITY the middleware
 * never reads a bearer, no `user` is ever resolved, and the
 * require-authenticated-caller middleware would reject every caller —
 * authenticated ones included. Refuse to boot rather than run broken.
 */
export function assertRequireAuthenticatedCallerAllowed(
  requireAuthenticatedCaller: boolean,
  resolvesCallerIdentity: boolean,
  exemptPaths: readonly string[] = [],
): void {
  /**
   * An exemption is only ever a hole in this floor, so configuring one while
   * the floor is off is not a harmless no-op: it reads, to anyone auditing the
   * configuration, as a surface that was deliberately opened — and therefore
   * as a floor that exists. Refuse rather than let the two drift.
   */
  if (!requireAuthenticatedCaller && exemptPaths.length > 0) {
    throw new Error(
      "REQUIRE_AUTHENTICATED_CALLER_EXEMPT_PATHS is set but refused: " +
        "REQUIRE_AUTHENTICATED_CALLER is off, so nothing is being exempted " +
        "from anything and the configuration claims a protection the server " +
        "is not applying. Enable the floor, or drop the exemptions.",
    );
  }

  /**
   * A path that cannot match anything is worse than no path: the operator
   * believes the flow is reachable, and finds out when the first user cannot
   * claim an invitation. `URL.pathname` is always absolute, so an entry that
   * does not start with `/` never matches, whatever the router does.
   */
  const relative = exemptPaths.filter((path) => !path.trim().startsWith("/"));
  if (relative.length > 0) {
    throw new Error(
      `REQUIRE_AUTHENTICATED_CALLER_EXEMPT_PATHS contains ${relative
        .map((path) => `"${path}"`)
        .join(", ")}, which cannot match: an exempt path is compared against ` +
        "the request's pathname and must start with '/' (for example " +
        "'/graphql/public').",
    );
  }

  if (!requireAuthenticatedCaller || resolvesCallerIdentity) {
    return;
  }
  throw new Error(
    "REQUIRE_AUTHENTICATED_CALLER is set but refused: it rejects every " +
      "request without a resolved caller, and with neither AUTH_ENABLED nor " +
      "RESOLVE_CALLER_IDENTITY the server never reads a bearer, so it would " +
      "reject every caller, including authenticated ones. Enable identity " +
      "resolution first (RESOLVE_CALLER_IDENTITY=true or AUTH_ENABLED=true).",
  );
}

/**
 * Deciding an attachment read by the document's policy needs a policy model to
 * decide with, and that is what auth enforcement supplies. Without one there is
 * nothing to consult, so the setting would silently leave the permission tables
 * in charge — configuration that describes a protection the server is not
 * applying, which is worse than no configuration at all. Refuse instead.
 */
export function assertAttachmentPolicyReadsAllowed(
  attachmentReadsFollowDocumentPolicy: boolean,
  hasDecisionModel: boolean,
): void {
  if (!attachmentReadsFollowDocumentPolicy || hasDecisionModel) {
    return;
  }
  throw new Error(
    "ATTACHMENT_READS_FOLLOW_DOCUMENT_POLICY is set but refused: deciding an " +
      "attachment read by the referencing document's policy requires a policy " +
      "model to evaluate, and this composition has none, so the host " +
      "permission tables would keep deciding while the configuration says " +
      "otherwise. Enable auth enforcement first (REACTOR_AUTH_ENFORCEMENT=true).",
  );
}

function createReadinessGate(): ReadinessGate {
  let ready = false;
  return {
    isReady: () => ready,
    markReady: () => {
      ready = true;
    },
  };
}

/**
 * The GraphiQL explorer page's mount prefix. `path.posix.join` normalizes the
 * join with `basePath` — a naive template literal would produce `//explorer`
 * for the default `/` basePath, which express compiles into a route that only
 * matches `//explorer`, leaving `GET /explorer` a 404.
 */
export function getExplorerPrefix(basePath: string): string {
  return path.posix.join(basePath, "explorer");
}

function attachmentInspectionStore(
  attachments: AttachmentBuildResult,
): IInspectableAttachmentStore {
  return {
    getAttachmentInfo: async (): Promise<InspectorAttachmentInfo> => ({
      present: true,
      storeKind: "kysely",
      hasReplicator: false,
      replicatorRunning: false,
      backlogScanned: false,
      refsSeen: 0,
      held: 0,
      bytesHeld: await attachments.store.storageUsed(),
      queued: 0,
      fetching: 0,
      pendingFetches: 0,
      waiting: 0,
      notFound: 0,
      failed: 0,
      lastError: undefined,
    }),
  };
}

function resolveAttachmentStoragePath(options: Options): string {
  if (options.attachmentStoragePath) return options.attachmentStoragePath;
  if (options.dbPath && !options.dbPath.startsWith("postgres")) {
    return path.resolve(options.dbPath, "..", "attachments");
  }
  return path.join(tmpdir(), "reactor-attachments");
}

/**
 * Initializes the database and analytics store. The returned `closers` are
 * idempotent thunks that release the underlying knex pool and PGlite instance
 * (when on-disk PGlite is in use); callers are expected to run them as part
 * of API teardown so PGlite WAL is flushed and the data-dir lock is released.
 */
async function initializeDatabaseAndAnalytics(
  dbPath: string | undefined,
  pgliteFactory: PgliteFactory | undefined,
  logger: ILogger,
): Promise<{
  relationalDb: IRelationalDb;
  analyticsStore: IAnalyticsStore;
  closers: Array<() => Promise<void>>;
}> {
  // getDbClient is synchronous; the on-disk preflight has to run before it.
  if (!pgliteFactory && dbPath && !isPostgresConnectionString(dbPath)) {
    await preparePgliteDataDir(dbPath, {
      openForVerify: openCurrentPgliteForVerify,
      logger,
    });
  }
  const { db, knex, pglite } = getDbClient(dbPath, pgliteFactory);
  const relationalDb = createRelationalDb<unknown>(db);
  const analyticsStore = new PostgresAnalyticsStore({
    knex,
  });

  for (const sql of initAnalyticsStoreSql) {
    await knex.raw(sql);
  }

  return {
    relationalDb,
    analyticsStore,
    closers: makeDbClosers(knex, pglite, logger),
  };
}

/**
 * Builds best-effort closers for a knex/PGlite pair returned by
 * {@link getDbClient}. Order is significant: knex first releases its pool
 * (which is what the application talks to), then PGlite flushes WAL and
 * unlocks the data dir.
 */
function makeDbClosers(
  knexInstance: { destroy: () => Promise<void> },
  pglite: PGliteLike | undefined,
  logger: ILogger,
): Array<() => Promise<void>> {
  const closers: Array<() => Promise<void>> = [() => knexInstance.destroy()];
  if (pglite) {
    closers.push(async () => {
      // An aborted instance (ENOSPC PANIC) is not `closed` and its close() rejects.
      if (pglite.closed) return;
      try {
        await pglite.close();
      } catch (err) {
        logger.warn(`PGlite close failed: ${String(err)}`);
      }
    });
  }
  return closers;
}

type SetupGraphQLManagerOptions = {
  settings: ServerSettings;
  httpAdapter: IHttpAdapter;
  authFetchMiddleware: AuthFetchMiddleware | undefined;
  requireAuthFetchMiddleware: RequireAuthFetchMiddleware | undefined;
  httpServer: http.Server;
  wsServer: WebSocketServer;
  clients: ApiClients;
  relationalDb: IRelationalDb;
  analyticsStore: IAnalyticsStore;
  syncManager: ISyncManager;
  subgraphs: {
    extended: Map<string, SubgraphClass[]>;
    core: SubgraphClass[];
  };
  scalars: ScalarRegistry;
  logger: ILogger;
  authorizationService: IAuthorizationService;
  authService?: AuthService;
  documentPermissionService?: DocumentPermissionService;
  enableDocumentModelSubgraphs?: boolean;
  hostRefreshesSupergraph?: boolean;
  hostValidation?: GraphQLManagerOptions["hostValidation"];
  port?: number;
  reactorDriveClient?: IDriveClient;
  driveNodes?: IDriveNodeSource;
  syncServingGate?: SyncScopeGate;
  readableDocuments?: ReadableDocumentsLike;
  httpRoutes?: HttpRouteService;
  attachments?: IAttachmentClientProvider;
  inspection?: IReactorInspectionSource;
  remoteSync?: RemoteSyncSource;
  driveStore?: DriveStore;
  reportError?: ReportError;
  delegatedSigner?: DelegatedSignerResolver;
};

/**
 * Sets up the subgraph manager and registers subgraphs
 */
async function setupGraphQLManager({
  settings,
  httpAdapter,
  authFetchMiddleware,
  requireAuthFetchMiddleware,
  httpServer,
  wsServer,
  clients,
  relationalDb,
  analyticsStore,
  syncManager,
  subgraphs,
  scalars,
  logger,
  authorizationService,
  authService,
  documentPermissionService,
  enableDocumentModelSubgraphs,
  hostRefreshesSupergraph,
  hostValidation,
  port,
  reactorDriveClient,
  driveNodes,
  syncServingGate,
  readableDocuments,
  httpRoutes,
  attachments,
  inspection,
  remoteSync,
  driveStore,
  reportError,
  delegatedSigner,
}: SetupGraphQLManagerOptions): Promise<GraphQLManager> {
  const graphqlManager = new GraphQLManager({
    wsCredentialRecheckIntervalMs: settings.wsCredentialRecheckIntervalMs,
    path: settings.basePath,
    httpServer,
    wsServer,
    readClient: clients.read,
    writeClient: clients.callerWrite,
    ...(delegatedSigner ? { delegatedSigner } : {}),
    reactorClient: clients.client,
    relationalDb,
    analyticsStore,
    syncManager,
    logger,
    httpAdapter,
    gatewayAdapter: await createGatewayAdapter(settings.gatewayAdapter, logger),
    authService,
    documentPermissionService,
    featureFlags: {
      enableDocumentModelSubgraphs,
    },
    hostValidation,
    port,
    authorizationService,
    reactorDriveClient,
    driveNodes,
    syncServingGate,
    readableDocuments,
    httpRoutes,
    attachments,
    inspection,
    remoteSync,
    driveStore,
    reportError,
  });

  await graphqlManager.init(
    subgraphs.core,
    authFetchMiddleware,
    requireAuthFetchMiddleware,
    scalars,
  );

  // Packages join a supergraph that's already up, so one that won't compose
  // is reported rather than stopping the boot. Composing is the slowest part
  // of a boot, so this happens once, here or in a host with more to add.
  await graphqlManager.applyPackageSubgraphs(
    subgraphs.extended,
    "graphql",
    false,
  );
  if (!hostRefreshesSupergraph) await graphqlManager.updateRouter(true);

  return graphqlManager;
}

/** Where a host keeps its auth files: an explicit dir, else the working one's `.ph`. */
function authStateDir(auth: NonNullable<Options["auth"]>): string {
  return auth.stateDir ?? path.join(process.cwd(), ".ph");
}

function processorHostOf(
  signer: Options["hostSigner"],
  policy: AuthorizationPolicy,
): ProcessorHostInfo | undefined {
  const key = signer?.app?.key;
  if (!signer || !key) return undefined;
  return {
    key,
    get address() {
      return signer.user?.address || null;
    },
    requiresPerson: policy !== AuthorizationPolicy.OPEN,
  };
}

/**
 * Starts the server (HTTP or HTTPS) and attaches WebSocket server
 */
async function startServer(
  httpAdapter: IHttpAdapter,
  port: number,
  httpsOptions: Options["https"],
  logger: ILogger,
  host?: string,
): Promise<{ httpServer: http.Server; wsServer: WebSocketServer }> {
  const tls: TlsOptions | undefined =
    httpsOptions === true
      ? true
      : typeof httpsOptions === "object"
        ? { keyPath: httpsOptions.keyPath, certPath: httpsOptions.certPath }
        : undefined;

  const httpServer = await httpAdapter.listen(port, tls, host);

  const wsServer = new WebSocketServer({
    server: httpServer,
    path: "/graphql/subscriptions",
  });

  logger.info("WebSocket server available at /graphql/subscriptions");

  return { httpServer, wsServer };
}

/** The requested port until the server listens, the bound one after. */
type ListenPort = { current: number };

function boundPortOf(httpServer: http.Server): number {
  const address = httpServer.address();
  if (address === null || typeof address === "string") {
    throw new Error(
      `The HTTP server is not bound to a TCP port: ${String(address)}`,
    );
  }
  return address.port;
}

/** An interval as the boot line says it: `45 s`, `1 minute`, `5 minutes`, `2 hours`. */
function describeInterval(ms: number): string {
  const unit = (count: number, name: string) =>
    `${count} ${name}${count === 1 ? "" : "s"}`;
  if (ms % 3_600_000 === 0) return unit(ms / 3_600_000, "hour");
  if (ms % 60_000 === 0) return unit(ms / 60_000, "minute");
  if (ms % 1_000 === 0) return `${ms / 1_000} s`;
  return `${ms} ms`;
}

/** Per-server settings resolved once from options. */
type ServerSettings = {
  basePath: string;
  gatewayAdapter: GatewayAdapterType;
  wsCredentialRecheckIntervalMs: number | undefined;
};

/**
 * Private helper function that sets up common infrastructure before API initialization.
 * This includes auth configuration, database setup, and package manager initialization.
 */
async function _setupCommonInfrastructure(options: Options): Promise<{
  listenPort: ListenPort;
  httpAdapter: IHttpAdapter;
  authFetchMiddleware: AuthFetchMiddleware | undefined;
  requireAuthFetchMiddleware: RequireAuthFetchMiddleware | undefined;
  authEnabled: boolean;
  authService: AuthService | undefined;
  relationalDb: IRelationalDb;
  analyticsStore: IAnalyticsStore;
  documentPermissionService: DocumentPermissionService | undefined;
  ownDocumentPermissions: OwnDocumentPermissions | null;
  authorizationConfig: AuthorizationConfig;
  attachments: AttachmentBuildResult;
  attachmentReferenceIndex: AttachmentReferenceIndexBuildResult;
  packages: PackageManager;
  dbClosers: Array<() => Promise<void>>;
  readiness: ReadinessGate;
  httpRoutes: HttpRouteService;
  attachmentReadsFollowDocumentPolicy: boolean;
  settings: ServerSettings;
  hostSessions: HostSessions | undefined;
  /** `/mcp`'s challenges, when this host issues host session tokens a session could use. */
  mcpOAuth: McpRequestAuthorizerOptions["oauth"];
}> {
  const port = options.port ?? DEFAULT_PORT;
  const { adapter: httpAdapter } = await createHttpAdapter("express");
  const logger = options.logger ?? defaultLogger;
  const optionAuth = options.auth ?? {};
  const settings: ServerSettings = {
    basePath: options.server?.basePath ?? "/",
    gatewayAdapter: options.server?.gatewayAdapter ?? "stitching",
    wsCredentialRecheckIntervalMs: optionAuth.wsRecheckMs,
  };

  // Setup auth configuration
  // A set option wins over the config file.
  const fileAuth = options.configFile
    ? getConfig(options.configFile).auth
    : undefined;
  const admins = (optionAuth.admins ?? fileAuth?.admins ?? []).map((a) =>
    a.toLowerCase(),
  );
  /**
   * `ACCESS=licensed` implies enforcement: identity is resolved, anonymous
   * callers are refused, and every verified non-admin must hold a licence
   * Vetra's gate confirms. The document policy stays OPEN among admitted
   * callers (DOCUMENT_PERMISSIONS when enabled), never ADMIN_ONLY, which would
   * let a licensee through the gate only to refuse them every document.
   */
  const licensed = assertAccessConfig(
    optionAuth.access,
    optionAuth.skipCredentialVerification ?? false,
  );
  // A host's other names, each an origin: a typo stops the boot.
  assertPublicUrlAliases(options.server?.publicUrlAliases);
  const authEnabled =
    licensed || (optionAuth.enabled ?? fileAuth?.enabled ?? false);
  const configuredRenown: RenownConfig | undefined = fileAuth?.renown;

  /**
   * A bearer is always read: a present one is verified and names the caller,
   * a bad one is refused, whatever the policy. Without one the caller stays
   * anonymous; refusing that is the authenticated-caller floor's.
   * `resolveIdentity` is no longer read.
   */
  const resolveCallerIdentity = true;
  if (optionAuth.resolveIdentity === false) {
    logger.warn(
      "RESOLVE_CALLER_IDENTITY=false is no longer read: a bearer is always verified when one is sent.",
    );
  }
  if (optionAuth.offlineCredentials === true) {
    logger.warn(
      "auth.offlineCredentials is no longer read: Renown's answers are always kept, and an unseen credential is accepted on its signature while Renown cannot be reached unless REFUSE_UNSEEN_CREDENTIALS_OFFLINE is set. Remove the setting.",
    );
  }

  /**
   * Whether the require-authenticated-caller middleware is active: anonymous
   * callers are rejected with a 401 before any subgraph sees the request.
   *
   * Off by default, so nothing changes for existing deployments. This is the
   * enforcement half of the `RESOLVE_CALLER_IDENTITY` split: that one lets a
   * server know who is calling while the policy stays `OPEN`, and this one
   * closes the hole it leaves open — under `OPEN`, an anonymous caller
   * reaches the whole generic surface (document CRUD, sync, every custom
   * subgraph), because `OpenAuthorizationService` answers `true` to
   * everything. `ADMIN_ONLY` is the only alternative today, and it locks
   * out every non-admin; this expresses "authenticated callers allowed,
   * anonymous not".
   */
  const requireAuthenticatedCaller =
    licensed || (optionAuth.requireAuthenticatedCaller ?? false);

  /**
   * The paths the floor above does not apply to. Comma-separated, like
   * `ADMINS`, because a deployment configures this the same way it configures
   * everything else: one variable, one line, however many values it has.
   *
   * Empty entries are dropped rather than refused, so a trailing comma or a
   * value split across lines in a manifest is not a boot failure; a value that
   * cannot ever match is refused, in
   * {@link assertRequireAuthenticatedCallerAllowed}.
   */
  const requireAuthenticatedCallerExemptPaths =
    optionAuth.requireAuthenticatedCallerExemptPaths ?? [];

  /**
   * Whether an attachment read is decided by the referencing document's own
   * policy rather than by the host's permission tables.
   *
   * Off by default, and a deployment's choice rather than something derived
   * from the flags around it. Which model governs those bytes is configuration
   * in the same sense the storage backend behind them is: a host that has said
   * nothing keeps exactly the behaviour it has, and one that wants the change
   * asks for it and can take it back without disturbing anything else.
   */
  const attachmentReadsFollowDocumentPolicy =
    optionAuth.attachmentReadsFollowDocumentPolicy ?? false;

  const defaultProtection = optionAuth.defaultProtection ?? false;
  const skipCredentialVerification =
    optionAuth.skipCredentialVerification ?? false;
  const documentPermissionsEnabled =
    optionAuth.documentPermissions?.enabled ?? false;

  const documentPermissionsRequested =
    options.documentPermissionService !== undefined ||
    documentPermissionsEnabled;
  assertAuthRequiredForDocumentPermissions(
    authEnabled,
    documentPermissionsRequested,
  );
  assertSkipCredentialVerificationAllowed(
    resolveCallerIdentity,
    skipCredentialVerification,
    process.env,
  );
  assertRequireAuthenticatedCallerAllowed(
    requireAuthenticatedCaller,
    resolveCallerIdentity,
    requireAuthenticatedCallerExemptPaths,
  );
  if (authEnabled && skipCredentialVerification) {
    logger.warn(
      "SECURITY: SKIP_CREDENTIAL_VERIFICATION is enabled — Renown credential " +
        "verification is disabled and a bearer token's claimed address is NOT " +
        "cryptographically bound to its signing key. Identity is unverifiable; " +
        "use only in development or test.",
    );
  }

  // Health check endpoint (registered directly on adapter, before auth)
  httpAdapter.getRoute("/health", () => new Response("OK", { status: 200 }));

  const readiness = createReadinessGate();
  httpAdapter.getRoute("/ready", () =>
    readiness.isReady()
      ? new Response("OK", { status: 200 })
      : new Response("starting", { status: 503 }),
  );

  // Explorer route
  const explorerPrefix = getExplorerPrefix(settings.basePath);
  httpAdapter.getRoute(`${explorerPrefix}/:endpoint?`, (request) => {
    const url = new URL(request.url);
    // Strip the prefix to find the optional :endpoint segment
    const suffix = url.pathname.slice(explorerPrefix.length).replace(/^\//, "");
    const endpoint = suffix ? `/${suffix}` : "/graphql";
    // Prefer the document-scoped `explorerURLState` payload (produced by the
    // Connect DocumentToolbar) over the plain `?query=` parameter.
    const explorerState = decodeExplorerUrlState(
      url.searchParams.get("explorerURLState") ?? "",
    );
    const query =
      explorerState?.query ?? url.searchParams.get("query") ?? undefined;
    return new Response(
      renderGraphqlPlayground(
        endpoint,
        query,
        explorerState?.headers ?? {},
        explorerState?.variables,
      ),
      {
        headers: { "Content-Type": "text/html" },
      },
    );
  });

  /* Every host reads a bearer when one is sent (D8): verified, it names the
     caller; bad, it is refused. That is not the policy enforcing anything. */
  if (optionAuth.ownerClaim === true) {
    logger.warn(
      "auth.ownerClaim is no longer read: no caller becomes this host's owner. Whoever runs it administers it (PH_OPERATOR, which `ph run` passes), and so do the ADMINS. Remove the setting.",
    );
  }
  logger.info(
    "Setting up Auth middleware (policy enforcement: @enabled, caller identity: @resolve)",
    authEnabled,
    resolveCallerIdentity,
  );
  const renown =
    options.renown ?? resolveRenownConfig(configuredRenown, {}, logger);
  const stateDir = authStateDir(optionAuth);
  // Administration over HTTP: ADMINS, and whom the launcher named.
  const operatorSource = parseOperatorSource(optionAuth.operator);
  // The OS user's login at this instance's Renown is the one that administers.
  const operatorRenown = renown.url ?? DEFAULT_RENOWN_URL;
  const operators = new OperatorSet({
    admins,
    source: operatorSource,
    dataDir: path.dirname(stateDir),
    renownUrl: operatorRenown,
    log: (message) => logger.warn("@message", message),
  });
  const keyBesideLogin = identityKeyBesideLogin(process.env, operatorRenown);
  if (keyBesideLogin) logger.warn("@message", keyBesideLogin);
  if (operators.configured && operatorSource?.osUser) {
    // The login that counts is the one at this instance's Renown, which may
    // be another than the login `ph whoami` shows for the project.
    logger.info(
      "Administered by @operators; the OS user's Renown login is the one at @renown",
      operators.describe(),
      operatorRenown,
    );
  } else if (operators.configured) {
    logger.info("Administered by @operators", operators.describe());
  } else {
    logger.warn(
      "No administrator: package installs and other administration over HTTP are refused. Set ADMINS.",
    );
  }
  const ownerFile = path.join(stateDir, ".owner.json");
  if (existsSync(ownerFile)) {
    logger.warn(
      "@file is no longer read: its owner administers this host only from ADMINS or by running it. `ph migrate` removes the file.",
      ownerFile,
    );
  }
  // The verifier of every host: the store's records, then Renown.
  let credentialVerifier: HostCredentialVerifier | undefined;
  let verifyCredential = options.verifyCredential;
  if (!verifyCredential) {
    const verifier = createCredentialVerifier({
      dataDir: path.dirname(stateDir),
      renownUrl: renown.url,
      switchboardUrl: renown.switchboardUrl,
      ...(options.inProcessRenown
        ? { inProcessRenown: options.inProcessRenown }
        : {}),
      refuseUnseenOffline: optionAuth.refuseUnseenOffline ?? false,
      ...(optionAuth.credentialCacheTtlMs !== undefined
        ? { answerTtlMs: optionAuth.credentialCacheTtlMs }
        : {}),
      onError: (error) =>
        logger.warn("Credential check: @error", String(error)),
      onDebug: (message) => logger.debug(message),
    });
    credentialVerifier = verifier;
    verifyCredential = (params) =>
      verifier.check(
        {
          address: params.address,
          chainId: params.chainId,
          networkId: params.networkId ?? "eip155",
          sessionDid: params.appId,
        },
        params.credential,
      );
  }
  if (credentialVerifier) {
    logger.info(
      "Credentials are checked against the records in @dir, then Renown at @url",
      path.join(stateDir, "credentials"),
      renown.switchboardUrl ?? renown.url ?? "the default Renown instance",
    );
  } else {
    logger.info("Renown credentials will be verified by the host's verifier");
  }
  // Sessions callers delegate to this host: their door asks the same verifier.
  let hostSessions: HostSessions | undefined;
  if (credentialVerifier && optionAuth.hostSessions?.enabled !== false) {
    hostSessions = new HostSessions({
      dataDir: path.dirname(stateDir),
      verifier: credentialVerifier,
      logger: logger.child(["host-sessions"]),
    });
    // A restored backup brings withdrawn sessions back: the count says so.
    logger.info(
      "Host sessions: @count live in @dir",
      hostSessions.liveCount(),
      path.join(stateDir, "host-sessions"),
    );
  } else if (optionAuth.hostSessions?.enabled === true) {
    logger.warn(
      "auth.hostSessions is on, but this host checks credentials with its own verifier: host session tokens are refused.",
    );
  }
  // The records re-checked at their Renown in the background: never a gate.
  let credentialRefresh: CredentialRefresh | undefined;
  if (credentialVerifier) {
    const intervalMs =
      optionAuth.credentialRefreshMs ?? DEFAULT_CREDENTIAL_REFRESH_INTERVAL_MS;
    if (intervalMs > 0) {
      credentialRefresh = new CredentialRefresh({
        verifier: credentialVerifier,
        intervalMs,
        logger: logger.child(["credential-refresh"]),
      });
      // The interval within its bounds, as the service clamped it.
      logger.info(
        "Recorded credentials are re-checked at their Renown every @interval.",
        describeInterval(credentialRefresh.intervalMs),
      );
    } else {
      logger.info(
        "Recorded credentials are not re-checked at their Renown (PH_CREDENTIAL_REFRESH_INTERVAL=0): a withdrawal there reaches this host only through a withdrawal here.",
      );
    }
  }
  let accessGate: AccessGate | undefined;
  if (licensed && optionAuth.access?.gateUrl && optionAuth.access.gateToken) {
    accessGate = createVetraAccessGate({
      url: optionAuth.access.gateUrl,
      token: optionAuth.access.gateToken,
      appId: optionAuth.access.appId,
      graceMs: optionAuth.access.graceMs,
      logger: logger.child(["access-gate"]),
    });
    logger.info(
      "ACCESS=licensed: non-admin callers are checked with Vetra (@url)",
      optionAuth.access.gateUrl,
    );
  }
  // The configured public URL, if any (see `configured` below): bearers must
  // name it, and a host without one takes the name each request gives (F3g).
  const publicOrigin = options.server?.publicUrl
    ? withScheme(options.server.publicUrl)
    : undefined;
  // Without it, the name bearers and enrolments must give, and nothing else
  // (Switchboard's PH_SWITCHBOARD_PUBLIC_URL): no OAuth issuer, webhook
  // origin or X-Forwarded-For comes with it.
  const audienceOrigin =
    !publicOrigin && options.server?.audienceUrl
      ? withScheme(options.server.audienceUrl)
      : undefined;
  const bearerOrigin = publicOrigin ?? audienceOrigin;
  // The other names it answers under (PUBLIC_URL_ALIASES): bearers and
  // enrolments may name them too.
  const publicAliases = options.server?.publicUrlAliases ?? [];
  if (publicAliases.length > 0) {
    logger.info(
      "Bearers may also name this host as @aliases (PUBLIC_URL_ALIASES)",
      publicAliases.join(", "),
    );
  }
  // A host others can reach takes whatever name they give, or lacks what
  // only PUBLIC_URL turns on: worth a warning.
  if (!publicOrigin) {
    const log = bindsBeyondLoopback(options.server?.host)
      ? logger.warn.bind(logger)
      : logger.info.bind(logger);
    if (audienceOrigin) {
      log(AUDIENCE_URL_WITHOUT_PUBLIC_URL, audienceOrigin);
    } else {
      log(AUDIENCE_WITHOUT_PUBLIC_URL);
    }
  }
  const authService = new AuthService({
    enabled: authEnabled,
    ...(publicOrigin ? { publicOrigin } : {}),
    ...(audienceOrigin ? { audienceOrigin } : {}),
    ...(publicAliases.length > 0 ? { publicAliases } : {}),
    ...(accessGate ? { accessGate } : {}),
    resolveIdentity: resolveCallerIdentity,
    admins,
    skipCredentialVerification,
    // The built-in verifier caches Renown's answers itself; a record's
    // removal must count at the next request.
    credentialVerificationCacheTtlMs: credentialVerifier
      ? 0
      : optionAuth.credentialCacheTtlMs,
    verifyCredential,
    operators,
    ...(hostSessions ? { hostSessions } : {}),
  });
  // A removed session file closes the sockets its tokens hold open.
  hostSessions?.onGone((claim) =>
    authService.invalidateCredential(
      claim.address,
      claim.chainId,
      claim.sessionDid,
    ),
  );
  if (credentialVerifier) {
    const verifier = credentialVerifier;
    // A removed record closes the sockets it admitted; a package's
    // invalidation drops Renown's answer.
    verifier.onWithdrawn((claim) =>
      authService.invalidateCredential(
        claim.address,
        claim.chainId,
        claim.sessionDid,
      ),
    );
    authService.onCredentialInvalidated(({ address, chainId, appDid }) =>
      verifier.forget(address, chainId, appDid),
    );
  }
  const authFetchMiddleware = createAuthFetchMiddleware(authService);
  let requireAuthFetchMiddleware: RequireAuthFetchMiddleware | undefined;
  if (requireAuthenticatedCaller) {
    requireAuthFetchMiddleware = createRequireAuthFetchMiddleware(
      requireAuthenticatedCallerExemptPaths,
    );
    // The exempt paths are named in the log, not merely counted: the one
    // question an operator asks about this floor is what is still open, and
    // the answer should be in the boot output rather than in a manifest they
    // have to go and find.
    logger.info(
      requireAuthenticatedCallerExemptPaths.length > 0
        ? `Require-authenticated-caller middleware enabled: anonymous callers are rejected with a 401 before any subgraph, except on ${requireAuthenticatedCallerExemptPaths.join(", ")}`
        : "Require-authenticated-caller middleware enabled: anonymous callers are rejected with a 401 before any subgraph",
    );
  } else if (authEnabled) {
    // Auth is on, so say plainly what it is not doing. The policy gates the
    // reactor's own document reads; it does not gate a package-provided
    // subgraph, which authorizes nothing on its own. This has always been
    // true over HTTP, and WebSocket admission now matches it rather than
    // refusing tokenless connections on AUTH_ENABLED alone -- so a
    // subscription reaches the same surface a query already did.
    logger.warn(
      "Anonymous callers are admitted on every transport, including WebSocket " +
        "subscriptions: REQUIRE_AUTHENTICATED_CALLER is not set. The " +
        "authorization policy gates the reactor's own documents, but a " +
        "package-provided subgraph authorizes nothing on its own. Set " +
        "REQUIRE_AUTHENTICATED_CALLER=true to refuse anonymous callers before " +
        "any subgraph sees them.",
    );
  }

  const dbClosers: Array<() => Promise<void>> = [];
  if (credentialVerifier) {
    const verifier = credentialVerifier;
    // Off every request's path: the first pass is an interval away.
    credentialRefresh?.start();
    dbClosers.push(() => {
      credentialRefresh?.dispose();
      verifier.close();
      hostSessions?.close();
      return Promise.resolve();
    });
  }

  // Initialize database and analytics store
  const {
    relationalDb,
    analyticsStore,
    closers: analyticsClosers,
  } = await initializeDatabaseAndAnalytics(
    options.dbPath,
    options.pgliteFactory,
    logger,
  );
  dbClosers.push(...analyticsClosers);

  // Use the provided document permission service, or build one when the env
  // var is set. Building waits for the client initializer, which may hand
  // over the reactor store the permission tables live in.
  const documentPermissionService = options.documentPermissionService;
  const ownDocumentPermissions: OwnDocumentPermissions | null =
    !documentPermissionService && documentPermissionsEnabled
      ? {
          defaultProtection,
          cacheTtlMs:
            optionAuth.documentPermissions?.cacheTtlMs ??
            DEFAULT_PERMISSION_CACHE_TTL_MS,
        }
      : null;

  // The authorization policy collapses the prior dual enforcement paths into
  // one. Document permissions imply authentication (guaranteed by the boot
  // gate above). The service itself is created in _setupAPI, where the
  // reactor client needed for the parent-document resolver exists.
  const policy =
    documentPermissionService || ownDocumentPermissions
      ? AuthorizationPolicy.DOCUMENT_PERMISSIONS
      : authEnabled && !licensed
        ? AuthorizationPolicy.ADMIN_ONLY
        : AuthorizationPolicy.OPEN;
  const authorizationConfig: AuthorizationConfig = {
    admins,
    defaultProtection,
    policy,
    operators,
  };

  // Initialize attachment service
  const attachmentStoragePath = resolveAttachmentStoragePath(options);
  await mkdir(attachmentStoragePath, { recursive: true });
  const {
    db: attachmentDb,
    knex: attachmentKnex,
    pglite: attachmentPglite,
  } = getDbClient(options.dbPath, options.pgliteFactory);
  dbClosers.push(...makeDbClosers(attachmentKnex, attachmentPglite, logger));
  const ATTACHMENT_SWEEP_INTERVAL_MS = 60 * 60 * 1000; // hourly
  const attachmentBackend = await createStartupAttachmentBackend({
    db: attachmentDb as Kysely<AttachmentDatabase>,
    storage: options.attachments?.storage ?? { kind: "filesystem" },
  });
  const attachmentBuilder = new AttachmentBuilder(
    attachmentDb,
    attachmentStoragePath,
  ).withReservationSweepMs(ATTACHMENT_SWEEP_INTERVAL_MS);
  if (attachmentBackend) attachmentBuilder.withBackend(attachmentBackend);
  const attachments: AttachmentBuildResult = await attachmentBuilder.build();
  const attachmentReferenceIndex = await new AttachmentReferenceIndexBuilder(
    attachmentDb,
  ).build();
  dbClosers.push(() => {
    attachments.destroy();
    return Promise.resolve();
  });
  logger.info("Attachment service initialized");

  // Initialize package manager
  const loaders: IPackageLoader[] = options.packageLoaders ?? [
    new ImportPackageLoader(),
  ];

  const packages = new PackageManager(loaders, {
    configFile: options.configFile,
    packages: options.packages ?? [],
    modelsOnly: options.modelsOnlyPackages,
    reportError: options.reportError,
    devProject: options.devProject,
  });

  // Package routes hang off <basePath>/api, webhooks off <basePath>/webhooks.
  // Created here rather than in the GraphQL manager because processors are
  // initialised before it exists.
  //
  // Webhook tokens live in the reactor's own database rather than per host, so
  // a URL a provider has registered keeps working across a restart and any
  // replica can serve it.
  const listenPort: ListenPort = { current: port };
  const publicUrl = resolvePublicOrigin(options.server?.publicUrl, listenPort);
  const webhooks = new WebhookService({
    store: new RelationalWebhookStore(relationalDb),
    basePath: settings.basePath,
    publicUrl,
  });
  // The reactor sits behind switchboard-lb in every deployed topology, so the
  // forwarded headers naming the public origin come from the balancer, not a caller.
  const trustProxy = true;
  const httpRoutes = new HttpRouteService({
    httpAdapter,
    basePath: settings.basePath,
    authService,
    webhooks,
    publicUrl,
    trustProxy,
  });
  // The endpoint family serves from a host scope rather than the adapter, so
  // one dispatch path covers package routes and webhooks alike.
  webhooks.attach(
    httpRoutes.hostScope(
      CORE_PACKAGE_NAME,
      path.posix.join("/", settings.basePath, WEBHOOK_SEGMENT),
    ),
  );
  // The configured public URL, if any: a deployment with a proxy of its own
  // in front. Only then do the public routes' limits read X-Forwarded-For
  // (from a peer inside the deployment); without it a client on the LAN, on
  // Tailscale or behind Connect's Vite proxy (which forwards the header a
  // client wrote) is charged as its socket. The audience URL
  // (PH_SWITCHBOARD_PUBLIC_URL) counts for none of this, nor for OAuth.
  const configured = publicOrigin;
  const limitsTrustProxy = configured !== undefined;
  // Enrolment by a signed request, for a caller with no file access here.
  if (credentialVerifier) {
    const verifier = credentialVerifier;
    mountCredentialRoutes(
      httpRoutes.hostScope(
        "credentials",
        path.posix.join("/", settings.basePath, "credentials"),
      ),
      {
        dataDir: path.dirname(stateDir),
        hostDid: () => options.hostSigner?.app?.key,
        onWithdrawn: (binding) =>
          authService.invalidateCredential(
            binding.address,
            binding.chainId,
            binding.sessionDid,
          ),
        // Forgotten before its file goes, so the removal is no withdrawal.
        onEvicted: (binding) => {
          verifier.forgetRecord(binding);
          authService.invalidateCredential(
            binding.address,
            binding.chainId,
            binding.sessionDid,
          );
        },
        trustProxy: limitsTrustProxy,
        // The enrolment's signed origin: PUBLIC_URL, else the audience URL.
        ...(bearerOrigin ? { publicOrigin: bearerOrigin } : {}),
        ...(publicAliases.length > 0 ? { publicAliases } : {}),
      },
    );
  }
  // The OAuth routes that issue host session tokens, and their discovery.
  let mcpOAuth: McpRequestAuthorizerOptions["oauth"];
  if (hostSessions) {
    // `/mcp` challenges a caller to sign in where a session could act.
    if (policy !== AuthorizationPolicy.ADMIN_ONLY) {
      mcpOAuth = {
        resourceMetadataUrl: (req) => {
          const issuer = issuerOf(req, {
            publicOrigin: configured,
            basePath: settings.basePath,
          });
          return issuer ? mcpResourceMetadataUrl(issuer) : undefined;
        },
      };
    }
    const oauth = mountOAuthRoutes(
      httpRoutes.hostScope(
        "oauth",
        path.posix.join("/", settings.basePath, "oauth"),
      ),
      {
        dataDir: path.dirname(stateDir),
        publicOrigin: configured,
        basePath: settings.basePath,
        renownUrl: renown.url ?? DEFAULT_RENOWN_URL,
        hostDid: () => options.hostSigner?.app?.key,
        maxDays: optionAuth.hostSessions?.maxDays,
        onWithdrawn: (binding) =>
          authService.invalidateCredential(
            binding.address,
            binding.chainId,
            binding.sessionDid,
          ),
        // ADMIN_ONLY decides every document by its admins, and a host
        // session administers nothing: a token for one could do nothing.
        ...(policy === AuthorizationPolicy.ADMIN_ONLY
          ? { sessionsUseless: () => HOST_SESSIONS_USELESS_UNDER_ADMIN_ONLY }
          : {}),
        trustProxy: limitsTrustProxy,
        logger: logger.child(["oauth"]),
      },
    );
    const metadata = mountOAuthMetadata(httpAdapter, {
      publicOrigin: configured,
      basePath: settings.basePath,
      mcp: options.mcp ?? true,
    });
    dbClosers.push(() => {
      oauth.dispose();
      metadata.dispose();
      return Promise.resolve();
    });
    if (!configured) {
      logger.info(
        "Host session tokens are issued over loopback only: set PUBLIC_URL to issue them on a network.",
      );
    } else if (insecureOffLoopback(configured)) {
      logger.warn(
        "SECURITY: PUBLIC_URL @url is plain HTTP off loopback: host session tokens and their approvals would travel in clear. Serve it over HTTPS.",
        configured,
      );
    }
  }

  return {
    listenPort,
    httpAdapter,
    httpRoutes,
    authFetchMiddleware,
    requireAuthFetchMiddleware,
    authEnabled,
    authService,
    relationalDb,
    analyticsStore,
    documentPermissionService,
    ownDocumentPermissions,
    authorizationConfig,
    attachments,
    attachmentReferenceIndex,
    packages,
    dbClosers,
    readiness,
    attachmentReadsFollowDocumentPolicy,
    settings,
    hostSessions,
    mcpOAuth,
  };
}

/**
 * The reactor clients the API runs on: the halves the framework wires, the
 * caller writes, and the facade kept for consumers that have not moved (MCP,
 * subgraphs that still call `reactorClient`).
 */
type ApiClients = {
  read: IReactorReadClient;
  /** The host's own work: processors, package routes, workflows. */
  write: IReactorWriteClient;
  /**
   * A caller's writes (resolvers, HTTP `/mcp`): no action is signed for the
   * caller unless the request delegated a signer; the derived work of a
   * signed delete keeps the instance key.
   */
  callerWrite: IReactorWriteClient;
  client: IReactorClient;
};

/**
 * Private helper function containing common setup logic for API initialization
 */
async function _setupAPI(
  clients: ApiClients,
  syncManager: ISyncManager,
  reactorProcessorManager: IReactorProcessorManager,
  httpAdapter: IHttpAdapter,
  authFetchMiddleware: AuthFetchMiddleware | undefined,
  requireAuthFetchMiddleware: RequireAuthFetchMiddleware | undefined,
  authEnabled: boolean,
  authService: AuthService | undefined,
  listenPort: ListenPort,
  packages: PackageManager,
  relationalDb: IRelationalDb,
  analyticsStore: IAnalyticsStore,
  documentPermissionService: DocumentPermissionService | undefined,
  processors: Map<string, Processor>,
  subgraphs: Map<string, SubgraphClass[]>,
  options: Options,
  settings: ServerSettings,
  processorApp: ProcessorApp,
  readModels: IReadModel[],
  attachments: AttachmentBuildResult,
  attachmentReferenceIndex: AttachmentReferenceIndexBuildResult,
  attachmentReferenceProjection: AttachmentReferenceProjectionCapability,
  authorizationConfig: AuthorizationConfig,
  documentModelRegistry?: IDocumentModelRegistry,
  dbClosers: Array<() => Promise<void>> = [],
  reactorDriveClient?: IDriveClient,
  syncServingGate?: SyncScopeGate,
  httpRoutes?: HttpRouteService,
  attachmentReadsFollowDocumentPolicy = false,
  inspection?: IReactorInspectionSource,
  driveStore?: DriveStore,
  driveNodes?: IDriveNodeSource,
  mcpOAuth?: McpRequestAuthorizerOptions["oauth"],
  remoteSync?: RemoteSyncSource,
): Promise<API> {
  const hostModuleBase: IProcessorHostModule = {
    ...createReactorHostModuleBase({
      client: clients.client,
      read: clients.read,
      write: clients.write,
      readModels,
      relationalDb,
      analyticsStore,
      processorApp,
      config: options.processorConfig,
      host: processorHostOf(options.hostSigner, authorizationConfig.policy),
    }),
    attachments: createAttachmentClient(attachments.service),
  };

  // Per package, so a processor's HTTP scope is bound to its own namespace and
  // cannot be swapped for another package's. Everything else is shared.
  const moduleFor = (packageName: string): IProcessorHostModule => ({
    ...hostModuleBase,
    http: httpRoutes?.scopeForOrNull(packageName),
  });
  const mcpServerEnabled = options.mcp ?? true;

  const logger = options.logger ?? defaultLogger;

  // initialize processors
  const configuredProcessorEntries = Object.entries(
    options.processors ?? {},
  ) as [string, ProcessorInitializer[]][];

  const processorEntries = [
    ...processors.entries(),
    ...configuredProcessorEntries,
  ] as [string, ProcessorInitializer[]][];

  for (const [packageName, fns] of processorEntries) {
    const factories = await Promise.allSettled(
      fns.map(async (fn) => {
        try {
          return await fn(moduleFor(packageName));
        } catch (e) {
          logger.error(
            "Error initializing processor factory for package @package: @error",
            packageName,
            e,
          );

          return null;
        }
      }),
    );

    const validFactories = factories.filter(
      (factory): factory is PromiseFulfilledResult<ProcessorFactory> =>
        factory.status === "fulfilled" &&
        factory.value !== null &&
        typeof factory.value === "function",
    );

    if (!validFactories.length) {
      continue;
    }

    // Register with the reactor ProcessorManager
    // Cast the results to ReactorProcessorRecord since the loaded factories
    // implement the reactor interface
    await reactorProcessorManager.registerFactory(
      packageName,
      async (driveHeader) =>
        (
          await Promise.all(
            validFactories.map(async ({ value: driveFactory }) => {
              try {
                const result = await driveFactory(driveHeader);
                return result as unknown as ReactorProcessorRecord[];
              } catch (e) {
                logger.error(
                  `Error creating processor for drive ${driveHeader.id}:`,
                  e,
                );

                return [];
              }
            }),
          )
        ).flat(),
    );
  }

  // Start the server
  const { httpServer, wsServer } = await startServer(
    httpAdapter,
    listenPort.current,
    options.https,
    logger,
    options.server?.host,
  );
  const boundPort = boundPortOf(httpServer);
  listenPort.current = boundPort;

  // Authorization service is always present; created here because the
  // parent-document resolver used for permission inheritance needs the
  // read client.
  const authorizationService = createAuthorizationService(
    authorizationConfig,
    documentPermissionService,
    createGetParentIdsFn(clients.read),
  );
  logger.info(
    `Authorization service initialized (policy: ${authorizationConfig.policy})`,
  );

  // The read closure of that policy as a read model (readable_documents in
  // the relational store), for index subgraphs. Started here so it follows
  // every permission write and document change from the first one; its
  // first rebuild runs in the background and the filter fails closed until
  // it is done.
  const readableDocuments = new ReadableDocumentsProjection({
    relationalDb,
    read: clients.read,
    permissions: documentPermissionService,
    config: authorizationConfig,
    logger: logger.child(["readable-documents"]),
  });
  readableDocuments.start().catch((error: unknown) => {
    logger.error(
      "The readable-documents read model could not start; index subgraphs serve only admins until it does: @error",
      error,
    );
  });

  // Attachment reads are authorized by the document read, the reactor's read
  // gate, and the projected document/ref relationship; the facade owns that
  // composition so routes never consult any of them directly.
  //
  // The document-read gate is the one sync serving already decides with, rather
  // than a second one built here: two gates over one document model would be
  // two policies that can disagree, and the question both are asking is the
  // same one — may this subject read this document's state.
  //
  // Handed over only when the host asks for it. Which model decides an
  // attachment read is a deployment's choice, the same way the storage backend
  // behind those bytes is, and a host that has not asked keeps the behaviour it
  // has — whatever else it has turned on.
  assertAttachmentPolicyReadsAllowed(
    attachmentReadsFollowDocumentPolicy,
    syncServingGate !== undefined,
  );
  // The floor the attachment routes' requireAuth applies, so an in-process
  // caller is refused exactly where the HTTP route would refuse it.
  const floor = requireAuthFetchMiddleware !== undefined;
  const attachmentAccess: IAttachmentAccessService =
    new AttachmentAccessService(
      createCanonicalDocumentIdResolver({ read: clients.read }),
      authorizationService,
      attachmentReferenceIndex.store,
      attachmentReferenceProjection,
      clients.read,
      attachmentReadsFollowDocumentPolicy ? syncServingGate : undefined,
      {
        refuseAnonymousWrites: authEnabled || floor,
        refuseAnonymousReads: floor,
      },
    );
  const attachmentClientProvider = new AttachmentClientProvider(
    attachments.service,
    attachmentAccess,
    logger,
  );

  // set up subgraph manager
  const coreSubgraphs = coreSubgraphClasses({
    inspection: !!inspection,
    inspectionAdmin: !!inspection?.admin,
    documentPermissions: !!documentPermissionService,
  });
  if (documentPermissionService) {
    logger.info("Auth subgraph registered (document permissions enabled)");
  }

  const graphqlManager = await setupGraphQLManager({
    settings,
    httpAdapter,
    authFetchMiddleware,
    requireAuthFetchMiddleware,
    httpServer,
    wsServer,
    clients,
    relationalDb,
    analyticsStore,
    syncManager,
    subgraphs: {
      extended: subgraphs,
      core: coreSubgraphs,
    },
    scalars: packages.getScalarRegistry(),
    logger: logger.child(["graphql-manager"]),
    authorizationService,
    authService,
    documentPermissionService,
    enableDocumentModelSubgraphs: options.enableDocumentModelSubgraphs,
    hostRefreshesSupergraph: options.hostRefreshesSupergraph,
    hostValidation: options.hostValidation,
    port: boundPort,
    reactorDriveClient,
    driveNodes,
    syncServingGate,
    readableDocuments,
    httpRoutes,
    attachments: attachmentClientProvider,
    inspection,
    remoteSync,
    driveStore,
    reportError: options.reportError,
    delegatedSigner: options.delegatedSigner,
  });

  // Set up event listeners
  setupEventListeners(
    packages,
    graphqlManager,
    reactorProcessorManager,
    moduleFor,
    documentModelRegistry,
    { logger, reportError: options.reportError },
  );

  if (mcpServerEnabled) {
    await setupMcpServer(
      {
        client: clients.client,
        // A tool's write over HTTP is a caller's: nothing is signed for it,
        // but by the signer the request's caller delegated to this host.
        write: clients.callerWrite,
        // A host session's tools run in its scope too: they administer nothing.
        callerWrites: (req, grant, run) => {
          const caller = mcpCallerContext(req, grant);
          return runAsCaller(
            caller.user,
            () => runCallerWrites(options.delegatedSigner?.(caller), run),
            "/mcp",
          );
        },
        // A write the request's delegated signer signs is no challenge's.
        signsWrites: (req, grant) =>
          options.delegatedSigner?.(mcpCallerContext(req, grant)) !== undefined,
        syncManager,
        authorizeRequest: createMcpRequestAuthorizer(
          authService,
          authorizationService,
          {
            requireAuthenticatedCaller: floor,
            resolveDocumentId: createCanonicalDocumentIdResolver({
              read: clients.read,
            }),
            documentPermissionService,
            ...(mcpOAuth ? { oauth: mcpOAuth } : {}),
          },
        ),
      },
      httpAdapter,
    );
    logger.info(`MCP server available at http://localhost:${boundPort}/mcp`);
  }

  // The read model stops before its database closes: its queued recompute
  // must not land on a closed pool.
  dbClosers.unshift(() => readableDocuments.stop());
  const dispose = buildApiDispose({
    graphqlManager,
    httpRoutes,
    httpServer,
    wsServer,
    dbClosers,
    logger,
  });

  return {
    httpAdapter,
    port: boundPort,
    httpServer,
    httpRoutes: httpRoutes ?? new HttpRouteService({ httpAdapter }),
    graphqlManager,
    packages,
    attachments,
    attachmentReferenceIndex,
    attachmentAccess,
    attachmentClientProvider,
    authService,
    // Read from the composed middleware rather than from a second pass over
    // the environment, and the same way `#makeWsContextFactory` reads it: the
    // middleware exists exactly when the floor is on, so one value cannot
    // disagree with another about whether this deployment serves anonymous
    // callers.
    requireAuthenticatedCaller: floor,
    // Handed back rather than kept private: a component the host composes
    // after boot (the workflow runtime) authorizes with this service and
    // stores in this database.
    authorizationService,
    relationalDb,
    readableDocuments,
    // Read from the marks whether host sessions are on now: a key a session
    // held signed as one, whatever the host does since.
    hostSessionOfKey: (key) => {
      const mark = hostSessionOfKey(
        path.dirname(authStateDir(options.auth ?? {})),
        key,
      );
      return mark
        ? { id: mark.id, scope: mark.scope, grant: mark.grant }
        : undefined;
    },
    inspection,
    dispose,
  };
}

/**
 * Composes the lifecycle teardown for an API instance. Steps run in
 * dependency order so that draining HTTP/GraphQL surfaces happens before the
 * underlying knex pool and PGlite WAL are released. Each step is wrapped in
 * its own try/catch — one failure must not strand the rest of the chain,
 * since this runs on the way to process exit.
 */
function buildApiDispose(args: {
  graphqlManager: GraphQLManager;
  httpRoutes?: HttpRouteService;
  httpServer: http.Server;
  wsServer: WebSocketServer;
  dbClosers: Array<() => Promise<void>>;
  logger: ILogger;
}): () => Promise<void> {
  const {
    graphqlManager,
    httpRoutes,
    httpServer,
    wsServer,
    dbClosers,
    logger,
  } = args;
  let disposed = false;
  return async () => {
    if (disposed) return;
    disposed = true;

    // Before the server closes: every package scope, and the host scopes with
    // them. Nothing downstream depends on the routes still being mounted, and
    // a handler answering during teardown is a handler holding a disposed
    // dependency.
    try {
      httpRoutes?.disposeAll();
    } catch (error) {
      logger.error("API dispose: releasing HTTP routes failed: @error", error);
    }

    try {
      await graphqlManager.shutdown();
    } catch (error) {
      logger.error(
        "API dispose: graphqlManager.shutdown failed: @error",
        error,
      );
    }

    try {
      for (const client of wsServer.clients) client.terminate();
      await new Promise<void>((resolve) => wsServer.close(() => resolve()));
    } catch (error) {
      logger.error("API dispose: wsServer.close failed: @error", error);
    }

    if (httpServer.listening) {
      try {
        // closeAllConnections forces idle keep-alives shut so close() can resolve;
        // otherwise SIGINT-driven shutdown stalls until the OS reaps the sockets.
        httpServer.closeAllConnections();
        await new Promise<void>((resolve, reject) =>
          httpServer.close((err) => (err ? reject(err) : resolve())),
        );
      } catch (error) {
        logger.error("API dispose: httpServer.close failed: @error", error);
      }
    }

    for (const close of dbClosers) {
      try {
        await close();
      } catch (error) {
        logger.error("API dispose: db closer failed: @error", error);
      }
    }
  };
}

/**
 * Initializes and starts the API server using an initializer function.
 * This function first loads packages to get document models, then calls the initializer function
 * to create the reactor client module with the appropriate dependencies.
 *
 * @param clientInitializer - Initializer function that creates the reactor client module with document models.
 * @param options - Additional options for server configuration.
 *
 * @returns The API server components along with the created client instances.
 */
/**
 * Result of a client initializer. `reactorDriveClient` is optionally returned
 * alongside the reactor module so resolvers can dispatch reactor-drive parent
 * ops to it; legacy switchboards omit it.
 */
export interface ClientInitializerResult {
  module: InProcessReactorClientModule;
  reactorDriveClient?: IDriveClient;
  /** Type-neutral drive node reads for the reactor subgraph's node queries. */
  driveNodes?: IDriveNodeSource;
  attachmentReferenceProjection?: AttachmentReferenceProjectionCapability;
  /**
   * The reactor store, bound to the schema its migrations ran in, where the
   * document permission tables live (reactor migration 029). When absent the
   * permission service keeps the legacy tables on the read-model store.
   */
  permissionsDb?: Kysely<DocumentPermissionDatabase>;
}

export interface ClientInitializerDependencies {
  attachmentReferenceWriter: IAttachmentReferenceWriter;
  /** Upgrade manifests exported by the loaded packages, one per type. */
  upgradeManifests: UpgradeManifest<readonly number[]>[];
  /** The read-model store, for moving data that used to live there. */
  readModelDb: Kysely<unknown>;
}

/** Settings for the permission service the host builds itself. */
type OwnDocumentPermissions = {
  defaultProtection: boolean;
  cacheTtlMs: number;
};

/**
 * Builds the host's own permission service: on the reactor store when the
 * client initializer handed it over, otherwise on the read-model store after
 * running reactor-api's legacy permission migrations there.
 */
async function createOwnDocumentPermissionService(
  settings: OwnDocumentPermissions,
  permissionsDb: Kysely<DocumentPermissionDatabase> | undefined,
  options: Options,
  dbClosers: Array<() => Promise<void>>,
  logger: ILogger,
): Promise<DocumentPermissionService> {
  const cacheOptions = {
    ...DEFAULT_PERMISSION_CACHE_OPTIONS,
    ttlMs: settings.cacheTtlMs,
  };
  const config = { defaultProtection: settings.defaultProtection };
  if (permissionsDb) {
    logger.info(
      `Document permission service initialized on the reactor store (cache TTL ${settings.cacheTtlMs} ms)`,
    );
    return new DocumentPermissionService(permissionsDb, config, cacheOptions);
  }

  const { db, knex, pglite } = getDbClient(
    options.dbPath,
    options.pgliteFactory,
  );
  dbClosers.push(...makeDbClosers(knex, pglite, logger));
  await runMigrations(db as Kysely<unknown>);
  logger.info("Document permission migrations completed");
  logger.info(
    `Document permission service initialized on the read-model store (cache TTL ${settings.cacheTtlMs} ms)`,
  );
  return new DocumentPermissionService(
    db as Kysely<DocumentPermissionDatabase>,
    config,
    cacheOptions,
  );
}

export { resolvePermissionCacheTtlMs } from "./api-config.js";

export type { AttachmentReferenceProjectionCapability } from "./services/attachment-access.service.js";

export async function initializeAndStartAPI(
  clientInitializer: (
    documentModels: DocumentModelModule[],
    dependencies: ClientInitializerDependencies,
  ) => Promise<ClientInitializerResult>,
  options: Options,
  processorApp: ProcessorApp,
): Promise<
  API & {
    /** @deprecated Use `read` and `write`. */
    client: IReactorClient;
    read: IReactorReadClient;
    write: IReactorWriteClient;
    syncManager: ISyncManager;
    documentModelRegistry: IDocumentModelRegistry;
    readiness: ReadinessGate;
    attachmentReferenceProjection: AttachmentReferenceProjectionCapability;
    packageManager: PackageManager;
    /** Set under DOCUMENT_PERMISSIONS; the privacy add-on erases through it. */
    documentPermissionService: DocumentPermissionService | undefined;
  }
> {
  const {
    listenPort,
    httpAdapter,
    httpRoutes,
    authFetchMiddleware,
    requireAuthFetchMiddleware,
    authEnabled,
    authService,
    relationalDb,
    analyticsStore,
    documentPermissionService: providedDocumentPermissionService,
    ownDocumentPermissions,
    authorizationConfig,
    attachments,
    attachmentReferenceIndex,
    packages,
    dbClosers,
    readiness,
    attachmentReadsFollowDocumentPolicy,
    settings,
    hostSessions,
    mcpOAuth,
  } = await _setupCommonInfrastructure(options);

  // A request borne by a host session token writes signed by that session;
  // any other caller's writes sign with what the host was handed, if anything.
  const delegatedSigner: DelegatedSignerResolver | undefined = hostSessions
    ? (context) =>
        hostSessions.signerFor((context as { user?: unknown }).user) ??
        options.delegatedSigner?.(context)
    : options.delegatedSigner;
  const apiOptions: Options = { ...options, delegatedSigner };

  const { documentModels, upgradeManifests, processors, subgraphs } =
    await packages.init();

  const {
    module: reactorClientModule,
    reactorDriveClient,
    driveNodes,
    attachmentReferenceProjection = {
      status: "unavailable",
      reason: "initializer-did-not-report",
    },
    permissionsDb,
  } = await clientInitializer(documentModels, {
    attachmentReferenceWriter: attachmentReferenceIndex.store,
    upgradeManifests,
    readModelDb: getDbClient(options.dbPath, options.pgliteFactory).db,
  });

  const documentPermissionService =
    providedDocumentPermissionService ??
    (ownDocumentPermissions
      ? await createOwnDocumentPermissionService(
          ownDocumentPermissions,
          permissionsDb,
          options,
          dbClosers,
          options.logger ?? defaultLogger,
        )
      : undefined);

  // Extract client and syncManager from the module
  const reactorClient = reactorClientModule.client;

  const syncManager =
    reactorClientModule.reactorModule?.syncModule?.syncManager;
  if (!syncManager) {
    throw new Error(
      "SyncManager not available from InProcessReactorClientModule",
    );
  }

  const reactorProcessorManager =
    reactorClientModule.reactorModule?.processorManager;
  if (!reactorProcessorManager) {
    throw new Error(
      "ProcessorManager not available from InProcessReactorClientModule",
    );
  }

  const documentModelRegistry =
    reactorClientModule.reactorModule?.documentModelRegistry;
  if (!documentModelRegistry) {
    throw new Error(
      "DocumentModelRegistry not available from InProcessReactorClientModule",
    );
  }

  const readModelCoordinator =
    reactorClientModule.reactorModule?.readModelCoordinator;
  const readModels = readModelCoordinator?.readModels ?? [];

  const api = await _setupAPI(
    {
      read: reactorClientModule.read,
      write: reactorClientModule.write,
      callerWrite: reactorClient.callerWrite(createRequestCallerSigner()),
      client: reactorClient,
    },
    syncManager,
    reactorProcessorManager,
    httpAdapter,
    authFetchMiddleware,
    requireAuthFetchMiddleware,
    authEnabled,
    authService,
    listenPort,
    packages,
    relationalDb,
    analyticsStore,
    documentPermissionService,
    processors,
    subgraphs,
    apiOptions,
    settings,
    processorApp,
    readModels,
    attachments,
    attachmentReferenceIndex,
    attachmentReferenceProjection,
    authorizationConfig,
    documentModelRegistry,
    dbClosers,
    reactorDriveClient,
    buildSyncServingGate(
      reactorClientModule.reactorModule,
      authorizationConfig,
      options.logger ?? defaultLogger,
    ),
    httpRoutes,
    attachmentReadsFollowDocumentPolicy,
    reactorClientModule.reactorModule && options.inspection !== false
      ? createReactorInspectionSource(reactorClientModule.reactorModule, {
          ...options.inspection,
          attachmentStore: attachmentInspectionStore(attachments),
        })
      : undefined,
    reactorClientModule.reactorModule?.reactor,
    driveNodes,
    mcpOAuth,
    {
      inspector: reactorClientModule.reactorModule?.syncModule?.syncInspector,
      jwtHandler: options.sync?.jwtHandler,
      ...(options.sync?.session ? { session: options.sync.session } : {}),
    },
  );

  return {
    ...api,
    client: reactorClient,
    read: reactorClientModule.read,
    write: reactorClientModule.write,
    syncManager,
    documentModelRegistry,
    readiness,
    attachmentReferenceProjection,
    packageManager: packages,
    documentPermissionService,
  };
}

/**
 * The origin to advertise in a webhook URL.
 *
 * A provider is a third party: it has to be given something it can resolve, so
 * a relative path is not an option. The platform variables come first, then a
 * bare deploy domain, and finally the local origin — which is right for `ph
 * dev` behind a tunnel and, at worst, obviously wrong rather than silently
 * unusable.
 */
function resolvePublicOrigin(
  configured: string | undefined,
  listenPort: ListenPort,
): PublicOrigin {
  if (configured) return withScheme(configured);
  // Read on use: the port is only known once the server listens.
  return () => `http://localhost:${listenPort.current}`;
}

function withScheme(origin: string): string {
  const trimmed = origin.replace(/\/+$/, "");
  // A scheme is a scheme in any case (`HTTPS://`): the issuer writes it
  // in lower case (`publicIssuerBase`).
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

/** Why `device_authorization` refuses on an ADMIN_ONLY host. */
const HOST_SESSIONS_USELESS_UNDER_ADMIN_ONLY =
  "This host runs with AUTH_ENABLED and no document permissions (ADMIN_ONLY): only its admins read or write documents there, and a host session administers nothing, whoever approves it. A host session token could do nothing on it. Turn on document permissions (DOCUMENT_PERMISSIONS_ENABLED=true) to issue them.";

/** Whether an origin is plain HTTP to a name other than this computer's. */
function insecureOffLoopback(origin: string): boolean {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    return false;
  }
  return (
    url.protocol === "http:" &&
    !["localhost", "127.0.0.1", "[::1]"].includes(url.hostname)
  );
}
