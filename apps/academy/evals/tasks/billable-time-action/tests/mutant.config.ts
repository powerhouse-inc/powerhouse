import { defineConfig } from "vitest/config";
export default defineConfig({
  resolve: { tsconfigPaths: true },
  test: { globals: true, setupFiles: ["./eval-grader/mutate.ts"] },
});
