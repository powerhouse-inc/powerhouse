import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  normalizePluginEntries,
  type PluginEntryData,
} from "@powerhousedao/host-core";
import { loadedByName, modulesLoad, piecesLoad } from "./bundle-backend.js";

/**
 * P6.3 — stage the shippable STACK into the shell project: everything the
 * installed app needs to run `ph run desktop` with no environment at all
 * (D6.c). The shell's resources map `../dist-stack` → `stack`, and its
 * uniform-runners mode falls back to `resources/stack` when the env pair is
 * absent. Layout:
 *
 *   dist-stack/
 *     hosts/                     the project's host files
 *     agents/                    when present
 *     powerhouse.config.json
 *     package.json               minimal, names the project
 *     dist/                      the package's build (ph build)
 *     .ph/connect-build/dist/    the BUILT Connect (ph run connect build)
 *     node_modules/              vendored @powerhousedao/ph-run (hoisted,
 *                                real files — computed-specifier imports and
 *                                PGlite wasm forbid bundling)
 */
const CONNECT_BUILD_DIR = path.join(".ph", "connect-build", "dist");
const BROWSER_ONLY_IN_DIST = [
  "__react__",
  "__reactor_worker__",
  "__vendor__",
  "assets",
  "browser",
];

/** The package a module specifier belongs to. */
function packageOf(specifier: string): string {
  const parts = specifier.split("/");
  return parts.slice(0, specifier.startsWith("@") ? 2 : 1).join("/");
}

/** The packages to ship for a host's plugins. One that doesn't resolve is a
 * browser built-in of Connect's, already in the built app, and resolves no
 * better in the stack (host-core's plugins-resolve). */
export function pluginPackagesOf(
  entries: readonly PluginEntryData[],
  where: string,
  resolves: (specifier: string) => boolean,
): string[] {
  return normalizePluginEntries(entries, where)
    .filter((entry) => entry.enabled && !entry.module.startsWith("."))
    .filter((entry) => resolves(entry.module))
    .map((entry) => packageOf(entry.module));
}

/** Where a stack keeps the OAuth clients its config names. */
const OAUTH_CLIENTS_DIR = "oauth";
/** Where a stack keeps the AI demo key its config names. */
const AI_DIR = "ai";

interface StagedConfig {
  ai?: { demoKeyFile?: string };
  workflows?: {
    oauthApps?: { id?: string; clients?: { desktop?: string; web?: string } }[];
  };
}

/**
 * The project's config, with its OAuth clients made the app's own. They sit
 * outside the project, so a packaged app would find nothing at those paths. A
 * desktop client ships with the app: it can't keep its secret, so sign-ins
 * always use PKCE. A web client belongs to a server and never leaves the machine.
 */
function stageConfig(
  projectRoot: string,
  stackDir: string,
  log: (message: string) => void,
): void {
  const source = path.join(projectRoot, "powerhouse.config.json");
  if (!fs.existsSync(source)) return;
  const config = JSON.parse(fs.readFileSync(source, "utf8")) as StagedConfig;
  // Whoever has the installer can read this. Without the file it ships no key,
  // and the app offers none.
  if (config.ai?.demoKeyFile) {
    const from = path.resolve(projectRoot, config.ai.demoKeyFile);
    delete config.ai.demoKeyFile;
    if (fs.existsSync(from)) {
      const file = path.basename(from);
      fs.mkdirSync(path.join(stackDir, AI_DIR), { recursive: true });
      fs.copyFileSync(from, path.join(stackDir, AI_DIR, file));
      config.ai.demoKeyFile = `./${AI_DIR}/${file}`;
      log("  AI demo key staged");
    } else {
      log("  no AI demo key: this build won't offer one");
    }
  }
  for (const app of config.workflows?.oauthApps ?? []) {
    if (!app.clients) continue;
    const desktop = app.clients.desktop;
    const from = desktop && path.resolve(projectRoot, desktop);
    app.clients = {};
    if (!from || !fs.existsSync(from)) {
      log(`  oauth app ${app.id}: no desktop client, so it can't sign in`);
      continue;
    }
    const file = path.basename(from);
    fs.mkdirSync(path.join(stackDir, OAUTH_CLIENTS_DIR), { recursive: true });
    fs.copyFileSync(from, path.join(stackDir, OAUTH_CLIENTS_DIR, file));
    app.clients.desktop = `./${OAUTH_CLIENTS_DIR}/${file}`;
    log(`  oauth app ${app.id}: desktop client staged`);
  }
  fs.writeFileSync(
    path.join(stackDir, "powerhouse.config.json"),
    `${JSON.stringify(config, null, 2)}
`,
  );
}

/** What runs a stack: `ph run` without the tools that build one, which is
 * most of ph-cli's dependencies. */
const RUN_PACKAGE = "@powerhousedao/ph-run";

export interface BundleStackOptions {
  projectRoot: string;
  shellProjectDir: string;
  /** Vendor the runtime packages (slow). Skipped when false — an existing
   * vendored tree is left in place. */
  vendor?: boolean;
  /** The version/tag of ph-run to vendor, which ph-cli publishes alongside.
   * Default: the ph-cli the project has installed, else "dev". Until a nightly
   * carries it, pass `phCliSpec` with a locally packed tarball instead. */
  phCliVersion?: string;
  /** Overrides ph-run's install spec entirely (e.g. a `pnpm pack` tarball path
   * for a not-yet-published build). */
  phCliSpec?: string;
  /** A directory of `pnpm pack` tarballs (env PH_DESKTOP_LOCAL_PACKAGES).
   * Each replaces its package everywhere in the vendored tree: a packed
   * ph-run alone would still pull its dependencies, at the same version
   * number, from the registry. `pnpm pack:desktop-stack` in the monorepo
   * packs the set ph-run and host-core need. */
  localPackagesDir?: string;
  /** Packages the hosts' plugins come from. The stack resolves them from its
   * own node_modules, and ph-run brings only what it depends on. */
  plugins?: readonly string[];
  /** The plugin files the hosts' server members name by a project path. The
   * stack installs what they load of the project's dependencies. */
  pluginFiles?: readonly string[];
  /** Files the hosts name by a project path, such as drive icons, staged at
   * the same paths: at run time the stack is the project root. */
  projectFiles?: readonly string[];
  /** The connect member's port — written into the stack's shell.json so the
   * shell knows where to probe/navigate with no environment at all. */
  connectPort?: number;
  /** Absolute paths to skip when staging `hosts/` — in mode 1 the generated
   * shell dir sits under `hosts/` and must not be copied into itself. */
  excludeDirs?: string[];
  logger?: (message: string) => void;
}

export interface BundleStackResult {
  stackDir: string;
  vendored: boolean;
  /** What the hosts' plugin files load by name, which a folded stack keeps. */
  hostsLoad?: string[];
}

function copyIfExists(from: string, to: string): boolean {
  if (!fs.existsSync(from)) return false;
  fs.cpSync(from, to, { recursive: true });
  return true;
}

/** The manifest of a package the project has installed, if it has. */
function installedManifest(
  projectRoot: string,
  pkg: string,
): { version?: string; peerDependencies?: Record<string, string> } {
  try {
    return JSON.parse(
      fs.readFileSync(
        path.join(projectRoot, "node_modules", pkg, "package.json"),
        "utf8",
      ),
    ) as { version?: string; peerDependencies?: Record<string, string> };
  } catch {
    return {};
  }
}

/** The version of a package the project has installed, if it has. */
export function installedVersion(
  projectRoot: string,
  pkg: string,
): string | undefined {
  return installedManifest(projectRoot, pkg).version;
}

type VersionOptions = Pick<
  BundleStackOptions,
  "projectRoot" | "phCliVersion" | "phCliSpec" | "plugins"
>;

/** The ph-run a stack runs: what the project was built and tested with, not
 * whatever a tag points at when the build runs. It comes with ph-cli, at its
 * version. */
function runVersion(options: VersionOptions): string {
  return (
    options.phCliVersion ??
    installedVersion(options.projectRoot, "@powerhousedao/ph-cli") ??
    "dev"
  );
}

/**
 * What the project's pieces load from its own dependencies, at the versions it
 * has installed, with the peers each declares among them: a loader often names
 * the engines it loads as peers. The stack provides what it loads by name.
 */
function pieceDependencies(
  projectRoot: string,
  stackDir: string,
  declared: Record<string, string>,
): Record<string, string> {
  const loads = new Set(
    piecesLoad(stackDir, Object.keys(declared)).filter(
      (name) => name in declared,
    ),
  );
  for (const name of loads) {
    const { peerDependencies = {} } = installedManifest(projectRoot, name);
    for (const peer of Object.keys(peerDependencies)) {
      if (peer in declared && !loadedByName(peer)) loads.add(peer);
    }
  }
  return Object.fromEntries(
    [...loads]
      .sort()
      .map((name) => [
        name,
        installedVersion(projectRoot, name) ?? declared[name],
      ]),
  );
}

/** A spec npm takes from the registry. Others (workspace:, link:, file:, npm:
 * aliases, git, paths) name code the registry may hold another package under
 * the same name for. */
function fromRegistry(spec: string): boolean {
  if (spec.startsWith("catalog:")) return true;
  if (/^[a-z][\w+.-]*:/i.test(spec)) return false;
  return !/[\\/]/.test(spec) && !spec.startsWith(".");
}

/** A package name or version the npm command line can carry as it is. */
const PLAIN = /^[\w@./~^<>=|* +-]+$/;

/**
 * What the hosts' plugin files load that the vendored tree lacks, with the
 * peers each declares among the project's dependencies, at the versions it has
 * installed. ph-run's tree serves the rest, as it did before the plugin files
 * were read. One the project doesn't take from the registry is left out, since
 * npm would install whatever the registry has under its name.
 */
export function hostsInstalls(
  projectRoot: string,
  stackDir: string,
  loads: readonly string[],
  declared: Record<string, string>,
): { specs: string[]; skipped: string[] } {
  const installed = (name: string) =>
    fs.existsSync(path.join(stackDir, "node_modules", name, "package.json"));
  const wanted = new Set(
    loads.filter((name) => name in declared && !installed(name)),
  );
  for (const name of wanted) {
    const { peerDependencies = {} } = installedManifest(projectRoot, name);
    for (const peer of Object.keys(peerDependencies)) {
      if (peer in declared && !loadedByName(peer) && !installed(peer)) {
        wanted.add(peer);
      }
    }
  }
  const specs: string[] = [];
  const skipped: string[] = [];
  for (const name of [...wanted].sort()) {
    const version = installedVersion(projectRoot, name) ?? declared[name];
    if (
      fromRegistry(declared[name]) &&
      PLAIN.test(name) &&
      PLAIN.test(version)
    ) {
      specs.push(`${name}@${version}`);
    } else {
      skipped.push(name);
    }
  }
  return { specs, skipped };
}

/** Installs into a stack as it is vendored: hoisted, real files, no dev
 * dependencies.
 *
 * @returns Why npm failed, or null */
function npmInstall(stackDir: string, specs: readonly string[]): string | null {
  // One command string: shell:true with an args ARRAY concatenates without
  // escaping (DEP0190 warns); the spec values are our own constants/paths.
  const result = spawnSync(
    `npm install ${specs.map((spec) => `"${spec}"`).join(" ")} --install-strategy=hoisted --omit=dev --no-audit --no-fund`,
    { cwd: stackDir, stdio: "pipe", shell: true, windowsHide: true },
  );
  return result.status === 0
    ? null
    : `(${result.status}):\n${result.stderr.toString().slice(-800)}`;
}

/** What a registry vendoring installs. host-core rides along with ph-run, as
 * host files resolve runner modules (the generic compound) from the stack's
 * own node_modules. Each package comes at the version the project has, and a
 * version the host names is used for all of them. */
export function registrySpecs(options: VersionOptions): string[] {
  const version = runVersion(options);
  const versionOf = (pkg: string) =>
    options.phCliVersion ??
    installedVersion(options.projectRoot, pkg) ??
    version;
  return [
    options.phCliSpec ?? `${RUN_PACKAGE}@${version}`,
    ...["@powerhousedao/host-core", ...(options.plugins ?? [])].map(
      (pkg) => `${pkg}@${versionOf(pkg)}`,
    ),
  ];
}

/** Stages each project file that exists, at its project path. One outside
 * the project has no place in the stack. */
function stageProjectFiles(
  projectRoot: string,
  stackDir: string,
  files: readonly string[],
): number {
  let staged = 0;
  for (const file of new Set(files)) {
    const from = path.resolve(projectRoot, file);
    const relative = path.relative(projectRoot, from);
    if (relative.startsWith("..") || path.isAbsolute(relative)) continue;
    if (!fs.statSync(from, { throwIfNoEntry: false })?.isFile()) continue;
    const to = path.join(stackDir, relative);
    fs.mkdirSync(path.dirname(to), { recursive: true });
    fs.copyFileSync(from, to);
    staged++;
  }
  return staged;
}

/**
 * Recursively copy `src` → `dest`, skipping any path in `excludes`. Unlike
 * fs.cpSync this tolerates `dest` living INSIDE `src`: in mode 1 the generated
 * shell (and its `dist-stack`) sits under `hosts/<desktop>/`, so staging the
 * project's `hosts/` straight into the shell would be a copy-into-self that
 * cpSync rejects outright. Excluding the shell subtree both avoids that and
 * keeps the crate + node sidecar out of the shippable stack.
 */
function copyDirFiltered(
  src: string,
  dest: string,
  excludes: string[],
): boolean {
  if (!fs.existsSync(src)) return false;
  const skip = new Set(excludes.map((e) => path.resolve(e)));
  const walk = (s: string, d: string): void => {
    if (skip.has(path.resolve(s))) return;
    const stat = fs.statSync(s);
    if (stat.isDirectory()) {
      fs.mkdirSync(d, { recursive: true });
      for (const entry of fs.readdirSync(s)) {
        walk(path.join(s, entry), path.join(d, entry));
      }
    } else {
      fs.copyFileSync(s, d);
    }
  };
  walk(src, dest);
  return true;
}

/** The npm spec of each tarball in `dir`, by the package name inside it. */
export function readLocalPackages(dir: string): Record<string, string> {
  const root = path.resolve(dir);
  const tarballs = fs.existsSync(root)
    ? fs.readdirSync(root).filter((f) => f.endsWith(".tgz"))
    : [];
  if (tarballs.length === 0) {
    throw new Error(`bundle-stack: no package tarballs (*.tgz) in ${root}`);
  }
  const specs: Record<string, string> = {};
  for (const file of tarballs.sort()) {
    const tarball = path.join(root, file);
    // By name from its folder: GNU tar reads the `C:` of a Windows path as a host.
    const manifest = spawnSync("tar", ["-xzOf", file, "package/package.json"], {
      cwd: root,
      encoding: "utf8",
      windowsHide: true,
    });
    if (manifest.status !== 0) {
      throw new Error(
        `bundle-stack: ${tarball} has no package/package.json: ${manifest.stderr}`,
      );
    }
    const { name } = JSON.parse(manifest.stdout) as { name: string };
    if (specs[name]) {
      throw new Error(
        `bundle-stack: two tarballs for ${name} in ${root} (a stale pack?): ` +
          `${specs[name].slice("file:".length)} and ${tarball}`,
      );
    }
    specs[name] = `file:${tarball}`;
  }
  return specs;
}

export interface StackManifestOptions {
  name: string;
  /** The registry version for what `local` lacks. */
  version: string;
  phCliSpec?: string;
  /** Package name → spec, from readLocalPackages. */
  local?: Record<string, string>;
  /** Packages to depend on besides ph-run and host-core. */
  plugins?: readonly string[];
  /** What the project's own build loads at run time. */
  dependencies?: Record<string, string>;
}

/**
 * The staged stack's package.json. With local packages, every one is an
 * override (so transitive dependents get it too) and the direct dependencies
 * name the same spec: npm rejects an override that contradicts one.
 */
export function stackManifest(options: StackManifestOptions) {
  const local = options.local ?? {};
  const spec = (pkg: string, fallback: string) => local[pkg] ?? fallback;
  const plugins = (options.plugins ?? []).map((pkg): [string, string] => [
    pkg,
    spec(pkg, options.version),
  ]);
  const project = Object.entries(options.dependencies ?? {}).map(
    ([pkg, range]): [string, string] => [pkg, spec(pkg, range)],
  );
  return {
    name: options.name,
    private: true,
    type: "module",
    dependencies: {
      ...Object.fromEntries(project),
      [RUN_PACKAGE]: spec(RUN_PACKAGE, options.phCliSpec ?? options.version),
      "@powerhousedao/host-core": spec(
        "@powerhousedao/host-core",
        options.version,
      ),
      ...Object.fromEntries(plugins),
    },
    ...(Object.keys(local).length > 0 ? { overrides: local } : {}),
  };
}

/** A vendored tree installed from local tarballs: the same version numbers
 * as the registry's, so npm would take either for the other. */
function vendoredFromLocal(stackDir: string): boolean {
  const lock = path.join(stackDir, "package-lock.json");
  return (
    fs.existsSync(lock) &&
    fs.readFileSync(lock, "utf8").includes('"resolved": "file:')
  );
}

/** A tree the backend bundle folded: its packages are chunks under
 * `node_modules/.stack` and stubs npm would take for the installed packages. */
function foldedByBundle(stackDir: string): boolean {
  return fs.existsSync(path.join(stackDir, "node_modules", ".stack"));
}

/** Whether vendoring must drop the tree it finds instead of installing over
 * it. */
export function vendorsAfresh(stackDir: string, local: boolean): boolean {
  return local || vendoredFromLocal(stackDir) || foldedByBundle(stackDir);
}

/** Types and source maps, which nothing reads at runtime. */
const UNREAD_FILE = /\.(d\.[cm]?ts|map)$/i;
const TEST_FILE = /\.(test|spec)\.[cm]?[jt]sx?$/;
/** Licences stay, as the packages' terms ask. */
const PACKAGE_NOTES = /^(readme|changelog|history)(\..*)?$/i;

/**
 * Removes what a running app never reads. Windows creates and scans each file
 * on its own, so these, over half the stack, were over half the install.
 *
 * @returns How many files went
 */
export function pruneStack(dir: string, inPackages = false): number {
  let removed = 0;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "__tests__") {
        removed += fs
          .readdirSync(full, { recursive: true, withFileTypes: true })
          .filter((file) => file.isFile()).length;
        fs.rmSync(full, { recursive: true, force: true });
        continue;
      }
      removed += pruneStack(full, inPackages || entry.name === "node_modules");
      if (fs.readdirSync(full).length === 0) fs.rmdirSync(full);
    } else if (
      entry.isFile() &&
      (UNREAD_FILE.test(entry.name) ||
        TEST_FILE.test(entry.name) ||
        (inPackages && PACKAGE_NOTES.test(entry.name)))
    ) {
      fs.rmSync(full);
      removed++;
    }
  }
  return removed;
}

export function bundleStack(options: BundleStackOptions): BundleStackResult {
  const log = options.logger ?? console.log;
  const stackDir = path.join(options.shellProjectDir, "dist-stack");

  // Fresh staging for project files; the vendored node_modules survives
  // unless re-vendoring (it is by far the slowest part).
  for (const entry of [
    "hosts",
    "agents",
    "dist",
    ".ph",
    OAUTH_CLIENTS_DIR,
    AI_DIR,
    "powerhouse.config.json",
    "package.json",
  ]) {
    fs.rmSync(path.join(stackDir, entry), { recursive: true, force: true });
  }
  fs.mkdirSync(stackDir, { recursive: true });

  // hosts/ gets the filtered copy — the generated shell subtree lives under
  // it and must not be copied into itself (nor shipped in the stack).
  const hostsStaged = copyDirFiltered(
    path.join(options.projectRoot, "hosts"),
    path.join(stackDir, "hosts"),
    options.excludeDirs ?? [],
  );
  log(`  hosts/ ${hostsStaged ? "staged" : "absent — skipped"}`);
  // The local key's process: the stack holds no @powerhousedao/desktop, and
  // this file needs nothing from it.
  const localKey = fileURLToPath(
    new URL("./local-key/local-key.mjs", import.meta.url),
  );
  if (fs.existsSync(localKey)) {
    fs.copyFileSync(localKey, path.join(stackDir, "local-key.mjs"));
  }
  // The built Connect at the path the stack's connect runner serves by default.
  for (const dir of ["agents", "dist", CONNECT_BUILD_DIR]) {
    const copied = copyIfExists(
      path.join(options.projectRoot, dir),
      path.join(stackDir, dir),
    );
    log(`  ${dir}/ ${copied ? "staged" : "absent — skipped"}`);
  }
  // The window gets the build staged above. A server reads dist/node, and a
  // project that once built Connect into dist still has that build there.
  for (const dir of BROWSER_ONLY_IN_DIST) {
    fs.rmSync(path.join(stackDir, "dist", dir), {
      recursive: true,
      force: true,
    });
  }

  // Inside the package there is no nested shell — the shell IS the window —
  // so the staged desktop host runs on the generic compound. Rewrite the
  // runner.module projection in the STAGED copy only.
  const stagedDesktopHost = path.join(stackDir, "hosts", "desktop", "host.js");
  if (fs.existsSync(stagedDesktopHost)) {
    const source = fs.readFileSync(stagedDesktopHost, "utf8");
    if (source.includes("@powerhousedao/desktop/runner")) {
      fs.writeFileSync(
        stagedDesktopHost,
        "// STAGED COPY (bundle-stack): runner.module rewritten to the generic\n" +
          "// compound — the packaged shell is the window; there is no nested shell.\n" +
          source.replace(
            /@powerhousedao\/desktop\/runner/g,
            "@powerhousedao/host-core/runners/compound",
          ),
      );
      log(
        "  hosts/desktop/host.js: runner rewritten to the generic compound (staged copy)",
      );
    }
  }
  stageConfig(options.projectRoot, stackDir, log);
  if (options.projectFiles && options.projectFiles.length > 0) {
    const staged = stageProjectFiles(
      options.projectRoot,
      stackDir,
      options.projectFiles,
    );
    log(
      `  ${staged} of ${options.projectFiles.length} files the hosts name staged`,
    );
  }

  // shell.json: the stack's contract with the shell. The no-env (packaged)
  // path has nobody to set PH_WIN_CONNECT_PORT, so the shell reads the probe
  // and window port from here.
  if (typeof options.connectPort === "number") {
    fs.writeFileSync(
      path.join(stackDir, "shell.json"),
      `${JSON.stringify({ connectPort: options.connectPort }, null, 2)}\n`,
    );
    log(`  shell.json: connectPort ${options.connectPort}`);
  }

  // A minimal manifest: names the project (lock identity) and depends on
  // ph-run so the vendored tree resolves exactly like a real install.
  const sourcePkg = JSON.parse(
    fs.readFileSync(path.join(options.projectRoot, "package.json"), "utf8"),
  ) as {
    name?: string;
    version?: string;
    exports?: unknown;
    dependencies?: Record<string, string>;
    devDependencies?: Record<string, string>;
  };
  const version = runVersion(options);
  const name = sourcePkg.name ?? "powerhouse-desktop-stack";
  // The stack is the project's own package to the reactor, which loads it by
  // path: its pieces take this version, and workers find its models through
  // these exports. Without them the pieces are dropped, and a workflow pinned
  // to one quietly runs whatever the registry has instead.
  const project = {
    ...(sourcePkg.version ? { version: sourcePkg.version } : {}),
    ...(sourcePkg.exports ? { exports: sourcePkg.exports } : {}),
  };
  const declared = sourcePkg.dependencies ?? {};
  const pluginFiles = options.pluginFiles ?? [];
  const hostsLoad = modulesLoad(stackDir, pluginFiles, Object.keys(declared));
  if (hostsLoad.length > 0) {
    log(`  the hosts' plugin files load ${hostsLoad.join(", ")}`);
  }
  const dependencies = pieceDependencies(
    options.projectRoot,
    stackDir,
    declared,
  );
  const vendor = options.vendor !== false;
  const local = options.localPackagesDir
    ? readLocalPackages(options.localPackagesDir)
    : undefined;
  // Switching between local and registry packages starts the tree afresh:
  // their version numbers match, so npm would keep whichever it has. So does
  // a folded tree, where npm would keep the stubs and the bundle find no
  // entries.
  if (vendor && vendorsAfresh(stackDir, local !== undefined)) {
    for (const entry of ["node_modules", "package-lock.json"]) {
      fs.rmSync(path.join(stackDir, entry), { recursive: true, force: true });
    }
  }
  fs.writeFileSync(
    path.join(stackDir, "package.json"),
    `${JSON.stringify(
      {
        ...(local
          ? stackManifest({
              name,
              version,
              phCliSpec: options.phCliSpec,
              local,
              plugins: options.plugins,
              dependencies,
            })
          : {
              name,
              private: true,
              type: "module",
              dependencies: { ...dependencies, [RUN_PACKAGE]: version },
            }),
        ...project,
      },
      null,
      2,
    )}\n`,
  );

  let vendored = false;
  if (vendor) {
    // Local: the manifest names every spec.
    const specs = local ? [] : registrySpecs(options);
    log(
      local
        ? `  vendoring ${Object.keys(local).length} local packages from ${options.localPackagesDir} (hoisted, real files)…`
        : `  vendoring ${specs.map((spec) => `"${spec}"`).join(" ")} (hoisted, real files)…`,
    );
    const failed = npmInstall(stackDir, specs);
    if (failed) throw new Error(`bundle-stack: vendoring failed ${failed}`);
    const extra = hostsInstalls(
      options.projectRoot,
      stackDir,
      hostsLoad,
      declared,
    );
    for (const skipped of extra.skipped) {
      log(
        `  ${skipped}: a hosts plugin file loads it, but its spec ` +
          `(${declared[skipped]}) names no registry version, so the stack won't carry it`,
      );
    }
    // One at a time: a plugin file may only name a package, in a type, that
    // npm can't fit beside ph-run's tree. That one stays out, as before. The
    // first install's specs come again, as npm configured not to save them
    // would prune them.
    for (const spec of extra.specs) {
      log(`  installing ${spec}, which ph-run lacks…`);
      const failed = npmInstall(stackDir, [...specs, spec]);
      if (failed) {
        log(
          `  ${spec}: npm couldn't add it beside ph-run, so a plugin file ` +
            `that loads it will fail ${failed}`,
        );
      }
    }
    vendored = true;
  } else {
    log("  vendoring skipped (vendor: false) — existing tree left in place");
  }
  // A devDependency is left out of a stack, so a plugin file finds it only
  // when something else installed it.
  if (fs.existsSync(path.join(stackDir, "node_modules"))) {
    const devOnly = modulesLoad(
      stackDir,
      pluginFiles,
      Object.keys(sourcePkg.devDependencies ?? {}),
    ).filter(
      (dev) =>
        !(dev in declared) &&
        !fs.existsSync(
          path.join(stackDir, "node_modules", dev, "package.json"),
        ),
    );
    for (const dev of devOnly) {
      log(
        `  ${dev}: a hosts plugin file loads it, but the project lists it in ` +
          `devDependencies, so the stack won't carry it`,
      );
    }
  }

  log(`  ${pruneStack(stackDir)} files a running app never reads removed`);

  return { stackDir, vendored, hostsLoad };
}
