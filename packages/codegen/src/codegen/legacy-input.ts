/** Converts a project's legacy document models and subgraphs. */
export const LEGACY_MIGRATION_COMMAND =
  "ph migrate --document-models --subgraphs";

/** Why `ph generate` stops at the legacy modules in `directories`, project relative. */
export function legacyInputError(directories: readonly string[]): Error {
  return new Error(
    [
      `ph generate no longer supports legacy document models and subgraphs, so nothing was written. This project has: ${directories.join(", ")}.`,
      `Convert them with \`${LEGACY_MIGRATION_COMMAND}\`, then run this command again.`,
    ].join("\n"),
  );
}
