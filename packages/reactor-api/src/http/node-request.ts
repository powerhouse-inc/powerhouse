import type { IncomingMessage } from "node:http";

/**
 * The Node request a Fetch Request was built from, for what the Fetch API
 * does not carry: the socket a bearer's audience set is read from (F3g).
 * The HTTP adapters bind it; the auth service reads it.
 */
const nodeRequests = new WeakMap<globalThis.Request, IncomingMessage>();

/** Internal: the adapters bind each Fetch Request they build to its Node request. */
export function bindNodeRequest(
  request: globalThis.Request,
  req: IncomingMessage,
): globalThis.Request {
  nodeRequests.set(request, req);
  return request;
}

/** The Node request `request` was built from, when an adapter built it. */
export function nodeRequestOf(
  request: globalThis.Request,
): IncomingMessage | undefined {
  return nodeRequests.get(request);
}
