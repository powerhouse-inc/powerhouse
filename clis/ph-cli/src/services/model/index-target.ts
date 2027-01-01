import { readFileSync, existsSync } from "node:fs";
import { registerHooks } from "node:module";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import {
  indexManifestDigest,
  parseIndexManifest,
  readSubgraphDefinitions,
  verifyIndexExports,
} from "document-model/tooling";
import { INDEX_MANIFEST_FILE } from "../release/indexes.js";

async function importNamespace(file: string): Promise<Record<string, unknown>> {
  const module: unknown = await import(pathToFileURL(file).href);
  if (!module || typeof module !== "object" || Array.isArray(module))
    throw new TypeError("Expected an ECMAScript module namespace.");
  return Object.fromEntries(Object.entries(module));
}

export async function verifyIndexTarget(
  stage: string,
  target: "node" | "browser",
  expectedDigest: string,
) {
  const manifest = parseIndexManifest(
    JSON.parse(readFileSync(join(stage, INDEX_MANIFEST_FILE), "utf8")),
  );
  if (indexManifestDigest(manifest) !== expectedDigest)
    throw new Error("The index manifest changed after the definition check.");
  const hook =
    target === "browser"
      ? registerHooks({
          resolve: (specifier, context, next) =>
            next(specifier, {
              ...context,
              conditions: [
                "browser",
                context.conditions.includes("require") ? "require" : "import",
                "module",
                "default",
              ],
            }),
        })
      : undefined;
  try {
    const file = join(
      stage,
      target,
      "document-models",
      target === "browser" ? "index.js" : "index.mjs",
    );
    const namespace = await importNamespace(file);
    const graphs = join(stage, target, "subgraphs", "index.mjs");
    const described =
      target === "node" && existsSync(graphs)
        ? readSubgraphDefinitions(await importNamespace(graphs))
        : undefined;
    const problems = verifyIndexExports(
      manifest,
      namespace,
      target === "node" ? (described?.subgraphs ?? []) : undefined,
    );
    for (const issue of described?.diagnostics ?? []) {
      if (issue.severity === "error") problems.push(issue.message);
    }
    return problems;
  } finally {
    hook?.deregister();
  }
}
