import type { IAnalyticsStore } from "@powerhousedao/analytics-engine-core";
import type {
  IReactorClient,
  IReactorReadClient,
  IReactorWriteClient,
  IRelationalDb,
  ISyncManager,
} from "@powerhousedao/reactor";
import type { DocumentModelModule } from "@powerhousedao/shared/document-model";
import type { ILogger } from "document-model";
import type http from "node:http";
import { vi } from "vitest";
import type { WebSocketServer } from "ws";
import type { AuthFetchMiddleware } from "../../src/graphql/gateway/auth-middleware.js";
import type {
  AdapterRouteHandle,
  FetchHandler,
  IGatewayAdapter,
  IHttpAdapter,
} from "../../src/graphql/gateway/types.js";
import type { RequireAuthFetchMiddleware } from "../../src/graphql/gateway/require-auth-middleware.js";
import { GraphQLManager } from "../../src/graphql/graphql-manager.js";
import type { IReactorInspectionSource } from "../../src/graphql/inspection/source.js";
import type {
  Context,
  RemoteSyncSource,
  SubgraphClass,
} from "../../src/graphql/types.js";
import {
  AuthorizationPolicy,
  createAuthorizationService,
  type IAuthorizationService,
} from "../../src/services/authorization.service.js";
import type { IAttachmentClientProvider } from "../../src/services/authorized-attachment.service.js";
import { managerClientsOf } from "./client-halves.js";

/** An ILogger whose methods are spies, for asserting on log calls. */
export function makeHarnessLogger(): ILogger {
  const logger: ILogger = {
    level: "error" as const,
    verbose: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    errorHandler: vi.fn(),
    child: () => logger,
  };
  return logger;
}

/** Minimal DocumentModelModule with a DocumentDrive model - required by init(). */
export function makeDriveModule(): DocumentModelModule {
  return {
    documentModel: {
      global: {
        name: "DocumentDrive",
        id: "powerhouse/document-drive",
        specifications: [
          {
            version: 1,
            modules: [],
            // Provide a minimal state schema so buildSubgraphSchemaModule can
            // generate the DocumentDrive_DocumentDriveState type that is
            // referenced by the DocumentDrive type definition.
            state: {
              global: { schema: "type DocumentDriveState { name: String }" },
              local: { schema: "" },
            },
          },
        ],
      },
    },
  } as unknown as DocumentModelModule;
}

export function makeMockReactorClient(
  overrides: Partial<IReactorClient> = {},
): IReactorClient {
  return {
    getDocumentModelModules: vi
      .fn()
      .mockResolvedValue({ results: [makeDriveModule()] }),
    get: vi.fn().mockResolvedValue({
      header: { id: "drive-1", slug: "my-drive", meta: {} },
      state: { global: { name: "Test Drive", icon: null } },
    }),
    find: vi.fn().mockResolvedValue({
      results: [],
      options: { cursor: "", limit: 100 },
    }),
    ...overrides,
  } as unknown as IReactorClient;
}

function makeMockGatewayAdapter(): IGatewayAdapter<Context> & {
  start: ReturnType<typeof vi.fn>;
  createHandler: ReturnType<typeof vi.fn>;
  createSupergraphHandler: ReturnType<typeof vi.fn>;
  updateSupergraph: ReturnType<typeof vi.fn<() => Promise<void>>>;
  stop: ReturnType<typeof vi.fn>;
} {
  return {
    start: vi.fn().mockResolvedValue(undefined),
    createHandler: vi
      .fn()
      .mockResolvedValue(() => Promise.resolve(new Response("handler ok"))),
    createSupergraphHandler: vi
      .fn()
      .mockResolvedValue(() => Promise.resolve(new Response("supergraph ok"))),
    updateSupergraph: vi.fn<() => Promise<void>>().mockResolvedValue(undefined),
    stop: vi.fn().mockResolvedValue(undefined),
  };
}

function makeMockHttpAdapter() {
  const mounts = new Map<string, FetchHandler>();
  const handles = new Map<string, AdapterRouteHandle>();
  const disposed: AdapterRouteHandle[] = [];
  const newHandle = (): AdapterRouteHandle => {
    const handle: AdapterRouteHandle = {
      dispose: vi.fn(() => {
        disposed.push(handle);
      }),
    };
    return handle;
  };
  const adapter: IHttpAdapter = {
    setupMiddleware: vi.fn(),
    mount: vi.fn((p: string, h: FetchHandler) => {
      mounts.set(p, h);
      const handle = newHandle();
      handles.set(p, handle);
      return handle;
    }),
    getRoute: vi.fn(() => newHandle()),
    mountRawMiddleware: vi.fn(),
    mountNodeRoute: vi.fn(() => newHandle()),
    listen: vi.fn().mockResolvedValue({}),
    setupSentryErrorHandler: vi.fn(),
    handle: {},
  };
  return { adapter, mounts, handles, disposed };
}

type HarnessClients =
  | { reactorClient?: IReactorClient; clients?: never }
  | {
      reactorClient?: never;
      clients: { read: IReactorReadClient; write: IReactorWriteClient };
    };

export type HarnessOptions = HarnessClients & {
  path?: string;
  enableDocumentModelSubgraphs?: boolean;
  logger?: ILogger;
  authorizationService?: IAuthorizationService;
  attachments?: IAttachmentClientProvider;
  inspection?: IReactorInspectionSource;
  remoteSync?: RemoteSyncSource;
  syncManager?: ISyncManager;
  reportError?: (error: unknown) => void;
  gatewayAdapter?: IGatewayAdapter<Context>;
  hostValidation?: "log" | "refuse";
};

export function makeHarness(options: HarnessOptions = {}) {
  const {
    adapter: httpAdapter,
    mounts,
    handles,
    disposed,
  } = makeMockHttpAdapter();
  const gatewayAdapter = makeMockGatewayAdapter();
  const reactorClient = options.reactorClient ?? makeMockReactorClient();
  const httpServer = {} as http.Server;
  const wsServer = {
    close: vi.fn((cb?: () => void) => cb?.()),
    setMaxListeners: vi.fn(),
  } as unknown as WebSocketServer;

  const manager = new GraphQLManager({
    path: options.path ?? "/",
    httpServer,
    wsServer,
    ...(options.clients
      ? { readClient: options.clients.read, writeClient: options.clients.write }
      : managerClientsOf(reactorClient)),
    relationalDb: {} as IRelationalDb,
    analyticsStore: {} as IAnalyticsStore,
    syncManager: options.syncManager ?? ({} as ISyncManager),
    logger: options.logger ?? makeHarnessLogger(),
    httpAdapter,
    gatewayAdapter: options.gatewayAdapter ?? gatewayAdapter,
    featureFlags: {
      enableDocumentModelSubgraphs:
        options.enableDocumentModelSubgraphs ?? false,
    },
    port: 4001,
    authorizationService:
      options.authorizationService ??
      createAuthorizationService({
        admins: [],
        defaultProtection: false,
        policy: AuthorizationPolicy.OPEN,
      }),
    attachments: options.attachments,
    inspection: options.inspection,
    remoteSync: options.remoteSync,
    reportError: options.reportError,
    hostValidation: options.hostValidation,
  });

  return {
    manager,
    httpAdapter,
    mounts,
    handles,
    disposed,
    gatewayAdapter,
    reactorClient,
    httpServer,
    wsServer,
  };
}

/** Run init() to completion, flushing the debounced updateRouter() call. */
export async function initAndFlush(
  manager: GraphQLManager,
  coreSubgraphs: SubgraphClass[] = [],
  authMiddleware?: AuthFetchMiddleware,
  requireAuthMiddleware?: RequireAuthFetchMiddleware,
) {
  const initPromise = manager.init(
    coreSubgraphs,
    authMiddleware,
    requireAuthMiddleware,
  );
  await vi.runAllTimersAsync();
  await initPromise;
}
