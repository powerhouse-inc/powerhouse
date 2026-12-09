import type { ProjectDiagnostic } from "../api.js";

/**
 * What a user pastes into a coding agent to fix one finding: where it is,
 * what is wrong, the repair the check suggests, and, for the document model
 * checks, the command that shows it is gone. `ph model check` runs the same
 * checks DevTools does; the findings without a code are DevTools' own, and no
 * command reports them.
 */
export function diagnosticPrompt(
  diagnostic: ProjectDiagnostic,
  root: string | undefined,
): string {
  const { severity, code, file, message, repair } = diagnostic;
  const what = [
    severity === "error" ? "Error" : "Warning",
    code,
    file && `in ${file}`,
  ]
    .filter(Boolean)
    .join(" ");
  const checked = diagnostic.kind === "document-model" && code !== undefined;
  return [
    `Fix one problem in ${root ? `the Powerhouse project at ${root}` : "this Powerhouse project"}.`,
    "",
    `${what}:`,
    message,
    ...(repair ? [`Suggested fix: ${repair}`] : []),
    "",
    "Fix only this problem. If the fix needs a decision from me, ask before making it.",
    ...(checked
      ? [
          `When done, \`ph model check\` (or \`pnpm exec ph-cli model check\`) should no longer report ${code}${file ? ` for ${file}` : ""}.`,
        ]
      : []),
  ].join("\n");
}
