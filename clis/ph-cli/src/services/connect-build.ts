import {
  DEFAULT_VENDOR_INCLUDE,
  DYNAMIC_BASE_PLACEHOLDER,
  directoryContentDigest,
  findPackageRoot,
  getConnectBaseViteConfig,
  missingVendorEntries,
  prebuildConnectVendor,
  ownProjectPackage,
  prebuildReactorWorker,
  prebuildWorkerPackages,
  resolveReactorWorkerSource,
  type PrebuiltReactorWorker,
  type PrebuiltVendor,
} from "@powerhousedao/builder-tools";
import { getConfig } from "@powerhousedao/shared/clis";
import type { PHConnectRuntimeConfig } from "@powerhousedao/shared/clis";
import {
  deepMerge,
  normalizeBasePath,
  SHARED_DEP_SPECIFIERS,
  SHARED_SUBPATHS,
} from "@powerhousedao/shared/connect";
import { existsSync, mkdirSync, readdirSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import type { InlineConfig } from "vite";
import { build, mergeConfig } from "vite";
import type { ConnectBuildArgs } from "../types.js";
import { buildCliConnectOverride } from "../utils/cli-connect-override.js";
import {
  isPrecompressEnabled,
  precompressAssets,
} from "../utils/precompress.js";
import { runBuild } from "./build.js";
import { UNSAFE_BUILD_WARNING } from "./package-build/steps/typecheck.js";

export async function runConnectBuild(
  args: ConnectBuildArgs,
  callerOverride?: PHConnectRuntimeConfig,
  { routes }: { routes?: string | false } = {},
) {
  const { outDir, debug, dynamicBase, favicon, ignoreTypeErrors } = args;

  const mode = "production";
  const dirname = process.cwd();

  // Build has no read mode; a bare positional `<key>` is a user error. The
  // 2-positional `<key> <value>` form is handled inside buildCliConnectOverride
  // so it layers on top of --json + flags like any other override input.
  if (args.keyPositional !== undefined && args.valuePositional === undefined) {
    throw new Error(
      "ph connect build: positional override requires both <key> and <value> (e.g. `ph connect build connect.renown.url https://renown.staging`). To read a value, use `ph connect config <key>`.",
    );
  }

  // Fail fast if any package marked as provider: "local" is missing from
  // node_modules — the Vite plugin that bundles them needs them on disk.
  assertLocalPackagesInstalled(dirname);

  // Build the CLI override layers (--json + individual flags + positional)
  // once here so a bad payload fails before we waste a build.
  // `--packages-registry` lands at the top-level `packageRegistryUrl`
  // (mirrors source-config shape); every other flag feeds the connect-block
  // precedence ladder.
  const cli = buildCliConnectOverride(args);
  const { packageRegistryUrl } = cli;
  // A runner's host config sits under the CLI's flags.
  const connectOverride = callerOverride
    ? deepMerge(callerOverride, cli.connectOverride ?? {})
    : cli.connectOverride;

  const packageBuild = await runBuild({
    outDir: "dist",
    debug,
    // Local packages built for Connect share deps with the app vendor, same
    // as a plain `ph build`.
    noSharedDeps: false,
    ignoreTypeErrors,
    release: false,
  });

  // Production shared-dependency vendor: prebuilt into <outDir>/__vendor__
  // before the app build. On by default; PH_CONNECT_VENDOR=0|false disables
  // it. A failed prebuild fails the build — production must not ship import
  // map entries pointing at a vendor that was never built (the dev server
  // keeps its own soft fallback in the dev plugin).
  const outDirAbs = resolve(dirname, outDir);
  let vendor: PrebuiltVendor | null = null;
  // The deploy base the vendor's import-map addresses are written against.
  // Only meaningful when the vendor is built; "/" is the inert default.
  let appBase = "/";
  // The prebuild out dirs' parent must exist before the prebuilds: their
  // build locks are siblings of the out dirs, and the package build
  // (runBuild) writes to a different out dir, so nothing else creates it yet.
  mkdirSync(outDirAbs, { recursive: true });
  if (isVendorEnabled()) {
    const errorRef: { message?: string } = {};
    // The same base string the app build uses below: the dynamic-base
    // placeholder, or the normalized deploy base (CLI override wins over the
    // source config). The vendor worker appends its own segment.
    const phConfig = getConfig(join(dirname, "powerhouse.config.json"));
    const connectBasePath =
      connectOverride?.app?.basePath ?? phConfig.connect?.app?.basePath;
    appBase = dynamicBase
      ? DYNAMIC_BASE_PLACEHOLDER
      : connectBasePath
        ? normalizeBasePath(connectBasePath)
        : "/";
    vendor = await prebuildConnectVendor({
      dirname,
      include: productionVendorInclude(),
      vendorDir: join(outDirAbs, "__vendor__"),
      base: appBase,
      nodeEnv: "production",
      errorRef,
      ...connectOwnVendorDeps(dirname),
    });
    if (!vendor) {
      console.error(
        `ph connect build: the shared-dependency vendor failed to build${
          errorRef.message ? `:\n${errorRef.message}` : ""
        }`,
      );
      throw new Error("shared-dependency vendor prebuild failed");
    }
  }

  // Reactor SharedWorker bundle: the dist worker is a library artifact whose
  // bare imports no worker can resolve (import maps do not apply to workers),
  // so the deployable form is prebuilt here. With a vendor, its shared deps
  // are externalized onto ../__vendor__/ so page and worker share one cache
  // entry per dep; without one it is fully self-contained.
  const reactorWorker = await prebuildReactorWorkerBundle(
    dirname,
    outDirAbs,
    vendor,
    connectOverride,
  );

  // Local project models the worker cannot get from the registry, built into
  // the worker bundle's own directory so they share its vendor.
  if (reactorWorker) {
    await prebuildLocalWorkerPackages(
      dirname,
      outDirAbs,
      vendor,
      reactorWorker.vendorImports,
    );
  }

  const keepDirs = [
    ...(vendor ? ["__vendor__"] : []),
    ...(reactorWorker ? ["__reactor_worker__"] : []),
  ];
  // Stale top-level output goes, the prebuilt dirs stay: the app build below
  // runs with emptyOutDir: false and must not wipe them.
  if (keepDirs.length > 0) {
    cleanDistExcept(outDirAbs, keepDirs);
  }

  const baseConfig = getConnectBaseViteConfig({
    mode,
    dirname,
    cliConnectOverride: connectOverride,
    cliPackageRegistryUrl: packageRegistryUrl,
    dynamicBase,
    favicon,
    routes,
    // Vendor import-map entries are relative (leading slash stripped) so
    // they resolve against the page URL under any deploy base — root or
    // subpath, dynamic or concrete.
    vendor: vendor
      ? {
          imports: vendorImportMapEntries(vendor.imports, appBase),
          versions: vendor.versions,
          sharedDeps: vendorImportMapEntries(
            { sharedDeps: vendor.sharedDeps },
            appBase,
          ).sharedDeps,
        }
      : undefined,
    reactorWorkerVersion: reactorWorker
      ? directoryContentDigest(join(outDirAbs, "__reactor_worker__"))
      : undefined,
  });

  const buildConfig: InlineConfig = {
    build: {
      outDir,
      // The vendor / worker dirs were prebuilt into the out dir above; the
      // build must not empty them.
      ...(keepDirs.length > 0 ? { emptyOutDir: false } : {}),
    },
  };

  const config = mergeConfig(baseConfig, buildConfig);

  await build(config);

  // Last word on the shipped artifact: every specifier the page's import map
  // publishes must have a file next to it. The prebuild verifies its own
  // output, but it can return a cache hit it never rebuilt, and both the
  // stale-output clean and the app build run afterwards. An entry with no
  // file behind it ships as a URL that 404s, and a SPA answers that with
  // index.html — so the browser reports only an opaque MIME-type error with
  // no filename. Fail here instead, naming the entries.
  if (vendor) {
    const unbacked = missingVendorEntries(
      join(outDirAbs, "__vendor__"),
      vendor.imports,
    );
    if (unbacked.length > 0) {
      throw new Error(
        `ph connect build: the shared-dependency vendor is missing ` +
          `${unbacked.length} of the ${Object.keys(vendor.imports).length} ` +
          `entries its import map publishes:\n` +
          unbacked.map((e) => `  ${e.spec} -> ${e.url}`).join("\n"),
      );
    }
  }

  // Runs after the PWA plugin, so the siblings never enter the precache list.
  if (isPrecompressEnabled()) {
    const r = await precompressAssets(outDirAbs);
    console.log(
      `ph connect build: precompressed ${r.files} wasm/data files ` +
        `(${r.written} .gz written, ${(r.outputBytes / 1e6).toFixed(1)} MB) in ${(r.ms / 1000).toFixed(1)}s`,
    );
  }
  // The package build warned before vite's output; say it again where a
  // finished build leaves the screen.
  if (!packageBuild.typesOk) console.warn(`\n${UNSAFE_BUILD_WARNING}`);
}

/**
 * The specifier set the production vendor bundles: the dev-proven heavy set
 * ∪ the package-shared set — everything the app and loaded packages
 * externalize onto the vendor.
 *
 * Two specifiers are deliberately dropped:
 *
 * - `@powerhousedao/connect`. It is in DEFAULT_VENDOR_INCLUDE because the dev
 *   server vendors the app to keep rebuilds cheap, but in a production build
 *   the app *is* Connect: `SHARED_DEP_SPECIFIERS` omits it, so the app build
 *   never externalizes it and nothing would ever resolve its import-map
 *   entry. Vendoring it is not merely dead weight — bundling Connect's dist
 *   for the browser pulls in its node-only `@powerhousedao/config/node`
 *   import, and so `read-pkg` -> `unicorn-magic`, whose browser entry has no
 *   `toPath`. That fails the vendor build, and a failed prebuild fails
 *   `ph connect build`.
 * - the bare `@powerhousedao/shared` root, whose barrel likewise reaches
 *   node-only modules. Its browser-safe subpaths (SHARED_SUBPATHS) are
 *   listed instead; a package importing the bare root bundles its own copy.
 */
export function productionVendorInclude(): string[] {
  return [
    ...new Set([
      ...DEFAULT_VENDOR_INCLUDE.filter((s) => s !== "@powerhousedao/connect"),
      ...SHARED_DEP_SPECIFIERS.filter((s) => s !== "@powerhousedao/shared"),
      ...SHARED_SUBPATHS.map((s) => `@powerhousedao/shared/${s}`),
      // Connect imports these roots too; unvendored, the app re-bundles their shared chunks.
      "@powerhousedao/design-system",
      "@powerhousedao/reactor",
    ]),
  ];
}

/** Connect's own deps that vendored packages also bundle; projects don't install them. */
export const CONNECT_OWN_VENDOR_DEPS = [
  "kysely",
  "tailwind-merge",
  "@renown/sdk",
  "@renown/sdk/crypto",
  "@renown/sdk/trust",
  "@powerhousedao/reactor-attachments/client",
  // One core and router for Connect and packages; the route tree, config and
  // embedded subpaths stay with the app.
  "@powerhousedao/connect-core",
  "@powerhousedao/connect-core/router",
  "@powerhousedao/connect-core/plugins",
  "@powerhousedao/connect-core/runtime",
  "@powerhousedao/connect-core/views",
  "@tanstack/react-router",
];

export function connectOwnVendorDeps(dirname: string): {
  ownDeps?: { specs: string[]; from: string };
} {
  const from = findPackageRoot(dirname, "@powerhousedao/connect");
  return from ? { ownDeps: { specs: CONNECT_OWN_VENDOR_DEPS, from } } : {};
}

/**
 * Turn the vendor's base-less URLs (`/__vendor__/x.js`) into the addresses
 * the page's import map ships, by prefixing the deploy base.
 *
 * An import map *address* must be a URL or begin with `/`, `./` or `../`;
 * anything else is a bare specifier, which the browser rejects — it drops the
 * entry, resolves the specifier to null, and every shared import then fails
 * with "blocked by a null value". So the base is applied rather than the
 * leading slash stripped: a root-relative address is both valid and correct
 * under a subpath deploy, and a dynamic-base build keeps its placeholder for
 * the serving proxy to substitute (the dynamic-base plugin leaves HTML
 * tokens alone by design).
 */
export function vendorImportMapEntries(
  imports: Record<string, string>,
  appBase: string,
): Record<string, string> {
  return Object.fromEntries(
    Object.entries(imports).map(([spec, url]) => [
      spec,
      `${appBase}/${url}`.replace(/\/{2,}/g, "/"),
    ]),
  );
}

/**
 * The production vendor prebuild runs on every `ph connect build` unless
 * disabled with PH_CONNECT_VENDOR=0 or false.
 */
export function isVendorEnabled(env: NodeJS.ProcessEnv = process.env): boolean {
  const raw = env.PH_CONNECT_VENDOR ?? "1";
  return raw !== "0" && raw !== "false";
}

/**
 * The reactor worker bundle prebuild runs on every `ph connect build` unless
 * disabled with PH_CONNECT_REACTOR_WORKER=0 or false. It is built even when
 * `connect.instance.reactorWorker` is off, because the `?reactorWorker=true`
 * runtime override can enable the feature on a flag-off deployment.
 */
export function isReactorWorkerBundleEnabled(
  env: NodeJS.ProcessEnv = process.env,
): boolean {
  const raw = env.PH_CONNECT_REACTOR_WORKER ?? "1";
  return raw !== "0" && raw !== "false";
}

/**
 * Prebuild the reactor SharedWorker bundle into `<dist>/__reactor_worker__`.
 * Returns null when the prebuild is disabled, the installed Connect ships no
 * worker entry, or the build fails. A failure only fails `ph connect build`
 * when the project explicitly enables `connect.instance.reactorWorker` —
 * otherwise the feature degrades to unavailable and the build goes on.
 */
async function prebuildReactorWorkerBundle(
  dirname: string,
  outDirAbs: string,
  vendor: PrebuiltVendor | null,
  connectOverride: PHConnectRuntimeConfig | undefined,
): Promise<PrebuiltReactorWorker | null> {
  if (!isReactorWorkerBundleEnabled()) return null;
  if (!resolveReactorWorkerSource(dirname)) return null;

  const errorRef: { message?: string } = {};
  const bundle = await prebuildReactorWorker({
    dirname,
    outDir: join(outDirAbs, "__reactor_worker__"),
    vendor: vendor
      ? { imports: vendor.imports, dir: join(outDirAbs, "__vendor__") }
      : undefined,
    nodeEnv: "production",
    errorRef,
  });
  if (bundle) return bundle;

  const message = `ph connect build: the reactor worker bundle failed to build${
    errorRef.message ? `:\n${errorRef.message}` : ""
  }`;
  const phConfig = getConfig(join(dirname, "powerhouse.config.json"));
  const required =
    connectOverride?.instance?.reactorWorker ??
    phConfig.connect?.instance?.reactorWorker ??
    false;
  if (required) {
    throw new Error(message);
  }
  console.warn(
    `${message}\nThe reactorWorker feature will be unavailable in this build.`,
  );
  return null;
}

/**
 * Build the project's `provider: "local"` packages into worker-loadable model
 * bundles beside the worker. A failure is a warning, not a build failure: the
 * worker still runs, and documents of registry types still work - only the
 * project's own types would be unavailable in worker mode.
 */
async function prebuildLocalWorkerPackages(
  dirname: string,
  outDirAbs: string,
  vendor: PrebuiltVendor | null,
  safeVendorImports: Record<string, string>,
): Promise<void> {
  const config = getConfig(join(dirname, "powerhouse.config.json"));
  const configured = (config.packages ?? [])
    .filter((p) => p.provider === "local")
    .map((p) => p.packageName);
  // The project itself is a local package in all but name: a vetra project
  // declares no entry for itself, and its models are the ones the worker
  // cannot otherwise get.
  const own = ownProjectPackage(dirname);
  const localPackages = [...new Set([...configured, ...(own ? [own] : [])])];

  const errorRef: { message?: string } = {};
  const built = await prebuildWorkerPackages({
    dirname,
    packages: localPackages,
    outDir: join(outDirAbs, "__reactor_worker__", "packages"),
    vendor: vendor
      ? { imports: vendor.imports, dir: join(outDirAbs, "__vendor__") }
      : undefined,
    safeVendorImports,
    nodeEnv: "production",
    errorRef,
  });
  if (!built) {
    console.warn(
      `ph connect build: the reactor worker's local package bundles failed to build${
        errorRef.message ? `:\n${errorRef.message}` : ""
      }\nDocuments of this project's own types will not load in worker mode.`,
    );
  }
}

/**
 * Remove every top-level entry of `dist` except the kept names. Used between
 * the vendor prebuild and the app build so stale app output goes but the
 * just-built vendor stays (the build then runs with emptyOutDir: false).
 * Returns the number of entries removed.
 */
export function cleanDistExcept(dist: string, keep: string[] = []): number {
  if (!existsSync(dist)) return 0;
  let removed = 0;
  for (const entry of readdirSync(dist)) {
    if (keep.includes(entry)) continue;
    rmSync(join(dist, entry), { recursive: true, force: true });
    removed += 1;
  }
  return removed;
}

function assertLocalPackagesInstalled(projectPath: string) {
  const config = getConfig(join(projectPath, "powerhouse.config.json"));
  const localPackages = (config.packages ?? []).filter(
    (p) => p.provider === "local",
  );
  if (localPackages.length === 0) return;

  const missing = localPackages.filter(
    (p) =>
      !existsSync(
        join(projectPath, "node_modules", p.packageName, "package.json"),
      ),
  );
  if (missing.length === 0) return;

  const names = missing.map((p) => p.packageName);
  throw new Error(
    `ph connect build requires these packages to be installed in node_modules (they are declared with provider: "local" in powerhouse.config.json):\n` +
      names.map((n) => `  - ${n}`).join("\n") +
      `\n\nInstall them with:\n  ph install --local ${names.join(" ")}`,
  );
}
