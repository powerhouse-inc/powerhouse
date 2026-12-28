import {
  createServer,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";

/** A fixture request can fail while reading the body, including on client disconnect. */
export function createFixtureServer(
  handle: (request: IncomingMessage, response: ServerResponse) => Promise<void>,
) {
  return createServer((request, response) => {
    void handle(request, response).catch((error) => response.destroy(error));
  });
}
