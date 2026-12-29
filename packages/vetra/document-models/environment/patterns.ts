/**
 * Every pattern a name is checked against before it reaches a query, a path
 * or a manifest. Each pattern is anchored at both ends and refuses a trailing
 * line break.
 */

/** An account address as Labs stores it: lower case. */
export const isAddress = (s: string): boolean =>
  /^0x[0-9a-f]{40}(?!\n)$/.test(s);

/** A GitHub repository, `owner/name`. */
export function isRepository(s: string): boolean {
  const m =
    /^([A-Za-z0-9](?:[A-Za-z0-9-]{0,38}))\/([A-Za-z0-9._-]{1,100})(?!\n)$/.exec(
      s,
    );
  return m !== null && m[2] !== "." && m[2] !== "..";
}

/**
 * An app's DID: the did:key its founding key makes at `ph init`, the base58btc
 * multibase form (`did:key:z…`). It never changes, so Labs keys an app on it.
 */
export const isAppDid = (s: string): boolean =>
  /^did:key:z[1-9A-HJ-NP-Za-km-z]{20,200}(?!\n)$/.test(s);

/**
 * A document's id as a reactor makes one: a UUID, or the base64url hash a
 * signed header derives. Only these characters, so an id is safe in a path.
 */
export const isDocumentId = (s: string): boolean =>
  /^[A-Za-z0-9_-]{8,128}(?!\n)$/.test(s);

/** An npm package name, lower case, with or without a scope. */
export const isPackageName = (s: string): boolean =>
  s.length <= 214 &&
  /^(?:@[a-z0-9][a-z0-9._-]*\/)?[a-z0-9][a-z0-9._-]*(?!\n)$/.test(s);

/** A project of the image registry. */
export const isProject = (s: string): boolean =>
  s.length <= 255 && /^[a-z0-9]+(?:[._-][a-z0-9]+)*(?!\n)$/.test(s);

/** An environment's name, as the environment chart accepts it. Its namespace is `env-<name>`. */
export const isEnvironmentName = (s: string): boolean =>
  /^[a-z][a-z0-9-]{1,30}(?!\n)$/.test(s);

/** One DNS label, so that the install's wildcard certificate covers it. */
export const isSubdomain = (s: string): boolean =>
  /^[a-z0-9](?:[a-z0-9-]{0,38}[a-z0-9])?(?!\n)$/.test(s);

/** The subdomains the platform keeps for itself, as the environment chart's `_helpers.tpl` lists them. */
export const RESERVED_SUBDOMAINS: readonly string[] = [
  "cr",
  "registry",
  "grafana",
  "lb",
  "www",
  "labs",
  "argocd",
  "openbao",
  "api",
  "get",
];

/** An address the platform itself answers at. */
export const isReservedSubdomain = (s: string): boolean =>
  RESERVED_SUBDOMAINS.includes(s);

/** A name or subdomain as a preview has it: `<project>-pr-<n>`. Only a pull request's workflow opens one. */
export const isPreviewName = (s: string): boolean => /-pr-\d+(?!\n)$/.test(s);

/** Why a name or subdomain is kept for previews, or null when it is not. */
export function previewNameProblem(
  name: string,
  subdomain: string,
): string | null {
  if (isPreviewName(name))
    return `The name ${name} ends in -pr-<number>, which is kept for the previews of pull requests.`;
  if (isPreviewName(subdomain))
    return `The subdomain ${subdomain} ends in -pr-<number>, which is kept for the previews of pull requests.`;
  return null;
}

/**
 * The setting names an environment's admin may not set, as the environment
 * chart's `_helpers.tpl` lists them: the ones Labs sets itself and the ones
 * Powerhouse reads to decide who gets in.
 */
export const RESERVED_SETTINGS: readonly string[] = [
  "PH_HOST",
  "ADMINS",
  "PUBLIC_URL",
  "PH_SWITCHBOARD_DATABASE_URL",
  "PH_REACTOR_DATABASE_URL",
  "DATABASE_URL",
  "LISTEN_DATABASE_URL",
  "PH_WORKFLOWS_SECRETS_MASTER_KEY",
  "PH_ATTACHMENT_URL_SIGNING_SECRET",
  "ACCESS",
  "ACCESS_GATE_GRACE_MS",
  "REQUIRE_AUTHENTICATED_CALLER_EXEMPT_PATHS",
  "AUTH_ENABLED",
  "PH_HOST_PORT",
  "PH_USER_DATA_DIR",
  "PORT",
  "HOSTNAME",
  "PH_CONNECT_CONFIG_JSON",
];
const RESERVED_PREFIXES = ["VETRA_", "NODE_", "PG", "FILE_"];

/** Why a setting or secret may not have this name, or null when it may. */
export function checkSettingName(name: string): string | null {
  if (!/^[A-Za-z_][A-Za-z0-9_]{0,127}(?!\n)$/.test(name))
    return `The name ${JSON.stringify(name)} must be letters, digits and underscores, and not start with a digit.`;
  if (RESERVED_SETTINGS.includes(name))
    return `${name} is reserved: Vetra Labs sets it, or it decides who may enter the environment.`;
  const prefix = RESERVED_PREFIXES.find((p) => name.startsWith(p));
  if (prefix !== undefined)
    return `${name} is reserved: names starting with ${prefix} belong to the platform.`;
  return null;
}

/** A released version, which is also the tag of its image. */
export const isVersion = (s: string): boolean =>
  s.length <= 100 &&
  /^\d+\.\d+\.\d+(?:-[0-9A-Za-z]+(?:[.-][0-9A-Za-z]+)*)?(?!\n)$/.test(s);

/** A tag a package's versions are published under, such as `latest` or `dev`. */
export const isTag = (s: string): boolean =>
  /^[a-z][a-z0-9._-]{0,63}(?!\n)$/.test(s);

/** The tag of an image, as Docker accepts it, such as a preview's `pr-42-1a2b3c4`. */
export const isImageTag = (s: string): boolean =>
  /^[A-Za-z0-9_][A-Za-z0-9._-]{0,127}(?!\n)$/.test(s);

/** A git commit, written out in full: 40 hex digits. */
export const isCommit = (s: string): boolean => /^[0-9a-f]{40}(?!\n)$/.test(s);

/** A branch, as git allows it, without the parts a path or a shell could read otherwise. */
export const isBranch = (s: string): boolean =>
  s.length <= 255 &&
  /^[A-Za-z0-9_][A-Za-z0-9._/+-]*(?!\n)$/.test(s) &&
  !s.includes("..") &&
  !s.includes("//") &&
  !s.endsWith("/") &&
  !s.endsWith(".lock");

/** The number of a pull request. */
export const isPullRequest = (n: unknown): n is number =>
  typeof n === "number" && Number.isInteger(n) && n >= 1 && n <= 999_999_999;

/** The image tag the workflow pushes for a pull request's commit: `pr-<n>-<first 7 of the commit>`. */
export const previewTag = (pullRequest: number, commit: string): string =>
  `pr-${pullRequest}-${commit.slice(0, 7)}`;

/** A host of a package, such as `cli`. */
export const isHostName = (s: string): boolean =>
  /^[a-z][a-z0-9-]{0,62}(?!\n)$/.test(s);

/** The host of a package that is installed on people's machines: its installers are in the installer registry. */
export const DESKTOP_HOST = "desktop";

/** A host an environment may run: any but the desktop host, which runs on no server. */
export const isEnvironmentHost = (s: string): boolean =>
  isHostName(s) && s !== DESKTOP_HOST;
/** Why the desktop host is refused for an environment. */
export const DESKTOP_IS_NO_ENVIRONMENT =
  "The desktop host is installed on people's machines, not run in an environment. Its installers are on the app's page.";

/** An image reference: registry, path and tag, nothing a shell or a manifest could read otherwise. */
export const isImage = (s: string): boolean =>
  s.length <= 500 &&
  /^[a-z0-9][a-z0-9.-]*(?::\d+)?(?:\/[a-z0-9]+(?:[._-][a-z0-9]+)*)+:[A-Za-z0-9_][A-Za-z0-9._-]{0,127}(?!\n)$/.test(
    s,
  );

/** A dump of this environment's database, as the dump job names it: `<name>/<UTC timestamp>.dump`. */
export const isDumpKey = (name: string, key: string): boolean =>
  isEnvironmentName(name) &&
  key.startsWith(`${name}/`) &&
  /^\d{8}T\d{6}Z\.dump(?!\n)$/.test(key.slice(name.length + 1));

/** The key of a secret delivered as a file. */
export const isFileKey = (s: string): boolean =>
  s !== "." && s !== ".." && /^[A-Za-z0-9._-]{1,100}(?!\n)$/.test(s);

/** Where such a file is mounted: an absolute path, not under the app's data volume. */
export function isMountPath(s: string): boolean {
  if (s.length > 255 || !/^(?:\/[A-Za-z0-9._-]+)+(?!\n)$/.test(s)) return false;
  const parts = s.split("/").slice(1);
  return !parts.includes("..") && !parts.includes(".") && parts[0] !== "data";
}

/**
 * The address of a picture the store shows: `https://` only, with a host and
 * no credentials, no white space, at most 2000 characters. Every other
 * scheme (`http:`, `data:`, `javascript:`) is refused.
 */
export function isPictureUrl(s: string): boolean {
  if (s.length > 2000 || /\s/.test(s) || !s.startsWith("https://"))
    return false;
  try {
    const url = new URL(s);
    return (
      url.protocol === "https:" &&
      url.hostname.length > 0 &&
      url.username === "" &&
      url.password === ""
    );
  } catch {
    return false;
  }
}
