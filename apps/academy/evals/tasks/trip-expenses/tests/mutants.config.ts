import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    exclude: ["**/node_modules/**", "**/dist/**", "eval-grader/**"],
    globals: true,
    allowOnly: false,
    maxWorkers: 1,
    setupFiles: [`${import.meta.dirname}/expense-mutants.ts`],
  },
});
