import {
  operationErrorIdentity,
  type DefinitionDiagnostic,
} from "@powerhousedao/shared/document-model";
import { isScreamingSnakeCase } from "@powerhousedao/shared/definition/internal";
import type { NormalizedDocumentModelArtifact } from "../../adapters/types.js";
import {
  documentModelRef,
  servedSpecification,
} from "../../report/served-specification.js";
import { checkDiagnostics } from "../diagnostic-codes.js";
import type { DefinitionCheck } from "../types.js";

/**
 * `ph migrate --document-models` refuses a stored model whose error code is
 * not SCREAMING_SNAKE_CASE, which the Vetra editor can still write. An error
 * that several operations list is reported once, at its first listing.
 */
function codeFormat(
  artifact: NormalizedDocumentModelArtifact,
): readonly DefinitionDiagnostic[] {
  if (artifact.definition.compatibility.identity !== "explicit-schema-first") {
    return [];
  }
  const served = servedSpecification(artifact);
  if (served === undefined) return [];
  const reported = new Set<string>();
  return served.specification.modules.flatMap((module, moduleIndex) =>
    module.operations.flatMap((operation, operationIndex) =>
      operation.errors.flatMap((error, index) => {
        const identity = operationErrorIdentity({
          name: error.name ?? error.key,
          code: error.code,
        });
        if (identity === undefined || isScreamingSnakeCase(identity.code)) {
          return [];
        }
        const { name, code } = identity;
        const reports = error.code?.trim()
          ? `has the code ${JSON.stringify(code)}`
          : `has no code, so it reports its name ${JSON.stringify(code)}`;
        const key = JSON.stringify([name, code]);
        if (reported.has(key)) return [];
        reported.add(key);
        return [
          checkDiagnostics.create({
            code: "PH-DM-ERROR-CODE-FORMAT",
            source: artifact.source,
            definition: documentModelRef(artifact),
            path: [
              "specifications",
              served.index,
              "modules",
              moduleIndex,
              "operations",
              operationIndex,
              "errors",
              index,
              "code",
            ],
            message: `Error ${name} of operation ${module.name}.${operation.name ?? operation.key} in ${artifact.documentType} v${artifact.version} ${reports}, which is not SCREAMING_SNAKE_CASE. ph migrate --document-models refuses this model until it is; the model keeps working as it is.`,
            expected: "a SCREAMING_SNAKE_CASE code, such as ITEM_NOT_FOUND",
            received: code,
            repair:
              "Set the code to SCREAMING_SNAKE_CASE in the model, then migrate again.",
          }),
        ];
      }),
    ),
  );
}

export const errorCodeFormatCheck: DefinitionCheck = {
  name: "error-code-format",
  run: ({ artifacts }) => artifacts.flatMap(codeFormat),
};
