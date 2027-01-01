import type { ServerResponse } from "node:http";

/** The request body may already be fully consumed while the client is still awaiting a result. */
export function disconnectSignal(response: ServerResponse): AbortSignal {
  const controller = new AbortController();
  response.once("close", () => {
    if (!response.writableFinished) controller.abort();
  });
  return controller.signal;
}
