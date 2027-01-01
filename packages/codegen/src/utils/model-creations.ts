import { MODEL_FACTORY_ENTRIES } from "@powerhousedao/shared/clis/definition-sources";
import { pathWithin } from "@powerhousedao/shared/clis/real-paths";
import type { ModelCreation } from "document-model/tooling";
import { join, sep } from "node:path";
import type { DevEnvironment } from "vite";
import type { ModuleEvaluator } from "vite/module-runner";

const modelPackages = new Set<string>(MODEL_FACTORY_ENTRIES);

// The factory may be called through an installed helper or a local alias.
// Observe the evaluation without replacing the project's runtime exports.
export async function modelCreationJournal(
  root: string,
  environment: DevEnvironment,
) {
  const { ESModulesEvaluator, ssrImportKey, ssrDynamicImportKey } =
    await import("vite/module-runner");
  const base = new ESModulesEvaluator();
  const records: ModelCreation[] = [];
  const { withModelCreations } = await import("document-model/tooling");
  const record = (creation: ModelCreation) => records.push(creation);

  // Vite rewrites a package imports alias to a file URL before evaluation.
  // Load the matching public entry by name to keep one external runtime.
  // Compare exact ids so an asset request or a similarly named local helper
  // keeps its own loader and exports.
  async function resolveEntries() {
    const entries = new Map<string, string>();
    for (const name of modelPackages) {
      // A project may have only one of these packages or an older exports
      // map. A failed lookup here must not prevent loading unrelated files.
      const resolved = await environment.pluginContainer
        .resolveId(name, join(root, "index.ts"))
        .catch(() => null);
      if (resolved && !entries.has(resolved.id)) entries.set(resolved.id, name);
    }
    return entries;
  }
  let entries: Promise<Map<string, string>> | undefined;
  async function modelEntry(id: string, importer: string) {
    if (modelPackages.has(id)) return id;
    if (typeof id !== "string" || (!id.startsWith("#") && !id.startsWith("/")))
      return;
    const resolved = id.startsWith("#")
      ? await environment.pluginContainer.resolveId(id, importer)
      : await environment.moduleGraph.getModuleByUrl(id);
    if (!resolved?.id) return;
    entries ??= resolveEntries();
    return (await entries).get(resolved.id);
  }

  function capture<T extends unknown[]>(
    importer: string,
    load: (id: string, ...args: T) => Promise<object>,
  ) {
    return async (id: string, ...args: T) => {
      const entry = await modelEntry(id, importer);
      return load(entry ?? id, ...args);
    };
  }

  const evaluator: ModuleEvaluator = {
    startOffset: base.startOffset,
    runExternalModule: (file) =>
      withModelCreations(undefined, () => base.runExternalModule(file)),
    runInlinedModule(context, code, module) {
      const local = pathWithin(root, module.file);
      const projectSource = local && !local.split(sep).includes("node_modules");
      if (projectSource) {
        context[ssrImportKey] = capture(module.file, context[ssrImportKey]);
        context[ssrDynamicImportKey] = capture(
          module.file,
          context[ssrDynamicImportKey],
        );
      }
      return withModelCreations(projectSource ? record : undefined, () =>
        base.runInlinedModule(context, code),
      );
    },
  };

  // Imports run serially. Drain after each entry, including failed
  // entries, so re-exported dependencies are counted exactly once.
  return { evaluator, takeCreations: () => records.splice(0) };
}
