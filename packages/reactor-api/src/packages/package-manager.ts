import { getConfig } from "@powerhousedao/config/node";
import {
  assertSameIndexExports,
  readIndexPackage,
  type ModelIndexPackage,
} from "@powerhousedao/reactor";
import type { Processor, ProcessorFactoryBuilder } from "../types.js";
import type { SubgraphClass } from "../graphql/types.js";
import type {
  DocumentModelModule,
  UpgradeManifest,
} from "@powerhousedao/shared/document-model";
import { packageJsonExports } from "@powerhousedao/shared/clis/constants";
import { getCodegenStatusRegistry } from "@powerhousedao/shared/processors";
import {
  appendIndexPackages,
  childLogger,
  IndexSelectorHistory,
} from "document-model";
import EventEmitter from "node:events";
import { unwatchFile, watchFile, type Stats } from "node:fs";
import type {
  DocumentModelEntry,
  IPackageLoader,
  IPackageManager,
  IPackageManagerOptions,
  ISubscribablePackageLoader,
  PackageManagerResult,
  PackagePieceEntry,
} from "./types.js";
import { baseDocumentModels } from "./base-document-models.js";
import { IndexPackageError } from "./document-model-detection.js";
import { warnLegacyAuthoring } from "./legacy-authoring.js";
import {
  buildScalarRegistry,
  describeScalarRefusal,
} from "./scalar-registry.js";
import {
  EMPTY_SCALAR_REGISTRY,
  sameScalarRegistry,
  type ScalarRegistry,
} from "../utils/scalar-types.js";
import type { ScalarExport } from "./scalar-exports.js";
import {
  PACKAGE_MODULE_FAILED,
  debounce,
  failedLoadHeader,
  manifestDeclaredSubgraphs,
} from "./util.js";
import { reportFailure, runDetached } from "../utils/detached.js";
import {
  REGISTRY_ENTRY_ABSENT,
  REGISTRY_EXTERNAL_DEPS_MISSING,
} from "./registry-cache.js";

// "./dist/node/scalars/index.mjs" without its leading ".".
const BUILT_SCALARS_ENTRY = packageJsonExports["./scalars"].node.slice(1);

/**
 * A loader throwing "this package isn't mine to load" is normal — loaders are
 * fallbacks for each other. These shapes mean "not found here", not "broken".
 *
 * `ERR_MODULE_NOT_FOUND` is ambiguous: it can mean either (a) the loader's own
 * entry import for `pkg` failed (expected — the package isn't installed
 * locally), or (b) the entry loaded successfully but a *transitive* bare
 * import inside it couldn't resolve (real error — the bundle is broken). We
 * distinguish by checking whether the error names the package we asked for —
 * either bare (`'pkg'`) or as a subpath (`'pkg/subgraphs'`), since loaders
 * import sub-entries like `${pkg}/subgraphs` / `${pkg}/document-models`.
 */
// `subPath` is the sub-entry that was asked for. With it, two more answers
// read as misses: an `exports` map that omits it, and a 404 for it.
export function isExpectedLoaderMiss(
  error: unknown,
  pkg: string,
  subPath?: string,
): boolean {
  if (!(error instanceof Error)) return false;
  const code = (error as NodeJS.ErrnoException).code;
  if (code === "ERR_UNSUPPORTED_DIR_IMPORT") return true; // empty subgraphs/ etc.
  if (code === REGISTRY_ENTRY_ABSENT) return true;
  // An `exports` map without this subpath is the package saying it ships none
  // — the same answer as a missing directory, in a package that declares one.
  if (
    code === "ERR_PACKAGE_PATH_NOT_EXPORTED" &&
    subPath !== undefined &&
    error.message.includes(`'./${subPath}'`)
  ) {
    return true;
  }
  // Nothing published at that subpath; any other status is a registry fault,
  // and a 404 naming anything else is a broken bundle, not a miss.
  if (
    subPath !== undefined &&
    new RegExp(`^Failed to fetch \\S*/${subPath}/index\\.mjs: 404$`).test(
      error.message,
    )
  ) {
    return true;
  }
  // `ph init` exports ./scalars, but `ph build` builds it only once the
  // project creates scalars/index.ts. Node then names the export's own target
  // as the missing module; a missing import inside a built entry names another.
  if (
    code === "ERR_MODULE_NOT_FOUND" &&
    subPath === "scalars" &&
    "url" in error &&
    typeof error.url === "string" &&
    error.url.endsWith(BUILT_SCALARS_ENTRY)
  ) {
    return true;
  }
  // HttpPackageLoader rejects local paths and invalid npm names before any fetch
  if (error.message.startsWith("Invalid package name:")) return true;
  if (code === "ERR_MODULE_NOT_FOUND") {
    // Match `'pkg'`, `"pkg"`, `'pkg/...'`, or `"pkg/..."`. Anything else is a
    // transitive resolution failure inside a successfully-fetched bundle. A
    // local package is an absolute path, which Windows names with backslashes
    // (`'D:\stack\scalars'`); no package name has one.
    const slashed = (text: string) => text.replaceAll("\\", "/");
    const message = slashed(error.message);
    const name = slashed(pkg);
    return [`'${name}'`, `"${name}"`, `'${name}/`, `"${name}/`].some((quoted) =>
      message.includes(quoted),
    );
  }
  return false;
}

const ALREADY_LOGGED = new Set([
  REGISTRY_EXTERNAL_DEPS_MISSING,
  PACKAGE_MODULE_FAILED,
]);

type ScalarLoader = ISubscribablePackageLoader &
  Required<Pick<ISubscribablePackageLoader, "loadScalars">>;

type LoadMode = "init" | "reload";

type PackageKind =
  | "document models"
  | "scalars"
  | "subgraphs"
  | "processors"
  | "pieces";

// A failed load is kept apart from a package that ships none.
type PackageLoad<T> =
  | { status: "loaded"; value: T[] }
  | { status: "absent" }
  | { status: "failed" };

// The subpath every loader asked for, which tells "ships none" from "broken".
function subPathOf(kind: PackageKind): string {
  return kind === "document models" ? "document-models" : kind;
}

export function getUniqueDocumentModels(
  ...documentModels: readonly (readonly DocumentModelModule<any>[])[]
): DocumentModelModule[] {
  const uniqueModels = new Map<string, DocumentModelModule>();

  for (const models of documentModels) {
    for (const model of models) {
      // versions of a document type are distinct modules; keying by type
      // alone would keep only the last version of a versioned model
      const key = `${model.documentModel.global.id}@${model.version ?? 1}`;
      const prior = uniqueModels.get(key);
      if (prior) assertSameIndexExports(prior, model);
      uniqueModels.set(key, model);
    }
  }

  return Array.from(uniqueModels.values());
}

export function getUniqueUpgradeManifests(
  ...upgradeManifests: readonly (readonly UpgradeManifest<
    readonly number[]
  >[])[]
): UpgradeManifest<readonly number[]>[] {
  const uniqueManifests = new Map<string, UpgradeManifest<readonly number[]>>();

  for (const manifests of upgradeManifests) {
    for (const manifest of manifests) {
      uniqueManifests.set(manifest.documentType, manifest);
    }
  }

  return Array.from(uniqueManifests.values());
}

type ModelSources = {
  modules: Map<string, DocumentModelModule[]>;
  indexes: Map<string, ModelIndexPackage>;
  upgrades: Map<string, UpgradeManifest<readonly number[]>[]>;
};

function replaceSource<T>(
  map: Map<string, T>,
  pkg: string,
  value: T | undefined,
) {
  if (value === undefined) map.delete(pkg);
  else map.set(pkg, value);
}

// Match the full conflicting identity. Several package aliases may supply it.
function claimants(
  error: unknown,
  sources: ModelSources,
  changed: Set<string>,
): string[] {
  if (
    !(error instanceof Error) ||
    !("code" in error) ||
    !("path" in error) ||
    !Array.isArray(error.path)
  )
    return [];
  const identity: readonly unknown[] = error.path;
  if (error.code === "PH-DM-INDEX-REVISION" && identity.length === 5) {
    return [...changed].filter((pkg) =>
      sources.indexes
        .get(pkg)
        ?.indexSelectorPrograms?.some(
          ({ id, revision }) =>
            revision === identity[4] &&
            id.every((part, i) => part === identity[i]),
        ),
    );
  }
  if (error.code !== "PH-DM-INDEX-EXPORT" || identity.length !== 2) return [];
  const [owner, key] = identity;
  if (typeof owner !== "string") return [];
  return [...changed].filter((pkg) => {
    if (typeof key === "number")
      return sources.modules
        .get(pkg)
        ?.some(
          (m) =>
            m.documentModel.global.id === owner && (m.version ?? 1) === key,
        );
    const source = sources.indexes.get(pkg);
    return (
      source?.packageName === owner &&
      Object.values(source.indexes ?? {}).some((h) => h.name === key)
    );
  });
}

// Path and name can resolve to one entry. Limit reuse to this pass so a
// change observed during discovery gets its own evaluation on the next pass.
function documentEntryReader() {
  const snapshots = new Map<
    ISubscribablePackageLoader,
    Map<string, Promise<DocumentModelEntry>>
  >();
  return (
    loader: ISubscribablePackageLoader,
    pkg: string,
  ): Promise<DocumentModelEntry> => {
    const load = async () =>
      loader.loadDocumentModelEntry
        ? loader.loadDocumentModelEntry(pkg)
        : { documentModels: await loader.loadDocumentModels(pkg) };
    const root = loader.watchRoot?.(pkg);
    if (!root) return load();
    let roots = snapshots.get(loader);
    if (!roots) {
      roots = new Map();
      snapshots.set(loader, roots);
    }
    const prior = roots.get(root);
    if (prior) return prior;
    const entry = load();
    roots.set(root, entry);
    return entry;
  };
}

function checkedIndexPackage(
  pkg: string,
  source: ModelIndexPackage,
): ModelIndexPackage {
  try {
    const checked = readIndexPackage(source.packageName, { ...source });
    if (checked) return checked;
    throw new Error("Empty index package.");
  } catch (cause) {
    throw new IndexPackageError(
      `PH-DM-INDEX-EXPORT: ${pkg}: ${errorText(cause)}`,
      { cause },
    );
  }
}

export class PackageManager implements IPackageManager {
  private readonly logger = childLogger(["reactor-api", "package-manager"]);
  private loaders: ISubscribablePackageLoader[];

  private docModelsMap = new Map<string, DocumentModelModule[]>();
  private indexPackages = new Map<string, ModelIndexPackage>();
  private revisions = new IndexSelectorHistory();
  private selectorRefusals?: Pick<ReadonlySet<string>, "has">;
  private readonly conflictingSources = new Set<string>();
  private installIndexes?: (next: ModelIndexPackage[]) => void;
  private upgradeManifestsMap = new Map<
    string,
    UpgradeManifest<readonly number[]>[]
  >();
  private subgraphsMap = new Map<string, SubgraphClass[]>();
  private scalarsMap = new Map<string, ScalarExport[]>();
  private scalarRegistry: ScalarRegistry = EMPTY_SCALAR_REGISTRY;
  private loggedScalarRefusals = new Set<string>();
  private processorMap = new Map<string, Processor>();
  private piecesMap = new Map<string, PackagePieceEntry[]>();
  private stopWatchingConfig?: () => void;
  private disposed = false;
  private readonly watches = new Map<string, () => void>();
  private subscribedPackages = new Set<string>();
  private removals = 0;
  private removedAt = new Map<string, number>();
  private loadQueue: Promise<unknown> = Promise.resolve();
  private removedPackages = new Set<string>();
  private eventEmitter = new EventEmitter<{
    documentModelsChange: [Record<string, DocumentModelModule[]>];
    subgraphsChange: [Map<string, SubgraphClass[]>];
    scalarsChange: [ScalarRegistry];
    processorsChange: [Map<string, Processor>];
    piecesChange: [Map<string, PackagePieceEntry[]>];
  }>();

  private get detached() {
    return { logger: this.logger, report: this.options.reportError };
  }

  /** See {@link IPackageManagerOptions.modelsOnly}. */
  private readonly modelsOnly: ReadonlySet<string>;

  constructor(
    loaders: IPackageLoader[],
    protected options: IPackageManagerOptions,
  ) {
    this.loaders = loaders;
    this.modelsOnly = new Set(options.modelsOnly ?? []);
    this.eventEmitter.setMaxListeners(0);
  }

  /** The packages whose code loads too: subgraphs, processors and pieces. */
  private withCode(packages: string[]): string[] {
    return packages.filter((pkg) => !this.modelsOnly.has(pkg));
  }

  dispose() {
    if (this.disposed) return;
    this.disposed = true;
    this.installIndexes = undefined;
    this.selectorRefusals = undefined;
    this.stopWatchingConfig?.();
    this.stopWatchingConfig = undefined;
    this.subscribedPackages.clear();
    this.conflictingSources.clear();
    this.eventEmitter.removeAllListeners();
    this.stopUnusedWatches();
  }

  public async init(): Promise<PackageManagerResult> {
    if (this.disposed) throw new Error("Package manager is closed.");
    if (this.options.configFile && !this.stopWatchingConfig) {
      this.initConfigFileWatcher(this.options.configFile);
    }

    return await this.loadPackages(this.getAllPackageNames(), "init");
  }

  private enqueueLoad<T>(task: () => Promise<T>): Promise<T> {
    const load = this.loadQueue.then(task);
    this.loadQueue = load.catch(() => undefined);
    return load;
  }

  private loadPackages(
    packages: string[],
    mode: LoadMode = "reload",
  ): Promise<PackageManagerResult> {
    const requestedAt = this.removals;
    return this.enqueueLoad(async () => {
      // A disk change can land between reading a module and publishing the
      // initial snapshot. A watcher queues that change behind this load.
      try {
        for (const pkg of packages) {
          if (this.disposed || this.watches.has(pkg)) continue;
          this.watchPackage(pkg);
        }
        return await this.loadPackagesNow(packages, requestedAt, mode);
      } finally {
        this.stopUnusedWatches();
      }
    });
  }

  private async loadPackagesNow(
    requested: string[],
    requestedAt: number,
    mode: LoadMode,
  ): Promise<PackageManagerResult> {
    this.logger.info("Loading packages: @packages", requested.join(", "));

    const scalarsMap = this.settle(
      "scalars",
      await this.loadScalars(requested),
      this.scalarsMap,
    );
    const { models: documentModelLoads, indexPackages } =
      await this.loadDocumentModels(requested, mode);
    const failed = requested.filter(
      (pkg) => documentModelLoads.get(pkg)?.status === "failed",
    );
    const upgradeManifestsMap = await this.loadUpgradeManifests(
      requested.filter((pkg) => !failed.includes(pkg)),
    );
    for (const pkg of failed) {
      const manifests = this.upgradeManifestsMap.get(pkg);
      if (manifests) upgradeManifestsMap.set(pkg, manifests);
      const prior = this.indexPackages.get(pkg);
      if (prior) indexPackages.set(pkg, prior);
    }
    const documentModelsMap = new Map<string, DocumentModelModule[]>([
      ...baseDocumentModels.map(
        ([source, model]) =>
          [source, [model]] as [string, DocumentModelModule[]],
      ),
      ...this.settle("document models", documentModelLoads, this.docModelsMap),
    ]);
    // A models-only package is not asked for these at all, so nothing of it
    // is reported missing either.
    const withCode = this.withCode(requested);
    const subgraphsMap = this.settle(
      "subgraphs",
      await this.loadSubgraphs(withCode),
      this.subgraphsMap,
    );
    const processorsMap = this.settle(
      "processors",
      await this.loadProcessors(withCode),
      this.processorMap,
    );
    const piecesMap = this.settle(
      "pieces",
      await this.loadPieces(withCode),
      this.piecesMap,
    );

    const removed = requested.filter(
      (pkg) => (this.removedAt.get(pkg) ?? 0) > requestedAt,
    );
    for (const map of [
      scalarsMap,
      documentModelsMap,
      indexPackages,
      upgradeManifestsMap,
      subgraphsMap,
      processorsMap,
      piecesMap,
    ]) {
      removed.forEach((pkg) => map.delete(pkg));
    }
    const packages = requested.filter((pkg) => !removed.includes(pkg));
    const documentModels = this.commitModelSources(
      {
        modules: documentModelsMap,
        indexes: indexPackages,
        upgrades: upgradeManifestsMap,
      },
      new Set(packages.filter((pkg) => !failed.includes(pkg))),
      mode,
    );
    for (const pkg of this.conflictingSources) {
      if (!packages.includes(pkg)) this.conflictingSources.delete(pkg);
    }
    this.updateScalarsMap(scalarsMap);
    this.upgradeManifestsMap = upgradeManifestsMap;
    this.updatePackagesMap(documentModelsMap);
    this.updateSubgraphsMap(subgraphsMap);
    this.updateProcessorsMap(processorsMap);
    this.updatePiecesMap(piecesMap);
    this.warnLegacyAuthoring();

    if (!this.disposed) this.subscribedPackages = new Set(packages);

    return {
      documentModels,
      modelSources: documentModelsMap,
      indexPackages: this.getIndexPackages(),
      upgradeManifests: this.getUniqueUpgradeManifests(),
      subgraphs: subgraphsMap,
      scalars: scalarsMap,
      processors: processorsMap,
      pieces: piecesMap,
    };
  }

  // A failed load is no news about a package: what it last provided stands.
  private settle<T>(
    kind: PackageKind,
    loads: Map<string, PackageLoad<T>>,
    current: Map<string, T[]>,
  ): Map<string, T[]> {
    const settled = new Map<string, T[]>();
    for (const [pkg, load] of loads) {
      if (load.status === "failed" && current.has(pkg)) {
        this.logger.info(`Keeping the last loaded ${kind} of @pkg`, pkg);
      }
      settled.set(
        pkg,
        load.status === "loaded"
          ? load.value
          : load.status === "failed"
            ? (current.get(pkg) ?? [])
            : [],
      );
    }
    return settled;
  }

  // The first loader to answer wins; only misses everywhere means absent.
  private async loadEach<T, L extends ISubscribablePackageLoader>(
    kind: PackageKind,
    packages: string[],
    loaders: readonly L[],
    load: (loader: L, pkg: string) => Promise<T[]>,
    mode: LoadMode = "init",
  ): Promise<Map<string, PackageLoad<T>>> {
    this.logger.debug(`Loading ${kind} from packages: ${packages.join(", ")}`);
    const subPath = subPathOf(kind);
    const loads = new Map<string, PackageLoad<T>>();

    for (const pkg of packages) {
      const failures: { loader: string; error: unknown }[] = [];
      let loaded: PackageLoad<T> | undefined;

      for (const loader of loaders) {
        try {
          loaded = { status: "loaded", value: await load(loader, pkg) };
          break;
        } catch (error) {
          failures.push({ loader: loader.name, error });
          if (error instanceof IndexPackageError) {
            if (mode === "init") throw error;
            // A malformed named export is authoritative. Another loader
            // could otherwise install the package without its restrictions.
            break;
          }
          this.logger.debug(
            "[@loader] Failed to load @kind from package @package: @error",
            loader.name,
            kind,
            pkg,
            error,
          );
        }
      }

      this.maybeWarnAllLoadersFailed(kind, pkg, loaded !== undefined, failures);

      const outcome: PackageLoad<T> =
        loaded ??
        (failures.every(({ error }) =>
          isExpectedLoaderMiss(error, pkg, subPath),
        )
          ? { status: "absent" }
          : { status: "failed" });
      loads.set(pkg, outcome);
      // Read by reactor-mcp's getCodegenStatus, e.g. for broken generated code.
      getCodegenStatusRegistry().reportLoad(
        pkg,
        kind,
        outcome.status === "failed"
          ? failures
              .filter(({ error }) => !isExpectedLoaderMiss(error, pkg, subPath))
              .map(({ loader, error }) => `[${loader}] ${errorText(error)}`)
              .join("\n")
          : undefined,
      );
    }

    return loads;
  }

  private async loadDocumentModels(packages: string[], mode: LoadMode) {
    const indexPackages = new Map<string, ModelIndexPackage>();
    const entryFor = documentEntryReader();
    const models = await this.loadEach(
      "document models",
      packages,
      this.loaders,
      async (loader, pkg) => {
        const { documentModels, indexPackage } = await entryFor(loader, pkg);
        this.logger.info(
          `[${loader.name}] Loaded document models from package @pkg: @documentModels`,
          pkg,
          documentModels.map((dm) => dm.documentModel.global.id),
        );
        if (indexPackage)
          indexPackages.set(pkg, checkedIndexPackage(pkg, indexPackage));
        return documentModels;
      },
      mode,
    );
    return { models, indexPackages };
  }

  /** Upgrade manifests currently loaded across all packages, one per type. */
  public getUniqueUpgradeManifests(): UpgradeManifest<readonly number[]>[] {
    return getUniqueUpgradeManifests(
      ...Array.from(this.upgradeManifestsMap.values()),
    );
  }

  private async loadUpgradeManifests(
    packages: string[],
  ): Promise<Map<string, UpgradeManifest<readonly number[]>[]>> {
    const manifestsMap = new Map<
      string,
      UpgradeManifest<readonly number[]>[]
    >();

    for (const pkg of packages) {
      for (const loader of this.loaders) {
        if (!loader.loadUpgradeManifests) continue;
        try {
          const manifests = await loader.loadUpgradeManifests(pkg);
          if (manifests.length > 0) {
            manifestsMap.set(pkg, manifests);
            break;
          }
        } catch (error) {
          this.logger.debug(
            `[${loader.name}] Failed to load upgrade manifests from package @pkg: @error`,
            pkg,
            error,
          );
        }
      }
    }

    return manifestsMap;
  }

  private async loadSubgraphs(
    packages: string[],
  ): Promise<Map<string, PackageLoad<SubgraphClass>>> {
    const loads = await this.loadEach(
      "subgraphs",
      packages,
      this.loaders,
      (loader, pkg) => loader.loadSubgraphs(pkg),
    );

    // A bad export shape loads as none; only the manifest says some were meant.
    for (const [pkg, load] of loads) {
      if (load.status === "loaded" && load.value.length > 0) continue;
      const declared = manifestDeclaredSubgraphs(pkg);
      if (declared.length > 0) {
        this.logger.warn(
          "Package @pkg declares subgraphs in powerhouse.manifest.json (@declared) but none was loaded; check the exports of subgraphs/index.ts",
          pkg,
          declared.join(", "),
        );
      }
    }

    return loads;
  }

  private loadScalars(
    packages: string[],
  ): Promise<Map<string, PackageLoad<ScalarExport>>> {
    return this.loadEach(
      "scalars",
      packages,
      this.loaders.filter(
        (loader): loader is ScalarLoader => loader.loadScalars !== undefined,
      ),
      (loader, pkg) => loader.loadScalars(pkg),
    );
  }

  private loadProcessors(
    packages: string[],
  ): Promise<Map<string, PackageLoad<ProcessorFactoryBuilder>>> {
    return this.loadEach(
      "processors",
      packages,
      this.loaders,
      async (loader, pkg) => {
        const processors = await loader.loadProcessors(pkg);
        return processors ? [processors] : [];
      },
    );
  }

  // Paths, not modules: a piece is code the host must not import, and what a
  // worker needs from here is where on disk the package put it.
  private async loadPieces(
    packages: string[],
  ): Promise<Map<string, PackageLoad<PackagePieceEntry>>> {
    const loads = await this.loadEach(
      "pieces",
      packages,
      this.loaders,
      (loader, pkg) => loader.loadPieces(pkg),
    );
    for (const [pkg, load] of loads) {
      if (load.status !== "loaded" || load.value.length === 0) continue;
      this.logger.info(
        "Loaded @count piece(s) from package @pkg: @pieces",
        load.value.length,
        pkg,
        load.value.map((piece) => piece.name).join(", "),
      );
    }
    return loads;
  }

  private maybeWarnAllLoadersFailed(
    kind: PackageKind,
    pkg: string,
    succeeded: boolean,
    failures: { loader: string; error: unknown }[],
  ): void {
    if (succeeded || failures.length === 0) return;
    const subPath = subPathOf(kind);
    // Each loader's "this package isn't mine" failure is expected fallthrough,
    // not a real error. Only surface a warning when at least one loader hit
    // something unexpected (e.g. a bundle evaluation error or registry 5xx),
    // and show only those non-expected failures — expected misses would just
    // mislead the reader about which loader actually broke.
    const realFailures = failures.filter(
      ({ error }) =>
        !isExpectedLoaderMiss(error, pkg, subPath) &&
        // The loader already logged why it skipped or failed the package.
        !ALREADY_LOGGED.has(
          (error as NodeJS.ErrnoException | undefined)?.code ?? "",
        ),
    );
    if (realFailures.length === 0) return;

    this.warnFailedLoad(
      kind,
      pkg,
      realFailures.map(({ loader, error }) => {
        const message = error instanceof Error ? error.message : String(error);
        return `[${loader}] ${message}`;
      }),
    );
  }

  private warnFailedLoad(
    kind: PackageKind,
    pkg: string,
    reasons: readonly string[],
  ): void {
    this.logger.warn(
      `${failedLoadHeader(kind)}\n@reasons`,
      pkg,
      reasons.map((reason) => `  ${reason}`).join("\n"),
    );
  }

  // A failed reload changes nothing; an empty one drops the package.
  private withReload<T>(
    kind: PackageKind,
    current: Map<string, T[]>,
    pkg: string,
    load: PackageLoad<T> | undefined,
  ): Map<string, T[]> | undefined {
    if (load?.status === "failed") {
      if (current.has(pkg)) {
        this.logger.info(`Keeping the last loaded ${kind} of @pkg`, pkg);
      }
      return undefined;
    }
    const next = new Map(current);
    const value = load?.status === "loaded" ? load.value : [];
    if (value.length === 0) {
      next.delete(pkg);
    } else {
      next.set(pkg, value);
    }
    return next;
  }

  private commitModelSources(
    next: ModelSources,
    changed: Set<string>,
    mode: LoadMode,
  ) {
    // Every retry restores at least one source. No listener sees a candidate
    // until both its model exports and the installed registry agree.
    for (;;) {
      try {
        const modules = getUniqueDocumentModels(...next.modules.values());
        this.commitIndexPackages(next.indexes);
        for (const pkg of changed) this.conflictingSources.delete(pkg);
        return modules;
      } catch (error) {
        if (mode === "init") throw error;
        const blocked = claimants(error, next, changed);
        if (!blocked.length) throw error;
        for (const pkg of blocked) {
          changed.delete(pkg);
          this.conflictingSources.add(pkg);
          replaceSource(next.modules, pkg, this.docModelsMap.get(pkg));
          replaceSource(next.indexes, pkg, this.indexPackages.get(pkg));
          replaceSource(next.upgrades, pkg, this.upgradeManifestsMap.get(pkg));
          getCodegenStatusRegistry().reportLoad(
            pkg,
            "document models",
            `PH-DM-INDEX-EXPORT: ${errorText(error)}`,
          );
        }
        reportFailure(
          this.detached,
          error,
          "PH-DM-INDEX-EXPORT: Keeping the last compatible models of @packages: @error",
          blocked.join(", "),
        );
      }
    }
  }

  private async updateDocumentModelsForPackage(pkg?: string): Promise<void> {
    // Re-read rejected sources with the next change. Two aliases may have
    // observed the same edit at different times, or an edit was reverted.
    const retry = new Set(this.conflictingSources);
    if (pkg) {
      retry.add(pkg);
      for (const loader of this.loaders) {
        const root = loader.watchRoot?.(pkg);
        if (!root) continue;
        for (const name of this.subscribedPackages) {
          if (loader.watchRoot?.(name) === root) retry.add(name);
        }
      }
    }
    if (!retry.size) return;
    const requested = [...retry];
    const { models, indexPackages } = await this.loadDocumentModels(
      requested,
      "reload",
    );
    const successful = requested.filter(
      (name) =>
        this.subscribedPackages.has(name) &&
        models.get(name)?.status !== "failed",
    );
    const manifests = await this.loadUpgradeManifests(successful);
    const changed = new Set(
      successful.filter((name) => this.subscribedPackages.has(name)),
    );
    if (!changed.size) return;
    const next: ModelSources = {
      modules: new Map(this.docModelsMap),
      indexes: new Map(this.indexPackages),
      upgrades: new Map(this.upgradeManifestsMap),
    };
    for (const name of changed) {
      const loaded = models.get(name);
      const modules = loaded?.status === "loaded" ? loaded.value : [];
      const upgrades = manifests.get(name);
      replaceSource(next.modules, name, modules.length ? modules : undefined);
      replaceSource(next.indexes, name, indexPackages.get(name));
      replaceSource(
        next.upgrades,
        name,
        upgrades?.length ? upgrades : undefined,
      );
    }
    this.commitModelSources(next, changed, "reload");
    if (!changed.size) return;
    this.upgradeManifestsMap = next.upgrades;
    this.updatePackagesMap(next.modules);
    this.warnLegacyAuthoring();
  }

  private async updateSubgraphsForPackage(pkg: string): Promise<void> {
    if (this.modelsOnly.has(pkg)) return;
    this.logger.debug(`Updating subgraphs for package: ${pkg}`);
    const load = (await this.loadSubgraphs([pkg])).get(pkg);
    if (!this.subscribedPackages.has(pkg)) return;
    const next = this.withReload("subgraphs", this.subgraphsMap, pkg, load);
    if (next) this.updateSubgraphsMap(next);
    this.warnLegacyAuthoring();
  }

  private async updateScalarsForPackage(pkg: string): Promise<void> {
    this.logger.debug(`Updating scalars for package: ${pkg}`);
    const load = (await this.loadScalars([pkg])).get(pkg);
    if (!this.subscribedPackages.has(pkg)) return;
    const next = this.withReload("scalars", this.scalarsMap, pkg, load);
    if (!next) return;
    this.updateScalarsMap(
      new Map(
        Array.from(this.subscribedPackages).flatMap((loaded) => {
          const exports = next.get(loaded);
          return exports ? [[loaded, exports] as const] : [];
        }),
      ),
    );
  }

  private async updateProcessorsForPackage(pkg: string): Promise<void> {
    if (this.modelsOnly.has(pkg)) return;
    this.logger.debug(`Updating processors for package: ${pkg}`);
    const load = (await this.loadProcessors([pkg])).get(pkg);
    if (!this.subscribedPackages.has(pkg)) return;
    const next = this.withReload("processors", this.processorMap, pkg, load);
    if (next) this.updateProcessorsMap(next);
  }

  private async updatePiecesForPackage(pkg: string): Promise<void> {
    if (this.modelsOnly.has(pkg)) return;
    this.logger.debug(`Updating pieces for package: ${pkg}`);
    const load = (await this.loadPieces([pkg])).get(pkg);
    if (!this.subscribedPackages.has(pkg)) return;
    const next = this.withReload("pieces", this.piecesMap, pkg, load);
    if (next) this.updatePiecesMap(next);
  }

  private warnLegacyAuthoring(): void {
    const project = this.options.devProject;
    if (project === undefined) return;
    try {
      warnLegacyAuthoring(
        project,
        {
          documentModels: this.docModelsMap.get(project) ?? [],
          subgraphs: this.subgraphsMap.get(project) ?? [],
        },
        (line) => this.logger.warn(line),
      );
    } catch (error) {
      // A warning must not fail a load.
      this.logger.debug("Skipped the legacy authoring warning: @error", error);
    }
  }

  /** Debounced per key so repeated subscribePackages calls reuse one timer. */
  private stopUnusedWatches() {
    for (const [pkg, stop] of this.watches) {
      if (this.subscribedPackages.has(pkg)) continue;
      this.watches.delete(pkg);
      stop();
    }
  }

  private watchPackage(pkg: string) {
    const unsubs: (() => void)[] = [];
    let active = true;
    const stop = () => {
      active = false;
      for (const unsub of unsubs) {
        try {
          unsub();
        } catch (error) {
          this.logger.error(
            "Failed to unsubscribe from package: @error",
            error,
          );
        }
      }
    };
    const watch = (kind: string, update: () => Promise<void>) => {
      const reload = () =>
        this.enqueueLoad(async () => {
          if (active && this.subscribedPackages.has(pkg)) await update();
        });
      const pending = debounce(
        () => runDetached(`Updating ${pkg}:${kind}`, reload, this.detached),
        1000,
      );
      unsubs.push(() => pending.cancel());
      return () => {
        if (active) void pending();
      };
    };
    const models = watch("document-models", () =>
      this.updateDocumentModelsForPackage(pkg),
    );
    const scalars = watch("scalars", () => this.updateScalarsForPackage(pkg));
    const subgraphs = watch("subgraphs", () =>
      this.updateSubgraphsForPackage(pkg),
    );
    const processors = watch("processors", () =>
      this.updateProcessorsForPackage(pkg),
    );
    const pieces = watch("pieces", () => this.updatePiecesForPackage(pkg));

    try {
      for (const loader of this.loaders) {
        if (loader.onDocumentModelsChange) {
          unsubs.push(loader.onDocumentModelsChange(pkg, models));
        }
        if (loader.onScalarsChange) {
          unsubs.push(loader.onScalarsChange(pkg, scalars));
        }
        if (this.modelsOnly.has(pkg)) continue;
        if (loader.onSubgraphsChange) {
          unsubs.push(loader.onSubgraphsChange(pkg, subgraphs));
        }
        if (loader.onProcessorsChange) {
          unsubs.push(loader.onProcessorsChange(pkg, processors));
        }
        if (loader.onPiecesChange) {
          unsubs.push(loader.onPiecesChange(pkg, pieces));
        }
      }
      this.watches.set(pkg, stop);
    } catch (error) {
      stop();
      this.logger.error(
        "Failed to subscribe to package @pkg: @error",
        pkg,
        error,
      );
    }
  }

  private getAllPackageNames(): string[] {
    const packageNames = new Set([
      ...(this.options.packages ?? []),
      ...this.modelsOnly,
    ]);
    if (this.options.configFile) {
      for (const name of this.getPackageNamesFromConfigFile(
        this.options.configFile,
      )) {
        packageNames.add(name);
      }
    }
    // Removed stays removed until nothing declares it, so declaring it again loads.
    for (const pkg of this.removedPackages) {
      if (!packageNames.has(pkg)) this.removedPackages.delete(pkg);
    }
    return Array.from(packageNames).filter(
      (pkg) => !this.removedPackages.has(pkg),
    );
  }

  private getPackageNamesFromConfigFile(configFile: string) {
    const loadedConfig = getConfig(configFile);
    return loadedConfig.packages?.map((pkg) => pkg.packageName) ?? [];
  }

  private initConfigFileWatcher(configFile: string) {
    if (this.stopWatchingConfig) return;
    const reload = (current: Stats, previous: Stats) => {
      if (this.disposed || current.mtimeMs === previous.mtimeMs) return;
      void runDetached(
        "Reloading packages from the config file",
        () => this.loadPackages(this.getAllPackageNames()),
        this.detached,
      );
    };
    watchFile(configFile, { interval: 100 }, reload);
    this.stopWatchingConfig = () => unwatchFile(configFile, reload);
  }

  private updatePackagesMap(packagesMap: Map<string, DocumentModelModule[]>) {
    const oldPackages = Array.from(this.docModelsMap.keys());
    const newPackages = Array.from(packagesMap.keys());
    oldPackages
      .filter((pkg) => !newPackages.includes(pkg))
      .forEach((pkg) => {
        this.logger.info(`Removed package: ${pkg}`);
      });
    this.docModelsMap = packagesMap;
    this.eventEmitter.emit(
      "documentModelsChange",
      Object.fromEntries(packagesMap),
    );
  }

  private updateSubgraphsMap(subgraphsMap: Map<string, SubgraphClass[]>) {
    const oldPackages = Array.from(this.subgraphsMap.keys());
    const newPackages = Array.from(subgraphsMap.keys());
    oldPackages
      .filter((pkg) => !newPackages.includes(pkg))
      .forEach((pkg) => {
        this.logger.info(`Removed Subgraphs from: ${pkg}`);
      });
    this.subgraphsMap = subgraphsMap;
    this.eventEmitter.emit("subgraphsChange", subgraphsMap);
  }

  private updateScalarsMap(scalarsMap: Map<string, ScalarExport[]>) {
    this.scalarsMap = scalarsMap;
    const { registry, refusals } = buildScalarRegistry(scalarsMap);
    const reported = new Set<string>();
    const unreported = new Map<string, string[]>();
    for (const refusal of refusals) {
      const reason = describeScalarRefusal(refusal);
      reported.add(reason);
      if (this.loggedScalarRefusals.has(reason)) continue;
      const reasons = unreported.get(refusal.packageName) ?? [];
      reasons.push(reason);
      unreported.set(refusal.packageName, reasons);
    }
    for (const [pkg, reasons] of unreported) {
      this.warnFailedLoad("scalars", pkg, reasons);
    }
    this.loggedScalarRefusals = reported;
    if (sameScalarRegistry(registry, this.scalarRegistry)) return;
    this.scalarRegistry = registry;
    this.eventEmitter.emit("scalarsChange", registry);
  }

  private updateProcessorsMap(processorsMap: Map<string, Processor>) {
    const oldPackages = Array.from(this.processorMap.keys());
    const newPackages = Array.from(processorsMap.keys());
    oldPackages
      .filter((pkg) => !newPackages.includes(pkg))
      .forEach((pkg) => {
        this.logger.info(`Removed Processor Factories from: ${pkg}`);
      });

    this.processorMap = processorsMap;
    this.eventEmitter.emit("processorsChange", processorsMap);
  }

  private updatePiecesMap(piecesMap: Map<string, PackagePieceEntry[]>) {
    const oldPackages = Array.from(this.piecesMap.keys());
    const newPackages = Array.from(piecesMap.keys());
    oldPackages
      .filter((pkg) => !newPackages.includes(pkg))
      .forEach((pkg) => {
        this.logger.info("Removed pieces from: @pkg", pkg);
      });

    this.piecesMap = piecesMap;
    this.eventEmitter.emit("piecesChange", piecesMap);
  }

  /** The document models every loaded package ships, keyed by the package. */
  getDocumentModels(): Map<string, DocumentModelModule[]> {
    return new Map(this.docModelsMap);
  }

  /** The scalars registered from every loaded package's `./scalars` entry. */
  getScalarRegistry(): ScalarRegistry {
    return this.scalarRegistry;
  }

  /** The pieces every loaded package ships, keyed by the package. */
  getPieces(): Map<string, PackagePieceEntry[]> {
    return new Map(this.piecesMap);
  }

  bindIndexPackages(
    install: (next: ModelIndexPackage[]) => void,
    refusals?: Pick<ReadonlySet<string>, "has">,
  ): void {
    if (this.disposed) throw new Error("Package manager is closed.");
    install(this.getIndexPackages());
    this.installIndexes = install;
    this.selectorRefusals = refusals;
  }

  private commitIndexPackages(next: Map<string, ModelIndexPackage>) {
    // Registry validation must succeed before any new package maps become visible.
    const packages = [...next.values()];
    const staged = this.revisions.withPackages(packages, {
      refused: this.selectorRefusals,
    });
    if (this.installIndexes) this.installIndexes(packages);
    else appendIndexPackages([], packages);
    this.revisions = staged;
    this.indexPackages = next;
  }

  replayChangesSince(initial: PackageManagerResult) {
    if (this.scalarsMap !== initial.scalars)
      this.eventEmitter.emit("scalarsChange", this.scalarRegistry);
    if (this.docModelsMap !== initial.modelSources)
      this.eventEmitter.emit(
        "documentModelsChange",
        Object.fromEntries(this.docModelsMap),
      );
    if (this.subgraphsMap !== initial.subgraphs)
      this.eventEmitter.emit("subgraphsChange", this.subgraphsMap);
    if (this.processorMap !== initial.processors)
      this.eventEmitter.emit("processorsChange", this.processorMap);
  }

  getIndexPackages(): ModelIndexPackage[] {
    return [...this.indexPackages.values()];
  }

  hasPackage(pkg: string): boolean {
    return this.subscribedPackages.has(pkg);
  }

  /** Tear down everything `pkg` registered; config reloads leave it out. */
  removePackage(pkg: string): void {
    this.logger.info(`Removing package: ${pkg}`);
    const dropKey = <T>(map: Map<string, T>): Map<string, T> => {
      if (!map.has(pkg)) return map;
      const next = new Map(map);
      next.delete(pkg);
      return next;
    };

    this.commitIndexPackages(dropKey(this.indexPackages));
    this.subscribedPackages.delete(pkg);
    this.conflictingSources.delete(pkg);
    this.watches.get(pkg)?.();
    this.watches.delete(pkg);
    this.removedAt.set(pkg, ++this.removals);
    this.removedPackages.add(pkg);
    this.docModelsMap = dropKey(this.docModelsMap);
    this.upgradeManifestsMap = dropKey(this.upgradeManifestsMap);
    this.subgraphsMap = dropKey(this.subgraphsMap);
    this.processorMap = dropKey(this.processorMap);
    this.piecesMap = dropKey(this.piecesMap);

    this.updateScalarsMap(dropKey(this.scalarsMap));
    this.updatePackagesMap(this.docModelsMap);
    this.updateSubgraphsMap(this.subgraphsMap);
    this.updateProcessorsMap(this.processorMap);
    this.updatePiecesMap(this.piecesMap);
    if (this.conflictingSources.size) {
      void runDetached(
        "Rechecking index declarations after removal",
        () => this.enqueueLoad(() => this.updateDocumentModelsForPackage()),
        this.detached,
      );
    }
  }

  onDocumentModelsChange(
    handler: (documentModels: Record<string, DocumentModelModule[]>) => unknown,
  ): void {
    this.eventEmitter.on("documentModelsChange", (documentModels) => {
      void runDetached(
        "Document models change listener",
        () => handler(documentModels),
        this.detached,
      );
    });
  }

  onSubgraphsChange(
    handler: (subgraphs: Map<string, SubgraphClass[]>) => unknown,
  ): void {
    this.eventEmitter.on("subgraphsChange", (subgraphs) => {
      void runDetached(
        "Subgraphs change listener",
        () => handler(subgraphs),
        this.detached,
      );
    });
  }

  /** Called when the registry changes; an equal rebuild is not a change. */
  onScalarsChange(handler: (scalars: ScalarRegistry) => unknown): void {
    this.eventEmitter.on("scalarsChange", (scalars) => {
      void runDetached(
        "Scalars change listener",
        () => handler(scalars),
        this.detached,
      );
    });
  }

  onProcessorsChange(
    handler: (processors: Map<string, Processor>) => unknown,
  ): void {
    this.eventEmitter.on("processorsChange", (processors) => {
      void runDetached(
        "Processors change listener",
        () => handler(processors),
        this.detached,
      );
    });
  }

  onPiecesChange(
    handler: (pieces: Map<string, PackagePieceEntry[]>) => unknown,
  ): void {
    this.eventEmitter.on("piecesChange", (pieces) => {
      void runDetached(
        "Pieces change listener",
        () => handler(pieces),
        this.detached,
      );
    });
  }
}

function errorText(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
