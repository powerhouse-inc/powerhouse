import type { DocumentModelModule, DocumentSpecification } from "./types.js";

/**
 * The specification of the model version a module implements. Each module of a
 * family lists every version; one without a `version` implements the last.
 */
export function moduleSpecification({
  version,
  documentModel,
}: Pick<DocumentModelModule, "version" | "documentModel">):
  | DocumentSpecification
  | undefined {
  const { specifications } = documentModel.global;
  return (
    specifications.find((specification) => specification.version === version) ??
    specifications.at(-1)
  );
}
