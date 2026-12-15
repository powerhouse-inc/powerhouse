import type { RecordedError } from "@powerhousedao/codegen";
import type {
  DefinitionDiagnostic,
  DocumentModelDefinition,
} from "@powerhousedao/shared/document-model";
import { deriveDefinitionId } from "document-model/tooling";

/**
 * A definition loaded with placeholder errors, with the errors of the record
 * each placeholder stands for: the definition the record form stored.
 */
export function withRecordedErrors(
  definition: DocumentModelDefinition,
  recorded: ReadonlyMap<string, readonly RecordedError[]>,
): DocumentModelDefinition {
  const { documentType } = definition.model;
  return {
    ...definition,
    specifications: definition.specifications.map((specification) => ({
      ...specification,
      modules: specification.modules.map((module) => ({
        ...module,
        operations: module.operations.map((operation) => ({
          ...operation,
          errors: operation.errors.flatMap(
            (listed) =>
              recorded.get(listed.name ?? "")?.map((error) => {
                const derived = deriveDefinitionId({
                  kind: "error",
                  documentType,
                  moduleKey: module.key,
                  operationKey: operation.key,
                  errorKey: error.key,
                });
                if (!derived.ok) throw new Error(derived.diagnostic.message);
                const { key, name, code, description, template } = error;
                return {
                  id: derived.id,
                  key,
                  name,
                  code,
                  description,
                  template,
                };
              }) ?? [listed],
          ),
        })),
      })),
    })),
  };
}

/** The start of the repair document-model gives for a record. */
const REPAIR = "Run ph migrate --document-models to rewrite them, or declare";

/** The entries of the models that do not load because an operation declares a record. */
export function recordFormModels(
  diagnostics: readonly DefinitionDiagnostic[],
): string[] {
  return [
    ...new Set(
      diagnostics.flatMap(({ repair, source }) =>
        repair.startsWith(REPAIR) && source !== undefined
          ? [source.specifier]
          : [],
      ),
    ),
  ];
}

/**
 * A load error as `ph migrate --document-models` prints it. The repair of a
 * record is to run that command, which has just found none it can rewrite.
 */
export function withoutMigrateAdvice(text: string, modelDir: string): string {
  return text.replaceAll(
    REPAIR,
    `ph migrate cannot rewrite these records: it reads the ones written inline, beside input and reduce, in the .ts files of ${modelDir}. It doesn't follow symbolic links. If another model declares them, migrate that model first. Otherwise declare`,
  );
}
