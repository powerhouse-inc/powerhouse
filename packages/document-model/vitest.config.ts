import { fileURLToPath } from "node:url";
import { defineProject } from "vitest/config";

// The kernel lives in @powerhousedao/shared. The "source" condition resolves
// it, and the deep paths the suite reads, to the sources, on the module
// instances the fixture packages load.
const conditions = ["source", "import", "module", "default"];
const nodeConditions = ["source", "node", "import", "default"];

export default defineProject({
  ssr: { resolve: { conditions: nodeConditions } },
  resolve: {
    conditions,
    // Tooling fixture packages import this package by its published name.
    // Resolving it to source runs them without a build, on the same module
    // instances the suite imports.
    alias: [
      {
        find: /^document-model$/,
        replacement: fileURLToPath(new URL("./index.ts", import.meta.url)),
      },
      {
        find: /^document-model\/scalars$/,
        replacement: fileURLToPath(new URL("./scalars.ts", import.meta.url)),
      },
    ],
  },
  test: {
    globals: true,
  },
});
