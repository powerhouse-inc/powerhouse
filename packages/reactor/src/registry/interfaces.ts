import type { ModelIndexPackage } from "../indexes/catalog.js";
import type {
  DocumentModelModule,
  UpgradeManifest,
  UpgradeReducer,
  UpgradeTransition,
} from "@powerhousedao/shared/document-model";
import type { DocumentModelSource } from "../core/model-sources.js";

interface SelectorReceipts {
  has(artifactDigest: string): boolean;
  subscribe(notify: (artifactDigest: string) => void): () => void;
}

export type RegistrationResult<T> =
  | { status: "success"; item: T }
  | { status: "error"; item: T; error: Error };

/**
 * Loader that asynchronously resolves a document type to a
 * {@link DocumentModelSource}. Used by the queue to gate CREATE_DOCUMENT
 * jobs until the required model is available in the registry.
 *
 * Return an importable source ({ filePath } or { packageName }) whenever
 * possible: the resolver registers the resolved models on the host registry
 * and broadcasts importable sources to executor workers. A live
 * DocumentModelModule is also valid but host-only — it cannot cross a
 * worker-thread boundary, so worker pools will not receive it.
 */
export interface IDocumentModelLoader {
  load(documentType: string): Promise<DocumentModelSource>;
}

/**
 * Registry for managing document model modules.
 * Provides centralized access to document models' reducers, utils, and specifications.
 * Supports version-aware module storage and upgrade manifest management.
 */
export interface IDocumentModelRegistry {
  /** Store refusals supersede provisional loader observations only. New
   * subscribers receive earlier refusals from this registry before live ones. */
  readonly selectorRefusals?: SelectorReceipts;
  /** Exact artifacts confirmed by the store, including before a tab joins. */
  readonly selectorApprovals?: SelectorReceipts;
  registerIndexPackages?(...packages: ModelIndexPackage[]): void;
  unregisterIndexPackages?(...names: string[]): void;
  /** Replace only the previously installed contributions after validating the complete result. */
  replaceIndexPackages?(
    previous: readonly ModelIndexPackage[],
    incoming: readonly ModelIndexPackage[],
  ): void;
  getIndexPackages?(): readonly ModelIndexPackage[];
  /**
   * Register multiple modules at once.
   * Modules without a version field default to version 1.
   * Invalid or duplicate modules are skipped without breaking registration of the remaining modules.
   *
   * @param modules Document model modules to register
   * @returns Array of results, one per module, indicating success or failure
   */
  registerModules(
    ...modules: DocumentModelModule<any>[]
  ): RegistrationResult<DocumentModelModule<any>>[];

  /**
   * Unregister all versions of the specified document types.
   *
   * @param documentTypes The document types to unregister
   * @returns true if all modules were unregistered, false if any were not found
   */
  unregisterModules(...documentTypes: string[]): boolean;

  /**
   * Get a specific document model module by document type and optional version.
   * If version is not specified, returns the latest version.
   *
   * @param documentType The document type identifier
   * @param version Optional version number to retrieve
   * @returns The document model module
   * @throws ModuleNotFoundError if the document type or version is not registered
   */
  getModule(documentType: string, version?: number): DocumentModelModule<any>;

  /**
   * Get all registered document model modules.
   *
   * @returns Array of all registered modules
   */
  getAllModules(): DocumentModelModule<any>[];

  /**
   * Clear all registered modules and upgrade manifests.
   */
  clear(): void;

  /**
   * Get all supported versions for a document type, sorted in ascending order.
   *
   * @param documentType The document type identifier
   * @returns Array of version numbers sorted ascending
   * @throws ModuleNotFoundError if no modules are registered for the document type
   */
  getSupportedVersions(documentType: string): number[];

  /**
   * Get the latest (highest) version number for a document type.
   *
   * @param documentType The document type identifier
   * @returns The highest version number registered for this document type
   * @throws ModuleNotFoundError if no modules are registered for the document type
   */
  getLatestVersion(documentType: string): number;

  /**
   * Register upgrade manifests that define upgrade paths between versions.
   * Invalid or duplicate manifests are skipped without breaking registration of the remaining manifests.
   *
   * @param manifests Upgrade manifests to register
   * @returns Array of results, one per manifest, indicating success or failure
   */
  registerUpgradeManifests(
    ...manifests: UpgradeManifest<readonly number[]>[]
  ): RegistrationResult<UpgradeManifest<readonly number[]>>[];

  /**
   * Unregister upgrade manifests for the specified document types.
   * @param documentTypes The document types whose upgrade manifests should be unregistered
   * @returns true if all modules were unregistered, false if any were not found
   **/
  unregisterUpgradeManifests(...documentTypes: string[]): boolean;

  /**
   * Get the upgrade manifest for a document type.
   *
   * @param documentType The document type identifier
   * @returns The upgrade manifest
   * @throws ManifestNotFoundError if no manifest is registered for the document type
   */
  getUpgradeManifest(documentType: string): UpgradeManifest<readonly number[]>;

  /**
   * Compute the upgrade path from one version to another.
   * Returns the sequence of upgrade transitions needed.
   *
   * @param documentType The document type identifier
   * @param fromVersion The starting version
   * @param toVersion The target version
   * @returns Array of upgrade transitions in order
   * @throws DowngradeNotSupportedError if toVersion is less than fromVersion
   * @throws ManifestNotFoundError if no upgrade manifest is registered
   * @throws MissingUpgradeTransitionError if any transition in the path is missing
   */
  computeUpgradePath(
    documentType: string,
    fromVersion: number,
    toVersion: number,
  ): UpgradeTransition[];

  /**
   * Get the upgrade reducer for a single-step version transition.
   *
   * @param documentType The document type identifier
   * @param fromVersion The starting version
   * @param toVersion The target version (must be fromVersion + 1)
   * @returns The upgrade reducer function
   * @throws InvalidUpgradeStepError if toVersion is not fromVersion + 1
   * @throws ManifestNotFoundError if no upgrade manifest is registered
   * @throws MissingUpgradeTransitionError if the transition is not found
   */
  getUpgradeReducer(
    documentType: string,
    fromVersion: number,
    toVersion: number,
  ): UpgradeReducer<any, any>;
}
