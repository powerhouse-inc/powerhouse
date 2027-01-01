import type { PackageManagerResult } from "./types.js";
import type {
  IDocumentModelRegistry,
  ModelIndexPackage,
  IProcessorManager as IReactorProcessorManager,
  ProcessorRecord as ReactorProcessorRecord,
} from "@powerhousedao/reactor";
import type { DocumentModelModule } from "@powerhousedao/shared/document-model";
import type { ProcessorFactory } from "@powerhousedao/shared/processors";
import { canonicalIndexJson, childLogger, type ILogger } from "document-model";
import type { GraphQLManager } from "../graphql/graphql-manager.js";
import type { IProcessorHostModule, Processor } from "../types.js";
import { reportFailure, type ReportError } from "../utils/detached.js";
import {
  getUniqueDocumentModels,
  type PackageManager,
} from "./package-manager.js";

export type PackageListenerOptions = {
  initial?: PackageManagerResult;
  logger?: ILogger;
  reportError?: ReportError;
};

export function updateIndexPackages(
  registry: IDocumentModelRegistry,
  previous: readonly ModelIndexPackage[],
  incoming: readonly ModelIndexPackage[],
) {
  const keyed = (packages: readonly ModelIndexPackage[]) =>
    new Map(packages.map((pkg) => [canonicalIndexJson(pkg), pkg]));
  const active = keyed(registry.getIndexPackages?.() ?? previous);
  const after = keyed(incoming);
  // Remove only the exact contributions owned by this loader. Other loaders
  // may have installed different restrictions or selectors under the same name.
  const removed = [...keyed(previous)].flatMap(([key, pkg]) =>
    active.has(key) && !after.has(key) ? [pkg] : [],
  );
  const added = [...after].flatMap(([key, pkg]) =>
    active.has(key) ? [] : [pkg],
  );
  if (!added.length && !removed.length) return;
  if (!removed.length && registry.registerIndexPackages) {
    registry.registerIndexPackages(...added);
    return;
  }
  if (!registry.replaceIndexPackages)
    throw new Error(
      "PH-DM-INDEX-EXPORT: the registry cannot replace package indexes atomically.",
    );
  registry.replaceIndexPackages(removed, added);
}

export function setupEventListeners(
  pkgManager: PackageManager,
  graphqlManager: GraphQLManager,
  reactorProcessorManager: Pick<
    IReactorProcessorManager,
    "registerFactory" | "unregisterFactory"
  >,
  moduleFor: (packageName: string) => IProcessorHostModule,
  documentModelRegistry?: IDocumentModelRegistry,
  {
    initial,
    logger = childLogger(["reactor-api", "package-listeners"]),
    reportError,
  }: PackageListenerOptions = {},
): void {
  const reporting = { logger, report: reportError };
  const typesOf = (models: readonly DocumentModelModule[]) =>
    new Set(models.map((m) => m.documentModel.global.id));
  const packagedTypes = new Map(
    Array.from(
      initial?.modelSources ?? pkgManager.getDocumentModels(),
      ([pkg, models]) => [pkg, typesOf(models)],
    ),
  );
  if (documentModelRegistry) {
    const owners = new Set(
      pkgManager.getIndexPackages().map((pkg) => pkg.packageName),
    );
    let installed =
      initial?.indexPackages ??
      documentModelRegistry
        .getIndexPackages?.()
        .filter((pkg) => owners.has(pkg.packageName)) ??
      [];
    pkgManager.bindIndexPackages((next) => {
      updateIndexPackages(documentModelRegistry, installed, next);
      installed = next;
    }, documentModelRegistry.selectorRefusals);
  }

  pkgManager.onDocumentModelsChange(async (packagedModels) => {
    if (documentModelRegistry) {
      // Whole version families: unregisterModules is type-scoped.
      const newModules = getUniqueDocumentModels(
        Object.values(packagedModels).flat(),
      );
      const incomingTypes = typesOf(newModules);

      // A failed load keeps its last good set; anything missing is gone.
      const removedTypes = new Set<string>();
      for (const types of packagedTypes.values()) {
        for (const type of types) {
          if (!incomingTypes.has(type)) removedTypes.add(type);
        }
      }
      packagedTypes.clear();
      for (const [pkg, models] of Object.entries(packagedModels)) {
        packagedTypes.set(pkg, typesOf(models));
      }
      if (removedTypes.size > 0) {
        documentModelRegistry.unregisterModules(...removedTypes);
        documentModelRegistry.unregisterUpgradeManifests(...removedTypes);
        logger.info(
          "Unregistered document models: @types",
          Array.from(removedTypes).join(", "),
        );
      }

      if (incomingTypes.size > 0) {
        documentModelRegistry.unregisterModules(...incomingTypes);
        const results = documentModelRegistry.registerModules(...newModules);
        for (const result of results) {
          if (result.status === "success") {
            logger.info(
              `Registered document model: ${result.item.documentModel.global.id} v${result.item.version ?? 1}`,
            );
          } else {
            logger.error(
              `Failed to register document model: ${result.error.message}`,
            );
          }
        }
      }

      // Manifests live in the document-models/ tree, so they change too.
      const manifests = pkgManager.getUniqueUpgradeManifests();
      if (manifests.length > 0) {
        documentModelRegistry.unregisterUpgradeManifests(
          ...manifests.map((m) => m.documentType),
        );
        const manifestResults = documentModelRegistry.registerUpgradeManifests(
          ...manifests,
        );
        for (const result of manifestResults) {
          if (result.status === "error") {
            logger.error(
              `Failed to register upgrade manifest: ${result.error.message}`,
            );
          }
        }
      }
    }
    try {
      await graphqlManager.regenerateDocumentModelSubgraphs();
    } catch (error) {
      reportFailure(
        reporting,
        error,
        "Document model change left subgraphs stale: @error",
      );
    }
  });

  pkgManager.onScalarsChange(async (scalars) => {
    try {
      await graphqlManager.applyScalarRegistry(scalars);
    } catch (error) {
      reportFailure(
        reporting,
        error,
        "Scalar change left subgraphs stale: @error",
      );
    }
  });

  pkgManager.onSubgraphsChange(async (packagedSubgraphs) => {
    try {
      await graphqlManager.applyPackageSubgraphs(packagedSubgraphs);
    } catch (error) {
      reportFailure(
        reporting,
        error,
        "Failed to apply package subgraphs: @error",
      );
    }
  });

  // ProcessorManager installs and removes a factory synchronously, then drains
  // its drives. Never queue a removal behind a drive that may not finish.
  const building = new Map<string, symbol>();
  let current = initial?.processors ?? new Map<string, Processor>();
  pkgManager.onProcessorsChange(async (processors) => {
    const previous = current;
    current = processors;
    const names = new Set([...previous.keys(), ...processors.keys()]);
    await Promise.all(
      [...names].map(async (packageName) => {
        const fns = processors.get(packageName);
        if (previous.get(packageName) === fns) return;
        const generation = Symbol();
        if (fns?.length) building.set(packageName, generation);
        else building.delete(packageName);
        try {
          await reactorProcessorManager.unregisterFactory(packageName);
        } catch (error) {
          reportFailure(
            reporting,
            error,
            "Failed to unregister processors of @package: @error",
            packageName,
          );
        }
        if (!fns?.length || building.get(packageName) !== generation) return;
        const factories = await Promise.allSettled(
          fns.map(async (fn) => fn(moduleFor(packageName))),
        );

        const validBuilders: ProcessorFactory[] = [];
        for (const factory of factories) {
          if (factory.status === "rejected") {
            reportFailure(
              reporting,
              factory.reason,
              "Processor factory builder of @package failed: @error",
              packageName,
            );
          } else if (typeof factory.value === "function") {
            validBuilders.push(factory.value);
          }
        }

        if (building.get(packageName) !== generation) return;
        building.delete(packageName);
        if (!validBuilders.length) return;

        try {
          await reactorProcessorManager.registerFactory(
            packageName,
            async (driveHeader) =>
              (
                await Promise.all(
                  validBuilders.map(async (driveFactory) => {
                    try {
                      const result = await driveFactory(driveHeader);
                      return result as unknown as ReactorProcessorRecord[];
                    } catch (error) {
                      reportFailure(
                        reporting,
                        error,
                        "Creating a processor of @package for drive @drive failed: @error",
                        packageName,
                        driveHeader.id,
                      );
                      return [];
                    }
                  }),
                )
              ).flat(),
          );
        } catch (error) {
          reportFailure(
            reporting,
            error,
            "Failed to register processors of @package: @error",
            packageName,
          );
        }
      }),
    );
  });
  if (initial) pkgManager.replayChangesSince(initial);
}
