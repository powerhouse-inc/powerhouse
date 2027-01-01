import { dslDiagnostics } from "../dsl/diagnostic-codes.js";
import { defineDiagnosticCatalog } from "../kernel/diagnostics.js";

export const compilerDiagnostics = defineDiagnosticCatalog(
  {
    "PH-DM-INDEX-PATH": {
      severity: "error",
      phase: "definition",
      meaning: "The path is absent or cannot be indexed with this binding",
    },
    "PH-DM-INDEX-REFERENCE": {
      severity: "error",
      phase: "definition",
      meaning: "An index reference is used as data or outside its binding",
    },
    "PH-DM-INDEX-EXPRESSION": {
      severity: "error",
      phase: "definition",
      meaning: "An expression has no supported operation or result type",
    },
    "PH-DM-INDEX-SOURCE": {
      severity: "error",
      phase: "definition",
      meaning: "An index source is ambiguous, missing or invalid",
    },
    "PH-DM-INDEX-ACCESS": {
      severity: "error",
      phase: "definition",
      meaning: "A source or field policy disallows this use",
    },
    "PH-DM-INDEX-GRAIN": {
      severity: "error",
      phase: "definition",
      meaning: "A reduction lacks an unambiguous contribution identity or unit",
    },
    "PH-DM-INDEX-ORDER": {
      severity: "error",
      phase: "definition",
      meaning: "The specified component order is not a valid total order",
    },
    "PH-DM-INDEX-PUBLICATION": {
      severity: "error",
      phase: "definition",
      meaning:
        "A managed publication conflicts with its field or plan signature",
    },
    "PH-DM-INDEX-NAME": {
      severity: "error",
      phase: "definition",
      meaning: "An index name is invalid, reserved or repeated",
    },
    "PH-DM-INDEX-EXPORT": {
      severity: "error",
      phase: "definition",
      meaning:
        "A managed plan is missing from the package entry or exported under a different name",
    },
    "PH-DM-INDEX-CYCLE": {
      severity: "error",
      phase: "definition",
      meaning: "Index dependencies contain a cycle",
    },
    "PH-DM-INDEX-IDENTITY": {
      severity: "error",
      phase: "definition",
      meaning: "An item identity is missing or repeated",
    },
    "PH-DM-INDEX-INPUT": {
      severity: "error",
      phase: "definition",
      meaning: "An input is missing, inconsistent or outside its declared type",
    },
    "PH-DM-INDEX-SELECTOR": {
      severity: "error",
      phase: "definition",
      meaning:
        "A selector or its artifact cannot be evaluated deterministically",
    },
    "PH-DM-INDEX-REVISION": {
      severity: "error",
      phase: "definition",
      meaning: "The selector revision does not match its program",
    },
    "PH-DM-INDEX-CAPABILITY": {
      severity: "error",
      phase: "definition",
      meaning: "This plan needs a capability unavailable on the selected host",
    },
    "PH-DM-INDEX-LIMIT": {
      severity: "error",
      phase: "definition",
      meaning: "The plan exceeds a declared or host budget",
    },
    "PH-DM-INDEX-BINDING": {
      severity: "error",
      phase: "definition",
      meaning: "A policy, route or dependency binding cannot be resolved",
    },
    "PH-DM-INDEX-COMPATIBILITY": {
      severity: "error",
      phase: "definition",
      meaning:
        "The release cannot establish compatibility with the accepted catalog",
    },
    "PH-DM-INDEX-OVERLAP": {
      severity: "warning",
      phase: "definition",
      meaning:
        "A lookup also has an equivalent tuple prefix on a different index",
    },
    "PH-DM-INDEX-COVERAGE": {
      severity: "warning",
      phase: "definition",
      meaning:
        "An index omits a known model version or rebinds a latest-version alias",
    },
    "PH-DM-DUPLICATE-ACTION": {
      severity: "error",
      phase: "definition",
      meaning:
        "Two operations derive the same persisted action type, or an operation derives one the document runtime owns",
    },
    "PH-DM-DUPLICATE-NAME": {
      severity: "error",
      phase: "definition",
      meaning:
        "Two declarations derive the same module, GraphQL type, or creator name, or a model version declares one error name twice",
    },
    "PH-DM-DUPLICATE-ERROR-CODE": {
      severity: "error",
      phase: "definition",
      meaning:
        "Two errors of one operation persist the same error code, so a caller cannot tell them apart",
    },
    "PH-DM-IDENTITY-INVALID": {
      severity: "error",
      phase: "definition",
      meaning:
        "An identity segment, compatibility ID, or derived UUID violates the V1 contract",
    },
    "PH-DM-DECLARATION-INVALID": {
      severity: "error",
      phase: "definition",
      meaning:
        "A model, module, operation, error, example, version, or family declaration member is absent, malformed, unsupported, or forged",
    },
    "PH-DM-DEFAULT-UNSUPPORTED": {
      severity: "error",
      phase: "definition",
      meaning: "A document state field declares a GraphQL default value",
    },
    "PH-DM-INTERFACE-INVALID": {
      severity: "error",
      phase: "definition",
      meaning:
        "An object or interface does not satisfy an implemented interface's fields or ancestor requirements",
    },
    "PH-DM-INPUT-CYCLE": {
      severity: "error",
      phase: "definition",
      meaning:
        "An input type contains itself through singular non-null input fields, so no finite value satisfies it",
    },
    "PH-DM-TYPE-POSITION-INVALID": {
      severity: "error",
      phase: "definition",
      meaning:
        "An input type is referenced from an output position, or an output type from an input position",
    },
    "PH-DM-INITIAL-VALUE-INVALID": {
      severity: "error",
      phase: "definition",
      meaning:
        "A scope initial value cannot produce a stored JSON string, or its own state validator rejects it",
    },
    "PH-SCALAR-DUPLICATE-NAME": {
      severity: "error",
      phase: "definition",
      meaning: "Two different project scalars of one model claim one name",
    },
  },
  dslDiagnostics,
);

export type CompilerDiagnosticCode = keyof typeof compilerDiagnostics.codes;
