import { makeExecutableSchema } from "@graphql-tools/schema";
import type {
  IReactorReadClient,
  IReactorWriteClient,
} from "@powerhousedao/reactor";
import type { ILogger } from "document-model";
import type { IndexRoutesConfig } from "../../api-config.js";
import {
  AuthorizationPolicy,
  createAuthorizationService,
  type IAuthorizationService,
} from "../../services/authorization.service.js";
import type { DocumentPermissionService } from "../../services/document-permission.service.js";
import { executeHostedQuery } from "../execute-hosted-query.js";
import { ApolloGatewayAdapter } from "../gateway/adapter-gateway-apollo.js";
import type { FetchHandler } from "../gateway/types.js";
import type { GraphQLManager } from "../graphql-manager.js";
import { missingClient } from "../missing-client.js";
import { RequestClientBinder } from "../request-clients.js";
import { checkSubgraphClass } from "./admission.js";
import { SubgraphError } from "./errors.js";
import type { ISubgraph, SubgraphClass } from "../types.js";
import { indexEndpoint } from "../indexes/endpoint.js";
import {
  bindIndexContext,
  IndexHost,
  type IndexPublication,
  requestCaller,
  withoutStandaloneIndexes,
} from "../indexes/request.js";

export type IndexReplayOptions = {
  readonly readClient: IReactorReadClient;
  readonly writeClient: IReactorWriteClient;
  readonly indexes: IndexRoutesConfig;
  readonly logger: ILogger;
  readonly subgraphs: readonly SubgraphClass[];
  readonly authorizationService?: IAuthorizationService;
  readonly documentPermissionService?: DocumentPermissionService;
};

/** Replays published queries as fixture principals. No network listener or storage services. */
export async function createIndexReplayHost(
  options: IndexReplayOptions,
): Promise<Pick<GraphQLManager, "executeSubgraph" | "shutdown">> {
  const authorization =
    options.authorizationService ??
    createAuthorizationService({
      admins: [],
      policy: AuthorizationPolicy.OPEN,
      defaultProtection: false,
    });
  const indexes = new IndexHost(
    {
      authorization,
      permissions: options.documentPermissionService,
      read: options.readClient,
    },
    options.indexes,
  );
  const gateway = new ApolloGatewayAdapter(options.logger);
  const readClient = withoutStandaloneIndexes(options.readClient);
  const binder = new RequestClientBinder(readClient, options.writeClient);
  const publications: IndexPublication[] = [];
  const instances: ISubgraph[] = [];
  const handlers = new Map<string, FetchHandler>();
  const unavailable = "This service is not available during index replay.";
  async function shutdown() {
    handlers.clear();
    try {
      for (const instance of instances.splice(0))
        await instance.onDisconnect?.();
    } finally {
      await gateway.stop();
    }
  }
  try {
    for (const Class of options.subgraphs) {
      const checked = checkSubgraphClass(Class, "registration");
      if (!checked || handlers.has(checked.name))
        throw new SubgraphError(
          "PH-DM-INDEX-PUBLICATION: expected one managed subgraph per name.",
        );
      indexes.validatePublication(checked);
      const instance: ISubgraph = new Class({
        readClient,
        authorizationService: authorization,
        documentPermissionService: options.documentPermissionService,
        http: missingClient("http", unavailable),
        graphqlManager: missingClient("graphqlManager", unavailable),
        syncManager: missingClient("syncManager", unavailable),
        relationalDb: missingClient("relationalDb", unavailable),
        analyticsStore: missingClient("analyticsStore", unavailable),
      });
      instances.push(instance);
      indexes.validatePublication(checkSubgraphClass(instance, "construction"));
      await instance.onSetup?.();
      const publication = checkSubgraphClass(instance, "setup");
      if (!publication || publication.signature !== checked.signature)
        throw new SubgraphError(
          "PH-DM-INDEX-PUBLICATION: replay binding changed.",
        );
      indexes.validatePublication(publication);
      publications.push(publication);
      const schema = makeExecutableSchema({
        typeDefs: instance.typeDefs,
        resolvers: binder.bindResolvers(instance.resolvers),
      });
      const handler = await gateway.createHandler(schema, (request) =>
        Promise.resolve(
          bindIndexContext(
            {
              user: requestCaller(request),
              headers: {},
              db: undefined,
              clients: binder.unboundClients(),
            },
            request,
          ),
        ),
      );
      handlers.set(
        instance.name,
        indexEndpoint(handler, indexes, () => ({
          schema,
          publications: [publication],
          current: () => handlers.has(instance.name),
        })),
      );
    }
    indexes.validateRoutes(publications);
    return {
      shutdown,
      executeSubgraph(name, request) {
        const handler = handlers.get(name);
        if (!handler)
          throw new SubgraphError("Unknown replay subgraph: " + name);
        return executeHostedQuery(
          name,
          new URL("http://localhost/graphql/" + name),
          handler,
          request,
          authorization.config.admins,
          false,
        );
      },
    };
  } catch (error) {
    await shutdown();
    throw error;
  }
}
