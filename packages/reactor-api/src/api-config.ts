import {
  parseAttachmentStorageConfig,
  type AttachmentStorageConfig,
} from "@powerhousedao/reactor-attachments";
import type { GraphQLCaller } from "./graphql/types.js";
import {
  childLogger,
  type ILogger,
  type IndexDependency,
  type IndexHandle,
  type IndexId,
} from "document-model";
import type { GatewayAdapterType } from "./graphql/gateway/factory.js";
import { resolveWsCredentialRecheckIntervalMs } from "./graphql/ws-credential-monitor.js";
import {
  parseCredentialRefreshInterval,
  resolveCredentialRefreshIntervalMs,
} from "./services/credential-refresh.js";
import { DEFAULT_PERMISSION_CACHE_TTL_MS } from "./services/permission-cache.js";

type Env = Readonly<Record<string, string | undefined>>;

export type IndexAudienceReference = {
  readonly policy: string;
  readonly version: number;
};
export type IndexRoute =
  | {
      readonly kind: "graphql";
      readonly fields: readonly (readonly [
        subgraph: string,
        coordinate: string,
      ])[];
    }
  | {
      readonly kind: "typed" | "workflow" | "tool" | "routed";
      readonly plans: readonly IndexId[];
    };
type IndexPolicyDecision = boolean | Promise<boolean>;

export type IndexRoutesConfig = {
  /** A synchronous, monotonic revision covering mutable route, field and source decisions. */
  readonly authorizationRevision?: (
    user: GraphQLCaller | undefined,
  ) => string | number;
  readonly routes?: readonly IndexRoute[];
  readonly audiences?: Readonly<Record<string, IndexAudienceReference>>;
  readonly resolvePolicy?: (
    ref: IndexAudienceReference,
  ) => ((user: GraphQLCaller | undefined) => IndexPolicyDecision) | undefined;
  readonly admit?: (
    user: GraphQLCaller | undefined,
    handle: IndexHandle,
  ) => IndexPolicyDecision;
  readonly authorize?: (
    user: GraphQLCaller | undefined,
    documentId: string,
    branch: string,
    source: IndexDependency,
  ) => IndexPolicyDecision;
  readonly limits?: {
    readonly pageSize?: number;
    readonly fields?: number;
    readonly timeoutMs?: number;
  };
};

/** reactor-api settings env can supply; an unset key means "not configured here". */
export type ReactorApiConfig = {
  indexes?: IndexRoutesConfig;
  server?: {
    /** Route prefix for GraphQL, the explorer, package routes and webhooks. */
    basePath?: string;
    gatewayAdapter?: GatewayAdapterType;
    /**
     * The URL clients reach the host at (PUBLIC_URL): bearers must name it,
     * it is the OAuth issuer (host session tokens off loopback), the origin
     * of webhook URLs, and the credential and OAuth routes' limits read
     * `X-Forwarded-For` with it. A bare domain gets `https://`.
     */
    publicUrl?: string;
    /**
     * The name bearers and enrolments must give when `publicUrl` is unset
     * (Switchboard's PH_SWITCHBOARD_PUBLIC_URL). It binds bearers to the host
     * and turns on nothing else: no OAuth issuer, webhook origin or
     * `X-Forwarded-For` comes with it. A bare domain gets `https://`.
     */
    audienceUrl?: string;
    /**
     * The other names the host answers under (PUBLIC_URL_ALIASES,
     * comma-separated origins: `www` and apex, another domain): a bearer
     * and an enrolment may name any of them, as they may `publicUrl`.
     */
    publicUrlAliases?: string[];
    /** Address to bind; unset binds every interface. */
    host?: string;
  };
  auth?: {
    enabled?: boolean;
    admins?: string[];
    resolveIdentity?: boolean;
    requireAuthenticatedCaller?: boolean;
    requireAuthenticatedCallerExemptPaths?: string[];
    attachmentReadsFollowDocumentPolicy?: boolean;
    defaultProtection?: boolean;
    documentPermissions?: { enabled?: boolean; cacheTtlMs?: number };
    skipCredentialVerification?: boolean;
    credentialCacheTtlMs?: number;
    wsRecheckMs?: number;
    /** How often recorded credentials are re-checked at their Renown in the
     *  background (`PH_CREDENTIAL_REFRESH_INTERVAL`); `0` turns it off, else
     *  within [10 s, 24 h]. */
    credentialRefreshMs?: number;
    /** No longer read (warned when on): no caller becomes the owner. */
    ownerClaim?: boolean;
    /** Who operates the host besides `admins`, as its launcher says
     *  (`PH_OPERATOR`): `os-user`, addresses, or both. */
    operator?: string;
    /** No longer read: Renown's answers are always kept. */
    offlineCredentials?: boolean;
    /** Renown unreachable: refuse a credential the host has no record of and
     *  no answer for (`REFUSE_UNSEEN_CREDENTIALS_OFFLINE`). */
    refuseUnseenOffline?: boolean;
    /** Who may use the host beyond its admins; see {@link ReactorApiAccessConfig}. */
    access?: ReactorApiAccessConfig;
    /** Sessions callers delegate to the host (`phs_` tokens); see {@link ReactorApiHostSessionsConfig}. */
    hostSessions?: ReactorApiHostSessionsConfig;
  };
  inspection?: { admin?: boolean };
  attachments?: { storage?: AttachmentStorageConfig };
};

/**
 * `ACCESS`: who may use the host.
 * - `open` (the default): whatever the rest of the auth settings say;
 * - `licensed`: anonymous callers are refused, and a verified caller who is
 *   not in `ADMINS` is admitted only when Vetra's licence gate
 *   (`VETRA_GATE_URL`, authenticated with `VETRA_GATE_TOKEN`) says so.
 *
 * `mode` is a string so that an unknown value reaches the boot, which refuses
 * it by name instead of falling back silently.
 */
export type ReactorApiAccessConfig = {
  mode?: "open" | "licensed" | (string & {});
  gateUrl?: string;
  /** Secret: never logged. */
  gateToken?: string;
  appId?: string;
  /** How long Vetra's last yes still admits while Vetra is unreachable. */
  graceMs?: number;
};

/**
 * Host sessions: a caller delegates a session to the host (OAuth device
 * grant), and the host signs that caller's document writes with it for a
 * `phs_` token. On wherever the host's own credential check runs; `enabled:
 * false` (`HOST_SESSIONS=false`) turns it off. `maxDays` caps a session's
 * life below the 30 days it may have at most.
 */
export type ReactorApiHostSessionsConfig = {
  enabled?: boolean;
  maxDays?: number;
};

const defaultLogger = childLogger(["reactor-api", "config"]);

/** The reactor-api settings `env` names; keys it does not set stay undefined. */
export function reactorApiConfigFromEnv(
  env: Env,
  logger: ILogger = defaultLogger,
): ReactorApiConfig {
  const config: ReactorApiConfig = {
    server: pruned({
      basePath: env.BASE_PATH || undefined,
      gatewayAdapter: parseGatewayAdapter(env.GATEWAY_ADAPTER, logger),
      publicUrl:
        (env.PUBLIC_URL ?? env.RENDER_EXTERNAL_URL) ||
        env.HEROKU_APP_DEFAULT_DOMAIN_NAME ||
        undefined,
      publicUrlAliases: listOf(env.PUBLIC_URL_ALIASES),
    }),
    auth: pruned({
      enabled: exactlyTrue(env.AUTH_ENABLED),
      admins: env.ADMINS?.split(",").map((a) => a.toLowerCase()),
      operator: env.PH_OPERATOR || undefined,
      resolveIdentity: exactlyTrue(env.RESOLVE_CALLER_IDENTITY),
      requireAuthenticatedCaller: exactlyTrue(env.REQUIRE_AUTHENTICATED_CALLER),
      requireAuthenticatedCallerExemptPaths:
        env.REQUIRE_AUTHENTICATED_CALLER_EXEMPT_PATHS?.split(",")
          .map((path) => path.trim())
          .filter((path) => path.length > 0),
      attachmentReadsFollowDocumentPolicy: exactlyTrue(
        env.ATTACHMENT_READS_FOLLOW_DOCUMENT_POLICY,
      ),
      defaultProtection:
        env.DEFAULT_PROTECTION === undefined
          ? undefined
          : env.DEFAULT_PROTECTION.toLowerCase() === "true",
      documentPermissions: pruned({
        enabled: exactlyTrue(env.DOCUMENT_PERMISSIONS_ENABLED),
        cacheTtlMs: env.DOCUMENT_PERMISSION_CACHE_TTL_MS?.trim()
          ? validOrUnset(
              env.DOCUMENT_PERMISSION_CACHE_TTL_MS,
              (raw) => resolvePermissionCacheTtlMs(raw, logger),
              isPermissionCacheTtlMs,
            )
          : undefined,
      }),
      skipCredentialVerification: exactlyTrue(env.SKIP_CREDENTIAL_VERIFICATION),
      refuseUnseenOffline: exactlyTrue(env.REFUSE_UNSEEN_CREDENTIALS_OFFLINE),
      credentialCacheTtlMs: parseCredentialCacheTtlMs(
        env.CREDENTIAL_VERIFICATION_CACHE_TTL_MS,
        logger,
      ),
      wsRecheckMs:
        env.WS_CREDENTIAL_RECHECK_INTERVAL_MS === undefined
          ? undefined
          : validOrUnset(
              env.WS_CREDENTIAL_RECHECK_INTERVAL_MS,
              (raw) => resolveWsCredentialRecheckIntervalMs(raw, logger),
              isWsRecheckMs,
            ),
      credentialRefreshMs:
        env.PH_CREDENTIAL_REFRESH_INTERVAL === undefined
          ? undefined
          : validOrUnset(
              env.PH_CREDENTIAL_REFRESH_INTERVAL,
              (raw) => resolveCredentialRefreshIntervalMs(raw, logger),
              (raw) => parseCredentialRefreshInterval(raw) !== undefined,
            ),
      access: pruned({
        mode: env.ACCESS?.trim().toLowerCase() || undefined,
        gateUrl: env.VETRA_GATE_URL?.trim() || undefined,
        gateToken: env.VETRA_GATE_TOKEN?.trim() || undefined,
        appId: env.VETRA_APP_ID?.trim() || undefined,
        graceMs: parseAccessGateGraceMs(env.ACCESS_GATE_GRACE_MS, logger),
      }),
      hostSessions: pruned({ enabled: onUnlessOff(env.HOST_SESSIONS) }),
    }),
    inspection: pruned({ admin: exactlyTrue(env.INSPECTION_ADMIN_ENABLED) }),
    attachments: pruned({
      storage:
        env.PH_ATTACHMENT_STORAGE === undefined
          ? undefined
          : parseAttachmentStorageConfig(env),
    }),
  };
  return pruned(config) ?? {};
}

/** A comma-separated list: trimmed, blanks dropped; unset when nothing is left. */
function listOf(raw: string | undefined): string[] | undefined {
  const items = raw
    ?.split(",")
    .map((item) => item.trim())
    .filter((item) => item !== "");
  return items && items.length > 0 ? items : undefined;
}

function pruned<T extends object>(value: T): T | undefined {
  const entries = Object.entries(value).filter(([, v]) => v !== undefined);
  return entries.length > 0 ? (Object.fromEntries(entries) as T) : undefined;
}

// Invalid warns through `resolve` and stays unset, so a lower layer still applies.
function validOrUnset(
  raw: string,
  resolve: (raw: string) => number,
  isValid: (raw: string) => boolean,
): number | undefined {
  const resolved = resolve(raw);
  return isValid(raw) ? resolved : undefined;
}

function isPermissionCacheTtlMs(raw: string): boolean {
  const parsed = Number(raw);
  return Number.isInteger(parsed) && parsed >= 0;
}

function isWsRecheckMs(raw: string): boolean {
  const parsed = Number(raw);
  return raw.trim() !== "" && Number.isFinite(parsed) && parsed >= 0;
}

function exactlyTrue(value: string | undefined): boolean | undefined {
  return value === undefined ? undefined : value === "true";
}

/** A switch that is on by default: `false`, `0`, `off` or `no` turn it off. */
function onUnlessOff(value: string | undefined): boolean | undefined {
  if (value === undefined || value.trim() === "") return undefined;
  return !["false", "0", "off", "no"].includes(value.trim().toLowerCase());
}

function parseAccessGateGraceMs(
  raw: string | undefined,
  logger: ILogger,
): number | undefined {
  if (raw === undefined || raw.trim() === "") return undefined;
  const parsed = Number(raw);
  if (Number.isInteger(parsed) && parsed >= 0) return parsed;
  logger.warn(
    `Ignoring invalid ACCESS_GATE_GRACE_MS="${raw}" (expected a non-negative integer of milliseconds) — using the default`,
  );
  return undefined;
}

function parseGatewayAdapter(
  value: string | undefined,
  logger: ILogger,
): GatewayAdapterType | undefined {
  if (value === undefined) return undefined;
  if (value === "apollo" || value === "mercurius" || value === "stitching") {
    return value;
  }
  logger.warn(`Unknown GATEWAY_ADAPTER="${value}"; falling back to "apollo"`);
  return undefined;
}

// Invalid falls back to the renown source's default, which the server applies.
function parseCredentialCacheTtlMs(
  raw: string | undefined,
  logger: ILogger,
): number | undefined {
  if (raw === undefined) return undefined;
  const parsed = Number(raw);
  if (raw.trim() !== "" && Number.isFinite(parsed) && parsed >= 0) {
    return parsed;
  }
  logger.warn(
    `Ignoring invalid CREDENTIAL_VERIFICATION_CACHE_TTL_MS="${raw}" (expected a non-negative number of milliseconds; 0 disables caching) — using the renown source's default`,
  );
  return undefined;
}

/** `DOCUMENT_PERMISSION_CACHE_TTL_MS` in ms (0 disables); invalid warns and uses the default. */
export function resolvePermissionCacheTtlMs(
  raw: string | undefined,
  logger: ILogger,
): number {
  if (raw === undefined || raw.trim() === "") {
    return DEFAULT_PERMISSION_CACHE_TTL_MS;
  }
  const parsed = Number(raw);
  if (!Number.isInteger(parsed) || parsed < 0) {
    logger.warn(
      `Ignoring DOCUMENT_PERMISSION_CACHE_TTL_MS=${raw}: expected a non-negative integer; using ${DEFAULT_PERMISSION_CACHE_TTL_MS} ms`,
    );
    return DEFAULT_PERMISSION_CACHE_TTL_MS;
  }
  return parsed;
}
