import { HOST_SESSION_SCOPE } from "@powerhousedao/shared/clis/host-sessions";
import type { IncomingMessage } from "node:http";
import posix from "node:path/posix";
import type { IHttpAdapter } from "../graphql/gateway/types.js";

/**
 * Who issues this host's host session tokens, and the discovery documents
 * that say so: RFC 8414 (authorization server) and RFC 9728 (protected
 * resources: GraphQL's at the origin, and `/mcp`'s). Only what is served is
 * listed.
 */

export const DEVICE_CODE_GRANT = "urn:ietf:params:oauth:grant-type:device_code";
export const AUTHORIZATION_CODE_GRANT = "authorization_code";

const LOOPBACK_HOSTS = new Set(["localhost", "127.0.0.1", "::1", "[::1]"]);

function isLoopbackAddress(address: string | undefined | null): boolean {
  if (!address) return false;
  return (
    address === "::1" ||
    address.startsWith("127.") ||
    address.startsWith("::ffff:127.")
  );
}

/**
 * Whether a server bound to `host` (unset: every interface) can be reached
 * from beyond this computer.
 */
export function bindsBeyondLoopback(host: string | undefined): boolean {
  if (host === undefined || host === "") return true;
  const name = host.toLowerCase();
  return !(LOOPBACK_HOSTS.has(name) || isLoopbackAddress(name));
}

/** The host's base path as an issuer's path: "" for "/", else "/base". */
export function basePathOf(basePath: string): string {
  const joined = posix.join("/", basePath);
  return joined === "/" ? "" : joined.replace(/\/+$/, "");
}

/**
 * Whether a proxy says it forwarded the request (`Forwarded`, any
 * `X-Forwarded-*`). A proxy on this computer (Caddy, frpc: Portle's
 * publishing) connects over loopback, and may name a loopback host, for a
 * caller anywhere on the network.
 */
function forwarded(req: Pick<IncomingMessage, "headers">): boolean {
  return Object.keys(req.headers).some(
    (name) => name === "forwarded" || name.startsWith("x-forwarded-"),
  );
}

/** What the host's name for a request is read from: its headers and socket. */
export type RequestOrigin = Pick<IncomingMessage, "headers"> & {
  /** Absent: a request this host cannot tell came from this computer. */
  socket?: {
    remoteAddress?: string | undefined;
    localPort?: number | undefined;
  };
};

/** Made over loopback and through no proxy: a client on this computer. */
function loopbackRequest(req: RequestOrigin): boolean {
  return isLoopbackAddress(req.socket?.remoteAddress) && !forwarded(req);
}

function encryptedRequest(req: RequestOrigin): boolean {
  return (
    (req.socket as { encrypted?: boolean } | undefined)?.encrypted === true
  );
}

/** The request's `Host` as a URL, when it is one. */
function hostUrlOf(req: RequestOrigin): URL | undefined {
  const host = req.headers.host;
  if (!host) return undefined;
  try {
    return new URL(`http://${host}`);
  } catch {
    return undefined;
  }
}

/**
 * The configured public URL as an issuer starts: its origin as a URL writes
 * it (scheme and host in lower case, the scheme's default port and any user
 * info dropped), then its path without a trailing slash. So a `PUBLIC_URL`
 * written `HTTPS://SB.example.com:443/` names the issuer a client reaches
 * the host at, `https://sb.example.com` (RFC 8414 3.3: Connect compares
 * them).
 */
export function publicIssuerBase(publicOrigin: string): string {
  let url: URL;
  try {
    url = new URL(publicOrigin.trim());
  } catch {
    return publicOrigin.replace(/\/+$/, "");
  }
  if (url.protocol !== "http:" && url.protocol !== "https:") {
    return publicOrigin.replace(/\/+$/, "");
  }
  return `${url.origin}${url.pathname.replace(/\/+$/, "")}`;
}

/**
 * The issuer: the configured public URL plus the base path; without one, the
 * request's own origin, but only for a request made over loopback to a
 * loopback name, and through no proxy (a host on a network names itself by
 * its PUBLIC_URL). Undefined when it cannot be told: {@link noIssuer} says why.
 */
export function issuerOf(
  req: RequestOrigin,
  o: { publicOrigin: string | undefined; basePath: string },
): string | undefined {
  const base = basePathOf(o.basePath);
  if (o.publicOrigin) return `${publicIssuerBase(o.publicOrigin)}${base}`;
  if (!loopbackRequest(req)) return undefined;
  const url = hostUrlOf(req);
  if (!url || !LOOPBACK_HOSTS.has(url.hostname)) return undefined;
  return `${encryptedRequest(req) ? "https" : "http"}://${url.host}${base}`;
}

const LOOPBACK_NAMES = ["localhost", "127.0.0.1", "[::1]"];

/** A host name without its trailing dot (`sb.example.` is `sb.example`), as a bearer names it. */
function withoutTrailingDot(authority: string): string {
  return authority.replace(/\.(?=(:\d+)?$)/, "");
}

/** `host[:port]` as a bearer names it: lower case, the scheme's default port and a trailing dot dropped. */
function authorityOf(scheme: string, host: string): string | undefined {
  try {
    const authority = withoutTrailingDot(
      new URL(`${scheme}://${host}`).host.toLowerCase(),
    );
    return authority === "" ? undefined : authority;
  } catch {
    return undefined;
  }
}

/**
 * The authority (`host[:port]`, lower case, default port dropped) of an
 * origin a host is configured with: a URL, or a bare `host[:port]`, taken as
 * https. Undefined for one that names no host.
 */
export function originAuthority(
  origin: string | undefined,
): string | undefined {
  const value = origin?.trim();
  if (!value) return undefined;
  try {
    const host = withoutTrailingDot(
      new URL(
        value.includes("://") ? value : `https://${value}`,
      ).host.toLowerCase(),
    );
    return host === "" ? undefined : host;
  } catch {
    return undefined;
  }
}

/**
 * The authorities of the host's configured names: PUBLIC_URL's and those of
 * the other names it answers under (PUBLIC_URL_ALIASES).
 */
export function configuredAudiences(o: {
  publicOrigin: string | undefined;
  aliases?: readonly string[];
}): string[] {
  const names = [o.publicOrigin, ...(o.aliases ?? [])].map(originAuthority);
  return [...new Set(names.filter((name) => name !== undefined))];
}

/**
 * The authorities a bearer sent to this host may name (`aud`, F3g), by the
 * rule {@link issuerOf} names the host by: its PUBLIC_URL's, and those of
 * the other names it answers under (`aliases`, PUBLIC_URL_ALIASES); for a
 * request from this computer (loopback, through no proxy) the loopback names
 * at its own port; without PUBLIC_URL, also the request's `Host`, whoever
 * sent it (a loopback one at any port: Connect's dev proxy), and the host a
 * proxy says its client used (`X-Forwarded-Host`, `Forwarded`): a host
 * reached over a network binds bearers to itself only once PUBLIC_URL is
 * set. With it, a loopback name counts at the host's own port only: a
 * service on this computer that relays callers names its own port, and a
 * proxy here that adds no `X-Forwarded-For` makes its callers look local.
 */
export function bearerAudiencesOf(
  req: RequestOrigin,
  o: { publicOrigin: string | undefined; aliases?: readonly string[] },
): Set<string> {
  const audiences = new Set<string>(configuredAudiences(o));
  const add = (authority: string | undefined) => {
    if (authority) audiences.add(authority);
  };
  const host = hostUrlOf(req);
  const anyScheme = (name: string) => {
    add(authorityOf("http", name));
    add(authorityOf("https", name));
  };
  if (loopbackRequest(req)) {
    const scheme = encryptedRequest(req) ? "https" : "http";
    const port = req.socket?.localPort;
    for (const name of LOOPBACK_NAMES) {
      add(authorityOf(scheme, port ? `${name}:${port}` : name));
    }
  }
  if (!o.publicOrigin) {
    if (host) anyScheme(host.host);
    // A proxy in front (Studio's, Connect's dev server) names the host its
    // client used here; without PUBLIC_URL it counts as `Host` does.
    for (const named of forwardedHosts(req)) anyScheme(named);
  }
  return audiences;
}

/**
 * Stops the boot on a `PUBLIC_URL_ALIASES` entry that is not an origin: a
 * wildcard (it would match no bearer), a path, query or fragment, user
 * info, a scheme other than http(s), or one that does not parse. A typo must
 * not silently widen or drop a name. A bare `host[:port]` is taken as https.
 */
export function assertPublicUrlAliases(
  aliases: readonly string[] | undefined,
): void {
  for (const raw of aliases ?? []) {
    const entry = raw.trim();
    const why = aliasProblemOf(entry);
    if (why) {
      throw new Error(
        `PUBLIC_URL_ALIASES: "${entry}" ${why}. List each other name the host answers under as an origin (https://www.example.com) or host[:port], comma-separated.`,
      );
    }
  }
}

function aliasProblemOf(entry: string): string | undefined {
  if (entry === "") return "is empty";
  if (entry.includes("*")) {
    return "is a wildcard, which matches no bearer: a bearer names one host";
  }
  let url: URL;
  try {
    url = new URL(entry.includes("://") ? entry : `https://${entry}`);
  } catch {
    return "does not parse as an origin";
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") {
    return `names the scheme ${url.protocol}, not http or https`;
  }
  if (url.hostname === "") return "names no host";
  if (url.username !== "" || url.password !== "") {
    return "carries user info, which an origin has not";
  }
  if (url.pathname !== "/" || url.search !== "" || url.hash !== "") {
    return "has a path, query or fragment: a bearer names an origin, never a path";
  }
  return undefined;
}

/** The hosts `X-Forwarded-Host` and `Forwarded` name: the first hop's. */
function forwardedHosts(req: RequestOrigin): string[] {
  const hosts: string[] = [];
  const first = (value: string | string[] | undefined) =>
    (Array.isArray(value) ? value[0] : value)?.split(",")[0]?.trim();
  const xfh = first(req.headers["x-forwarded-host"]);
  if (xfh) hosts.push(xfh);
  const forwardedHost = /(?:^|;)\s*host="?([^";,]+)"?/i.exec(
    first(req.headers.forwarded) ?? "",
  )?.[1];
  if (forwardedHost) hosts.push(forwardedHost);
  return hosts;
}

/** What a host without PUBLIC_URL says at boot about the bearers it takes. */
export const AUDIENCE_WITHOUT_PUBLIC_URL =
  "Bearers name the host they are for: without PUBLIC_URL this host takes the name each request gives (its Host header). A host reached over a network should set PUBLIC_URL to the URL its clients use, to make bearers bind to it.";

/**
 * What a host without PUBLIC_URL but with an audience URL (Switchboard's
 * PH_SWITCHBOARD_PUBLIC_URL, `@url`) says at boot: bearers bind to it, and
 * what only PUBLIC_URL turns on stays off.
 */
export const AUDIENCE_URL_WITHOUT_PUBLIC_URL =
  "Bearers and enrolments must name @url (PH_SWITCHBOARD_PUBLIC_URL). PUBLIC_URL is unset, so this host issues host session tokens over loopback only, is no OAuth issuer on a network, hands out webhook URLs on localhost and charges its public routes' limits by socket. Set PUBLIC_URL to the URL its clients use to turn those on.";

/** Why {@link issuerOf} named no issuer for `req`: both name PUBLIC_URL. */
export function noIssuer(req: Pick<IncomingMessage, "headers">): string {
  return forwarded(req)
    ? "This request came through a proxy (Forwarded or X-Forwarded-* headers) and this host has no public URL: set PUBLIC_URL to the URL the proxy serves it at, to issue host session tokens there."
    : "This host has no public URL (PUBLIC_URL): it issues host session tokens over loopback only.";
}

/** `/mcp` as a protected resource (RFC 9728): it is served at the origin's root. */
export function mcpResourceOf(issuer: string): string {
  return `${new URL(issuer).origin}/mcp`;
}

/** Where `/mcp`'s resource metadata is: what its challenges name. */
export function mcpResourceMetadataUrl(issuer: string): string {
  return `${new URL(issuer).origin}/.well-known/oauth-protected-resource/mcp`;
}

/** The OAuth endpoints under an issuer. */
export function oauthEndpoints(issuer: string) {
  return {
    deviceAuthorization: `${issuer}/oauth/device_authorization`,
    token: `${issuer}/oauth/token`,
    revocation: `${issuer}/oauth/revoke`,
    device: `${issuer}/oauth/device`,
    deviceDeny: `${issuer}/oauth/device/deny`,
    deviceRenown: `${issuer}/oauth/device/renown`,
    authorize: `${issuer}/oauth/authorize`,
    authorizeContinue: `${issuer}/oauth/authorize/continue`,
    registration: `${issuer}/oauth/register`,
  };
}

/** RFC 8414's document: the device grant, and the code grant with PKCE and registration. */
export function authorizationServerMetadata(issuer: string) {
  const endpoints = oauthEndpoints(issuer);
  return {
    issuer,
    authorization_endpoint: endpoints.authorize,
    device_authorization_endpoint: endpoints.deviceAuthorization,
    token_endpoint: endpoints.token,
    registration_endpoint: endpoints.registration,
    revocation_endpoint: endpoints.revocation,
    grant_types_supported: [DEVICE_CODE_GRANT, AUTHORIZATION_CODE_GRANT],
    response_types_supported: ["code"],
    code_challenge_methods_supported: ["S256"],
    // RFC 9207: the redirect names the issuer.
    authorization_response_iss_parameter_supported: true,
    token_endpoint_auth_methods_supported: ["none"],
    revocation_endpoint_auth_methods_supported: ["none"],
    scopes_supported: [HOST_SESSION_SCOPE],
  };
}

/** RFC 9728's document for `resource`, protected by tokens of `issuer`. */
export function protectedResourceMetadata(resource: string, issuer: string) {
  return {
    resource,
    authorization_servers: [issuer],
    bearer_methods_supported: ["header"],
    scopes_supported: [HOST_SESSION_SCOPE],
  };
}

/**
 * Mounts both documents at the origin's root, as `/health` is, and with the
 * base path inserted (RFC 8414 3.1, RFC 9728 3.1) when there is one. The root
 * resource document is GraphQL's: the origin's.
 */
export function mountOAuthMetadata(
  adapter: Pick<IHttpAdapter, "mountNodeRoute">,
  o: {
    publicOrigin: string | undefined;
    basePath: string;
    /** `/mcp` is served: its resource document is too. */
    mcp?: boolean;
  },
): { dispose(): void } {
  const base = basePathOf(o.basePath);
  const documents: [string, (issuer: string) => unknown][] = [
    [
      "/.well-known/oauth-authorization-server",
      (issuer) => authorizationServerMetadata(issuer),
    ],
    [
      "/.well-known/oauth-protected-resource",
      (issuer) => protectedResourceMetadata(new URL(issuer).origin, issuer),
    ],
  ];
  if (o.mcp) {
    documents.push([
      "/.well-known/oauth-protected-resource/mcp",
      (issuer) => protectedResourceMetadata(mcpResourceOf(issuer), issuer),
    ]);
  }
  if (base) {
    documents.push(
      [
        `/.well-known/oauth-authorization-server${base}`,
        (issuer) => authorizationServerMetadata(issuer),
      ],
      [
        `/.well-known/oauth-protected-resource${base}`,
        (issuer) => protectedResourceMetadata(issuer, issuer),
      ],
    );
  }
  const handles = documents.map(([path, document]) =>
    adapter.mountNodeRoute("GET", path, (req, res) => {
      const issuer = issuerOf(req, o);
      const [status, body] = issuer
        ? [200, document(issuer)]
        : [404, { error: "not_found", error_description: noIssuer(req) }];
      const text = JSON.stringify(body);
      res.statusCode = status;
      res.setHeader("content-type", "application/json");
      res.setHeader("cache-control", "no-store");
      res.setHeader("content-length", Buffer.byteLength(text));
      res.end(text);
    }),
  );
  return {
    dispose() {
      for (const handle of handles) handle.dispose();
    },
  };
}
