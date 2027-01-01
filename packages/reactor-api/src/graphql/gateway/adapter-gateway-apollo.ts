import type {
  GetDataSourceFunction,
  GraphQLDataSourceProcessOptions,
  ServiceDefinition,
  SubgraphHealthCheckFunction,
  SupergraphSdlUpdateFunction,
} from "@apollo/gateway";
import {
  ApolloGateway,
  LocalCompose,
  RemoteGraphQLDataSource,
} from "@apollo/gateway";
import { ApolloServer, HeaderMap } from "@apollo/server";
import { ApolloServerPluginInlineTraceDisabled } from "@apollo/server/plugin/disabled";
import { ApolloServerPluginDrainHttpServer } from "@apollo/server/plugin/drainHttpServer";
import { ApolloServerPluginLandingPageLocalDefault } from "@apollo/server/plugin/landingPage/default";
import { buildSubgraphSchema } from "@apollo/subgraph";
import type { ILogger } from "document-model";
import type { GraphQLSchema } from "graphql";
import type http from "node:http";
import type { Context } from "../types.js";
import { SubgraphHandlers } from "./subgraph-handlers.js";
import {
  HANDED_AUTH_HEADER,
  handOverContextAuth,
  loopbackUrl,
} from "./auth-middleware.js";
import { operationBody } from "./operation-body.js";
import type {
  FetchHandler,
  GatewayContextFactory,
  IGatewayAdapter,
  SubgraphDefinition,
} from "./types.js";

/**
 * Drop subgraphs whose typeDefs cannot be built into a valid subgraph schema in
 * isolation — e.g. a duplicate type definition within a single subgraph (Sentry
 * #917) — so one broken subgraph is excluded instead of failing the build for
 * everyone. Each excluded subgraph is logged; the rest are composed.
 *
 * Scope: this only catches per-subgraph build failures. Errors that surface only
 * when subgraphs are composed together (cross-subgraph type or `@key` conflicts)
 * are still thrown by `LocalCompose.initialize()` and are NOT handled here.
 */
export function filterComposableSubgraphs(
  serviceList: ServiceDefinition[],
  logger?: Pick<ILogger, "error">,
): ServiceDefinition[] {
  return serviceList.filter((service) => {
    try {
      // Array form: @apollo/subgraph 2.15 dropped the bare-module overload.
      buildSubgraphSchema([{ typeDefs: service.typeDefs }]);
      return true;
    } catch (error) {
      logger?.error(
        `Excluding subgraph "${service.name}" from supergraph composition: ${
          error instanceof Error ? error.message : String(error)
        }`,
      );
      return false;
    }
  });
}

/**
 * Forwards the incoming authorization header to federated subgraph requests,
 * and, to the host's own mount, the door's verdict on the front request
 * ({@link HANDED_AUTH_HEADER}): the sub-request comes over loopback, so a
 * second check of the bearer would judge it by `localhost` rather than by
 * the name the client used (F3g).
 */
class AuthenticatedDataSource extends RemoteGraphQLDataSource {
  constructor(
    config?: ConstructorParameters<typeof RemoteGraphQLDataSource>[0],
  ) {
    // Node's fetch retires a pooled connection before the subgraph server's advertised keep-alive
    // timeout; Apollo's default make-fetch-happen agent holds it until the server closes it under us.
    super({
      fetcher: fetch as RemoteGraphQLDataSource["fetcher"],
      ...config,
    });
  }

  override willSendRequest(options: GraphQLDataSourceProcessOptions) {
    const { authorization } = options.context.headers as {
      authorization: string;
    };
    const http = options?.request.http;
    if (!http) return;
    if (authorization) http.headers.set("authorization", authorization);
    if (loopbackUrl(http.url)) {
      const handle = handOverContextAuth(options.context);
      if (handle) http.headers.set(HANDED_AUTH_HEADER, handle);
    }
  }
}

export class ApolloGatewayAdapter implements IGatewayAdapter<Context> {
  readonly #logger: ILogger;
  #lifetime = 0;
  readonly #servers = new SubgraphHandlers();

  #gateway?: ApolloGateway;

  supergraphSchema(): GraphQLSchema | undefined {
    return this.#gateway?.schema;
  }

  #supergraphServer: ApolloServer<Context> | null = null;
  #gatewayOptions: {
    update: SupergraphSdlUpdateFunction;
    healthCheck: SubgraphHealthCheckFunction;
    getDataSource: GetDataSourceFunction;
  } | null = null;
  #getSubgraphs: (() => SubgraphDefinition[]) | null = null;

  constructor(logger: ILogger) {
    this.#logger = logger;
  }

  async start(_httpServer: http.Server): Promise<void> {
    // Per-subgraph Apollo servers start lazily in createHandler.
    // Nothing to do here.
  }

  async createHandler(
    schema: GraphQLSchema,
    contextFactory: GatewayContextFactory<Context>,
  ): Promise<FetchHandler> {
    const lifetime = this.#lifetime;
    const server = new ApolloServer<Context>({
      schema,
      logger: this.#logger,
      introspection: true,
      // Each ApolloServer otherwise registers its own SIGINT/SIGTERM handler
      // that re-emits the signal via process.kill after server.stop() resolves.
      // With many subgraph servers that re-emit lands while the reactor's
      // graceful-shutdown chain is mid-flight, looking like a "second SIGINT"
      // to the reactor and aborting cleanup. The reactor drives our shutdown
      // end-to-end (see ReactorBuilder.attachSignalHandlers), so opt out.
      stopOnTerminationSignals: false,
      plugins: [
        ApolloServerPluginInlineTraceDisabled(),
        ApolloServerPluginLandingPageLocalDefault(),
      ],
    });
    await server.start();
    if (lifetime !== this.#lifetime) {
      await server.stop();
      throw new Error("Gateway stopped while starting a subgraph.");
    }
    return this.#servers.track(
      createApolloFetchHandler(server, contextFactory),
      () => server.stop(),
    );
  }

  async createSupergraphHandler(
    getSubgraphs: () => SubgraphDefinition[],
    httpServer: http.Server,
    contextFactory: GatewayContextFactory<Context>,
  ): Promise<FetchHandler> {
    if (this.#supergraphServer) {
      throw new Error("Supergraph server is already running");
    }

    this.#getSubgraphs = getSubgraphs;

    const gateway = new ApolloGateway({
      supergraphSdl: async (options) => {
        this.#gatewayOptions = options;
        return await this.#buildSupergraphSdl();
      },
      buildService: (serviceConfig) =>
        new AuthenticatedDataSource(serviceConfig),
    });

    this.#gateway = gateway;
    this.#supergraphServer = new ApolloServer<Context>({
      gateway,
      logger: this.#logger,
      introspection: true,
      stopOnTerminationSignals: false,
      plugins: [
        ApolloServerPluginDrainHttpServer({ httpServer }),
        ApolloServerPluginInlineTraceDisabled(),
        ApolloServerPluginLandingPageLocalDefault(),
      ],
    });

    await this.#supergraphServer.start();
    return createApolloFetchHandler(this.#supergraphServer, contextFactory);
  }

  async updateSupergraph(): Promise<void> {
    const lifetime = this.#lifetime;
    if (!this.#gatewayOptions || !this.#getSubgraphs) {
      // Not yet initialized - no-op.
      return;
    }
    const { supergraphSdl } = await this.#buildSupergraphSdl();
    if (lifetime === this.#lifetime) this.#gatewayOptions.update(supergraphSdl);
  }

  async #buildSupergraphSdl() {
    if (!this.#gatewayOptions || !this.#getSubgraphs) {
      throw new Error("Gateway is not ready");
    }
    const serviceList: ServiceDefinition[] = this.#getSubgraphs().map((s) => ({
      name: s.name,
      typeDefs: s.typeDefs,
      url: s.url,
    }));
    const composableServiceList = filterComposableSubgraphs(
      serviceList,
      this.#logger,
    );
    const localCompose = new LocalCompose({
      localServiceList: composableServiceList,
    });
    return localCompose.initialize(this.#gatewayOptions);
  }

  async stop(): Promise<void> {
    this.#lifetime++;
    await this.#servers.stop();

    if (this.#supergraphServer) {
      await this.#supergraphServer.stop();
      this.#supergraphServer = null;
    }
    this.#gateway = undefined;
    this.#gatewayOptions = null;
    this.#getSubgraphs = null;
  }
}

/**
 * Wrap an existing ApolloServer as a Fetch API handler.
 * Does not manage server lifecycle; caller is responsible for start/stop.
 */
export function createApolloFetchHandler(
  server: ApolloServer<Context>,
  contextFactory: GatewayContextFactory<Context>,
): FetchHandler {
  return async (request: Request): Promise<Response> => {
    const url = new URL(request.url);
    const headers = new HeaderMap();
    request.headers.forEach((value, key) => headers.set(key, value));

    let body: unknown = undefined;
    if (request.method !== "GET" && request.method !== "HEAD") {
      try {
        body = await operationBody(request);
      } catch {
        // body may be empty for some requests
      }
    }

    const result = await server.executeHTTPGraphQLRequest({
      httpGraphQLRequest: {
        method: request.method.toUpperCase(),
        headers,
        search: url.search,
        body,
      },
      context: () => contextFactory(request),
    });

    const responseHeaders = new Headers();
    for (const [key, value] of result.headers) {
      responseHeaders.set(key, value);
    }

    let responseBody: string;
    if (result.body.kind === "complete") {
      responseBody = result.body.string;
    } else {
      const chunks: string[] = [];
      for await (const chunk of result.body.asyncIterator) {
        chunks.push(chunk);
      }
      responseBody = chunks.join("");
    }

    return new Response(responseBody, {
      status: result.status ?? 200,
      headers: responseHeaders,
    });
  };
}
