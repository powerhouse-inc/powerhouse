// The record form of operation errors, `errors: { Key: { code, ... } }`.
// It keeps working until the list form of ph.error classes replaces it.
import type {
  CompiledErrorDefinition,
  DefinitionPath,
} from "@powerhousedao/shared/document-model";
import { isAuthoredSchemaName } from "../kernel/primitives.js";
import type { DefinitionDiagnosticCollector } from "../kernel/diagnostic-collector.js";
import type { CompilerDiagnosticCode } from "./diagnostic-codes.js";
import {
  type ErrorNameClaims,
  type ReducerErrorClass,
  reportMixedDeclaration,
} from "./operation-errors.js";
import {
  deriveDocumentModelErrorNames,
  deriveOperationErrorClassName,
} from "./naming.js";

export type RecordErrorDeclaration = {
  readonly code?: string | null;
  readonly name?: string | null;
  readonly description?: string | null;
  readonly template?: string | null;
};

type Collector = DefinitionDiagnosticCollector<CompilerDiagnosticCode>;

/** A module has one class per class name; its first code wins. */
export type ModuleRecordErrorClasses = Map<
  string,
  {
    readonly code: string;
    readonly path: DefinitionPath;
    readonly errorClass: ReducerErrorClass;
  }
>;

export function recordErrorDefinitions(
  errors: Readonly<Record<string, RecordErrorDeclaration>>,
  deriveId: (key: string, path: DefinitionPath) => string | undefined,
  path: DefinitionPath,
): CompiledErrorDefinition[] {
  return Object.entries(errors).flatMap(([key, declaration]) => {
    const id = deriveId(key, [...path, "errors", key]);
    if (id === undefined) return [];
    const names = deriveDocumentModelErrorNames(key, declaration);
    return [
      {
        id,
        key,
        code: names.storedCode,
        name: names.storedName,
        description: declaration.description ?? null,
        template: declaration.template ?? null,
      },
    ];
  });
}

function createRecordErrorClass(
  className: string,
  code: string,
): ReducerErrorClass {
  const named = {
    [className]: class extends Error {
      errorCode = code;

      constructor(message: string = className) {
        super(message);
      }
    },
  };
  return named[className];
}

export function recordErrorClasses(
  collector: Collector,
  errors: readonly CompiledErrorDefinition[],
  path: DefinitionPath,
  moduleClasses: ModuleRecordErrorClasses,
  names: ErrorNameClaims,
): Readonly<Record<string, ReducerErrorClass>> {
  const classes: Record<string, ReducerErrorClass> = {};
  for (const error of errors) {
    const errorPath = [...path, "errors", error.key];
    const name = error.name ?? "";
    const className = deriveOperationErrorClassName(name);
    if (!isAuthoredSchemaName(className)) {
      collector.add({
        code: "PH-DM-DECLARATION-INVALID",
        path: [...errorPath, "name"],
        message: `Error name ${JSON.stringify(name)} derives the class name ${JSON.stringify(className)}, so codegen could not generate its class.`,
        expected: "a name whose PascalCase spelling is a GraphQL name",
        received: name,
        repair:
          "Give the error a name such as LimitReached, or remove name so the key names the class.",
      });
      continue;
    }
    const codePath = [...errorPath, "code"];
    if (error.code !== null && error.code !== error.code.trim()) {
      collector.add({
        code: "PH-DM-DECLARATION-INVALID",
        path: codePath,
        message: `Error code ${JSON.stringify(error.code)} has whitespace around it.`,
        expected: "a code without leading or trailing whitespace",
        received: error.code,
        repair:
          "Remove the whitespace around the code, or leave the code empty so the class name is the code.",
      });
      continue;
    }
    const code = error.code || className;
    const claim = names.get(className);
    if (claim?.form === "list") {
      reportMixedDeclaration(collector, className, errorPath, claim.path);
      continue;
    }
    if (claim === undefined) {
      names.set(className, { form: "record", path: errorPath });
    }
    const first = moduleClasses.get(className);
    if (first === undefined) {
      const errorClass = createRecordErrorClass(className, code);
      moduleClasses.set(className, { code, path: codePath, errorClass });
      classes[error.key] = errorClass;
    } else if (first.code === code) {
      classes[error.key] = first.errorClass;
    } else {
      collector.add({
        code: "PH-DM-DECLARATION-INVALID",
        path: codePath,
        message: `The error class ${className} has the code ${JSON.stringify(first.code)} elsewhere in this module, and a module has one ${className} class.`,
        expected: first.code,
        received: code,
        repair: `Give both ${className} errors the same code, or give one another name.`,
        related: [
          { path: first.path, message: "The first code was declared here." },
        ],
      });
    }
  }
  return Object.freeze(classes);
}
