import type { DocumentModelModule } from "@powerhousedao/shared/document-model";
import { compareCodeUnits } from "@powerhousedao/shared/definition/kernel";
import { isLegacyDocumentModelModule } from "@powerhousedao/shared/definition";
import type { NormalizedDocumentModelArtifact } from "../adapters/types.js";
import type { LoadedDefinition } from "../definition-source-types.js";
import {
  type DocumentModelDirectory,
  packageSpecifier,
} from "../model-directories.js";

/**
 * @experimental How a legacy document model is laid out in its directory.
 *
 * - `stored`: `<name>/<name>.json`, with or without generated code.
 * - `generated`: generated code (`gen/` or `v<N>/gen/`) without `<name>.json`.
 * - `hand-written`: an entry module that exports a document model module
 *   with no `definition`, so `defineDocumentModel` did not make it.
 */
export type LegacyDocumentModelLayout = "stored" | "generated" | "hand-written";

/** @experimental One model directory that holds a legacy document model. */
export type LegacyDocumentModel = {
  /** POSIX, package relative, e.g. `./document-models/todo`. */
  readonly directory: `./${string}`;
  /**
   * Distinct and sorted. Empty for `generated`, whose code nothing here
   * reads, and for a `stored` file that did not load.
   */
  readonly documentTypes: readonly string[];
} & (
  | { readonly layout: "stored"; readonly specification: `./${string}` }
  | { readonly layout: "generated" }
  | {
      readonly layout: "hand-written";
      readonly entry: `./${string}`;
      /** The legacy modules the loader collected from the entry. */
      readonly modules: readonly LoadedDefinition<DocumentModelModule>[];
    }
);

function distinctSorted(values: readonly string[]): readonly string[] {
  return [...new Set(values.filter((value) => value !== ""))].sort(
    compareCodeUnits,
  );
}

function documentTypeOf(module: DocumentModelModule): string {
  const id: unknown = module.documentModel.global.id;
  return typeof id === "string" ? id : "";
}

/**
 * @experimental Which model directories hold a legacy document model, in
 * discovery's order. Reads what discovery and the loader already found and
 * imports nothing. A legacy module that two directories export is listed
 * under the first one by sort, because the loader collects a value once.
 * An entry that exports both kinds of module is `hand-written`.
 */
export function findLegacyDocumentModels(input: {
  readonly packageRoot: string;
  readonly directories: readonly DocumentModelDirectory[];
  readonly documentModels: readonly LoadedDefinition<DocumentModelModule>[];
  readonly artifacts: readonly NormalizedDocumentModelArtifact[];
}): readonly LegacyDocumentModel[] {
  const { packageRoot, directories, documentModels, artifacts } = input;
  return directories.flatMap((entry): LegacyDocumentModel[] => {
    const directory = packageSpecifier(packageRoot, entry.path);
    switch (entry.kind) {
      case "stored":
        return [
          {
            directory,
            layout: "stored",
            specification: entry.specification,
            documentTypes: distinctSorted(
              artifacts
                .filter(
                  ({ source }) => source.specifier === entry.specification,
                )
                .map(({ documentType }) => documentType),
            ),
          },
        ];
      case "generated":
        return [{ directory, layout: "generated", documentTypes: [] }];
      case "module": {
        const modules = documentModels.filter(
          ({ source, value }) =>
            source.specifier === entry.entry &&
            isLegacyDocumentModelModule(value),
        );
        if (modules.length === 0) return [];
        return [
          {
            directory,
            layout: "hand-written",
            entry: entry.entry,
            modules,
            documentTypes: distinctSorted(
              modules.map(({ value }) => documentTypeOf(value)),
            ),
          },
        ];
      }
      case "invalid":
      case "none":
        return [];
    }
  });
}
