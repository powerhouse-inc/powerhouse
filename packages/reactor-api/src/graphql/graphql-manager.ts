import type { IAnalyticsStore } from "@powerhousedao/analytics-engine-core";
import type {
  IDriveClient,
  IDriveNodeSource,
  IReactorClient,
  IReactorReadClient,
  IReactorWriteClient,
  IRelationalDb,
  ISyncManager,
  SyncScopeGate,
} from "@powerhousedao/reactor";
import type {
  Context,
  ISubgraph,
  RemoteSyncSource,
  SubgraphClass,
} from "./types.js";
import type { DocumentDriveDocument } from "@powerhousedao/shared/document-drive";
import type { DocumentModelModule } from "@powerhousedao/shared/document-model";
import type { ILogger } from "document-model";
import {
  type DocumentNode,
  type ExecutionArgs,
  getOperationAST,
  type GraphQLSchema,
  Kind,
  print,
  visit,
} from "graphql";
import { AuthenticationRequiredError } from "./errors.js";
import type { IncomingHttpHeaders } from "http";
import { AsyncLocalStorage } from "node:async_hooks";
import type http from "node:http";
import path from "node:path";
import { match } from "path-to-regexp";
import type { WebSocketServer } from "ws";
import {
  CORE_PACKAGE_NAME,
  HttpRouteService,
  type IHttpScope,
} from "../http/index.js";
import {
  describeHostValidationFinding,
  type HostValidationMode,
  validateDocumentModelsForHost,
} from "../packages/host-validation.js";
import { debounce } from "../packages/util.js";
import {
  executeHostedQuery,
  type HostedQuery,
  type HostedResult,
} from "./execute-hosted-query.js";
import {
  reportFailure,
  runDetached,
  type ReportError,
  type RunDetachedOptions,
} from "../utils/detached.js";
import {
  BearerRefusedError,
  createCredentialInvalidator,
  type AuthService,
  type User,
} from "../services/auth.service.js";
import type { RequestOrigin } from "../http/oauth-metadata.js";
import type { IAttachmentClientProvider } from "../services/authorized-attachment.service.js";
import type {
  CanonicalDocumentId,
  IAuthorizationService,
} from "../services/authorization.service.js";
import type { DocumentPermissionService } from "../services/document-permission.service.js";
import type { IndexRoutesConfig } from "../api-config.js";
import {
  EMPTY_SCALAR_REGISTRY,
  type RegisteredScalar,
  sameScalarRegistry,
  type ScalarRegistry,
} from "../utils/scalar-types.js";
import {
  buildDocumentModelSchema,
  buildSubgraphSchemaModule,
  createSchema,
  type DocumentModelSchema,
  DocumentModelSchemaCache,
  findSubgraphTypeCollisions,
  type GeneratedDocumentModelTypes,
  getGeneratedDocumentModelTypes,
  reservedTypeNames,
  type SubgraphSchemaOptions,
  SubgraphTypeCollisionError,
  typeDefinitionNames,
} from "../utils/create-schema.js";
import { callerSubject } from "./base-subgraph.js";
import type { IReactorInspectionSource } from "./inspection/source.js";
import { DocumentModelSubgraph } from "./document-model-subgraph.js";
// Type only: the class's module imports its `.graphql` schema, which a
// runner without a `.graphql` loader (ph-cli's vitest) cannot parse.
import type { ReactorSubgraph } from "./reactor/subgraph.js";
import { PackageScalarBindingLog } from "./document-model-schema/package-scalars.js";
import {
  RequestClientBinder,
  type DelegatedSignerResolver,
  type RequestClients,
} from "./request-clients.js";
import {
  admitDocumentModels,
  byClaimPriority,
  CORE_ORIGIN,
  decideAdmission,
  describeOrigin,
  DOCUMENT_MODEL_ORIGIN,
  documentModelSubgraphSources,
  HOST_ORIGIN,
  RegistrationOrder,
  type SubgraphOrigin,
  supergraphClaimLosers,
} from "./subgraph-admission.js";
import {
  collectSubgraphClaims,
  describeOwnershipConflicts,
  type SubgraphClaims,
} from "./subgraph-type-ownership.js";
import { filterBuildableSubgraphs } from "./gateway/adapter-gateway-stitching.js";
import {
  getAuthContext,
  setAuthContext,
  withContextAuth,
  type AuthFetchMiddleware,
} from "./gateway/auth-middleware.js";
import {
  createDriveFetchMiddleware,
  getRequestDriveId,
  type DriveFetchMiddleware,
} from "./gateway/drive-middleware.js";
import {
  DriveOwnershipCache,
  type DriveStore,
} from "./gateway/drive-ownership-cache.js";
import type { RequireAuthFetchMiddleware } from "./gateway/require-auth-middleware.js";
import {
  checkSubgraphClass,
  hasSubgraphProtocol,
} from "./subgraph-class/admission.js";
import { RouteBatch, RouteLease } from "../http/route-service.js";
import {
  bindIndexContext,
  requestCaller,
  IndexHost,
  IndexPublicationUnavailable,
  type IndexPublication,
  withoutStandaloneIndexes,
} from "./indexes/request.js";
import { handlerLifetime } from "./gateway/subgraph-handlers.js";
import { samePublications } from "./indexes/coordinate.js";
import { indexToolsFor } from "./indexes/tools.js";
import {
  checkedIssue,
  SubgraphQueryError,
  type QueryIssue,
} from "./indexes/errors.js";
import { indexEndpoint, subscriptionSchema } from "./indexes/endpoint.js";
import { rootFields, SubgraphWsRouter } from "./subgraph-ws-router.js";
import {
  DEFAULT_WS_CREDENTIAL_RECHECK_INTERVAL_MS,
  WsCredentialMonitor,
} from "./ws-credential-monitor.js";
import {
  WS_CLOSE_REASON_AUDIENCE_MISMATCH,
  WS_CLOSE_REASON_AUDIENCE_MISSING,
  WS_CLOSE_REASON_AUTHENTICATION_REQUIRED,
  WS_CLOSE_REASON_BEARER_REFUSED,
  type FetchHandler,
  type GatewayContextFactory,
  type IGatewayAdapter,
  type IHttpAdapter,
  type AdapterRouteHandle,
  type SubgraphDefinition,
  type WsConnection,
  type WsHandlers,
} from "./gateway/types.js";
import {
  createGraphQLSSEHandler,
  SSEStreams,
  mergeStreamSubgraphs,
  withoutFederationDirectives,
} from "./sse.js";

// Match the grace period for a busy processor when stopping the reactor.
const GRAPHQL_SHUTDOWN_GRACE_MS = 5_000;

const NON_MODEL_TYPE_NAMES = new Set([
  "String",
  "Int",
  "Float",
  "Boolean",
  "ID",
  "Query",
  "Mutation",
  "Subscription",
]);

const DefaultFeatureFlags = {
  enableDocumentModelSubgraphs: true,
};

/** The static that marks the core reactor subgraph's class. */
const CORE_REMOTE_SYNC =
  "coreRemoteSync" satisfies keyof typeof ReactorSubgraph;

/**
 * Whether a subgraph class is the core reactor subgraph itself: it owns
 * {@link CORE_REMOTE_SYNC}. A subclass inherits the static without owning it,
 * so a package's subclass does not match.
 */
function isCoreRemoteSyncSubgraph(subgraph: SubgraphClass): boolean {
  return Object.hasOwn(subgraph, CORE_REMOTE_SYNC);
}

export type GraphqlManagerFeatureFlags = {
  enableDocumentModelSubgraphs?: boolean;
};

/** Dependencies and settings for a {@link GraphQLManager}. */
export type GraphQLManagerOptions = {
  path: string;
  httpServer: http.Server;
  wsServer: WebSocketServer;
  /**
   * The read half: every query reads through it (as `ctx.clients.read`), and
   * so do setup-time lookups, drive discovery and the drive ownership cache.
   */
  readClient: IReactorReadClient;
  /**
   * The write half, handed to mutation resolvers as `ctx.clients.write`: the
   * host's caller writes (`callerWrite`), which sign no action for a caller.
   */
  writeClient: IReactorWriteClient;
  /**
   * The signer a request's caller delegated to this host, from its context;
   * a caller write signs with it. None: every action the host would build or
   * sign for a caller is refused.
   */
  delegatedSigner?: DelegatedSignerResolver;
  /**
   * @deprecated The facade over both halves. The manager does not read or
   * write through it; it is only handed to subgraphs as their deprecated
   * `reactorClient`.
   */
  reactorClient?: IReactorClient;
  relationalDb: IRelationalDb;
  analyticsStore: IAnalyticsStore;
  syncManager: ISyncManager;
  logger: ILogger;
  httpAdapter: IHttpAdapter;
  gatewayAdapter: IGatewayAdapter<Context>;
  authService?: AuthService;
  documentPermissionService?: DocumentPermissionService;
  /** Defaults to every flag on. */
  featureFlags?: GraphqlManagerFeatureFlags;
  /** Defaults to 4001. */
  port?: number;
  authorizationService: IAuthorizationService;
  /** Explicit plan and field allowlists for remote index access. */
  indexes?: IndexRoutesConfig;
  /** Resolvers dispatch to it for reactor-drive parents. */
  reactorDriveClient?: IDriveClient;
  /**
   * Type-neutral drive node reads behind the reactor subgraph's `driveNodes`,
   * `driveNode` and `driveDescendants`. Without it those fields refuse.
   */
  driveNodes?: IDriveNodeSource;
  syncServingGate?: SyncScopeGate;
  httpRoutes?: HttpRouteService;
  attachments?: IAttachmentClientProvider;
  inspection?: IReactorInspectionSource;
  /**
   * Handed to the core reactor subgraph only: its `jwtHandler` mints this
   * host's bearer for any audience. See `SubgraphArgs.remoteSync`.
   */
  remoteSync?: RemoteSyncSource;
  /**
   * Where drive ownership is looked up, past the read gate. Defaults to the
   * read client, which withholds a drive the host's own key may not read.
   */
  driveStore?: DriveStore;
  reportError?: ReportError;
  /**
   * How often the credentials of authenticated WebSocket connections are
   * re-verified; a connection whose credential no longer holds is closed.
   * Defaults to {@link DEFAULT_WS_CREDENTIAL_RECHECK_INTERVAL_MS}; `0` turns the
   * periodic sweep off, leaving only the re-check on invalidation.
   */
  wsCredentialRecheckIntervalMs?: number;
  /**
   * @experimental What admission does with a model that host validation
   * reports a finding for: `log` (the default) serves it and logs, `refuse`
   * leaves it out of the served schema and logs one refusal per model.
   */
  hostValidation?: HostValidationMode;
};

type TrackedOrigin = Exclude<
  SubgraphOrigin,
  typeof CORE_ORIGIN | typeof HOST_ORIGIN
>;

type PackageBatch = {
  routes: RouteBatch;
  staged: Map<string, { instance: ISubgraph; routes: RouteLease }>;
  restore: Map<ISubgraph, () => Promise<void>>;
};

type SiblingLookup = (name: string) => ISubgraph | undefined;

// Returning `false` closes 4403 with the reason `Forbidden`, so every refusal
// looks alike and a client cannot tell "sign in" from "that token is no good".

// An explicit close wins over the one graphql-ws would send, and carries a
// reason. Under `graphql-ws/use/ws` the connection is `ctx.extra`, whose
// `socket` is the `ws` WebSocket; narrowed here so the adapters keep passing a
// plain object through.
function refuseConnection(connection: WsConnection, reason: string): false {
  const { socket } = connection as {
    socket?: { close?: (code: number, reason: string) => void };
  };
  socket?.close?.(4403, reason);
  return false;
}

// The two halves of WebSocket auth: who is connected, and whether at all.

// graphql-ws calls `context` per operation and `onConnect` once per connection.

// A throw from `context` closes 4500, which clients treat as fatal; 4403 retries.

// So every refusal happens in `onConnect`, and `context` only reads the verdict.

// Admission matches HTTP: a bad bearer is refused, an absent one is no user.

// Anonymous is refused only under REQUIRE_AUTHENTICATED_CALLER, as for fetch.

// WS needs its own check: `ws` owns the upgrade, so the fetch chain never runs.

// Admitted anonymous connections authorize per document, as they do over SSE.
export function createWsAuthHandlers(opts: {
  authService?: AuthService;
  /** Re-verifies admitted connections and closes revoked ones. */
  credentialMonitor?: WsCredentialMonitor;
  /** Whether anonymous callers are refused; read at call time, not at build time. */
  requireAuthenticatedCaller: () => boolean;
  logger: ILogger;
  buildContext: (
    connectionParams: Record<string, unknown>,
    user?: User,
  ) => Context;
}): WsHandlers<Context> {
  const resolved = new WeakMap<WsConnection, User | undefined>();

  return {
    onConnect: async (connectionParams, connection) => {
      let user: User | null = null;

      if (opts.authService) {
        try {
          // graphql-ws/use/ws: the connection is `ctx.extra`, with the upgrade.
          const { request } = connection as { request?: RequestOrigin };
          user = await opts.authService.authenticateWebSocketConnection(
            connectionParams,
            request,
          );
        } catch (error) {
          // `warn`: the caller sent a bad token, the server is fine.
          opts.logger.warn(
            "Refusing WebSocket connection: @error",
            error instanceof Error ? error.message : error,
          );
          // A bearer for another host, or for none: the client must mint
          // another, not retry this one (F3g). Any other refusal closes with
          // a reason of its own, not the `bearer-rejected` a pre-F3g host
          // closes with, so the client does not take this host for one.
          const reason =
            error instanceof BearerRefusedError &&
            (error.reason === WS_CLOSE_REASON_AUDIENCE_MISMATCH ||
              error.reason === WS_CLOSE_REASON_AUDIENCE_MISSING)
              ? error.reason
              : WS_CLOSE_REASON_BEARER_REFUSED;
          return refuseConnection(connection, reason);
        }
      }

      if (user === null && opts.requireAuthenticatedCaller()) {
        opts.logger.warn(
          "Refusing anonymous WebSocket connection: an authenticated caller is required",
        );
        return refuseConnection(
          connection,
          WS_CLOSE_REASON_AUTHENTICATION_REQUIRED,
        );
      }

      resolved.set(connection, user ?? undefined);
      if (user) {
        opts.credentialMonitor?.track(connection, user);
      }
      return true;
    },

    context: (connectionParams, connection) =>
      Promise.resolve(
        opts.buildContext(connectionParams, resolved.get(connection)),
      ),
  };
}

export class GraphQLManager {
  private initialized = false;
  private coreSubgraphsMap = new Map<string, ISubgraph[]>();
  private contextFields: Record<string, any> = {};
  private readonly subgraphs = new Map<string, ISubgraph[]>();

  readonly #wsRouter: SubgraphWsRouter<ISubgraph, Context>;
  #authMiddleware: AuthFetchMiddleware | undefined;
  #requireAuthMiddleware: RequireAuthFetchMiddleware | undefined;
  #driveMiddleware: DriveFetchMiddleware | undefined;
  readonly driveOwnershipCache: DriveOwnershipCache;

  /** Cached document models for schema generation - updated on init and regenerate */
  private cachedDocumentModels: DocumentModelModule[] = [];

  /** Every model the reactor reported at the last fetch, admitted or not. */
  #fetchedModels: DocumentModelModule[] = [];

  private readonly subgraphHandlerCache = new Map<
    string,
    {
      handler: FetchHandler;
      release: () => void;
      schema: GraphQLSchema;
      subgraph: ISubgraph;
      generated: GeneratedDocumentModelTypes;
    }
  >();

  /** subgraphPath → the http adapter handle of its mounted route. */
  private readonly subgraphRouteHandles = new Map<string, AdapterRouteHandle>();

  /** Mounted SSE routes, keyed by path: the supergraph's and each subgraph's. */
  private readonly sseRouteHandles = new Map<string, AdapterRouteHandle>();
  readonly #sseStreams = new Map<string, SSEStreams>();
  readonly #subscriptionStop = new AbortController();

  /**
   * Origin → the subgraph instances registered from it. Core and host
   * subgraphs are not tracked. Tracks the package association so that
   * removed packages can be torn down (see unregisterPackage /
   * prunePackageSubgraphs).
   */
  private readonly packageSubgraphs = new Map<TrackedOrigin, Set<ISubgraph>>();

  readonly #origins = new WeakMap<ISubgraph, SubgraphOrigin>();
  readonly #routeLeases = new WeakMap<ISubgraph, RouteLease>();

  /**
   * Package → the supergraph and subgraph classes (by subgraph name) it last
   * provided, so a subgraph refused or evicted for its name can register once
   * the name is free. `refused` keeps each one's instance until it is set
   * up, so the next attempt reuses it and a refusal that still holds logs
   * once.
   */
  #packageClasses = new Map<
    string,
    {
      supergraph: string;
      classes: Map<string, SubgraphClass>;
      refused: Map<string, ISubgraph>;
      awaitingIndexes: Set<string>;
    }
  >();

  /** Registry changes run one at a time: a registration is admitted before
   * the awaits that complete it. */
  #registryChanges: Promise<unknown> = Promise.resolve();

  /** Active while a subgraph hook runs, so a registry change the hook makes
   * runs inline instead of waiting on the change that called the hook. Work
   * the hook detaches, such as a timer, enqueues as usual once the hook has
   * settled; while the hook is pending it cannot be told from awaited work
   * and runs inline too. */
  readonly #inHook = new AsyncLocalStorage<{
    active: boolean;
    lookup?: SiblingLookup;
  }>();

  #generatedTypes:
    | {
        models: DocumentModelModule[];
        types: GeneratedDocumentModelTypes;
        sdl: string;
      }
    | undefined;

  /** The scalars the package manager registered. */
  #scalarRegistry: ScalarRegistry = EMPTY_SCALAR_REGISTRY;

  /** The registered scalars the schema declares, resolves and reserves: those
   * whose name no registered core or host subgraph defines. */
  #scalars: ScalarRegistry = EMPTY_SCALAR_REGISTRY;

  /** Scalar refusals logged: name, package and the subgraph owning the name. */
  #scalarRefusals = new Set<string>();

  readonly #loggedScalarResolvers = new WeakMap<ISubgraph, Set<string>>();

  /** Generated types no document model contributes, but `IDocument`. */
  #modelFreeTypeNames: ReadonlySet<string> | undefined;

  readonly #usesModelTypesMemo = new WeakMap<ISubgraph, boolean>();

  /** Refusals logged: model id, source key and reason. */
  #refusals = new Set<string>();

  readonly #scalarBindings = new PackageScalarBindingLog();

  readonly #hostValidation: HostValidationMode;

  /** Host-validation refusals logged: model id, version and findings. */
  #hostRefusals = new Set<string>();

  readonly #schemaCache: DocumentModelSchemaCache;

  /** The schemas of the admitted document models. */
  #modelSchemas = new Map<DocumentModelModule, DocumentModelSchema>();

  /** Subgraphs excluded for a type collision, with the reason last logged. */
  readonly #loggedCollisions = new WeakMap<ISubgraph, string>();

  /** Supergraph exclusions for a lost claim, with the reason last logged. */
  readonly #loggedOwnershipExclusions = new WeakMap<ISubgraph, string>();

  readonly #claims = new WeakMap<
    ISubgraph,
    {
      typeDefs: DocumentNode;
      generated: GeneratedDocumentModelTypes;
      claims: SubgraphClaims;
    }
  >();

  /** Claim tie-break: kept across re-registration, so HMR keeps the owner. */
  readonly #registrationOrder = new RegistrationOrder();

  /** Per-subgraph handlers by name, before auth/drive middleware is applied,
   * for in-process queries by trusted internals. */
  readonly #internalSubgraphHandlers = new Map<
    string,
    { subgraph: ISubgraph; path: string; handler: FetchHandler }
  >();

  /**
   * Optional reactor-drive client. When the switchboard is configured with a
   * reactor-drive container, this is provided and the resolvers dispatch to
   * it for reactor-drive parents.
   */
  readonly reactorDriveClient?: IDriveClient;
  /** See {@link GraphQLManagerOptions.driveNodes}. */
  readonly driveNodes?: IDriveNodeSource;
  private readonly authorizationService: IAuthorizationService;
  /** Route service in use: the injected one, or one built on first need. */
  #fallbackRoutes: HttpRouteService | undefined;

  private readonly path: string;
  private readonly httpServer: http.Server;
  private readonly wsServer: WebSocketServer;
  readonly #readClient: IReactorReadClient;
  readonly #facade: IReactorClient | undefined;
  readonly #clients: RequestClientBinder;
  /** What a context carries before its operation is known: no write. */
  readonly #unboundClients: RequestClients;
  private readonly relationalDb: IRelationalDb;
  private readonly analyticsStore: IAnalyticsStore;
  private readonly syncManager: ISyncManager;
  private readonly logger: ILogger;
  private readonly httpAdapter: IHttpAdapter;
  private readonly gatewayAdapter: IGatewayAdapter<Context>;
  private readonly authService?: AuthService;
  readonly #credentialMonitor: WsCredentialMonitor | undefined;
  private readonly documentPermissionService?: DocumentPermissionService;
  private readonly featureFlags: GraphqlManagerFeatureFlags;
  private readonly port: number;
  private readonly syncServingGate?: SyncScopeGate;
  readonly #indexes: IndexHost;
  #routeWarnings = new Set<string>();
  readonly #publications = new WeakMap<ISubgraph, IndexPublication>();
  #servedPublications: readonly IndexPublication[] = [];
  #servedSchema?: GraphQLSchema;
  #composingPublications?: readonly IndexPublication[];
  private readonly httpRoutes?: HttpRouteService;
  private readonly attachments?: IAttachmentClientProvider;
  private readonly inspection?: IReactorInspectionSource;
  private readonly remoteSync?: RemoteSyncSource;
  readonly #reporting: RunDetachedOptions;

  constructor(options: GraphQLManagerOptions) {
    this.path = options.path;
    this.httpServer = options.httpServer;
    this.wsServer = options.wsServer;
    this.#readClient = withoutStandaloneIndexes(options.readClient);
    this.#facade =
      options.reactorClient && withoutStandaloneIndexes(options.reactorClient);
    this.#clients = new RequestClientBinder(
      this.#readClient,
      options.writeClient,
      options.delegatedSigner,
    );
    this.#unboundClients = this.#clients.unboundClients();
    this.relationalDb = options.relationalDb;
    this.analyticsStore = options.analyticsStore;
    this.syncManager = options.syncManager;
    this.logger = options.logger;
    this.httpAdapter = options.httpAdapter;
    this.gatewayAdapter = options.gatewayAdapter;
    this.authService = options.authService;
    this.#indexes = new IndexHost(
      {
        read: options.readClient,
        authorization: options.authorizationService,
        permissions: options.documentPermissionService,
        auth: options.authService,
      },
      options.indexes,
    );
    if (options.authService) {
      this.#credentialMonitor = new WsCredentialMonitor({
        authService: options.authService,
        intervalMs:
          options.wsCredentialRecheckIntervalMs ??
          DEFAULT_WS_CREDENTIAL_RECHECK_INTERVAL_MS,
        logger: options.logger,
      });
      this.#credentialMonitor.start();
    }
    this.documentPermissionService = options.documentPermissionService;
    this.featureFlags = options.featureFlags ?? DefaultFeatureFlags;
    const subgraph = !!this.featureFlags.enableDocumentModelSubgraphs;
    this.#schemaCache = new DocumentModelSchemaCache((model) =>
      buildDocumentModelSchema(model, { subgraph }),
    );
    this.port = options.port ?? 4001;
    this.authorizationService = options.authorizationService;
    this.reactorDriveClient = options.reactorDriveClient;
    this.driveNodes = options.driveNodes;
    this.syncServingGate = options.syncServingGate;
    this.httpRoutes = options.httpRoutes;
    this.attachments = options.attachments;
    this.inspection = options.inspection;
    this.remoteSync = options.remoteSync;
    this.#reporting = { logger: options.logger, report: options.reportError };
    this.#hostValidation = options.hostValidation ?? "log";

    this.driveOwnershipCache = new DriveOwnershipCache(
      options.driveStore ?? this.#readClient,
    );
    this.#wsRouter = new SubgraphWsRouter({
      order: (subgraphs) => this.#byClaimPriority(subgraphs),
      logger: this.logger,
    });
  }

  async init(
    coreSubgraphs: SubgraphClass[],
    authMiddleware?: AuthFetchMiddleware,
    requireAuthMiddleware?: RequireAuthFetchMiddleware,
    scalars: ScalarRegistry = EMPTY_SCALAR_REGISTRY,
  ) {
    this.#scalarRegistry = scalars;
    await this.#syncScalars();
    this.#authMiddleware = authMiddleware;
    this.#requireAuthMiddleware = requireAuthMiddleware;
    this.logger.debug(`Initializing Subgraph Manager...`);

    await this.driveOwnershipCache.init();
    this.#driveMiddleware = createDriveFetchMiddleware(
      this.driveOwnershipCache,
    );
    this.logger.debug(
      `Drive ownership cache populated with ${this.driveOwnershipCache.size()} drives`,
    );

    // check if Document Drive model is available
    const modulesResult = await this.#readClient.getDocumentModelModules();
    const models = modulesResult.results;
    this.#fetchedModels = models;

    const driveModel = models.find(
      (it: DocumentModelModule) =>
        it.documentModel.global.name === "DocumentDrive",
    );
    if (!driveModel) {
      throw new Error("DocumentDrive model required");
    }

    await this.gatewayAdapter.start(this.httpServer);

    this.httpAdapter.setupMiddleware({ bodyLimit: "50mb" });

    // Register REST endpoint for drive info as a framework-agnostic FetchHandler.
    // posix.join, not join: these are URL routes, and on Windows path.join
    // would emit backslashes, mounting the route at "\d\:drive" so every
    // request 404s.
    const driveRoutePath = path.posix.join(this.path, "d/:drive");
    const driveMatcher = match<{ drive: string }>(driveRoutePath);
    const driveInfoHandler = async (request: Request): Promise<Response> => {
      const url = new URL(request.url);
      const matched = driveMatcher(url.pathname);
      const driveIdOrSlug = matched ? matched.params.drive : undefined;

      if (!driveIdOrSlug) {
        return Response.json(
          { error: "Drive ID or slug is required" },
          { status: 400 },
        );
      }

      const user = getAuthContext(request)?.user;
      // ACCESS=licensed: discovery is not the exception it is elsewhere; a
      // host that serves only licence holders has nothing for anonymous callers.
      if (!user && this.authService?.refusesAnonymousCallers) {
        return Response.json(
          { error: "Authentication required" },
          { status: 401 },
        );
      }
      try {
        // Read as the caller, so a drive whose domain it may not read serves
        // its header alone; discovery must still reach graphqlEndpoint.
        const driveDoc = await this.#readClient.get<DocumentDriveDocument>(
          driveIdOrSlug,
          { subject: callerSubject(user) },
        );

        // Drive metadata is a document read, so it answers to the same
        // authorization as every GraphQL read (`assertCanReadCanonical`).
        // 404 rather than 403: a caller who may not read the drive must not
        // be able to tell "protected" from "does not exist" by probing slugs.
        const canRead = await this.authorizationService.canRead(
          driveDoc.header.id as CanonicalDocumentId,
          user?.address,
        );
        if (!canRead) {
          this.logger.debug(`Drive read refused: ${driveIdOrSlug}`);
          return Response.json({ error: "Drive not found" }, { status: 404 });
        }

        const forwardedProto = request.headers
          .get("x-forwarded-proto")
          ?.split(",")[0]
          .trim();
        const protocol =
          (forwardedProto ?? url.protocol.replace(":", "")) + ":";
        const forwardedHost = request.headers
          .get("x-forwarded-host")
          ?.split(",")[0]
          .trim();
        const host = forwardedHost ?? request.headers.get("host") ?? "";
        const forwardedPrefix =
          request.headers
            .get("x-forwarded-prefix")
            ?.split(",")[0]
            .trim()
            .replace(/\/$/, "") ?? "";
        const localBase = this.path === "/" ? "" : this.path;
        const basePath = forwardedPrefix + localBase;
        const graphqlEndpoint = `${protocol}//${host}${basePath}/graphql/r`;

        // Absent when the gate stripped it.
        const global = (driveDoc.state as Partial<typeof driveDoc.state>)
          .global;
        return Response.json({
          id: driveDoc.header.id,
          slug: driveDoc.header.slug,
          meta: driveDoc.header.meta,
          name: global?.name || driveDoc.header.name,
          icon: global?.icon ?? undefined,
          ...(graphqlEndpoint && { graphqlEndpoint }),
        });
      } catch (error: unknown) {
        this.logger.debug(
          "Drive not found: @drive (@error)",
          driveIdOrSlug,
          error,
        );
        return Response.json({ error: "Drive not found" }, { status: 404 });
      }
    };

    // Identity resolution only — deliberately not the full
    // `#composeFetchMiddleware` chain. Drive discovery is the one read a
    // client makes before it can authenticate anything: Connect reads
    // `graphqlEndpoint` from here to register the sync remote, so a blanket
    // require-auth gate would leave an anonymous caller unable to ever reach
    // the authenticated surface. The bearer is read when present (an invalid
    // one is still a 401 from the auth middleware) and the drive is then
    // authorized individually, above. The drive-shard middleware is skipped
    // too: any healthy backend can answer this route.
    this.httpAdapter.mount(
      driveRoutePath,
      this.#authMiddleware
        ? this.#authMiddleware(driveInfoHandler)
        : driveInfoHandler,
    );
    this.logger.info(`Registered REST endpoint: GET ${driveRoutePath}`);

    await this.#setupCoreSubgraphs("graphql", coreSubgraphs, models);

    if (this.featureFlags.enableDocumentModelSubgraphs) {
      await this.#setupDocumentModelSubgraphs(
        "graphql",
        this.cachedDocumentModels,
      );
    }
    // An unbuilt subgraph claims nothing, so build before the supergraph.
    await this.#setupSubgraphs(this.subgraphs);

    // The caller refreshes it once packages are in: composing is the slowest
    // part of a boot, and doing it here as well would only repeat this one.
    await this.#createSupergraphGateway();
  }

  /** Rejects when the rebuild fails; the next change retries it. */
  async applyScalarRegistry(scalars: ScalarRegistry): Promise<void> {
    if (scalars === this.#scalarRegistry) return;
    if (this.#inHook.getStore()?.active) {
      // The outer change admits the scalars when it ends.
      this.#scalarRegistry = scalars;
      return;
    }
    await this.#enqueue(async () => {
      this.#scalarRegistry = scalars;
      await this.#syncScalars();
    });
  }

  /** Admit the scalars against the registered subgraphs and, once models are
   * served, rebuild against them if they changed. */
  async #syncScalars(): Promise<void> {
    if (this.#isClosing()) return;
    const admitted = this.#admitScalars();
    if (admitted === this.#scalars) return;
    const previous = this.#scalars;
    this.#scalars = admitted;
    if (!this.initialized) return;
    try {
      if (this.featureFlags.enableDocumentModelSubgraphs) {
        await this.#regenerateDocumentModelSubgraphs();
      } else {
        // Without model subgraphs the models stay as fetched at startup.
        this.cachedDocumentModels = this.#admitModels(this.#fetchedModels);
        this.#scheduleRouterUpdate();
      }
    } catch (error) {
      // The next change sees the scalars as unapplied and rebuilds again.
      this.#scalars = previous;
      throw error;
    }
    // A hook run by the rebuild may have registered a subgraph that takes a
    // scalar's name; admit again until nothing changes.
    await this.#syncScalars();
  }

  /** The registered scalars whose name no registered core or host subgraph
   * defines; that subgraph keeps the name. Package subgraphs reserve nothing.
   * Each refusal logs once until it goes away. */
  #admitScalars(): ScalarRegistry {
    const registered = { names: new Set(this.#scalarRegistry.keys()) };
    const subgraphs = new Set(
      [this.coreSubgraphsMap, this.subgraphs].flatMap((map) =>
        Array.from(map.values()).flat(),
      ),
    );
    const owners = new Map<string, ISubgraph>();
    for (const subgraph of subgraphs) {
      const origin = this.#originOf(subgraph);
      if (origin !== CORE_ORIGIN && origin !== HOST_ORIGIN) continue;
      for (const name of findSubgraphTypeCollisions(
        registered,
        subgraph.typeDefs,
      )) {
        if (!owners.has(name)) owners.set(name, subgraph);
      }
    }
    const admitted = new Map<string, RegisteredScalar>();
    const logged = new Set<string>();
    for (const [name, scalar] of this.#scalarRegistry) {
      const owner = owners.get(name);
      if (!owner) {
        admitted.set(name, scalar);
        continue;
      }
      const refusal = `${name}\n${scalar.packageName}\n${owner.name}`;
      logged.add(refusal);
      if (this.#scalarRefusals.has(refusal)) continue;
      this.logger.error(
        "Refusing scalar @scalar of package @package: subgraph @subgraph defines a type of that name",
        name,
        scalar.packageName,
        owner.name,
      );
    }
    this.#scalarRefusals = logged;
    return sameScalarRegistry(admitted, this.#scalars)
      ? this.#scalars
      : admitted;
  }

  /**
   * Regenerate document model subgraphs when models are dynamically loaded.
   * Fetches current modules from reactor client (source of truth).
   */
  async regenerateDocumentModelSubgraphs(): Promise<void> {
    await this.#serialize(async () => {
      this.#checkInstalledPublications();
      if (this.featureFlags.enableDocumentModelSubgraphs) {
        await this.#regenerateDocumentModelSubgraphs();
      } else if (
        Array.from(this.#packageClasses.values()).some(
          (p) => p.awaitingIndexes.size,
        )
      ) {
        await this.#restorePackageSubgraphs();
        this.#scheduleRouterUpdate();
      }
    });
  }

  #checkInstalledPublications() {
    try {
      const warnings = this.#indexes.planRouteIssues();
      for (const issue of warnings)
        if (!this.#routeWarnings.has(issue))
          this.logger.warn("PH-DM-INDEX-BINDING: @issue", issue);
      this.#routeWarnings = warnings;
    } catch (error) {
      this.logger.error(
        "Unable to validate configured index routes: @error",
        error,
      );
    }

    for (const instance of new Set(this.#getAllSubgraphs().values())) {
      const publication = this.#publications.get(instance);
      if (!publication) continue;
      const origin = this.#originOf(instance);
      if (
        typeof origin === "string" &&
        this.#packageClasses.get(origin)?.awaitingIndexes.has(instance.name)
      )
        continue;
      try {
        this.#indexes.validatePublication(publication);
      } catch (error) {
        if (!this.#indexes.suspended(publication))
          this.logger.error(
            "Suspending index fields on @subgraph: @error",
            publication.name,
            error,
          );
        this.#indexes.suspend(
          publication,
          error instanceof IndexPublicationUnavailable
            ? error.publication
            : undefined,
        );
      }
    }
  }

  async #regenerateDocumentModelSubgraphs(): Promise<void> {
    try {
      const modulesResult = await this.#readClient.getDocumentModelModules();
      const models = modulesResult.results;
      this.#fetchedModels = models;
      this.cachedDocumentModels = this.#admitModels(models);

      const registeredNames = await this.#setupDocumentModelSubgraphs(
        "graphql",
        this.cachedDocumentModels,
      );
      // A model removed since the last regeneration (e.g. its package was
      // uninstalled) must lose its subgraph; replacing alone would keep it.
      await this.#pruneOrigin(DOCUMENT_MODEL_ORIGIN, registeredNames);
      await this.#restorePackageSubgraphs();
      this.#scheduleRouterUpdate();
      this.logger.info(
        "Regenerated document model subgraphs with @count models",
        models.length,
      );
    } catch (error) {
      this.logger.error(
        "Failed to regenerate document model subgraphs: @error",
        error,
      );
      throw error;
    }
  }

  async #setupCoreSubgraphs(
    supergraph: string,
    coreSubgraphs: SubgraphClass[],
    models: DocumentModelModule[],
  ) {
    for (const subgraph of coreSubgraphs) {
      try {
        await this.registerSubgraph(subgraph, supergraph, true);
      } catch (error) {
        this.logger.error(
          "Failed to setup core subgraph @subgraph: @error",
          subgraph.name,
          error,
        );
      }
    }

    // Core types take precedence: models are admitted against them once they
    // are registered, before any schema is built.
    this.cachedDocumentModels = this.#admitModels(models);
    return this.#setupSubgraphs(this.coreSubgraphsMap);
  }

  /** Models whose schemas build and take no reserved name. */
  #admitModels(models: DocumentModelModule[]): DocumentModelModule[] {
    const reserved = new Map(
      reservedTypeNames(
        Array.from(this.coreSubgraphsMap.values(), (subgraphs) =>
          subgraphs.map((subgraph) => subgraph.typeDefs),
        ).flat(),
      ),
    );
    for (const name of this.#scalars.keys()) reserved.set(name, true);
    const { admitted, schemas, refusals } = admitDocumentModels(
      this.#schemaCache.resolve(this.#hostValidated(models)),
      reserved,
    );
    const logged = new Set<string>();
    for (const refused of refusals) {
      const id = refused.model.documentModel.global.id;
      const refusal = `${id}\n${refused.key}\n${refused.reason}`;
      logged.add(refusal);
      if (this.#refusals.has(refusal)) continue;
      const versions = refused.everyVersion
        ? "every version"
        : "an older version";
      this.logger.error(
        refused.subgraphOnly
          ? `Refusing the subgraph of ${versions} of document model @documentType: @reason`
          : `Refusing ${versions} of document model @documentType from the GraphQL schema: @reason`,
        id,
        `version ${refused.version} ${refused.reason}`,
      );
    }
    this.#refusals = logged;
    this.#modelSchemas = schemas;
    this.#scalarBindings.report(admitted, this.#scalars, this.logger);
    return admitted;
  }

  /** Under `hostValidation: "refuse"`, the models host validation finds
   * nothing in. Each refusal logs once until it goes away. */
  #hostValidated(models: DocumentModelModule[]): DocumentModelModule[] {
    if (this.#hostValidation === "log") return models;
    const logged = new Set<string>();
    const kept = models.filter((model) => {
      const { findings } = validateDocumentModelsForHost(
        [model],
        this.#scalars,
      );
      if (findings.length === 0) return true;
      const id = model.documentModel.global.id;
      const reasons = findings.map(describeHostValidationFinding).join("; ");
      const refusal = `${id}\n${model.version}\n${reasons}`;
      logged.add(refusal);
      if (!this.#hostRefusals.has(refusal)) {
        this.logger.error(
          model.version === undefined
            ? "Refusing document model @documentType from the GraphQL schema: @reasons"
            : `Refusing version ${model.version} of document model @documentType from the GraphQL schema: @reasons`,
          id,
          reasons,
        );
      }
      return false;
    });
    this.#hostRefusals = logged;
    return kept;
  }

  async #setupDocumentModelSubgraphs(
    supergraph: string,
    documentModels: DocumentModelModule[],
  ): Promise<Set<string>> {
    const registeredNames = new Set<string>();

    for (const { model: documentModel, types } of documentModelSubgraphSources(
      documentModels,
      this.#modelSchemas,
    )) {
      try {
        const subgraphInstance = new DocumentModelSubgraph(
          documentModel,
          {
            http: this.scopeForPackage(CORE_PACKAGE_NAME),
            relationalDb: this.relationalDb,
            analyticsStore: this.analyticsStore,
            readClient: this.#readClient,
            reactorClient: this.#facade,
            graphqlManager: this,
            syncManager: this.syncManager,
            path: this.path,
            documentPermissionService: this.documentPermissionService,
            authorizationService: this.authorizationService,
            syncServingGate: this.syncServingGate,
            attachments: this.attachments,
            inspection: this.inspection,
          },
          types,
        );

        const registered = await this.#addSubgraphInstance(
          subgraphInstance,
          supergraph,
          false,
          DOCUMENT_MODEL_ORIGIN,
        );
        if (registered) registeredNames.add(registered.name);
      } catch (error) {
        this.logger.error(
          "Failed to setup document model subgraph for @documentType: @error",
          documentModel.documentModel.global.id,
          error instanceof Error ? error.message : error,
        );
        this.logger.debug("@error", error);
      }
    }

    // Mounted by the next router update.
    return registeredNames;
  }

  /** The first subgraph named `name` in `subgraphsMap`. */
  #findByName(
    subgraphsMap: Map<string, ISubgraph[]>,
    name: string,
  ): ISubgraph | undefined {
    for (const subgraphs of subgraphsMap.values()) {
      const found = subgraphs.find((it) => it.name === name);
      if (found) return found;
    }
    return undefined;
  }

  /**
   * Runs a query against one registered subgraph in process, as `user`:
   * the same resolvers, the same request context and the same
   * authenticated-caller floor an HTTP request to `/graphql/<name>` gets,
   * without HTTP. For a host-side caller that acts for a principal (the
   * workflow runtime, for a piece's index lookup as the run's user).
   *
   * Only `query` operations: a mutation is a write, and writes go through
   * the write half, which signs and journals them.
   */
  async executeSubgraph(
    name: string,
    request: HostedQuery,
  ): Promise<HostedResult> {
    const entry = this.#internalSubgraphHandlers.get(name);
    if (!entry) {
      throw new Error(
        this.getSubgraphByName(name)
          ? `Subgraph "${name}" is registered but has no handler yet`
          : `Unknown subgraph: ${name}`,
      );
    }
    if (this.#requireAuthMiddleware !== undefined && !request.user) {
      throw new AuthenticationRequiredError();
    }
    return executeHostedQuery(
      name,
      new URL(entry.path, `http://localhost:${this.port}/`),
      entry.handler,
      request,
      this.authorizationService.config.admins,
      this.authService !== undefined,
    );
  }

  /** Every registered subgraph named `name`, core or not, in any bucket: the
   * in-process handler map is keyed by bare name, so a name has one owner. */
  #holdersOf(name: string): Set<ISubgraph> {
    const holders = new Set<ISubgraph>();
    for (const subgraphsMap of [this.coreSubgraphsMap, this.subgraphs]) {
      for (const subgraphs of subgraphsMap.values()) {
        for (const subgraph of subgraphs) {
          if (subgraph.name === name) holders.add(subgraph);
        }
      }
    }
    return holders;
  }

  /** Buckets whose mount paths a registration into `supergraph` occupies: a
   * named supergraph's subgraphs are mounted under `graphql` as well. */
  #mountBuckets(supergraph: string): string[] {
    return supergraph === "" || supergraph === "graphql"
      ? [supergraph]
      : [supergraph, "graphql"];
  }

  #generated(): GeneratedDocumentModelTypes {
    const previous = this.#generatedTypes;
    const sameScalars = previous?.types.scalars === this.#scalars;
    if (previous?.models === this.cachedDocumentModels && sameScalars) {
      return previous.types;
    }
    const types = getGeneratedDocumentModelTypes(
      this.cachedDocumentModels,
      this.#modelSchemas,
      this.#scalars,
    );
    const sdl = print({ kind: Kind.DOCUMENT, definitions: types.definitions });
    this.#generatedTypes = {
      models: this.cachedDocumentModels,
      types: previous?.sdl === sdl && sameScalars ? previous.types : types,
      sdl,
    };
    return this.#generatedTypes.types;
  }

  #schemaOptions(subgraph: ISubgraph): SubgraphSchemaOptions {
    return {
      generated: this.#generated(),
      ownTypeNames:
        subgraph instanceof DocumentModelSubgraph
          ? subgraph.generatedTypeNames
          : undefined,
    };
  }

  #warnAuthoredScalarResolvers(subgraph: ISubgraph): void {
    let logged = this.#loggedScalarResolvers.get(subgraph);
    if (!logged) {
      logged = new Set();
      this.#loggedScalarResolvers.set(subgraph, logged);
    }
    for (const scalar of Object.keys(subgraph.resolvers)) {
      if (!this.#scalars.has(scalar)) continue;
      if (logged.has(scalar)) continue;
      logged.add(scalar);
      this.logger.warn(
        "Subgraph @name provides its own resolver for registered scalar @scalar; the registered validation is not applied.",
        subgraph.name,
        scalar,
      );
    }
  }

  /** Whether `subgraph`'s own typeDefs refer to a document model's types. */
  #usesModelTypes(subgraph: ISubgraph): boolean {
    const memo = this.#usesModelTypesMemo.get(subgraph);
    if (memo !== undefined) return memo;
    if (!this.#modelFreeTypeNames) {
      const names = new Set(getGeneratedDocumentModelTypes([]).names);
      names.delete("IDocument");
      this.#modelFreeTypeNames = names;
    }
    const modelFree = this.#modelFreeTypeNames;
    const own = typeDefinitionNames(subgraph.typeDefs);
    const referenced: string[] = [];
    const collect = (node: { name: { value: string } }) => {
      referenced.push(node.name.value);
    };
    visit(subgraph.typeDefs, {
      NamedType: collect,
      ScalarTypeExtension: collect,
      ObjectTypeExtension: collect,
      InterfaceTypeExtension: collect,
      UnionTypeExtension: collect,
      EnumTypeExtension: collect,
      InputObjectTypeExtension: collect,
    });
    const uses = referenced.some(
      (name) =>
        !own.has(name) &&
        !modelFree.has(name) &&
        !NON_MODEL_TYPE_NAMES.has(name),
    );
    this.#usesModelTypesMemo.set(subgraph, uses);
    return uses;
  }

  /** The generated type names `subgraph` redefines under the current models.
   * A core or host subgraph takes a registered scalar's name instead. */
  #typeCollisions(
    subgraph: ISubgraph,
    origin = this.#originOf(subgraph),
  ): string[] {
    try {
      const collisions = findSubgraphTypeCollisions(
        this.#generated(),
        subgraph.typeDefs,
        this.#schemaOptions(subgraph).ownTypeNames,
      );
      if (
        (origin !== CORE_ORIGIN && origin !== HOST_ORIGIN) ||
        !collisions.some((name) => this.#scalars.has(name))
      ) {
        return collisions;
      }
      const modelTypes = getGeneratedDocumentModelTypes(
        this.cachedDocumentModels,
        this.#modelSchemas,
      ).names;
      return collisions.filter(
        (name) => !this.#scalars.has(name) || modelTypes.has(name),
      );
    } catch {
      // Malformed typeDefs fail where the schema is built, and are logged there.
      return [];
    }
  }

  /** Whether a model loaded since registration collides with `subgraph`'s
   * types. Each new collision is logged once. */
  #isExcludedForTypes(subgraph: ISubgraph): boolean {
    const collisions = this.#typeCollisions(subgraph);
    if (collisions.length === 0) {
      this.#loggedCollisions.delete(subgraph);
      return false;
    }
    const reason = new SubgraphTypeCollisionError(collisions).message;
    if (this.#loggedCollisions.get(subgraph) !== reason) {
      this.#loggedCollisions.set(subgraph, reason);
      this.logger.error(
        "Excluding subgraph @name: @error",
        subgraph.name,
        reason,
      );
    }
    return true;
  }

  /** Whether `instance` may register, and what it replaces or evicts. */
  #admit(
    instance: ISubgraph,
    origin: SubgraphOrigin,
  ):
    | { action: "skip"; existing: ISubgraph }
    | { action: "reject" }
    | { action: "add"; replaces: ISubgraph[]; evicts: ISubgraph[] } {
    const admission = decideAdmission(
      instance,
      origin,
      Array.from(this.#holdersOf(instance.name), (holder) => ({
        holder,
        origin: this.#originOf(holder),
      })),
      () => this.#typeCollisions(instance, origin),
    );
    switch (admission.action) {
      case "skip":
        return { action: "skip", existing: instance };
      case "add":
        return admission;
    }
    switch (admission.reason) {
      case "core name":
        this.logger.error(
          "Rejecting subgraph @name: name is reserved by a registered core subgraph",
          instance.name,
        );
        break;
      case "rank":
        this.logger.error(
          "Rejecting subgraph @name from @origin: name is taken by a subgraph from @existing",
          instance.name,
          describeOrigin(origin),
          describeOrigin(admission.holderOrigin),
        );
        break;
      case "collision": {
        const reason = new SubgraphTypeCollisionError(admission.collisions)
          .message;
        if (this.#loggedCollisions.get(instance) !== reason) {
          this.#loggedCollisions.set(instance, reason);
          this.logger.error(
            "Rejecting subgraph @name: @error",
            instance.name,
            reason,
          );
        }
        break;
      }
    }
    return { action: "reject" };
  }

  #originOf(instance: ISubgraph): SubgraphOrigin {
    return this.#origins.get(instance) ?? HOST_ORIGIN;
  }

  async #addSubgraphInstance(
    subgraphInstance: ISubgraph,
    supergraph = "",
    core = false,
    origin: SubgraphOrigin = HOST_ORIGIN,
    batch?: PackageBatch,
  ) {
    if (this.#isClosing()) return;
    if (core) origin = CORE_ORIGIN;
    // A `Subgraph` instance is checked here too: registerSubgraphInstance
    // and restoring a refused instance construct nothing.
    const checked = checkSubgraphClass(subgraphInstance, "construction");
    this.#checkReplacement(checked, origin);
    // Rejections log rather than throw - package registration runs from a
    // detached async closure in server.ts, where a throw is an unhandled
    // rejection that takes the host down.
    const admission = this.#admit(subgraphInstance, origin);
    if (admission.action === "reject") return undefined;
    if (admission.action === "skip") {
      this.logger.debug(
        `Skipping duplicate subgraph: ${subgraphInstance.name}`,
      );
      return admission.existing;
    }

    const { replaces, evicts } = admission;
    const routes = this.#routeLeases.get(subgraphInstance);
    // Typed subgraphs have their schema and resolvers fixed at construction.
    // Build the replacement while the last checked instance is still active.
    const staged = new Set<ISubgraph>();
    const mountedBuckets = new Set<string>();
    for (const replaced of replaces) {
      if (routes && this.#originOf(replaced) === origin && !evicts.length) {
        // Setup can have registered HTTP routes even before the first
        // debounced router refresh mounted a GraphQL handler.
        staged.add(replaced);
        if (
          !hasSubgraphProtocol(subgraphInstance) ||
          !hasSubgraphProtocol(replaced)
        )
          continue;
        for (const bucket of this.#mountBuckets(supergraph)) {
          const path = this.#getSubgraphPath(replaced, bucket);
          if (this.subgraphHandlerCache.get(path)?.subgraph === replaced) {
            mountedBuckets.add(bucket);
          }
        }
      }
      if (!staged.has(replaced)) await this.#removeSubgraphInstance(replaced);
    }
    if (typeof origin === "string") {
      const refused = this.#packageClasses.get(origin)?.refused;
      if (refused?.get(subgraphInstance.name) === subgraphInstance) {
        refused.delete(subgraphInstance.name);
      }
    }

    if (this.#isClosing()) return;
    if (checked) this.#publications.set(subgraphInstance, checked);
    const prepared = mountedBuckets.size
      ? await this.#prepareSubgraph(subgraphInstance, origin, true).catch(
          (error: unknown) => {
            this.logger.error(
              "Failed to prepare replacement for @name, keeping the previous handler: @error",
              subgraphInstance.name,
              error,
            );
            return undefined;
          },
        )
      : undefined;
    if (mountedBuckets.size && !prepared) {
      routes?.close();
      return staged.values().next().value;
    }
    if (this.#isClosing()) {
      prepared?.release();
      routes?.close();
      return;
    }

    const reject = async (error: unknown) => {
      prepared?.release();
      if (routes) {
        await this.#disconnect(subgraphInstance);
        routes.close();
        const restore = () =>
          this.#restoreReplacement(staged, subgraphInstance, error);
        if (batch) batch.restore.set(subgraphInstance, restore);
        else await restore();
      } else if (typeof origin === "string") {
        await this.#disconnect(subgraphInstance);
      }
    };
    // Earlier siblings may still be awaiting a route handoff. A setup that
    // captured such an instance must roll back if the handoff is rejected.
    const dependencies = new Set<RouteLease>();
    const lookup = (name: string) => {
      const sibling = batch?.staged.get(name);
      if (sibling) dependencies.add(sibling.routes);
      return sibling?.instance;
    };
    const setup = async () => {
      for (const previous of staged) await this.#disconnect(previous);
      routes?.stage(this.#leasesFor(staged), batch?.routes);
      return this.#setupSubgraph(subgraphInstance, origin, lookup);
    };
    const pending = await setup().catch(async (error: unknown) => {
      await reject(error);
      throw error;
    });

    // After setup, so a subgraph that fails to set up leaves the holder.
    for (const evicted of evicts) {
      this.logger.error(
        "Evicting subgraph @name from @existing: @origin outranks it",
        subgraphInstance.name,
        describeOrigin(this.#originOf(evicted)),
        describeOrigin(origin),
      );
      await this.#removeSubgraphInstance(evicted);
    }

    if (this.#isClosing()) {
      if (routes) await reject(new Error("Shutting down"));
      else await this.#removeSubgraphInstance(subgraphInstance);
      return;
    }

    const register = () => {
      // Route disposal, registration and mount must complete in one turn.
      for (const previous of staged) this.#forgetSubgraph(previous);
      const active = this.#publications.get(subgraphInstance);
      if (active && pending.length) {
        for (const change of pending) {
          this.logger.error(
            "Suspending index field during replacement: @error",
            change,
          );
        }
        this.#indexes.suspend(active, active);
      }
      const subgraphsMap = core ? this.coreSubgraphsMap : this.subgraphs;
      for (const bucket of this.#mountBuckets(supergraph)) {
        const subgraphs = subgraphsMap.get(bucket);
        if (subgraphs) {
          subgraphs.push(subgraphInstance);
        } else if (bucket === supergraph) {
          subgraphsMap.set(bucket, [subgraphInstance]);
        }
      }

      this.#origins.set(subgraphInstance, origin);
      this.#registrationOrder.record(origin, subgraphInstance.name);
      if (origin !== HOST_ORIGIN && origin !== CORE_ORIGIN) {
        let instances = this.packageSubgraphs.get(origin);
        if (!instances) {
          instances = new Set();
          this.packageSubgraphs.set(origin, instances);
        }
        instances.add(subgraphInstance);
      }
      if (prepared) {
        try {
          for (const bucket of mountedBuckets) prepared.mount(bucket);
        } finally {
          prepared.release();
        }
      }
      this.logger.info(
        `${replaces.length + evicts.length > 0 ? "Replaced" : "Registered"} ${this.path.endsWith("/") ? this.path : this.path + "/"}${supergraph ? supergraph + "/" : ""}${subgraphInstance.name} subgraph.`,
      );
    };

    if (
      routes &&
      batch &&
      (routes.pending.size || routes.retiring.size || dependencies.size)
    ) {
      batch.staged.set(subgraphInstance.name, {
        instance: subgraphInstance,
        routes,
      });
      batch.routes.stage({
        routes,
        dependencies,
        accept: register,
        reject: async (error) => {
          await reject(error);
          if (this.#isClosing()) return;
          this.logger.error(
            "Failed to register subgraph @name from @package: @error",
            subgraphInstance.name,
            origin,
            error,
          );
        },
      });
    } else {
      try {
        routes?.commit();
      } catch (error) {
        await reject(error);
        throw error;
      }
      register();
    }
    return subgraphInstance;
  }

  async #setupSubgraph(
    instance: ISubgraph,
    origin: SubgraphOrigin,
    lookup?: SiblingLookup,
  ) {
    await this.#runHook(instance, "onSetup", lookup);
    if (this.#isClosing()) return [];
    const publication = checkSubgraphClass(instance, "setup");
    const prepared = this.#publications.get(instance);
    if (prepared?.signature !== publication?.signature) {
      throw new Error("PH-DM-INDEX-BINDING: Publication changed during setup.");
    }
    if (publication && !this.gatewayAdapter.supergraphSchema) {
      throw new Error(
        "PH-DM-INDEX-BINDING: this gateway cannot enforce caller-specific discovery.",
      );
    }
    return this.#checkReplacement(publication, origin);
  }

  *#leasesFor(instances: Iterable<ISubgraph>) {
    for (const instance of instances) {
      const lease = this.#routeLeases.get(instance);
      if (lease?.active.size) yield lease;
    }
  }

  async #restoreReplacement(
    previous: ReadonlySet<ISubgraph>,
    next: ISubgraph,
    error: unknown,
  ) {
    if (this.#isClosing()) {
      for (const instance of previous) this.#forgetSubgraph(instance);
      return;
    }
    try {
      for (const instance of previous) {
        const lease = this.#routeLeases.get(instance);
        lease?.restore();
        await this.#runHook(instance, "onSetup");
        const verified = checkSubgraphClass(instance, "setup");
        if (verified?.signature !== this.#publications.get(instance)?.signature)
          throw new Error(
            "PH-DM-INDEX-BINDING: Restored publication changed during setup.",
            { cause: error },
          );
        lease?.commit();
      }
    } catch (restoreError) {
      for (const instance of previous)
        await this.#removeSubgraphInstance(instance);
      this.logger.error(
        "Failed to restore @name after a rejected update: @error",
        next.name,
        restoreError,
      );
    }
  }

  /**
   * Take `instance` off the mount paths of `buckets`. It is torn down
   * entirely unless it is still registered in another bucket.
   */
  async #detachSubgraph(instance: ISubgraph, buckets: readonly string[]) {
    const elsewhere = [this.coreSubgraphsMap, this.subgraphs].some((map) =>
      Array.from(map).some(
        ([bucket, subgraphs]) =>
          !buckets.includes(bucket) && subgraphs.includes(instance),
      ),
    );
    if (!elsewhere) {
      return this.#removeSubgraphInstance(instance);
    }
    for (const subgraphsMap of [this.coreSubgraphsMap, this.subgraphs]) {
      for (const bucket of buckets) {
        const subgraphs = subgraphsMap.get(bucket);
        if (!subgraphs?.includes(instance)) continue;
        subgraphsMap.set(
          bucket,
          subgraphs.filter((it) => it !== instance),
        );
        this.#unmountSubgraph(instance, bucket);
      }
    }
  }

  /** Unmount what `instance` serves at its path in `bucket`: route, handler
   * cache, SSE route, WebSocket route and in-process handler. A rebuild keeps
   * open WebSocket and SSE subscriptions; otherwise they complete. */
  #unmountSubgraph(instance: ISubgraph, bucket: string, rebuild = false): void {
    const subgraphPath = this.#getSubgraphPath(instance, bucket);
    const cached = this.subgraphHandlerCache.get(subgraphPath);
    if (cached?.subgraph !== instance) return;
    this.subgraphHandlerCache.delete(subgraphPath);
    cached.release();

    const routeHandle = this.subgraphRouteHandles.get(subgraphPath);
    if (routeHandle !== undefined) {
      routeHandle.dispose();
      this.subgraphRouteHandles.delete(subgraphPath);
    }
    this.#disposeSSERoute(subgraphPath);

    const internalHandler = this.#internalSubgraphHandlers.get(instance.name);
    if (internalHandler?.path === subgraphPath) {
      this.#internalSubgraphHandlers.delete(instance.name);
    }

    if (rebuild) return;
    this.#wsRouter.delete(subgraphPath, instance);
    const streams = this.#sseStreams.get(subgraphPath);
    this.#sseStreams.delete(subgraphPath);
    void streams?.end();
    const supergraphPath = path.posix.join(this.path, "graphql");
    void this.#sseStreams.get(supergraphPath)?.end(subgraphPath);
  }

  /**
   * Tear down a subgraph instance: disconnect it, drop it from every
   * bucket, unmount its route, dispose its WebSocket handler, and remove
   * its internal handler. Used when a subgraph is replaced or its package
   * is removed; #setupSubgraphs then never re-mounts it.
   */
  async #removeSubgraphInstance(instance: ISubgraph) {
    await this.#disconnect(instance);
    this.#forgetSubgraph(instance);
  }

  async #disconnect(instance: ISubgraph) {
    this.#routeLeases.get(instance)?.freeze();
    try {
      await this.#runHook(instance, "onDisconnect");
    } catch (error) {
      this.logger.error(
        "Error disconnecting subgraph @name: @error",
        instance.name,
        error,
      );
    }
  }

  #forgetSubgraph(instance: ISubgraph) {
    this.#routeLeases.get(instance)?.close();
    this.#routeLeases.delete(instance);
    const publication = this.#publications.get(instance);
    if (publication) this.#indexes.clearSuspension(publication);
    for (const subgraphsMap of [this.coreSubgraphsMap, this.subgraphs]) {
      for (const [bucket, subgraphs] of subgraphsMap.entries()) {
        if (!subgraphs.includes(instance)) {
          continue;
        }
        subgraphsMap.set(
          bucket,
          subgraphs.filter((it) => it !== instance),
        );
        this.#unmountSubgraph(instance, bucket);
      }
    }

    const internalHandler = this.#internalSubgraphHandlers.get(instance.name);
    if (internalHandler?.subgraph === instance) {
      this.#internalSubgraphHandlers.delete(instance.name);
    }

    const origin = this.#origins.get(instance);
    this.#origins.delete(instance);
    if (
      origin === undefined ||
      origin === HOST_ORIGIN ||
      origin === CORE_ORIGIN
    ) {
      return;
    }
    const instances = this.packageSubgraphs.get(origin);
    instances?.delete(instance);
    if (instances?.size === 0) {
      this.packageSubgraphs.delete(origin);
    }
  }

  /**
   * Register a pre-constructed subgraph instance.
   * Use this when you need to pass custom dependencies to a subgraph.
   */
  async registerSubgraphInstance(
    subgraphInstance: ISubgraph,
    supergraph = "",
    core = false,
  ) {
    if (this.#isClosing()) return;
    return this.#serialize(() =>
      this.#addSubgraphInstance(subgraphInstance, supergraph, core),
    );
  }

  /** Every change ends by admitting the scalars again, whether or not it
   * succeeded: a subgraph that never registered must not keep a name. */
  #serialize<T>(task: () => Promise<T>): Promise<T> {
    // A change nested in a hook runs inside the outer change, which admits
    // the scalars when it ends.
    if (this.#inHook.getStore()?.active) return task();
    return this.#enqueue(async () => {
      try {
        return await task();
      } finally {
        // The change's own outcome is what its caller sees.
        await this.#syncScalars().catch((error: unknown) => {
          reportFailure(
            this.#reporting,
            error,
            "Could not apply the registered scalars after a change: @error",
          );
        });
      }
    });
  }

  #enqueue<T>(change: () => Promise<T>): Promise<T> {
    const run = this.#registryChanges.then(() => this.#inHook.exit(change));
    this.#registryChanges = run.catch(() => undefined);
    return run;
  }

  async #runHook(
    instance: ISubgraph,
    method: "onSetup" | "onDisconnect",
    lookup?: SiblingLookup,
  ): Promise<void> {
    const scope = { active: true, lookup };
    const routes = this.#routeLeases.get(instance);
    const hook = () => instance[method]?.();
    try {
      await this.#inHook.run(scope, () =>
        routes ? routes.runHook(hook) : hook(),
      );
    } finally {
      scope.active = false;
      scope.lookup = undefined;
    }
  }

  /** Refresh the router after a registry change; scheduled rather than
   * awaited when called from inside one. */
  async #refreshRouter(): Promise<void> {
    if (this.#inHook.getStore()?.active) {
      this.#scheduleRouterUpdate();
      return;
    }
    await this.updateRouter();
  }

  /** Not awaited: a registry change does not wait out the debounce. */
  #scheduleRouterUpdate(): void {
    // Outside the registry change: the update runs after it has finished.
    this.#inHook.exit(() => {
      void runDetached(
        "Router update",
        () => this.updateRouter(),
        this.#reporting,
      );
    });
  }

  /**
   * Get the base path used for subgraph registration.
   */
  getBasePath(): string {
    return this.path;
  }

  /**
   * Get the authorization service shared with subgraphs. Use this when
   * constructing a subgraph instance externally for
   * {@link registerSubgraphInstance}.
   */
  getAuthorizationService(): IAuthorizationService {
    return this.authorizationService;
  }

  /**
   * The HTTP scope a package's subgraphs get. Falls back to a scope over a
   * throwaway service when route hosting is not configured, so a subgraph can
   * always rely on `args.http` existing.
   */
  scopeForPackage(packageName: string): IHttpScope {
    this.#fallbackRoutes ??=
      this.httpRoutes ??
      new HttpRouteService({
        httpAdapter: this.httpAdapter,
        basePath: this.path,
        authService: this.authService,
      });
    // Non-throwing: a package key with no usable name yields a scope that
    // refuses registrations, rather than taking the host down at boot.
    return this.#fallbackRoutes.scopeForOrNull(packageName);
  }

  /**
   * Register a subgraph class. `packageName` labels the resulting instance
   * with its contributing package so the instance can be torn down when the
   * package is removed or drops the subgraph (see unregisterPackage and
   * prunePackageSubgraphs), and decides the namespace its REST routes and
   * webhooks live under.
   */
  async registerSubgraph(
    subgraph: SubgraphClass,
    supergraph = "",
    core = false,
    packageName?: string,
  ) {
    return this.#serialize(() => {
      const instance = this.#createSubgraphInstance(subgraph, packageName);
      if (packageName !== undefined && !core) {
        this.#recordPackageClass(packageName, supergraph, instance, subgraph);
      }
      return this.#addSubgraphInstance(
        instance,
        supergraph,
        core,
        packageName ?? HOST_ORIGIN,
      );
    });
  }

  #recordPackageClass(
    packageName: string,
    supergraph: string,
    instance: ISubgraph | IndexPublicationUnavailable,
    subgraph: SubgraphClass,
  ): void {
    let entry = this.#packageClasses.get(packageName);
    if (!entry) {
      entry = {
        supergraph,
        classes: new Map(),
        refused: new Map(),
        awaitingIndexes: new Set(),
      };
      this.#packageClasses.set(packageName, entry);
    }
    if (instance instanceof IndexPublicationUnavailable) {
      const { name } = instance.publication;
      entry.classes.set(name, subgraph);
      entry.awaitingIndexes.add(name);
      entry.refused.delete(name);
      for (const previous of this.packageSubgraphs.get(packageName) ?? []) {
        const publication = this.#publications.get(previous);
        if (publication?.name === name)
          this.#indexes.suspend(publication, instance.publication);
      }
    } else {
      entry.classes.set(instance.name, subgraph);
      entry.refused.set(instance.name, instance);
      entry.awaitingIndexes.delete(instance.name);
    }
  }

  /** Register package subgraphs that are missing because their name was
   * taken when they last tried, now that the name may be free. */
  async #restorePackageSubgraphs(): Promise<void> {
    for (const [
      packageName,
      { supergraph, classes, refused, awaitingIndexes },
    ] of this.#packageClasses) {
      for (const [name, subgraph] of classes) {
        const holders = this.#holdersOf(name);
        if (
          holders.size &&
          (!awaitingIndexes.has(name) ||
            [...holders].some(
              (holder) => this.#originOf(holder) !== packageName,
            ))
        )
          continue;
        try {
          const instance =
            refused.get(name) ??
            this.#createSubgraphInstance(subgraph, packageName);
          refused.set(name, instance);
          const registered = await this.#addSubgraphInstance(
            instance,
            supergraph,
            false,
            packageName,
          );
          if (registered) awaitingIndexes.delete(name);
        } catch (error) {
          if (error instanceof IndexPublicationUnavailable) {
            this.#recordPackageClass(packageName, supergraph, error, subgraph);
            continue;
          }
          this.logger.error(
            "Failed to restore subgraph @name from @package: @error",
            name,
            packageName,
            error,
          );
        }
      }
    }
  }

  #mountedPackageInstance(origin: SubgraphOrigin | undefined, name: unknown) {
    if (typeof origin !== "string" || typeof name !== "string") return;
    for (const holder of this.packageSubgraphs.get(origin) ?? []) {
      if (holder.name === name) return holder;
    }
  }

  // Do not suspend the installed handler for an edit that may still fail.
  #checkReplacement(
    publication: IndexPublication | undefined,
    origin: SubgraphOrigin | undefined,
  ) {
    if (!publication) return [];
    const previous = this.#mountedPackageInstance(origin, publication.name);
    // Approvals survive an edit removing all managed fields. The previous
    // typed instance may have ordinary resolvers only.
    return this.#indexes.validatePublication(
      publication,
      !!previous && hasSubgraphProtocol(previous),
    );
  }

  #createSubgraphInstance(
    subgraph: SubgraphClass,
    packageName?: string,
  ): ISubgraph {
    this.#checkReplacement(
      checkSubgraphClass(subgraph, "registration"),
      packageName,
    );
    const scope = this.scopeForPackage(packageName ?? CORE_PACKAGE_NAME);
    const routes =
      packageName === undefined ? undefined : new RouteLease(scope);
    try {
      const instance = new subgraph({
        http: routes?.http ?? scope,
        relationalDb: this.relationalDb,
        analyticsStore: this.analyticsStore,
        readClient: this.#readClient,
        reactorClient: this.#facade,
        graphqlManager: this,
        syncManager: this.syncManager,
        path: this.path,
        documentPermissionService: this.documentPermissionService,
        authorizationService: this.authorizationService,
        syncServingGate: this.syncServingGate,
        attachments: this.attachments,
        inspection: this.inspection,
        // A token minter for any audience: the core reactor subgraph's
        // remote-drive fields need it; no package subgraph is given it, nor a
        // subclass of the reactor subgraph (the marker is the class's own
        // static, which a subclass inherits but does not own).
        remoteSync:
          packageName === undefined && isCoreRemoteSyncSubgraph(subgraph)
            ? this.remoteSync
            : undefined,
        credentials: createCredentialInvalidator(this.authService),
      });
      this.#checkReplacement(
        checkSubgraphClass(instance, "construction"),
        packageName,
      );
      if (routes) this.#routeLeases.set(instance, routes);
      return instance;
    } catch (error) {
      routes?.close();
      throw error;
    }
  }

  /**
   * Apply a package change: `packaged` holds every loaded package's subgraph
   * classes. Removals run before additions, so a name one package gives up
   * can be taken by another in the same change. Changes apply one at a time;
   * the router refresh is scheduled, not awaited, unless `refresh` leaves it
   * to the caller.
   */
  applyPackageSubgraphs(
    packaged: ReadonlyMap<string, readonly SubgraphClass[]>,
    supergraph = "graphql",
    refresh = true,
  ): Promise<void> {
    return this.#serialize(() =>
      this.#applyPackageSubgraphs(packaged, supergraph, refresh),
    );
  }

  async #applyPackageSubgraphs(
    packaged: ReadonlyMap<string, readonly SubgraphClass[]>,
    supergraph: string,
    refresh: boolean,
  ): Promise<void> {
    // Includes packages registered through registerSubgraph, e.g. at boot.
    const known = new Set([
      ...this.#packageClasses.keys(),
      ...Array.from(this.packageSubgraphs.keys()).filter(
        (origin) => typeof origin === "string",
      ),
    ]);
    for (const packageName of known) {
      if (!packaged.has(packageName)) {
        await this.#teardownPackage(packageName);
      }
    }
    const previousClasses = this.#packageClasses;
    this.#packageClasses = new Map();

    const incoming = new Map<
      string,
      { instances: ISubgraph[]; keep: Set<string> }
    >();
    for (const [packageName, classes] of packaged) {
      const instances: ISubgraph[] = [];
      const keep = new Set<string>();
      const candidates = new Map<
        string,
        {
          subgraph: SubgraphClass;
          instance: ISubgraph | IndexPublicationUnavailable;
        }
      >();
      let duplicate: string | undefined;
      for (const subgraph of classes) {
        let instance: ISubgraph | IndexPublicationUnavailable;
        try {
          instance = this.#createSubgraphInstance(subgraph, packageName);
          instances.push(instance);
        } catch (error) {
          this.logger.error(
            "Failed to create subgraph @subgraph from @package: @error",
            subgraph.name,
            packageName,
            error,
          );
          if (!(error instanceof IndexPublicationUnavailable)) {
            // A broken name getter cannot identify a replacement.
            try {
              if ("subgraphName" in subgraph) {
                const last = this.#mountedPackageInstance(
                  packageName,
                  subgraph.subgraphName,
                );
                if (last && hasSubgraphProtocol(last)) keep.add(last.name);
              }
            } catch {
              // Ignore the invalid name.
            }
            continue;
          }
          instance = error;
        }
        const name =
          instance instanceof IndexPublicationUnavailable
            ? instance.publication.name
            : instance.name;
        if (candidates.has(name)) {
          duplicate = name;
          break;
        }
        candidates.set(name, { subgraph, instance });
      }
      // Validate before pruning names or suspending any previous publication.
      if (duplicate !== undefined) {
        for (const instance of instances)
          this.#routeLeases.get(instance)?.close();
        const previous = previousClasses.get(packageName);
        if (previous) this.#packageClasses.set(packageName, previous);
        this.logger.error(
          "Duplicate subgraph @name in @package, keeping the previous package",
          duplicate,
          packageName,
        );
        continue;
      }
      for (const { instance, subgraph } of candidates.values())
        this.#recordPackageClass(packageName, supergraph, instance, subgraph);
      for (const name of this.#packageClasses.get(packageName)
        ?.awaitingIndexes ?? [])
        keep.add(name);
      incoming.set(packageName, { instances, keep });
      await this.#pruneOrigin(
        packageName,
        new Set([...instances.map((it) => it.name), ...keep]),
      );
    }

    for (const [packageName, { instances, keep }] of incoming) {
      const leases = [
        ...this.#leasesFor(this.packageSubgraphs.get(packageName) ?? []),
      ];
      const batch: PackageBatch | undefined =
        leases.length && instances.length > 1
          ? {
              routes: new RouteBatch(leases),
              staged: new Map(),
              restore: new Map(),
            }
          : undefined;
      for (const instance of instances) {
        try {
          const result = await this.#addSubgraphInstance(
            instance,
            supergraph,
            false,
            packageName,
            batch,
          );
          if (result) keep.add(result.name);
        } catch (error) {
          if (this.#mountedPackageInstance(packageName, instance.name))
            keep.add(instance.name);
          this.logger.error(
            "Failed to register subgraph @name from @package: @error",
            instance.name,
            packageName,
            error,
          );
        }
      }
      if (batch) {
        try {
          await batch.routes.commit(() => this.#isClosing());
        } finally {
          // A restored setup must see the siblings that actually won the
          // handoff. Reconnect them in package order, including early failures.
          for (const instance of instances) {
            const restore = batch.restore.get(instance);
            if (restore) await restore();
          }
        }
      }
      // A failed edit names its last working publication explicitly. Dropping
      // the export, losing admission or unloading the package still unmounts it.
      await this.#pruneOrigin(packageName, keep);
    }

    // Make first publications discoverable to the same pending-read check
    // as replacements before the debounced gateway composition begins.
    if (this.#servedSchema) {
      const updated = new Set(
        [...incoming.values()].flatMap((p) => p.instances),
      );
      if ([...updated].some((instance) => this.#publications.has(instance)))
        await this.#setupSubgraphs(this.subgraphs, updated);
    }
    if (refresh) this.#scheduleRouterUpdate();
  }

  /**
   * Tear down every subgraph instance registered from `packageName`:
   * disconnects the instances, unmounts their routes, disposes their
   * WebSocket handlers, then refreshes the router so the supergraph SDL and
   * the supergraph SSE handler no longer reference them. No-op if the
   * package has no registered subgraphs.
   */
  async unregisterPackage(packageName: string): Promise<void> {
    // Release the shared namespace even for a package that contributes only
    // processor routes or webhooks.
    const removed = await this.#serialize(async () => {
      if (!(await this.#teardownPackage(packageName))) return false;
      await this.#restorePackageSubgraphs();
      return true;
    });
    if (removed) {
      await this.#refreshRouter();
    }
  }

  /** Release the package's routes and subgraphs; whether any subgraph went. */
  async #teardownPackage(packageName: string): Promise<boolean> {
    const instances = this.packageSubgraphs.get(packageName);
    // A sibling callback can run while the first disconnect is awaiting I/O.
    for (const instance of instances ?? [])
      this.#routeLeases.get(instance)?.freeze();
    this.#disposeHttpScope(packageName);
    this.#packageClasses.delete(packageName);

    if (!instances || instances.size === 0) return false;
    for (const instance of Array.from(instances)) {
      await this.#removeSubgraphInstance(instance);
    }
    return true;
  }

  /**
   * Releases the package's HTTP scope: every route it mounted, and its webhook
   * registrations. Idempotent, and silent for a package that never had one.
   */
  #disposeHttpScope(packageName: string): void {
    const routes = this.#fallbackRoutes ?? this.httpRoutes;
    try {
      routes?.disposeScope(packageName);
    } catch (error) {
      // Teardown must not be the thing that fails: a package whose name never
      // resolved to a namespace has nothing mounted to release anyway.
      this.logger.warn(
        `Failed to release HTTP routes for "@package": @error`,
        packageName,
        error,
      );
    }
  }

  /**
   * Remove this package's registered subgraphs whose names are not in
   * `keepNames` — the package is still loaded but dropped some of its
   * subgraphs. Refreshes the router if anything was removed.
   */
  async prunePackageSubgraphs(
    packageName: string,
    keepNames: ReadonlySet<string>,
  ): Promise<void> {
    const removed = await this.#serialize(async () => {
      const entry = this.#packageClasses.get(packageName);
      if (entry)
        for (const name of entry.classes.keys()) {
          if (keepNames.has(name)) continue;
          entry.classes.delete(name);
          entry.refused.delete(name);
          entry.awaitingIndexes.delete(name);
        }
      const pruned = await this.#pruneOrigin(packageName, keepNames);
      if (pruned > 0) await this.#restorePackageSubgraphs();
      return pruned;
    });
    if (removed > 0) {
      await this.#refreshRouter();
    }
  }

  /** Remove the origin's subgraphs not named in `keepNames`; how many went. */
  async #pruneOrigin(
    origin: TrackedOrigin,
    keepNames: ReadonlySet<string>,
  ): Promise<number> {
    const instances = this.packageSubgraphs.get(origin);
    if (!instances) return 0;
    let removed = 0;
    for (const instance of Array.from(instances)) {
      if (!keepNames.has(instance.name)) {
        await this.#removeSubgraphInstance(instance);
        removed++;
      }
    }
    return removed;
  }

  /** Find a registered subgraph by name, core or package-contributed. */
  getSubgraphByName(name: string): ISubgraph | undefined {
    const hook = this.#inHook.getStore();
    return (
      this.#findByName(this.coreSubgraphsMap, name) ??
      (hook?.active ? hook.lookup?.(name) : undefined) ??
      this.#findByName(this.subgraphs, name)
    );
  }

  /** Whether a registered subgraph has a live handler, i.e. whether
   * {@link executeSubgraphQuery} can reach it right now. */
  hasSubgraphHandler(name: string): boolean {
    return this.#internalSubgraphHandlers.has(name);
  }

  /** Run a query against one registered subgraph in-process: the subgraph's own
   * handler, without a socket or the auth/drive middleware. Trusted callers. */
  async executeSubgraphQuery<T>(
    subgraphName: string,
    query: string,
    variables: Record<string, unknown>,
  ): Promise<T> {
    const entry = this.#internalSubgraphHandlers.get(subgraphName);
    if (!entry) {
      throw new Error(
        this.getSubgraphByName(subgraphName)
          ? `Subgraph "${subgraphName}" is registered but has no handler yet`
          : `Subgraph "${subgraphName}" is not registered`,
      );
    }

    if (
      this.#requireAuthMiddleware &&
      (this.#publications.has(entry.subgraph) || subgraphName === "r")
    ) {
      throw new AuthenticationRequiredError();
    }
    // Address the subgraph at its real mount path so resolvers and plugins that
    // read the request URL see what an external caller would.
    const url = new URL(entry.path, `http://localhost:${this.port}/`);
    const response = await entry.handler(
      new Request(url, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          accept: "application/json",
        },
        body: JSON.stringify({ query, variables }),
      }),
    );
    if (
      !response.ok &&
      response.headers.get("content-type")?.includes("json")
    ) {
      const issue = (await response
        .clone()
        .json()
        .catch(() => null)) as { errors?: QueryIssue[] } | null;
      if (issue?.errors?.some((error) => checkedIssue(error).extensions))
        throw new SubgraphQueryError(issue.errors);
    }
    if (!response.ok) {
      // Keep the body: Apollo reports validation failures as a 400 whose only
      // description of what went wrong is in there.
      const detail = await response.text().catch(() => "");
      throw new Error(
        `Subgraph "${subgraphName}" query failed: ${response.status}${
          detail ? ` ${detail}` : ""
        }`,
      );
    }

    const body = (await response.json()) as {
      data?: T;
      errors?: QueryIssue[];
    };
    if (body.errors?.length) {
      throw new SubgraphQueryError(body.errors);
    }
    if (!body.data) {
      throw new Error(`Subgraph "${subgraphName}" returned no data`);
    }
    return body.data;
  }

  #routerUpdates = Promise.resolve();
  #retry?: ReturnType<typeof setTimeout>;
  #routerRevision = 0;
  #closing?: Promise<void>;

  #isClosing() {
    return this.#closing !== undefined;
  }
  #latestRefresh = Promise.resolve();
  readonly #refresh = debounce(() => {
    // Only a build that has started can supersede a readiness wait.
    clearTimeout(this.#retry);
    this.#latestRefresh = this.#queueRefresh(++this.#routerRevision, 0);
    return this.#latestRefresh;
  }, 1000);

  updateRouter = (immediate = false) => {
    if (this.#isClosing()) return Promise.resolve();
    clearTimeout(this.#retry);
    return this.#refresh(immediate);
  };

  readonly #building = new Set<Promise<void>>();

  async #queueRefresh(revision: number, attempt: number): Promise<void> {
    if (this.#isClosing() || revision !== this.#routerRevision) return;
    const updating = this.#updateRouter(revision, attempt);
    this.#building.add(updating);
    try {
      await updating;
    } finally {
      this.#building.delete(updating);
    }
    if (revision !== this.#routerRevision) return this.#latestRefresh;
  }

  async #updateRouter(revision: number, attempt: number) {
    this.logger.debug("Updating router");
    await this.#setupSubgraphs(this.coreSubgraphsMap);
    await this.#setupSubgraphs(this.subgraphs);

    // Handler builds can overlap. Serialize only gateway swaps, so a slow
    // composition cannot overwrite a newer schema after it has gone live.
    const run = this.#routerUpdates.then(() => {
      if (!this.#isClosing() && revision === this.#routerRevision)
        return this.#compose(revision, attempt);
    });
    this.#routerUpdates = run.catch(() => undefined);
    return run;
  }

  async #compose(revision: number, attempt: number) {
    const publications = this.#activePublications();
    this.#composingPublications = publications;
    try {
      await this.gatewayAdapter.updateSupergraph();
      if (this.#isClosing()) return;
      this.#servedPublications = publications;
      this.#servedSchema = this.gatewayAdapter.supergraphSchema?.();
      this.logger.debug("Updated Apollo Gateway supergraph");
    } catch (error) {
      reportFailure(
        this.#reporting,
        error,
        "Failed to update gateway supergraph: @error",
      );
      // A missed refresh can strand approved fields until the next file edit.
      // Retry transient failures, bounded so a broken schema doesn't spin.
      const delay = [1000, 2000, 4000][attempt];
      if (
        delay &&
        (publications.length || this.#servedPublications.length) &&
        !this.#isClosing() &&
        revision === this.#routerRevision
      ) {
        this.#retry = setTimeout(() => {
          void runDetached(
            "Retrying gateway composition",
            () => this.#queueRefresh(revision, attempt + 1),
            this.#reporting,
          );
        }, delay);
        this.#retry.unref();
      }
    } finally {
      this.#composingPublications = undefined;
    }

    if (this.#isClosing()) return;
    // Refresh the supergraph-level SSE handler so it picks up
    // any newly registered subscription-enabled subgraphs.
    const superGraphPath = path.posix.join(this.path, "graphql");
    this.#setupSupergraphSSE(superGraphPath);
  }

  getAdditionalContextFields = () => {
    return this.contextFields;
  };

  setAdditionalContextFields(fields: Record<string, any>) {
    this.contextFields = { ...this.contextFields, ...fields };
  }

  #makeContextFactory(): GatewayContextFactory<Context> {
    return (request: Request): Promise<Context> => {
      const authCtx = getAuthContext(request);
      const driveId = getRequestDriveId(request);
      const headers: IncomingHttpHeaders = {};
      request.headers.forEach((v, k) => {
        headers[k] = v;
      });
      // The door's verdict rides along, for the sub-requests the supergraph
      // sends this host's own subgraphs for this request.
      return Promise.resolve<Context>(
        bindIndexContext(
          withContextAuth(
            {
              headers,
              db: this.relationalDb,
              ...this.getAdditionalContextFields(),
              driveId,
              user: requestCaller(request),
              clients: this.#unboundClients,
            },
            authCtx,
          ),
          request,
        ),
      );
    };
  }

  #makeWsContextFactory(): WsHandlers<Context> {
    return createWsAuthHandlers({
      authService: this.authService,
      credentialMonitor: this.#credentialMonitor,
      // Read at call time: init() installs this after the manager is built.
      requireAuthenticatedCaller: () =>
        this.#requireAuthMiddleware !== undefined,
      logger: this.logger,
      // `user` comes last, as in the HTTP context: no extra field supplies it.
      buildContext: (connectionParams, user) => {
        const request = new Request("http://localhost/");
        setAuthContext(request, {
          user,
          admins: [],
          auth_enabled: !!this.authService,
        });
        this.#indexes.start(request, [], this.#subscriptionStop.signal);
        return bindIndexContext(
          {
            // eslint-disable-next-line @typescript-eslint/no-unsafe-assignment
            headers: connectionParams as any,
            db: this.relationalDb,
            ...this.getAdditionalContextFields(),
            user,
            clients: this.#unboundClients,
          },
          request,
        );
      },
    });
  }

  /** Replace the subgraphs of `supergraph` with `subgraphs`, under the same
   * name and type guards as any registration. */
  async setSupergraph(supergraph: string, subgraphs: ISubgraph[]) {
    await this.#serialize(async () => {
      // Its subgraphs are served under `graphql` too, as they always were.
      if (supergraph !== "" && !this.subgraphs.has("graphql")) {
        this.subgraphs.set("graphql", []);
      }
      let detached = false;
      for (const previous of [...(this.subgraphs.get(supergraph) ?? [])]) {
        if (!subgraphs.includes(previous)) {
          await this.#detachSubgraph(previous, this.#mountBuckets(supergraph));
          detached = true;
        }
      }
      for (const subgraph of subgraphs) {
        await this.#addSubgraphInstance(
          subgraph,
          supergraph,
          false,
          HOST_ORIGIN,
        );
      }
      if (detached) await this.#restorePackageSubgraphs();
    });
    return this.#refreshRouter();
  }

  shutdown(): Promise<void> {
    return (this.#closing ??= this.#shutdown());
  }

  async #shutdown(): Promise<void> {
    this.logger.info("Shutting down GraphQL Manager");
    this.#credentialMonitor?.dispose();
    clearTimeout(this.#retry);
    this.#refresh.cancel();
    // Gate new subscriptions and release the core and merged streams too.
    // The gateway may wait for HTTP connections to drain in stop().
    const streams = Array.from(this.#sseStreams.values(), (stream) =>
      stream.end(),
    );
    this.#subscriptionStop.abort();
    const sockets = this.#closeWebSockets();
    // Bound external hooks, builds and subscription cleanup together.
    const teardown = this.#enqueue(async () => {
      for (const origin of [...this.packageSubgraphs.keys()]) {
        if (typeof origin === "string") await this.#teardownPackage(origin);
      }
    });
    const drained = Promise.allSettled([
      teardown,
      ...this.#building,
      sockets,
      ...streams,
    ]);
    let timer: ReturnType<typeof setTimeout> | undefined;
    const deadline = new Promise<undefined>((resolve) => {
      timer = setTimeout(() => resolve(undefined), GRAPHQL_SHUTDOWN_GRACE_MS);
      timer.unref();
    });
    const settled = await Promise.race([drained, deadline]);
    clearTimeout(timer);
    if (!settled) {
      this.logger.warn(
        "GraphQL changes still pending after @ms ms, continuing shutdown",
        GRAPHQL_SHUTDOWN_GRACE_MS,
      );
      if ("clients" in this.wsServer)
        for (const socket of this.wsServer.clients) socket.terminate();
    }

    await this.gatewayAdapter.stop();
  }

  async #closeWebSockets() {
    await this.#wsRouter.dispose();
    // Even a host without a subscription schema may have idle upgrades.
    if ("clients" in this.wsServer)
      for (const socket of this.wsServer.clients)
        socket.close(1001, "Going away");
    return new Promise<void>((resolve) => {
      this.wsServer.close(() => {
        this.logger.info("WebSocket server closed");
        resolve();
      });
    });
  }

  // The mount path is owned by the host: the manager's base path, never the
  // subgraph's own `path` field, which a package subgraph can overwrite with a
  // field initializer (it runs after super()).
  #getSubgraphPath(subgraph: ISubgraph, supergraph: string) {
    return path.posix.join(this.path, supergraph, subgraph.name);
  }

  /** The in-process handler map is keyed by bare name, so two distinct
   * subgraphs sharing one name would shadow each other: keep the first. */
  #setInternalSubgraphHandler(
    subgraph: ISubgraph,
    subgraphPath: string,
    handler: FetchHandler,
  ) {
    const existing = this.#internalSubgraphHandlers.get(subgraph.name);
    if (existing && existing.subgraph !== subgraph) {
      this.logger.warn(
        "Two subgraphs are named @name (@kept and @ignored); in-process queries keep the first",
        subgraph.name,
        existing.path,
        subgraphPath,
      );
      return;
    }
    this.#internalSubgraphHandlers.set(subgraph.name, {
      subgraph,
      path: subgraphPath,
      handler,
    });
  }

  async #prepareSubgraph(
    subgraph: ISubgraph,
    origin: SubgraphOrigin,
    replacing = false,
  ) {
    const generated = this.#generated();
    const previousPublication = this.#publications.get(subgraph);
    if (previousPublication) {
      const verified = checkSubgraphClass(
        subgraph,
        replacing ? "construction" : "setup",
      );
      if (verified?.signature !== previousPublication.signature)
        throw new Error(
          "PH-DM-INDEX-BINDING: Publication changed after registration.",
        );
      if (!this.#indexes.suspended(previousPublication))
        this.#indexes.validatePublication(verified, replacing);
    }
    this.#warnAuthoredScalarResolvers(subgraph);
    const schema = createSchema(
      this.cachedDocumentModels,
      this.#boundResolvers(subgraph),
      subgraph.typeDefs,
      this.#schemaOptions(subgraph),
    );

    const handler = await this.gatewayAdapter.createHandler(
      schema,
      this.#makeContextFactory(),
    );
    const publication = this.#publications.get(subgraph);
    const publications = publication ? [publication] : [];
    const lifetime = handlerLifetime(() => {
      if (handler.dispose)
        void runDetached(
          "Closing subgraph handler",
          () => handler.dispose?.(),
          this.#reporting,
        );
    });
    return {
      release: lifetime.release,
      generated,
      mount: (supergraph: string) => {
        const subgraphPath = this.#getSubgraphPath(subgraph, supergraph);
        const rawHandler = indexEndpoint(handler, this.#indexes, () => ({
          schema,
          publications,
          current: (selected) => {
            const entry = this.subgraphHandlerCache.get(subgraphPath);
            if (!entry || (!selected && entry.generated !== generated))
              return false;
            const mounted = entry.subgraph;
            if (mounted === subgraph) return true;
            if (this.#originOf(mounted) !== origin) return false;
            const active = this.#publications.get(mounted);
            return samePublications(
              publications,
              active ? [active] : [],
              selected,
            );
          },
        }));
        const previous = this.subgraphHandlerCache.get(subgraphPath);
        if (
          previous?.subgraph === subgraph &&
          previous.generated === generated
        ) {
          return;
        }
        if (previous) {
          this.#unmountSubgraph(
            previous.subgraph,
            supergraph,
            previous.subgraph === subgraph,
          );
        }
        const fetchHandler = lifetime.wrap(
          this.#composeFetchMiddleware(rawHandler),
        );
        const route = this.httpAdapter.mount(subgraphPath, fetchHandler);
        this.subgraphHandlerCache.set(subgraphPath, {
          handler: fetchHandler,
          release: lifetime.mount(),
          schema,
          subgraph,
          generated,
        });
        this.#setInternalSubgraphHandler(
          subgraph,
          subgraphPath,
          lifetime.wrap(rawHandler),
        );
        this.subgraphRouteHandles.set(subgraphPath, route);

        if (subgraph.hasSubscriptions) {
          const streamSchema = subscriptionSchema(schema, publications);
          try {
            this.#wsRouter.attach(this.wsServer, this.#makeWsContextFactory());
            this.#wsRouter.set(subgraphPath, subgraph, streamSchema);
            this.logger.debug(
              `WebSocket subscriptions enabled for ${subgraph.name}`,
            );
          } catch (error) {
            this.logger.error(
              "Failed to setup websocket for subgraph @name at path @path: @error",
              subgraph.name,
              subgraphPath,
              error,
            );
          }

          // Set up SSE (Server-Sent Events) transport alongside WebSocket.
          // Clients can use SSE by sending POST requests with
          // Accept: text/event-stream to the /stream sub-path.
          try {
            this.#setupSSEHandler(streamSchema, subgraphPath);
            this.logger.debug(`SSE subscriptions enabled for ${subgraph.name}`);
          } catch (error) {
            this.logger.error(
              "Failed to setup SSE for subgraph @name at path @path: @error",
              subgraph.name,
              subgraphPath,
              error,
            );
          }
        }
      },
    };
  }

  async #setupSubgraphs(
    subgraphsMap: Map<string, ISubgraph[]>,
    updated?: ReadonlySet<ISubgraph>,
  ) {
    for (const [supergraph, subgraphs] of subgraphsMap.entries()) {
      for (const subgraph of subgraphs) {
        if (updated && !updated.has(subgraph)) continue;
        if (this.#isClosing()) return;
        this.logger.debug(`Setting up subgraph ${subgraph.name}`);
        const subgraphPath = this.#getSubgraphPath(subgraph, supergraph);
        if (this.#isExcludedForTypes(subgraph)) {
          this.#unmountSubgraph(subgraph, supergraph);
          continue;
        }
        try {
          // First mounted wins, unless it has since been unregistered.
          const cached = this.subgraphHandlerCache.get(subgraphPath);
          if (cached) {
            if (cached.subgraph === subgraph) {
              const current =
                cached.generated === this.#generated() ||
                (!this.#usesModelTypes(subgraph) &&
                  cached.generated.scalars === this.#scalars);
              if (current) continue;
            } else if (this.#origins.has(cached.subgraph)) {
              this.logger.warn(
                "Subgraph path @path already mounted by @kept; @name is shadowed and will not be mounted",
                subgraphPath,
                cached.subgraph.name,
                subgraph.name,
              );
              continue;
            } else {
              this.#unmountSubgraph(cached.subgraph, supergraph);
            }
          }

          const prepared = await this.#prepareSubgraph(
            subgraph,
            this.#originOf(subgraph),
          );
          try {
            if (this.#isClosing()) return;
            // Superseded meanwhile: the update that change scheduled mounts it.
            if (!subgraphsMap.get(supergraph)?.includes(subgraph)) continue;
            if (prepared.generated !== this.#generated()) continue;
            prepared.mount(supergraph);
          } finally {
            prepared.release();
          }
        } catch (error) {
          this.logger.error(
            "Failed to setup subgraph @name at path @path: @error",
            subgraph.name,
            subgraphPath,
            error,
          );
        }
      }
    }
  }

  #getAllSubgraphs() {
    const subgraphsMap = new Map<string, ISubgraph>();
    for (const [supergraph, subgraphs] of [
      ...this.coreSubgraphsMap.entries(),
      ...this.subgraphs.entries(),
    ]) {
      if (supergraph === "") {
        continue;
      }

      for (const subgraph of subgraphs) {
        const subgraphPath = this.#getSubgraphPath(subgraph, supergraph);
        // Core comes first and keeps its path.
        if (!subgraphsMap.has(subgraphPath)) {
          subgraphsMap.set(subgraphPath, subgraph);
        }
      }
    }
    return subgraphsMap;
  }

  /** Excluded subgraphs leave the supergraph only: their routes stay. */
  #getSupergraphSubgraphs(): Map<string, ISubgraph> {
    const members = new Map<string, ISubgraph>();
    for (const [subgraphPath, subgraph] of this.#getAllSubgraphs()) {
      if (!this.#isExcludedForTypes(subgraph)) {
        members.set(subgraphPath, subgraph);
      }
    }
    // A subgraph whose schema failed to build claims nothing.
    const built = new Set(
      Array.from(members)
        .filter(
          ([subgraphPath, subgraph]) =>
            this.subgraphHandlerCache.get(subgraphPath)?.subgraph === subgraph,
        )
        .map(([, subgraph]) => subgraph),
    );
    const losers = this.#claimLosers(built);
    for (const [subgraphPath, subgraph] of members) {
      if (losers.has(subgraph)) members.delete(subgraphPath);
    }
    return members;
  }

  /** Rank, then first registration. */
  #byClaimPriority(subgraphs: Iterable<ISubgraph>): ISubgraph[] {
    return byClaimPriority(
      subgraphs,
      (subgraph) => this.#originOf(subgraph),
      (subgraph) => subgraph.name,
      this.#registrationOrder,
    );
  }

  /** Claims go by rank, then first registration; each exclusion logs once. */
  #claimLosers(subgraphs: ReadonlySet<ISubgraph>): Set<ISubgraph> {
    const excluded = supergraphClaimLosers(
      Array.from(subgraphs, (subgraph) => ({
        member: subgraph,
        name: subgraph.name,
        origin: this.#originOf(subgraph),
        claims: this.#claimsOf(subgraph),
      })),
      this.#registrationOrder,
    );

    for (const subgraph of subgraphs) {
      const conflicts = excluded.get(subgraph);
      if (!conflicts) {
        this.#loggedOwnershipExclusions.delete(subgraph);
        continue;
      }
      const reason = describeOwnershipConflicts(conflicts);
      if (this.#loggedOwnershipExclusions.get(subgraph) !== reason) {
        this.#loggedOwnershipExclusions.set(subgraph, reason);
        this.logger.error(
          "Excluding subgraph @name from the supergraph: @error",
          subgraph.name,
          reason,
        );
      }
    }
    return new Set(excluded.keys());
  }

  #claimsOf(subgraph: ISubgraph): SubgraphClaims {
    const generated = this.#generated();
    const cached = this.#claims.get(subgraph);
    if (
      cached?.typeDefs === subgraph.typeDefs &&
      cached.generated === generated
    ) {
      return cached.claims;
    }
    let claims: SubgraphClaims;
    try {
      claims = collectSubgraphClaims(subgraph.typeDefs, generated.names);
    } catch {
      // Malformed typeDefs fail where the schema is built, and are logged there.
      claims = new Map();
    }
    this.#claims.set(subgraph, {
      typeDefs: subgraph.typeDefs,
      generated,
      claims,
    });
    return claims;
  }

  /**
   * The subgraph's resolvers, each handed the context for the operation it runs
   * in: `ctx.clients.write` only in a mutation, or in a query field a core
   * subgraph declares in `writeSideQueries`.
   */
  #boundResolvers(subgraph: ISubgraph): ISubgraph["resolvers"] {
    const writeSide =
      subgraph.writeSideQueries && this.#isCore(subgraph)
        ? new Set(subgraph.writeSideQueries)
        : undefined;
    return this.#clients.bindResolvers(subgraph.resolvers, writeSide);
  }

  #isCore(subgraph: ISubgraph): boolean {
    for (const subgraphs of this.coreSubgraphsMap.values()) {
      if (subgraphs.includes(subgraph)) return true;
    }
    return false;
  }

  #buildSubgraphSchemaModule(subgraph: ISubgraph) {
    this.#warnAuthoredScalarResolvers(subgraph);
    return buildSubgraphSchemaModule(
      this.cachedDocumentModels,
      this.#boundResolvers(subgraph),
      subgraph.typeDefs,
      this.#schemaOptions(subgraph),
    );
  }

  #getSubgraphDefinitions(): SubgraphDefinition[] {
    const subgraphs = this.#getSupergraphSubgraphs();

    const herokuOrLocal = process.env.HEROKU_APP_DEFAULT_DOMAIN_NAME
      ? `https://${process.env.HEROKU_APP_DEFAULT_DOMAIN_NAME}`
      : `http://localhost:${this.port}`;

    const definitions: SubgraphDefinition[] = [];
    for (const [subgraphPath, subgraph] of subgraphs) {
      // One subgraph whose schema cannot be built must not take the
      // supergraph down with it.
      let module: ReturnType<typeof buildSubgraphSchemaModule>;
      try {
        module = this.#buildSubgraphSchemaModule(subgraph);
      } catch (error) {
        this.logger.error(
          "Excluding subgraph @name from the supergraph: @error",
          subgraph.name,
          error instanceof Error ? error.message : error,
        );
        continue;
      }
      definitions.push({
        name: subgraphPath.replace("/", ":"),
        typeDefs: module.typeDefs,
        // In-process form: the stitching adapter merges these resolvers into
        // the supergraph; federation adapters ignore the field.
        resolvers: module.resolvers,
        url: `${herokuOrLocal}${subgraphPath}`,
      });
    }
    return definitions;
  }

  #activePublications() {
    return [...new Set(this.#getSupergraphSubgraphs().values())].flatMap(
      (subgraph) => {
        const publication = this.#publications.get(subgraph);
        return publication ? [publication] : [];
      },
    );
  }

  // A direct endpoint can be live before its fields reach the gateway.
  // Only mounted members that won their claims can explain this gap.
  #pendingComposition(served: readonly IndexPublication[]) {
    const known = new Set(served);
    let members: Map<string, ISubgraph> | undefined;
    for (const [path, { subgraph }] of this.subgraphHandlerCache) {
      const publication = this.#publications.get(subgraph);
      if (!publication || known.has(publication)) continue;
      members ??= this.#getSupergraphSubgraphs();
      if (members.get(path) === subgraph)
        return () => this.#mountedPublications(known);
    }
  }

  #mountedPublications(served: ReadonlySet<IndexPublication>) {
    const mounted = [];
    for (const [path, subgraph] of this.#getSupergraphSubgraphs()) {
      const handler = this.subgraphHandlerCache.get(path);
      const publication = this.#publications.get(subgraph);
      if (handler?.subgraph !== subgraph) continue;
      mounted.push({
        publication,
        schema: handler.schema,
        pending: !!publication && !served.has(publication),
      });
    }
    return mounted;
  }

  indexTools(user: User | undefined) {
    return indexToolsFor(this, user, this.#indexes);
  }

  validateIndexRoutes() {
    const subgraphs = [
      ...this.subgraphs.values(),
      ...this.coreSubgraphsMap.values(),
    ].flat();
    this.#indexes.validateRoutes(
      [...new Set(subgraphs)].flatMap((subgraph) => {
        const publication = this.#publications.get(subgraph);
        return publication ? [publication] : [];
      }),
    );
  }

  async #createSupergraphGateway() {
    const superGraphPath = path.posix.join(this.path, "graphql");
    const rawHandler: FetchHandler =
      await this.gatewayAdapter.createSupergraphHandler(
        () => this.#getSubgraphDefinitions(),
        this.httpServer,
        this.#makeContextFactory(),
      );
    this.#servedPublications = this.#activePublications();
    this.#servedSchema = this.gatewayAdapter.supergraphSchema?.();
    const handler = indexEndpoint(rawHandler, this.#indexes, () => {
      const schema = this.gatewayAdapter.supergraphSchema?.();
      const publications =
        schema === this.#servedSchema
          ? this.#servedPublications
          : (this.#composingPublications ?? [
              ...new Set([
                ...this.#activePublications(),
                ...this.#servedPublications,
              ]),
            ]);
      return {
        publications,
        schema,
        composing: this.#pendingComposition(publications),
        current: (selected) =>
          (!!selected ||
            (schema === this.#servedSchema &&
              schema === this.gatewayAdapter.supergraphSchema?.())) &&
          samePublications(publications, this.#activePublications(), selected),
      };
    });
    const fetchHandler = this.#composeFetchMiddleware(handler);
    this.httpAdapter.mount(superGraphPath, fetchHandler);

    // Set up SSE subscriptions at the supergraph level (/graphql/stream).
    // Build a subscription schema from all subgraphs that define subscriptions.
    this.#setupSupergraphSSE(superGraphPath);

    if (!this.initialized) {
      this.logger.info(`Registered ${superGraphPath} supergraph `);
      this.initialized = true;
    }
    return;
  }

  #loggedSSEExclusions = new Set<string>();

  /**
   * Set up an SSE subscription endpoint at the supergraph level.
   * Merges the schemas of all subscription-enabled subgraphs so that
   * clients can subscribe at /graphql/stream without knowing individual
   * subgraph paths.
   */
  #setupSupergraphSSE(superGraphPath: string) {
    const definitions: SubgraphDefinition[] = [];
    for (const [subgraphPath, subgraph] of this.#getSupergraphSubgraphs()) {
      if (!subgraph.hasSubscriptions) continue;
      try {
        const module = this.#buildSubgraphSchemaModule(subgraph);
        definitions.push({
          name: subgraph.name,
          typeDefs: module.typeDefs,
          resolvers: module.resolvers,
          url: subgraphPath,
        });
      } catch (error) {
        this.logger.error(
          "Excluding subgraph @name from supergraph SSE: @error",
          subgraph.name,
          error instanceof Error ? error.message : error,
        );
      }
    }

    // Merged like the stitching supergraph, so subgraphs may share root types.
    // Each exclusion is logged once, not on every router update.
    const excluded = new Set<string>();
    const buildable = filterBuildableSubgraphs(
      withoutFederationDirectives(definitions),
      {
        error: (message: string) => {
          excluded.add(message);
          if (!this.#loggedSSEExclusions.has(message)) {
            this.logger.error(message);
          }
        },
      },
      "Supergraph SSE",
    );
    this.#loggedSSEExclusions = excluded;

    try {
      const mergedSchema = mergeStreamSubgraphs(buildable);
      if (mergedSchema === undefined) {
        // No buildable subscription subgraph is left: drop the SSE route.
        this.#disposeSSERoute(superGraphPath);
        return;
      }
      this.#setupSSEHandler(
        subscriptionSchema(mergedSchema, this.#activePublications()),
        superGraphPath,
        subscriptionOwners(buildable, mergedSchema),
      );
      this.logger.debug(
        `SSE subscriptions enabled at supergraph level (merged from ${buildable.length} subgraph(s))`,
      );
    } catch (error) {
      this.logger.error("Failed to setup supergraph SSE: @error", error);
    }
  }

  /**
   * Set up a GraphQL-over-SSE handler at `<basePath>/stream`.
   *
   * Clients subscribe by sending a POST with `Accept: text/event-stream`
   * to the `/stream` sub-path. Authentication is handled by the normal
   * Express middleware (Authorization header), unlike WebSocket which
   * needs its own connectionParams-based auth.
   */
  #setupSSEHandler(
    schema: GraphQLSchema,
    basePath: string,
    tagsOf?: (args: ExecutionArgs) => ReadonlySet<string>,
  ) {
    if (this.#isClosing()) return;
    const ssePath = basePath + "/stream";
    let streams = this.#sseStreams.get(basePath);
    if (!streams) {
      streams = new SSEStreams();
      this.#sseStreams.set(basePath, streams);
    }
    streams.reopen();
    const rawHandler = createGraphQLSSEHandler({
      schema,
      contextFactory: (request) => {
        this.#indexes.start(request, [], this.#subscriptionStop.signal);
        return this.#makeContextFactory()(request);
      },
      streams,
      tagsOf,
    });
    const handler = streams.serve(this.#composeFetchMiddleware(rawHandler));
    // Re-created on every router update: replace this path's previous route
    // rather than pile another on top of it, and leave other paths' alone.
    this.#disposeSSERoute(basePath);
    this.sseRouteHandles.set(
      ssePath,
      this.httpAdapter.mount(ssePath, handler, { prefix: true }),
    );
  }

  #disposeSSERoute(basePath: string): void {
    const ssePath = basePath + "/stream";
    const handle = this.sseRouteHandles.get(ssePath);
    if (handle !== undefined) {
      handle.dispose();
      this.sseRouteHandles.delete(ssePath);
    }
  }

  /**
   * Compose the request-level fetch middleware chain. Auth runs first
   * (so we don't validate shard before knowing the request is even
   * authorized); the require-authenticated-caller middleware runs next,
   * before shard validation, so an anonymous caller is rejected with a
   * 401 rather than a 421; drive-ownership validation runs last.
   */
  #composeFetchMiddleware(rawHandler: FetchHandler): FetchHandler {
    let handler = rawHandler;
    if (this.#driveMiddleware) {
      handler = this.#driveMiddleware(handler);
    }
    if (this.#requireAuthMiddleware) {
      handler = this.#requireAuthMiddleware(handler);
    }
    if (this.#authMiddleware) {
      handler = this.#authMiddleware(handler);
    }
    return handler;
  }
}

/** Tags a merged-schema operation with the paths of the subgraphs it reaches. */
function subscriptionOwners(
  subgraphs: SubgraphDefinition[],
  schema: GraphQLSchema,
): (args: ExecutionArgs) => ReadonlySet<string> {
  const root = schema.getSubscriptionType()?.name ?? "Subscription";
  const owners = new Map<string, string>();
  for (const subgraph of subgraphs) {
    for (const definition of subgraph.typeDefs.definitions) {
      if (
        (definition.kind === Kind.OBJECT_TYPE_DEFINITION ||
          definition.kind === Kind.OBJECT_TYPE_EXTENSION) &&
        definition.name.value === root
      ) {
        for (const field of definition.fields ?? []) {
          owners.set(field.name.value, subgraph.url);
        }
      }
    }
  }
  return (args) => {
    const operation = getOperationAST(args.document, args.operationName);
    const tags = new Set<string>();
    if (!operation) return tags;
    for (const field of rootFields(args.document, operation)) {
      const owner = owners.get(field);
      if (owner !== undefined) tags.add(owner);
    }
    return tags;
  };
}
