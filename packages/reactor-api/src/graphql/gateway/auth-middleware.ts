import { randomBytes } from "node:crypto";
import type { AuthContext, AuthService } from "../../services/auth.service.js";
import { runAsCaller } from "../../services/host-session-scope.js";
import { scopeOf, setRequestScope } from "../indexes/context.js";
import type { IndexRequest } from "../indexes/request.js";
import type { FetchHandler } from "./types.js";

export type AuthFetchMiddleware = (handler: FetchHandler) => FetchHandler;

const authContextMap = new WeakMap<globalThis.Request, AuthContext>();

/** Internal — only `graphql-manager.ts` should call this. */
export function getAuthContext(
  request: globalThis.Request,
): AuthContext | undefined {
  return authContextMap.get(request);
}

/**
 * Internal — for a request the host builds itself (an in-process subgraph
 * query on behalf of a principal it already knows), what the auth
 * middleware would have recorded had the request carried that principal's
 * bearer. Only `graphql-manager.ts` should call this.
 */
export function setAuthContext(
  request: globalThis.Request,
  context: AuthContext,
): void {
  authContextMap.set(request, context);
}

const LOOPBACK_HOSTNAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);

/** Whether a sub-request to `url` stays on this computer (the host's own mount). */
export function loopbackUrl(url: string | undefined): boolean {
  try {
    return url !== undefined && LOOPBACK_HOSTNAMES.has(new URL(url).hostname);
  } catch {
    return false;
  }
}

/**
 * The header a supergraph's sub-request to this host's own subgraph mount
 * carries the front request's verdict in: a handle, made for that one
 * sub-request, to the {@link AuthContext} the door gave the front request.
 * The subgraph's door takes the verdict instead of verifying the bearer a
 * second time, against a request that came over loopback from the gateway
 * and so names the host `localhost` (F3g). The door strips the header from
 * every request it sees, so no resolver reads it; a handle is good once,
 * for a minute, in this process only.
 */
export const HANDED_AUTH_HEADER = "x-powerhouse-handed-auth";

const HANDOVER_TTL_MS = 60_000;

/** Handles in the order they were made, so the oldest expire first. */
const handovers = new Map<
  string,
  { auth: AuthContext; expiresAt: number; scope?: IndexRequest }
>();

/** The door's verdict a request context was built with (enumerable, so a cloned context keeps it). */
const CONTEXT_AUTH = Symbol("powerhouse.contextAuth");

/**
 * Internal — records on a request's GraphQL context the verdict its door
 * gave, so the gateway can hand it to the sub-requests it sends for it.
 */
export function withContextAuth<T extends object>(
  context: T,
  auth: AuthContext | undefined,
): T {
  if (auth) (context as Record<symbol, unknown>)[CONTEXT_AUTH] = auth;
  return context;
}

/**
 * Internal — a handle to the verdict `context` was built with, for one
 * sub-request to this host ({@link HANDED_AUTH_HEADER}). Undefined when
 * no door gave the context a verdict.
 */
export function handOverContextAuth(context: object): string | undefined {
  const auth = (context as Record<symbol, unknown>)[CONTEXT_AUTH] as
    | AuthContext
    | undefined;
  if (!auth) return undefined;
  const now = Date.now();
  for (const [handle, entry] of handovers) {
    if (entry.expiresAt > now) break;
    handovers.delete(handle);
  }
  const handle = randomBytes(32).toString("base64url");
  handovers.set(handle, {
    auth,
    expiresAt: now + HANDOVER_TTL_MS,
    scope: scopeOf(context),
  });
  return handle;
}

/** The verdict `request`'s handle names, once; the header is stripped either way. */
function takeHandedAuth(request: globalThis.Request): AuthContext | undefined {
  const handle = request.headers.get(HANDED_AUTH_HEADER);
  if (handle === null) return undefined;
  try {
    request.headers.delete(HANDED_AUTH_HEADER);
  } catch {
    // Immutable headers: the handle is spent below all the same.
  }
  const entry = handovers.get(handle);
  if (!entry) return undefined;
  handovers.delete(handle);
  if (entry.expiresAt <= Date.now()) return;
  if (entry.scope) setRequestScope(request, entry.scope);
  return entry.auth;
}

/**
 * GraphQL's door: it takes a host session token too, and runs the request in
 * the scope of that session, so no administration answers yes for it. A
 * sub-request the gateway sends for a front request this door already
 * admitted carries that verdict ({@link HANDED_AUTH_HEADER}), and is not
 * verified again.
 */
export function createAuthFetchMiddleware(
  authService: AuthService,
): AuthFetchMiddleware {
  return (next: FetchHandler): FetchHandler =>
    async (request: globalThis.Request): Promise<globalThis.Response> => {
      const handed = takeHandedAuth(request);
      const result =
        handed ??
        (await authService.authenticateRequest(request, {
          hostSessions: true,
        }));
      if (result instanceof globalThis.Response) return result;
      authContextMap.set(request, result);
      return runAsCaller(result.user, () => next(request));
    };
}
