import { type ApolloServer, HeaderMap } from "@apollo/server";
import type { Context } from "../types.js";
import type { FetchHandler, GatewayContextFactory } from "./types.js";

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
        body = (await request.json()) as unknown;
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
