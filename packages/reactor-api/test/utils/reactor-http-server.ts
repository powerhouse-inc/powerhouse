import type { IAnalyticsStore } from "@powerhousedao/analytics-engine-core";
import type {
  IDriveNodeSource,
  IReactorReadClient,
  IReactorWriteClient,
  IRelationalDb,
  ISyncManager,
} from "@powerhousedao/reactor";
import type { ILogger } from "document-model";
import type http from "node:http";
import { vi } from "vitest";
import { WebSocketServer } from "ws";
import { StitchingGatewayAdapter } from "../../src/graphql/gateway/adapter-gateway-stitching.js";
import { ExpressHttpAdapter } from "../../src/graphql/gateway/adapter-http-express.js";
import { createAuthFetchMiddleware } from "../../src/graphql/gateway/auth-middleware.js";
import type { DriveStore } from "../../src/graphql/gateway/drive-ownership-cache.js";
import { GraphQLManager } from "../../src/graphql/graphql-manager.js";
import { ReactorSubgraph } from "../../src/graphql/reactor/subgraph.js";
import type { AuthService } from "../../src/services/auth.service.js";
import type { IAuthorizationService } from "../../src/services/authorization.service.js";
import type { DocumentPermissionService } from "../../src/services/document-permission.service.js";

const silentLogger: ILogger = {
  level: "error" as const,
  verbose: vi.fn(),
  debug: vi.fn(),
  info: vi.fn(),
  warn: vi.fn(),
  error: vi.fn(),
  errorHandler: vi.fn(),
  child: () => silentLogger,
};

// The bearer is the caller's address.
const bearerIsAddress = {
  authenticateRequest: (request: globalThis.Request) => {
    const token = request.headers.get("authorization")?.split(" ")[1];
    return Promise.resolve({
      user: token
        ? { address: token, chainId: 1, networkId: "eip155", appKey: "" }
        : undefined,
      admins: [],
      auth_enabled: true,
    });
  },
} as unknown as AuthService;

export type ReactorHttpServer = {
  /** The reactor subgraph's endpoint, as a GraphQL client is given it. */
  readonly url: string;
  /** The gateway's endpoint, which serves the per-model subgraphs. */
  readonly supergraphUrl: string;
  readonly manager: GraphQLManager;
  close(): Promise<void>;
};

/**
 * The reactor subgraph served the way a Switchboard serves it: a real HTTP
 * adapter, the default (stitching) gateway, and the auth and drive middleware
 * in front.
 * `clients` is anything carrying the halves: a client module, or the facade.
 * `sync.syncManager` serves the sync fields (none by default), and
 * `sync.documentPermissionService` is the store the subgraph writes rows to.
 * `enableDocumentModelSubgraphs` serves the per-model subgraphs too.
 */
export async function startReactorHttpServer(
  clients: { read: IReactorReadClient; write: IReactorWriteClient },
  authorizationService: IAuthorizationService,
  driveStore?: DriveStore,
  driveNodes?: IDriveNodeSource,
  sync: {
    syncManager?: ISyncManager;
    documentPermissionService?: DocumentPermissionService;
  } = {},
  enableDocumentModelSubgraphs = false,
): Promise<ReactorHttpServer> {
  const httpAdapter = new ExpressHttpAdapter();
  const server = (await httpAdapter.listen(
    0,
    undefined,
    "127.0.0.1",
  )) as http.Server;
  const { port } = server.address() as { port: number };
  const gatewayAdapter = new StitchingGatewayAdapter(silentLogger);
  const manager = new GraphQLManager({
    path: "/",
    httpServer: server,
    wsServer: new WebSocketServer({ noServer: true }),
    readClient: clients.read,
    writeClient: clients.write,
    relationalDb: {} as IRelationalDb,
    analyticsStore: {} as IAnalyticsStore,
    syncManager: sync.syncManager ?? ({} as ISyncManager),
    documentPermissionService: sync.documentPermissionService,
    logger: silentLogger,
    httpAdapter,
    gatewayAdapter,
    featureFlags: { enableDocumentModelSubgraphs },
    port,
    authorizationService,
    driveStore,
    driveNodes,
  });
  await manager.init(
    [ReactorSubgraph],
    createAuthFetchMiddleware(bearerIsAddress),
    undefined,
  );
  return {
    url: `http://127.0.0.1:${port}/graphql/r`,
    supergraphUrl: `http://127.0.0.1:${port}/graphql`,
    manager,
    close: async () => {
      await gatewayAdapter.stop();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
}
