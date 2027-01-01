import type {
  DefinitionDiagnostic,
  DefinitionPath,
  DefinitionSource,
  DocumentModelModule,
  Sha256Digest,
  UpgradeManifest,
} from "@powerhousedao/shared/document-model";
import { existsSync } from "node:fs";
import { dirname, isAbsolute, join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  rejectionReceived,
  snapshotArray,
  snapshotRecord,
  compareDefinitionPaths,
  describeReceived,
  sortDefinitionDiagnostics,
  compareCodeUnits,
} from "@powerhousedao/shared/definition/kernel";
import {
  compareDefinitionSources,
  type InternalResolution,
  normalizeSpecifier,
  packageRoots,
  publicResolution,
  realModulePath,
  resolveDefinitionSources,
  resolveRequestedSources,
} from "./definition-source-resolution.js";
import type {
  DefinitionSourceLoadRequest,
  DefinitionSourceResolution,
  DefinitionSourceSelectionRequest,
  LoadedDefinition,
  LoadedDefinitionSet,
  TypeScriptSourceImportInterface,
} from "./definition-source-types.js";
import { toolingDiagnostics } from "./diagnostic-codes.js";
import {
  describeThrown,
  importFailureRepair,
  readProperty,
  structuredDiagnostics,
} from "./structured-diagnostics.js";

type Manifest = UpgradeManifest<readonly number[]>;

type Collected = {
  readonly documentModels: LoadedDefinition<DocumentModelModule>[];
  readonly upgradeManifests: LoadedDefinition<Manifest>[];
  readonly diagnostics: DefinitionDiagnostic[];

  readonly visited: Map<object, number>;
  readonly claimed: Map<
    string,
    { readonly source: DefinitionSource; readonly path: DefinitionPath }
  >;
};

type ImportedNamespace =
  | { readonly ok: true; readonly value: Readonly<Record<string, unknown>> }
  | {
      readonly ok: false;
      readonly diagnostics: (
        source: DefinitionSource,
      ) => readonly DefinitionDiagnostic[];
    };

const KEY_SEPARATOR = String.fromCharCode(0);

function isSha256Digest(value: unknown): value is Sha256Digest {
  return typeof value === "string" && /^sha256:[0-9a-f]{64}$/.test(value);
}

function isVersionList(value: unknown): value is readonly number[] {
  return (
    Array.isArray(value) &&
    value.every(
      (version) => Number.isSafeInteger(version) && (version as number) > 0,
    )
  );
}

/**
 * A module keeps its stored model in `documentModel.global`. A namespace that
 * exports a `reducer` beside the stored model itself, as a generated version
 * barrel does, is not a module; the modules it exports are visited instead.
 */
function isDocumentModelModule(record: Readonly<Record<string, unknown>>) {
  if (typeof record.reducer !== "function") return false;
  const documentModel = snapshotRecord(record.documentModel, undefined, []);
  return (
    documentModel.ok &&
    snapshotRecord(documentModel.value.global, undefined, []).ok
  );
}

function isUpgradeManifest(record: Readonly<Record<string, unknown>>) {
  return (
    typeof record.documentType === "string" &&
    Number.isSafeInteger(record.latestVersion) &&
    isVersionList(record.supportedVersions) &&
    snapshotRecord(record.upgrades, undefined, []).ok
  );
}

function familyMembers(
  record: Readonly<Record<string, unknown>>,
): readonly unknown[] | undefined {
  if (typeof record.at !== "function" || record.upgradeManifest === undefined) {
    return undefined;
  }
  const modules = snapshotArray(record.modules, []);
  return modules.ok ? modules.value : undefined;
}

function documentTypeOf(module: unknown): string {
  const stored = snapshotRecord(
    (module as { documentModel?: unknown }).documentModel,
    undefined,
    [],
  );
  const global = stored.ok
    ? snapshotRecord(stored.value.global, undefined, [])
    : undefined;
  return global?.ok === true && typeof global.value.id === "string"
    ? global.value.id
    : "";
}

function extendSource(
  source: DefinitionSource,
  path: DefinitionPath,
): DefinitionSource {
  const exportPath = [...(source.exportPath ?? []), ...path.map(String)];
  return {
    specifier: source.specifier,
    ...(exportPath.length > 0 && { exportPath }),
  };
}

function claim(
  collected: Collected,
  logicalKey: string,
  describe: string,
  source: DefinitionSource,
  path: DefinitionPath,
): void {
  const existing = collected.claimed.get(logicalKey);
  if (existing === undefined) {
    collected.claimed.set(logicalKey, { source, path });
    return;
  }
  collected.diagnostics.push(
    toolingDiagnostics.create({
      code: "PH-PKG-LOGICAL-COLLISION",
      source,
      path,
      message: `Two different values both declare ${describe}, so a host registering this package would keep only one of them.`,
      expected: "one value per logical definition",
      received: describe,
      repair:
        "Export one canonical value for this definition and remove the other export.",
      related: [
        {
          source: existing.source,
          path: existing.path,
          message: "The first value claiming it is here.",
        },
      ],
    }),
  );
}

function collectDocumentModel(
  collected: Collected,
  value: object,
  source: DefinitionSource,
  path: DefinitionPath,
): void {
  const module = value as DocumentModelModule;
  collected.documentModels.push({ source, path, value: module });
  const documentType = documentTypeOf(module);
  const version = (module as { version?: unknown }).version;

  if (documentType === "" || typeof version !== "number") return;
  claim(
    collected,
    ["document-model", documentType, String(version)].join(KEY_SEPARATOR),
    `document model ${documentType} version ${String(version)}`,
    source,
    path,
  );
}

function collectUpgradeManifest(
  collected: Collected,
  value: object,
  source: DefinitionSource,
  path: DefinitionPath,
): void {
  const manifest = value as Manifest;
  collected.upgradeManifests.push({ source, path, value: manifest });
  claim(
    collected,
    ["upgrade-manifest", manifest.documentType].join(KEY_SEPARATOR),
    `the upgrade manifest of ${manifest.documentType}`,
    source,
    path,
  );
}

/**
 * How many definitions `value` holds. One that an earlier source already
 * collected is counted again without being collected twice.
 */
function visit(
  collected: Collected,
  value: unknown,
  source: DefinitionSource,
  path: DefinitionPath,
): number {
  if (value === null || typeof value !== "object") return 0;
  const alias = collected.visited.get(value);
  if (alias !== undefined) return alias;

  collected.visited.set(value, 0);
  const found = walk(collected, value, source, path);
  collected.visited.set(value, found);
  return found;
}

function walk(
  collected: Collected,
  value: object,
  source: DefinitionSource,
  path: DefinitionPath,
): number {
  const array = snapshotArray(value, path);
  if (array.ok) {
    return array.value.reduce<number>(
      (count, member, index) =>
        count + visit(collected, member, source, [...path, index]),
      0,
    );
  }
  const plain = snapshotRecord(value, undefined, path);
  if (!plain.ok) {
    if (plain.reason !== "accessor" && plain.reason !== "inspection-failed") {
      return 0;
    }
    collected.diagnostics.push(
      toolingDiagnostics.create({
        code: "PH-PKG-DEFINITION-UNINSPECTABLE",
        source: extendSource(source, path),
        path,
        message: `This export could not be read safely (${plain.reason}).`,
        expected: "a plain object, an array, or a materialized definition",
        received: rejectionReceived(plain),
        repair:
          "Export plain values: a getter or a Proxy hides what the loader reads.",
      }),
    );
    return 0;
  }
  const record = plain.value;
  const members = familyMembers(record);
  if (members !== undefined) {
    const count = members.reduce<number>(
      (total, member, index) =>
        total + visit(collected, member, source, [...path, "modules", index]),
      0,
    );
    return (
      count +
      visit(collected, record.upgradeManifest, source, [
        ...path,
        "upgradeManifest",
      ])
    );
  }
  if (isDocumentModelModule(record)) {
    collectDocumentModel(collected, value, extendSource(source, path), path);
    return 1;
  }
  if (isUpgradeManifest(record)) {
    collectUpgradeManifest(collected, value, extendSource(source, path), path);
    return 1;
  }
  return Object.keys(record)
    .sort(compareCodeUnits)
    .reduce<number>(
      (count, key) =>
        count + visit(collected, record[key], source, [...path, key]),
      0,
    );
}

function checkManifestCoverage(collected: Collected): void {
  const versionsByType = new Map<string, number[]>();
  for (const entry of collected.documentModels) {
    const documentType = documentTypeOf(entry.value);
    const version = (entry.value as { version?: unknown }).version;
    if (documentType === "" || typeof version !== "number") continue;
    versionsByType.set(documentType, [
      ...(versionsByType.get(documentType) ?? []),
      version,
    ]);
  }
  const ascending = (left: number, right: number) => left - right;
  for (const manifest of collected.upgradeManifests) {
    const { documentType, supportedVersions, latestVersion, upgrades } =
      manifest.value;
    const definition = { kind: "document-model", key: documentType } as const;
    const loaded = [...(versionsByType.get(documentType) ?? [])].sort(
      ascending,
    );
    const declared = [...supportedVersions].sort(ascending);
    if (
      JSON.stringify(loaded) !== JSON.stringify(declared) ||
      latestVersion !== declared.at(-1)
    ) {
      collected.diagnostics.push(
        toolingDiagnostics.create({
          code: "PH-DM-DECLARATION-INVALID",
          source: manifest.source,
          definition,
          path: manifest.path,
          message:
            "The upgrade manifest and the selected modules of this document type describe different version sets.",
          expected: `supportedVersions ${JSON.stringify(loaded)} with latestVersion ${String(loaded.at(-1))}`,
          received: `supportedVersions ${JSON.stringify(declared)} with latestVersion ${String(latestVersion)}`,
          repair:
            "Export the whole family that materialize returned, so its modules and its manifest stay one declaration.",
        }),
      );
      continue;
    }
    const expected = declared.slice(1).map((version) => `v${version}`);
    const actual = Object.keys(upgrades).sort(compareCodeUnits);
    if (
      JSON.stringify(actual) !==
      JSON.stringify([...expected].sort(compareCodeUnits))
    ) {
      collected.diagnostics.push(
        toolingDiagnostics.create({
          code: "PH-DM-DECLARATION-INVALID",
          source: manifest.source,
          definition,
          path: [...manifest.path, "upgrades"],
          message:
            "The upgrade manifest does not carry exactly one transition for each version after the first.",
          expected: expected.join(", ") || "no transitions",
          received: actual.join(", ") || "no transitions",
          repair: "Publish the manifest materialize returned, unmodified.",
        }),
      );
    }
  }
}

/**
 * A native namespace carries a `Symbol.toStringTag` key and Vite's SSR
 * namespace exposes exports through getters; the data-property rules would
 * reject both without this flattening.
 */
function namespaceSnapshot(value: unknown): Readonly<Record<string, unknown>> {
  if (
    value === null ||
    (typeof value !== "object" && typeof value !== "function")
  ) {
    throw new TypeError(
      `The import adapter returned ${describeReceived(value)} instead of a module namespace.`,
    );
  }
  return Object.freeze({ ...(value as Record<string, unknown>) });
}

function unresolvedBareImportOf(error: unknown): string | undefined {
  if (!(error instanceof Error)) return undefined;
  const match =
    /^Cannot find (?:package|module) '([^']+)' imported from '?(.+?)'?$/m.exec(
      error.message,
    );
  if (match === null) return undefined;
  const [, specifier, importer] = match;
  if (/^(?:[./\\]|[a-zA-Z][\w+.-]*:)/.test(specifier)) return undefined;
  const name = specifier
    .split("/")
    .slice(0, specifier.startsWith("@") ? 2 : 1)
    .join("/");
  const from = importer.startsWith("file:")
    ? fileURLToPath(importer)
    : importer;
  if (!isAbsolute(from)) return undefined;
  for (let directory = dirname(from); ; directory = dirname(directory)) {
    if (existsSync(join(directory, "node_modules", name))) return undefined;
    if (dirname(directory) === directory) return name;
  }
}

function importDiagnostics(
  error: unknown,
  source: DefinitionSource,
  missing: boolean,
): readonly DefinitionDiagnostic[] {
  if (missing) {
    return [
      toolingDiagnostics.create({
        code: "PH-IMPORT-FAILED",
        source,
        path: [],
        message: "This source module does not exist.",
        expected: "an existing module inside the package",
        received: source.specifier,
        repair:
          "Restore the module, or remove the model directory that names it.",
      }),
    ];
  }
  const structured = structuredDiagnostics(error, source);
  if (structured !== undefined) return structured;
  const unresolved = unresolvedBareImportOf(error);
  const received = describeThrown(error);
  return [
    toolingDiagnostics.create({
      code: "PH-IMPORT-FAILED",
      source,
      path: [],
      message:
        unresolved === undefined
          ? "This definition source could not be imported."
          : `This definition source could not resolve the import ${unresolved}.`,
      expected:
        unresolved === undefined
          ? "an importable TypeScript module"
          : `a project alias or installed dependency resolving ${unresolved}`,
      received,
      repair:
        unresolved === undefined
          ? importFailureRepair(
              received,
              "Fix this module or one of its imports, then load it again.",
            )
          : `Check the project tsconfig paths and package dependencies for ${unresolved}. If it is an npm package, list it in package.json and install dependencies.`,
    }),
  ];
}

type SelectedExport =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly diagnostic: DefinitionDiagnostic };

function selectExport(
  source: DefinitionSource,
  namespace: Readonly<Record<string, unknown>>,
): SelectedExport {
  let current: unknown = namespace;
  const exportPath = source.exportPath ?? [];
  for (const [index, key] of exportPath.entries()) {
    const read =
      current !== null &&
      (typeof current === "object" || typeof current === "function")
        ? readProperty(current, key)
        : undefined;
    if (read?.ok !== true) {
      return {
        ok: false,
        diagnostic: toolingDiagnostics.create({
          code: "PH-CONFIG-SOURCE-INVALID",
          source,
          path: ["exportPath", index],
          message:
            read === undefined
              ? `The export pointer reads "${key}" from a value that has no properties.`
              : `The configured export "${key}" is absent, or is not a plain readable property.`,
          expected: read === undefined ? "an object or a namespace" : key,
          received: read === undefined ? describeReceived(current) : "missing",
          repair:
            "Point the export pointer at an exact exported property, spelled as it is exported.",
        }),
      };
    }
    current = read.value;
  }
  return { ok: true, value: current };
}

function sortBySource<T>(
  entries: readonly LoadedDefinition<T>[],
): readonly LoadedDefinition<T>[] {
  return [...entries].sort(
    (left, right) =>
      compareDefinitionSources(left.source, right.source) ||
      compareDefinitionPaths(left.path, right.path),
  );
}

function revisionDiagnostic(revision: unknown): DefinitionDiagnostic {
  return toolingDiagnostics.create({
    code: "PH-CONFIG-SOURCE-INVALID",
    path: ["packageRevision"],
    message:
      "The package revision is not a SHA-256 identifier, so no import can be bound to it.",
    expected: "sha256: followed by 64 lowercase hexadecimal digits",
    received:
      typeof revision === "string" ? revision : describeReceived(revision),
    repair: "Pass a revision digest of the package's current files.",
  });
}

function refusedModule(
  specifier: `./${string}`,
  code: "PH-CONFIG-SOURCE-INVALID" | "PH-CONFIG-SOURCE-OUTSIDE-PACKAGE",
  message: string,
  refusal: { readonly expected?: string; readonly repair?: string } = {},
): { readonly ok: false; readonly diagnostic: DefinitionDiagnostic } {
  return {
    ok: false,
    diagnostic: toolingDiagnostics.create({
      code,
      source: { specifier },
      path: [],
      message,
      expected:
        refusal.expected ??
        "a './' module path whose real path stays inside the package root",
      received: specifier,
      repair:
        refusal.repair ??
        "Keep the module inside the package, and do not reach it through a symlink that leaves the package.",
    }),
  };
}

type PackageModule = {
  readonly specifier: `./${string}`;
  readonly packageRootIdentity: string;
  readonly moduleIdentity: string;
};

/** The selected sources' containment rules, so a module outside the package is never imported. */
export function containedPackageModule(
  {
    packageRoot,
    packageRootIdentity,
  }: { readonly packageRoot: string; readonly packageRootIdentity: string },
  specifier: DefinitionSource["specifier"],
):
  | ({ readonly ok: true } & PackageModule)
  | { readonly ok: false; readonly diagnostic: DefinitionDiagnostic } {
  const normalized = normalizeSpecifier(specifier);
  if (!normalized.ok) {
    return refusedModule(
      specifier,
      normalized.code,
      normalized.message,
      normalized,
    );
  }
  const real = realModulePath(
    packageRoot,
    packageRootIdentity,
    normalized.specifier,
  );
  if (real.ok) {
    return {
      ok: true,
      specifier: normalized.specifier,
      packageRootIdentity,
      moduleIdentity: real.moduleIdentity,
    };
  }
  return real.reason === "outside"
    ? refusedModule(
        specifier,
        "PH-CONFIG-SOURCE-OUTSIDE-PACKAGE",
        "The package module resolves through a symlink that leaves the package root.",
      )
    : refusedModule(
        specifier,
        "PH-CONFIG-SOURCE-INVALID",
        "The package module path could not be resolved.",
      );
}

/** What discovery read besides its sources; absent for requested sources. */
type Discovered = Pick<
  LoadedDefinitionSet,
  "documentModelsDir" | "directories"
>;

function empty(
  resolution: DefinitionSourceResolution,
  discovered: Discovered,
): LoadedDefinitionSet {
  return {
    ...resolution,
    ...discovered,
    documentModels: [],
    upgradeManifests: [],
    sourcesWithDefinitions: [],
  };
}

/**
 * @experimental Imports the discovered definition sources and finds the
 * materialized document models, families and upgrade manifests they export.
 * It folds aliases, reports two values that claim one `documentType@version`,
 * and returns everything sorted by source, so neither directory order nor
 * import completion order changes a result. Validity belongs to the
 * adapters; registration belongs to the host.
 */
export class DefinitionSourceLoader {
  readonly #importer: TypeScriptSourceImportInterface;
  readonly #imports = new Map<
    string,
    Promise<Readonly<Record<string, unknown>>>
  >();
  #revision: Sha256Digest | undefined;

  constructor(importer: TypeScriptSourceImportInterface) {
    this.#importer = importer;
  }

  resolve(
    request: DefinitionSourceSelectionRequest,
  ): DefinitionSourceResolution {
    return publicResolution(resolveDefinitionSources(request));
  }

  /**
   * Imports the entry module of every model directory discovery finds and
   * collects the models, families and upgrade manifests it exports.
   */
  async normalizeDefinitionSources(
    request: DefinitionSourceLoadRequest,
  ): Promise<LoadedDefinitionSet> {
    request.signal?.throwIfAborted();
    const resolution = resolveDefinitionSources(request);
    return await this.#normalize(resolution, request, {
      ...(resolution.documentModelsDir !== undefined && {
        documentModelsDir: resolution.documentModelsDir,
      }),
      directories: resolution.directories,
    });
  }

  /**
   * @experimental Loads sources the caller names, through the same imports
   * and checks as discovered ones.
   */
  async normalizeRequestedSources(
    request: DefinitionSourceLoadRequest & {
      readonly sources: readonly unknown[];
    },
  ): Promise<LoadedDefinitionSet> {
    request.signal?.throwIfAborted();
    return await this.#normalize(resolveRequestedSources(request), request, {});
  }

  async #normalize(
    resolution: InternalResolution,
    request: DefinitionSourceLoadRequest,
    discovered: Discovered,
  ): Promise<LoadedDefinitionSet> {
    if (resolution.status !== "ready") {
      return empty(publicResolution(resolution), discovered);
    }
    if (!isSha256Digest(request.packageRevision)) {
      return empty(
        {
          packageRoot: resolution.packageRoot,
          sourceSet: resolution.sourceSet,
          status: "failed",
          diagnostics: [revisionDiagnostic(request.packageRevision)],
        },
        discovered,
      );
    }
    await this.#retainRevision(request.packageRevision);
    const namespaces = await this.#importModules(resolution, request);
    request.signal?.throwIfAborted();

    const collected: Collected = {
      documentModels: [],
      upgradeManifests: [],
      diagnostics: [...resolution.diagnostics],
      visited: new Map(),
      claimed: new Map(),
    };
    const sourcesWithDefinitions: DefinitionSource[] = [];
    for (const entry of resolution.resolved) {
      const namespace = namespaces.get(entry.moduleIdentity);
      if (namespace === undefined) continue;
      if (!namespace.ok) {
        collected.diagnostics.push(...namespace.diagnostics(entry.source));
        continue;
      }
      const selected = selectExport(entry.source, namespace.value);
      if (!selected.ok) {
        collected.diagnostics.push(selected.diagnostic);
        continue;
      }
      if (visit(collected, selected.value, entry.source, []) > 0) {
        sourcesWithDefinitions.push(entry.source);
      } else if (resolution.sourceSet.origin === "request") {
        collected.diagnostics.push(
          toolingDiagnostics.create({
            code: "PH-PKG-DEFINITION-UNRECOGNIZED",
            source: entry.source,
            path: [],
            message:
              "This source exports no materialized document model, so it adds no model to the package.",
            expected:
              "a module or family materialize returned, or a collection holding them",
            received: "no recognized definition",
            repair:
              "Export the value materialize(...) returned from this module.",
          }),
        );
      }
    }
    checkManifestCoverage(collected);

    const creations =
      resolution.sourceSet.origin === "discovery"
        ? resolution.resolved.flatMap(
            ({ source }) =>
              this.#importer
                .modelCreations?.(source.specifier)
                .map((value) => ({ source, value })) ?? [],
          )
        : [];
    const diagnostics = sortDefinitionDiagnostics(collected.diagnostics);
    return {
      packageRoot: resolution.packageRoot,
      sourceSet: resolution.sourceSet,
      ...discovered,
      status: diagnostics.some(({ severity }) => severity === "error")
        ? "failed"
        : "ready",
      diagnostics,
      documentModels: sortBySource(collected.documentModels),
      ...(creations.length && { modelCreations: creations }),
      upgradeManifests: sortBySource(collected.upgradeManifests),
      sourcesWithDefinitions,
    };
  }

  /**
   * @experimental Imports one package module through the same importer and
   * package revision as the selected sources, so a module both reach is
   * evaluated once. A module outside the package root is refused as an
   * outside source is. Experimental: tooling uses it for the project scalars
   * module.
   */
  async importPackageModule(
    request: DefinitionSourceLoadRequest & {
      readonly specifier: `./${string}`;
    },
  ): Promise<
    | {
        readonly ok: true;
        readonly namespace: Readonly<Record<string, unknown>>;
      }
    | {
        readonly ok: false;
        readonly diagnostics: readonly DefinitionDiagnostic[];
      }
  > {
    request.signal?.throwIfAborted();
    if (!isSha256Digest(request.packageRevision)) {
      return {
        ok: false,
        diagnostics: [revisionDiagnostic(request.packageRevision)],
      };
    }
    const contained = containedPackageModule(
      packageRoots(request),
      request.specifier,
    );
    if (!contained.ok)
      return { ok: false, diagnostics: [contained.diagnostic] };
    await this.#retainRevision(request.packageRevision);
    const imported = await this.#import(contained, request);
    return imported.ok
      ? { ok: true, namespace: imported.value }
      : {
          ok: false,
          diagnostics: imported.diagnostics({ specifier: request.specifier }),
        };
  }

  async dispose(): Promise<void> {
    const revision = this.#revision;
    this.#imports.clear();
    this.#revision = undefined;
    if (revision !== undefined) {
      await this.#importer.disposeRevision?.(revision);
    }
  }

  async #retainRevision(revision: Sha256Digest): Promise<void> {
    if (this.#revision === revision) return;
    const superseded = this.#revision;
    this.#imports.clear();
    this.#revision = revision;
    if (superseded !== undefined) {
      await this.#importer.disposeRevision?.(superseded);
    }
  }

  /** One evaluation per module and revision, whichever path asks first. */
  async #import(
    module: PackageModule,
    request: DefinitionSourceLoadRequest,
  ): Promise<ImportedNamespace> {
    const { moduleIdentity } = module;
    let namespace = this.#imports.get(moduleIdentity);
    if (namespace === undefined) {
      namespace = this.#importer.importModule({
        // Use the real root so symlink aliases cannot evaluate the module twice.
        packageRoot: module.packageRootIdentity,
        specifier: module.specifier,
        packageRevision: request.packageRevision,
        ...(request.signal !== undefined && { signal: request.signal }),
      });
      this.#imports.set(moduleIdentity, namespace);
      void namespace.catch(() => this.#imports.delete(moduleIdentity));
    }
    try {
      return { ok: true, value: namespaceSnapshot(await namespace) };
    } catch (error) {
      const missing = !existsSync(moduleIdentity);
      return {
        ok: false,
        diagnostics: (source) => importDiagnostics(error, source, missing),
      };
    }
  }

  async #importModules(
    resolution: InternalResolution,
    request: DefinitionSourceLoadRequest,
  ): Promise<Map<string, ImportedNamespace>> {
    const results = new Map<string, ImportedNamespace>();
    // Evaluate serially so aliases and their family share one module evaluation.
    for (const { moduleIdentity, source } of resolution.resolved) {
      if (results.has(moduleIdentity)) continue;
      const module = {
        specifier: source.specifier,
        packageRootIdentity: resolution.packageRootIdentity,
        moduleIdentity,
      };
      results.set(moduleIdentity, await this.#import(module, request));
    }
    return results;
  }
}
