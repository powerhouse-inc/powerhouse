import type { ProcessorFactoryBuilder } from "../types.js";
import type { SubgraphClass } from "../graphql/types.js";
import type {
  DocumentModelModule,
  UpgradeManifest,
} from "@powerhousedao/shared/document-model";
import { childLogger } from "document-model";
import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { resolveLinkedPackage } from "./import-resolver.js";

// Define the expected module export structures
type DocumentModelsExport = Record<string, DocumentModelModule>;
type SubgraphsExport = Record<string, Record<string, SubgraphClass>>;
type ProcessorsExport = {
  processorFactory?: ProcessorFactoryBuilder;
  processorFactoryLegacy?: ProcessorFactoryBuilder;
};

const _logger = childLogger(["reactor-api", "packages/util"]);

// Error code for a package module that exists and failed to load; already logged.
export const PACKAGE_MODULE_FAILED = "ERR_PACKAGE_MODULE_FAILED";

export const installPackages = (packages: string[]): Promise<void> => {
  for (const packageName of packages) {
    execSync(`ph install ${packageName}`);
  }
  return Promise.resolve();
};

export const readManifest = () => {
  const manifest = execSync(`ph manifest`).toString();
  return manifest;
};

/**
 * Tries to import document models from a package. This function cannot throw.
 */
export async function loadDocumentModels(
  packageName: string,
): Promise<DocumentModelsExport | null> {
  return loadDependency(packageName, "document-models");
}

/**
 * Tries to import subgraphs from a package. This function cannot throw.
 */
export async function loadSubgraphs(
  packageName: string,
): Promise<SubgraphsExport | null> {
  return loadDependency(packageName, "subgraphs");
}

/** The header every failed load of a package entry logs, whatever the kind. */
export function failedLoadHeader(kind: string): string {
  return `Failed to load ${kind} from @pkg:`;
}

export async function loadScalars(
  packageName: string,
): Promise<Record<string, unknown>> {
  return loadDependency(packageName, "scalars");
}

/**
 * Tries to import processors from a package. This function cannot throw.
 */
export async function loadProcessors(
  packageName: string,
): Promise<ProcessorsExport | null> {
  return loadDependency(packageName, "processors");
}

/**
 * Generic dependency loader - tries to import a dependency from a package. This function cannot throw.
 * Returns null if the dependency cannot be loaded.
 */
async function loadDependency<T = unknown>(
  packageName: string,
  subPath: string,
): Promise<T> {
  // A local package is identified by an absolute path, which has to become a
  // file:// URL: the ESM loader reads the drive letter in a Windows path as a
  // URL scheme.
  const fullPath = path.isAbsolute(packageName)
    ? pathToFileURL(path.join(packageName, subPath)).href
    : `${packageName}/${subPath}`;

  // Try the standard import first
  try {
    // vite does not support this, but that's okay as we have provided the
    // vite-loader for this purpose

    const module = (await import(/* @vite-ignore */ fullPath)) as T;
    return module;
  } catch (e) {
    // Handle module not found errors with fallback resolution.
    // ERR_UNSUPPORTED_ESM_URL_SCHEME joins the list because a directory
    // specifier that is a plain path fails with it on Windows where POSIX
    // reports ERR_UNSUPPORTED_DIR_IMPORT.
    if (
      e instanceof Error &&
      "code" in e &&
      (e.code === "ERR_MODULE_NOT_FOUND" ||
        e.code === "ERR_UNSUPPORTED_DIR_IMPORT" ||
        e.code === "ERR_UNSUPPORTED_ESM_URL_SCHEME")
    ) {
      const result = await resolveLinkedPackage<T>(packageName, subPath);
      if (result) return result;
    }
    throw e;
  }
}

/**
 * The subgraphs a package's `powerhouse.manifest.json` declares, when the
 * manifest is reachable — which it is for a package identified by an
 * absolute path (how every local project reaches the loaders). Lets the
 * package manager warn when a manifest promises subgraphs and the loaders
 * deliver none, instead of failing silently. For a bare package name the
 * manifest would have to be resolved through the module system; until a
 * caller needs that, a bare name answers [] rather than guessing.
 */
export function manifestDeclaredSubgraphs(identifier: string): string[] {
  if (!path.isAbsolute(identifier)) return [];
  try {
    const raw = readFileSync(
      path.join(identifier, "powerhouse.manifest.json"),
      "utf-8",
    );
    const manifest = JSON.parse(raw) as { subgraphs?: unknown };
    if (!Array.isArray(manifest.subgraphs)) return [];
    return manifest.subgraphs
      .map((subgraph: unknown) => {
        if (typeof subgraph !== "object" || subgraph === null) {
          return undefined;
        }
        const { id, name } = subgraph as { id?: unknown; name?: unknown };
        return id ?? name;
      })
      .filter(
        (value): value is string =>
          typeof value === "string" && value.length > 0,
      );
  } catch {
    // No manifest, or an unreadable one: nothing was promised, so nothing
    // to warn about.
    return [];
  }
}

function isUpgradeManifest(
  value: unknown,
): value is UpgradeManifest<readonly number[]> {
  return (
    typeof value === "object" &&
    value !== null &&
    "documentType" in value &&
    "supportedVersions" in value &&
    "upgrades" in value
  );
}

/**
 * Collects upgrade manifests from a package's document-models namespace.
 * Handles both the aggregate `upgradeManifests` array export and individual
 * manifest exports; dedupes by documentType.
 */
export function extractUpgradeManifests(
  namespace: Record<string, unknown>,
): UpgradeManifest<readonly number[]>[] {
  const manifests = new Map<string, UpgradeManifest<readonly number[]>>();
  const add = (value: unknown) => {
    if (isUpgradeManifest(value)) {
      manifests.set(value.documentType, value);
    }
  };
  for (const value of Object.values(namespace)) {
    if (Array.isArray(value)) {
      value.forEach(add);
    } else {
      add(value);
    }
  }
  return Array.from(manifests.values());
}

/** Calls superseded before the timer fires settle with the run that follows. */
export function debounce<R>(func: () => Promise<R>, delay = 250) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let waiting: {
    resolve: (value: R) => void;
    reject: (error: unknown) => void;
  }[] = [];

  const run = async () => {
    timer = undefined;
    const callers = waiting;
    waiting = [];
    try {
      const value = await func();
      callers.forEach((caller) => caller.resolve(value));
    } catch (error) {
      callers.forEach((caller) => caller.reject(error));
    }
  };

  const schedule = (immediate = false): Promise<R> => {
    clearTimeout(timer);
    return new Promise<R>((resolve, reject) => {
      waiting.push({ resolve, reject });
      if (immediate) {
        void run();
      } else {
        timer = setTimeout(() => void run(), delay);
      }
    });
  };

  return Object.assign(schedule, {
    cancel(value: R) {
      clearTimeout(timer);
      timer = undefined;
      const callers = waiting;
      waiting = [];
      for (const caller of callers) caller.resolve(value);
    },
  });
}

export function isSubpath(parent: string, dir: string) {
  const relative = path.relative(parent, dir);
  return relative && !relative.startsWith("..") && !path.isAbsolute(relative);
}
