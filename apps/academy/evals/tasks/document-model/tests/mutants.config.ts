// The project's Vitest config, plus reducer-mutants.ts as a setup file.
import { defineConfig, mergeConfig } from "vitest/config";
import project from "../vitest.config.ts";

export default mergeConfig(
  project,
  defineConfig({
    test: { setupFiles: [`${import.meta.dirname}/reducer-mutants.ts`] },
  }),
);
