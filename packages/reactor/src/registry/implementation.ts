import { canonicalIndexJson, IndexSelectorHistory } from "document-model";
import {
  appendIndexPackages,
  assertSameIndexExports,
  readIndexPackage,
  type ModelIndexPackage,
} from "../indexes/catalog.js";
import type {
  DocumentModelModule,
  UpgradeManifest,
  UpgradeReducer,
  UpgradeTransition,
} from "@powerhousedao/shared/document-model";
import {
  DowngradeNotSupportedError,
  DuplicateManifestError,
  DuplicateModuleError,
  InvalidUpgradeStepError,
  ManifestNotFoundError,
  MissingUpgradeTransitionError,
  ModuleNotFoundError,
} from "./errors.js";
import type {
  IDocumentModelRegistry,
  RegistrationResult,
} from "./interfaces.js";

function selectorReceipts() {
  const digests = new Set<string>();
  const listeners = new Set<(digest: string) => void>();
  return {
    record(digest: string) {
      if (digests.has(digest)) return;
      digests.add(digest);
      for (const notify of listeners) notify(digest);
    },
    stream: {
      has: (digest: string) => digests.has(digest),
      subscribe(notify: (digest: string) => void) {
        // Disconnecting a tab cannot stop delivery to other subscribers.
        const deliver = (digest: string) => {
          try {
            notify(digest);
          } catch {
            listeners.delete(deliver);
          }
        };
        listeners.add(deliver);
        for (const digest of digests) {
          deliver(digest);
          if (!listeners.has(deliver)) break;
        }
        return () => {
          listeners.delete(deliver);
        };
      },
    },
  };
}

/**
 * In-memory implementation of the IDocumentModelRegistry interface.
 * Manages document model modules with version-aware storage and upgrade manifest support.
 */
export class DocumentModelRegistry implements IDocumentModelRegistry {
  private packages: ModelIndexPackage[] = [];
  private revisions = new IndexSelectorHistory();
  private readonly refusals = selectorReceipts();
  private readonly approvals = selectorReceipts();
  readonly selectorRefusals = this.refusals.stream;
  readonly selectorApprovals = this.approvals.stream;

  recordSelectorRefusal(digest: string) {
    this.refusals.record(digest);
  }

  recordSelectorApproval(digest: string) {
    this.approvals.record(digest);
  }

  private readonly catalogListeners = new Set<() => void>();
  onCatalogChanged(callback: () => void) {
    this.catalogListeners.add(callback);
    return () => {
      this.catalogListeners.delete(callback);
    };
  }

  private catalogChanged() {
    for (const listener of this.catalogListeners) listener();
  }
  registerIndexPackages(...sources: ModelIndexPackage[]): void {
    if (sources.length) this.replaceIndexPackages([], sources);
  }

  replaceIndexPackages(
    previous: readonly ModelIndexPackage[],
    sources: readonly ModelIndexPackage[],
  ): void {
    const removed = new Set(previous.map((pkg) => canonicalIndexJson(pkg)));
    const retained = this.packages.filter(
      (pkg) => !removed.has(canonicalIndexJson(pkg)),
    );
    const incoming = sources.flatMap(
      (source) => readIndexPackage(source.packageName, { ...source }) ?? [],
    );
    const next = appendIndexPackages(retained, incoming);
    if (
      next.length === this.packages.length &&
      next.every(
        (pkg, i) =>
          pkg === this.packages[i] ||
          canonicalIndexJson(pkg) === canonicalIndexJson(this.packages[i]),
      )
    )
      return;
    this.revisions = this.revisions.withPackages(next, {
      refused: this.selectorRefusals,
      approved: this.selectorApprovals,
    });
    this.packages = next;
    this.catalogChanged();
  }

  unregisterIndexPackages(...names: string[]): void {
    const selected = this.packages.filter((pkg) =>
      names.includes(pkg.packageName),
    );
    if (selected.length) this.replaceIndexPackages(selected, []);
  }
  getIndexPackages(): readonly ModelIndexPackage[] {
    return [...this.packages];
  }

  private modules: DocumentModelModule<any>[] = [];
  private manifests: UpgradeManifest<readonly number[]>[] = [];

  registerModules(
    ...modules: DocumentModelModule<any>[]
  ): RegistrationResult<DocumentModelModule<any>>[] {
    return modules.map((module) => {
      try {
        const documentType = module.documentModel.global.id;
        const version = module.version ?? 1;

        for (let i = 0; i < this.modules.length; i++) {
          const existing = this.modules[i];
          const existingType = existing.documentModel.global.id;
          const existingVersion = existing.version ?? 1;

          if (existingType === documentType && existingVersion === version) {
            assertSameIndexExports(existing, module);
            throw new DuplicateModuleError(documentType, version);
          }
        }

        this.modules.push(module);
        this.catalogChanged();
        return { status: "success" as const, item: module };
      } catch (error) {
        return {
          status: "error" as const,
          item: module,
          error: error instanceof Error ? error : new Error(String(error)),
        };
      }
    });
  }

  unregisterModules(...documentTypes: string[]): boolean {
    let allFound = true;

    for (const documentType of documentTypes) {
      const hasModule = this.modules.some(
        (m) => m.documentModel.global.id === documentType,
      );

      if (!hasModule) {
        allFound = false;
      }

      this.modules = this.modules.filter(
        (m) => m.documentModel.global.id !== documentType,
      );
    }

    this.catalogChanged();
    return allFound;
  }

  getModule(documentType: string, version?: number): DocumentModelModule<any> {
    let latestModule: DocumentModelModule<any> | undefined;
    let latestVersion = -1;

    for (let i = 0; i < this.modules.length; i++) {
      const module = this.modules[i];
      const moduleType = module.documentModel.global.id;
      const moduleVersion = module.version ?? 1;

      if (moduleType === documentType) {
        if (version !== undefined && moduleVersion === version) {
          return module;
        }

        if (moduleVersion > latestVersion) {
          latestModule = module;
          latestVersion = moduleVersion;
        }
      }
    }

    if (version === undefined && latestModule !== undefined) {
      return latestModule;
    }

    throw new ModuleNotFoundError(documentType, version);
  }

  getAllModules(): DocumentModelModule<any>[] {
    return [...this.modules];
  }

  clear(): void {
    this.modules = [];
    this.manifests = [];
    this.packages = [];
    this.catalogChanged();
  }

  getSupportedVersions(documentType: string): number[] {
    const versions: number[] = [];

    for (const module of this.modules) {
      if (module.documentModel.global.id === documentType) {
        versions.push(module.version ?? 1);
      }
    }

    if (versions.length === 0) {
      throw new ModuleNotFoundError(documentType);
    }

    return versions.sort((a, b) => a - b);
  }

  getLatestVersion(documentType: string): number {
    let latest = -1;
    let found = false;

    for (const module of this.modules) {
      if (module.documentModel.global.id === documentType) {
        found = true;
        const version = module.version ?? 1;
        if (version > latest) {
          latest = version;
        }
      }
    }

    if (!found) {
      throw new ModuleNotFoundError(documentType);
    }

    return latest;
  }

  registerUpgradeManifests(
    ...manifestsToRegister: UpgradeManifest<readonly number[]>[]
  ): RegistrationResult<UpgradeManifest<readonly number[]>>[] {
    return manifestsToRegister.map((manifestToRegister) => {
      try {
        if (!manifestToRegister.documentType) {
          throw new Error("Upgrade manifest is missing a documentType");
        }

        for (const registeredManifest of this.manifests) {
          if (
            registeredManifest.documentType === manifestToRegister.documentType
          ) {
            throw new DuplicateManifestError(manifestToRegister.documentType);
          }
        }

        this.manifests.push(manifestToRegister);
        return { status: "success" as const, item: manifestToRegister };
      } catch (error) {
        return {
          status: "error" as const,
          item: manifestToRegister,
          error: error instanceof Error ? error : new Error(String(error)),
        };
      }
    });
  }

  unregisterUpgradeManifests(...documentTypes: string[]): boolean {
    let allFound = true;

    for (const documentType of documentTypes) {
      const hasManifest = this.manifests.some(
        (m) => m.documentType === documentType,
      );

      if (!hasManifest) {
        allFound = false;
      }

      this.manifests = this.manifests.filter(
        (m) => m.documentType !== documentType,
      );
    }

    return allFound;
  }

  getUpgradeManifest(documentType: string): UpgradeManifest<readonly number[]> {
    for (let i = 0; i < this.manifests.length; i++) {
      if (this.manifests[i].documentType === documentType) {
        return this.manifests[i];
      }
    }
    throw new ManifestNotFoundError(documentType);
  }

  computeUpgradePath(
    documentType: string,
    fromVersion: number,
    toVersion: number,
  ): UpgradeTransition[] {
    if (fromVersion === toVersion) {
      return [];
    }

    if (toVersion < fromVersion) {
      throw new DowngradeNotSupportedError(
        documentType,
        fromVersion,
        toVersion,
      );
    }

    const manifest = this.getUpgradeManifest(documentType);

    const path: UpgradeTransition[] = [];
    for (let v = fromVersion + 1; v <= toVersion; v++) {
      const key = `v${v}`;

      if (!(key in manifest.upgrades)) {
        throw new MissingUpgradeTransitionError(documentType, v - 1, v);
      }

      const transition =
        manifest.upgrades[key as keyof typeof manifest.upgrades];
      path.push(transition);
    }

    return path;
  }

  getUpgradeReducer(
    documentType: string,
    fromVersion: number,
    toVersion: number,
  ): UpgradeReducer<any, any> {
    if (toVersion !== fromVersion + 1) {
      throw new InvalidUpgradeStepError(documentType, fromVersion, toVersion);
    }

    const manifest = this.getUpgradeManifest(documentType);

    const key = `v${toVersion}`;

    if (!(key in manifest.upgrades)) {
      throw new MissingUpgradeTransitionError(
        documentType,
        fromVersion,
        toVersion,
      );
    }

    const transition = manifest.upgrades[key as keyof typeof manifest.upgrades];
    return transition.upgradeReducer;
  }
}
