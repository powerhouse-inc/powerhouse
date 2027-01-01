import { assertUnlinkedProjectFile } from "@powerhousedao/shared/clis/real-paths";
import type { DefinitionDiagnostic } from "document-model";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { Project } from "ts-morph";
import { assertDocumentModelAggregatesWritable } from "../../file-builders/document-model/aggregates.js";
import { selectorProgramExport } from "./program-export.js";

const file = "./document-models/index.ts";
function issue(message: string, repair: string): DefinitionDiagnostic {
  return {
    code: "PH-DM-INDEX-EXPORT",
    severity: "error",
    phase: "definition",
    source: { specifier: file },
    path: ["indexSelectorPrograms"],
    message,
    repair:
      repair + " Run ph generate document-model --all, then repeat the check.",
  };
}

/** A first edit can precede generation. A release must already have the generated export. */
export function checkIndexSelectorEntry(
  projectRoot: string,
  release: boolean,
): DefinitionDiagnostic | undefined {
  const path = resolve(projectRoot, file);
  let status: ReturnType<typeof selectorProgramExport>;
  try {
    assertUnlinkedProjectFile(projectRoot, file);
    status = existsSync(path)
      ? selectorProgramExport(path, readFileSync(path, "utf8"))
      : "missing";
  } catch {
    return issue(
      "The selector entry is unreadable or linked.",
      "Use a regular project file for the generated entry.",
    );
  }
  if (status === "invalid")
    return issue(
      "The selector program export was modified or declared more than once.",
      "Move custom code out of the generated entry and restore its generated exports.",
    );
  // Generation rebuilds all three entries, even with a valid placeholder.
  try {
    assertDocumentModelAggregatesWritable(new Project(), projectRoot);
  } catch {
    return issue(
      "Codegen cannot safely regenerate the document model entries.",
      "Keep custom statements in separate modules. Check the generated entries for authored code or symbolic links.",
    );
  }
  if (release && status === "missing")
    return issue(
      "The model entry has no generated selector program export.",
      "Generate the model entries before the release check.",
    );
}
