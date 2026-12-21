import { defineDiagnosticCatalog } from "@powerhousedao/shared/definition/kernel";
import { toolingDiagnostics } from "../diagnostic-codes.js";

export const checkDiagnostics = defineDiagnosticCatalog(
  {
    "PH-DM-ERROR-CLASS-CONFLICT": {
      severity: "error",
      phase: "definition",
      meaning:
        "Two errors of one module generate the same error class with different codes",
    },
    "PH-DM-ERROR-CODE-FORMAT": {
      severity: "warning",
      phase: "definition",
      meaning:
        "A stored model's error code is not SCREAMING_SNAKE_CASE, so ph migrate --document-models refuses the model until it is",
    },
    "PH-PKG-SCALAR-CONFLICT": {
      severity: "error",
      phase: "package",
      meaning:
        "Two models of one package use different project scalars with one name, and a host declares each scalar once",
    },
    "PH-PKG-DEFINITION-UNREGISTERED": {
      severity: "error",
      phase: "package",
      meaning:
        "A document model under the document models directory is exported by no model entry module, so the package leaves it out",
    },
  },
  toolingDiagnostics,
);

export type CheckDiagnosticCode = keyof typeof checkDiagnostics.codes;
