import { defineConfig } from "vitest/config";

export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: {
    globals: true,
    allowOnly: false,
    setupFiles: [`${import.meta.dirname}/reducer-mutants.ts`],
  },
});
