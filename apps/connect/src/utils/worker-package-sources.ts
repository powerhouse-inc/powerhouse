import type { WorkerPackageSource } from "@powerhousedao/reactor-browser/rpc";
import {
  isWorkerBundleResponse,
  joinBase,
  workerFileUrl,
} from "./reactor-worker-url.js";

/**
 * Where `ph connect build` publishes the prebuilt local-package model bundles
 * and the manifest naming them, next to the worker bundle itself.
 */
export const WORKER_PACKAGES_DIR = "__reactor_worker__/packages/";
export const WORKER_PACKAGES_MANIFEST = `${WORKER_PACKAGES_DIR}manifest.json`;

/**
 * The project's own models entry as the dev server serves it. Vite's
 * transform pipeline absolutizes its chunk imports and rewrites bare
 * specifiers to /node_modules/.vite/deps/ URLs, so the result is directly
 * importable from a worker - the dev server is the bundler.
 */
export const DEV_PROJECT_MODELS_PATH = "document-models/index.ts";
const BUILT_PROJECT_MODELS_PATH = "dist/browser/document-models/index.js";

/** Source name for the project's own package (vetra's local package). */
export const PROJECT_PACKAGE_SOURCE_NAME = "ph:project-package";

type ManifestEntry = { name: string; version?: string; file: string };

async function probeJavaScript(url: URL) {
  try {
    const res = await fetch(url, { method: "HEAD" });
    if (!res.ok && res.status !== 404) return "failed";
    return isWorkerBundleResponse({
      ok: res.ok,
      contentType: res.headers.get("content-type"),
    })
      ? "found"
      : "missing";
  } catch {
    return "failed";
  }
}

async function fetchManifest(baseUrl: string): Promise<ManifestEntry[]> {
  try {
    const res = await fetch(
      workerFileUrl(baseUrl, WORKER_PACKAGES_MANIFEST, window.location.origin),
    );
    if (!res.ok) return [];
    const parsed: unknown = await res.json();
    if (!Array.isArray(parsed)) return [];
    return parsed.filter(
      (entry): entry is ManifestEntry =>
        typeof entry === "object" &&
        entry !== null &&
        typeof (entry as ManifestEntry).name === "string" &&
        typeof (entry as ManifestEntry).file === "string",
    );
  } catch {
    return [];
  }
}

/**
 * The project's models source as served right now, with a cache-busting query
 * so a watch rebuild's re-registration imports the fresh file rather than the
 * worker's cached module. Null when the dev server does not serve one.
 */
export async function resolveDevProjectSource(
  baseUrl: string,
  packageName?: string,
): Promise<WorkerPackageSource | null> {
  // A watch server may still have yesterday's dist. Prefer the entry used
  // by the page and only fall back if the server does not serve source.
  for (const path of [DEV_PROJECT_MODELS_PATH, BUILT_PROJECT_MODELS_PATH]) {
    const url = joinBase(baseUrl, path, window.location.origin);
    const state = await probeJavaScript(url);
    if (state === "failed") return null;
    if (state === "missing") continue;
    url.searchParams.set("t", String(Date.now()));
    return {
      name: PROJECT_PACKAGE_SOURCE_NAME,
      ...(packageName && { packageName }),
      url: url.href,
    };
  }
  return null;
}

/**
 * URL-addressed packages the worker should load: the production manifest's
 * prebuilt bundles when deployed, plus the dev server's live project models
 * when present. Either list may be empty; both empty means this deployment
 * has no local packages (or predates the feature).
 */
export async function resolveLocalPackageSources(
  baseUrl: string,
  packageName?: string,
): Promise<WorkerPackageSource[]> {
  const [manifest, devProject] = await Promise.all([
    fetchManifest(baseUrl),
    resolveDevProjectSource(baseUrl, packageName),
  ]);
  const sources: WorkerPackageSource[] = manifest.map((entry) => ({
    name: entry.name,
    version: entry.version,
    url: workerFileUrl(
      baseUrl,
      `${WORKER_PACKAGES_DIR}${entry.file}`,
      window.location.origin,
    ).href,
  }));
  if (devProject) {
    sources.push(devProject);
  }
  return sources;
}

/** Calls `onChange` only when the local package is replaced (an HMR rebuild), not on every package notification. */
export function subscribeLocalPackageChanges(
  manager: {
    readonly localPackage: unknown;
    subscribe(handler: () => void): () => void;
  },
  onChange: () => void,
): () => void {
  let last = manager.localPackage;
  return manager.subscribe(() => {
    const current = manager.localPackage;
    if (current === last) return;
    last = current;
    onChange();
  });
}
