import { viteCommonjs } from "@originjs/vite-plugin-commonjs";
import type { ProcessorFactoryBuilder } from "../types.js";
import type { SubgraphClass } from "../graphql/types.js";
import type {
  DocumentModelModule,
  UpgradeManifest,
} from "@powerhousedao/shared/document-model";
import { getCodegenStatusRegistry } from "@powerhousedao/shared/processors";
import { childLogger, type ILogger } from "document-model";
import { realpathSync } from "node:fs";
import { realpath, stat } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { readPackage } from "read-pkg";
import type { Logger, PluginOption, ViteDevServer } from "vite";
import {
  createIdResolver,
  createLogger,
  createServer,
  isRunnableDevEnvironment,
} from "vite";
import { extractDocumentModelEntry } from "./document-model-detection.js";
import { type ScalarExport, scalarExportsOf } from "./scalar-exports.js";
import { extractSubgraphs } from "./subgraph-extraction.js";
import {
  BUILT_PIECE_LIST,
  PIECES_SUBPATH,
  packageRootOf,
  pieceListLocation,
  piecesFromListModule,
} from "./pieces.js";
import type {
  DocumentModelEntry,
  ISubscribablePackageLoader,
  ISubscriptionOptions,
  PackagePieceEntry,
} from "./types.js";
import {
  PACKAGE_MODULE_FAILED,
  debounce,
  extractUpgradeManifests,
  failedLoadHeader,
  isSubpath,
} from "./util.js";
import { ViteSourceFiles, type MissingImport } from "./vite-source-files.js";
import { runDetached, type ReportError } from "../utils/detached.js";

export function createViteLogger(logger: ILogger, prefix = "") {
  const customLogger = createLogger("info", {
    prefix,
  });
  // Wrapped rather than assigned: the logger methods are bound to their own
  // instance, and re-homing them onto Vite's logger object made every Vite
  // log line throw.
  //
  // Vite's text goes through as a replacement, never as the format string: it
  // is somebody else's prose, not a template. `ILogger` substitutes `@token`,
  // and Vite log lines are full of npm scopes, so `pre-transforming
  // @powerhousedao/design-system` came out as `pre-transforming
  // null/design-system`. Substituting into `@line` instead emits it verbatim.
  //
  // Vite's second argument is dropped for the same reason. It is `LogOptions`
  // -- `{ clear, timestamp }` -- and forwarding it made it the replacement for
  // whatever `@token` the line happened to contain, or got appended as JSON.
  // Only `error` keeps it, where it carries the error itself.
  customLogger.info = (msg) => logger.info("@line", msg);
  customLogger.warn = (msg) => logger.warn("@line", msg);
  customLogger.error = (msg, options) =>
    options?.error
      ? logger.error("@line", msg, options.error)
      : logger.error("@line", msg);
  return customLogger;
}

export interface VitePackageLoaderOptions {
  /** Modules, as paths or file URLs, whose dependencies a package the project
   * does not install may resolve from. This loader's own module always is. */
  resolveFrom?: string[];
  reportError?: ReportError;
}

interface LoadedModule {
  id: string;
  namespace: Record<string, unknown>;
}

const FILE_EVENTS = ["change", "add", "unlink"] as const;

// Vite's chokidar drops a "change" for a path that already changed in the
// last 50ms, and never emits it later. A reload must start after that window,
// or a second quick write to the same file is read stale and never reloaded.
const WATCHER_CHANGE_THROTTLE_MS = 50;

export class VitePackageLoader implements ISubscribablePackageLoader {
  private readonly logger = childLogger(["reactor-api", "vite-loader"]);

  private readonly vite: ViteDevServer;

  private readonly importers: string[];

  readonly #reportError?: ReportError;

  // One watcher listener per event for every subscription, so Vite's watcher
  // stays under its listener limit however many packages are watched.
  readonly #fileListeners = new Set<(changedPath: string) => void>();

  readonly #importedFiles = new ViteSourceFiles(
    (event, file) => {
      // Vite's resolver and plugins also need the event. Invalidating only the
      // SSR module graph would leave a deleted package entry resolvable.
      void runDetached(
        "Reconciling package files",
        () => this.vite.watcher.emit(event, file),
        { logger: this.logger, report: this.#reportError },
      );
    },
    (file) => fileKey(physicalPath(file)),
  );
  readonly name = "VitePackageLoader";

  static build(vite: ViteDevServer, options?: VitePackageLoaderOptions) {
    return new VitePackageLoader(vite, options);
  }

  constructor(vite: ViteDevServer, options: VitePackageLoaderOptions = {}) {
    this.vite = vite;
    this.importers = [...(options.resolveFrom ?? []), import.meta.url].map(
      (from) => (from.startsWith("file:") ? fileURLToPath(from) : from),
    );
    this.#reportError = options.reportError;
  }

  // The project first, then the host's own dependencies. A bare name or a path
  // Vite cannot resolve is a package without that module, not an error.
  async #resolve(identifier: string, subpath: string) {
    const aliased = path.isAbsolute(identifier)
      ? undefined
      : this.aliasedRoot(identifier);
    const specifier = path.posix.join(
      toSlashes(this.watchRoot(identifier) ?? aliased ?? identifier),
      subpath,
    );
    const bare = !aliased && !path.isAbsolute(identifier);
    const importers = bare ? [undefined, ...this.importers] : [undefined];
    const container = this.vite.environments.ssr.pluginContainer;
    for (const importer of importers) {
      try {
        const resolved = await container.resolveId(specifier, importer);
        if (resolved && !resolved.external) return resolved.id;
      } catch (e) {
        this.logger.debug("Could not resolve @specifier: @error", specifier, e);
      }
    }
    return undefined;
  }

  // Resolved before it is loaded, so only a module that exists and fails is
  // reported and thrown; one a package does not have is a debug-level miss.
  async #load(
    identifier: string,
    subpath: string,
    kind: string,
  ): Promise<LoadedModule | undefined> {
    const id = await this.#resolve(identifier, subpath);
    if (id === undefined) {
      this.#rememberMissing(identifier, subpath);
      this.logger.debug("No @subpath module in @pkg", subpath, identifier);
      return undefined;
    }
    const started = BigInt(Date.now()) * 1_000_000n;
    try {
      const namespace = (await this.vite.ssrLoadModule(id)) as Record<
        string,
        unknown
      >;
      this.#rememberImports(identifier, subpath, id, started);
      return { id, namespace };
    } catch (e) {
      // Invalidation can remove the only edge to an unresolved import.
      this.#rememberImports(identifier, subpath, id, started, true);
      // A missing import can drop its graph edge. When the file returns,
      // Vite can no longer follow that edge to clear the cached SSR error.
      const graph = this.vite.environments.ssr.moduleGraph;
      const entry = graph.getModuleById(id);
      if (entry?.ssrError) {
        const failed = new Set([entry]);
        for (const module of failed) {
          for (const child of module.importedModules) {
            if (child.ssrError) failed.add(child);
          }
          graph.invalidateModule(module);
        }
      }
      const message = e instanceof Error ? e.message : String(e);
      this.logger.error(
        `${failedLoadHeader(kind)}\n  @id: @error`,
        identifier,
        id,
        message,
      );
      // Tagged: vite's own code can read as a package without the module.
      throw Object.assign(
        new Error(`Failed to load ${id}: ${message}`, { cause: e }),
        { code: PACKAGE_MODULE_FAILED },
      );
    }
  }

  // A package may gain its first scalars, processors or models after startup.
  // Track the files Vite could resolve without scanning a project directory.
  #rememberMissing(identifier: string, subpath: string) {
    if (!this.watchRoot(identifier)) return;
    const folder = this.sourcePath(identifier, subpath);
    const candidates = new Set<string>();
    for (const file of importCandidates(
      folder,
      this.vite.config.resolve.extensions,
    )) {
      candidates.add(file);
    }
    this.#importedFiles.missing(folder, candidates);
  }

  #rememberImports(
    identifier: string,
    folder: string,
    id: string,
    started: bigint,
    failed = false,
  ) {
    const root = this.watchRoot(identifier);
    if (!root) return;
    const entry = this.vite.environments.ssr.moduleGraph?.getModuleById(id);
    if (!entry) return;
    const files = new Set<string>();
    const missingImports: MissingImport[] = [];
    const unresolved = new Set<string>();
    const seen = new Set([entry]);
    for (const node of seen) {
      const file = node.file && toSlashes(node.file);
      if (file) {
        if (!localSource(root, file)) continue;
        files.add(file);
      }
      for (const child of node.importedModules) {
        seen.add(child);
        if (!failed || !file || child.transformResult) continue;
        // An unresolved tsconfig path or package imports entry can retain
        // only its original specifier. Let the SSR resolver choose the file.
        const specifier = child.url;
        if (
          specifier &&
          !/^[./\0]|^[\w+.-]+:/.test(specifier) &&
          (specifier.startsWith("#") ||
            this.vite.config.resolve.tsconfigPaths) &&
          !path.isAbsolute(child.file ?? "")
        ) {
          missingImports.push({
            importer: file,
            specifier,
            resolve: () =>
              resolveMissingImport(this.vite, root, specifier, file),
          });
        }
        if (!child.file) continue;
        const stem = unresolvedPath(
          file,
          child.file,
          child.url,
          this.vite.config.root,
        );
        if (!stem || !localSource(root, stem)) continue;
        for (const candidate of importCandidates(
          stem,
          this.vite.config.resolve.extensions,
        )) {
          files.add(candidate);
          unresolved.add(candidate);
        }
      }
    }
    this.#importedFiles.replace(
      this.sourcePath(identifier, folder),
      entry.file ? toSlashes(entry.file) : undefined,
      files,
      {
        state: failed ? "failed" : "loaded",
        unresolved,
        missingImports,
        // Both a native invalidation mid-load and a failed transform can
        // clear transformResult before these files are first observed.
        started,
      },
    );
  }

  #matches(folder: string, file: string) {
    return (
      isSubpath(folder, file) ||
      this.#importedFiles.includes(folder, toSlashes(file))
    );
  }

  watchRoot(identifier: string): string | undefined {
    const root = path.isAbsolute(identifier)
      ? identifier
      : this.aliasedRoot(identifier);
    return root && path.isAbsolute(root) ? physicalPath(root) : undefined;
  }

  private sourcePath(identifier: string, folder: string): string {
    return path.posix.join(
      toSlashes(this.watchRoot(identifier) ?? identifier),
      folder,
    );
  }

  // The dev server aliases the local project by its own package name, so a
  // package that is this project is rooted at the source tree vite serves.
  private aliasedRoot(identifier: string): string | undefined {
    const alias = this.vite.config.resolve.alias;
    const entries = Array.isArray(alias) ? alias : [];
    const hit = entries.find((entry) => entry.find === identifier);
    return typeof hit?.replacement === "string" ? hit.replacement : undefined;
  }

  // What a declared piece path is relative to. Not the module vite loaded: a
  // list read from source still points at the built output beside it.
  private pieceRoot(identifier: string, listId?: string): string | undefined {
    if (!path.isAbsolute(identifier)) {
      const aliased = this.aliasedRoot(identifier);
      if (aliased) return aliased;
      // A built list resolved from wherever the package is installed.
      if (listId) return packageRootOf(path.dirname(listId));
    }
    try {
      return pieceListLocation(identifier).root;
    } catch {
      return undefined;
    }
  }

  // Vite represents live module bindings as getters. Only materialize a namespace
  // that the SSR graph identifies by reference, preserving validation of user maps.
  private documentExports({ id, namespace }: LoadedModule) {
    const { indexes } = namespace;
    if (
      !indexes ||
      typeof indexes !== "object" ||
      Object.getOwnPropertyDescriptor(indexes, Symbol.toStringTag)?.value !==
        "Module"
    )
      return namespace;
    const entry = this.vite.environments.ssr.moduleGraph.getModuleById(id);
    if (!entry || entry.ssrModule !== namespace) return namespace;
    const modules = new Set(entry.importedModules);
    for (const dependency of modules) {
      if (dependency.ssrModule === indexes)
        return { ...namespace, indexes: { ...indexes } };
      for (const child of dependency.importedModules) modules.add(child);
    }
    return namespace;
  }

  async loadDocumentModels(identifier: string): Promise<DocumentModelModule[]> {
    return (await this.loadDocumentModelEntry(identifier)).documentModels;
  }

  async loadDocumentModelEntry(
    identifier: string,
  ): Promise<DocumentModelEntry> {
    this.logger.debug(
      "Loading document models from",
      this.sourcePath(identifier, "document-models"),
    );
    const loaded = await this.#load(
      identifier,
      "document-models",
      "document models",
    );
    if (!loaded) return { documentModels: [] };

    const entry = extractDocumentModelEntry(
      identifier,
      this.documentExports(loaded),
    );
    this.logger.verbose(
      `  ➜  Loaded ${entry.documentModels.length} Document Models from: ${identifier}`,
    );
    return entry;
  }

  async loadUpgradeManifests(
    identifier: string,
  ): Promise<UpgradeManifest<readonly number[]>[]> {
    // Projects generated before the aggregate index re-exported the
    // manifests only expose them at document-models/upgrade-manifests.
    for (const subpath of [
      "document-models",
      "document-models/upgrade-manifests",
    ]) {
      const loaded = await this.#load(identifier, subpath, "upgrade manifests");
      if (!loaded) continue;
      const manifests = extractUpgradeManifests(loaded.namespace);
      if (manifests.length > 0) {
        this.logger.verbose(
          `  ➜  Loaded ${manifests.length} Upgrade Manifests from: ${identifier}`,
        );
        return manifests;
      }
    }
    return [];
  }

  async loadSubgraphs(identifier: string): Promise<SubgraphClass[]> {
    this.logger.verbose(
      "Loading subgraphs from",
      this.sourcePath(identifier, "subgraphs"),
    );
    const loaded = await this.#load(identifier, "subgraphs", "subgraphs");
    if (!loaded) return [];

    const subgraphs = extractSubgraphs(loaded.namespace);

    this.logger.debug(
      `  ➜  Loaded ${subgraphs.length} Subgraphs from: ${identifier}`,
    );

    return subgraphs;
  }

  async loadScalars(identifier: string): Promise<ScalarExport[]> {
    this.logger.verbose(
      "Loading scalars from",
      this.sourcePath(identifier, "scalars"),
    );
    const loaded = await this.#load(identifier, "scalars", "scalars");
    if (!loaded) return [];
    const scalars = scalarExportsOf(loaded.namespace);
    this.logger.debug(
      `  ➜  Loaded ${scalars.length} Scalars from: ${identifier}`,
    );
    return scalars;
  }

  async loadProcessors(
    identifier: string,
  ): Promise<ProcessorFactoryBuilder | null> {
    this.logger.verbose(
      "Loading processors from",
      this.sourcePath(identifier, "processors"),
    );
    const loaded = await this.#load(identifier, "processors", "processors");
    const factory = loaded?.namespace.processorFactory;
    if (typeof factory === "function") {
      this.logger.verbose(`  ➜  Loaded Processor Factory from: ${identifier}`);
      return factory as ProcessorFactoryBuilder;
    }

    this.logger.verbose(`  ➜  No Processor Factory found for: ${identifier}`);
    return null;
  }

  // The list only, never a piece: in dev it is usually the TypeScript source,
  // and what it names is still the built bundle a worker will load.
  async loadPieces(identifier: string): Promise<PackagePieceEntry[]> {
    this.logger.verbose(
      "Loading pieces from",
      this.sourcePath(identifier, PIECES_SUBPATH),
    );
    const loaded = await this.#load(identifier, PIECES_SUBPATH, "pieces");
    if (!loaded) return [];

    const root = this.pieceRoot(identifier, loaded.id);
    if (root === undefined) {
      this.logger.debug(`  ➜  No package root found for: ${identifier}`);
      return [];
    }

    const pieces = piecesFromListModule(loaded.namespace, {
      root,
      identifier,
      logger: this.logger,
    });
    this.logger.debug(
      `  ➜  Loaded ${pieces.length} Pieces from: ${identifier}`,
    );
    return pieces;
  }

  // One detached reload per burst of file events. "add" and "unlink" too, or a
  // removed entry never reports empty and its registrations leak. Once
  // unsubscribed, no pending or running reload reaches `handler`, and a
  // failed load leaves the last good set.
  #watch<T>(
    label: string,
    reported: { pkg: string; kind: string },
    matches: (changedPath: string) => unknown,
    load: () => Promise<T>,
    handler: (value: T) => void,
    options?: ISubscriptionOptions,
  ): () => void {
    let subscribed = true;
    // Vite's no-op watcher keeps its listeners even after the middleware
    // server closes. Check the runner before delivering queued work too.
    const ssr = this.vite.environments.ssr;
    const runner = isRunnableDevEnvironment(ssr) ? ssr.runner : undefined;
    const watching = () =>
      !runner?.isClosed() &&
      this.vite.watcher.listenerCount("change", this.#events.change) > 0;
    const active = () => subscribed && watching();
    // Read by reactor-mcp's getCodegenStatus, e.g. for broken generated code.
    const report = (failure?: string) =>
      getCodegenStatusRegistry().reportLoad(
        reported.pkg,
        reported.kind,
        failure,
      );
    const changed = new Set<string>();
    let loading = false;
    const reloadOnce = debounce(
      () =>
        runDetached(
          label,
          async () => {
            if (!active() || loading) return;
            loading = true;
            let value: T;
            try {
              // Another loader can cache an intermediate save before the
              // watcher coalesces the final change. Reopen those files now.
              for (const file of changed)
                this.vite.environments.ssr.moduleGraph?.onFileChange(file);
              changed.clear();
              value = await load();
            } catch (e) {
              if (!active() || changed.size) return;
              if ((e as NodeJS.ErrnoException).code === PACKAGE_MODULE_FAILED) {
                report(`[${this.name}] ${(e as Error).message}`);
                return;
              }
              throw e;
            } finally {
              loading = false;
              // An edit may have arrived and finished debouncing during
              // evaluation. Discard this result and reopen the latest graph.
              if (active() && changed.size) void reloadOnce();
            }
            if (!active() || changed.size) return;
            report();
            handler(value);
          },
          { logger: this.logger, report: this.#reportError },
        ),
      Math.max(options?.debounce ?? 100, WATCHER_CHANGE_THROTTLE_MS),
    );
    const listener = (changedPath: string) => {
      if (!active() || !matches(changedPath)) return;
      changed.add(toSlashes(changedPath));
      void reloadOnce();
    };
    if (this.#fileListeners.size === 0) {
      for (const event of FILE_EVENTS) {
        this.vite.watcher.on(event, this.#events[event]);
      }
      this.#importedFiles.start(watching);
    }
    this.#fileListeners.add(listener);

    return () => {
      subscribed = false;
      changed.clear();
      reloadOnce.cancel();
      if (!this.#fileListeners.delete(listener)) return;
      if (this.#fileListeners.size > 0) return;
      this.#importedFiles.pause();
      for (const event of FILE_EVENTS) {
        this.vite.watcher.off(event, this.#events[event]);
      }
    };
  }

  readonly #dispatchFileEvent = (changedPath: string) => {
    const file = toSlashes(physicalPath(changedPath));
    const changed = toSlashes(changedPath);
    const paths = this.#importedFiles.observed(fileKey(file), changed);
    paths.add(file);
    for (const spelling of paths) {
      if (spelling !== changed)
        this.vite.environments.ssr.moduleGraph?.onFileChange(spelling);
      for (const listener of this.#fileListeners) listener(spelling);
    }
  };

  // Without HMR Vite invalidates the SSR graph on changes only. A deletion
  // or later creation must also evict the old module and its importers.
  readonly #dispatchPresenceChange = (changedPath: string) => {
    this.vite.environments.ssr.moduleGraph.onFileChange(toSlashes(changedPath));
    this.#dispatchFileEvent(changedPath);
  };

  readonly #events = {
    change: this.#dispatchFileEvent,
    add: this.#dispatchPresenceChange,
    unlink: this.#dispatchPresenceChange,
  };

  private indexSources(identifier: string) {
    return [
      this.sourcePath(identifier, "document-models"),
      this.sourcePath(identifier, "indexes"),
      this.sourcePath(identifier, "scalars"),
    ];
  }

  onDocumentModelsChange(
    identifier: string,
    handler: (documentModels: DocumentModelModule[]) => void,
    options?: ISubscriptionOptions,
  ): () => void {
    const watched = this.indexSources(identifier);
    return this.#watch(
      `Reloading the document models of ${identifier}`,
      { pkg: identifier, kind: "document models" },
      (changedPath) => watched.some((dir) => this.#matches(dir, changedPath)),
      () => this.loadDocumentModels(identifier),
      handler,
      options,
    );
  }

  onSubgraphsChange(
    identifier: string,
    handler: (subgraphs: SubgraphClass[]) => void,
    options?: ISubscriptionOptions,
  ): () => void {
    const watched = [
      this.sourcePath(identifier, "subgraphs"),
      ...this.indexSources(identifier),
    ];
    return this.#watch(
      `Reloading the subgraphs of ${identifier}`,
      { pkg: identifier, kind: "subgraphs" },
      (changedPath) => watched.some((dir) => this.#matches(dir, changedPath)),
      () => this.loadSubgraphs(identifier),
      handler,
      options,
    );
  }

  onScalarsChange(
    identifier: string,
    handler: (scalars: ScalarExport[]) => void,
    options?: ISubscriptionOptions,
  ): () => void {
    const scalarsPath = this.sourcePath(identifier, "scalars");
    return this.#watch(
      `Reloading the scalars of ${identifier}`,
      { pkg: identifier, kind: "scalars" },
      (changedPath) => this.#matches(scalarsPath, changedPath),
      () => this.loadScalars(identifier),
      handler,
      options,
    );
  }

  onProcessorsChange(
    identifier: string,
    handler: (processors: ProcessorFactoryBuilder | null) => void,
    options?: ISubscriptionOptions,
  ): () => void {
    const processorsPath = this.sourcePath(identifier, "processors");
    return this.#watch(
      `Reloading the processors of ${identifier}`,
      { pkg: identifier, kind: "processors" },
      (changedPath) => this.#matches(processorsPath, changedPath),
      () => this.loadProcessors(identifier),
      handler,
      options,
    );
  }

  onPiecesChange(
    identifier: string,
    handler: (pieces: PackagePieceEntry[]) => void,
    options?: ISubscriptionOptions,
  ): () => void {
    // Both the source list and the build output: the list says which pieces a
    // package ships, and only the build decides whether one is there to run.
    const watched = [this.sourcePath(identifier, PIECES_SUBPATH)];
    const root = this.pieceRoot(identifier);
    if (root !== undefined) {
      watched.push(path.dirname(path.resolve(root, BUILT_PIECE_LIST)));
    }
    return this.#watch(
      `Reloading the pieces of ${identifier}`,
      { pkg: identifier, kind: "pieces" },
      (changedPath) => watched.some((dir) => this.#matches(dir, changedPath)),
      () => this.loadPieces(identifier),
      handler,
      options,
    );
  }
}

const toSlashes = (file: string) => file.replaceAll("\\", "/");

/**
 * The project's build output, but for the built piece list `onPiecesChange`
 * watches: its own `dist/` and a Tauri shell's Rust `target/`. On Windows
 * every watched file costs a synchronous `fs.watch` at startup, over a
 * minute for a built project with a built desktop shell.
 */
export function ignoreBuildOutputButPieces(root: string) {
  const dist = `${toSlashes(path.resolve(root, "dist"))}/`;
  const pieces = toSlashes(path.dirname(path.resolve(root, BUILT_PIECE_LIST)));
  return (file: string) => {
    const at = toSlashes(path.resolve(root, file));
    if (
      at.includes("/tauri-shell/target/") ||
      at.includes("/src-tauri/target/")
    ) {
      return true;
    }
    if (!at.startsWith(dist)) return false;
    // The piece list's folder, what is in it, and the folders leading to it stay watched.
    return !(
      at === pieces ||
      at.startsWith(`${pieces}/`) ||
      pieces.startsWith(`${at}/`)
    );
  };
}

function localSource(root: string, file: string) {
  return (
    path.isAbsolute(file) &&
    !file.includes("\0") &&
    !file.includes("/node_modules/") &&
    isSubpath(root, file)
  );
}

async function resolveMissingImport(
  vite: ViteDevServer,
  root: string,
  specifier: string,
  importer: string,
) {
  const ssr = vite.environments.ssr;
  const match = await ssr.pluginContainer.resolveId(specifier, importer);
  if (match?.external) return;
  let id = match?.id;
  // In watch mode Vite caches misses until it sees a creation. That
  // notification is precisely what may be missing. Use a fresh resolver
  // with the same environment so aliases and package conditions agree.
  if (!id && vite.config.server?.watch)
    id = await createIdResolver(vite.config)(ssr, specifier, importer);
  if (!id) return;
  const file = toSlashes(id.split("?")[0]);
  if (!localSource(root, file) || !(await stat(file)).isFile()) return;
  return { file, missed: !match };
}

// A failed Vite edge can carry a relative URL, a project-root URL, or
// an alias expanded to an absolute path. Resolve each edge from its own
// importer. A bare package name is never relative to the host process.
function unresolvedPath(
  importer: string,
  file: string,
  url: string,
  project: string,
) {
  if (/^\.{1,2}\//.test(file))
    return toSlashes(path.resolve(path.dirname(importer), file));
  if (file === url && file.startsWith("/") && !file.startsWith("/@"))
    return toSlashes(path.join(project, file));
  if (url && !url.startsWith("/") && path.isAbsolute(file))
    return toSlashes(file);
  return undefined;
}

// A source import written with a JS extension can resolve to TS on disk.
// Include the paths Vite can try without walking any project directories.
function* importCandidates(stem: string, extensions: readonly string[] = []) {
  yield stem;
  if (/\.(?:[cm]?js|jsx)$/.test(stem)) {
    yield stem.replace(/js(x?)$/, "ts$1");
    if (stem.endsWith(".js")) yield stem.slice(0, -3) + ".tsx";
  }
  for (const extension of extensions) {
    if (!/^\.[\w.-]+$/.test(extension)) continue;
    yield stem + extension;
    yield stem + "/index" + extension;
  }
  yield stem + "/package.json";
}

function fileKey(file: string) {
  const key = toSlashes(file);
  return process.platform === "win32" ? key.toLowerCase() : key;
}

function physicalPath(file: string): string {
  const absolute = path.resolve(file);
  try {
    return realpathSync.native(absolute);
  } catch {
    // The deleted file may be under a linked directory.
    const parent = path.dirname(absolute);
    return parent === absolute
      ? absolute
      : path.join(physicalPath(parent), path.basename(absolute));
  }
}

export async function startViteServer(root: string, logger?: Logger) {
  const project = await realpath(root);
  const packageJson = await readPackage({ cwd: root });

  const vite = await createServer({
    root: project,
    configFile: false,
    customLogger: logger,
    server: {
      middlewareMode: true,
      // It loads modules, never serves a page: no HMR, and no WebSocket port
      // (24678 by default) for a second project's Vetra to collide on.
      hmr: false,
      ws: false,
      watch: { ignored: ["**/.ph/**", ignoreBuildOutputButPieces(project)] },
    },
    appType: "custom",
    // Its own cache, and no client deps to optimize: Studio's cache is the
    // project's node_modules/.vite, which it would otherwise rewrite.
    cacheDir: path.join(root, "node_modules", ".vite-reactor"),
    optimizeDeps: { noDiscovery: true, include: [], entries: [] },
    build: {
      rollupOptions: {
        input: [],
      },
    },
    resolve: {
      tsconfigPaths: true,
      alias: {
        [packageJson.name]: project,
      },
    },
    plugins: [
      // cast: the plugin ships types built against an older vite, and the
      // mismatched Plugin type crashes tsc 6 during assignability checking
      viteCommonjs() as PluginOption,
      {
        name: "suppress-hmr",
        handleHotUpdate() {
          return []; // return empty array to suppress server refresh
        },
      },
    ],
  });

  return vite;
}
