import type {
  CompiledErrorDefinition,
  DefinitionPath,
} from "@powerhousedao/shared/document-model";
import {
  errorListingOf,
  extendsOperationError,
  type OperationErrorDeclaration,
  operationErrorDeclarationOf,
} from "../dsl/operation-error-registry.js";
import type { DefinitionDiagnosticCollector } from "../kernel/diagnostic-collector.js";
import { describeReceived } from "../kernel/diagnostics.js";
import type { CompilerDiagnosticCode } from "./diagnostic-codes.js";

type Collector = DefinitionDiagnosticCollector<CompilerDiagnosticCode>;

/** A class a reducer finds in `ctx.errors`. */
export type ReducerErrorClass = new (message?: string) => Error & {
  readonly errorCode: string;
};

/**
 * Who declared each error name in a model version first: a `ph.error` class,
 * or a record-form error (whose class name is the error name).
 */
export type ErrorNameClaims = Map<string, ErrorNameClaim>;

type ErrorNameClaim =
  | {
      readonly form: "list";
      readonly errorClass: ReducerErrorClass;
      readonly code: string;
      readonly path: DefinitionPath;
    }
  | {
      readonly form: "record";
      readonly path: DefinitionPath;
    };

/** Reports an error name that `ph.error` and the record form both declare. */
export function reportMixedDeclaration(
  collector: Collector,
  name: string,
  path: DefinitionPath,
  first: DefinitionPath,
): void {
  collector.add({
    code: "PH-DM-DUPLICATE-NAME",
    path,
    message: `Error name ${name} is declared by ph.error and by the record form in this model version.`,
    expected: "one declaration per error name in a model version",
    received: name,
    repair: `Declare ${name} once with ph.error, and list it in every operation that throws it.`,
    related: [{ path: first, message: "First declared here." }],
  });
}

type ListedError = {
  readonly errorClass: ReducerErrorClass;
  readonly declaration: OperationErrorDeclaration;
  readonly description: string | null;
};

const ENTRY_REPAIR =
  'List a class made by ph.error, or ItemNotFound.describe("…") to word it for this operation.';

function listedError(
  collector: Collector,
  entry: unknown,
  path: DefinitionPath,
): ListedError | undefined {
  const listing = errorListingOf(entry);
  const errorClass = listing === undefined ? entry : listing.error;
  const declaration = operationErrorDeclarationOf(errorClass);
  if (declaration !== undefined) {
    return {
      errorClass: errorClass as ReducerErrorClass,
      declaration,
      description: listing?.description ?? declaration.description,
    };
  }
  if (extendsOperationError(errorClass)) {
    collector.add({
      code: "PH-DM-DECLARATION-INVALID",
      path,
      message:
        "This entry is a subclass of a ph.error class, and an operation lists the declared error itself.",
      expected: "a class made by ph.error",
      received: "a subclass of a ph.error class",
      repair:
        "List the ph.error class the subclass extends; a reducer can still throw the subclass.",
    });
    return undefined;
  }
  collector.add({
    code: "PH-DM-DECLARATION-INVALID",
    path,
    message:
      "An operation's errors list holds ph.error classes and the listings their describe() returns.",
    expected: "a ph.error class or a describe() listing",
    received:
      listing === undefined
        ? describeReceived(entry)
        : `a describe() listing of ${describeReceived(listing.error)}`,
    repair: ENTRY_REPAIR,
  });
  return undefined;
}

/**
 * Compiles one operation's `errors` list. A name means one `ph.error`
 * declaration in the whole model version, by identity, so a claim made by an
 * earlier operation applies here. Each mistake reports one diagnostic.
 */
export function compileListedErrors(
  collector: Collector,
  entries: readonly unknown[],
  path: DefinitionPath,
  claims: ErrorNameClaims,
  identify: (name: string, path: DefinitionPath) => string | undefined,
): {
  readonly definitions: readonly CompiledErrorDefinition[];
  readonly classes: Readonly<Record<string, ReducerErrorClass>>;
} {
  const definitions: CompiledErrorDefinition[] = [];
  const classes: Record<string, ReducerErrorClass> = {};
  const listed = new Map<string, DefinitionPath>();
  const codes = new Map<string, { name: string; path: DefinitionPath }>();
  entries.forEach((entry, index) => {
    const entryPath = [...path, "errors", index];
    const error = listedError(collector, entry, entryPath);
    if (error === undefined) return;
    const { name, code } = error.declaration;
    const claim = claims.get(name);
    if (claim?.form === "record") {
      reportMixedDeclaration(collector, name, entryPath, claim.path);
      return;
    }
    if (claim !== undefined && claim.errorClass !== error.errorClass) {
      collector.add({
        code: "PH-DM-DUPLICATE-NAME",
        path: entryPath,
        message: `Error name ${name} is declared by two ph.error calls in this model version (codes ${claim.code} and ${code}).`,
        expected: "one ph.error declaration per error name in a model version",
        received: name,
        repair: `Import the same declaration in both places, or rename one. To word it for one operation, list ${name}.describe("…"). If both come from one package, two copies of that package are installed.`,
        related: [{ path: claim.path, message: "First declared here." }],
      });
      return;
    }
    const earlier = listed.get(name);
    if (earlier !== undefined) {
      collector.add({
        code: "PH-DM-DUPLICATE-NAME",
        path: entryPath,
        message: `This operation lists error ${name} twice.`,
        expected: "each error once per operation",
        received: name,
        repair: "Remove the second entry.",
        related: [{ path: earlier, message: "First listed here." }],
      });
      return;
    }
    if (claim === undefined) {
      claims.set(name, {
        form: "list",
        errorClass: error.errorClass,
        code,
        path: entryPath,
      });
    }
    listed.set(name, entryPath);
    const sameCode = codes.get(code);
    if (sameCode !== undefined) {
      collector.add({
        code: "PH-DM-DUPLICATE-ERROR-CODE",
        path: entryPath,
        message: `Errors ${sameCode.name} and ${name} of this operation share the code ${code}, so a caller could not tell them apart.`,
        expected: "a distinct code for each error of an operation",
        received: code,
        repair: "Give one of the two errors another code.",
        related: [
          { path: sameCode.path, message: "The first error with this code." },
        ],
      });
      return;
    }
    const id = identify(name, entryPath);
    if (id === undefined) return;
    codes.set(code, { name, path: entryPath });
    classes[name] = error.errorClass;
    definitions.push({
      id,
      key: name,
      code,
      name,
      description: error.description,
      template: error.declaration.template,
    });
  });
  return { definitions, classes: Object.freeze(classes) };
}
