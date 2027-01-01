import { readIndexPackage } from "@powerhousedao/reactor";
import type { DocumentModelModule } from "@powerhousedao/shared/document-model";
import { readFileSync } from "node:fs";
import { isAbsolute, join } from "node:path";
import type { DocumentModelEntry } from "./types.js";

/**
 * The one acceptance rule for a package's `document-models` module.
 *
 * The three package loaders duck-typed this independently and disagreed on
 * one case: the http loader required `documentModel` to be non-null, while
 * the import and vite loaders accepted any object merely carrying the key,
 * so an export shaped `{ documentModel: null }` registered as a model under
 * two loaders and vanished under the third. The strict rule is the correct
 * one — a module without its documentModel cannot define a document type —
 * and this predicate is now the single rule all three share, the same way
 * extractSubgraphs unified the subgraph rule.
 */
export function isDocumentModelModule(
  candidate: unknown,
): candidate is DocumentModelModule {
  if (candidate === null || typeof candidate !== "object") return false;
  if (!("documentModel" in candidate)) return false;
  const model = (candidate as { documentModel: unknown }).documentModel;
  return model !== null && model !== undefined;
}

const indexExports = ["indexes", "indexSelectorPrograms", "indexRestrictions"];

export function extractDocumentModels(
  namespace: Record<string, unknown>,
): DocumentModelModule[] {
  return Object.entries(namespace).flatMap(([key, value]) =>
    !indexExports.includes(key) && isDocumentModelModule(value) ? [value] : [],
  );
}

export class IndexPackageError extends Error {}

export function extractDocumentModelEntry(
  identifier: string,
  namespace: Record<string, unknown>,
): DocumentModelEntry {
  const documentModels = extractDocumentModels(namespace);
  if (!indexExports.some((key) => key in namespace)) {
    return { documentModels };
  }
  try {
    const name: unknown = isAbsolute(identifier)
      ? (
          JSON.parse(
            readFileSync(join(identifier, "package.json"), "utf8"),
          ) as { name?: unknown }
        ).name
      : identifier;
    if (typeof name !== "string")
      throw new Error("The local package has no name.");
    const indexPackage = readIndexPackage(name, namespace);
    return { documentModels, ...(indexPackage && { indexPackage }) };
  } catch (cause) {
    throw new IndexPackageError(
      "PH-DM-INDEX-EXPORT: " +
        identifier +
        ": " +
        (cause instanceof Error ? cause.message : "Invalid package indexes."),
      { cause },
    );
  }
}
