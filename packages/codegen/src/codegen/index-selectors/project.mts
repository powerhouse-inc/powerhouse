import { discoveryInputs } from "./discovery-inputs.js";
import { readProjectDefinitions } from "../../utils/project-definitions.js";

// Resolve the same entry points as model check. A fresh process keeps project
// modules, their caches and their lifetime out of the long-running Vite server.
process.once("disconnect", () => process.exit(1));

const { files, directories, configs, source } = discoveryInputs(process.cwd());
const reply = await readProjectDefinitions(
  process.cwd(),
  (project) => {
    const selectors =
      project.indexDeclarations?.plans.flatMap(({ declaration, id, plan }) =>
        id.length === 3 && "selector" in plan
          ? [{ specifier: declaration.specifier, id }]
          : [],
      ) ?? [];
    const errors = project.diagnostics.filter(
      (issue) =>
        issue.severity === "error" &&
        (!selectors.length || issue.code.startsWith("PH-DM-INDEX-")),
    );
    if (errors.length)
      return {
        error: errors
          .map((issue) => issue.code + ": " + issue.message)
          .join("\n"),
      };
    return { selectors };
  },
  {
    allowMissingConfig: true,
    onSourceRead: source,
  },
).catch((error: unknown) => ({
  error:
    error instanceof Error
      ? error.message
      : "Could not read document model definitions.",
}));

process.send?.(
  {
    ...reply,
    files: [...files],
    configs: [...configs],
    ...("error" in reply && { directories: [...directories] }),
  },
  () => process.exit(0),
);
