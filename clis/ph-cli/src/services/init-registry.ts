import { sameRenown } from "@powerhousedao/shared/clis/identity";
import {
  DEFAULT_RENOWN_URL,
  LEGACY_RENOWN_URL,
} from "@powerhousedao/shared/constants";
import { discoverSwitchboard } from "@renown/sdk/node";

/**
 * The package registry of the install a Renown names, for `ph init --renown`.
 * An install (Vetra Labs) registers itself in its Renown as an app whose
 * profile links (`service-discovery`) to its discovery file,
 * `/.well-known/powerhouse.json`: `{ packageRegistry, renown: [...], labs }`.
 * A file counts only when it names the same Renown back and is served from
 * its install's own address, as Studio's lookup of Labs reads it. Best
 * effort: a failure is a result with a reason, never a throw.
 */

export type InstallRegistryLookup =
  | {
      kind: "found";
      packageRegistry: string;
      install: string;
      /** The app whose profile's `service-discovery` link named the install. */
      appDid: string;
    }
  | {
      kind: "none";
      reason: "no-install" | "no-registry" | "several" | "unreachable";
      detail?: string;
    };

export interface InstallRegistryDeps {
  fetch?: typeof fetch;
  discover?: typeof discoverSwitchboard;
  /** The whole lookup's budget: every request still open then is aborted. */
  budgetMs?: number;
}

const PUBLIC_RENOWNS = [DEFAULT_RENOWN_URL, LEGACY_RENOWN_URL];
const DISCOVERY_LINK = "service-discovery";
const PAGE_SIZE = 50;
const MAX_PAGES = 10;
const DISCOVER_TIMEOUT_MS = 3000;

const isHttpUrl = (value: unknown): value is string => {
  if (typeof value !== "string") return false;
  try {
    const { protocol } = new URL(value);
    return protocol === "https:" || protocol === "http:";
  } catch {
    return false;
  }
};

const messageOf = (error: unknown) =>
  error instanceof Error ? error.message : String(error);

/** The registry the install `renownUrl` names serves; see {@link InstallRegistryLookup}. */
export async function installRegistryOf(
  renownUrl: string,
  deps: InstallRegistryDeps = {},
): Promise<InstallRegistryLookup> {
  const budgetMs = deps.budgetMs ?? 10_000;
  const budget = new AbortController();
  const timer = setTimeout(
    () => budget.abort(new Error(`no answer within ${budgetMs / 1000} s`)),
    budgetMs,
  );
  try {
    return await lookup(renownUrl, deps, budget.signal, budgetMs);
  } catch (error) {
    return { kind: "none", reason: "unreachable", detail: messageOf(error) };
  } finally {
    clearTimeout(timer);
  }
}

async function lookup(
  renownUrl: string,
  deps: InstallRegistryDeps,
  signal: AbortSignal,
  budgetMs: number,
): Promise<InstallRegistryLookup> {
  const fetchFn = deps.fetch ?? fetch;
  const discover = deps.discover ?? discoverSwitchboard;
  const { endpoint } = await discover({
    baseUrl: renownUrl,
    timeoutMs: Math.min(DISCOVER_TIMEOUT_MS, budgetMs),
  });
  if (!endpoint) {
    return {
      kind: "none",
      reason: "unreachable",
      detail: "its switchboard is not known",
    };
  }
  signal.throwIfAborted();
  const statsUrl = `${new URL(endpoint).origin}/graphql/renown-stats`;
  const links = discoveryLinks(await readProfiles(statsUrl, fetchFn, signal));
  const registries = new Map<string, { install: string; appDid: string }>();
  let installs = 0;
  for (const { url, appDid } of links) {
    const found = await readDiscovery(url, renownUrl, fetchFn, signal);
    if (!found) continue;
    installs++;
    if (found.packageRegistry && !registries.has(found.packageRegistry)) {
      registries.set(found.packageRegistry, { install: found.install, appDid });
    }
  }
  if (registries.size === 1) {
    const [[packageRegistry, { install, appDid }]] = [...registries];
    return { kind: "found", packageRegistry, install, appDid };
  }
  if (registries.size > 1) {
    return {
      kind: "none",
      reason: "several",
      detail: [...registries.keys()].join(", "),
    };
  }
  return { kind: "none", reason: installs > 0 ? "no-registry" : "no-install" };
}

/**
 * The profiles' `service-discovery` link URLs, in order, with the app whose
 * profile holds each; a malformed one is skipped.
 */
function discoveryLinks(
  profiles: unknown[],
): { url: string; appDid: string }[] {
  const links: { url: string; appDid: string }[] = [];
  for (const profile of profiles) {
    const { links: own, appDid } =
      (profile as { links?: unknown; appDid?: unknown } | null) ?? {};
    if (!Array.isArray(own)) continue;
    for (const link of own as ({ id?: unknown; url?: unknown } | null)[]) {
      if (link?.id === DISCOVERY_LINK && typeof link.url === "string") {
        links.push({
          url: link.url,
          appDid: typeof appDid === "string" ? appDid : "an unnamed app",
        });
      }
    }
  }
  return links;
}

/** Every app profile, page by page, up to {@link MAX_PAGES}. */
async function readProfiles(
  statsUrl: string,
  fetchFn: typeof fetch,
  signal: AbortSignal,
): Promise<unknown[]> {
  const query = `query ($limit: Int, $after: String) {
    appProfiles(limit: $limit, after: $after) { items { appDid links { id url } } next }
  }`;
  const profiles: unknown[] = [];
  let after: string | null = null;
  for (let page = 0; page < MAX_PAGES; page++) {
    const res = await fetchFn(statsUrl, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({
        query,
        variables: { limit: PAGE_SIZE, ...(after ? { after } : {}) },
      }),
      signal,
    });
    if (!res.ok) throw new Error(`renown-stats answered ${res.status}`);
    const body = (await res.json()) as {
      data?: {
        appProfiles?: { items?: unknown[] | null; next?: string | null } | null;
      } | null;
      errors?: { message: string }[];
    } | null;
    if (body?.errors?.length) throw new Error(body.errors[0].message);
    const result = body?.data?.appProfiles;
    if (Array.isArray(result?.items)) profiles.push(...result.items);
    after = typeof result?.next === "string" ? result.next : null;
    if (!after) break;
  }
  return profiles;
}

/** The discovery file at `url`, when it names `renownUrl` back and its install is at the link's own address. */
async function readDiscovery(
  url: string,
  renownUrl: string,
  fetchFn: typeof fetch,
  signal: AbortSignal,
): Promise<{ install: string; packageRegistry?: string } | undefined> {
  if (!isHttpUrl(url)) return undefined;
  let doc: {
    labs?: unknown;
    renown?: unknown;
    packageRegistry?: unknown;
  } | null;
  try {
    const res = await fetchFn(url, { credentials: "omit", signal });
    if (!res.ok) return undefined;
    doc = (await res.json()) as typeof doc;
  } catch {
    signal.throwIfAborted();
    return undefined;
  }
  if (!doc || !isHttpUrl(doc.labs) || !Array.isArray(doc.renown)) {
    return undefined;
  }
  const namesBack = doc.renown.some(
    (r) => typeof r === "string" && sameRenown(r, renownUrl),
  );
  if (!namesBack) return undefined;
  if (new URL(doc.labs).origin !== new URL(url).origin) return undefined;
  return {
    install: doc.labs,
    ...(isHttpUrl(doc.packageRegistry)
      ? { packageRegistry: doc.packageRegistry }
      : {}),
  };
}

/**
 * The registry `ph init` writes for a project of `renownUrl`, and what to say
 * of it: the install's when the Renown names exactly one, else none (the
 * default stays) with the reason.
 */
export async function packageRegistryForInit(
  renownUrl: string | undefined,
  deps: InstallRegistryDeps = {},
): Promise<{ packageRegistryUrl?: string; notice?: string }> {
  // On a public Renown anyone with an app writes profile links.
  if (!renownUrl || PUBLIC_RENOWNS.some((url) => sameRenown(url, renownUrl))) {
    return {};
  }
  const found = await installRegistryOf(renownUrl, deps);
  if (found.kind === "found") {
    // Any app registered there can link a discovery file: name the one that did.
    return {
      packageRegistryUrl: found.packageRegistry,
      notice: `This project publishes to ${found.packageRegistry}, the package registry of ${found.install}, which ${renownUrl} names through the service-discovery link of app ${found.appDid}.`,
    };
  }
  switch (found.reason) {
    case "no-install":
      return {};
    case "no-registry":
      return {
        notice: `${renownUrl} names an install without a package registry: this project keeps the default registry.`,
      };
    case "several":
      return {
        notice: `${renownUrl} names several package registries (${found.detail}): this project keeps the default registry. Set packageRegistryUrl in powerhouse.config.json to choose one.`,
      };
    case "unreachable":
      return {
        notice: `Could not ask ${renownUrl} for its install's package registry (${found.detail ?? "no answer"}): this project keeps the default registry. Set packageRegistryUrl in powerhouse.config.json later if it has one.`,
      };
  }
}
