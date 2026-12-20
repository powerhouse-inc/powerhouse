import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    globalSetup: ["./global-setup.ts"],
    include: ["src/**/*.test.ts"],
    testTimeout: 30_000,
    hookTimeout: 30_000,
    fileParallelism: false,
    sequence: { concurrent: false },
    // The switchboards the tests spawn (over `...process.env`) re-check no
    // credential record at a real Renown in the background. `global-setup.ts`
    // runs outside the workers and sets it itself.
    env: { PH_CREDENTIAL_REFRESH_INTERVAL: "0" },
  },
});
