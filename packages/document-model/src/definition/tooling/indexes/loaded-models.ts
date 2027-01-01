import type { DefinitionDiagnostic } from "@powerhousedao/shared/document-model";
import type { NormalizedDocumentModelArtifact } from "../adapters/types.js";
import type {
  LoadedDefinitionSet,
  ModelCreation,
} from "../definition-source-types.js";
import { toolingDiagnostics } from "../diagnostic-codes.js";

// A spread or Object.assign can add metadata without changing the model.
// Compare data properties by reference. Reading a getter here would execute
// project code and could yield a different plan on each access.
function sameModule(original: object, exported: object) {
  if (original === exported) return true;
  return [
    "documentModel",
    "version",
    "definition",
    "indexes",
    "reducer",
    "actions",
    "utils",
  ].every((name) => {
    const source = Object.getOwnPropertyDescriptor(original, name);
    const target = Object.getOwnPropertyDescriptor(exported, name);
    return (
      source &&
      "value" in source &&
      target &&
      "value" in target &&
      source.value === target.value
    );
  });
}

// Runtime filters, generated keys and arbitrary helper calls do not have
// a sound static inverse. Compare actual module identities after all entries
// have run, so re-exports from a different entry still count.
export function missingCreations(loaded: LoadedDefinitionSet) {
  const key = (id: string, version: number | undefined) =>
    JSON.stringify([id, version]);
  const modules = new Map(
    loaded.documentModels.map(({ value }) => [
      key(value.documentModel.global.id, value.version),
      value,
    ]),
  );
  // A helper can materialize a token for local use and again for export.
  // The token identifies the compiled plan. The id and version alone do
  // not distinguish two declarations with different indexes.
  const origins = new Map<object, ModelCreation>();
  for (const { value } of loaded.modelCreations ?? []) {
    if (!value.module) continue;
    const published = modules.get(key(value.id, value.version));
    if (published && sameModule(value.module, published))
      origins.set(published, value);
  }
  const declared = new Set<string>();
  const reported = new Set<string>();
  const diagnostics: DefinitionDiagnostic[] = [];
  for (const {
    source,
    value: { id, version, module, materializedFrom, upgradeFamily },
  } of loaded.modelCreations ?? []) {
    const identity = key(id, version);
    const published = modules.get(identity);
    const origin = published && origins.get(published);
    const duplicate = module === undefined && declared.has(identity);
    if (module === undefined) declared.add(identity);
    if (
      published &&
      !duplicate &&
      (module === undefined ||
        origin?.module === module ||
        (materializedFrom &&
          origin?.materializedFrom === materializedFrom &&
          (!upgradeFamily || origin.upgradeFamily === upgradeFamily)))
    )
      continue;
    if (reported.has(identity)) continue;
    reported.add(identity);
    diagnostics.push(
      toolingDiagnostics.create({
        code: "PH-PKG-DEFINITION-UNREGISTERED",
        source,
        path: [],
        definition: { kind: "document-model", key: id, version },
        message: `No model entry exports the ${id}@${version} instance created while loading ${source.specifier}.`,
        expected: "each declared version exported once",
        received: published
          ? "a different instance of the same version"
          : "no model export",
        repair: published
          ? upgradeFamily
            ? "Export every member from the same materialized family to preserve its upgrades."
            : "Reuse the same version across exports and keep its compiled indexes intact."
          : "Export this module or its entire family from a model entry. Check filters on the exported collection.",
      }),
    );
  }
  return diagnostics;
}

export function missingFamilyMembers(
  loaded: LoadedDefinitionSet,
  artifacts: readonly NormalizedDocumentModelArtifact[],
  versions: ReadonlyMap<string, ReadonlySet<number>>,
) {
  const errors: DefinitionDiagnostic[] = [];
  // A materialized member retains the whole family, even when the package
  // exports no manifest. Runtime filters and computed versions can hide a
  // member that preview could not identify.
  const entriesByPath = new Set(
    loaded.sourceSet.sources.map(({ specifier }) => specifier),
  );
  const checked = new Set<string>();
  for (const { source, documentType, definition } of artifacts) {
    if (!entriesByPath.has(source.specifier) || checked.has(documentType))
      continue;
    checked.add(documentType);
    const actual = versions.get(documentType);
    for (const { version } of definition.specifications) {
      if (actual?.has(version)) continue;
      errors.push(
        toolingDiagnostics.create({
          code: "PH-PKG-DEFINITION-UNREGISTERED",
          source,
          path: [],
          definition: { kind: "document-model", key: documentType, version },
          message: `No model entry exports ${documentType}@${version} from this family.`,
          expected: "a module for every version of the family",
          received: "no model export",
          repair: `Export the family, its modules, or family.at(${version}) from a model entry.`,
        }),
      );
    }
  }
  return errors;
}
