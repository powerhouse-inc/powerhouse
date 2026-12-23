import type { ILogger } from "document-model";
import type { Context } from "../types.js";
import type { IGatewayAdapter, IHttpAdapter } from "./types.js";

/**
 * `stitching` (the default) merges every subgraph into one in-process schema
 * with graphql-tools; `mercurius` is a federation gateway for the Fastify
 * HTTP adapter.
 */
export type GatewayAdapterType = "mercurius" | "stitching";
export type HttpAdapterType = "express" | "fastify";

export async function createGatewayAdapter(
  type: GatewayAdapterType,
  logger: ILogger,
): Promise<IGatewayAdapter<Context>> {
  switch (type) {
    case "mercurius": {
      const { MercuriusGatewayAdapter } =
        await import("./adapter-gateway-mercurius.js");
      return new MercuriusGatewayAdapter(logger);
    }
    case "stitching": {
      const { StitchingGatewayAdapter } =
        await import("./adapter-gateway-stitching.js");
      return new StitchingGatewayAdapter(logger);
    }
  }
}

export type HttpAdapterSetup = {
  adapter: IHttpAdapter;
};

export async function createHttpAdapter(
  type: HttpAdapterType,
): Promise<HttpAdapterSetup> {
  switch (type) {
    case "express": {
      const { createExpressHttpAdapter } =
        await import("./adapter-http-express.js");
      return createExpressHttpAdapter();
    }
    case "fastify": {
      const { createFastifyHttpAdapter } =
        await import("./adapter-http-fastify.js");
      return createFastifyHttpAdapter();
    }
  }
}
