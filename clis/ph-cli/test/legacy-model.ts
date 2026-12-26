import { regenerateDocumentModelBarrels } from "@powerhousedao/codegen";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";

const FIXTURES = join(
  import.meta.dirname,
  "../../../packages/codegen/test/fixtures/legacy-models",
);

/**
 * Writes a legacy model as `ph generate` used to write it, without its
 * React hooks, because the test projects install no React, and registers it
 * in the document-models barrels and the manifest.
 */
export async function writeLegacyModel(
  root: string,
  fixture:
    | "notes"
    | "notes-with-empty-inputs"
    | "notes-without-operations"
    | "places",
) {
  const files = JSON.parse(
    readFileSync(join(FIXTURES, `${fixture}.json`), "utf8"),
  ) as Record<string, string>;
  for (const [path, text] of Object.entries(files)) {
    if (path.endsWith("/hooks.ts")) continue;
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(
      join(root, path),
      text.replace('export * from "./hooks.js";\n', ""),
    );
  }
  await regenerateDocumentModelBarrels(root);
  const specification = Object.entries(files).find(([path]) =>
    /^document-models\/([^/]+)\/\1\.json$/.test(path),
  );
  if (specification === undefined) throw new Error(`${fixture} has no spec`);
  const { id, name } = JSON.parse(specification[1]) as Record<
    "id" | "name",
    string
  >;
  writeFileSync(
    join(root, "powerhouse.manifest.json"),
    `${JSON.stringify({ name: "", documentModels: [{ id, name }] }, null, 2)}\n`,
  );
}
