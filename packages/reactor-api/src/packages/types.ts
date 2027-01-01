import type { ModelIndexPackage } from "@powerhousedao/reactor";
import type { ProcessorFactoryBuilder } from "../types.js";
import type { SubgraphClass } from "../graphql/types.js";
import type {
  DocumentModelModule,
  UpgradeManifest,
} from "@powerhousedao/shared/document-model";
import type { ILogger } from "document-model";
import type { ReportError } from "../utils/detached.js";
import type { ScalarExport } from "./scalar-exports.js";

// One entry of a reactor package's pieces list, declared here rather than
// imported so reactor-api needs no dependency on a package meant for pieces.
export interface PackagePiece {
  name: string;
  /** Built output, relative to the package root: a directory in npm shape. */
  bundle?: string;
  /** Built output, relative to the package root: a single module file. */
  entry?: string;
}

// A declared piece, located. Absolute either way, because what consumes it is
// a worker that knows nothing of the package the piece came from.

// A path when the package is on this disk; a URL when it was loaded from a
// registry, which serves the built module but nothing to point a path at.
export interface PackagePieceEntry {
  name: string;
  /** The version of the package that ships it. */
  version: string;
  entryPath?: string;
  bundleDir?: string;
  entryUrl?: string;
}

/** One evaluation of the package's document-models entry. */
export interface DocumentModelEntry {
  documentModels: DocumentModelModule[];
  indexPackage?: ModelIndexPackage;
}

export interface IPackageLoader {
  name: string;
  loadDocumentModelEntry?(identifier: string): Promise<DocumentModelEntry>;
  loadDocumentModels(
    identifier: string,
    immediate?: boolean,
  ): Promise<DocumentModelModule[]>;
  /**
   * Loads the upgrade manifests a package exports alongside its document
   * models. Optional: loaders that predate versioned models may omit it.
   */
  loadUpgradeManifests?(
    identifier: string,
  ): Promise<UpgradeManifest<readonly number[]>[]>;
  loadSubgraphs(
    identifier: string,
    immediate?: boolean,
  ): Promise<SubgraphClass[]>;
  /**
   * The branded named exports of the package's `./scalars` entry. Optional:
   * a loader without it answers for no package's scalars.
   */
  loadScalars?(identifier: string): Promise<ScalarExport[]>;
  loadProcessors(
    identifier: string,
    immediate?: boolean,
  ): Promise<ProcessorFactoryBuilder | null>;
  /** The pieces a package ships, each located absolutely on this disk. */
  loadPieces(
    identifier: string,
    immediate?: boolean,
  ): Promise<PackagePieceEntry[]>;
}

export interface ISubscriptionOptions {
  debounce?: number; // defaults to 100ms; the Vite loader waits at least 50ms
}

export interface ISubscribablePackageLoader extends IPackageLoader {
  /** Aliases of the same source root share one document-models entry and reload together. */
  watchRoot?(identifier: string): string | undefined;
  onDocumentModelsChange?(
    identifier: string,
    handler: (documentModels: DocumentModelModule[]) => void,
    options?: ISubscriptionOptions,
  ): () => void;
  onSubgraphsChange?(
    identifier: string,
    handler: (subgraphs: SubgraphClass[]) => void,
    options?: ISubscriptionOptions,
  ): () => void;
  onScalarsChange?(
    identifier: string,
    handler: (scalars: ScalarExport[]) => void,
    options?: ISubscriptionOptions,
  ): () => void;
  onProcessorsChange?(
    identifier: string,
    handler: (processors: ProcessorFactoryBuilder | null) => void,
    options?: ISubscriptionOptions,
  ): () => void;
  onPiecesChange?(
    identifier: string,
    handler: (pieces: PackagePieceEntry[]) => void,
    options?: ISubscriptionOptions,
  ): () => void;
}

export interface IPackageManager {
  onDocumentModelsChange(
    handler: (documentModels: Record<string, DocumentModelModule[]>) => unknown,
  ): void;
  /** Whether the manager loaded the package, from its options or config. */
  hasPackage(packageName: string): boolean;
  /** Drop an uninstalled package from every map and emit the change events. */
  removePackage(packageName: string): void;
}

export type IPackageLoaderOptions = {
  logger?: ILogger;
};

export type IPackageManagerOptions = {
  packages?: string[];
  /**
   * Packages loaded for their document models alone: scalars, document
   * models, indexes and upgrade manifests, never subgraphs, processors or pieces, on
   * the first load and on every reload. Each is loaded whether `packages`
   * names it or not; a package in both is loaded models only.
   */
  modelsOnly?: string[];
  configFile?: string;
  reportError?: ReportError;
  /**
   * The entry of `packages` that is the project under development. Set it
   * only for a host that runs in development: the manager then warns once per
   * process when that project has legacy document models or legacy subgraphs.
   * It leaves with their support in 6.4.
   */
  devProject?: string;
};

export interface PackageConfig {
  packageName: string;
}

export interface PowerhouseConfig {
  packages?: PackageConfig[];
}

export type PackageManagerResult = {
  modelSources: ReadonlyMap<string, DocumentModelModule[]>;
  documentModels: DocumentModelModule[];
  indexPackages: ModelIndexPackage[];
  upgradeManifests: UpgradeManifest<readonly number[]>[];
  subgraphs: Map<string, SubgraphClass[]>;
  scalars: Map<string, ScalarExport[]>;
  processors: Map<string, ProcessorFactoryBuilder[]>;
  pieces: Map<string, PackagePieceEntry[]>;
};

// What a host binds its piece holder to: what is loaded now, and every change
// after. Declared as an interface so nothing outside has to name the manager.
export interface IPackagePieceSource {
  getPieces(): Map<string, PackagePieceEntry[]>;
  onPiecesChange(
    handler: (pieces: Map<string, PackagePieceEntry[]>) => void,
  ): void;
}
