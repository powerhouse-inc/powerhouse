import { isHostSessionToken } from "@powerhousedao/shared/clis/host-sessions";
import type { RouteUser } from "@powerhousedao/shared/processors";
import {
  carriedCredentialOf,
  verifyAuthBearerToken,
  type PowerhouseVerifiableCredential,
} from "@renown/sdk";
import {
  bearerAudiencesOf,
  configuredAudiences,
  type RequestOrigin,
} from "../http/oauth-metadata.js";
import { nodeRequestOf } from "../http/node-request.js";
import type { AccessGate } from "./access-gate.js";
import {
  isHostSessionUser,
  type HostSessionUser,
} from "./host-session-scope.js";

/**
 * The door for a host session token (`phs_`): which session it names and
 * whether it still holds. The host's `HostSessions`.
 */
export interface HostSessionDoor {
  verify(
    token: string,
  ): Promise<
    | { ok: true; user: HostSessionUser }
    | { ok: false; reason: "unknown" | "expired" | "withdrawn" }
  >;
  recheck(user: User): Promise<boolean>;
}

/** What a door that reads a bearer takes. */
export type BearerOptions = {
  /**
   * Whether this surface takes a host session token: GraphQL, its WebSocket,
   * HTTP `/mcp` and the attachment routes do. Elsewhere (package HTTP routes,
   * the AI gateway, the credential and OAuth routes) one is refused with
   * {@link hostSessionNotAccepted}.
   */
  hostSessions?: boolean;
  /**
   * The request the bearer came with: the host it names must be this one
   * (F3g), as {@link bearerAudiencesOf} reads it. A Fetch Request an HTTP
   * adapter built brings its own. Without one, a bearer must name one of
   * the host's configured names (PUBLIC_URL, PUBLIC_URL_ALIASES), and a 6.4
   * bearer that names no host is refused; a 6.3 one passes as before.
   */
  request?: RequestOrigin;
};

/** Why a bearer is refused, beyond its credential's own reasons. */
export const BEARER_REFUSALS = {
  "bad-bearer": "Verification failed",
  "audience-mismatch":
    "This bearer is for another host (its aud names it). Mint it for this host's URL; behind a proxy, this host needs PUBLIC_URL set to the URL its clients use.",
  "audience-missing":
    "This bearer names no host (no aud), though its client marks its bearers as naming theirs. Mint it for this host's URL.",
} as const;

/**
 * What an `audience-mismatch` refusal says the host takes bearers for, so a
 * client can tell the person where to open it: `publicUrl`, its PUBLIC_URL;
 * else `expected`, Switchboard's audience URL. A host with neither names
 * nothing: the name a request reached it under is what a proxy in front
 * wrote (its upstream, a cluster's service name), which nobody can open and
 * nobody outside should read.
 */
export type AudienceNames = { publicUrl?: string; expected?: string };

/**
 * 401 for a bearer that is refused, naming why (F3g): in `WWW-Authenticate`,
 * in the body's `reason` and in a GraphQL error's `extensions`, so a client
 * tells this host's answer from a pre-F3g host's (which names none). `names`
 * go beside the reason.
 */
export function bearerRefused(
  error: string,
  reason: string,
  names: AudienceNames = {},
): Response {
  return new Response(
    JSON.stringify({
      error,
      reason,
      ...names,
      errors: [
        {
          message: error,
          extensions: { code: "UNAUTHENTICATED", reason, ...names },
        },
      ],
    }),
    {
      status: 401,
      headers: {
        "content-type": "application/json",
        "www-authenticate": `Bearer error="invalid_token", error_description="${reason}"`,
      },
    },
  );
}

/** A WebSocket's bearer was refused; `reason` as {@link bearerRefused} names it. */
export class BearerRefusedError extends Error {
  constructor(
    message: string,
    readonly reason: string,
  ) {
    super(`${message} (${reason})`);
    this.name = "BearerRefusedError";
  }
}

/** The error a surface that takes no host session token answers one with. */
export const HOST_SESSION_NOT_ACCEPTED = "host-session-not-accepted";

/** 401 for a host session token sent where none is taken. */
export function hostSessionNotAccepted(): Response {
  return new Response(
    JSON.stringify({
      error: HOST_SESSION_NOT_ACCEPTED,
      error_description:
        "A host session token (phs_) is not taken here: it opens GraphQL, HTTP /mcp and attachments only. Sign this request yourself.",
    }),
    {
      status: 401,
      headers: {
        "content-type": "application/json",
        "www-authenticate": `Bearer error="invalid_token", error_description="${HOST_SESSION_NOT_ACCEPTED}"`,
      },
    },
  );
}

/** 401 for a host session token that is unknown, expired or withdrawn. */
function hostSessionRefused(
  reason: "unknown" | "expired" | "withdrawn",
): Response {
  return new Response(
    JSON.stringify({
      error: "invalid_token",
      reason,
      error_description:
        reason === "unknown"
          ? "This host knows no such host session token."
          : `The host session of this token is ${reason}.`,
    }),
    {
      status: 401,
      headers: {
        "content-type": "application/json",
        "www-authenticate": 'Bearer error="invalid_token"',
      },
    },
  );
}

type VerifiedCredential =
  Awaited<ReturnType<typeof verifyAuthBearerToken>> extends false | (infer T)
    ? T
    : never;

/** A verifier's answer: `true`/`false`, or a verdict naming how or why. */
export type CredentialCheckResult =
  | { ok: true; via?: RouteUser["via"]; label?: string }
  | { ok: false; reason?: string };

// Confirms an authenticated signer's credential is still valid. Injected so
// AuthService stays agnostic to how/where credentials are verified. Rejects when
// it could not find out: the caller is then refused, but not told they are.
export type CredentialVerifier = (params: {
  address: string;
  chainId: number;
  appId: string;
  networkId?: string;
  /** The credential the bearer carries, when it carries one. */
  credential?: PowerhouseVerifiableCredential;
}) => Promise<boolean | CredentialCheckResult>;

export interface AuthConfig {
  /**
   * Whether the authorization policy enforces anything: it selects `ADMIN_ONLY`
   * over `OPEN`, and it is what `AuthContext.auth_enabled` reports to callers
   * that gate on "is authentication being enforced" (the attachment routes do).
   *
   * It does NOT decide whether the bearer is read — see {@link resolveIdentity}.
   */
  enabled: boolean;
  /**
   * Whether the bearer is verified and `AuthContext.user` populated at all.
   *
   * Defaults to {@link enabled}, which is the behaviour every deployment had
   * before this option existed. Setting it independently is what lets a server
   * know who is calling while leaving the policy `OPEN` — resolving an identity
   * and enforcing one are different concerns, and welding them together left
   * consumers choosing between an unauthenticated caller and locking every
   * non-admin out.
   *
   * It resolves an identity and enforces nothing: a request with no token is
   * still admitted, with no user.
   */
  resolveIdentity?: boolean;
  admins: string[];
  skipCredentialVerification?: boolean; // DANGER: removes identity verification; boot-gated to test/dev
  credentialVerificationCacheTtlMs?: number; // How long successful Renown credential checks are cached; 0 disables caching
  verifyCredential?: CredentialVerifier; // Injected credential check; required when verification is on
  onVerified?: (user: User) => void; // Called with each caller whose bearer and credential verified
  /**
   * `ACCESS=licensed`: a verified caller who is not in `admins` is admitted
   * only when the gate allows them (HTTP 403 / WebSocket refusal otherwise),
   * and an open socket's recheck asks it again.
   */
  accessGate?: AccessGate;
  /** Who operates the instance besides `admins`; they pass the access gate as admins do. */
  operators?: { has(address: string): boolean };
  /** The door for host session tokens; absent, every one is refused. */
  hostSessions?: HostSessionDoor;
  /**
   * The configured public URL (PUBLIC_URL), when there is one: bearers
   * must name it, or a loopback name for a request from this computer
   * (F3g, {@link bearerAudiencesOf}). Without one, a request's own `Host`
   * counts too.
   */
  publicOrigin?: string;
  /**
   * Without `publicOrigin`, the name bearers must give all the same
   * (Switchboard's PH_SWITCHBOARD_PUBLIC_URL), as it would be named: it
   * binds bearers to the host and turns on nothing else.
   */
  audienceOrigin?: string;
  /**
   * The other names the host answers under (PUBLIC_URL_ALIASES), as
   * origins: a bearer may name any of them, as it may PUBLIC_URL.
   */
  publicAliases?: string[];
}

/** What a caller the access gate refused is told. */
export const NO_LICENCE_MESSAGE = "No licence for this app";

const DEFAULT_CREDENTIAL_CACHE_TTL_MS = 60_000;
const CREDENTIAL_CACHE_MAX_ENTRIES = 1_000;

interface CredentialCacheEntry {
  result: Promise<CredentialCheckResult>;
  expiresAt: number;
  address: string;
  chainId: number;
  appId: string;
}

/** What `invalidateCredential` was called with; `address` is lower-cased. */
export interface CredentialInvalidation {
  address: string;
  chainId?: number;
  appDid?: string;
}

export type CredentialInvalidationListener = (
  invalidation: CredentialInvalidation,
) => void;

/**
 * The slice of {@link AuthService} handed to packages (as
 * `SubgraphArgs.credentials` / `BaseSubgraph.credentials`): a package that
 * revokes a credential calls this so the host stops honouring it at once
 * instead of after the credential cache TTL.
 */
export interface ICredentialInvalidator {
  /**
   * Evict cached credential checks for `address` (case-insensitive), narrowed
   * by `chainId` and the app DID (`did:key` of the app the credential
   * delegates to) when given, and re-verify open WebSocket connections of that
   * identity. Returns the number of cache entries evicted. Synchronous and
   * local to this process: other replicas still honour their cache until
   * their TTL lapses.
   */
  invalidateCredential(
    address: string,
    chainId?: number,
    appDid?: string,
  ): number;
}

/** The invalidator a subgraph receives: forwards to `authService`, or does
 * nothing when the host runs without one. */
export function createCredentialInvalidator(
  authService: AuthService | undefined,
): ICredentialInvalidator {
  return {
    invalidateCredential: (address, chainId, appDid) =>
      authService?.invalidateCredential(address, chainId, appDid) ?? 0,
  };
}

/**
 * The authenticated principal. The shape is declared once in
 * `@powerhousedao/shared/processors` as `RouteUser`, so a route handler and a
 * resolver agree on it without either package redeclaring it.
 */
export type User = RouteUser;

export interface AuthContext {
  user?: User;
  admins: string[];
  auth_enabled: boolean;
}

export class AuthService implements ICredentialInvalidator {
  private readonly config: AuthConfig;
  private readonly credentialCache = new Map<string, CredentialCacheEntry>();
  private readonly invalidationListeners =
    new Set<CredentialInvalidationListener>();
  // The credential a connection's bearer carried, for its rechecks.
  private readonly carried = new WeakMap<
    User,
    PowerhouseVerifiableCredential
  >();

  constructor(config: AuthConfig) {
    this.config = config;
  }

  /**
   * Whether this service reads the bearer at all. Defaults to `enabled`, so a
   * config written before `resolveIdentity` existed behaves exactly as it did.
   */
  private get resolvesIdentity(): boolean {
    return this.config.resolveIdentity ?? this.config.enabled;
  }

  /**
   * `ACCESS=licensed`: only admins and licence holders may use the host, so
   * nothing is served to an anonymous caller, drive discovery included.
   */
  get refusesAnonymousCallers(): boolean {
    return this.config.accessGate !== undefined;
  }

  /** The context an unresolved request gets: no user, and no admin list to match against. */
  private anonymousContext(): AuthContext {
    return { user: undefined, admins: [], auth_enabled: this.config.enabled };
  }

  async authenticateRequest(
    request: globalThis.Request,
    options: BearerOptions = {},
  ): Promise<AuthContext | globalThis.Response> {
    if (!this.resolvesIdentity) {
      return this.anonymousContext();
    }
    // OPTIONS is a CORS preflight: it never carries application auth. Every
    // other method verifies whatever token it carries -- a GET query's payload
    // can be an authorization verdict, so discarding its token would silently
    // answer for the anonymous subject instead of the authenticated caller.
    // A GET without a token stays anonymous, as verifyBearer already allows.
    if (request.method === "OPTIONS") {
      return {
        user: undefined,
        admins: this.config.admins,
        auth_enabled: this.config.enabled,
      };
    }
    const node = options.request ?? nodeRequestOf(request);
    return this.verifyBearer(
      request.headers.get("authorization") ?? undefined,
      node ? { ...options, request: node } : options,
    );
  }

  /**
   * Verify a Bearer token regardless of HTTP method. Use this from non-GraphQL
   * middleware that must enforce authentication on every request. A host
   * session token is taken only with `hostSessions`; its context lists no
   * admins, as a host session administers nothing.
   */
  async verifyBearer(
    authorization: string | undefined,
    options: BearerOptions = {},
  ): Promise<AuthContext | globalThis.Response> {
    if (!this.resolvesIdentity) {
      return this.anonymousContext();
    }
    const token = authorization?.split(" ")[1];
    if (!token) {
      return {
        user: undefined,
        admins: this.config.admins,
        auth_enabled: this.config.enabled,
      };
    }
    if (isHostSessionToken(token)) {
      return this.verifyHostSessionToken(token, options);
    }
    try {
      const { verified, refusal } = await this.verifyToken(
        token,
        options.request,
      );
      if (!verified) {
        return bearerRefused(
          BEARER_REFUSALS[refusal],
          refusal,
          refusal === "audience-mismatch" ? this.audienceNames() : {},
        );
      }
      const user = this.extractUserFromVerification(verified);
      if (!user) {
        return bearerRefused("Missing credentials", "bad-bearer");
      }
      if (!this.config.skipCredentialVerification) {
        let check: CredentialCheckResult;
        try {
          check = await this.checkCredential(user, verified);
        } catch {
          // Not a 401: clients read that as a verdict on the person, and a sync
          // peer as a reason to ask for a login. A 5xx they retry.
          return new Response(
            JSON.stringify({ error: "Credential check unavailable" }),
            {
              status: 503,
              headers: { "content-type": "application/json" },
            },
          );
        }
        if (!check.ok) {
          return bearerRefused(
            "Credentials no longer valid",
            check.reason ?? "credential-refused",
          );
        }
      }
      if (!(await this.admitted(user))) {
        return new Response(JSON.stringify({ error: NO_LICENCE_MESSAGE }), {
          status: 403,
          headers: { "content-type": "application/json" },
        });
      }
      this.config.onVerified?.(user);
      return {
        user,
        admins: this.config.admins,
        auth_enabled: this.config.enabled,
      };
    } catch {
      return bearerRefused("Authentication failed", "bad-bearer");
    }
  }

  /** The third kind of bearer: a token of a session delegated to this host. */
  private async verifyHostSessionToken(
    token: string,
    options: BearerOptions,
  ): Promise<AuthContext | globalThis.Response> {
    const door = this.config.hostSessions;
    if (!options.hostSessions || !door) return hostSessionNotAccepted();
    let verdict: Awaited<ReturnType<HostSessionDoor["verify"]>>;
    try {
      verdict = await door.verify(token);
    } catch {
      return new Response(JSON.stringify({ error: "Authentication failed" }), {
        status: 401,
      });
    }
    if (!verdict.ok) return hostSessionRefused(verdict.reason);
    const { user } = verdict;
    if (!(await this.admitted(user))) {
      return new Response(JSON.stringify({ error: NO_LICENCE_MESSAGE }), {
        status: 403,
        headers: { "content-type": "application/json" },
      });
    }
    this.config.onVerified?.(user);
    return { user, admins: [], auth_enabled: this.config.enabled };
  }

  // `null` when there is nobody to resolve: resolution off, or no bearer sent.

  /**
   * Throws only for a bearer that is present and unusable, as HTTP 401s it;
   * {@link BearerRefusedError} says why. `request` is the upgrade's: the
   * bearer must name this host (F3g).
   */
  async authenticateWebSocketConnection(
    connectionParams: Record<string, unknown>,
    request?: RequestOrigin,
  ): Promise<User | null> {
    if (!this.resolvesIdentity) {
      return null;
    }

    const authHeader = connectionParams.authorization as string | undefined;
    if (!authHeader) {
      // Resolution, not enforcement: `verifyBearer` answers the same.

      // Refusing anonymous is onConnect's, keyed on REQUIRE_AUTHENTICATED_CALLER.

      // Subscriptions themselves authorize per document.
      return null;
    }

    const token = authHeader.split(" ")[1];
    if (!token) {
      throw new Error("Invalid authorization format");
    }

    // The WebSocket of GraphQL takes a host session token, as GraphQL does.
    if (isHostSessionToken(token)) {
      const door = this.config.hostSessions;
      if (!door) throw new Error("This host takes no host session token");
      const verdict = await door.verify(token);
      if (!verdict.ok) {
        throw new Error(`Host session token refused (${verdict.reason})`);
      }
      if (!(await this.admitted(verdict.user))) {
        throw new Error(NO_LICENCE_MESSAGE);
      }
      this.config.onVerified?.(verdict.user);
      return verdict.user;
    }

    const { verified, refusal } = await this.verifyToken(token, request);
    if (!verified) {
      throw new BearerRefusedError("Token verification failed", refusal);
    }

    const user = this.extractUserFromVerification(verified);
    if (!user) {
      throw new BearerRefusedError("Invalid credentials", "bad-bearer");
    }

    if (!this.config.skipCredentialVerification) {
      const check = await this.checkCredential(user, verified);
      if (!check.ok) {
        throw new BearerRefusedError(
          "Credentials no longer valid",
          check.reason ?? "credential-refused",
        );
      }
    }

    if (!(await this.admitted(user))) {
      throw new Error(NO_LICENCE_MESSAGE);
    }

    this.config.onVerified?.(user);

    // Note: We no longer block based on global allowed lists.
    // Authorization is handled at the resolver level based on document permissions.

    return user;
  }

  /** {@inheritDoc ICredentialInvalidator.invalidateCredential} */
  invalidateCredential(
    address: string,
    chainId?: number,
    appDid?: string,
  ): number {
    const normalized = address.toLowerCase();
    let evicted = 0;
    for (const [key, entry] of this.credentialCache) {
      if (
        entry.address === normalized &&
        (chainId === undefined || entry.chainId === chainId) &&
        (appDid === undefined || entry.appId === appDid)
      ) {
        this.credentialCache.delete(key);
        evicted++;
      }
    }
    const invalidation: CredentialInvalidation = { address: normalized };
    if (chainId !== undefined) invalidation.chainId = chainId;
    if (appDid !== undefined) invalidation.appDid = appDid;
    for (const listener of this.invalidationListeners) {
      try {
        listener(invalidation);
      } catch {
        // A listener's failure must not stop the eviction reaching the rest.
      }
    }
    return evicted;
  }

  /** Called after every `invalidateCredential`; returns an unsubscribe. */
  onCredentialInvalidated(
    listener: CredentialInvalidationListener,
  ): () => void {
    this.invalidationListeners.add(listener);
    return () => {
      this.invalidationListeners.delete(listener);
    };
  }

  /**
   * Whether an already-authenticated principal's credential still holds, for
   * re-checking long-lived connections. Goes through the same cache as
   * admission, so it costs at most one verifier call per identity per TTL.
   */
  async isCredentialValid(user: User): Promise<boolean> {
    if (isHostSessionUser(user)) {
      const door = this.config.hostSessions;
      return (
        door !== undefined &&
        (await door.recheck(user)) &&
        (await this.admitted(user))
      );
    }
    const credentialHolds =
      this.config.skipCredentialVerification ||
      (
        await this.verifyCredentialExists(
          user.address,
          user.chainId,
          user.appKey,
          user.networkId,
          this.carried.get(user),
        )
      ).ok;
    return credentialHolds && (await this.admitted(user));
  }

  /** The credential check of a verified bearer; marks `user` with its verdict. */
  private async checkCredential(
    user: User,
    verified: VerifiedCredential,
  ): Promise<CredentialCheckResult> {
    const carried = carriedCredentialOf(verified);
    const check = await this.verifyCredentialExists(
      user.address,
      user.chainId,
      verified.issuer,
      user.networkId,
      carried,
    );
    if (check.ok) {
      if (check.label !== undefined) user.label = check.label;
      if (check.via !== undefined) user.via = check.via;
      if (carried) this.carried.set(user, carried);
    }
    return check;
  }

  /**
   * ACCESS=licensed: admins pass; everyone else needs the gate's yes (or its
   * grace). A host session is never an admin: its user's licence decides.
   */
  private async admitted(user: User): Promise<boolean> {
    const gate = this.config.accessGate;
    if (!gate) return true;
    const address = user.address.toLowerCase();
    if (isHostSessionUser(user)) return (await gate.check(address)).allowed;
    if (this.config.admins.some((admin) => admin.toLowerCase() === address)) {
      return true;
    }
    if (this.config.operators?.has(address)) return true;
    return (await gate.check(address)).allowed;
  }

  /**
   * The authorities a bearer sent with `request` may name (F3g): the
   * request's audience set; without a request, the host's configured names
   * (PUBLIC_URL or else the audience URL, PUBLIC_URL_ALIASES), none when it
   * has none. Either way a
   * 6.4 bearer that names no host is refused (`audience-missing`): it is
   * what a client mints for a host that answers as a pre-F3g one, and no
   * 6.4 client sends one to a host that reads `aud`. A 6.3 bearer (no
   * marker, no `aud`) passes as before.
   */
  private audiencesOf(request: RequestOrigin | undefined): string[] {
    const names = {
      publicOrigin: this.config.publicOrigin ?? this.config.audienceOrigin,
      aliases: this.config.publicAliases,
    };
    if (request) return [...bearerAudiencesOf(request, names)];
    return configuredAudiences(names);
  }

  /**
   * What an `audience-mismatch` refusal names: the host's configured names
   * only (see {@link AudienceNames}), never the request's.
   */
  private audienceNames(): AudienceNames {
    if (this.config.publicOrigin) {
      return { publicUrl: this.config.publicOrigin };
    }
    return this.config.audienceOrigin
      ? { expected: this.config.audienceOrigin }
      : {};
  }

  /** Verify the auth bearer token, and the host it names. */
  private async verifyToken(
    token: string,
    request: RequestOrigin | undefined,
  ): Promise<
    | { verified: VerifiedCredential; refusal?: undefined }
    | { verified: false; refusal: keyof typeof BEARER_REFUSALS }
  > {
    const audiences = this.audiencesOf(request);
    let refusal: keyof typeof BEARER_REFUSALS = "bad-bearer";
    const verified = await verifyAuthBearerToken(token, {
      audiences,
      onRefused: (reason) => {
        refusal = reason;
      },
    });
    return verified ? { verified } : { verified: false, refusal };
  }

  /**
   * Extract user information from verification result.
   *
   * The issuer is required along with the credential subject. A credential that
   * verified must carry one -- resolving it is how the signature was checked --
   * so this rejects a shape that cannot have come from verification rather than
   * admitting a keyless principal.
   */
  private extractUserFromVerification(
    verified: VerifiedCredential,
  ): User | null {
    try {
      const { address, chainId, networkId } =
        verified.verifiableCredential.credentialSubject;
      const appKey = verified.issuer;

      if (!address || !chainId || !networkId || !appKey) {
        return null;
      }

      return {
        address,
        chainId,
        networkId,
        appKey,
      };
    } catch {
      return null;
    }
  }

  /**
   * Verify that the credential still exists on the Renown API.
   *
   * Results are cached per (address, chainId, issuer) for a short TTL so the
   * blocking external round-trip is not paid on every request. Concurrent
   * checks for the same key share a single in-flight request, and entries
   * that resolve to false or reject are evicted immediately so failed or
   * revoked credentials are re-checked on the next request.
   */
  private verifyCredentialExists(
    address: string,
    chainId: number,
    appId: string,
    networkId?: string,
    credential?: PowerhouseVerifiableCredential,
  ): Promise<CredentialCheckResult> {
    const ttlMs =
      this.config.credentialVerificationCacheTtlMs ??
      DEFAULT_CREDENTIAL_CACHE_TTL_MS;
    const ask = () =>
      this.fetchCredentialExists({
        address,
        chainId,
        appId,
        ...(networkId !== undefined ? { networkId } : {}),
        ...(credential ? { credential } : {}),
      });
    if (ttlMs <= 0) {
      return ask();
    }

    const key = `${address.toLowerCase()}:${chainId}:${appId}`;
    const now = Date.now();
    const cached = this.credentialCache.get(key);
    if (cached && cached.expiresAt > now) {
      return cached.result;
    }

    this.pruneCredentialCache(now);
    const forget = () => {
      if (this.credentialCache.get(key) === entry) {
        this.credentialCache.delete(key);
      }
    };
    const entry: CredentialCacheEntry = {
      result: ask().then(
        (result) => {
          if (!result.ok) forget();
          return result;
        },
        (error: unknown) => {
          forget();
          throw error;
        },
      ),
      expiresAt: now + ttlMs,
      address: address.toLowerCase(),
      chainId,
      appId,
    };
    this.credentialCache.set(key, entry);
    return entry.result;
  }

  /**
   * Enforce the cache size cap before inserting a new entry: drop expired
   * entries first, then evict oldest-inserted entries (insertion order
   * matches expiry order since the TTL is constant) until under the cap, so
   * a flood of distinct keys cannot grow the map without bound.
   */
  private pruneCredentialCache(now: number): void {
    if (this.credentialCache.size < CREDENTIAL_CACHE_MAX_ENTRIES) {
      return;
    }
    for (const [key, entry] of this.credentialCache) {
      if (entry.expiresAt <= now) {
        this.credentialCache.delete(key);
      }
    }
    while (this.credentialCache.size >= CREDENTIAL_CACHE_MAX_ENTRIES) {
      const oldestKey = this.credentialCache.keys().next().value;
      if (oldestKey === undefined) {
        break;
      }
      this.credentialCache.delete(oldestKey);
    }
  }

  // Confirm the signer's credential is still valid via the injected verifier.
  // Reached only when verification is on, so a missing verifier is misconfig.
  private async fetchCredentialExists(
    params: Parameters<CredentialVerifier>[0],
  ): Promise<CredentialCheckResult> {
    if (!this.config.verifyCredential) {
      throw new Error(
        "AuthService: credential verification is enabled but no verifyCredential was provided",
      );
    }
    const result = await this.config.verifyCredential(params);
    return typeof result === "boolean" ? { ok: result } : result;
  }
}
