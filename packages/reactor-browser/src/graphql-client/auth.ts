// The subpath, not the root: the light client's entry keeps Renown's SDK out.
import {
  BEARER_AUDIENCE_CLAIM,
  bearerAudiences,
} from "@renown/sdk/bearer-audience";
import { getPHStore } from "../hooks/ph-store.js";
import type { SdkFunctionWrapper } from "../graphql/gen/schema.js";

/**
 * What a bearer is for (F3g): the URL the request goes to, and the host the
 * bearer names (`aud`), the URL's authority, or false for none: a pre-F3g
 * host refuses any `aud`, and gets its next bearers without one.
 */
export type BearerTarget = { url: string; aud: string | false };

/**
 * Resolves the bearer token to send with a request to `target`.
 *
 * Returning `undefined` (or an empty string) means "send this request
 * anonymously": open Switchboards must keep serving reads to logged-out users.
 * A provider that mints should name `target.aud` (`aud`): an F3g host
 * refuses a 6.4 bearer that names no host.
 */
export type BearerTokenProvider = (
  target?: BearerTarget,
) => Promise<string | undefined>;

/** `url` resolved against this page, when it is relative. */
function absoluteUrl(url: string): string | undefined {
  try {
    const base = (globalThis as { location?: { href?: string } }).location
      ?.href;
    return new URL(url, base).href;
  } catch {
    return undefined;
  }
}

/** The target of a request to `url`, naming its host unless it answered as pre-F3g. */
export function bearerTargetOf(
  url: string | undefined,
): BearerTarget | undefined {
  const absolute = url === undefined ? undefined : absoluteUrl(url);
  return absolute
    ? { url: absolute, aud: bearerAudiences.audFor(absolute) }
    : undefined;
}

/**
 * Whether a request to `target` that `refusal` answered goes once more with
 * a bearer {@link bearerTargetOf} now names: a pre-F3g host's 401 (no reason)
 * to a bearer that named it, never `audience-mismatch`.
 */
export function retriesWithoutAudience(
  target: BearerTarget | undefined,
  refusal: { status: number; reason?: string } | undefined,
): boolean {
  return (
    target !== undefined &&
    refusal !== undefined &&
    bearerAudiences.refused(target.url, refusal, target.aud)
  );
}

/**
 * For a sync channel's refusal by `url` (`withSyncRefusalHandler`, beside a
 * `JwtHandler` that names `bearerTargetOf(url)?.aud`): whether it was a
 * pre-F3g host refusing a bearer that named it, so the channel's next poll
 * goes without `aud` and the refusal is not the person's to answer.
 */
export function syncRefusalRetries(
  url: string,
  refusal: { status: number; reason?: string },
): boolean {
  return retriesWithoutAudience(bearerTargetOf(url), refusal);
}

let warnedUnnamedBearer = false;

/** A JWT's claims, read without verifying it; undefined for anything else. */
function unverifiedClaims(token: string): Record<string, unknown> | undefined {
  const payload = token.split(".")[1];
  if (!payload) return undefined;
  try {
    const base64 = payload.replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(atob(base64)) as unknown;
    return claims && typeof claims === "object"
      ? (claims as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Warns once per process when a provider handed out, for a target that named
 * its host, a 6.4 bearer (marked) that names none: a provider that ignores
 * its target. Every F3g host refuses such a bearer (`audience-missing`).
 * The token is decoded, not verified: this only names the fix.
 */
export function warnIfBearerIgnoresTarget(
  target: BearerTarget | undefined,
  token: string | undefined,
): void {
  if (warnedUnnamedBearer || !token || !target || target.aud === false) return;
  const claims = unverifiedClaims(token);
  if (
    !claims ||
    claims[BEARER_AUDIENCE_CLAIM] === undefined ||
    claims.aud !== undefined
  ) {
    return;
  }
  warnedUnnamedBearer = true;
  console.warn(
    `A bearer token provider returned a bearer that names no host (no aud) for ${target.url}: a 6.4 host refuses it (audience-missing). A custom BearerTokenProvider must pass target.aud on, e.g. renown.getBearerToken({ expiresIn, aud: target.aud }) or session.bearer({ aud: target.aud }).`,
  );
}

/** Lifetime requested for an ambient Renown token, in seconds. */
const ambientTokenExpiresInSeconds = 600;

/**
 * The default token provider: the token of the currently logged-in Renown user.
 *
 * It is deliberately resolved from `window.ph` on every call rather than
 * captured at construction time, so a client built before login starts sending
 * the token as soon as there is one. It names the host `target` asks for.
 */
export async function ambientRenownTokenProvider(
  target?: BearerTarget,
): Promise<string | undefined> {
  if (typeof window === "undefined") {
    return undefined;
  }

  const renown = getPHStore()?.renown;
  if (!renown?.user) {
    return undefined;
  }

  // `aud: false` (a pre-F3g host's retry) mints a bearer that lives a minute.
  return renown.getBearerToken({
    expiresIn: ambientTokenExpiresInSeconds,
    ...(target ? { aud: target.aud } : {}),
  });
}

/** A Switchboard refused the credential a request's bearer carried. */
export type CredentialRefusal = {
  /** The door's reason: `expired`, `withdrawn-here`, `not-registered`, ... */
  reason: string;
  /** The GraphQL endpoint that refused, when the client knows it. */
  url?: string;
};

/**
 * What the tab did about a refusal: `anonymous` (the credential was dropped:
 * retry without a bearer), `again` (it was fixed, e.g. enrolled: retry with a
 * fresh bearer), or nothing to retry.
 */
export type CredentialRefusalHandler = (
  refusal: CredentialRefusal,
) => Promise<"anonymous" | "again" | undefined>;

let refusalHandler: CredentialRefusalHandler | undefined;

/** The app's answer to a refused credential (Connect: drop or enrol). */
export function setCredentialRefusalHandler(
  handler: CredentialRefusalHandler | undefined,
): void {
  refusalHandler = handler;
}

/** The app's answer to `refusal`, as {@link makeAuthMiddleware} asks it. */
export async function answerCredentialRefusal(
  refusal: CredentialRefusal,
): Promise<"anonymous" | "again" | undefined> {
  return refusalHandler
    ? refusalHandler(refusal).catch(() => undefined)
    : undefined;
}

/**
 * A refusal as {@link bearerRefusalOf} reads it. An `audience-mismatch`
 * refusal of an F3g host also names what the host takes bearers for:
 * `publicUrl` (its PUBLIC_URL), else `expected` (the name it takes instead).
 */
export type HostRefusal = {
  status: number;
  reason?: string;
  publicUrl?: string;
  expected?: string;
};

/**
 * The status and reason of a refusal, from graphql-request's error: the
 * body's `reason`, else `WWW-Authenticate`'s `error_description`; and the
 * names the body gives (`publicUrl`, `expected`).
 */
export function bearerRefusalOf(error: unknown): HostRefusal | undefined {
  const response = (
    error as
      | {
          response?: { status?: unknown; body?: unknown; headers?: unknown };
        }
      | null
      | undefined
  )?.response;
  if (typeof response?.status !== "number") return undefined;
  const { status } = response;
  let reason: string | undefined;
  let names: Pick<HostRefusal, "publicUrl" | "expected"> = {};
  if (typeof response.body === "string") {
    try {
      const body = JSON.parse(response.body) as {
        reason?: unknown;
        publicUrl?: unknown;
        expected?: unknown;
      };
      if (typeof body.reason === "string") reason = body.reason;
      names = audienceNamesOf(body);
    } catch {
      // A refusal without a JSON body names its reason in the header, if anywhere.
    }
  }
  const headers = response.headers as
    | { get?: (name: string) => string | null }
    | undefined;
  const challenge =
    typeof headers?.get === "function" ? headers.get("www-authenticate") : null;
  reason ??= challenge
    ? /error_description="([^"]*)"/.exec(challenge)?.[1]
    : undefined;
  return reason ? { status, reason, ...names } : { status };
}

/** The names a refusal's body gives of what its host takes: strings only. */
function audienceNamesOf(body: {
  publicUrl?: unknown;
  expected?: unknown;
}): Pick<HostRefusal, "publicUrl" | "expected"> {
  return {
    ...(typeof body.publicUrl === "string" && body.publicUrl !== ""
      ? { publicUrl: body.publicUrl }
      : {}),
    ...(typeof body.expected === "string" && body.expected !== ""
      ? { expected: body.expected }
      : {}),
  };
}

/** The reason a 401 names, from graphql-request's error or a response body. */
export function credentialRefusalOf(error: unknown): string | undefined {
  const refusal = bearerRefusalOf(error);
  return refusal?.status === 401 ? refusal.reason : undefined;
}

/**
 * Builds the SDK middleware that authenticates every request.
 *
 * The token is resolved per request and never cached, so a login, a logout or
 * an expiry between two calls is picked up by the next one. When no token is
 * available the request goes out unauthenticated. The bearer names the
 * host `options.url` names (F3g); a pre-F3g host's refusal of it sends the
 * request once more with one that names none. A credential the Switchboard
 * refuses goes to the app's refusal handler, and the request is retried once
 * as it says.
 */
export function makeAuthMiddleware(
  tokenProvider: BearerTokenProvider,
  options: { url?: string } = {},
): SdkFunctionWrapper {
  return async (action, operationName) => {
    let target = bearerTargetOf(options.url);
    let token = await tokenProvider(target);
    if (!token) {
      return action();
    }
    warnIfBearerIgnoresTarget(target, token);

    for (let first = true; ; first = false) {
      try {
        return await action({ authorization: `Bearer ${token}` });
      } catch (error) {
        if (
          [
            "InspectIndexes",
            "ExplainIndex",
            "QueryIndex",
            "GetConsistencyTokenFields",
            "CombineIndexBarriers",
          ].includes(operationName) ||
          operationName.endsWith("WithBarrier")
        )
          throw error;
        const refusal = bearerRefusalOf(error);
        if (first && retriesWithoutAudience(target, refusal)) {
          target = bearerTargetOf(options.url);
          const again = await tokenProvider(target);
          if (!again) return action();
          token = again;
          continue;
        }
        const reason = refusal?.status === 401 ? refusal.reason : undefined;
        const handled = reason
          ? await answerCredentialRefusal({ reason, url: options.url })
          : undefined;
        if (handled === "anonymous") return action();
        if (handled === "again") {
          const fresh = await tokenProvider(bearerTargetOf(options.url));
          return fresh
            ? action({ authorization: `Bearer ${fresh}` })
            : action();
        }
        throw error;
      }
    }
  };
}

/**
 * A fetch to `url` that bears `tokenProvider`'s bearer for it (F3g), sent
 * once more without `aud` when a pre-F3g host refuses the one that names it.
 * Returns the response and the token it went with.
 */
export async function fetchWithBearer(
  url: string,
  tokenProvider: BearerTokenProvider,
  send: (token: string | undefined) => Promise<Response>,
): Promise<{ response: Response; token: string | undefined }> {
  let target = bearerTargetOf(url);
  let token = await tokenProvider(target);
  warnIfBearerIgnoresTarget(target, token);
  let response = await send(token);
  if (token && response.status === 401) {
    const refusal = await responseRefusalOf(response);
    if (retriesWithoutAudience(target, refusal)) {
      target = bearerTargetOf(url);
      token = await tokenProvider(target);
      response = await send(token);
    }
  }
  return { response, token };
}

/** The status and reason of a refused `response`, read from a clone. */
export async function responseRefusalOf(
  response: Response,
): Promise<{ status: number; reason?: string }> {
  const readable =
    typeof response.clone === "function" ? response.clone() : response;
  const body = (await Promise.resolve()
    .then(() => readable.json())
    .catch(() => undefined)) as { reason?: unknown } | undefined;
  const challenge =
    typeof response.headers?.get === "function"
      ? response.headers.get("www-authenticate")
      : null;
  const reason =
    typeof body?.reason === "string"
      ? body.reason
      : challenge
        ? /error_description="([^"]*)"/.exec(challenge)?.[1]
        : undefined;
  return reason
    ? { status: response.status, reason }
    : { status: response.status };
}
