/**
 * A bearer names the host it is for (F3g). Every bearer a 6.4 client mints
 * carries the claim {@link BEARER_AUDIENCE_CLAIM}; one sent to a host also
 * carries `aud`, the authority (`host[:port]`, lower case, default port
 * dropped) of the URL it is sent to. A host that reads `aud` refuses a bearer
 * that names another host (`audience-mismatch`), and a marked one that names
 * none (`audience-missing`); a bearer with neither (a 6.3 client's) passes as
 * before. Bearers sent to Renown's switchboard name it as any host's do.
 */

/** The claim that says "this bearer names its host when it has an `aud`". */
export const BEARER_AUDIENCE_CLAIM = "phAud";

/** The bearer names another host than the one that read it. */
export const AUDIENCE_MISMATCH = "audience-mismatch";
/** The bearer is a 6.4 client's (marked) and names no host. */
export const AUDIENCE_MISSING = "audience-missing";
/** The bearer does not verify: signature, expiry or shape. */
export const BAD_BEARER = "bad-bearer";

/** Why a host refused a bearer. */
export type BearerRefusal =
  | typeof AUDIENCE_MISMATCH
  | typeof AUDIENCE_MISSING
  | typeof BAD_BEARER;

/** A host name without its trailing dot (`sb.example.` is `sb.example`). */
function withoutTrailingDot(authority: string): string {
  return authority.replace(/\.(?=(:\d+)?$)/, "");
}

/**
 * The `aud` a bearer sent to `url` names: the URL's authority, lower case,
 * with the scheme's default port dropped (`https://Host:443/graphql` names
 * `host`) and a trailing dot on the host name. A value without a scheme is
 * taken as an authority, of either scheme: `:80` and `:443` are dropped from
 * it too. Undefined for a value that names no host.
 */
export function bearerAudienceOf(url: string): string | undefined {
  if (url.includes("://")) {
    try {
      const host = withoutTrailingDot(new URL(url).host.toLowerCase());
      return host === "" ? undefined : host;
    } catch {
      return undefined;
    }
  }
  const authority = url.trim().replace(/\/+$/, "").toLowerCase();
  if (authority === "" || /[/?#@\s]/.test(authority)) return undefined;
  const bare = authority.replace(/:(80|443)$/, "");
  try {
    // As a URL parses it: brackets kept, punycode for an IDN.
    const host = withoutTrailingDot(new URL(`http://${bare}`).host);
    return host === "" ? undefined : host;
  } catch {
    return undefined;
  }
}

/** Whether `aud` (an authority, or a URL whose authority counts) is in `audiences`. */
export function audienceIn(
  aud: string,
  audiences: ReadonlySet<string>,
): boolean {
  const authority = bearerAudienceOf(aud);
  return authority !== undefined && audiences.has(authority);
}

/**
 * Whether a refusal is a pre-F3g host's answer to a bearer that names its
 * host: a 401 that names no reason (such a host verifies without an audience,
 * which did-jwt answers "audience is required", and says only "Verification
 * failed"). An F3g host names a reason with every bearer it refuses.
 */
export function isPreAudienceRefusal(refusal: {
  status: number;
  reason?: string;
}): boolean {
  return refusal.status === 401 && !refusal.reason;
}

/**
 * Which hosts take a bearer that names them, as this client learnt them:
 * every host does until it answers a bearer that named it as a pre-F3g host
 * would ({@link isPreAudienceRefusal}); its next bearers then go without
 * `aud`, keeping the marker, so an F3g host that pretends to be old gains
 * nothing. A host that later answers `audience-missing` (it was upgraded) is
 * named again.
 */
export interface BearerAudiences {
  /** The `aud` of a bearer sent to `url`: its authority, or false (none). */
  audFor(url: string): string | false;
  /**
   * `url` refused a bearer: whether to send the request once more, with
   * the `aud` {@link audFor} now gives. Only a pre-F3g host's answer to a
   * bearer that named it, and `audience-missing` to one that did not, say
   * yes; `audience-mismatch` never does.
   */
  refused(
    url: string,
    refusal: { status: number; reason?: string },
    sent: string | false,
  ): boolean;
  /** Forgets what was learnt (tests). */
  clear(): void;
}

export function createBearerAudiences(): BearerAudiences {
  const old = new Set<string>();
  return {
    audFor(url) {
      const aud = bearerAudienceOf(url);
      return aud === undefined || old.has(aud) ? false : aud;
    },
    refused(url, refusal, sent) {
      const aud = bearerAudienceOf(url);
      if (aud === undefined) return false;
      if (sent !== false && isPreAudienceRefusal(refusal)) {
        old.add(aud);
        return true;
      }
      if (sent === false && refusal.reason === AUDIENCE_MISSING) {
        const was = old.delete(aud);
        return was;
      }
      return false;
    },
    clear() {
      old.clear();
    },
  };
}

/** What this process learnt, shared by its clients. */
export const bearerAudiences: BearerAudiences = createBearerAudiences();

/**
 * When `token` ends, in milliseconds since the epoch: its `exp`, read
 * without verifying it. Undefined for a token that is not a JWT or names no
 * end. A client that keeps a bearer for more than one request reads it, so
 * that it never sends one past its life: a bearer that names no host (the
 * retry for a pre-F3g host) lives a minute at most.
 */
export function bearerExpiresAt(token: string): number | undefined {
  const parts = token.split(".");
  if (parts.length !== 3) return undefined;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const claims = JSON.parse(
      new TextDecoder().decode(
        Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)),
      ),
    ) as { exp?: unknown } | null;
    const exp = claims?.exp;
    return typeof exp === "number" && Number.isFinite(exp)
      ? exp * 1000
      : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Runs `call` with a bearer `mint` makes for `url`: one that names `url`'s
 * host (`aud`), or none when it answered as a pre-F3g host before. When a
 * pre-F3g host refuses the one that names it (`refusalOf` reads the status
 * and reason of the error), `call` runs once more with a bearer that names
 * none. Renown's own switchboard is such a host until it updates.
 */
export async function withBearerFor<T>(
  url: string,
  mint: (aud: string | false) => Promise<string>,
  call: (token: string) => Promise<T>,
  refusalOf: (
    error: unknown,
  ) => { status: number; reason?: string } | undefined,
  audiences: BearerAudiences = bearerAudiences,
): Promise<T> {
  const aud = audiences.audFor(url);
  try {
    return await call(await mint(aud));
  } catch (error) {
    const refusal = refusalOf(error);
    if (!refusal || !audiences.refused(url, refusal, aud)) throw error;
    return call(await mint(audiences.audFor(url)));
  }
}
