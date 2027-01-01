import type { DbConfig, FileModelSource } from "@powerhousedao/reactor";
import type { ILogger } from "document-model";
import { existsSync, realpathSync } from "node:fs";
import { readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { parseNonNegativeInt } from "./env.mjs";

export type WorkerCountInput = number | "auto";

export type SwitchboardWorkerPoolOptions = {
  numWorkers: number;
  /** Whether numWorkers was given explicitly or sized from the core count. */
  mode: "explicit" | "auto";
  dbPoolSizePerWorker: number;
  acquireTimeoutMs: number;
};

export type SwitchboardWorkerPoolInput = {
  numWorkers?: WorkerCountInput;
  dbPoolSizePerWorker?: number;
  acquireTimeoutMs?: number;
};

const DEFAULT_DB_POOL_SIZE_PER_WORKER = 2;
const DEFAULT_ACQUIRE_TIMEOUT_MS = 5000;

// Host reactor pool. pg-pool's own default is 10, below the bench harness's
// floor of 16 (bench/host/src/main.ts, REACTOR_DB_POOL_SIZE_HOST). Run 8 of
// the sweep found throughput flat from 16 to 96 but per-op index p50
// collapsing 262ms -> 43ms, so this buys latency, not throughput — and only
// up to whatever the connection budget in front of Postgres allows.
const DEFAULT_DB_POOL_SIZE_HOST = 16;

// Auto-sizing: reserve cores for the host event loop (queue, read models,
// HTTP) and cap at the top of the bench sweep envelope, which also bounds
// the worker Postgres-connection budget.
const AUTO_RESERVED_CORES = 2;
const AUTO_WORKER_CAP = 8;

/** Worker count for "auto": always at least 1 — auto sizes the pool, it does not turn worker mode off. */
export function autoWorkerCount(availableCores: number): number {
  return Math.max(
    1,
    Math.min(AUTO_WORKER_CAP, availableCores - AUTO_RESERVED_CORES),
  );
}

/**
 * Effective worker-pool config from programmatic options (which win) and the
 * REACTOR_* env vars; null when disabled (numWorkers 0, the default).
 * `"auto"` sizes the pool from the machine's available cores.
 */
export function resolveWorkerPoolOptions(
  input: SwitchboardWorkerPoolInput | undefined,
  env: NodeJS.ProcessEnv,
  availableCores: number = os.availableParallelism(),
): SwitchboardWorkerPoolOptions | null {
  const requested =
    input?.numWorkers ?? parseWorkerCount(env.REACTOR_WORKERS) ?? 0;
  const mode = requested === "auto" ? "auto" : "explicit";
  const numWorkers =
    requested === "auto" ? autoWorkerCount(availableCores) : requested;
  if (!Number.isInteger(numWorkers) || numWorkers < 0) {
    throw new Error(
      `workerPool.numWorkers must be "auto" or a non-negative integer, got ${numWorkers}`,
    );
  }
  if (numWorkers === 0) {
    return null;
  }
  return {
    numWorkers,
    mode,
    dbPoolSizePerWorker:
      input?.dbPoolSizePerWorker ??
      parseNonNegativeInt(
        env.REACTOR_DB_POOL_SIZE_WORKER,
        "REACTOR_DB_POOL_SIZE_WORKER",
      ) ??
      DEFAULT_DB_POOL_SIZE_PER_WORKER,
    acquireTimeoutMs:
      input?.acquireTimeoutMs ??
      parseNonNegativeInt(
        env.REACTOR_DB_ACQUIRE_TIMEOUT_MS,
        "REACTOR_DB_ACQUIRE_TIMEOUT_MS",
      ) ??
      DEFAULT_ACQUIRE_TIMEOUT_MS,
  };
}

/**
 * Size of the reactor's own (host) Postgres pool. Unlike the worker pool there
 * is no "disabled" state — the host pool is the only Postgres pool in the
 * server path, backing both reactor storage and the read models that reach it
 * via `withSchema` — so 0 is rejected rather than read as "off".
 *
 * The acquire timeout is deliberately not configurable here: the host pool
 * waits indefinitely today, and making it finite converts saturation from a
 * latency problem into a thrown error on the read-model path. That is a
 * behavior change worth making separately, once the retry semantics of a
 * rejected `pool.connect()` inside the read-model coordinator are settled.
 */
export function resolveHostPoolSize(env: NodeJS.ProcessEnv): number {
  const poolSize =
    parseNonNegativeInt(
      env.REACTOR_DB_POOL_SIZE_HOST,
      "REACTOR_DB_POOL_SIZE_HOST",
    ) ?? DEFAULT_DB_POOL_SIZE_HOST;
  if (poolSize < 1) {
    throw new Error(
      "REACTOR_DB_POOL_SIZE_HOST must be at least 1; the host pool cannot be disabled",
    );
  }
  return poolSize;
}

/**
 * DbConfig for each worker's own pool, parsed from a postgres:// URL.
 * Explicit host, database, and user are required — no pg-side defaults.
 */
export function buildWorkerDbConfig(
  postgresUrl: string,
  options: Pick<
    SwitchboardWorkerPoolOptions,
    "dbPoolSizePerWorker" | "acquireTimeoutMs"
  >,
): DbConfig {
  let parsed: URL;
  try {
    parsed = new URL(postgresUrl);
  } catch {
    throw new Error(
      `Worker pool requires a valid postgres:// URL for the reactor database, got "${postgresUrl}"`,
    );
  }
  const database = decodeURIComponent(parsed.pathname.replace(/^\//, ""));
  if (!parsed.hostname || !database) {
    throw new Error(
      `Worker pool requires a postgres URL with a host and database name, got "${postgresUrl}"`,
    );
  }
  if (!parsed.username) {
    throw new Error(
      `Worker pool requires explicit credentials in the postgres URL (workers open their own connections), got "${postgresUrl}"`,
    );
  }
  const sslmode = parsed.searchParams.get("sslmode");
  const ssl =
    parsed.searchParams.get("ssl") === "true" ||
    (sslmode !== null && sslmode !== "disable");
  return {
    host: parsed.hostname,
    port: parsed.port ? Number(parsed.port) : 5432,
    database,
    user: decodeURIComponent(parsed.username),
    password: decodeURIComponent(parsed.password),
    ssl,
    applicationName: "switchboard-worker",
    poolSize: options.dbPoolSizePerWorker,
    connectionTimeoutMillis: options.acquireTimeoutMs,
  };
}

/** Specifiers of the base models switchboard always registers. */
const BASE_MODEL_SPECIFIERS = [
  "document-model",
  "@powerhousedao/shared/document-drive",
  "@powerhousedao/reactor-drive",
  "@powerhousedao/reactor-group/document-models",
];

// As the reactor builder tells a module from the rest of a source's exports.
function isModelModule(value: unknown): boolean {
  const candidate = value as {
    reducer?: unknown;
    documentModel?: { global?: { id?: unknown } };
  } | null;
  return (
    typeof candidate?.reducer === "function" &&
    typeof candidate.documentModel?.global?.id === "string"
  );
}

// Drops sources that fail to import or export no model. For workflow pieces
// only: a missing model means "unavailable to pieces", not a failed boot.
export async function keepImportableSources(
  sources: FileModelSource[],
  logger: ILogger,
): Promise<FileModelSource[]> {
  const kept: FileModelSource[] = [];
  for (const source of sources) {
    try {
      const exports = (await import(
        pathToFileURL(source.filePath).href
      )) as Record<string, unknown>;
      if (Object.values(exports).some(isModelModule)) kept.push(source);
    } catch (error) {
      logger.warn(
        `Worker model sources: "${source.filePath}" does not import, so workflow pieces will not see its models: ${String(error)}`,
      );
    }
  }
  return kept;
}

/**
 * Resolves base models and configured package identifiers to `{ filePath }`
 * sources for the reactor builder. Resolution to absolute paths happens here
 * because workers (and the builder) resolve bare specifiers from the reactor
 * package's own dependency context, which cannot see switchboard or project
 * packages. Unresolvable identifiers are skipped with a warning; the builder
 * fails the boot if a registered model ends up without an importable source.
 */
export async function resolveWorkerModelSources(
  packages: string[],
  logger: ILogger,
  options: {
    /** Cached file for a package not installed locally, e.g. from a registry. */
    resolveRemote?: (identifier: string) => Promise<string | null>;
  } = {},
): Promise<FileModelSource[]> {
  const sources: FileModelSource[] = [];
  for (const identifier of [...BASE_MODEL_SPECIFIERS, ...packages]) {
    const filePath =
      (await resolveModelModuleFile(identifier)) ??
      (await resolveRemoteSafely(identifier, options.resolveRemote, logger));
    if (!filePath) {
      logger.warn(
        `Worker model sources: no importable document-models entry for "${identifier}", skipping`,
      );
      continue;
    }
    const packageName = await sourcePackageName(identifier);
    sources.push({ filePath, ...(packageName && { packageName }) });
  }
  return sources;
}

async function sourcePackageName(
  identifier: string,
): Promise<string | undefined> {
  if (!isFsPath(identifier)) {
    const { packageName } = splitSpecifier(identifier);
    const version = packageName.indexOf("@", 1);
    return version < 0 ? packageName : packageName.slice(0, version);
  }
  try {
    const manifest = JSON.parse(
      await readFile(path.join(identifier, "package.json"), "utf8"),
    ) as { name?: unknown };
    return typeof manifest.name === "string" ? manifest.name : undefined;
  } catch {
    return undefined;
  }
}

async function resolveRemoteSafely(
  identifier: string,
  resolveRemote: ((identifier: string) => Promise<string | null>) | undefined,
  logger: ILogger,
): Promise<string | null> {
  if (!resolveRemote) return null;
  try {
    return await resolveRemote(identifier);
  } catch (error) {
    logger.warn(
      `Worker model sources: could not cache "${identifier}" from the registry: ${String(error)}`,
    );
    return null;
  }
}

/**
 * Absolute file path of a source's models barrel. Mirrors reactor-api's
 * import-resolver: import.meta.resolve, then the project's node_modules via
 * the package.json exports map / dist layout.
 */
async function resolveModelModuleFile(source: string): Promise<string | null> {
  if (isFsPath(source)) {
    return resolveFromPackageDir(source, "./document-models");
  }

  const specifier = BASE_MODEL_SPECIFIERS.includes(source)
    ? source
    : `${source}/document-models`;

  try {
    const resolved = import.meta.resolve(specifier);
    if (resolved.startsWith("file:")) {
      return fileURLToPath(resolved);
    }
  } catch {
    // fall through to node_modules resolution from the project dir
  }

  const { packageName, subpath } = splitSpecifier(specifier);
  const packageDir = path.join(process.cwd(), "node_modules", packageName);
  if (!existsSync(packageDir)) {
    return null;
  }
  let realDir: string;
  try {
    realDir = realpathSync(packageDir);
  } catch {
    return null;
  }
  return resolveFromPackageDir(realDir, subpath);
}

function splitSpecifier(specifier: string): {
  packageName: string;
  subpath: string;
} {
  const parts = specifier.split("/");
  const packageSegments = specifier.startsWith("@") ? 2 : 1;
  const packageName = parts.slice(0, packageSegments).join("/");
  const rest = parts.slice(packageSegments).join("/");
  return { packageName, subpath: rest ? `./${rest}` : "." };
}

/** Exports-map lookup (import condition), then conventional dist paths. */
async function resolveFromPackageDir(
  packageDir: string,
  subpath: string,
): Promise<string | null> {
  const fromManifest = await resolveViaManifest(packageDir, subpath);
  if (fromManifest) {
    return fromManifest;
  }
  const candidates =
    subpath === "."
      ? [path.join(packageDir, "dist", "index.js")]
      : [
          path.join(packageDir, "dist", subpath.slice(2), "index.js"),
          path.join(packageDir, "dist", `${subpath.slice(2)}.js`),
          path.join(packageDir, subpath.slice(2), "index.js"),
        ];
  for (const candidate of candidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

async function resolveViaManifest(
  packageDir: string,
  subpath: string,
): Promise<string | null> {
  let raw: string;
  try {
    raw = await readFile(path.join(packageDir, "package.json"), "utf8");
  } catch {
    return null;
  }
  let manifest: { exports?: unknown; main?: unknown };
  try {
    manifest = JSON.parse(raw) as { exports?: unknown; main?: unknown };
  } catch {
    return null;
  }

  let entry: unknown;
  const exportsField = manifest.exports;
  if (
    exportsField !== null &&
    typeof exportsField === "object" &&
    !Array.isArray(exportsField)
  ) {
    const map = exportsField as Record<string, unknown>;
    const hasSubpathKeys = Object.keys(map).some((key) => key.startsWith("."));
    entry = hasSubpathKeys ? map[subpath] : subpath === "." ? map : undefined;
  } else if (typeof exportsField === "string" && subpath === ".") {
    entry = exportsField;
  }

  let target = pickImportTarget(entry);
  if (!target && subpath === "." && typeof manifest.main === "string") {
    target = manifest.main;
  }
  if (!target) {
    return null;
  }
  const resolved = path.join(packageDir, target);
  return existsSync(resolved) ? resolved : null;
}

function pickImportTarget(entry: unknown): string | null {
  if (typeof entry === "string") {
    return entry;
  }
  if (typeof entry !== "object" || entry === null) {
    return null;
  }
  const conditions = entry as Record<string, unknown>;
  for (const condition of ["import", "node", "default"]) {
    const value = conditions[condition];
    if (typeof value === "string") {
      return value;
    }
  }
  return null;
}

function isFsPath(identifier: string): boolean {
  return (
    path.isAbsolute(identifier) ||
    identifier.startsWith("./") ||
    identifier.startsWith("../")
  );
}

export function parseWorkerCount(
  raw: string | undefined,
): WorkerCountInput | undefined {
  if (raw === undefined || raw.trim() === "") {
    return undefined;
  }
  if (raw.trim().toLowerCase() === "auto") {
    return "auto";
  }
  const value = Number.parseInt(raw, 10);
  if (!Number.isInteger(value) || value < 0 || String(value) !== raw.trim()) {
    throw new Error(
      `REACTOR_WORKERS must be "auto" or a non-negative integer, got "${raw}"`,
    );
  }
  return value;
}
