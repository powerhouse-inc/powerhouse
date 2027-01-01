/**
 * Prebuild the heavy, stable Connect dependencies into a static ESM "vendor"
 * bundle so the dev server never runs (or holds) the dependency optimizer /
 * module graph for them.
 *
 * The reactor-project preview dev-optimizes a large UI graph (Connect itself,
 * design-system, document-engineering, reactor-browser, …) every session —
 * ~1–2 GB resident — even though those libs don't change; only the project's
 * editors do. This module builds them ONCE with `vite build` (in a throwaway
 * subprocess that exits, freeing the build's peak memory): `vite build` handles
 * CSS/asset imports, web workers, and WASM (Connect's in-browser PGlite ships
 * all three), and a multi-entry build with `preserveEntrySignatures: 'strict'`
 * dedupes shared code into shared chunks. Entries for CJS deps re-export the
 * module's named API explicitly (so `import { createRoot }` works); ESM deps
 * use `export *`. The build runs under a dynamic-base placeholder + vendor
 * segment (`connectDynamicBasePlugin`), so emitted asset/chunk URLs
 * (`new URL(…, import.meta.url)` for .wasm/.data/workers) carry the placeholder
 * and resolve at serve time to `<deploy-base>__vendor__/`, while the vendored
 * Connect's `import.meta.env.BASE_URL` resolves to the deploy base.
 *
 * The React family stays EXTERNAL (see `VENDOR_EXTERNAL`); `esmExternalRequirePlugin`
 * owns that externalization and rewrites CJS `require("react")` → import. Vendor
 * chunks keep bare React imports, which the dev import map resolves to Vite's
 * pre-bundled React (`devReactImportmapPlugin`) — one React instance across the
 * vendor, the project's editors, and CDN-loaded editors.
 *
 * `devReactImportmapPlugin` consumes the result: it externalizes these
 * specifiers in the long-lived dev server, points the page import map at the
 * vendor URLs, and serves the bundle. With Connect vendored, the dev server only
 * processes the project's own `main` + local package; HMR for them is unaffected.
 */
import { isRuntimePackage, runtimeDigest } from "./runtime-digest.js";
import { spawn } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { dirname as pathDirname, join, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { DYNAMIC_BASE_PLACEHOLDER } from "./vite-plugins/dynamic-base.js";

export interface VendorPrebuildOptions {
  /** Project root the vendor deps resolve from. */
  dirname: string;
  /** Specifiers to prebuild into the vendor (defaults to the dev set). */
  include?: string[];
  /** Specifiers left external to the build (defaults to the React family). */
  external?: string[];
  /** Directory to hold the static vendor bundle + import map. */
  vendorDir?: string;
  /** Filled with the failure cause when the prebuild returns null. */
  errorRef?: { message?: string };
  /**
   * The APP's base — the same string the app build uses (the dynamic-base
   * placeholder, or a normalized deploy base like "/app/"). The vendor's own
   * build base is this plus the vendor segment, so emitted asset URLs land
   * under <app-base>__vendor__/. Default: the dynamic placeholder (dev
   * behavior; the segment is still appended once by the build worker).
   * Import-map values stay base-relative; the production
   * build strips the leading slash (values then resolve against the page URL
   * under any deploy base), the dev flow prefixes its own base.
   */
  base?: string;
  /** NODE_ENV define for the vendor build (default "development"). */
  nodeEnv?: "development" | "production";
  /** The app's own deps the vendored packages also bundle: vendored as listed,
   * resolved from `from` (projects don't install them). */
  ownDeps?: { specs: string[]; from: string };
}

/**
 * The stable Connect libraries worth prebuilding. The React family is NOT here —
 * it's externalized from the build (see `VENDOR_EXTERNAL`) so the vendor shares
 * the dev server's single React instance via the import map.
 */
export const DEFAULT_VENDOR_INCLUDE = [
  "@powerhousedao/connect",
  "document-model",
  "zod",
  "@powerhousedao/design-system/connect",
  "@powerhousedao/reactor-browser",
  "@powerhousedao/document-engineering",
  "@powerhousedao/connect-core",
  "@tanstack/react-router",
];

/** Never vendored: the route tree is the project's, the config path the app's
 * base, and SSR server-only. */
export const VENDOR_SKIP_SUBPATHS = new Set([
  "@powerhousedao/connect-core/route-tree",
  "@powerhousedao/connect-core/runtime-config",
  "@tanstack/react-router/ssr/client",
  "@tanstack/react-router/ssr/server",
]);

/**
 * React-family specifiers kept external to the vendor build. The vendor's chunks
 * emit bare imports for these; `devReactImportmapPlugin`'s import map resolves
 * them to Vite's pre-bundled React, so there is exactly one React instance.
 */
export const VENDOR_EXTERNAL = [
  "react",
  "react-dom",
  "react-dom/client",
  "react/jsx-runtime",
  "react/jsx-dev-runtime",
  // Dev-server virtual module (bundled local packages). Connect imports it in a
  // try/catch; left external so the build doesn't try to resolve it and the dev
  // server / import map resolves it at runtime.
  "ph-bundled-packages-virtual",
];

export interface PrebuiltVendor {
  vendorDir: string;
  /** import map: bare specifier -> "/__vendor__/<entry>-<hash>.js" (base-relative). */
  imports: Record<string, string>;
  /** Resolved versions of every included + external package. */
  versions: Record<string, string>;
  /** Content-hashed shared-deps module ("/__vendor__/shared-deps-<hash>.js", base-relative). */
  sharedDeps: string;
}

/** URL prefix the vendor bundle is served under by the dev middleware. */
export const VENDOR_URL_PREFIX = "/__vendor__/";

// Vite `base` for the vendor build: dynamic-base placeholder + vendor segment.
// connectDynamicBasePlugin rewrites it so chunk/asset URLs resolve at serve time.
const VENDOR_DYNAMIC_BASE = `${DYNAMIC_BASE_PLACEHOLDER}${VENDOR_URL_PREFIX.replace(/^\/+/, "")}`;

/**
 * Build the prebuilt vendor (once, in a throwaway subprocess) and return its dir
 * + import map. Idempotent: reuses a cached vendor built for the same dep set.
 * Returns null on any failure (caller falls back to a normal dev server).
 */
export async function prebuildConnectVendor(
  options: VendorPrebuildOptions,
): Promise<PrebuiltVendor | null> {
  const include = expandIncludeSubpaths(
    options.dirname,
    options.include ?? DEFAULT_VENDOR_INCLUDE,
  );
  const own = options.ownDeps
    ? resolveOwnDeps(options.ownDeps.from, options.ownDeps.specs)
    : {};
  for (const spec of Object.keys(own)) {
    if (!include.includes(spec)) include.push(spec);
  }
  const external = options.external ?? VENDOR_EXTERNAL;
  const vendorDir =
    options.vendorDir ?? join(options.dirname, "node_modules/.ph-vendor");
  const importMapPath = join(vendorDir, "import-map.json");
  // A version change of any vendored dep must invalidate the cache, so the
  // resolved versions are part of the key (not just the specifier lists).
  // One dist walk per linked package for both the versions and the digest.
  const stamps = new Map<string, string>();
  const { versions, runtime } = resolveDepVersions(
    options.dirname,
    [...include, ...external],
    stamps,
  );
  // An APP base: the build worker appends the vendor segment itself, so the
  // default must not carry it (it would land assets under __vendor__/__vendor__/
  // and set the vendored Connect's BASE_URL to the vendor dir).
  const base = options.base ?? DYNAMIC_BASE_PLACEHOLDER;
  const nodeEnv = options.nodeEnv ?? "development";
  const versionDigest = resolveVersionDigest(versions, own, stamps, {
    base,
    nodeEnv,
    runtime,
  });

  try {
    const hit = readCacheHit(importMapPath, include, external, versionDigest);
    if (hit) return { vendorDir, ...hit };

    // Serialize concurrent builders on a lock dir; a loser waits for the
    // winner's result instead of clobbering the shared output.
    const lockDir = `${vendorDir}.lock`;
    const lock = acquireLock(lockDir);
    if (!lock) {
      const hit = await waitForCacheHit(
        importMapPath,
        include,
        external,
        versionDigest,
        lockDir,
      );
      return hit ? { vendorDir, ...hit } : null;
    }

    try {
      // Recheck under the lock: another builder may have finished while we
      // were acquiring it.
      const raced = readCacheHit(
        importMapPath,
        include,
        external,
        versionDigest,
      );
      if (raced) return { vendorDir, ...raced };

      const result = await buildVendorAtomic(
        options.dirname,
        vendorDir,
        include,
        external,
        versionDigest,
        versions,
        base,
        nodeEnv,
        own,
      );
      return result ? { vendorDir, ...result } : null;
    } finally {
      releaseLock(lock);
    }
  } catch (err) {
    if (options.errorRef)
      options.errorRef.message =
        err instanceof Error ? err.message : String(err);
    return null;
  }
}

interface VendorCacheMeta {
  include?: string[];
  external?: string[];
  versionDigest?: string;
  imports: Record<string, string>;
  versions?: Record<string, string>;
  sharedDeps?: string;
  base?: string;
  nodeEnv?: string;
}

type VendorCacheHit = Omit<PrebuiltVendor, "vendorDir">;

// Return the cached import map + versions iff the specifier sets AND the
// resolved-version digest all match; otherwise null (forces a rebuild).
function readCacheHit(
  importMapPath: string,
  include: string[],
  external: string[],
  versionDigest: string,
): VendorCacheHit | null {
  if (!existsSync(importMapPath)) return null;
  try {
    const cached = JSON.parse(
      readFileSync(importMapPath, "utf8"),
    ) as VendorCacheMeta;
    if (
      sameSet(cached.include, include) &&
      sameSet(cached.external, external) &&
      cached.versionDigest === versionDigest &&
      typeof cached.sharedDeps === "string"
    ) {
      return {
        imports: cached.imports,
        versions: cached.versions ?? {},
        sharedDeps: cached.sharedDeps,
      };
    }
  } catch {
    // partial/corrupt import-map.json → treat as miss
  }
  return null;
}

// Files a vendor bundle never reads; their writes must not force a rebuild.
const NON_RUNTIME_FILE = /\.(map|d\.[cm]?ts|tsbuildinfo)$/;

// A linked (workspace) package keeps its version across rebuilds, so the
// newest mtime in its dist joins the digest; installed packages add nothing.
export function linkedBuildStamp(pkgRoot: string): string {
  if (pkgRoot.split(/[\\/]/).includes("node_modules")) return "";
  let newest = 0;
  try {
    const entries = readdirSync(join(pkgRoot, "dist"), {
      recursive: true,
      withFileTypes: true,
    });
    for (const entry of entries) {
      if (!entry.isFile() || NON_RUNTIME_FILE.test(entry.name)) continue;
      const { mtimeMs } = statSync(join(entry.parentPath, entry.name));
      if (mtimeMs > newest) newest = mtimeMs;
    }
  } catch {
    return "";
  }
  return newest ? `+dist.${Math.trunc(newest)}` : "";
}

function cachedStamp(stamps: Map<string, string>, pkgRoot: string) {
  let stamp = stamps.get(pkgRoot);
  if (stamp === undefined) {
    stamp = linkedBuildStamp(pkgRoot);
    stamps.set(pkgRoot, stamp);
  }
  return stamp;
}

/**
 * Resolve the installed version of each spec's owning package, deduped by
 * package name. Resolution order per spec:
 *   1. the project itself, when it IS the owning package (a self-vendoring
 *      app has no node_modules self-link);
 *   2. the project's own node_modules link (works for pnpm-strict and
 *      hoisted layouts alike, and — unlike `require.resolve` — for
 *      ESM-only packages whose exports map has no CJS condition);
 *   3. Node's own module resolution (covers transitive installs), walking
 *      the entry up to the owning package's package.json.
 * Unresolvable specs contribute a "missing" sentinel, unknown versions
 * "unknown".
 */
function resolveDepVersions(
  dirname: string,
  specs: string[],
  stamps = new Map<string, string>(),
) {
  const req = createRequire(join(dirname, "noop.js"));
  const seen: Record<string, string> = {};
  const runtime = new Map<string, string>();
  let selfMeta: { name?: string; version?: string } | null = null;
  for (const spec of specs) {
    const { pkg } = parsePkg(spec);
    if (pkg in seen) continue;
    if (selfMeta === null) {
      try {
        selfMeta = JSON.parse(
          readFileSync(join(dirname, "package.json"), "utf8"),
        ) as { name?: string; version?: string };
      } catch {
        selfMeta = {};
      }
    }
    let version: string;
    if (
      typeof selfMeta.name === "string" &&
      selfMeta.name === pkg &&
      typeof selfMeta.version === "string"
    ) {
      version = selfMeta.version;
      if (isRuntimePackage(pkg)) runtime.set(pkg, runtimeDigest(dirname));
    } else {
      version = "missing";
      try {
        const pkgRoot = realpathSync(join(dirname, "node_modules", pkg));
        const meta = JSON.parse(
          readFileSync(join(pkgRoot, "package.json"), "utf8"),
        ) as { version?: string };
        version =
          String(meta.version ?? "unknown") + cachedStamp(stamps, pkgRoot);
        if (isRuntimePackage(pkg)) runtime.set(pkg, runtimeDigest(pkgRoot));
      } catch {
        try {
          const entry = req.resolve(spec);
          // Walk up to the owning package root (entry is usually a few
          // levels below it, e.g. dist/zod.js or
          // .pnpm/<pkg>@<v>/node_modules/<pkg>/…).
          let dir = pathDirname(entry);
          for (let depth = 0; depth < 8; depth++) {
            if (existsSync(join(dir, "package.json"))) {
              const meta = JSON.parse(
                readFileSync(join(dir, "package.json"), "utf8"),
              ) as { version?: string };
              version = String(meta.version ?? "unknown");
              if (isRuntimePackage(pkg)) runtime.set(pkg, runtimeDigest(dir));
              break;
            }
            const parent = pathDirname(dir);
            if (parent === dir) break;
            dir = parent;
          }
        } catch {
          // leave sentinel
        }
      }
    }
    seen[pkg] = version;
  }
  return { versions: seen, runtime };
}

// Hash the resolved version of each spec's owning package (from its installed
// package.json). A bump or branch checkout that changes any version yields a
// different digest, invalidating the cache. Unresolvable specs contribute a
// sentinel so they don't silently collide.
export function resolveVersionDigest(
  versions: Record<string, string>,
  own: Record<string, string>,
  stamps: Map<string, string>,
  build: {
    base: string;
    nodeEnv: string;
    runtime?: ReadonlyMap<string, string>;
  },
): string {
  const h = createHash("sha256");
  // The base is baked into emitted asset/preload URLs, NODE_ENV into the code.
  h.update(`base:${build.base}\nnodeEnv:${build.nodeEnv}\n`);
  // Fold in the build worker so a logic/build-option change busts stale bundles,
  // not just a dep version bump.
  const workerHash = createHash("sha256")
    .update(VENDOR_BUILD_WORKER)
    .digest("hex");
  h.update(`worker:${workerHash}\n`);
  for (const pkg of Object.keys(versions).sort()) {
    const source = build.runtime?.get(pkg);
    if (source) h.update("runtime:" + source + "\n");
    h.update(`${pkg}@${versions[pkg]}\n`);
  }
  // Own deps resolve outside the project; their real path carries the version.
  for (const spec of Object.keys(own).sort()) {
    const stamp = cachedStamp(stamps, ownPackageRoot(own[spec]));
    h.update(`own:${spec}=${own[spec]}${stamp}\n`);
  }
  return h.digest("hex").slice(0, 16);
}

function sameSet(a: string[] | undefined, b: string[]): boolean {
  if (!a || a.length !== b.length) return false;
  const s = new Set(a);
  return b.every((x) => s.has(x));
}

// Exclusive lock via mkdir (atomic on POSIX). The holder heartbeats an owner
// file so a live (slow) build keeps it fresh; a crashed builder lets it go stale.
export const LOCK_STALE_MS = 5 * 60_000;
const LOCK_HEARTBEAT_MS = 60_000;

export interface VendorLock {
  dir: string;
  token: string;
  timer: ReturnType<typeof setInterval>;
}

const ownerFile = (lockDir: string): string => join(lockDir, "owner");

// Stale iff the owner file hasn't been heartbeated within LOCK_STALE_MS. A
// missing owner file means a builder mid-acquire — treat as fresh, don't steal.
function lockIsStale(lockDir: string): boolean {
  try {
    return Date.now() - statSync(ownerFile(lockDir)).mtimeMs > LOCK_STALE_MS;
  } catch {
    return false;
  }
}

export function acquireLock(lockDir: string): VendorLock | null {
  let made = false;
  try {
    mkdirSync(lockDir);
    made = true;
  } catch {
    if (lockIsStale(lockDir)) {
      try {
        rmSync(lockDir, { recursive: true, force: true });
        mkdirSync(lockDir);
        made = true;
      } catch {
        // lost the reclaim race to another builder
      }
    }
  }
  if (!made) return null;
  const token = `${process.pid}-${randomUUID()}`;
  writeFileSync(ownerFile(lockDir), token);
  // Refresh mtime while we still own it; stop if a stale-reclaim handed it off.
  const timer = setInterval(() => {
    try {
      if (readFileSync(ownerFile(lockDir), "utf8") === token) {
        writeFileSync(ownerFile(lockDir), token);
      } else {
        clearInterval(timer);
      }
    } catch {
      clearInterval(timer);
    }
  }, LOCK_HEARTBEAT_MS);
  timer.unref();
  return { dir: lockDir, token, timer };
}

// Remove only if we still own it — a stale-reclaim may have handed the lock to
// another builder, whose dir we must not delete.
export function releaseLock(lock: VendorLock): void {
  clearInterval(lock.timer);
  try {
    if (readFileSync(ownerFile(lock.dir), "utf8") === lock.token) {
      rmSync(lock.dir, { recursive: true, force: true });
    }
  } catch {
    // owner file gone/unreadable — leave it for the stale path
  }
}

// Loser path: poll for the winner to publish a matching import-map.json, until
// the lock is released or a timeout elapses.
async function waitForCacheHit(
  importMapPath: string,
  include: string[],
  external: string[],
  versionDigest: string,
  lockDir: string,
): Promise<VendorCacheHit | null> {
  const deadline = Date.now() + LOCK_STALE_MS;
  while (Date.now() < deadline) {
    const hit = readCacheHit(importMapPath, include, external, versionDigest);
    if (hit) return hit;
    if (!existsSync(lockDir)) {
      // winner finished (or gave up); one last read
      return readCacheHit(importMapPath, include, external, versionDigest);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return null;
}

// Resolve an exports entry to the file it loads under browser/import
// conditions, or null if none (e.g. document-model's node-only `./node`). Used
// to skip node-only and CSS/JSON subpaths the browser-targeted build can't take.
function importTarget(value: unknown): string | null {
  if (typeof value === "string") return value;
  if (!value || typeof value !== "object") return null;
  const o = value as Record<string, unknown>;
  for (const c of ["browser", "import", "module", "default"]) {
    if (c in o) {
      const t = importTarget(o[c]);
      if (t) return t;
    }
  }
  return null;
}

/** The package root at or above `from` that Node would load `pkg` from, or null. */
export function findPackageRoot(from: string, pkg: string): string | null {
  let dir = from;
  for (;;) {
    const candidate = join(dir, "node_modules", pkg);
    if (existsSync(join(candidate, "package.json"))) {
      return realpathSync(candidate);
    }
    const parent = pathDirname(dir);
    if (parent === dir) return null;
    dir = parent;
  }
}

// Roots of the dependency-free own deps: a group also takes in its modules'
// dependencies, so only these can get one chunk without absorbing others.
// Forward slashes, as the build's module ids have them on every platform.
export function ownRoots(own: Record<string, string>): string[] {
  const roots = new Set<string>();
  for (const file of Object.values(own)) {
    const root = ownPackageRoot(file);
    try {
      const meta = JSON.parse(
        readFileSync(join(root, "package.json"), "utf8"),
      ) as {
        dependencies?: Record<string, string>;
      };
      if (Object.keys(meta.dependencies ?? {}).length === 0)
        roots.add((root + sep).split(sep).join("/"));
    } catch {
      // no readable package.json: no group
    }
  }
  return [...roots];
}

function ownPackageRoot(file: string): string {
  let dir = pathDirname(file);
  for (;;) {
    try {
      const meta = JSON.parse(
        readFileSync(join(dir, "package.json"), "utf8"),
      ) as { name?: string };
      if (meta.name) return dir;
    } catch {
      // no package.json here
    }
    const parent = pathDirname(dir);
    if (parent === dir) return dir;
    dir = parent;
  }
}

/** Each spec's browser/import entry file when resolved from `from`; unresolvable specs are left out. */
export function resolveOwnDeps(
  from: string,
  specs: string[],
): Record<string, string> {
  const out: Record<string, string> = {};
  for (const spec of specs) {
    const { pkg, sub } = parsePkg(spec);
    const root = findPackageRoot(from, pkg);
    if (!root) continue;
    try {
      const meta = JSON.parse(
        readFileSync(join(root, "package.json"), "utf8"),
      ) as { exports?: unknown; module?: string; main?: string };
      const key = sub ? `./${sub}` : ".";
      let target: string | null = null;
      if (meta.exports && typeof meta.exports === "object") {
        const exp = meta.exports as Record<string, unknown>;
        const keyed = Object.keys(exp).some((k) => k.startsWith("."));
        target = keyed
          ? key in exp
            ? importTarget(exp[key])
            : null
          : sub
            ? null
            : importTarget(exp);
      } else if (typeof meta.exports === "string") {
        target = sub ? null : meta.exports;
      } else if (!sub) {
        target = meta.module ?? meta.main ?? null;
      }
      if (!target || /\.(css|json|scss)$/.test(target)) continue;
      const file = join(root, target);
      if (existsSync(file)) out[spec] = realpathSync(file);
    } catch {
      // unreadable package.json: leave the spec out
    }
  }
  return out;
}

function parsePkg(spec: string): { pkg: string; sub: string } {
  if (spec.startsWith("@")) {
    const parts = spec.split("/");
    return { pkg: parts.slice(0, 2).join("/"), sub: parts.slice(2).join("/") };
  }
  const i = spec.indexOf("/");
  return i === -1
    ? { pkg: spec, sub: "" }
    : { pkg: spec.slice(0, i), sub: spec.slice(i + 1) };
}

/**
 * Connect imports the heavy libs by subpath too (e.g.
 * `@powerhousedao/design-system/connect/toast`, `zod/v4/core`). Those bare
 * imports need their own import-map entry, so expand each listed spec to its
 * package's concrete (non-wildcard, JS) subpath exports that share the spec's
 * prefix. Unresolvable / CSS / JSON targets are skipped.
 *
 * A spec whose package isn't installed in `dirname` is dropped entirely
 * rather than kept for the worker: the worker cannot build an entry for a
 * missing package (its `await import` and the vite resolution both fail),
 * and a bare re-export entry would fail the whole vendor build. The
 * importer of a missing shared dep simply bundles its own copy.
 */
function expandIncludeSubpaths(dirname: string, include: string[]): string[] {
  const out = new Set<string>();
  for (const spec of include) {
    const { pkg, sub } = parsePkg(spec);
    let exp: unknown;
    let pkgRoot: string;
    try {
      pkgRoot = realpathSync(join(dirname, "node_modules", pkg));
      const pkgJson = JSON.parse(
        readFileSync(join(pkgRoot, "package.json"), "utf8"),
      ) as { exports?: unknown };
      exp = pkgJson.exports;
    } catch {
      continue;
    }
    out.add(sub ? spec : pkg);
    if (!exp || typeof exp !== "object") continue;
    const expMap = exp as Record<string, unknown>;
    const prefixKey = sub ? `./${sub}` : ".";
    for (const key of Object.keys(expMap)) {
      if (key.includes("*") || key === "./package.json") continue;
      if (/\.(css|json|scss)$/.test(key)) continue;
      const matches =
        prefixKey === "."
          ? key === "." || key.startsWith("./")
          : key === prefixKey || key.startsWith(`${prefixKey}/`);
      if (!matches) continue;
      const target = importTarget(expMap[key]);
      if (!target || /\.(css|json|scss)$/.test(target)) continue;
      // Skip subpaths whose target file isn't shipped (e.g. a `./test` export
      // pointing at unbuilt dist) — they'd fail the build.
      if (!existsSync(join(pkgRoot, target))) continue;
      const expanded = key === "." ? pkg : pkg + key.slice(1);
      if (!VENDOR_SKIP_SUBPATHS.has(expanded)) out.add(expanded);
    }
  }
  return [...out];
}

/**
 * The published specifiers whose entry file the vendor build never emitted.
 * URLs are base-less (`/__vendor__/x.js`) and resolve inside `vendorDir`.
 */
export function missingVendorEntries(
  vendorDir: string,
  imports: Record<string, string>,
): { spec: string; url: string }[] {
  const prefix = VENDOR_URL_PREFIX;
  return Object.entries(imports)
    .filter(([, url]) => {
      const rel = url.startsWith(prefix) ? url.slice(prefix.length) : url;
      return !existsSync(join(vendorDir, rel));
    })
    .map(([spec, url]) => ({ spec, url }));
}

/**
 * Rebase the vendor's base-less entry URLs (`/__vendor__/x.js`) onto the
 * deploy base, so a consumer that resolves them against the page origin lands
 * under that base rather than the server root. A dynamic-base build keeps its
 * placeholder, which the runtime substitutes.
 *
 * `base` is the app base from `prebuildConnectVendor` callers; a base that
 * already carries the vendor segment has it dropped first so it is never
 * doubled.
 */
export function withVendorBase(
  imports: Record<string, string>,
  base: string,
): Record<string, string> {
  const segment = VENDOR_URL_PREFIX.replace(/^\/+/, "");
  const appBase = base.endsWith(segment)
    ? base.slice(0, base.length - segment.length)
    : base;
  return Object.fromEntries(
    Object.entries(imports).map(([spec, url]) => [
      spec,
      `${appBase}/${url}`
        .replace(/([^:])\/{2,}/g, "$1/")
        .replace(/^\/{2,}/, "/"),
    ]),
  );
}

/**
 * Build the vendor into a unique temp dir, then atomically swap it into place,
 * so a concurrent reader never sees a partial bundle or import-map.json. Runs
 * the build in a throwaway subprocess (its peak memory is reclaimed on exit);
 * the parent augments the import map with the version digest + the version
 * table, writes the runtime shared-deps module, and does the swap.
 * Returns the published import map + versions, or null on failure.
 */
async function buildVendorAtomic(
  dirname: string,
  vendorDir: string,
  include: string[],
  external: string[],
  versionDigest: string,
  versions: Record<string, string>,
  base: string,
  nodeEnv: "development" | "production",
  own: Record<string, string> = {},
): Promise<VendorCacheHit | null> {
  const parent = pathDirname(vendorDir);
  mkdirSync(parent, { recursive: true });
  const tmpDir = mkdtempSync(join(parent, ".ph-vendor.tmp-"));
  try {
    const { ok, stderr } = await runBuildWorker(
      dirname,
      tmpDir,
      include,
      external,
      base,
      nodeEnv,
      own,
    );
    const tmpMap = join(tmpDir, "import-map.json");
    if (!ok || !existsSync(tmpMap)) {
      const detail = stderr.trim();
      throw new Error(
        `vendor build failed${detail ? `:\n${detail}` : " (no output captured)"}`,
      );
    }
    // Stamp the version digest + version table into the published metadata so
    // the cache check can detect a dep bump and cache hits restore versions.
    const meta = JSON.parse(readFileSync(tmpMap, "utf8")) as VendorCacheMeta;
    // Every published specifier must have a file behind it. An entry the map
    // claims but the build never emitted becomes a bare import the app
    // externalizes onto a URL that 404s — and since a SPA answers an unknown
    // path with index.html, the browser reports only an opaque MIME-type
    // error. Fail the build here, where the missing entries can be named.
    const unbacked = missingVendorEntries(tmpDir, meta.imports);
    if (unbacked.length > 0) {
      throw new Error(
        `vendor build published ${unbacked.length} import-map ` +
          `${unbacked.length === 1 ? "entry" : "entries"} with no file behind ` +
          `${unbacked.length === 1 ? "it" : "them"}:\n` +
          unbacked.map((e) => `  ${e.spec} -> ${e.url}`).join("\n"),
      );
    }
    meta.versionDigest = versionDigest;
    meta.versions = versions;
    meta.base = base;
    meta.nodeEnv = nodeEnv;

    // The runtime data module: a real .js (not .json) so the Workbox precache
    // glob picks it up and the main thread can dynamic-import it without
    // import attributes.
    //
    // Its URLs carry the build's base (import-map.json stays base-less
    // because the dev plugin applies the base itself). The worker resolves
    // these against the page origin, so a base-less path would point at
    // /__vendor__/ on a subpath deploy and 404.
    const sharedDepsSource =
      `export const imports = ${JSON.stringify(
        withVendorBase(meta.imports, base),
      )};\n` + `export const versions = ${JSON.stringify(versions)};\n`;
    // Connect loads the hashed copy; the stable name is for other readers.
    const sharedDepsFile = `shared-deps-${createHash("sha256")
      .update(sharedDepsSource)
      .digest("hex")
      .slice(0, 12)}.js`;
    writeFileSync(join(tmpDir, sharedDepsFile), sharedDepsSource);
    writeFileSync(join(tmpDir, "shared-deps.js"), sharedDepsSource);
    meta.sharedDeps = VENDOR_URL_PREFIX + sharedDepsFile;
    writeFileSync(tmpMap, JSON.stringify(meta, null, 2));

    // Swap: move any existing dir aside, rename temp into place, drop the old.
    const oldDir = `${vendorDir}.old-${process.pid}-${Date.now()}`;
    if (existsSync(vendorDir)) renameSync(vendorDir, oldDir);
    renameSync(tmpDir, vendorDir);
    // mkdtemp creates the staging dir 0700, and the rename carries that mode
    // onto the published vendor. The build and the server are not always the
    // same user — in a container image the build runs as root and nginx as
    // `nginx` — and a directory nobody else can traverse makes every vendor
    // URL unreadable. A SPA then answers each one with index.html, so the
    // browser reports an opaque MIME-type error and the whole shared-dep
    // mechanism is silently inert. Publish it as readable as the rest of the
    // build output.
    chmodSync(vendorDir, 0o755);
    rmSync(oldDir, { recursive: true, force: true });
    return { imports: meta.imports, versions, sharedDeps: meta.sharedDeps };
  } catch (err) {
    rmSync(tmpDir, { recursive: true, force: true });
    throw err;
  }
}

// The worker imports connectDynamicBasePlugin from this module's own loadable
// form. In the published/built bundle that is import.meta.url itself; when
// running from source (vitest), node cannot load the .ts graph, so fall back
// to the package's built entry (dist/index.mjs).
function resolveSelfModulePath(): string {
  const selfPath = fileURLToPath(import.meta.url);
  if (!selfPath.endsWith(".ts")) return selfPath;
  let dir = pathDirname(selfPath);
  for (let depth = 0; depth < 4; depth++) {
    const candidate = join(dir, "dist", "index.mjs");
    if (existsSync(candidate)) return candidate;
    const parent = pathDirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  throw new Error(
    "vendor build needs the built builder-tools bundle (dist/index.mjs); build the package first",
  );
}

/**
 * Spawn a throwaway worker that generates one entry per specifier (CJS deps get
 * explicit named re-exports, ESM deps `export *`), `vite build`s them into the
 * given out dir, and writes the import map. Captures stdout/stderr so a failure
 * is debuggable; the normal path stays quiet.
 */
function runBuildWorker(
  dirname: string,
  outDir: string,
  include: string[],
  external: string[],
  base: string,
  nodeEnv: "development" | "production",
  own: Record<string, string> = {},
): Promise<{ ok: boolean; stderr: string }> {
  const workerPath = join(outDir, "build-worker.mjs");
  writeFileSync(workerPath, VENDOR_BUILD_WORKER);
  // A path the worker (raw node) can import to get connectDynamicBasePlugin:
  // the built bundle itself, or the built package entry when this module is
  // being run from source (vitest).
  const selfModulePath = resolveSelfModulePath();
  return new Promise((resolve) => {
    const child = spawn(
      process.execPath,
      [
        workerPath,
        dirname,
        outDir,
        JSON.stringify(include),
        VENDOR_URL_PREFIX,
        JSON.stringify(external),
        VENDOR_DYNAMIC_BASE,
        selfModulePath,
        base,
        nodeEnv,
        JSON.stringify({ files: own, roots: ownRoots(own) }),
      ],
      { cwd: dirname, stdio: ["ignore", "pipe", "pipe"] },
    );
    let stderr = "";
    child.stdout.on("data", (d) => {
      stderr += String(d);
    });
    child.stderr.on("data", (d) => {
      stderr += String(d);
    });
    child.on("exit", (code) => resolve({ ok: code === 0, stderr }));
    child.on("error", (e) => resolve({ ok: false, stderr: String(e) }));
  });
}

/**
 * The vendor build worker, written to disk and run as a subprocess. Loads
 * `vite` from the project and `connectDynamicBasePlugin` from builder-tools' own
 * built bundle (selfModulePath). argv: dirname, vendorDir, includeJSON,
 * urlPrefix, externalJSON, dynamicBase, selfModulePath, base (app base),
 * nodeEnv.
 */
const VENDOR_BUILD_WORKER = `
import { createRequire } from 'node:module';
import { mkdirSync, writeFileSync, rmSync } from 'node:fs';
import { join, isAbsolute } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
const [dirname, vendorDir, includeJSON, urlPrefix, externalJSON, dynamicBase, selfModulePath, baseArg, nodeEnvArg, ownJSON] = process.argv.slice(2);
// ownDeps: spec -> absolute entry file, plus each one's package root.
const { files: own = {}, roots: ownRootList = [] } = JSON.parse(ownJSON || '{}');
// One chunk per own-dep package: split between an entry and a shared chunk, a
// barrel can re-export from the entry and run before the classes it extends.
// Module ids have forward slashes on every platform; so do the roots.
const ownGroups = ownRootList.map((root, i) => ({ name: 'own-' + i, test: (id) => id.split('\\\\').join('/').startsWith(root) }));
// Trailing argv are optional (older callers): base defaults to the dynamic
// placeholder behavior, nodeEnv to development. baseArg is the APP base —
// the same string the app build uses; the build base appends the vendor
// segment so emitted asset URLs land under <app-base>__vendor__/.
const segment = urlPrefix.replace(/^\\/+/, '');
const base = baseArg ? baseArg + segment : dynamicBase;
const nodeEnv = nodeEnvArg ?? 'development';
const include = JSON.parse(includeJSON);
const external = JSON.parse(externalJSON ?? '[]');
const externalSet = new Set(external);
const reqProj = createRequire(join(dirname, 'noop.js'));
// pathToFileURL: require.resolve returns an absolute path, and on Windows
// import('D:\\...') parses "D:" as a URL scheme (ERR_UNSUPPORTED_ESM_URL_SCHEME).
const { build, esmExternalRequirePlugin } = await import(pathToFileURL(reqProj.resolve('vite')).href);
// Load the dynamic-base plugin from builder-tools' own built bundle (passed as
// an absolute path) — it isn't resolvable as a bare specifier from the worker.
const { connectDynamicBasePlugin, DYNAMIC_BASE_PLACEHOLDER } = await import(pathToFileURL(selfModulePath));
const srcDir = join(vendorDir, '.entries');
mkdirSync(srcDir, { recursive: true });
const entryName = (spec) => spec.replace(/[^\\w]+/g, '_');
const RESERVED = new Set('enum void null function in instanceof typeof new delete do if else return switch case break continue for while this true false class const let var default export import extends super with yield debugger finally throw try catch await implements interface package private protected public static eval arguments'.split(' '));
const input = {};
for (const spec of include) {
  const name = entryName(spec);
  const from = own[spec] ?? spec;
  let src;
  try {
    // Import the bare spec (not reqProj.resolve(spec)) so Node picks the same
    // import/browser-condition module the build resolves — resolving first can
    // pick a CJS sibling whose default-export shape differs from the ESM build.
    const ns = await import(own[spec] ? pathToFileURL(own[spec]).href : spec);
    // Only fall back to re-exporting from default when the module exposes NO
    // top-level named exports (a true CJS-interop module). If it does (e.g. zod
    // exposes \`z\`), \`export *\` captures them; destructuring default would miss
    // top-level names that aren't keys of the default object.
    const named = Object.keys(ns).filter((k) => k !== 'default');
    const cjs = named.length === 0 && ns.default && typeof ns.default === 'object';
    // A strict entry keeps every export, and zod's \`locales\` (also reachable via \`z\`) pins
    // ~50 locales; publish them without it. zod/locales stays its own entry.
    const zodNs = (spec === 'zod' || spec.startsWith('zod/')) && !spec.includes('locales') && named.includes('locales');
    if (zodNs) {
      const keep = named.filter((k) => k !== 'locales' && k !== 'z' && /^[A-Za-z_$][\\w$]*$/.test(k));
      // \`core\` is zod/v4/core's namespace, which exports locales too: rebuild it without them.
      const coreKeys = keep.includes('core') ? Object.keys(await import('zod/v4/core')).filter((k) => k !== 'locales' && k !== 'default') : [];
      const reexport = keep.filter((k) => !(k === 'core' && coreKeys.length));
      src = 'export { ' + reexport.join(', ') + ' } from ' + JSON.stringify(from) + ';\\n'
        + 'import { ' + reexport.map((k) => k + ' as __z_' + k).join(', ') + ' } from ' + JSON.stringify(from) + ';\\n';
      if (coreKeys.length) {
        src += 'import { ' + coreKeys.map((k) => k + ' as __c_' + k).join(', ') + ' } from "zod/v4/core";\\n'
          + 'const __z_core = Object.freeze({ ' + coreKeys.map((k) => JSON.stringify(k) + ': __c_' + k).join(', ') + ' });\\n'
          + 'export { __z_core as core };\\n';
      }
      src += 'const z = Object.freeze({ ' + keep.map((k) => JSON.stringify(k) + ': __z_' + k).join(', ') + ' });\\n'
        + (named.includes('z') ? 'export { z };\\n' : '')
        + (('default' in ns) && ns.default === ns.z ? 'export { z as default };\\n' : '');
    } else if (cjs) {
      const names = Object.keys(ns.default).filter((k) => k !== 'default' && k !== '__esModule' && /^[A-Za-z_$][\\w$]*$/.test(k));
      const plain = names.filter((n) => !RESERVED.has(n));
      const reserved = names.filter((n) => RESERVED.has(n));
      src = 'import d from ' + JSON.stringify(from) + ';\\nexport default d;\\n'
        + (plain.length ? 'export const { ' + plain.join(', ') + ' } = d;\\n' : '');
      // reserved words are invalid as const-binding names but valid as export
      // aliases (export { x as enum }).
      reserved.forEach((n, i) => {
        src += 'const __r' + i + ' = d[' + JSON.stringify(n) + '];\\nexport { __r' + i + ' as ' + n + ' };\\n';
      });
    } else {
      src = 'export * from ' + JSON.stringify(from) + ';\\n'
        + (('default' in ns) ? 'export { default } from ' + JSON.stringify(from) + ';\\n' : '');
    }
  } catch {
    src = 'export * from ' + JSON.stringify(from) + ';\\n';
  }
  const file = join(srcDir, name + '.js');
  writeFileSync(file, src);
  input[name] = file;
}
// Prefer the bundler's browser-condition-aware resolution; fall back to resolving
// from the worker (real install path) only for Rolldown's realpath-anchoring bug.
const phResolveCache = new Map();
const phVendorResolve = {
  name: 'ph-vendor-resolve', enforce: 'pre',
  async resolveId(source, importer, options) {
    if (externalSet.has(source)) return null;
    if (source[0] === '\\0' || source[0] === '.' || isAbsolute(source)) return null;
    if (source.startsWith('node:') || source.startsWith('data:')) return null;
    let viaBundler = null;
    try { viaBundler = await this.resolve(source, importer, { ...options, skipSelf: true }); } catch {}
    if (viaBundler) return viaBundler;
    if (phResolveCache.has(source)) return phResolveCache.get(source);
    let resolved = null;
    try { resolved = fileURLToPath(import.meta.resolve(source)); } catch {}
    phResolveCache.set(source, resolved);
    return resolved;
  },
};
const result = await build({
  root: dirname, configFile: false, logLevel: 'error',
  // Caller-provided build base (or the dynamic placeholder default):
  // connectDynamicBasePlugin rewrites emitted chunk/asset URLs to resolve
  // against the deploy base at serve time.
  base,
  define: {
    'process.env.NODE_ENV': JSON.stringify(nodeEnv),
    // BASE_URL resolves to the deploy base (not the vendor prefix) so vendored
    // Connect's router basename + BASE_URL-relative fetches use the right path.
    // The app base when provided (concrete or placeholder), the placeholder
    // otherwise (dev flow — rewritten at serve time by the dynamic-base plugin).
    'import.meta.env.BASE_URL': JSON.stringify(baseArg ?? DYNAMIC_BASE_PLACEHOLDER),
  },
  // phVendorResolve (pre) resolves bares from the worker; esmExternalRequirePlugin owns
  // react/virtual externalization; connectDynamicBasePlugin (post) rewrites the placeholder base.
  plugins: [phVendorResolve, esmExternalRequirePlugin({ external }), connectDynamicBasePlugin()],
  // pglite ships web workers as ES-module chunks. workerStripPrefix is the vendor
  // segment so the worker recovers the deploy base, not the vendor prefix.
  worker: { format: 'es', plugins: () => [connectDynamicBasePlugin({ forWorker: true, workerStripPrefix: urlPrefix.replace(/^\\/+/, '') })] },
  build: {
    // Production ships this to every visitor, so minify it like the app's own
    // chunks; dev keeps readable output and the faster build.
    outDir: vendorDir, emptyOutDir: false, minify: nodeEnv === 'production', target: 'esnext', cssCodeSplit: true,
    rollupOptions: {
      input, preserveEntrySignatures: 'strict',
      // Content-hashed entry names: each build's import map points at new URLs.
      output: { format: 'es', entryFileNames: '[name]-[hash].js', chunkFileNames: 'chunks/[name]-[hash].js', assetFileNames: 'assets/[name]-[hash][extname]', ...(ownGroups.length ? { codeSplitting: { groups: ownGroups } } : {}) },
    },
  },
});
rmSync(srcDir, { recursive: true, force: true });
const emitted = {};
for (const out of Array.isArray(result) ? result : [result]) {
  for (const chunk of out?.output ?? []) {
    if (chunk.type === 'chunk' && chunk.isEntry) emitted[chunk.name] = chunk.fileName;
  }
}
const imports = {};
// An entry the build never emitted keeps its unhashed name; the caller reports it as missing.
for (const spec of include) imports[spec] = urlPrefix + (emitted[entryName(spec)] ?? entryName(spec) + '.js');
writeFileSync(join(vendorDir, 'import-map.json'), JSON.stringify({ include, external, imports }, null, 2));
`;
