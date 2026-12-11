import {
  checkSignInCode,
  LOCAL_SIGN_IN_ROUTES,
  LOCAL_SIGN_IN_TOKEN_CLIENT,
  type LocalSignInApproveRefusal,
  type LocalSignInHostGrant,
  type LocalSignInIssuer,
  type LocalSignInRefusal,
} from "@powerhousedao/shared/clis/local-sign-in";
import {
  connectConfigSwitchboards,
  hostSessionAuthority,
  hostSessionGrantProblem,
  showableText,
} from "@powerhousedao/shared/host-tokens";
import type { IncomingMessage, ServerResponse } from "node:http";
import net from "node:net";
import type { ConnectMiddleware } from "./connect-serve.js";

/**
 * The loopback endpoint of sign-in by link (F3d), served by the process that
 * serves Connect, under the app's base:
 *
 *   GET  __ph/sign-in   whether this server signs pages in: `{ available }`
 *   POST __ph/sign-in   `{ code, sessionDid, password? }`: a credential for
 *                       the page's session key, once per code
 *   POST __ph/renew     a bearer of that key: a new credential
 *   POST __ph/unlock    the bearer and `{ password, sessions }`: the declared
 *                       sessions' credentials
 *   POST __ph/approve   the bearer and `{ hostUrl, userCode, sessionDid,
 *                       label, days, password? }`: approves a host session
 *                       the page asked a switchboard for (F3e part 2), as
 *                       the page showed it, signed by the person's pseudonym
 *
 * Only for this computer: a loopback socket and no proxy, the Host one of its
 * own names with the port this server listens on, and on a POST an Origin
 * that is that host. No CORS header, so no other page reads an answer. The
 * credentials come from `issuer` (`@renown/sdk/local-sign-in`, loaded at the
 * first request); this module checks the request and the code, and talks to
 * the switchboard for `__ph/approve`.
 */

export interface LocalSignInOptions {
  /** The secret this start's codes are minted with. */
  secret: string;
  /** What issues the credentials; asked at the first request that needs one. */
  issuer: () => Promise<LocalSignInIssuer>;
  /** The port this server listens on: a Host naming another is refused. */
  port: () => number | undefined;
  /** The app's base path ("/" or "/<base>/"). */
  base?: string;
  now?: () => number;
  /** How often the declared sessions are renewed (default 12 hours). */
  renewEveryMs?: number;
  /**
   * The switchboards this Connect is configured for (bases, `<origin>[/
   * <prefix>]`), as a page on `pageOrigin` sees them: `__ph/approve`
   * approves for these only. By default the ones the config this server
   * serves the page names (`powerhouse.config.json`).
   */
  switchboards?: (pageOrigin: string) => Promise<readonly string[]>;
  /** How `__ph/approve` reaches a switchboard; the global fetch by default. */
  fetch?: typeof globalThis.fetch;
  /**
   * Where the line each approval prints goes (stdout by default): the sign,
   * outside the page, that a token was approved as the person.
   */
  log?: (line: string) => void;
}

export type LocalSignInStep = ConnectMiddleware & {
  /** Stops the renewal timer. */
  dispose(): void;
};

/** Wrong passwords that use a code up. */
const PASSWORD_TRIES = 5;
const MAX_BODY_BYTES = 16 * 1024;
const RENEW_EVERY_MS = 12 * 60 * 60_000;
/** How long `__ph/approve` waits for a switchboard, per request. */
const HOST_TIMEOUT_MS = 10_000;
/** The most of a switchboard's answer `__ph/approve` reads. */
const MAX_HOST_BODY_BYTES = 64 * 1024;
/** The most of this server's own `powerhouse.config.json` it reads. */
const MAX_CONFIG_BYTES = 1024 * 1024;
const LOCAL_NAMES = new Set(["localhost", "127.0.0.1", "[::1]"]);
const PROXY_HEADERS = ["x-forwarded-for", "x-forwarded-host", "forwarded"];

function isLoopbackAddress(address: string | undefined): boolean {
  if (!address) return false;
  const plain = address.replace(/^::ffff:/, "");
  return plain === "::1" || (net.isIPv4(plain) && plain.startsWith("127."));
}

function header(req: IncomingMessage, name: string): string | undefined {
  const value = req.headers[name];
  return Array.isArray(value) ? value.join(",") : value;
}

function answer(res: ServerResponse, status: number, body: unknown): void {
  res.writeHead(status, {
    "content-type": "application/json",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  });
  res.end(JSON.stringify(body));
}

function refused(
  res: ServerResponse,
  refusal: LocalSignInRefusal | LocalSignInApproveRefusal,
): void {
  const { ok: _ok, status, ...body } = refusal;
  answer(res, status, body);
}

/** Why this request is not this computer's own, if it is not. */
function notLocal(
  req: IncomingMessage,
  port: number | undefined,
): string | undefined {
  if (!isLoopbackAddress(req.socket.remoteAddress)) return "not-local";
  if (PROXY_HEADERS.some((name) => req.headers[name] !== undefined)) {
    return "not-local";
  }
  const host = header(req, "host")?.toLowerCase();
  const match = host && /^(\[[^\]]+\]|[^:]+):(\d+)$/.exec(host);
  if (!match || !LOCAL_NAMES.has(match[1]) || Number(match[2]) !== port) {
    return "bad-host";
  }
  const origin = header(req, "origin")?.toLowerCase();
  if (req.method === "POST" && origin !== `http://${host}`) {
    return "bad-origin";
  }
  if (
    req.method !== "POST" &&
    origin !== undefined &&
    origin !== `http://${host}`
  ) {
    return "bad-origin";
  }
  const site = header(req, "sec-fetch-site");
  if (site !== undefined && site !== "same-origin" && site !== "none") {
    return "bad-origin";
  }
  return undefined;
}

class BodyError extends Error {}

function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    if (!header(req, "content-type")?.startsWith("application/json")) {
      reject(new BodyError("a JSON body"));
      return;
    }
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new BodyError("a body under 16 KB"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("error", reject);
    req.on("end", () => {
      try {
        const value = JSON.parse(
          Buffer.concat(chunks).toString("utf8") || "{}",
        ) as unknown;
        if (
          typeof value !== "object" ||
          value === null ||
          Array.isArray(value)
        ) {
          reject(new BodyError("a JSON object"));
          return;
        }
        resolve(value as Record<string, unknown>);
      } catch {
        reject(new BodyError("a JSON object"));
      }
    });
  });
}

const stringOf = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;

/**
 * The names a page's bearer may give this endpoint (F3g): the Host it was
 * reached at, which {@link notLocal} has checked is this computer's at this
 * port.
 */
function audiencesOf(req: IncomingMessage): string[] {
  const host = header(req, "host")?.toLowerCase();
  return host ? [host] : [];
}

function bearerOf(req: IncomingMessage): string | undefined {
  const match = /^Bearer\s+(\S+)$/i.exec(header(req, "authorization") ?? "");
  return match?.[1];
}

/** A switchboard's base as a page names it: http(s), no query, no trailing slash. */
export function switchboardBaseOf(url: string): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return undefined;
  }
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    return undefined;
  }
  return `${parsed.origin}${parsed.pathname.replace(/\/+$/, "")}`;
}

/**
 * The switchboards the config this server serves a page on `pageOrigin`
 * names: what the page itself boots with.
 */
async function servedSwitchboards(
  pageOrigin: string,
  base: string,
  fetch: typeof globalThis.fetch,
): Promise<readonly string[]> {
  try {
    const response = await fetch(
      new URL(`${base}powerhouse.config.json`, pageOrigin),
      {
        headers: { accept: "application/json" },
        redirect: "error",
        signal: AbortSignal.timeout(HOST_TIMEOUT_MS),
      },
    );
    if (!response.ok) return [];
    const config = JSON.parse(await cappedText(response, MAX_CONFIG_BYTES)) as {
      connect?: unknown;
    } | null;
    return connectConfigSwitchboards(
      (config?.connect ?? undefined) as Parameters<
        typeof connectConfigSwitchboards
      >[0],
      pageOrigin,
    );
  } catch {
    return [];
  }
}

/** What a switchboard's `oauth/device/pending` says of a grant. */
type PendingGrant = {
  user_code?: unknown;
  status?: unknown;
  host?: unknown;
  session_did?: unknown;
  label?: unknown;
  days?: unknown;
  client_id?: unknown;
  nonce?: unknown;
};

function approveRefusal(
  status: LocalSignInApproveRefusal["status"],
  reason: LocalSignInApproveRefusal["reason"],
  error?: string,
): LocalSignInApproveRefusal {
  return { ok: false, status, reason, ...(error ? { error } : {}) };
}

class TooLargeError extends Error {}

/**
 * A response's body as text, refused past `max` bytes (by its length, and
 * while it is read): an answer is read no further than this.
 */
async function cappedText(response: Response, max: number): Promise<string> {
  const length = Number(response.headers.get("content-length"));
  if (Number.isFinite(length) && length > max) {
    await response.body?.cancel().catch(() => undefined);
    throw new TooLargeError();
  }
  if (!response.body) return "";
  const reader = response.body.getReader();
  const chunks: Uint8Array[] = [];
  let size = 0;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    size += value.byteLength;
    if (size > max) {
      await reader.cancel().catch(() => undefined);
      throw new TooLargeError();
    }
    chunks.push(value);
  }
  return Buffer.concat(chunks).toString("utf8");
}

/**
 * A switchboard's answer, as JSON (an object), with its status. No
 * redirect is followed (the switchboard is the one asked, at the URL the
 * page names), and no answer is read past 64 KB.
 */
async function hostCall(
  fetch: typeof globalThis.fetch,
  url: string,
  init: RequestInit = {},
): Promise<
  { status: number; body: Record<string, unknown> } | LocalSignInApproveRefusal
> {
  const origin = new URL(url).origin;
  let response: Response;
  let text: string;
  try {
    response = await fetch(url, {
      ...init,
      redirect: "error",
      signal: AbortSignal.timeout(HOST_TIMEOUT_MS),
    });
    text = await cappedText(response, MAX_HOST_BODY_BYTES);
  } catch (error) {
    if (error instanceof TooLargeError) {
      return approveRefusal(
        409,
        "host-refused",
        `${origin} answered more than ${MAX_HOST_BODY_BYTES / 1024} KB: not read.`,
      );
    }
    return approveRefusal(
      502,
      "host-unreachable",
      `${origin} cannot be reached (no redirect is followed): ${error instanceof Error ? error.message : String(error)}`,
    );
  }
  let body: unknown;
  try {
    body = JSON.parse(text) as unknown;
  } catch {
    body = {};
  }
  return {
    status: response.status,
    body:
      body && typeof body === "object" && !Array.isArray(body)
        ? (body as Record<string, unknown>)
        : {},
  };
}

const describeOAuthError = (body: Record<string, unknown>, status: number) =>
  typeof body.error_description === "string"
    ? body.error_description
    : typeof body.error === "string"
      ? body.error
      : `HTTP ${status}`;

export function localSignInStep(o: LocalSignInOptions): LocalSignInStep {
  const now = o.now ?? Date.now;
  const base = o.base ?? "/";
  const fetch = o.fetch ?? ((input, init) => globalThis.fetch(input, init));
  const log = o.log ?? ((line: string) => console.log(line));
  const switchboardsOf =
    o.switchboards ??
    ((pageOrigin: string) => servedSwitchboards(pageOrigin, base, fetch));
  const routes = {
    signIn: `${base}${LOCAL_SIGN_IN_ROUTES.signIn}`,
    renew: `${base}${LOCAL_SIGN_IN_ROUTES.renew}`,
    unlock: `${base}${LOCAL_SIGN_IN_ROUTES.unlock}`,
    approve: `${base}${LOCAL_SIGN_IN_ROUTES.approve}`,
  };
  // Codes taken, and wrong passwords per code, until the code expires.
  const used = new Map<string, number>();
  const tries = new Map<string, number>();
  /** A code's password tries running now (its nonce): counted with `tries`. */
  const codeTriesRunning = new Map<string, number>();
  const sweep = () => {
    const at = now();
    for (const [nonce, expiresAt] of used) {
      if (expiresAt <= at) {
        used.delete(nonce);
        tries.delete(nonce);
      }
    }
  };

  /**
   * Wrong passwords on the bearer routes (renew, unlock, approve), per page
   * session (the bearer's signer): each one slows the next try (1, 2, 4,
   * 8 s), and five refuse any more until the page signs in again by a
   * link, as five use a sign-in code up. Code in the page holds its
   * bearer; it gets five guesses, not a stream of scrypt runs.
   */
  const wrongPasswords = new Map<string, { count: number; until: number }>();
  /**
   * Password tries running now, per page session: each holds its place from
   * before its first wait until it is counted, so tries sent at once count
   * as they would one after another, and at most five run the key's scrypt.
   */
  const triesRunning = new Map<string, number>();
  const pageKeyOf = (bearer: string): string => {
    try {
      const payload = JSON.parse(
        Buffer.from(bearer.split(".")[1] ?? "", "base64url").toString("utf8"),
      ) as { iss?: unknown };
      return typeof payload.iss === "string" ? payload.iss : bearer;
    } catch {
      return bearer;
    }
  };
  /** The answer to a password try that must wait or may not be made; else undefined. */
  const passwordHeld = (
    bearer: string,
    password: string | undefined,
  ): { status: number; body: Record<string, unknown> } | undefined => {
    if (password === undefined) return undefined;
    const key = pageKeyOf(bearer);
    const held = wrongPasswords.get(key);
    const counted = held?.count ?? 0;
    if (counted >= PASSWORD_TRIES) {
      return {
        status: 429,
        body: {
          reason: "too-many-tries",
          error: `${PASSWORD_TRIES} wrong passwords: open Connect by a fresh sign-in link (run ph dev or ph vetra again) to try again.`,
        },
      };
    }
    // Tries still running count too: no more run at once than are left.
    if (counted + (triesRunning.get(key) ?? 0) >= PASSWORD_TRIES) {
      return {
        status: 429,
        body: {
          reason: "slow-down",
          retryAfterMs: 1000,
          error: "Another password try is running: wait for its answer.",
        },
      };
    }
    const wait = (held?.until ?? 0) - now();
    return wait > 0
      ? {
          status: 429,
          body: {
            reason: "slow-down",
            retryAfterMs: wait,
            error: `A wrong password: try again in ${Math.ceil(wait / 1000)} s.`,
          },
        }
      : undefined;
  };
  /**
   * Runs a password try that {@link passwordHeld} let through. Its place is
   * taken now, before `run` waits on anything, and a wrong password is
   * counted (a right one forgets them) before the place is given back.
   */
  const passwordTry = async <
    R extends { ok: true } | LocalSignInRefusal | LocalSignInApproveRefusal,
  >(
    bearer: string,
    password: string | undefined,
    run: () => Promise<R>,
  ): Promise<R> => {
    if (password === undefined) return run();
    const key = pageKeyOf(bearer);
    triesRunning.set(key, (triesRunning.get(key) ?? 0) + 1);
    try {
      const result = await run();
      if (result.ok) {
        wrongPasswords.delete(key);
      } else if (result.reason === "wrong-password") {
        const count = (wrongPasswords.get(key)?.count ?? 0) + 1;
        wrongPasswords.set(key, {
          count,
          until: now() + 1000 * 2 ** (count - 1),
        });
      }
      return result;
    } finally {
      const left = (triesRunning.get(key) ?? 1) - 1;
      if (left > 0) triesRunning.set(key, left);
      else triesRunning.delete(key);
    }
  };
  /** Answers a wrong password with the tries left; false for any other result. */
  const passwordAnswered = (
    res: ServerResponse,
    bearer: string,
    password: string | undefined,
    result: { ok: true } | LocalSignInRefusal | LocalSignInApproveRefusal,
  ): boolean => {
    if (password === undefined) return false;
    if (result.ok || result.reason !== "wrong-password") return false;
    const count = wrongPasswords.get(pageKeyOf(bearer))?.count ?? 0;
    answer(res, 401, {
      reason: "wrong-password",
      triesLeft: Math.max(0, PASSWORD_TRIES - count),
    });
    return true;
  };

  let issuer: Promise<LocalSignInIssuer> | undefined;
  const issuerOf = () => {
    if (!issuer) {
      const loading = o.issuer();
      issuer = loading;
      // One that failed to load is loaded again at the next request.
      loading.catch(() => {
        if (issuer === loading) issuer = undefined;
      });
    }
    return issuer;
  };
  const timer = setInterval(() => {
    // Only an issuer a page has used holds an unlocked key.
    void issuer
      ?.then((loaded) => loaded.renewSessions())
      .catch(() => undefined);
  }, o.renewEveryMs ?? RENEW_EVERY_MS);
  timer.unref();

  async function signIn(req: IncomingMessage, res: ServerResponse) {
    const body = await readJson(req);
    const code = stringOf(body.code);
    const sessionDid = stringOf(body.sessionDid);
    const password = stringOf(body.password);
    if (!code || !sessionDid) {
      answer(res, 400, {
        reason: "bad-request",
        error: "Send code and sessionDid.",
      });
      return;
    }
    const origin = `http://${header(req, "host")!.toLowerCase()}`;
    const check = checkSignInCode(o.secret, code, origin, now());
    if (!check.ok) {
      answer(res, 401, { reason: check.reason });
      return;
    }
    sweep();
    if (used.has(check.nonce)) {
      answer(res, 401, { reason: "used-code" });
      return;
    }
    // A code's password tries count while they run, as a page's do.
    const running = codeTriesRunning.get(check.nonce) ?? 0;
    if (
      password !== undefined &&
      (tries.get(check.nonce) ?? 0) + running >= PASSWORD_TRIES
    ) {
      answer(res, 429, {
        reason: "slow-down",
        retryAfterMs: 1000,
        error: "Another password try is running: wait for its answer.",
      });
      return;
    }
    if (password !== undefined) codeTriesRunning.set(check.nonce, running + 1);
    let result: Awaited<ReturnType<LocalSignInIssuer["signIn"]>>;
    let wrong = 0;
    try {
      result = await (
        await issuerOf()
      ).signIn({
        sessionDid,
        ...(password === undefined ? {} : { password }),
      });
      // Counted before the try's place is given back.
      if (!result.ok && result.reason === "wrong-password") {
        wrong = (tries.get(check.nonce) ?? 0) + 1;
        tries.set(check.nonce, wrong);
        if (wrong >= PASSWORD_TRIES) used.set(check.nonce, check.expiresAt);
      }
    } finally {
      if (password !== undefined) {
        const left = (codeTriesRunning.get(check.nonce) ?? 1) - 1;
        if (left > 0) codeTriesRunning.set(check.nonce, left);
        else codeTriesRunning.delete(check.nonce);
      }
    }
    if (result.ok) {
      used.set(check.nonce, check.expiresAt);
      // A sign-in by link is the person's own: the page tries afresh.
      wrongPasswords.delete(sessionDid);
      answer(res, 200, result);
      return;
    }
    if (result.reason === "wrong-password") {
      answer(res, 401, {
        reason: result.reason,
        triesLeft: Math.max(0, PASSWORD_TRIES - wrong),
      });
      return;
    }
    // A password asked for, or a malformed key: the code holds for the retry.
    if (result.status !== 423 && result.status !== 400) {
      used.set(check.nonce, check.expiresAt);
    }
    refused(res, result);
  }

  async function renew(req: IncomingMessage, res: ServerResponse) {
    const body = await readJson(req);
    const bearer = bearerOf(req);
    if (!bearer) {
      answer(res, 401, { reason: "bad-bearer" });
      return;
    }
    const password = stringOf(body.password);
    const held = passwordHeld(bearer, password);
    if (held) {
      answer(res, held.status, held.body);
      return;
    }
    const result = await passwordTry(bearer, password, async () =>
      (await issuerOf()).renew({
        bearer,
        ...(password === undefined ? {} : { password }),
        audiences: audiencesOf(req),
      }),
    );
    if (passwordAnswered(res, bearer, password, result)) return;
    if (result.ok) answer(res, 200, result);
    else refused(res, result);
  }

  async function unlock(req: IncomingMessage, res: ServerResponse) {
    const body = await readJson(req);
    const bearer = bearerOf(req);
    const password = stringOf(body.password);
    const sessions = Array.isArray(body.sessions)
      ? body.sessions.filter((s): s is string => typeof s === "string")
      : undefined;
    if (!bearer) {
      answer(res, 401, { reason: "bad-bearer" });
      return;
    }
    if (password === undefined || !sessions || sessions.length === 0) {
      answer(res, 400, {
        reason: "bad-request",
        error: "Send password and sessions.",
      });
      return;
    }
    const held = passwordHeld(bearer, password);
    if (held) {
      answer(res, held.status, held.body);
      return;
    }
    const result = await passwordTry(bearer, password, async () =>
      (await issuerOf()).unlock({
        bearer,
        password,
        sessions,
        audiences: audiencesOf(req),
      }),
    );
    if (passwordAnswered(res, bearer, password, result)) return;
    if (result.ok) answer(res, 200, result);
    else refused(res, result);
  }

  /**
   * A host session the page asked a switchboard for (F3e part 2), approved
   * as the person's pseudonym: the page's bearer must carry a credential
   * issued here, the switchboard must be one this Connect is configured
   * for, and the grant is read from that switchboard itself: pending, its
   * own, asked by Connect (`client_id=connect`), still the key, label and
   * days the page showed the person, and within the rules every signer
   * keeps (1 to 30 days, the label rules). The credential goes to the
   * switchboard's `oauth/device/approve`; the page then collects the token
   * there.
   */
  async function approve(req: IncomingMessage, res: ServerResponse) {
    const body = await readJson(req);
    const bearer = bearerOf(req);
    if (!bearer) {
      answer(res, 401, { reason: "bad-bearer" });
      return;
    }
    const hostUrl = stringOf(body.hostUrl);
    const userCode = stringOf(body.userCode);
    const password = stringOf(body.password);
    // What the page showed the person: the grant must still be that.
    const shown = {
      sessionDid: stringOf(body.sessionDid),
      label: stringOf(body.label),
      days: typeof body.days === "number" ? body.days : undefined,
    };
    const host = hostUrl === undefined ? undefined : switchboardBaseOf(hostUrl);
    if (
      !host ||
      !userCode ||
      shown.sessionDid === undefined ||
      shown.label === undefined ||
      shown.days === undefined
    ) {
      answer(res, 400, {
        reason: "bad-request",
        error:
          "Send hostUrl (a switchboard's URL), userCode, and the sessionDid, label and days the page showed.",
      });
      return;
    }
    const held = passwordHeld(bearer, password);
    if (held) {
      answer(res, held.status, held.body);
      return;
    }
    const pageOrigin = `http://${header(req, "host")!.toLowerCase()}`;
    let nonce: string | undefined;
    let shownCode = userCode;
    const result = await passwordTry(bearer, password, async () =>
      (await issuerOf()).hostSessionCredential({
        bearer,
        audiences: audiencesOf(req),
        ...(password === undefined ? {} : { password }),
        grant: async (): Promise<
          LocalSignInHostGrant | LocalSignInApproveRefusal
        > => {
          if (!(await switchboardsOf(pageOrigin)).includes(host)) {
            return approveRefusal(
              403,
              "unconfigured-host",
              `${host} is not a switchboard this Connect is configured for.`,
            );
          }
          const read = await hostCall(
            fetch,
            `${host}/oauth/device/pending?user_code=${encodeURIComponent(userCode)}`,
          );
          if ("ok" in read) return read;
          if (read.status === 404) {
            return approveRefusal(
              404,
              "unknown-code",
              `${host} knows no code ${userCode}, or it has expired.`,
            );
          }
          if (read.status !== 200) {
            return approveRefusal(
              409,
              "host-refused",
              describeOAuthError(read.body, read.status),
            );
          }
          const pending = read.body as PendingGrant;
          const issuer =
            typeof pending.host === "string"
              ? switchboardBaseOf(pending.host)
              : undefined;
          if (issuer !== host) {
            return approveRefusal(
              409,
              "other-host",
              `The code is ${String(pending.host)}'s, not ${host}'s.`,
            );
          }
          if (pending.status === "approved") {
            // An approval whose answer got lost: the page collects the token.
            return approveRefusal(
              409,
              "already-approved",
              "The code was approved already: collect its token.",
            );
          }
          if (pending.status !== "pending") {
            return approveRefusal(
              409,
              "not-pending",
              `The code was already ${String(pending.status)}.`,
            );
          }
          if (pending.client_id !== LOCAL_SIGN_IN_TOKEN_CLIENT) {
            return approveRefusal(
              403,
              "other-client",
              `The code was asked by ${String(pending.client_id)}, not by this Connect: approve it with \`ph token approve\` or on the switchboard's page.`,
            );
          }
          if (
            typeof pending.session_did !== "string" ||
            typeof pending.label !== "string" ||
            typeof pending.days !== "number" ||
            typeof pending.nonce !== "string"
          ) {
            return approveRefusal(
              409,
              "host-refused",
              `${host} described the grant in a form this Connect does not read.`,
            );
          }
          // The person approved what the page showed them, nothing else.
          const changed = [
            pending.session_did !== shown.sessionDid && "its key",
            pending.label !== shown.label &&
              `its label (${JSON.stringify(pending.label)}, shown ${JSON.stringify(shown.label)})`,
            pending.days !== shown.days &&
              `its days (${pending.days}, shown ${shown.days})`,
          ].filter((what): what is string => typeof what === "string");
          if (changed.length > 0) {
            return approveRefusal(
              409,
              "grant-changed",
              `${host} now describes the grant otherwise than the page showed it: ${changed.join(", ")}. Nothing was signed; start again with New token.`,
            );
          }
          // Its label must name the switchboard it was read from: one that
          // relays another host's grant gets nothing signed for it.
          const authority = hostSessionAuthority(host);
          const problem = hostSessionGrantProblem({
            label: pending.label,
            days: pending.days,
            authority,
          });
          if (problem || !authority) {
            return approveRefusal(
              409,
              "bad-grant",
              `This computer signs no such grant: ${problem ?? `${host} names no host`}.`,
            );
          }
          nonce = pending.nonce;
          if (typeof pending.user_code === "string") {
            shownCode = pending.user_code;
          }
          return {
            ok: true,
            sessionDid: pending.session_did,
            label: pending.label,
            days: pending.days,
            authority,
          };
        },
      }),
    );
    if (passwordAnswered(res, bearer, password, result)) return;
    if (!result.ok) {
      refused(res, result);
      return;
    }
    // The sign outside the page: any code on its origin can ask for a token
    // while this server runs. Printed once the credential is signed, before
    // the switchboard has it: one that keeps it and answers an error is
    // shown too. Then the outcome.
    const token = `access token "${showableText(shown.label)}" for ${host}`;
    log(
      `Signing ${token} (${shown.days} ${shown.days === 1 ? "day" : "days"})`,
    );
    const approved = await hostCall(fetch, `${host}/oauth/device/approve`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        user_code: shownCode,
        credential: result.credential,
        nonce,
      }),
    });
    if ("ok" in approved) {
      log(
        `Not approved: ${token}: ${showableText(approved.error ?? approved.reason)}`,
      );
      refused(res, approved);
      return;
    }
    if (approved.status !== 200) {
      const why = describeOAuthError(approved.body, approved.status);
      log(`Not approved: ${token}: ${showableText(why)}`);
      refused(res, approveRefusal(409, "host-refused", why));
      return;
    }
    log(`Approved ${token}`);
    answer(res, 200, {
      ok: true,
      session: approved.body.session,
      address: approved.body.address,
      expiresAt: approved.body.expires_at,
    });
  }

  const step = ((req, res, next) => {
    const pathname = (req.url ?? "/").split("?")[0];
    const route =
      pathname === routes.signIn
        ? "signIn"
        : pathname === routes.renew
          ? "renew"
          : pathname === routes.unlock
            ? "unlock"
            : pathname === routes.approve
              ? "approve"
              : undefined;
    if (!route) {
      next();
      return;
    }
    const why = notLocal(req, o.port());
    if (why) {
      answer(res, 403, { reason: why });
      return;
    }
    if (route === "signIn" && (req.method === "GET" || req.method === "HEAD")) {
      answer(res, 200, { available: true });
      return;
    }
    if (req.method !== "POST") {
      answer(res, 405, { reason: "bad-method" });
      return;
    }
    const handle = { signIn, renew, unlock, approve }[route];
    handle(req, res).catch((error: unknown) => {
      if (res.headersSent) return;
      if (error instanceof BodyError) {
        answer(res, 400, {
          reason: "bad-request",
          error: `Send ${error.message}.`,
        });
        return;
      }
      answer(res, 500, {
        reason: "failed",
        error: error instanceof Error ? error.message : String(error),
      });
    });
  }) as LocalSignInStep;
  step.dispose = () => clearInterval(timer);
  return step;
}
