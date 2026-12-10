// External dependencies: a package whose code needs a native addon or a
// WebAssembly module cannot be inlined, so it stays a bare import the host installs.
import {
  existsSync,
  readdirSync,
  readFileSync,
  realpathSync,
  statSync,
} from "node:fs";
import { isBuiltin } from "node:module";
import { basename, dirname, isAbsolute, join, relative, sep } from "node:path";
import type { InlineConfig } from "tsdown";

/** The files one module needs at run time, and why each was included. */
export type FileTrace = {
  /** Absolute paths. */
  fileList: Set<string>;
  /** Absolute path -> the absolute paths of the files that pulled it in. */
  reasons: Map<string, { parents: Set<string> }>;
};

/** Traces one file: @vercel/nft's nodeFileTrace, handed in by the CLI. */
export type TraceFiles = (file: string) => Promise<FileTrace>;

/** A file the bundle cannot carry: a native addon or a WebAssembly module. */
export type RequiredFile = { file: string; kind: "native" | "wasm" };

export type ExternalDependency = RequiredFile & {
  name: string;
  version: string;
  /** The first of the package's own files seen importing it. */
  importer?: string;
};

/** What one `ph build` learns about packages, shared by all of its builds. */
export type DetectionCache = {
  files: Map<string, Promise<RequiredFile | undefined>>;
  wasm: Map<string, string | undefined>;
  /** node_modules folders reached through a symlink: see learnNodeModules. */
  nodeModules: { checked: Set<string>; linked: string[]; projects: string[] };
};

export const createDetectionCache = (): DetectionCache => ({
  files: new Map(),
  wasm: new Map(),
  nodeModules: { checked: new Set(), linked: [], projects: [] },
});

export type ExternalDepsPluginOptions = {
  /** The project root the dirs below are relative to. */
  root?: string;
  /** Browser build: a native package fails it; WebAssembly is bundled. */
  browser?: boolean;
  /** Dirs whose imports the bundler handles as usual: code no host runs. */
  ignoreDirs?: string[];
  /** Dirs that may not import a native or WebAssembly package. */
  forbidDirs?: string[];
  cache?: DetectionCache;
};

type Plugin = NonNullable<InlineConfig["plugins"]>;

type PackageJson = {
  name?: string;
  version?: string;
  dependencies?: Record<string, string>;
  optionalDependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
};

const NODE_MODULES = `${sep}node_modules${sep}`;

/** `file` relative to `root`, with forward slashes on every platform. */
export function projectPath(root: string, file: string): string {
  return relative(root, file).split(sep).join("/");
}

// Windows paths compare case-insensitively, drive letter included.
const samePath = (file: string) =>
  process.platform === "win32" ? file.toLowerCase() : file;

// "@scope/name/sub" -> "@scope/name", "name/sub" -> "name".
export function packageNameOf(specifier: string): string | undefined {
  if (specifier.startsWith(".") || isAbsolute(specifier)) return undefined;
  const parts = specifier.split("/");
  const name = specifier.startsWith("@")
    ? parts.slice(0, 2).join("/")
    : parts[0];
  return name || undefined;
}

// The real path of `dir` when it differs from `dir`: where a bundler and a
// tracer report the files of a folder reached through a symlink.
function realPathOf(dir: string): string | undefined {
  try {
    const real = realpathSync(dir);
    return samePath(real) === samePath(dir) ? undefined : real;
  } catch {
    return undefined;
  }
}

const isSame = (a: string, b: string) => samePath(a) === samePath(b);

// `dir` may be a root such as "/" or "C:\\", which already ends in a separator.
const asFolder = (dir: string) => (dir.endsWith(sep) ? dir : `${dir}${sep}`);

const isWithin = (dir: string, file: string) =>
  samePath(file).startsWith(samePath(asFolder(dir)));

// A file or folder `targets` holds: one of them, or inside one.
const isAmong = (targets: readonly string[], file: string) =>
  targets.some((target) => isSame(target, file) || isWithin(target, file));

/**
 * Records the real path of every `node_modules` link in `dir` and the folders
 * above it whose real path names no node_modules: Node resolves a file's
 * imports from those folders, and reports what it finds at that real path.
 */
function learnNodeModules(cache: DetectionCache, dir: string) {
  if (!isAbsolute(dir)) return;
  const { checked, linked, projects } = cache.nodeModules;
  for (; !checked.has(dir); dir = dirname(dir)) {
    checked.add(dir);
    const real = realPathOf(join(dir, "node_modules"));
    // A link to a folder holding its own, or the project, would make every
    // file a dependency.
    if (
      real &&
      basename(real) !== "node_modules" &&
      !isAmong([real], dir) &&
      !projects.some((project) => isAmong([real], project)) &&
      !linked.some((known) => isSame(known, real))
    ) {
      linked.push(real);
    }
    if (dirname(dir) === dir) return;
  }
}

// A node_modules folder holds packages: a file in a learned one belongs to
// a dependency only when its package has a package.json.
function isInNodeModules(file: string, linked: readonly string[]): boolean {
  if (file.includes(NODE_MODULES)) return true;
  if (!isAmong(linked, file)) return false;
  const root = packageRootOf(file, linked);
  return root !== undefined && existsSync(join(root, "package.json"));
}

// Whether `dir`, or anything inside it outside node_modules, is a symlink.
function holdsLink(dir: string): boolean {
  if (realPathOf(dir)) return true;
  const dirs = [dir];
  for (const current of dirs) {
    let entries;
    try {
      entries = readdirSync(current, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const entry of entries) {
      if (entry.isSymbolicLink()) return true;
      if (entry.isDirectory() && entry.name !== "node_modules") {
        dirs.push(join(current, entry.name));
      }
    }
  }
  return false;
}

// The root of the installed package a file belongs to, if it is in one.
// `linked` are node_modules folders by another name: see learnNodeModules.
export function packageRootOf(
  file: string,
  linked: readonly string[] = [],
): string | undefined {
  const at = file.lastIndexOf(NODE_MODULES);
  // The innermost node_modules folder the file is in.
  let modules = at < 0 ? -1 : at + NODE_MODULES.length;
  for (const dir of linked) {
    if (isWithin(dir, file)) {
      modules = Math.max(modules, asFolder(dir).length);
    }
  }
  if (modules < 0) return undefined;
  const rest = file.slice(modules).split(sep);
  const depth = rest[0]?.startsWith("@") ? 2 : 1;
  if (rest.length <= depth) return undefined;
  return join(file.slice(0, modules), ...rest.slice(0, depth));
}

function readPackageJson(root: string): PackageJson | undefined {
  try {
    return JSON.parse(
      readFileSync(join(root, "package.json"), "utf8"),
    ) as PackageJson;
  } catch {
    return undefined;
  }
}

// Only links the importer requires count: an optional peer such as
// ws -> bufferutil is a speed-up the importer runs without.
function requires(importerRoot: string, importedRoot: string): boolean {
  const importer = readPackageJson(importerRoot);
  const name = readPackageJson(importedRoot)?.name;
  if (!importer || !name) return false;
  return (
    importer.dependencies?.[name] !== undefined ||
    importer.optionalDependencies?.[name] !== undefined
  );
}

// The first .wasm file in a package's own files. Presence is enough: most
// packages compute the path or let their caller pass it, so a trace misses it.
function wasmIn(root: string, cache: DetectionCache): string | undefined {
  if (cache.wasm.has(root)) return cache.wasm.get(root);
  const found = scanForWasm(root);
  cache.wasm.set(root, found);
  return found;
}

// readdirSync's recursive order, breadth first and through symlinks, but
// without entering node_modules, whose packages aren't this one's, and
// following each linked folder once, never back up to the package.
function scanForWasm(root: string): string | undefined {
  try {
    const realRoot = realpathSync(root);
    const followed = new Set<string>();
    const dirs = [root];
    for (const dir of dirs) {
      for (const entry of readdirSync(dir, { withFileTypes: true })) {
        if (entry.name === "node_modules") continue;
        const file = join(dir, entry.name);
        if (entry.name.endsWith(".wasm")) return file;
        if (entry.isDirectory()) {
          dirs.push(file);
        } else if (entry.isSymbolicLink()) {
          const real = linkedFolder(file);
          if (!real || followed.has(real) || isAmong([real], realRoot))
            continue;
          followed.add(real);
          dirs.push(file);
        }
      }
    }
    return undefined;
  } catch {
    return undefined;
  }
}

// The real path a symlink leads to, when that is a folder.
function linkedFolder(link: string): string | undefined {
  try {
    const real = realpathSync(link);
    return statSync(real).isDirectory() ? samePath(real) : undefined;
  } catch {
    return undefined;
  }
}

/** The first file `entry` cannot load without that a bundle cannot carry. */
export async function findRequiredFile(
  entry: string,
  trace: TraceFiles,
  cache: DetectionCache = createDetectionCache(),
): Promise<RequiredFile | undefined> {
  const { fileList, reasons } = await trace(entry);
  learnNodeModules(cache, dirname(entry));
  for (const file of fileList) learnNodeModules(cache, dirname(file));
  const rootOf = (file: string) =>
    packageRootOf(file, cache.nodeModules.linked);
  // A tracer reports real paths, and the entry may sit behind a symlink.
  const start = samePath(realpathSync(entry));
  // What to report, and the traced file the walk back to the entry starts at.
  const candidates: (RequiredFile & { from: string })[] = [...fileList]
    .filter((file) => file.endsWith(".node"))
    .map((file) => ({ file, kind: "native" as const, from: file }));
  {
    const traced = new Map<string, string>();
    for (const file of fileList) {
      const root = rootOf(file);
      if (root && !traced.has(root) && /\.[cm]?js$/.test(file)) {
        traced.set(root, file);
      }
    }
    const tracedWasm = [...fileList].filter((file) => file.endsWith(".wasm"));
    for (const [root, from] of traced) {
      const file =
        tracedWasm.find((wasm) => rootOf(wasm) === root) ?? wasmIn(root, cache);
      if (file) candidates.push({ file, kind: "wasm", from });
    }
  }
  for (const { from, ...required } of candidates) {
    // Back to the entry, crossing into a parent's package only when that
    // package requires the one being left.
    const seen = new Set([from]);
    const queue = [from];
    while (queue.length > 0) {
      const file = queue.shift()!;
      if (samePath(file) === start) return required;
      for (const parent of reasons.get(file)?.parents ?? []) {
        if (seen.has(parent)) continue;
        const fromRoot = rootOf(parent);
        const toRoot = rootOf(file);
        if (
          fromRoot !== toRoot &&
          (!fromRoot || !toRoot || !requires(fromRoot, toRoot))
        ) {
          continue;
        }
        seen.add(parent);
        queue.push(parent);
      }
    }
  }
  return undefined;
}

/** Keeps each package the code imports that needs such a file out of the bundle. */
export function externalDepsPlugin(
  trace: TraceFiles,
  found: Map<string, ExternalDependency>,
  options: ExternalDepsPluginOptions = {},
): Plugin {
  const cache = options.cache ?? createDetectionCache();
  const root = options.root ?? process.cwd();
  const show = (file: string) => projectPath(root, file);
  // The bundler resolves from real paths, so from the real root's folders too.
  const realRoot = realPathOf(root) ?? root;
  cache.nodeModules.projects.push(root, realRoot);
  learnNodeModules(cache, root);
  learnNodeModules(cache, realRoot);
  const linkedModules = cache.nodeModules.linked;
  const inDirs = (file: string, dirs: string[]) =>
    dirs.some((dir) => show(file).startsWith(`${dir}/`));
  const ignoreDirs = options.ignoreDirs ?? [];
  const forbidDirs = options.forbidDirs ?? [];
  const forbidden = (importer: string, name: string, what: string) =>
    new Error(
      `${show(importer)} imports ${name}, which needs ${what}. ` +
        "Document models and scalars run in Connect and on every host: use it from a subgraph, processor or piece instead.",
    );
  // A forbidden folder may be a symlink, or hold one: the bundler names its
  // files by their real paths. So the imports of a file outside it are checked
  // once the module graph is known, by the routes that reach that file.
  const suspects = new Map<string, Error>();
  const imports = new Map<string, Set<string>>();
  const entries: string[] = [];
  // By resolved file: a package's subpaths can differ in what they load.
  const detect = (id: string) => {
    let verdict = cache.files.get(id);
    if (!verdict) {
      verdict = findRequiredFile(id, trace, cache);
      cache.files.set(id, verdict);
    }
    return verdict;
  };
  // What a package import needs that the bundle cannot carry, if anything.
  const needs = async (
    source: string,
    resolve: (
      source: string,
    ) => Promise<{ id: string; external?: unknown } | null>,
  ) => {
    const resolved = await resolve(source);
    if (!resolved || resolved.external) return undefined;
    const required = await detect(resolved.id);
    const pkgRoot = packageRootOf(resolved.id, linkedModules);
    const version = pkgRoot ? readPackageJson(pkgRoot)?.version : undefined;
    if (!required || !version) return undefined;
    const what =
      required.kind === "native"
        ? `the native addon ${show(required.file)}`
        : `the WebAssembly module ${show(required.file)}`;
    return { required, version, what };
  };
  return {
    name: "powerhouse:external-deps",
    async resolveId(source, importer, extra) {
      if (!importer) {
        entries.push(isAbsolute(source) ? source : join(root, source));
        return null;
      }
      // The project's own imports only: whatever a dependency pulls in goes
      // wherever that dependency goes.
      learnNodeModules(cache, dirname(importer));
      if (isInNodeModules(importer, linkedModules)) return null;
      if (isBuiltin(source)) return null;
      const name = packageNameOf(source);
      const ignored = inDirs(importer, ignoreDirs);
      // For buildEnd: the routes between files, and the packages of an
      // ignored file, in case a forbidden folder reaches it.
      if (forbidDirs.length > 0 && (!name || ignored)) {
        const sources = imports.get(importer) ?? new Set<string>();
        imports.set(importer, sources.add(source));
      }
      if (!name || ignored) return null;
      const need = await needs(source, (id) =>
        this.resolve(id, importer, { ...extra, skipSelf: true }),
      );
      if (!need) return null;
      const { required, version, what } = need;
      if (options.browser) {
        if (required.kind === "wasm") return null;
        throw new Error(
          `${show(importer)} imports ${name}, which needs ${what}. ` +
            "Native code cannot run in the browser: import it only from subgraphs, switchboard processors or pieces.",
        );
      }
      if (inDirs(importer, forbidDirs)) throw forbidden(importer, name, what);
      if (forbidDirs.length > 0 && !suspects.has(importer)) {
        suspects.set(importer, forbidden(importer, name, what));
      }
      if (!found.has(name)) {
        found.set(name, { name, version, ...required, importer });
      }
      return { id: source, external: true };
    },
    async buildEnd(error) {
      if (error || imports.size + suspects.size === 0) return;
      // Without a symlink, every route into a forbidden folder ends in it.
      if (!forbidDirs.some((dir) => holdsLink(join(root, dir)))) return;
      // Each module reached through a forbidden folder, with the path it was
      // reached by: its own imports resolve from there.
      const reached = new Map<string, string>();
      const queue: [string, string][] = [];
      const reach = (id: string, at: string) => {
        if (reached.has(samePath(id))) return;
        reached.set(samePath(id), at);
        queue.push([id, at]);
      };
      const enter = async (importer: string, from: string, source: string) => {
        const at = isAbsolute(source) ? source : join(dirname(from), source);
        // "./document-models" resolves to the index inside it.
        if (!inDirs(at, forbidDirs) && !forbidDirs.includes(show(at))) return;
        const resolved = await this.resolve(source, importer, {
          skipSelf: true,
        });
        if (!resolved || resolved.external) return;
        // `at` names the file, maybe without its extension, or its folder.
        const file = basename(resolved.id);
        const stem = (name: string) => name.replace(/\.[^.]*$/, "");
        reach(
          resolved.id,
          stem(file) === stem(basename(at))
            ? join(dirname(at), file)
            : join(at, file),
        );
      };
      for (const id of this.getModuleIds()) {
        if (inDirs(id, forbidDirs)) reach(id, id);
      }
      for (const entry of entries) {
        if (!inDirs(entry, forbidDirs)) continue;
        const resolved = await this.resolve(entry, undefined, {
          skipSelf: true,
        });
        if (resolved && !resolved.external) reach(resolved.id, entry);
      }
      const routes = (id: string) =>
        [...(imports.get(id) ?? [])].filter((source) => !packageNameOf(source));
      for (const importer of imports.keys()) {
        for (const source of routes(importer)) {
          await enter(importer, importer, source);
        }
      }
      for (const [id, at] of queue) {
        for (const source of routes(id)) await enter(id, at, source);
      }
      for (const [importer, refusal] of suspects) {
        if (reached.has(samePath(importer))) throw refusal;
      }
      for (const [id] of queue) {
        if (!inDirs(id, ignoreDirs)) continue;
        for (const source of imports.get(id) ?? []) {
          const name = packageNameOf(source);
          if (!name) continue;
          const need = await needs(source, (spec) =>
            this.resolve(spec, id, { skipSelf: true }),
          );
          if (need) throw forbidden(id, name, need.what);
        }
      }
    },
  };
}

/**
 * The detected packages `pkg` does not install for its consumers: anything
 * outside dependencies, optionalDependencies and peerDependencies.
 */
export function undeclaredExternalDependencies(
  found: Iterable<ExternalDependency>,
  pkg: Partial<
    Record<
      "dependencies" | "optionalDependencies" | "peerDependencies",
      Partial<Record<string, string>>
    >
  >,
): ExternalDependency[] {
  return [...found].filter(
    (dep) =>
      pkg.dependencies?.[dep.name] === undefined &&
      pkg.optionalDependencies?.[dep.name] === undefined &&
      pkg.peerDependencies?.[dep.name] === undefined,
  );
}

/** name -> version, sorted by name. */
export function externalDependencyVersions(
  found: Iterable<ExternalDependency>,
): Record<string, string> {
  return Object.fromEntries(
    [...found]
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((dep) => [dep.name, dep.version]),
  );
}
