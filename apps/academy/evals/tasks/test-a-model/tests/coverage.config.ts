// The project's Vitest config, with the coverage settings that `ph init`
// writes in vitest.config.ts, so lowering them there doesn't pass the grader.
import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    allowOnly: false,
    coverage: {
      provider: "v8",
      include: [
        "document-models/**/src/reducers/**",
        "document-models/**/v*/modules/**",
      ],
      thresholds: { lines: 95, branches: 95, functions: 95, statements: 95 },
      reporter: ["text"],
      reportsDirectory: process.env.COVERAGE_DIR,
    },
  },
});
