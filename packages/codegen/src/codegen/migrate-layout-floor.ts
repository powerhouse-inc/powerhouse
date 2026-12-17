import { discoverDocumentModelDirectories } from "document-model/tooling";
import { existsSync, statSync } from "node:fs";
import { join } from "node:path";
import { documentModelsDirOf } from "../utils/document-models-dir.js";
import { getCodegenVersion } from "./get-version.js";

const isDirectory = (path: string) =>
  statSync(path, { throwIfNoEntry: false })?.isDirectory() ?? false;

type UnversionedDocumentModel = { name: string; stored: boolean };

/** The document models still on the 5.x layout: a model folder holding the
 * generated `gen/document-model.ts`, or `src/reducers/` beside `<name>.json`,
 * and no `v1/src/`. A 6.2 `ph generate` that failed on the layout leaves a
 * `v1/` without `src/`. */
function unversionedDocumentModels(
  projectDir: string,
): UnversionedDocumentModel[] {
  const modelsDir = documentModelsDirOf(projectDir).path;
  return discoverDocumentModelDirectories(
    projectDir,
    modelsDir,
  ).directories.flatMap(({ name, path }) => {
    const stored = existsSync(join(path, `${name}.json`));
    const generated =
      existsSync(join(path, "gen/document-model.ts")) ||
      (stored && isDirectory(join(path, "src/reducers")));
    return generated && !isDirectory(join(path, "v1/src"))
      ? [{ name, stored }]
      : [];
  });
}

/** Generation, conversion and `ph migrate` support the versioned
 * document-model layout (6.0.0 and later). They would replace the reducers of
 * a 5.x model with stubs, or drop the model from the package's exports. The
 * 6.2 `ph migrate` moves a project to the versioned layout. */
export function assertVersionedDocumentModels(projectDir: string): void {
  const unversioned = unversionedDocumentModels(projectDir);
  if (unversioned.length === 0) return;
  const version = getCodegenVersion();
  const missing = unversioned
    .filter(({ stored }) => !stored)
    .map(({ name }) => `${name}/${name}.json`);
  throw new Error(
    [
      `This project has document models on the 5.x layout (no v1/src/ folder): ${unversioned.map(({ name }) => name).join(", ")}. Nothing was written.`,
      "Move them with the 6.2 `ph migrate`, which keeps their reducers:",
      missing.length === 0
        ? "  1. Commit your work."
        : `  1. Restore the missing ${missing.join(", ")}, because step 2 skips a model without its specification. If a folder is an old copy, move it out of the document models folder instead. Commit your work.`,
      "  2. Run `pnpm dlx @powerhousedao/ph-cli@6.2.4 migrate 6.2.4` (without pnpm: `npx` or `bunx`). It sets the project to 6.2.4. If it stops with `Failed to get document type metadata`, which a model created with 6.3 can cause, go on with step 3.",
      `  3. Commit the changes, then run \`ph migrate ${version}\` to move the project to ${version}.`,
      "Then run this command again.",
    ].join("\n"),
  );
}
