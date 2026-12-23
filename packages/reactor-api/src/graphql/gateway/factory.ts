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

/**
 * Builds a gateway adapter by name.
 *
 * `"apollo"` is accepted for code written before the Apollo federation
 * gateway was removed: it logs a warning and builds the stitching gateway.
 * @deprecated for the `"apollo"` name; pass `"stitching"`.
 */
export async function createGatewayAdapter(
  type: GatewayAdapterType | "apollo",
  logger: ILogger,
): Promise<IGatewayAdapter<Context>> {
  switch (type) {
    case "mercurius": {
      const { MercuriusGatewayAdapter } =
        await import("./adapter-gateway-mercurius.js");
      return new MercuriusGatewayAdapter(logger);
    }
    case "apollo":
      logger.warn(
        'The gateway adapter "apollo" was removed; using "stitching", the default. Pass "stitching" to silence this warning.',
      );
    // falls through
    case "stitching": {
      const { StitchingGatewayAdapter } =
        await import("./adapter-gateway-stitching.js");
      return new StitchingGatewayAdapter(logger);
    }
    default:
      throw new Error(
        `Unknown gateway adapter "${String(type)}"; expected "stitching" or "mercurius"`,
      );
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
