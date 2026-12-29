import type { RouteUser } from "@powerhousedao/shared/processors";
import { verifyAuthBearerToken } from "@renown/sdk";
import type { AccessGate } from "./access-gate.js";

type VerifiedCredential =
  Awaited<ReturnType<typeof verifyAuthBearerToken>> extends false | (infer T)
    ? T
    : never;

// Confirms an authenticated signer's credential is still valid. Injected so
// AuthService stays agnostic to how/where credentials are verified. Rejects when
// it could not find out: the caller is then refused, but not told they are.
export type CredentialVerifier = (params: {
  address: string;
  chainId: number;
  appId: string;
}) => Promise<boolean>;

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
}

/** What a caller the access gate refused is told. */
export const NO_LICENCE_MESSAGE = "No licence for this app";

const DEFAULT_CREDENTIAL_CACHE_TTL_MS = 60_000;
const CREDENTIAL_CACHE_MAX_ENTRIES = 1_000;

interface CredentialCacheEntry {
  exists: Promise<boolean>;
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

/**
 * What an `Authorization` header carries. Only the `Bearer` scheme (RFC 6750)
 * names a token this service can verify, and a token is one `token68` word.
 *
 * Reading the second word regardless of the first let `Basic <jwt>`,
 * `Token <jwt>` and any made-up scheme authenticate like `Bearer <jwt>`,
 * which defeats a proxy or log that filters on the scheme. The scheme is
 * compared case-insensitively, as the RFC says.
 */
export type ParsedAuthorization =
  | { kind: "absent" }
  | { kind: "bearer"; token: string }
  | { kind: "malformed" };

const BEARER_HEADER = /^Bearer[ \t]+([^ \t]+)$/i;

export function parseAuthorization(
  authorization: string | undefined,
): ParsedAuthorization {
  const header = authorization?.trim() ?? "";
  if (header === "") {
    return { kind: "absent" };
  }
  const match = BEARER_HEADER.exec(header);
  return match ? { kind: "bearer", token: match[1] } : { kind: "malformed" };
}

/** What a request with an unusable `Authorization` header is told. */
export const MALFORMED_AUTHORIZATION =
  "Unsupported authorization: expected 'Bearer <token>'";

export class AuthService implements ICredentialInvalidator {
  private readonly config: AuthConfig;
  private readonly credentialCache = new Map<string, CredentialCacheEntry>();
  private readonly invalidationListeners =
    new Set<CredentialInvalidationListener>();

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
    return this.verifyBearer(request.headers.get("authorization") ?? undefined);
  }

  /**
   * Verify a Bearer token regardless of HTTP method. Use this from non-GraphQL
   * middleware that must enforce authentication on every request.
   */
  async verifyBearer(
    authorization: string | undefined,
  ): Promise<AuthContext | globalThis.Response> {
    if (!this.resolvesIdentity) {
      return this.anonymousContext();
    }
    const parsed = parseAuthorization(authorization);
    if (parsed.kind === "absent") {
      return {
        user: undefined,
        admins: this.config.admins,
        auth_enabled: this.config.enabled,
      };
    }
    if (parsed.kind === "malformed") {
      // Present but not a bearer: refused, never read as anonymous.
      return new Response(JSON.stringify({ error: MALFORMED_AUTHORIZATION }), {
        status: 401,
      });
    }
    const token = parsed.token;
    try {
      const verified = await this.verifyToken(token);
      if (!verified) {
        return new Response(JSON.stringify({ error: "Verification failed" }), {
          status: 401,
        });
      }
      const user = this.extractUserFromVerification(verified);
      if (!user) {
        return new Response(JSON.stringify({ error: "Missing credentials" }), {
          status: 401,
        });
      }
      if (!this.config.skipCredentialVerification) {
        let credentialExists: boolean;
        try {
          credentialExists = await this.verifyCredentialExists(
            user.address,
            user.chainId,
            verified.issuer,
          );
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
        if (!credentialExists) {
          return new Response(
            JSON.stringify({ error: "Credentials no longer valid" }),
            { status: 401 },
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
      return new Response(JSON.stringify({ error: "Authentication failed" }), {
        status: 401,
      });
    }
  }

  // `null` when there is nobody to resolve: resolution off, or no bearer sent.

  /** Throws only for a bearer that is present and unusable, as HTTP 401s it. */
  async authenticateWebSocketConnection(
    connectionParams: Record<string, unknown>,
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

    const parsed = parseAuthorization(authHeader);
    if (parsed.kind === "absent") {
      return null;
    }
    if (parsed.kind === "malformed") {
      throw new Error(MALFORMED_AUTHORIZATION);
    }
    const token = parsed.token;

    const verified = await this.verifyToken(token);
    if (!verified) {
      throw new Error("Token verification failed");
    }

    const user = this.extractUserFromVerification(verified);
    if (!user) {
      throw new Error("Invalid credentials");
    }

    if (!this.config.skipCredentialVerification) {
      const credentialExists = await this.verifyCredentialExists(
        user.address,
        user.chainId,
        verified.issuer,
      );
      if (!credentialExists) {
        throw new Error("Credentials no longer valid");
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
    const credentialHolds =
      this.config.skipCredentialVerification ||
      (await this.verifyCredentialExists(
        user.address,
        user.chainId,
        user.appKey,
      ));
    return credentialHolds && (await this.admitted(user));
  }

  /** ACCESS=licensed: admins pass; everyone else needs the gate's yes (or its grace). */
  private async admitted(user: User): Promise<boolean> {
    const gate = this.config.accessGate;
    if (!gate) return true;
    const address = user.address.toLowerCase();
    if (this.config.admins.some((admin) => admin.toLowerCase() === address)) {
      return true;
    }
    return (await gate.check(address)).allowed;
  }

  /**
   * Verify the auth bearer token
   */
  private async verifyToken(token: string) {
    return await verifyAuthBearerToken(token);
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
  ): Promise<boolean> {
    const ttlMs =
      this.config.credentialVerificationCacheTtlMs ??
      DEFAULT_CREDENTIAL_CACHE_TTL_MS;
    if (ttlMs <= 0) {
      return this.fetchCredentialExists(address, chainId, appId);
    }

    const key = `${address.toLowerCase()}:${chainId}:${appId}`;
    const now = Date.now();
    const cached = this.credentialCache.get(key);
    if (cached && cached.expiresAt > now) {
      return cached.exists;
    }

    this.pruneCredentialCache(now);
    const forget = () => {
      if (this.credentialCache.get(key) === entry) {
        this.credentialCache.delete(key);
      }
    };
    const entry: CredentialCacheEntry = {
      exists: this.fetchCredentialExists(address, chainId, appId).then(
        (exists) => {
          if (!exists) forget();
          return exists;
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
    return entry.exists;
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
    address: string,
    chainId: number,
    appId: string,
  ): Promise<boolean> {
    if (!this.config.verifyCredential) {
      throw new Error(
        "AuthService: credential verification is enabled but no verifyCredential was provided",
      );
    }
    return this.config.verifyCredential({ address, chainId, appId });
  }
}
