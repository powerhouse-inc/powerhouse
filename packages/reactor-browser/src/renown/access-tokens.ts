import {
  hostSessionAuthority,
  hostSessionGrantProblem,
} from "@powerhousedao/shared/host-tokens";
import {
  bearerAudienceOf,
  type IRenown,
  type PowerhouseVerifiableCredential,
} from "@renown/sdk";
import { logger } from "document-model";
import {
  answerCredentialRefusal,
  fetchWithBearer,
  responseRefusalOf,
  type BearerTarget,
} from "../graphql-client/auth.js";

/**
 * Access tokens (F3e part 2): host session tokens a person makes in Connect
 * for a tool that signs nothing itself, at a switchboard whose host sessions
 * are on. The page runs the switchboard's device grant itself
 * (`client_id=connect`) and approves it in place by who signs: a browser
 * pseudonym signs the session key's credential here, a page signed in by
 * link has the server on this computer sign it (`__ph/approve`), and a
 * Renown login approves on the switchboard's own page, with Renown, which
 * works only with a Renown that signs the token's label (the switchboard
 * refuses one Renown signs under its own, and says why at `collect`). The
 * person's tokens are listed and withdrawn with the page's own bearer, which
 * names the switchboard (F3g), once more without for an older one.
 */

/** How Connect names itself to a switchboard (`client_id`). */
export const ACCESS_TOKEN_CLIENT_ID = "connect";

const DEVICE_CODE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";
/** As `LOCAL_SIGN_IN_ROUTES.approve` of `@powerhousedao/shared/clis/local-sign-in`. */
const APPROVE_ROUTE = "__ph/approve";
const DISCOVERY_TIMEOUT_MS = 5_000;
const REQUEST_TIMEOUT_MS = 20_000;
/** A bearer for one request lives a minute. */
const BEARER_SECONDS = 60;
/** Collecting, a switchboard that is away is asked again this often, backing off. */
const COLLECT_RETRIES = 5;
const COLLECT_BACKOFF_MAX_MS = 30_000;

/** A switchboard that issues access tokens. */
export type AccessTokenHost = {
  /** How this page reaches it: `<origin>[/<prefix>]`. */
  base: string;
  /** Its OAuth issuer (RFC 8414): its public URL, or its loopback origin. */
  issuer: string;
  /** Where a tool sends the token. */
  graphqlUrl: string;
};

/** One of the person's tokens at a switchboard (`GET oauth/sessions`). */
export type AccessTokenSession = {
  id: string;
  label: string;
  grant: string;
  clientId: string;
  createdAt: string;
  expiresAt: string | null;
  lastUsedAt: string | null;
};

/** What the switchboard says of a grant (`oauth/device/pending`), for consent. */
export type AccessTokenConsentDetails = {
  host: string;
  hostDid: string | null;
  sessionDid: string;
  label: string;
  may: string;
  days: number;
  endsAt: string;
  clientId: string;
  requestedFrom: string;
  requestedAt: string;
  warning: string;
  userCode: string;
};

/** A token asked for: its device grant, waiting for the person's approval. */
export type AccessTokenGrant = {
  host: AccessTokenHost;
  deviceCode: string;
  userCode: string;
  /** The switchboard's own page for the code (`verification_uri_complete`). */
  verificationUrl: string;
  interval: number;
  /** When the code expires (ms since the epoch). */
  expiresAt: number;
  consent: AccessTokenConsentDetails;
  nonce: string;
};

/** A token issued: shown to the person once. */
export type AccessTokenIssued = {
  token: string;
  label: string;
  address: string;
  sessionId: string;
  expiresAt: string;
};

/**
 * How a grant is approved for who is signed in: `browser` (this browser's
 * pseudonym signs here), `machine` (signed in by link: the server on this
 * computer signs) or `renown` (on the switchboard's page, with Renown).
 */
export type AccessTokenApproval = "browser" | "machine" | "renown";

/** A refusal the person reads; `reason` is the switchboard's or the endpoint's. */
export class AccessTokenError extends Error {
  constructor(
    message: string,
    readonly reason?: string,
  ) {
    super(message);
    this.name = "AccessTokenError";
  }
}

export interface AccessTokenService {
  /** The switchboards that issue tokens, as discovered. */
  readonly hosts: readonly AccessTokenHost[];
  /** How a grant is approved now; undefined while nobody is signed in. */
  approval(): AccessTokenApproval | undefined;
  /**
   * Who approves, as the person knows it: while nobody is signed in, this
   * browser's pseudonym where the page can sign one in at Approve, else
   * undefined.
   */
  signer(): string | undefined;
  /** The person's tokens at `host`. */
  list(host: AccessTokenHost): Promise<AccessTokenSession[]>;
  /** Withdraws one: its next request is refused. */
  withdraw(host: AccessTokenHost, id: string): Promise<void>;
  /**
   * Asks `host` for a token: its device grant and what the person approves.
   * Nobody needs to be signed in yet where the page can sign this browser's
   * pseudonym in: that happens at {@link approve}, after the consent.
   */
  start(
    host: AccessTokenHost,
    request: { label: string; days: number },
  ): Promise<AccessTokenGrant>;
  /**
   * Approves in place (a pseudonym); a Renown login approves on the
   * switchboard's page. A grant approved already (an answer that got lost)
   * is refused with reason `already-approved`: collect its token instead.
   */
  approve(grant: AccessTokenGrant, o?: { password?: string }): Promise<void>;
  /**
   * The token: polled once, or, with `wait`, until it is issued or the
   * code ends (after an approval in place, or on the switchboard's page).
   * Waiting, a switchboard that cannot be reached, or answers 5xx, is asked
   * again with backoff, five times at most; then the error is thrown and
   * the grant, with its device code, may be collected again.
   */
  collect(
    grant: AccessTokenGrant,
    o?: { wait?: boolean; signal?: AbortSignal },
  ): Promise<AccessTokenIssued>;
  /**
   * Drops a grant whose token was not shown, by its device code: denied
   * while pending, its session withdrawn once approved.
   */
  cancel(grant: AccessTokenGrant): Promise<void>;
}

export type AccessTokenServiceOptions = {
  renown: IRenown;
  hosts: readonly AccessTokenHost[];
  /** The server that serves this page (`__ph/approve`): its base path. */
  localEndpoint?: { base: string; origin?: string };
  /**
   * This browser's pseudonym's credential for a host session key, for the
   * switchboard at `host` (its base), which the label must name.
   */
  browserCredential?: (o: {
    sessionDid: string;
    label: string;
    days: number;
    host: string;
  }) => Promise<PowerhouseVerifiableCredential | undefined>;
  /**
   * Signs this browser's pseudonym in when nobody is (hosted Connect):
   * asked at Approve, once the person saw the consent, never before.
   */
  ensureSignedIn?: () => Promise<void>;
  fetch?: typeof globalThis.fetch;
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>;
  now?: () => number;
};

type Body = Record<string, unknown>;

const text = (value: unknown): string | undefined =>
  typeof value === "string" && value !== "" ? value : undefined;

function shortAddress(address: string): string {
  return address.length > 12
    ? `${address.slice(0, 6)}…${address.slice(-4)}`
    : address;
}

function withoutTrailingSlash(url: string): string {
  return url.replace(/\/+$/, "");
}

/** `url`'s origin, or the string itself when it is no URL. */
function originOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return url;
  }
}

/** Whether `url` is an http(s) URL on `issuer`'s origin. */
function sameOrigin(url: string, issuer: string): boolean {
  try {
    const parsed = new URL(url);
    return (
      (parsed.protocol === "http:" || parsed.protocol === "https:") &&
      parsed.origin === new URL(issuer).origin
    );
  } catch {
    return false;
  }
}

/** Whether two issuers name one: the same URL, but for case, a default port or a trailing slash. */
function sameIssuer(a: string, b: string): boolean {
  try {
    return (
      withoutTrailingSlash(new URL(a).href) ===
      withoutTrailingSlash(new URL(b).href)
    );
  } catch {
    return false;
  }
}

/** What a refusal's body says: its description, else its error. */
function why(body: Body, status: number): string {
  return (
    text(body.error_description) ??
    text(body.error) ??
    text(body.reason) ??
    `HTTP ${status}`
  );
}

async function bodyOf(response: Response): Promise<Body> {
  const value = (await response.json().catch(() => undefined)) as unknown;
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as Body)
    : {};
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new AccessTokenError("Stopped.", "aborted"));
      return;
    }
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener(
      "abort",
      () => {
        clearTimeout(timer);
        reject(new AccessTokenError("Stopped.", "aborted"));
      },
      { once: true },
    );
  });
}

/**
 * A plain http(s) URL: a host, an optional port and a path of unreserved
 * characters, no user, query or fragment. Nothing in it means anything to
 * a shell, so the page may show it in a command.
 */
const PLAIN_URL =
  /^https?:\/\/(?:[A-Za-z0-9.-]+|\[[0-9A-Fa-f:.]+\])(?::\d{1,5})?(?:\/[A-Za-z0-9._~%/-]*)?$/;

/** A host session token as switchboards issue them: `phs_<id>_<secret>`. */
export const ACCESS_TOKEN_FORMAT = /^phs_[0-9a-f]{32}_[A-Za-z0-9_-]+$/;

/**
 * The issuer a switchboard's metadata names, as this page takes it; or why
 * it is not taken. RFC 8414 3.3: the issuer is the URL the metadata was
 * asked at, so it must be http(s) on the origin the page reaches the
 * switchboard at (`base`), and a plain URL: the page shows it, and puts it
 * in a `curl` example.
 */
function issuerOf(
  claimed: string | undefined,
  base: string,
): { issuer: string } | { why: string } {
  if (!claimed) return { why: "its metadata names no issuer" };
  let url: URL;
  try {
    url = new URL(claimed);
  } catch {
    return { why: `its issuer ${JSON.stringify(claimed)} is no URL` };
  }
  const origin = new URL(base).origin;
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return { why: `its issuer ${JSON.stringify(claimed)} is no http(s) URL` };
  }
  if (url.origin !== origin) {
    return {
      why: `its issuer ${url.origin} is not the origin it is reached at, ${origin} (RFC 8414 3.3)`,
    };
  }
  const issuer = withoutTrailingSlash(claimed);
  if (!PLAIN_URL.test(issuer) || withoutTrailingSlash(url.href) !== issuer) {
    return {
      why: `its issuer ${JSON.stringify(claimed)} is no plain URL (a user, query, fragment, or characters a shell reads)`,
    };
  }
  return { issuer };
}

/**
 * Which of the switchboards at `bases` issue access tokens: those whose
 * authorization server metadata (RFC 8414) answers with a device grant, and
 * names an issuer on the switchboard's own origin. One that does not answer,
 * or answers without, is left out; one whose issuer is not taken is left
 * out with a warning that says why.
 */
export async function discoverAccessTokenHosts(
  bases: readonly string[],
  o: {
    fetch?: typeof globalThis.fetch;
    /** Where a switchboard left out for its issuer is named (the log). */
    warn?: (message: string) => void;
  } = {},
): Promise<AccessTokenHost[]> {
  const fetch = o.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const warn =
    o.warn ?? ((message: string) => logger.warn("@message", message));
  const found = await Promise.all(
    [...new Set(bases.map(withoutTrailingSlash))].map(async (base) => {
      let url: URL;
      try {
        url = new URL(base);
      } catch {
        return undefined;
      }
      try {
        const response = await fetch(
          `${url.origin}/.well-known/oauth-authorization-server${withoutTrailingSlash(url.pathname)}`,
          {
            headers: { accept: "application/json" },
            signal: AbortSignal.timeout(DISCOVERY_TIMEOUT_MS),
          },
        );
        if (!response.ok) return undefined;
        const metadata = await bodyOf(response);
        if (!text(metadata.device_authorization_endpoint)) return undefined;
        const taken = issuerOf(text(metadata.issuer), base);
        if ("why" in taken) {
          warn(
            `Access tokens: the switchboard at ${base} is left out: ${taken.why}.`,
          );
          return undefined;
        }
        const host: AccessTokenHost = {
          base,
          issuer: taken.issuer,
          graphqlUrl: `${taken.issuer}/graphql`,
        };
        return host;
      } catch {
        return undefined;
      }
    }),
  );
  return found.filter((host) => host !== undefined);
}

const REFUSALS: Partial<Record<string, string>> = {
  "password-required":
    "This computer's identity is locked: enter its password to approve.",
  "wrong-password": "That password does not unlock this computer's identity.",
  "already-approved": "The token was approved already: collect it.",
  "renown-login":
    "You are logged in with Renown on this computer: sign in with Renown in this page to approve tokens.",
  "not-issued-here":
    "This page's sign-in is not this computer's any more: open Connect by a fresh sign-in link (run ph dev or ph vetra again).",
  withdrawn:
    "This page's sign-in was withdrawn: open Connect by a fresh sign-in link (run ph dev or ph vetra again).",
  expired:
    "This page's sign-in has ended: open Connect by a fresh sign-in link (run ph dev or ph vetra again).",
};

export function createAccessTokenService(
  o: AccessTokenServiceOptions,
): AccessTokenService {
  const { renown } = o;
  const fetch = o.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const sleep = o.sleep ?? defaultSleep;
  const now = o.now ?? Date.now;
  const timed = (init: RequestInit = {}): RequestInit => ({
    ...init,
    signal: init.signal ?? AbortSignal.timeout(REQUEST_TIMEOUT_MS),
  });

  const call = async (
    url: string,
    init: RequestInit = {},
  ): Promise<{ status: number; body: Body }> => {
    let response: Response;
    try {
      response = await fetch(url, timed(init));
    } catch (error) {
      throw new AccessTokenError(
        `${new URL(url).origin} cannot be reached: ${error instanceof Error ? error.message : String(error)}`,
        "unreachable",
      );
    }
    return { status: response.status, body: await bodyOf(response) };
  };

  const form = (url: string, fields: Record<string, string>) =>
    call(url, {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(fields).toString(),
    });

  const json = (url: string, value: unknown, headers: HeadersInit = {}) =>
    call(url, {
      method: "POST",
      headers: { "content-type": "application/json", ...headers },
      body: JSON.stringify(value),
    });

  // A bearer of the page's own session, naming its target (F3g).
  const ownBearer = async (target?: BearerTarget) =>
    renown.user
      ? renown.getBearerToken({
          expiresIn: BEARER_SECONDS,
          ...(target ? { aud: target.aud } : {}),
        })
      : undefined;

  /**
   * A request to `host` as the person: the page's bearer, once more without
   * `aud` for a pre-F3g switchboard, and once more after the app answered a
   * refused credential (a browser pseudonym enrolled there).
   */
  const asPerson = async (
    host: AccessTokenHost,
    url: string,
    init: RequestInit = {},
  ): Promise<{ status: number; body: Body }> => {
    if (!renown.user) {
      throw new AccessTokenError(
        "Sign in to see and make access tokens.",
        "signed-out",
      );
    }
    const send = (token: string | undefined) =>
      fetch(
        url,
        timed({
          ...init,
          headers: {
            ...(init.headers as Record<string, string> | undefined),
            ...(token ? { authorization: `Bearer ${token}` } : {}),
          },
        }),
      );
    const attempt = async () => {
      try {
        return (await fetchWithBearer(url, ownBearer, send)).response;
      } catch (error) {
        throw new AccessTokenError(
          `${new URL(url).origin} cannot be reached: ${error instanceof Error ? error.message : String(error)}`,
          "unreachable",
        );
      }
    };
    let response = await attempt();
    if (response.status === 401) {
      const refusal = await responseRefusalOf(response);
      // The app's answer is for the switchboard: its GraphQL endpoint.
      const handled = refusal.reason
        ? await answerCredentialRefusal({
            reason: refusal.reason,
            // Where this page reaches the switchboard, not its issuer.
            url: `${host.base}/graphql`,
          })
        : undefined;
      if (handled === "again") response = await attempt();
    }
    return { status: response.status, body: await bodyOf(response) };
  };

  const approval = (): AccessTokenApproval | undefined => {
    const user = renown.user;
    if (!user) return undefined;
    if (user.localIdentity === "browser") return "browser";
    if (user.localIdentity === "machine") return "machine";
    return "renown";
  };

  const localRoute = (): string | undefined => {
    const endpoint = o.localEndpoint;
    if (!endpoint) return undefined;
    const base = endpoint.base.endsWith("/")
      ? endpoint.base
      : `${endpoint.base}/`;
    const page = endpoint.origin
      ? `${endpoint.origin}/`
      : globalThis.location.href;
    return new URL(`${base}${APPROVE_ROUTE}`, page).href;
  };

  const issuedOf = (body: Body): AccessTokenIssued => {
    const token = text(body.access_token);
    if (!token) {
      throw new AccessTokenError("The switchboard issued no token.");
    }
    // Shown, copied and put in a shell command: only the form a switchboard
    // issues. What it is otherwise is not said: it may be a secret.
    if (!ACCESS_TOKEN_FORMAT.test(token)) {
      throw new AccessTokenError(
        "The switchboard issued a token that is no host session token (phs_<id>_<secret>): it is not shown.",
        "bad-token",
      );
    }
    const seconds = typeof body.expires_in === "number" ? body.expires_in : 0;
    return {
      token,
      label: text(body.ph_label) ?? "",
      address: text(body.ph_address) ?? "",
      sessionId: text(body.ph_session) ?? "",
      expiresAt: new Date(now() + seconds * 1000).toISOString(),
    };
  };

  return {
    hosts: o.hosts,

    approval,

    signer() {
      const user = renown.user;
      const kind = approval();
      if (!user && o.ensureSignedIn) {
        return "This browser's pseudonym, made (if this browser has none) and signed in when you approve";
      }
      if (!user || !kind) return undefined;
      const who = shortAddress(user.address);
      return kind === "browser"
        ? `Anonymous ${who}, this browser's pseudonym`
        : kind === "machine"
          ? `Anonymous ${who}, this computer's pseudonym`
          : `${user.ens?.name ?? who}, signed in with Renown`;
    },

    async list(host) {
      const { status, body } = await asPerson(
        host,
        `${host.base}/oauth/sessions`,
      );
      if (status !== 200) {
        throw new AccessTokenError(
          `${host.issuer} listed no tokens: ${why(body, status)}`,
          text(body.reason) ?? text(body.error),
        );
      }
      const sessions = Array.isArray(body.sessions) ? body.sessions : [];
      return sessions.map((value) => {
        const session = value as Body;
        return {
          id: String(session.id),
          label: String(session.label),
          grant: String(session.grant),
          clientId: String(session.client_id),
          createdAt: String(session.created_at),
          expiresAt: text(session.expires_at) ?? null,
          lastUsedAt: text(session.last_used_at) ?? null,
        };
      });
    },

    async withdraw(host, id) {
      const { status, body } = await asPerson(
        host,
        `${host.base}/oauth/sessions/${encodeURIComponent(id)}/withdraw`,
        { method: "POST" },
      );
      if (status !== 200) {
        throw new AccessTokenError(
          `${host.issuer} did not withdraw the token: ${why(body, status)}`,
          text(body.reason) ?? text(body.error),
        );
      }
    },

    async start(host, request) {
      // Signed out on a hosted Connect, the person sees the consent first:
      // this browser's pseudonym is made, enrolled and signed in at Approve.
      if (!renown.user && !o.ensureSignedIn) {
        throw new AccessTokenError(
          "Sign in first: a token signs as you.",
          "signed-out",
        );
      }
      const started = await form(`${host.base}/oauth/device_authorization`, {
        client_id: ACCESS_TOKEN_CLIENT_ID,
        ph_label: request.label,
        ph_days: String(request.days),
      });
      if (started.status !== 200) {
        throw new AccessTokenError(
          `${host.issuer} started no token: ${why(started.body, started.status)}`,
          text(started.body.error),
        );
      }
      const deviceCode = text(started.body.device_code);
      const userCode = text(started.body.user_code);
      if (!deviceCode || !userCode) {
        throw new AccessTokenError(`${host.issuer} started no token.`);
      }
      const read = await call(
        `${host.base}/oauth/device/pending?user_code=${encodeURIComponent(userCode)}`,
      );
      if (read.status !== 200) {
        throw new AccessTokenError(
          `${host.issuer} did not show the token's grant: ${why(read.body, read.status)}`,
          text(read.body.error),
        );
      }
      const pending = read.body;
      if (
        typeof pending.session_did !== "string" ||
        typeof pending.label !== "string" ||
        typeof pending.days !== "number"
      ) {
        throw new AccessTokenError(
          `${host.issuer} described the token's grant in a form this page does not read.`,
        );
      }
      // The grant is the issuer's this page found the switchboard by, as
      // `__ph/approve` checks: one that names another host is not shown,
      // and the consent names the issuer, never the switchboard's claim.
      const claimed = text(pending.host);
      if (!claimed || !sameIssuer(claimed, host.issuer)) {
        throw new AccessTokenError(
          `${host.issuer} described a grant of another host (${claimed ?? "none named"}): it is not shown.`,
          "other-host",
        );
      }
      // What is shown is what is signed: a grant no signer here would sign
      // is not shown for approval. Its label must name the switchboard the
      // page asked: one that relays another host's grant gets nothing.
      const problem = hostSessionGrantProblem({
        label: pending.label,
        days: pending.days,
        authority: hostSessionAuthority(host.base),
      });
      if (problem) {
        throw new AccessTokenError(
          `${host.issuer} described a grant this page signs nothing for: ${problem}.`,
          "bad-grant",
        );
      }
      // The switchboard's own page, on its own origin, or none: the tab
      // opens no page another host serves for a Renown approval.
      const verificationUrl =
        text(started.body.verification_uri_complete) ??
        `${host.issuer}/oauth/device?user_code=${encodeURIComponent(userCode)}`;
      if (!sameOrigin(verificationUrl, host.issuer)) {
        throw new AccessTokenError(
          `${host.issuer} named a page on another origin to approve the token on (${originOf(verificationUrl)}): it is not opened.`,
          "other-origin",
        );
      }
      const expiresIn =
        typeof started.body.expires_in === "number"
          ? started.body.expires_in
          : 600;
      return {
        host,
        deviceCode,
        userCode,
        verificationUrl,
        interval:
          typeof started.body.interval === "number" ? started.body.interval : 5,
        expiresAt: now() + expiresIn * 1000,
        nonce: text(pending.nonce) ?? "",
        consent: {
          host: host.issuer,
          hostDid: text(pending.host_did) ?? null,
          sessionDid: pending.session_did,
          label: pending.label,
          may: text(pending.may) ?? "",
          days: pending.days,
          endsAt: String(pending.ends_at),
          clientId: text(pending.client_id) ?? ACCESS_TOKEN_CLIENT_ID,
          requestedFrom: String(pending.requested_from),
          requestedAt: String(pending.requested_at),
          warning: text(pending.warning) ?? "",
          userCode: text(pending.user_code) ?? userCode,
        },
      };
    },

    async approve(grant, options = {}) {
      // Signed out on a hosted Connect: the person saw the consent; now
      // this browser's pseudonym is made (if it has none) and signed in.
      if (!renown.user) await o.ensureSignedIn?.();
      const kind = approval();
      if (kind === "machine") {
        const route = localRoute();
        if (!route) {
          throw new AccessTokenError(
            "This page's server cannot approve tokens.",
          );
        }
        // It names the server it goes to (F3g); every server that has the
        // route reads `aud`.
        const aud = bearerAudienceOf(route);
        const bearer = await renown.getBearerToken({
          expiresIn: BEARER_SECONDS,
          ...(aud ? { aud } : {}),
        });
        let response: Response;
        try {
          response = await fetch(
            route,
            timed({
              method: "POST",
              headers: {
                "content-type": "application/json",
                authorization: `Bearer ${bearer}`,
              },
              body: JSON.stringify({
                hostUrl: grant.host.base,
                userCode: grant.userCode,
                // What the person was shown: the server signs that or nothing.
                sessionDid: grant.consent.sessionDid,
                label: grant.consent.label,
                days: grant.consent.days,
                ...(options.password === undefined
                  ? {}
                  : { password: options.password }),
              }),
              cache: "no-store",
            }),
          );
        } catch {
          throw new AccessTokenError(
            "The server that serves this page did not answer: is ph dev (or ph vetra) still running?",
            "unreachable",
          );
        }
        if (response.ok) return;
        const body = await bodyOf(response);
        const reason = text(body.reason);
        if (response.status === 404 || response.status === 405 || !reason) {
          throw new AccessTokenError(
            "The server that serves this page cannot approve tokens: update ph.",
            "unsupported",
          );
        }
        throw new AccessTokenError(
          REFUSALS[reason] ?? text(body.error) ?? reason,
          reason,
        );
      }
      if (kind === "browser") {
        const problem = hostSessionGrantProblem({
          ...grant.consent,
          authority: hostSessionAuthority(grant.host.base),
        });
        if (problem) {
          throw new AccessTokenError(
            `This browser's pseudonym signs no such grant: ${problem}.`,
            "bad-grant",
          );
        }
        const credential = await o.browserCredential?.({
          sessionDid: grant.consent.sessionDid,
          label: grant.consent.label,
          days: grant.consent.days,
          host: grant.host.base,
        });
        if (!credential) {
          throw new AccessTokenError(
            "This browser keeps no pseudonym to approve with.",
          );
        }
        const approved = await json(`${grant.host.base}/oauth/device/approve`, {
          user_code: grant.userCode,
          credential,
          nonce: grant.nonce,
        });
        if (approved.status !== 200) {
          // An approval whose answer got lost: the grant is approved, and
          // its token is to be collected, not approved again.
          const current = await call(
            `${grant.host.base}/oauth/device/pending?user_code=${encodeURIComponent(grant.userCode)}`,
          ).catch(() => undefined);
          if (current?.status === 200 && current.body.status === "approved") {
            throw new AccessTokenError(
              "The token was approved already: collect it.",
              "already-approved",
            );
          }
          throw new AccessTokenError(
            `${grant.host.issuer} refused the approval: ${why(approved.body, approved.status)}`,
            text(approved.body.error),
          );
        }
        return;
      }
      throw new AccessTokenError(
        kind === "renown"
          ? "A Renown login approves on the switchboard's own page."
          : "Sign in first: a token signs as you.",
        kind === "renown" ? "renown" : "signed-out",
      );
    },

    async collect(grant, options = {}) {
      let interval = grant.interval;
      let failures = 0;
      for (;;) {
        let polled: { status: number; body: Body };
        try {
          polled = await form(`${grant.host.base}/oauth/token`, {
            grant_type: DEVICE_CODE_GRANT,
            device_code: grant.deviceCode,
            client_id: ACCESS_TOKEN_CLIENT_ID,
          });
          // A proxy's 502, a restart: no OAuth answer, asked again below.
          if (polled.status >= 500) {
            throw new AccessTokenError(
              `${grant.host.issuer} answered ${why(polled.body, polled.status)}: the token was not collected yet.`,
              "unavailable",
            );
          }
        } catch (error) {
          // Waiting, a switchboard that is away is asked again with backoff,
          // a few times while the code holds; the grant (its device code)
          // stays with the caller for a later Collect.
          if (
            !options.wait ||
            failures >= COLLECT_RETRIES ||
            now() >= grant.expiresAt
          ) {
            throw error;
          }
          failures += 1;
          await sleep(
            Math.min(COLLECT_BACKOFF_MAX_MS, 1000 * 2 ** (failures - 1)),
            options.signal,
          );
          continue;
        }
        failures = 0;
        if (polled.status === 200) return issuedOf(polled.body);
        const error = text(polled.body.error);
        if (error === "slow_down") {
          interval =
            typeof polled.body.interval === "number"
              ? polled.body.interval
              : interval + 5;
        } else if (error !== "authorization_pending") {
          throw new AccessTokenError(
            error === "access_denied"
              ? // The switchboard refused the approval it was given (a
                // Renown that signs another label than the token's): why.
                polled.body.ph_refused === true
                ? `${grant.host.issuer} refused the approval: ${why(polled.body, polled.status)}`
                : "The token was denied."
              : error === "expired_token"
                ? "The code expired before it was approved: start again with New token."
                : `${grant.host.issuer} issued no token: ${why(polled.body, polled.status)}`,
            error,
          );
        }
        if (!options.wait) {
          throw new AccessTokenError(
            "The switchboard has not approved the token yet.",
            error,
          );
        }
        if (now() >= grant.expiresAt) {
          throw new AccessTokenError(
            "The code expired before it was approved: start again with New token.",
            "expired_token",
          );
        }
        await sleep(interval * 1000, options.signal);
      }
    },

    async cancel(grant) {
      // The client that started the grant drops it by its device code: the
      // switchboard denies it while it is pending, and withdraws its
      // session once approved but never collected. Best effort: a code
      // nobody approves expires in ten minutes anyway.
      await json(`${grant.host.base}/oauth/device/deny`, {
        user_code: grant.userCode,
        device_code: grant.deviceCode,
      }).catch(() => undefined);
    },
  };
}
