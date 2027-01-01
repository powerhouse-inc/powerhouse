import {
  hasModelIndexes,
  isUpgradeManifest,
  packageManifests,
  type AnyUpgradeManifest,
} from "../package-manifests.js";
import type {
  IDocumentModelLoader,
  IDocumentModelRegistry,
} from "@powerhousedao/reactor";
import {
  appendIndexPackages,
  IndexSelectorHistory,
  assertSameIndexExports,
  readIndexPackage,
  type ModelIndexPackage,
} from "document-model";
import type { DocumentModelModule } from "@powerhousedao/shared/document-model";
import { RegistryClient } from "../registry/client.js";
import type { WorkerPackageSource } from "@powerhousedao/reactor/rpc";
import { ModuleGraph, type ModuleGraphOptions } from "./module-graph.js";

export type PackageImporter = (url: string) => Promise<Record<string, unknown>>;

export type WorkerPackageLoaderOptions = {
  cdnUrl: string;
  importPackage: PackageImporter;
  resolvePackages?: (documentType: string) => Promise<string[]>;
  /** Absolute URLs for the shared deps a registry package leaves bare; a worker has no import map. */
  sharedImports?: Record<string, string>;
} & Pick<ModuleGraphOptions, "fetchSource" | "createModuleUrl" | "warn">;

export type PackageLoadFailure = {
  name: string;
  url: string;
  error: unknown;
  /** The import succeeded, but this source is incompatible with the package catalog. */
  invalidExports?: true;
};

/** One line for a failed load: the package, its URL and why. */
export function describeLoadFailure(failure: PackageLoadFailure): string {
  const reason =
    failure.error instanceof Error
      ? failure.error.message
      : String(failure.error);
  return `${failure.name} (${failure.url}): ${reason}`;
}

type SourceReplacement =
  | { status: "replaced"; types: Set<string> }
  | { status: "unchanged" }
  | { status: "stale" }
  | { status: "failed"; failure: PackageLoadFailure };

function summarize(results: SourceReplacement[]): {
  types: string[];
  failures: PackageLoadFailure[];
} {
  const types = new Set<string>();
  const failures: PackageLoadFailure[] = [];
  for (const result of results) {
    if (result.status === "replaced") {
      for (const type of result.types) types.add(type);
    } else if (result.status === "failed") {
      failures.push(result.failure);
    }
  }
  return { types: [...types], failures };
}

const SOURCE_KEY_PREFIX = "src:";

// Takes registry specs (`name`, `name@1.2.3`, `@scope/name@1.2.3`) or
// source keys (`src:<name>`, see sourceKey).
function packageName(key: string): string {
  if (key.startsWith(SOURCE_KEY_PREFIX)) {
    return key.slice(SOURCE_KEY_PREFIX.length);
  }
  const at = key.lastIndexOf("@");
  return at > 0 ? key.slice(0, at) : key;
}

function moduleKey(module: DocumentModelModule): string {
  return `${module.documentModel.global.id}@${module.version ?? 1}`;
}

function isDocumentModelModule(value: unknown): value is DocumentModelModule {
  if (typeof value !== "object" || value === null) {
    return false;
  }
  const candidate = value as {
    reducer?: unknown;
    documentModel?: { global?: { id?: unknown } };
  };
  return (
    typeof candidate.reducer === "function" &&
    typeof candidate.documentModel?.global?.id === "string"
  );
}

// Models entries export manifests either as a named array export
// (`upgradeManifests`) or as individual manifest objects; take both.
function manifestsOf(
  namespace: Record<string, unknown>,
  managed: boolean,
): AnyUpgradeManifest[] {
  const out = packageManifests(namespace.upgradeManifests, managed);
  for (const [name, value] of Object.entries(namespace)) {
    if (name === "upgradeManifests") continue;
    if (isUpgradeManifest(value)) {
      out.push(value);
      continue;
    }
    if (Array.isArray(value)) {
      for (const inner of value) {
        if (isUpgradeManifest(inner)) out.push(inner);
      }
    }
  }
  return out;
}

type IndexRegistry = Pick<
  IDocumentModelRegistry,
  "replaceIndexPackages" | "selectorRefusals" | "selectorApprovals"
>;

type FamilyUpdates = {
  readonly staticModels: readonly DocumentModelModule[];
  readonly onReplace: (types: string[]) => void;
};

type PendingLoad = {
  readonly url: string;
  readonly owner: string;
  readonly token: symbol;
  readonly mode: "load" | "reload" | "repair";
  readonly result: Promise<SourceReplacement>;
};

type Contribution = {
  readonly url: string;
  readonly models: readonly DocumentModelModule[];
  readonly manifests: readonly AnyUpgradeManifest[];
  readonly indexes?: ModelIndexPackage;
};

function combineSources(sources: ReadonlyMap<string, Contribution>) {
  const models = new Map<string, DocumentModelModule>();
  const manifests = new Map<string, AnyUpgradeManifest>();
  const packages: ModelIndexPackage[] = [];
  for (const source of sources.values()) {
    for (const model of source.models) {
      const key = moduleKey(model);
      const existing = models.get(key);
      if (existing) assertSameIndexExports(existing, model);
      models.set(key, model);
    }
    for (const manifest of source.manifests) {
      manifests.set(manifest.documentType, manifest);
    }
    if (source.indexes) packages.push(source.indexes);
  }
  return {
    models,
    manifests,
    indexes: Object.freeze(appendIndexPackages([], packages)),
  };
}

export class WorkerPackageLoader implements IDocumentModelLoader {
  private readonly cdnUrl: string;
  private readonly importPackage: PackageImporter;
  private readonly resolvePackages: (documentType: string) => Promise<string[]>;
  private readonly moduleGraph: ModuleGraph;
  private sources = new Map<string, Contribution>();
  private combined = combineSources(this.sources);
  private revisions = new IndexSelectorHistory();
  private registry?: IndexRegistry;
  private fixed: readonly ModelIndexPackage[] = [];
  private readonly failures: PackageLoadFailure[] = [];
  private readonly pendingLoads = new Map<string, PendingLoad>();
  private readonly repairs = new Map<string, () => void>();
  private readonly withdrawn = new Set<string>();
  private families?: FamilyUpdates;

  constructor(options: WorkerPackageLoaderOptions) {
    this.cdnUrl = options.cdnUrl.replace(/\/$/, "");
    this.importPackage = options.importPackage;
    this.moduleGraph = new ModuleGraph({
      sharedImports: options.sharedImports,
      fetchSource: options.fetchSource,
      createModuleUrl: options.createModuleUrl,
      warn: options.warn,
    });
    const registryClient = new RegistryClient(options.cdnUrl);
    this.resolvePackages =
      options.resolvePackages ??
      ((documentType) =>
        registryClient.getPackagesByDocumentType(documentType));
  }

  async loadPackages(specs: string[]): Promise<DocumentModelModule[]> {
    await Promise.all(
      [...new Set(specs)].map((spec) => this.loadPackage(spec)),
    );
    return this.models;
  }

  /** Loads registry packages added or updated after boot; returns the types whose modules changed, and the failures. */
  async updatePackages(
    specs: string[],
  ): Promise<{ types: string[]; failures: PackageLoadFailure[] }> {
    const results = await Promise.all(
      [...new Set(specs)].map((spec) => this.loadPackage(spec)),
    );
    return summarize(results);
  }

  /** Loads URL-addressed packages (local project packages). Idempotent. */
  async loadSources(sources: WorkerPackageSource[]): Promise<void> {
    await Promise.all(
      sources.map((source) =>
        this.loadFromUrl(
          sourceKey(source),
          source.url,
          "load",
          source.packageName,
        ),
      ),
    );
  }

  /**
   * Replaces previously loaded sources with freshly imported ones (a vetra
   * watch rebuild re-sends the same source under a cache-busted URL). Returns
   * every document type touched - removed, re-added, or new - so the caller
   * can replace the registry's version families. A source whose import fails
   * keeps its previous modules and is reported in `failures`; one superseded
   * by a newer reload of the same source contributes nothing.
   */
  async reloadSources(
    sources: WorkerPackageSource[],
  ): Promise<{ types: string[]; failures: PackageLoadFailure[] }> {
    const results = await Promise.all(
      sources.map((source) =>
        this.loadFromUrl(
          sourceKey(source),
          source.url,
          "reload",
          source.packageName,
        ),
      ),
    );
    return summarize(results);
  }

  /**
   * A new tab can already have the corrected project, with no further save
   * to trigger a reload. Only a refusal from this store can activate its offer.
   */
  async offerSelectorRepair(source: WorkerPackageSource): Promise<void> {
    const key = sourceKey(source);
    const pending = this.pendingLoads.get(key);
    if (pending && pending.mode !== "repair") return;
    this.cancelRepair(key);
    const current = this.sources.get(key);
    const refused = this.selectorRefusals;
    const programs = current?.indexes?.indexSelectorPrograms;
    if (!refused || !programs?.length || current?.url === source.url) return;
    if (current?.indexes?.packageName !== (source.packageName ?? source.name))
      return;

    const repair = () =>
      this.loadFromUrl(key, source.url, "repair", source.packageName);
    if (programs.some(({ artifactDigest }) => refused.has(artifactDigest))) {
      await repair();
      return;
    }
    this.repairs.set(
      key,
      refused.subscribe((digest) => {
        if (programs.some(({ artifactDigest }) => artifactDigest === digest))
          void repair();
      }),
    );
  }

  private cancelRepair(key: string): void {
    this.repairs.get(key)?.();
    this.repairs.delete(key);
  }

  /** An uninstall retires pending registry imports, never a local source with the same name. */
  removePackages(names: string[]): void {
    const next = new Map(this.sources);
    const types = new Set<string>();
    for (const name of names) {
      if (name.startsWith(SOURCE_KEY_PREFIX)) continue;
      this.withdrawn.add(name);
      this.pendingLoads.delete(name);
      for (const model of next.get(name)?.models ?? []) {
        types.add(model.documentModel.global.id);
      }
      next.delete(name);
    }
    if (next.size !== this.sources.size) this.commit(next, types);
  }

  // On a miss, discover the package(s) for the type and import them on demand.
  async load(documentType: string): Promise<DocumentModelModule> {
    const existing = this.latestForType(documentType);
    if (existing) {
      return existing;
    }
    const packageNames = await this.resolvePackages(documentType);
    const failuresBefore = this.failures.length;
    await Promise.all(
      [...new Set(packageNames)]
        .filter((spec) => !this.withdrawn.has(packageName(spec)))
        .map((name) => this.loadPackage(name)),
    );
    const loaded = this.latestForType(documentType);
    if (loaded) {
      return loaded;
    }
    throw this.notLoadedError(
      documentType,
      packageNames,
      this.failures.slice(failuresBefore),
    );
  }

  get models(): DocumentModelModule[] {
    return [...new Set(this.combined.models.values())];
  }

  get upgradeManifests(): AnyUpgradeManifest[] {
    return [...this.combined.manifests.values()];
  }

  get selectorApprovals(): IDocumentModelRegistry["selectorApprovals"] {
    return this.registry?.selectorApprovals;
  }

  get selectorRefusals(): IDocumentModelRegistry["selectorRefusals"] {
    return this.registry?.selectorRefusals;
  }

  get indexPackages(): readonly ModelIndexPackage[] {
    return this.combined.indexes;
  }

  /** Catch up any on-demand imports made while the reactor was opening. */
  bindIndexRegistry(
    registry: IndexRegistry,
    installed: readonly ModelIndexPackage[],
    bundled: readonly ModelIndexPackage[] = [],
    families?: FamilyUpdates,
  ) {
    this.families = families;
    this.checkBundledModels(this.combined.models);
    this.fixed = bundled;
    this.replaceIndexes(registry, installed, this.indexPackages);
    for (const key of this.repairs.keys()) this.cancelRepair(key);
    this.registry = registry;
  }

  private checkBundledModels(models: ReadonlyMap<string, DocumentModelModule>) {
    for (const model of this.families?.staticModels ?? []) {
      const other = models.get(moduleKey(model));
      if (other) assertSameIndexExports(model, other);
    }
  }

  private commit(next: Map<string, Contribution>, types: Set<string>) {
    const combined = combineSources(next);
    const staged = this.revisions.withPackages(combined.indexes, {
      refused: this.selectorRefusals,
    });
    this.checkBundledModels(combined.models);
    if (this.registry)
      this.replaceIndexes(this.registry, this.indexPackages, combined.indexes);
    this.revisions = staged;
    this.sources = next;
    this.combined = combined;
    // Publish a coherent family before yielding to another import or read.
    this.families?.onReplace([...types]);
  }

  private replaceIndexes(
    registry: IndexRegistry,
    previous: readonly ModelIndexPackage[],
    next: readonly ModelIndexPackage[],
  ) {
    if (previous === next || (!previous.length && !next.length)) return;
    if (!registry.replaceIndexPackages)
      throw new Error("This registry cannot install package indexes.");
    registry.replaceIndexPackages(previous, [...this.fixed, ...next]);
  }

  get loadFailures(): PackageLoadFailure[] {
    return [...this.failures];
  }

  /** The highest registered version for a type, which is what a bare load resolves to. */
  private latestForType(documentType: string): DocumentModelModule | undefined {
    let latest: DocumentModelModule | undefined;
    for (const module of this.combined.models.values()) {
      if (module.documentModel.global.id !== documentType) {
        continue;
      }
      if (!latest || (module.version ?? 1) > (latest.version ?? 1)) {
        latest = module;
      }
    }
    return latest;
  }

  private notLoadedError(
    documentType: string,
    packageNames: string[],
    failures: PackageLoadFailure[],
  ): Error {
    if (packageNames.length === 0) {
      return new Error(`No package found for document model: ${documentType}`);
    }
    if (failures.length === 0) {
      return new Error(
        `Imported [${packageNames.join(", ")}] but document model not found: ${documentType}`,
      );
    }
    const cause =
      failures.length === 1
        ? failures[0].error
        : new AggregateError(failures.map((failure) => failure.error));
    return new Error(
      `Failed to import package(s) [${packageNames.join(", ")}] for document model: ${documentType}`,
      { cause },
    );
  }

  // Keyed by bare name: a bare spec takes whatever version is loaded, a pinned one replaces another.
  private loadPackage(spec: string): Promise<SourceReplacement> {
    const name = packageName(spec);
    const url = `${this.cdnUrl}/${spec}/browser/document-models/index.js`;
    this.withdrawn.delete(name);
    const loaded = this.sources.get(name)?.url;
    if (loaded !== undefined && (spec === name || loaded === url)) {
      if (loaded === url) this.pendingLoads.delete(name);
      return Promise.resolve({ status: "unchanged" });
    }
    return this.loadFromUrl(name, url);
  }

  // Concurrent loads of one URL share an import; a separate generation would
  // mark the earlier one stale and its caller would miss the module.
  private loadFromUrl(
    key: string,
    url: string,
    mode: PendingLoad["mode"] = "load",
    owner = packageName(key),
  ): Promise<SourceReplacement> {
    const reload = mode !== "load";
    if (reload) this.cancelRepair(key);
    if (!reload && key.startsWith(SOURCE_KEY_PREFIX) && this.sources.has(key)) {
      return Promise.resolve({ status: "unchanged" });
    }
    const pending = this.pendingLoads.get(key);
    if (!reload && pending?.url === url && pending.owner === owner)
      return pending.result;
    const token = Symbol();
    const result = this.replaceSource(key, url, owner, token).finally(() => {
      if (this.pendingLoads.get(key)?.token === token)
        this.pendingLoads.delete(key);
    });
    this.pendingLoads.set(key, { url, owner, token, result, mode });
    return result;
  }

  // Only the newest call per key commits, including when a package is removed
  // and reinstalled at the same version before the original import completes.
  private async replaceSource(
    key: string,
    url: string,
    owner: string,
    token: symbol,
  ): Promise<SourceReplacement> {
    let imported = false;
    try {
      const namespace = await this.importNamespace(key, url);
      if (this.pendingLoads.get(key)?.token !== token)
        return { status: "stale" };

      // Stage the complete replacement before changing the registry. A malformed
      // declaration must leave the previous models and their restrictions intact.
      imported = true;
      const next = new Map(this.sources);
      const previous = next.get(key);
      const models = Object.values(namespace).filter(isDocumentModelModule);
      if (Array.isArray(namespace.documentModels))
        for (const model of namespace.documentModels) {
          if (!isDocumentModelModule(model))
            throw new Error("Invalid package documentModels entry.");
          models.push(model);
        }
      const indexes = readIndexPackage(owner, namespace);
      const managed =
        !!indexes ||
        !!previous?.indexes ||
        hasModelIndexes(models) ||
        hasModelIndexes(previous?.models ?? []);
      next.set(key, {
        url,
        models,
        manifests: manifestsOf(namespace, managed),
        indexes,
      });
      const types = new Set(
        [...(previous?.models ?? []), ...models].map(
          (model) => model.documentModel.global.id,
        ),
      );
      this.commit(next, types);
      return { status: "replaced", types };
    } catch (error) {
      if (this.pendingLoads.get(key)?.token !== token)
        return { status: "stale" };
      const failure: PackageLoadFailure = {
        name: packageName(key),
        url,
        error,
        ...(imported && { invalidExports: true }),
      };
      this.failures.push(failure);
      return { status: "failed", failure };
    }
  }

  // Sources are dev-server or prebuilt worker modules; registry packages leave shared deps bare.
  private async importNamespace(
    key: string,
    url: string,
  ): Promise<Record<string, unknown>> {
    if (key.startsWith(SOURCE_KEY_PREFIX)) {
      return this.importPackage(url);
    }
    return this.importPackage(await this.moduleGraph.resolve(url));
  }
}

// Reloads replace by source NAME: a watch rebuild re-sends the same package
// under a new cache-busted URL, which must hit the same slot.
function sourceKey(source: WorkerPackageSource): string {
  return `${SOURCE_KEY_PREFIX}${source.name}`;
}
