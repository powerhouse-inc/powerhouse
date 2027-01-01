import { Generator, getConfig } from "@tanstack/router-generator";
import { tanstackRouter } from "@tanstack/router-plugin/vite";
import type {
  GeneratorEvent,
  GeneratorPlugin,
} from "@tanstack/router-generator";
import type { VirtualRouteNode } from "@tanstack/virtual-file-routes";
import {
  index,
  layout,
  physical,
  rootRoute,
  route,
} from "@tanstack/virtual-file-routes";
import {
  existsSync,
  mkdirSync,
  promises as files,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  type BigIntStats,
  writeFileSync,
} from "node:fs";
import { stat } from "node:fs/promises";
import { basename, dirname, join, relative, resolve, sep } from "node:path";
import type { Alias, Environment, Plugin, PluginOption } from "vite";
import { normalizePath } from "vite";
import { resolvePackage } from "../helpers.js";

/** A project's routes for its Connect deployment, beside Connect's own. */
export const HOST_ROUTES_DIR = "hosts/connect/routes";
/** The generated tree of Connect's and the project's routes. */
export const CONNECT_ROUTES_GEN = ".ph/connect-routes.gen.ts";
/** Connect's dist imports its route tree by this specifier. */
export const ROUTE_TREE_SPECIFIER = "@powerhousedao/connect/route-tree";
/** Core's types name the app's tree by this one; both resolve to one tree. */
export const CORE_ROUTE_TREE_SPECIFIER =
  "@powerhousedao/connect-core/route-tree";

const ROUTE_TREE_FIND = new RegExp(
  `^(${[ROUTE_TREE_SPECIFIER, CORE_ROUTE_TREE_SPECIFIER].map(escapeRegExp).join("|")})$`,
);

/** A host's routes folder: `routes` (a host's `runner.routes`), relative to the
 * project, else `hosts/connect/routes/`; undefined if none or `false`. */
export function resolveConnectRoutesDir(
  projectRoot: string,
  routes?: string | false,
): string | undefined {
  if (routes === false) return undefined;
  if (routes !== undefined) {
    const dir = resolve(projectRoot, routes);
    if (!existsSync(dir)) {
      throw new Error(`The routes folder ${routes} does not exist.`);
    }
    return dir;
  }
  const dir = join(projectRoot, HOST_ROUTES_DIR);
  return existsSync(dir) ? dir : undefined;
}

const isDefaultRoutesDir = (projectRoot: string, routesDir: string) =>
  resolve(routesDir) === join(resolve(projectRoot), HOST_ROUTES_DIR);

/** The tree generated from `routesDir`: `.ph/connect-routes.gen.ts` for
 * `hosts/connect/routes/`, else `.ph/<folder>.gen.ts`. */
export function connectRoutesTreeOf(projectRoot: string, routesDir: string) {
  if (isDefaultRoutesDir(projectRoot, routesDir)) {
    return join(projectRoot, CONNECT_ROUTES_GEN);
  }
  return join(projectRoot, ".ph", `${relative(projectRoot, routesDir)}.gen.ts`);
}

/** The dev watcher's filter for `.ph/`, which holds build output: ignored but
 * for the host's route tree, rewritten as route files come and go. */
export function ignoreDotPhButRouteTree(
  projectRoot: string,
  routesDir?: string | false,
) {
  const tree =
    routesDir && normalizePath(connectRoutesTreeOf(projectRoot, routesDir));
  return (file: string) => {
    const path = normalizePath(resolve(projectRoot, file));
    if (!path.includes("/.ph/")) return false;
    // The tree and the folders that lead to it stay watched.
    return !tree || (path !== tree && !tree.startsWith(`${path}/`));
  };
}

/**
 * The dev watcher's filter for the project's build output: its own `dist/`
 * and a Tauri shell's Rust `target/`. Nothing the dev server serves lives
 * there, and on Windows every watched file costs a synchronous `fs.watch`
 * at startup (over a minute for a built project with a built desktop shell).
 */
export function ignoreBuildOutput(projectRoot: string) {
  const dist = `${normalizePath(resolve(projectRoot, "dist"))}/`;
  return (file: string) => {
    const path = normalizePath(resolve(projectRoot, file));
    return (
      path.startsWith(dist) ||
      path.includes("/tauri-shell/target/") ||
      path.includes("/src-tauri/target/")
    );
  };
}

/** Whether a watched path is in `routesDir` or is the folder itself. */
function inRoutesDir(projectRoot: string, routesDir: string) {
  let watchedAs: string[] | undefined;
  return (file: string) => {
    // The watcher may report real paths, e.g. /private/var for /var on macOS.
    watchedAs ??= [
      routesDir,
      join(realpathSync(projectRoot), relative(projectRoot, routesDir)),
    ];
    const path = resolve(projectRoot, file);
    return watchedAs.some(
      (dir) => path === dir || path.startsWith(`${dir}${sep}`),
    );
  };
}

/** Connect's pathless sidebar layout; a project's routes in `_app/` render in it. */
export const APP_LAYOUT = "_app";

function findRouteFile(dir: string, name: string) {
  return [".tsx", ".ts", ".jsx", ".js"]
    .map((ext) => join(dir, `${name}${ext}`))
    .find((file) => existsSync(file));
}

/** Whether the project's `_app` replaces Connect's layout (and its chrome). */
export function hasProjectAppLayout(routesDir: string | undefined): boolean {
  return !!routesDir && !!findRouteFile(routesDir, APP_LAYOUT);
}

export type ConnectRoutes = {
  /** Points Connect at the tree to route with, then at what its route files render. */
  aliases: Alias[];
  /** The router plugin, only when the project has routes. */
  plugins: PluginOption[];
  /** Connect's route files and the project's share one router. */
  dedupe: string[];
  /** Pre-bundled for Connect's route files; see connectRouteFileDeps. */
  include: string[];
};

/** Connect's route files: core's routes with Connect's views. */
export function connectRoutesDirOf(connectDir: string) {
  return join(connectDir, "src/routes");
}

const ROUTE_FILE = /\.[cm]?[jt]sx?$/;

// Not routes: dotfiles, the generator's routeFileIgnorePrefix, and type
// declarations (`x.d.ts` matches ROUTE_FILE; a tsc emit next to the route
// files would otherwise mount a route `/x/d` that imports nothing).
const isRouteEntry = (name: string) =>
  !name.startsWith(".") && !name.startsWith("-") && !/\.d\.[cm]?ts$/.test(name);

function routeEntries(directory: string) {
  try {
    return readdirSync(directory, { withFileTypes: true });
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ENOENT" || code === "ENOTDIR") return [];
    throw error;
  }
}

/** The route files under `dir`, by path relative to it. */
function routeFilesIn(dir: string, at = ""): string[] {
  return routeEntries(join(dir, at))
    .filter((entry) => isRouteEntry(entry.name))
    .flatMap((entry) => {
      const path = at ? `${at}/${entry.name}` : entry.name;
      if (entry.isDirectory()) return routeFilesIn(dir, path);
      return ROUTE_FILE.test(entry.name) ? [path] : [];
    });
}

/** A route file's id below its folder: route groups and `route` files
 * resolved, flat `a.b` names read as folders. */
export function routeIdOf(file: string) {
  const segments = file
    .replace(ROUTE_FILE, "")
    .split("/")
    .filter((segment) => !/^\(.+\)$/.test(segment));
  if (segments.at(-1) === "route") segments.pop();
  return segments.join("/").replaceAll(".", "/");
}

/** Connect's `_app/` route files that a project file at the same id replaces. */
export function overriddenConnectRoutes(
  connectAppDir: string,
  projectAppDir: string,
) {
  const projectIds = new Set(routeFilesIn(projectAppDir).map(routeIdOf));
  return new Set(
    routeFilesIn(connectAppDir).filter((file) =>
      projectIds.has(routeIdOf(file)),
    ),
  );
}

const stemOf = (name: string) => name.replace(ROUTE_FILE, "");

/** Mounts Connect's routes in `dir` without the `overridden` files: a folder
 * whole when none is in it, else file by file. */
function mountConnectRoutes(
  routesDirectory: string,
  dir: string,
  overridden: ReadonlySet<string>,
  prefix = "",
): VirtualRouteNode[] {
  if (![...overridden].some((file) => file.startsWith(`${dir}/`))) {
    return [physical(prefix, dir)];
  }
  const entries = readdirSync(join(routesDirectory, dir), {
    withFileTypes: true,
  }).filter((entry) => isRouteEntry(entry.name));
  const files = entries
    .filter((entry) => entry.isFile() && ROUTE_FILE.test(entry.name))
    .map((entry) => entry.name);
  const folders = entries
    .filter((entry) => entry.isDirectory())
    .map((entry) => entry.name);
  const at = (name: string) => (prefix ? `${prefix}/${name}` : name);
  const nodes: VirtualRouteNode[] = [];
  for (const name of files) {
    const file = `${dir}/${name}`;
    const stem = stemOf(name);
    const folder = folders.includes(stem) ? `${dir}/${stem}` : undefined;
    if (overridden.has(file)) {
      // Its child routes nest in the project's file, which has the same path.
      if (folder) nodes.push(physical(at(stem), folder));
      continue;
    }
    const children =
      folder && mountConnectRoutes(routesDirectory, folder, overridden);
    if (stem === "index") {
      nodes.push(prefix ? route(`${prefix}/`, file) : index(file));
    } else if (!prefix && stem.startsWith("_")) {
      nodes.push(layout(stem, file, children || []));
    } else {
      nodes.push(
        children ? route(at(stem), file, children) : route(at(stem), file),
      );
    }
  }
  // A folder without a route file of its own only adds to its routes' paths.
  for (const name of folders) {
    if (files.some((file) => stemOf(file) === name)) continue;
    nodes.push(
      ...mountConnectRoutes(
        routesDirectory,
        `${dir}/${name}`,
        overridden,
        at(name),
      ),
    );
  }
  return nodes;
}

/** The routes a package offers other Connects, as `ph build` publishes them
 * (`./connect-routes`); generated beside the route tree. */
export const PACKAGE_ROUTES_MODULE = ".ph/connect-routes.package.ts";

type RouteNodes = Parameters<
  NonNullable<GeneratorPlugin["onRouteTreeChanged"]>
>[0]["routeNodes"];

/** Writes the package's routes for registerPackageRoutes: its files but its
 * `_app` layout and its overrides of Connect's `_app/` routes, parents first. */
function writePackageRoutesModule(
  projectRoot: string,
  projectRoutes: string,
  routeNodes: RouteNodes,
  options: { routesDirectory: string; connectAppIds: ReadonlySet<string> },
) {
  const module = join(projectRoot, PACKAGE_ROUTES_MODULE);
  const appDir = join(projectRoutes, APP_LAYOUT);
  const offered = routeNodes
    .map((node) => ({
      node,
      file: join(options.routesDirectory, node.filePath),
    }))
    .filter(({ node, file }) => {
      if (!file.startsWith(`${projectRoutes}${sep}`)) return false;
      if (node.routePath === `/${APP_LAYOUT}`) return false;
      if (!file.startsWith(`${appDir}${sep}`)) return true;
      const id = routeIdOf(relative(appDir, file).split(sep).join("/"));
      return !options.connectAppIds.has(id);
    })
    .sort(
      (a, b) =>
        (a.node.routePath ?? "").split("/").length -
        (b.node.routePath ?? "").split("/").length,
    );
  if (offered.length === 0) {
    rmSync(module, { force: true });
    return;
  }
  const from = (file: string) => {
    const path = relative(dirname(module), file).split(sep).join("/");
    return path.replace(ROUTE_FILE, ".js");
  };
  const lines = [
    "// Generated by ph build: the routes this package offers other Connects.",
    'import type { PackageRoute } from "@powerhousedao/connect-core/router";',
    ...offered.map(
      ({ file }, i) => `import { Route as r${i} } from "${from(file)}";`,
    ),
    "",
    "export const connectRoutes: PackageRoute[] = [",
    ...offered.map(({ node }, i) => {
      const pathless = node._fsRouteType === "pathless_layout";
      const entry = {
        id: node.routePath,
        ...(pathless ? {} : { path: node.path }),
        parentId: node.parent?.routePath ?? "__root__",
      };
      const fields = Object.entries(entry)
        .map(([key, value]) => `${key}: ${JSON.stringify(value)}`)
        .join(", ");
      return `  { route: r${i}, ${fields} },`;
    }),
    "];",
    "",
  ];
  mkdirSync(dirname(module), { recursive: true });
  const text = lines.join("\n");
  if (!existsSync(module) || readFileSync(module, "utf8") !== text) {
    writeFileSync(module, text);
  }
}

/** The `_app/` paths of the generic plugin's code routes, e.g. its settings
 * tabs: a project file at one is an override, never offered. */
function genericAppRouteIds(connectDir: string): string[] {
  const file = join(connectDir, "generic-routes.json");
  if (!existsSync(file)) return [];
  return (
    (JSON.parse(readFileSync(file, "utf8")) as { appRoutes?: string[] })
      .appRoutes ?? []
  );
}

/** The router plugin's config: Connect's root and routes, and the project's. */
export function connectRoutesGeneratorConfig(
  connectDir: string,
  projectRoot: string,
  projectRoutes: string,
) {
  const routesDirectory = connectRoutesDirOf(connectDir);
  const fromRoutes = (path: string) => relative(routesDirectory, path);
  // Read on every generation, so dev sees an override added or removed.
  const virtualRouteConfig = () => {
    // A project's _app.tsx replaces Connect's layout; its _app/ routes nest in it.
    const appLayout = findRouteFile(projectRoutes, APP_LAYOUT);
    const appRoutes = join(projectRoutes, APP_LAYOUT);
    const overridden = new Set(
      [
        ...overriddenConnectRoutes(
          join(routesDirectory, APP_LAYOUT),
          appRoutes,
        ),
      ].map((file) => `${APP_LAYOUT}/${file}`),
    );
    return rootRoute("__root.tsx", [
      layout(
        APP_LAYOUT,
        appLayout ? fromRoutes(appLayout) : `${APP_LAYOUT}.tsx`,
        [
          ...mountConnectRoutes(routesDirectory, APP_LAYOUT, overridden),
          ...(existsSync(appRoutes)
            ? [physical("", fromRoutes(appRoutes))]
            : []),
        ],
      ),
      // Dev mounts the folder before it exists; see connectRoutesWatcher.
      ...(existsSync(projectRoutes)
        ? [physical("", fromRoutes(projectRoutes))]
        : []),
    ]);
  };
  const generatedRouteTree = connectRoutesTreeOf(projectRoot, projectRoutes);
  const inProjectRoutes = inRoutesDir(projectRoot, projectRoutes);
  // The router plugin parses a copy of its config; this reaches its generator's.
  const overrides: GeneratorPlugin = {
    name: "ph-connect-route-overrides",
    init: ({ generator }) => {
      Object.defineProperty(generator.config, "virtualRouteConfig", {
        get: virtualRouteConfig,
        configurable: true,
        enumerable: true,
      });
      importConnectRoutesByPackage(generator, generatedRouteTree);
      const relevant = followProjectRoutes(generator, inProjectRoutes);
      useRouteFileSystem(generator);
      coordinateRouteGeneration(generator, generatedRouteTree, relevant);
    },
  };
  // Only hosts/connect/routes/ is offered to other Connects; a host's own folder is not.
  const offers = isDefaultRoutesDir(projectRoot, projectRoutes);
  const offered: GeneratorPlugin = {
    name: "ph-connect-offered-routes",
    onRouteTreeChanged: ({ routeNodes }) => {
      writePackageRoutesModule(projectRoot, projectRoutes, routeNodes, {
        routesDirectory,
        connectAppIds: new Set([
          ...routeFilesIn(join(routesDirectory, APP_LAYOUT)).map(routeIdOf),
          ...genericAppRouteIds(connectDir),
        ]),
      });
    },
  };
  return getConfig(
    {
      target: "react",
      routesDirectory,
      generatedRouteTree,
      // The generator renames its temporary file into place, so it has to be
      // written on the project's drive, not under the current directory.
      tmpDir: join(projectRoot, ".ph", ".tanstack"),
      virtualRouteConfig: virtualRouteConfig(),
      plugins: offers ? [overrides, offered] : [overrides],
      // The project's _app layout and folder are mounted above, not again at
      // the root. Type declarations a tsc emit leaves beside route files are
      // never routes.
      routeFileIgnorePattern: `^(${APP_LAYOUT}(\\.[cm]?[jt]sx?)?|.+\\.d\\.[cm]?ts)$`,
      quoteStyle: "double",
      semicolons: true,
      addExtensions: "js",
      autoCodeSplitting: true,
      disableLogging: true,
      routeTreeFileFooter: [
        'import type { ConnectRouterFor } from "@powerhousedao/connect/router";',
        'declare module "@tanstack/react-router" {',
        "  interface Register {",
        "    router: ConnectRouterFor<typeof routeTree>;",
        "  }",
        "}",
      ],
    },
    projectRoot,
  );
}

// What each route file was last warned about: a warning shows once while it
// holds, and again if it comes back; ph connect build generates three times.
const reported = new Map<string, string>();
function reportDrops(file: string, messages: readonly string[]) {
  const key = messages.join("\n");
  if (reported.get(file) === key) return;
  reported.set(file, key);
  for (const message of messages) console.warn(`[connect] ${message}`);
}

/** Writes the route tree of Connect's and the project's routes; throws on a
 * collision that is not an override, which the router plugin would only log. */
export async function generateConnectRoutes(
  projectRoot: string,
  routesDir: string,
  config = connectRoutesGeneratorConfig(
    connectDirOf(projectRoot),
    projectRoot,
    routesDir,
  ),
  warn?: (message: string) => void,
) {
  mkdirSync(dirname(config.generatedRouteTree), { recursive: true });
  let routeNodes: RouteNodes = [];
  const collect: GeneratorPlugin = {
    name: "ph-connect-route-urls",
    onRouteTreeChanged: (tree) => {
      routeNodes = tree.routeNodes;
    },
  };
  try {
    await new Generator({
      config: { ...config, plugins: [...(config.plugins ?? []), collect] },
      root: projectRoot,
    }).run();
    assertNoSharedUrls(routeNodes);
    assertNoDuplicateRoutes(config.generatedRouteTree);
    const drops = dropsContext(projectRoot, routesDir, config.routesDirectory);
    for (const node of routeNodes) {
      const found = dropsOf(node, drops);
      if (!found) continue;
      if (warn) found.messages.forEach(warn);
      else reportDrops(found.file, found.messages);
    }
  } catch (error) {
    const errors: unknown[] = Array.isArray(error) ? error : [error];
    const message = errors
      .map((e) => (e instanceof Error ? e.message : String(e)))
      .join("\n");
    const shown = relative(projectRoot, routesDir).split(sep).join("/");
    throw new Error(
      `Connect could not mount the routes in ${shown}/:\n${message}`,
      { cause: error },
    );
  }
}

/** Connect's route files, as the generated tree imports them: by Connect's
 * package name, which a project depends on. */
export const CONNECT_ROUTES_SPECIFIER = "@powerhousedao/connect/routes";

// Rewrite before TanStack compares the result with the file on disk. A
// write-time rewrite makes every restart replace an identical tree and can
// trigger a full page reload while the old Studio server is shutting down.
function importConnectRoutesByPackage(generator: Generator, treeFile: string) {
  const build = generator.buildRouteTree.bind(generator);
  const dir = relative(dirname(treeFile), generator.config.routesDirectory);
  const prefix = escapeRegExp(`./${dir.split(sep).join("/")}/`);
  const route = new RegExp(`(["'])${prefix}([^"'\\r\\n]+)\\.js\\1`, "g");
  generator.buildRouteTree = (options) => {
    const result = build(options);
    return {
      ...result,
      routeTreeContent: result.routeTreeContent.replace(
        route,
        `$1${CONNECT_ROUTES_SPECIFIER}/$2$1`,
      ),
    };
  };
}

// Vite can bundle this module into its config and re-evaluate it at every
// restart. All copies in this process must serialize writes to a tree and
// agree which server already validated it. Entries live only as long as
// a write, its server, or the Studio owner that replaces that server.
const routeState = Symbol.for("@powerhousedao/builder-tools/connect-routes/v1");
const processState = globalThis as typeof globalThis & {
  [routeState]?: {
    treeWrites: Map<string, Promise<void>>;
    validatedRoutes: WeakMap<object, string>;
    liveMiddleware: Map<string, number>;
  };
};
const { treeWrites, validatedRoutes, liveMiddleware } = (processState[
  routeState
] ??= {
  treeWrites: new Map<string, Promise<void>>(),
  validatedRoutes: new WeakMap<object, string>(),
  liveMiddleware: new Map<string, number>(),
});

// TanStack combines errors into one message, losing their filesystem codes.
// A cached route that disappears during stat has its own diagnostic.
function routeReadInterrupted(error: unknown) {
  return (
    error instanceof Error &&
    (/File .+ does not exist|expected (?:route file|root route) to exist at |\b(?:ENOENT|ENOTDIR):/.test(
      error.message,
    ) ||
      (routeFileLocked(error) &&
        /, (?:open|read|lstat|stat|scandir)\b/.test(error.message)))
  );
}

function coordinateRouteGeneration(
  generator: Generator,
  tree: string,
  relevant: (path: string) => boolean,
) {
  const run = generator.run.bind(generator);
  // TanStack creates this directory before plugin initialization. Resolve
  // linked project roots once, outside the Vite file event path.
  const key = join(realpathSync.native(dirname(tree)), basename(tree));
  let pending: { events: GeneratorEvent[]; done: Promise<void> } | undefined;
  generator.run = (event = { type: "rerun" }) => {
    // Combine changes only until this generator takes its next snapshot.
    // Edits during the scan must get a fresh turn behind the active write.
    if (pending) {
      pending.events.push(event);
      return pending.done;
    }
    const events = [event];
    const generate = () => {
      pending = undefined;
      return retryRouteIO(routeReadInterrupted, async (first) => {
        if (
          events.length > 1 &&
          !events.some((e) => e.type === "rerun" || relevant(e.path))
        )
          return;
        await run(first && events.length === 1 ? event : undefined);
      });
    };
    const previous = treeWrites.get(key) ?? Promise.resolve();
    const current = previous.then(generate, generate);
    treeWrites.set(key, current);
    const done = current.finally(() => {
      if (treeWrites.get(key) === current) treeWrites.delete(key);
    });
    pending = { events, done };
    return done;
  };
}

type RouteFileSystem = NonNullable<
  ConstructorParameters<typeof Generator>[0]["fs"]
>;

// TanStack's default reader closes only after a successful read. A Windows
// byte-range lock can interrupt readFile after open has already succeeded.
const readRouteFile: RouteFileSystem["readFile"] = async (path) => {
  const handle = await files.open(path, "r").catch((error: unknown) => {
    if (error instanceof Error && "code" in error && error.code === "ENOENT")
      return undefined;
    throw error;
  });
  if (!handle) return "file-not-existing";
  try {
    const stat = await handle.stat({ bigint: true });
    return { stat, fileContent: await handle.readFile("utf8") };
  } finally {
    await handle.close();
  }
};

/** Windows refuses a rename onto a file another process holds open. */
function isHeldOpen(error: unknown) {
  const code = (error as { code?: unknown } | null)?.code;
  return code === "EPERM" || code === "EBUSY" || code === "EACCES";
}

// Allow the same two-second backoff for route batches and temporarily
// locked output files. A slow initial generation must still get a retry.
const ROUTE_IO_PATIENCE_MS = 2000;

async function retryRouteIO(
  interrupted: (error: unknown) => boolean,
  perform: (first: boolean) => Promise<void>,
) {
  let deadline: number | undefined;
  for (let wait = 20; ; wait = Math.min(wait * 2, 400)) {
    try {
      await perform(deadline === undefined);
      return;
    } catch (error) {
      deadline ??= Date.now() + ROUTE_IO_PATIENCE_MS;
      if (!interrupted(error) || Date.now() + wait > deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, wait));
    }
  }
}

// A scanner or a second process can still hold the last tree open on Windows.
function useRouteFileSystem(generator: unknown) {
  const writer = generator as { fs: RouteFileSystem };
  const rename = writer.fs.rename.bind(writer.fs);
  writer.fs = {
    ...writer.fs,
    readFile: readRouteFile,
    rename: (from, to) => retryRouteIO(isHeldOpen, () => rename(from, to)),
  };
}

type RelevanceCheck = {
  isFileRelevantForRouteTreeGeneration: (file: string) => boolean;
};

// A generator drops events outside its last crawl, which may predate the project's folder.
function followProjectRoutes(
  generator: unknown,
  inProjectRoutes: (file: string) => boolean,
) {
  const checker = generator as RelevanceCheck;
  const relevant = checker.isFileRelevantForRouteTreeGeneration.bind(checker);
  checker.isFileRelevantForRouteTreeGeneration = (file) =>
    inProjectRoutes(file) || relevant(file);
  return checker.isFileRelevantForRouteTreeGeneration;
}

// The plugin checks only leaf routes; a layout twice, e.g. settings.tsx, shows as one import name twice.
function assertNoDuplicateRoutes(treeFile: string) {
  const tree = readFileSync(treeFile, "utf8");
  const files = new Map<string, string[]>();
  for (const [, name, file] of tree.matchAll(
    /^import \{ Route as (\w+) \} from "([^"]+)";$/gm,
  )) {
    files.set(name, [...(files.get(name) ?? []), file]);
  }
  const conflicts = [...files.values()].filter((list) => list.length > 1);
  if (conflicts.length === 0) return;
  throw new Error(
    `Conflicting configuration paths were found for a layout route.\nConflicting files: \n ${conflicts.flat().join("\n ")}\n`,
  );
}

// The URL a route serves: its id without pathless `_layout` segments.
const urlOf = (routePath: string) =>
  `/${routePath
    .split("/")
    .filter((segment) => segment && !segment.startsWith("_"))
    .join("/")}`;

// Ids differ when one route is in a layout and the other isn't, e.g. a
// project's settings.tsx and Connect's _app/settings.tsx; the router keeps one.
function assertNoSharedUrls(routeNodes: RouteNodes) {
  const byUrl = new Map<string, string[]>();
  for (const node of routeNodes) {
    if (node._fsRouteType === "pathless_layout" || !node.routePath) continue;
    const url = urlOf(node.routePath);
    byUrl.set(url, [...(byUrl.get(url) ?? []), node.fullPath]);
  }
  const shared = [...byUrl].filter(([, files]) => files.length > 1);
  if (shared.length === 0) return;
  throw new Error(
    shared
      .map(
        ([url, files]) =>
          `More than one route serves ${url}; override Connect's in _app/ instead:\n ${files.join("\n ")}`,
      )
      .join("\n"),
  );
}

/** The object literal after `key:` in `source`, braces balanced; strings aren't parsed. */
function objectAfter(source: string, key: string) {
  const start = source.search(new RegExp(`\\b${key}\\s*:\\s*\\{`));
  if (start < 0) return undefined;
  const open = source.indexOf("{", start);
  let depth = 0;
  for (let i = open; i < source.length; i++) {
    if (source[i] === "{") depth++;
    else if (source[i] === "}" && --depth === 0) {
      return source.slice(open, i + 1);
    }
  }
  return undefined;
}

type DropsContext = {
  projectRoot: string;
  routesDir: string;
  routesDirectory: string;
  connectAppIds: ReadonlySet<string>;
  genericAppIds: ReadonlySet<string>;
};

function dropsContext(
  projectRoot: string,
  routesDir: string,
  routesDirectory: string,
): DropsContext {
  return {
    projectRoot,
    routesDir,
    routesDirectory,
    connectAppIds: new Set(
      routeFilesIn(join(routesDirectory, APP_LAYOUT)).map(routeIdOf),
    ),
    genericAppIds: new Set(
      genericAppRouteIds(dirname(dirname(routesDirectory))),
    ),
  };
}

/** What the router drops from a project route file without a word: a nav item
 * it can't link, and an override without the options of the route it replaces. */
function dropsOf(
  node: { filePath: string; routePath?: string },
  context: DropsContext,
): { file: string; messages: string[] } | undefined {
  const file = join(context.routesDirectory, node.filePath);
  if (!file.startsWith(`${context.routesDir}${sep}`) || !existsSync(file)) {
    return undefined;
  }
  const shown = relative(context.projectRoot, file).split(sep).join("/");
  const source = readFileSync(file, "utf8");
  const messages: string[] = [];
  const staticData = objectAfter(source, "staticData");
  if (node.routePath?.includes("$") && staticData?.match(/\bnav\s*:/)) {
    messages.push(
      `${shown}: staticData.nav is ignored on ${node.routePath}, whose params the sidebar can't fill in.`,
    );
  }
  const appDir = join(context.routesDir, APP_LAYOUT);
  if (file.startsWith(`${appDir}${sep}`)) {
    const id = routeIdOf(relative(appDir, file).split(sep).join("/"));
    const connectFile = `@powerhousedao/connect/routes/${APP_LAYOUT}/${id}`;
    if (context.connectAppIds.has(id) && !source.includes(`"${connectFile}"`)) {
      messages.push(
        `${shown} replaces Connect's route without its options, so what Connect sets on it (loader, search params, pending view, title) is dropped; spread them: import { options } from "${connectFile}".`,
      );
    }
    if (
      context.genericAppIds.has(id) &&
      !source.includes("genericSettingsTabs")
    ) {
      const tab = id.split("/").at(-1);
      messages.push(
        `${shown} replaces a settings tab without its options, so the tab isn't listed; spread genericSettingsTabs["${tab}"] from "@powerhousedao/connect/generic".`,
      );
    }
  }
  return { file, messages };
}

// TanStack logs rejections in every watchChange call. A burst can share
// one scan, so let the first notification report it and let the others
// wait for that same scan. Build checks and direct callers still reject.
const reportWatchBatches: GeneratorPlugin = {
  name: "ph-connect-watch-batches",
  init: ({ generator }) => {
    const run = generator.run.bind(generator);
    const following = new WeakMap<Promise<void>, Promise<void>>();
    generator.run = (event) => {
      const scan = run(event);
      if (!event || event.type === "rerun") return scan;
      const pending = following.get(scan);
      if (pending) return pending;
      following.set(
        scan,
        scan.catch(() => {}),
      );
      return scan;
    };
  },
};

/** Warns, as Studio regenerates the tree, about each route file it rewrites. */
function dropsPlugin(
  projectRoot: string,
  routesDir: string,
  routesDirectory: string,
): GeneratorPlugin {
  const context = dropsContext(projectRoot, routesDir, routesDirectory);
  return {
    name: "ph-connect-silent-drops",
    afterTransform: ({ node }) => {
      const found = dropsOf(node, context);
      if (found) reportDrops(found.file, found.messages);
    },
  };
}

function escapeRegExp(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Generates the tree when the project has routes. Without them, a tree there
 * is rewritten with Connect's routes only, never removed: Studio routes
 * through it, and a removed folder's routes leave it, as tsc needs. */
export async function syncConnectRoutes(
  projectRoot: string,
  routesDir = resolveConnectRoutesDir(projectRoot),
) {
  if (routesDir) {
    await generateConnectRoutes(projectRoot, routesDir);
    return;
  }
  rmSync(join(projectRoot, PACKAGE_ROUTES_MODULE), { force: true });
  if (existsSync(join(projectRoot, CONNECT_ROUTES_GEN))) {
    await generateConnectRoutes(
      projectRoot,
      join(projectRoot, HOST_ROUTES_DIR),
    );
  }
}

function connectDirOf(projectRoot: string) {
  return dirname(
    resolvePackage("@powerhousedao/connect/package.json", projectRoot),
  );
}

/** What Connect's route files import, besides each other. */
export const CONNECT_ROUTE_FILE_DEPS = [
  "@tanstack/react-router",
  "@powerhousedao/connect-core/router",
  "@powerhousedao/connect/route-views",
];

const IN_NODE_MODULES = /[\\/]node_modules[\\/]/;

/**
 * The `optimizeDeps.include` entries an installed Connect's route files need.
 *
 * Connect and core ship their route files as `.tsx`, which Vite never
 * pre-bundles, so the dev server serves them as they are. Vite also discovers
 * no dependency for a module inside node_modules, so their bare imports load
 * unbundled too, and the CommonJS packages under the router
 * (use-sync-external-store, safe-stable-stringify) then fail in the browser.
 * Pre-bundling these by Connect's name gives the route files the copies they
 * resolve to; core need not be resolvable from the project. A Connect outside
 * node_modules (the monorepo, a linked checkout) is source to Vite, so its
 * imports are discovered and pre-bundled anyway.
 */
export function connectRouteFileDeps(connectDir: string): string[] {
  if (!IN_NODE_MODULES.test(connectDir)) return [];
  return CONNECT_ROUTE_FILE_DEPS.map(
    (dep) => `@powerhousedao/connect > ${dep}`,
  );
}

/** Mounts a project's routes folder over Connect's routes; without one,
 * Connect keeps its prebuilt tree and no router plugin runs. Dev may pass a
 * folder that does not exist yet: it is mounted once it does. */
export function connectRoutes(
  projectRoot: string,
  routesDir: string | false | undefined = resolveConnectRoutesDir(projectRoot),
  studio?: object,
): ConnectRoutes {
  const connectDir = connectDirOf(projectRoot);
  const find = ROUTE_TREE_FIND;
  const include = connectRouteFileDeps(connectDir);
  if (!routesDir) {
    // The project's tree is left alone: a running Studio may route through it.
    // Connect's prebuilt tree, for core's types' specifier too.
    return {
      aliases: [{ find, replacement: join(connectDir, "dist/route-tree.js") }],
      plugins: [],
      dedupe: [],
      include,
    };
  }
  const config = connectRoutesGeneratorConfig(
    connectDir,
    projectRoot,
    routesDir,
  );
  mkdirSync(dirname(config.generatedRouteTree), { recursive: true });
  const { check, watcher, trackRouter } = routeTreePlugins(
    projectRoot,
    routesDir,
    config,
    studio,
  );
  return {
    aliases: [
      { find, replacement: config.generatedRouteTree },
      // Connect's route files compile in the project's build; their views are
      // Connect's dist, not the sources its tsconfig paths name in the monorepo.
      {
        find: /^@powerhousedao\/connect\/route-views$/,
        replacement: join(connectDir, "dist/route-views.js"),
      },
    ],
    plugins: [
      check,
      // Before react(): it splits route files ahead of the JSX transform.
      trackRouter(
        tanstackRouter({
          ...config,
          plugins: [
            ...(config.plugins ?? []),
            dropsPlugin(projectRoot, routesDir, config.routesDirectory),
            reportWatchBatches,
          ],
        }),
      ),
      watcher,
    ],
    dedupe: ["@tanstack/react-router"],
    include,
  };
}

// Vite's initial crawl can absorb adds and removals even after "ready" and
// restart(). Check just the project route directories once a second. When
// polling, Vite calls unwatchFile(path) on close, which can remove another
// server's subscription. Give each server its own check instead.
function folderStamp(info?: BigIntStats) {
  return info && [info.ino, info.mtimeNs, info.ctimeNs].join("/");
}

function routeFolders(routesDir: string) {
  const folders = new Map<string, string | undefined>();
  function visit(dir: string) {
    const info = statSync(dir, { bigint: true, throwIfNoEntry: false });
    folders.set(dir, folderStamp(info));
    if (!info?.isDirectory()) return;
    for (const entry of routeEntries(dir)) {
      if (entry.isDirectory() && isRouteEntry(entry.name))
        visit(join(dir, entry.name));
    }
  }
  visit(routesDir);
  return folders;
}

/** Dev: rewrites the tree as files and folders under the routes folder come and
 * go, the folder itself included; the router plugin follows the tree. */
export function connectRoutesWatcher(
  projectRoot: string,
  routesDir: string,
  config: ReturnType<typeof connectRoutesGeneratorConfig>,
): Plugin {
  return routeTreePlugins(projectRoot, routesDir, config).watcher;
}

// The generator can combine several filesystem errors into one Error without
// a code. Never turn a collision or a malformed route into a successful build.
function routeFileLocked(error: unknown): boolean {
  if (Array.isArray(error))
    return error.length > 0 && error.every(routeFileLocked);
  if (!(error instanceof Error)) return false;
  if (error instanceof AggregateError) return routeFileLocked(error.errors);
  if (error.cause !== undefined) return routeFileLocked(error.cause);
  if (isHeldOpen(error)) return true;
  // TanStack joins failures with a comma. A comma in a quoted file name
  // does not end the diagnostic. Require a lock for every failed route.
  return error.message
    .split(/(?<='),|,(?=(?:EBUSY|EPERM|EACCES):)/)
    .every((message) =>
      /^(?:EPERM|EBUSY|EACCES): [^,\n]*, (?:open|read|lstat|stat|scandir|rename|write|unlink)(?: '[^\r\n]*')?$/.test(
        message,
      ),
    );
}

function routeTreePlugins(
  projectRoot: string,
  routesDir: string,
  config: ReturnType<typeof connectRoutesGeneratorConfig>,
  studio?: object,
) {
  const inRoutes = inRoutesDir(projectRoot, routesDir);
  const sessions = new WeakMap<
    Environment,
    {
      accept(): void;
      start(): Promise<void> | undefined;
      close(): Promise<void>;
      recover(error: unknown): boolean;
    }
  >();
  // Vite does not include watchChange in its shutdown barrier. TanStack
  // runs its own generator there, independently of our directory watcher.
  // Tie each change to the environment that started it: a replacement
  // server can already be writing the same tree when this one closes.
  const changes = new WeakMap<Environment, Set<Promise<unknown>>>();
  const closing = new WeakSet<Environment>();
  function trackRouter(router: Plugin | Plugin[]) {
    return [router].flat().map((plugin) => {
      const hook = plugin.watchChange;
      if (!hook) return plugin;
      const handler = typeof hook === "function" ? hook : hook.handler;
      const tracked: Plugin["watchChange"] = async function (id, event) {
        const owner = this.environment;
        if (closing.has(owner)) return;
        let pending = changes.get(owner);
        if (!pending) {
          pending = new Set();
          changes.set(owner, pending);
        }
        const task = Promise.resolve(handler.call(this, id, event));
        pending.add(task);
        try {
          await task;
        } finally {
          pending.delete(task);
        }
      };
      return {
        ...plugin,
        watchChange:
          typeof hook === "function" ? tracked : { ...hook, handler: tracked },
      };
    });
  }
  const check: Plugin = {
    name: "ph-connect-routes-check",
    async buildStart() {
      try {
        await generateConnectRoutes(projectRoot, routesDir, config);
      } catch (error) {
        if (!sessions.get(this.environment)?.recover(error)) throw error;
      }
      sessions.get(this.environment)?.accept();
    },
  };
  const watcher: Plugin = {
    name: "ph-connect-routes-watcher",
    apply: "serve",
    configureServer(server) {
      const { logger } = server.config;
      const tree = config.generatedRouteTree;
      // Studio preserves its scheduler. Vite preserves its HTTP middleware
      // stack, but in middleware mode validates a replacement before the
      // swap. Only a still-live server can vouch for that configuration.
      const owner = () => studio ?? server.middlewares;
      const source = JSON.stringify([
        server.config.configFile,
        tree,
        routesDir,
        config.routesDirectory,
      ]);
      const middleware =
        !studio && server.config.server.middlewareMode ? source : undefined;
      let checked = false;
      const events = ["add", "unlink", "addDir", "unlinkDir"] as const;
      const { watcher } = server;
      let closed = false;
      let started = false;
      let queued = false;
      let queue = Promise.resolve();
      const watching = server.config.server.watch !== null;
      let folders: ReturnType<typeof routeFolders> | undefined;
      let timer: NodeJS.Timeout | undefined;
      let retryPending = false;
      let reportedLock = false;

      function retry(error: unknown) {
        if (closed || !watching || !routeFileLocked(error)) return false;
        retryPending = true;
        if (!reportedLock) {
          reportedLock = true;
          logger.warn(
            `[connect] Route files are busy. Studio will retry automatically. ${String(error)}`,
          );
        }
        return true;
      }

      if (watching) {
        try {
          folders = routeFolders(routesDir);
        } catch (error) {
          if (!retry(error)) throw error;
        }
      }

      function schedule() {
        if (closed || queued) return;
        queued = true;
        queue = queue
          .then(async () => {
            queued = false;
            if (closed) return;
            retryPending = false;
            if (watching) folders = routeFolders(routesDir);
            await generateConnectRoutes(projectRoot, routesDir, config);
            reportedLock = false;
          })
          .catch((error: unknown) => {
            if (!closed && !retry(error)) {
              reportedLock = false;
              logger.error(
                `[connect] ${error instanceof Error ? error.message : String(error)}`,
              );
            }
          });
      }

      async function check() {
        if (!watching) return;
        // A failed write can leave every directory stamp unchanged. Keep
        // the retry independent of further file events and stop it at close.
        if (retryPending) schedule();
        const before = folders;
        for (const [dir, stamp] of before ?? []) {
          const info = await stat(dir, { bigint: true }).catch(() => undefined);
          if (before !== folders) break;
          if (stamp !== folderStamp(info)) {
            schedule();
            break;
          }
        }
        if (!closed) timer = setTimeout(() => void check(), 1000).unref();
      }

      const onEvent = (file: string) => {
        if (inRoutes(file)) schedule();
      };
      for (const event of events) watcher.on(event, onEvent);
      sessions.set(server.environments.client, {
        accept() {
          if (!watching || closed || checked) return;
          checked = true;
          if (middleware)
            liveMiddleware.set(
              middleware,
              (liveMiddleware.get(middleware) ?? 0) + 1,
            );
          else validatedRoutes.set(owner(), source);
        },
        recover(error) {
          const resuming = middleware
            ? liveMiddleware.has(middleware)
            : validatedRoutes.get(owner()) === source;
          if (resuming && existsSync(tree) && retry(error)) return true;
          if (middleware && !checked) {
            // Vite discards a rejected middleware server without closing it.
            // Its close waits for this buildStart, so let the hook reject first.
            void server.close().catch((cause: unknown) => {
              logger.error(
                `[connect] Failed to close rejected server: ${String(cause)}`,
              );
            });
          }
          return false;
        },
        start() {
          if (started || closed) return;
          started = true;
          // The standalone watcher can start after TanStack's scan and
          // miss an edit already reflected in its first directory stamps.
          // The full plugin already ran its own buildStart check.
          if (watching && !checked) schedule();
          void check();
          return queue;
        },
        close() {
          if (closed) return queue;
          closed = true;
          if (checked && middleware) {
            const count = liveMiddleware.get(middleware) ?? 0;
            if (count > 1) liveMiddleware.set(middleware, count - 1);
            else liveMiddleware.delete(middleware);
          }
          folders = undefined;
          clearTimeout(timer);
          for (const event of events) watcher.off(event, onEvent);
          return queue;
        },
      });
    },
    buildStart: {
      order: "post",
      sequential: true,
      handler() {
        return sessions.get(this.environment)?.start();
      },
    },
    async closeBundle() {
      const owner = this.environment;
      closing.add(owner);
      await Promise.all([
        sessions.get(owner)?.close(),
        Promise.allSettled([...(changes.get(owner) ?? [])]),
      ]);
    },
  };
  return { check, watcher, trackRouter };
}

const ROUTER_PACKAGES =
  /[\\/]node_modules[\\/]@tanstack[\\/](react-router|router-core|history|react-store|store)[\\/]/;

/** One chunk for the router and the project's route configs, which the split
 * route components would otherwise spread over several shared chunks. */
export function connectRouterChunkGroups(routesDir?: string | false) {
  // Module ids use forward slashes on every platform.
  const routes = routesDir && normalizePath(join(routesDir, sep));
  return [
    // Its own chunk: the entry imports it, and must not load the router with it.
    { name: "preload-helper", test: /vite[\\/]preload-helper/, priority: 1 },
    // Shared with non-router libraries, which must not load the router for it.
    {
      name: "use-sync-external-store",
      test: /[\\/]node_modules[\\/]use-sync-external-store[\\/]/,
      priority: 1,
    },
    {
      name: "router",
      test: (id: string) =>
        ROUTER_PACKAGES.test(id) ||
        (!!routes && id.startsWith(routes) && !id.includes("tsr-split")),
    },
  ];
}
