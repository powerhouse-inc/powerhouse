import type {
  MercuriusGatewayOptions,
  MercuriusGatewayService,
} from "@mercuriusjs/gateway";
import mercuriusGateway from "@mercuriusjs/gateway";
import Fastify from "fastify";
import type {
  FastifyInstance,
  FastifyPluginCallback,
  FastifyReply,
  FastifyRequest,
} from "fastify";
import mercurius from "mercurius";
import type { MercuriusOptions } from "mercurius";
import type { ILogger } from "document-model";
import {
  Kind,
  parse,
  print,
  visit,
  type DocumentNode,
  type GraphQLSchema,
} from "graphql";
import {
  HANDED_AUTH_HEADER,
  handOverContextAuth,
  loopbackUrl,
} from "./auth-middleware.js";
import type http from "node:http";
import { AsyncLocalStorage } from "node:async_hooks";
import type { Context } from "../types.js";
import { handlerLifetime, SubgraphHandlers } from "./subgraph-handlers.js";
import type {
  FetchHandler,
  GatewayContextFactory,
  IGatewayAdapter,
  SubgraphDefinition,
} from "./types.js";

/**
 * Threads the original Fetch API Request through Mercurius's internal
 * fastify.inject() call so that contextFactory (which uses the auth WeakMap
 * from auth-middleware.ts) receives the same Request object that auth
 * middleware populated before calling the handler.
 */
const requestAls = new AsyncLocalStorage<Request>();

// @mercuriusjs/gateway exports a plain `(instance, opts) => void` rather than
// a typed FastifyPluginCallback — cast once here.
// The gateway plugin's accepted options are the intersection of the base
// MercuriusOptions and MercuriusGatewayOptions (mirroring the unexported
// MercuriusFederationOptions type in the package).
type GatewayPluginOptions = MercuriusOptions & MercuriusGatewayOptions;
const mercuriusGatewayPlugin =
  mercuriusGateway as unknown as FastifyPluginCallback<GatewayPluginOptions>;

export class MercuriusGatewayAdapter implements IGatewayAdapter<Context> {
  readonly #logger: ILogger;
  #lifetime = 0;
  readonly #apps = new SubgraphHandlers();

  #supergraph?: {
    schema: GraphQLSchema;
    handle: FetchHandler;
    release: () => void;
  };
  #getSubgraphs: (() => SubgraphDefinition[]) | null = null;
  #supergraphContextFactory: GatewayContextFactory<Context> | null = null;

  supergraphSchema(): GraphQLSchema | undefined {
    return this.#supergraph?.schema;
  }

  constructor(logger: ILogger) {
    this.#logger = logger;
  }

  async start(_httpServer: http.Server): Promise<void> {
    // Mercurius instances are started lazily in createHandler /
    // createSupergraphHandler — nothing to do here.
  }

  async createHandler(
    schema: GraphQLSchema,
    contextFactory: GatewayContextFactory<Context>,
  ): Promise<FetchHandler> {
    const lifetime = this.#lifetime;
    const app = await buildMercuriusApp(schema, contextFactory, this.#logger);
    if (lifetime !== this.#lifetime) {
      await app.close();
      throw new Error("Gateway stopped while starting a subgraph.");
    }
    return this.#apps.track(buildFetchHandler(app), async () => {
      await app.close();
    });
  }

  async createSupergraphHandler(
    getSubgraphs: () => SubgraphDefinition[],
    _httpServer: http.Server,
    contextFactory: GatewayContextFactory<Context>,
  ): Promise<FetchHandler> {
    if (this.#supergraph) {
      throw new Error("Supergraph is already running");
    }
    this.#getSubgraphs = getSubgraphs;
    this.#supergraphContextFactory = contextFactory;
    const lifetime = this.#lifetime;
    const app = await buildGatewayApp(
      getSubgraphs(),
      contextFactory,
      this.#logger,
    );

    if (lifetime !== this.#lifetime) {
      await app.close();
      throw new Error("Gateway stopped while starting the supergraph.");
    }
    this.#installSupergraph(app);
    return (request) =>
      this.#supergraph?.handle(request) ??
      Promise.resolve(new Response("Gateway not ready", { status: 503 }));
  }

  #installSupergraph(app: FastifyInstance) {
    const previous = this.#supergraph;
    const handler = this.#apps.track(buildFetchHandler(app), async () => {
      await app.close();
    });
    // Closing Fastify destroys federation's HTTP clients even during inject().
    const lifetime = handlerLifetime(() => {
      void handler.dispose?.().catch((error: unknown) => {
        this.#logger.error(
          "Could not close the retired Mercurius gateway",
          error,
        );
      });
    });
    this.#supergraph = {
      schema: app.graphql.schema,
      handle: lifetime.wrap(handler),
      release: lifetime.release,
    };
    previous?.release();
  }

  async updateSupergraph(): Promise<void> {
    const lifetime = this.#lifetime;
    if (!this.#getSubgraphs || !this.#supergraphContextFactory) return;
    const newApp = await buildGatewayApp(
      this.#getSubgraphs(),
      this.#supergraphContextFactory,
      this.#logger,
    );
    if (lifetime !== this.#lifetime) {
      await newApp.close();
      return;
    }
    this.#installSupergraph(newApp);
  }

  async stop(): Promise<void> {
    this.#lifetime++;
    this.#supergraph = undefined;
    this.#getSubgraphs = null;
    this.#supergraphContextFactory = null;
    await this.#apps.stop();
  }
}

// ── Fastify instance factories ────────────────────────────────────────────────

function makeContextFn(
  contextFactory: GatewayContextFactory<Context>,
  logger: ILogger,
) {
  return (_req: FastifyRequest, _reply: FastifyReply) => {
    const request = requestAls.getStore();
    if (!request) {
      logger.error("[mercurius] No Fetch Request in AsyncLocalStorage");
      throw new Error("No Fetch Request in AsyncLocalStorage");
    }
    return contextFactory(request);
  };
}

async function buildMercuriusApp(
  schema: GraphQLSchema,
  contextFactory: GatewayContextFactory<Context>,
  logger: ILogger,
): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });

  await app.register(mercurius, {
    schema,
    graphiql: false,
    persistedQueryProvider: mercurius.persistedQueryDefaults.automatic(256),
    context: makeContextFn(contextFactory, logger),
    // External federation clients use the same v1 root declarations.
    resolvers: {
      _Service: {
        sdl: (parent: { sdl?: string }) =>
          parent.sdl ? serviceSDL(parse(parent.sdl)) : "",
      },
    },
  } satisfies MercuriusOptions);

  await app.ready();
  return app;
}

// The Mercurius federation planner looks up root fields in extensionTypeMap.
function serviceSDL(document: DocumentNode) {
  return print(
    visit(document, {
      ObjectTypeDefinition(node) {
        if (!["Query", "Mutation", "Subscription"].includes(node.name.value))
          return;
        return {
          ...node,
          kind: Kind.OBJECT_TYPE_EXTENSION,
          description: undefined,
        };
      },
    }),
  );
}

async function buildGatewayApp(
  subgraphs: SubgraphDefinition[],
  contextFactory: GatewayContextFactory<Context>,
  logger: ILogger,
): Promise<FastifyInstance> {
  const app = Fastify({ logger: false });

  await app.register(mercuriusGatewayPlugin, {
    gateway: {
      errorHandler(error) {
        throw error;
      },
      // Compose from the checked modules. A managed endpoint hides _service.
      services: subgraphs.map<MercuriusGatewayService>((s) => ({
        name: s.name,
        url: s.url,
        schema: serviceSDL(s.typeDefs),
        rewriteHeaders: (
          headers?: http.IncomingHttpHeaders,
          context?: object,
        ) => {
          if (!loopbackUrl(s.url)) return {};
          const handover = context && handOverContextAuth(context);
          return {
            ...(headers?.authorization && {
              authorization: headers.authorization,
            }),
            ...(handover && { [HANDED_AUTH_HEADER]: handover }),
          };
        },
      })),
    },
    graphiql: false,
    persistedQueryProvider: mercurius.persistedQueryDefaults.automatic(256),
    context: makeContextFn(contextFactory, logger),
  });

  await app.ready();
  return app;
}

// ── Fetch API bridge ──────────────────────────────────────────────────────────

function buildFetchHandler(app: FastifyInstance): FetchHandler {
  return (request: Request): Promise<Response> =>
    requestAls.run(request, () => injectRequest(app, request));
}

async function injectRequest(
  app: FastifyInstance,
  request: Request,
): Promise<Response> {
  const body =
    request.method !== "GET" && request.method !== "HEAD"
      ? await request.clone().text()
      : undefined;

  const headers: Record<string, string> = {};
  request.headers.forEach((value, key) => {
    headers[key] = value;
  });

  const response = await app.inject({
    method: request.method as
      | "DELETE"
      | "GET"
      | "HEAD"
      | "OPTIONS"
      | "PATCH"
      | "POST"
      | "PUT",
    url: "/graphql" + new URL(request.url).search,
    headers,
    payload: body,
  });

  const responseHeaders: Record<string, string> = {};
  for (const [key, value] of Object.entries(response.headers)) {
    if (value !== undefined) responseHeaders[key] = String(value);
  }

  return new Response(response.payload, {
    status: response.statusCode,
    headers: responseHeaders,
  });
}
