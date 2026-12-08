import { describe, expect, it } from "vitest";
import { diagnosticPrompt } from "../src/project/diagnostic-prompt.js";

const ROOT = "/home/dev/acme";

describe("the prompt that asks an agent to fix one problem", () => {
  it("names a document model check's code and file, its fix, and the command that confirms it", () => {
    expect(
      diagnosticPrompt(
        {
          kind: "document-model",
          severity: "error",
          code: "PH-DM-DECLARATION-INVALID",
          message:
            "This module carries no structured definition, so it was not made by materialize.",
          file: "document-models/ledger/index.ts",
          repair: "Export the module materialize returned.",
        },
        ROOT,
      ),
    ).toBe(`Fix one problem in the Powerhouse project at /home/dev/acme.

Error PH-DM-DECLARATION-INVALID in document-models/ledger/index.ts:
This module carries no structured definition, so it was not made by materialize.
Suggested fix: Export the module materialize returned.

Fix only this problem. If the fix needs a decision from me, ask before making it.
When done, \`ph model check\` (or \`pnpm exec ph-cli model check\`) should no longer report PH-DM-DECLARATION-INVALID for document-models/ledger/index.ts.`);
  });

  it("names no command for a finding only DevTools makes", () => {
    expect(
      diagnosticPrompt(
        {
          kind: "editor",
          severity: "warning",
          message:
            "editors/dashboard/module.ts does not declare its id, name and documentTypes as literals, so the editor is not listed.",
          file: "editors/dashboard/module.ts",
        },
        ROOT,
      ),
    ).toBe(`Fix one problem in the Powerhouse project at /home/dev/acme.

Warning in editors/dashboard/module.ts:
editors/dashboard/module.ts does not declare its id, name and documentTypes as literals, so the editor is not listed.

Fix only this problem. If the fix needs a decision from me, ask before making it.`);
  });

  it("says this Powerhouse project when the root is not known, and leaves out a file it does not have", () => {
    const prompt = diagnosticPrompt(
      {
        kind: "document-model",
        severity: "error",
        code: "PH-SCALAR-DUPLICATE-NAME",
        message: "Two different project scalars are named Iban.",
      },
      undefined,
    );

    expect(prompt.split("\n").slice(0, 3)).toEqual([
      "Fix one problem in this Powerhouse project.",
      "",
      "Error PH-SCALAR-DUPLICATE-NAME:",
    ]);
    expect(prompt).toContain(
      "should no longer report PH-SCALAR-DUPLICATE-NAME.",
    );
  });
});
