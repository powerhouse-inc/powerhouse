import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const phRun = (name: string, file: string) => ({
  find: `@powerhousedao/ph-run/${name}`,
  replacement: fileURLToPath(new URL(`../ph-run/src/${file}`, import.meta.url)),
});

export default defineConfig({
  resolve: {
    // Its source rather than its build, so a test can mock what it's made of.
    alias: [
      // Apollo builds the gateway schema with the CommonJS copy of graphql.
      // Validate receipt selections with that same copy, as Node does.
      {
        find: /^graphql$/,
        replacement: createRequire(import.meta.url).resolve("graphql"),
      },
      phRun("service-args", "services/service-args.ts"),
      phRun("connect-serve", "services/connect-serve.ts"),
      phRun("connect-server", "services/connect-server.ts"),
      phRun("local-sign-in", "services/local-sign-in.ts"),
      phRun("member-config", "runners/member-config.ts"),
      phRun("runners/connect", "runners/connect.ts"),
      phRun("runners/switchboard", "runners/switchboard.ts"),
      phRun("start-run", "services/run/start-run.ts"),
      phRun("switchboard", "services/switchboard.ts"),
    ],
  },
  test: {
    include: ["test/**/*.test.ts"],
    // Never the user's own login: commands that reach it (publish) make one.
    env: {
      PH_IDENTITY_HOME: path.join(os.tmpdir(), "ph-cli-test-identities"),
      // A runner asked to open a sign-in link opens none in a test.
      BROWSER: "none",
      // A switchboard a test starts re-checks no credential record at a real
      // Renown in the background. A test about the refresh sets its own value.
      PH_CREDENTIAL_REFRESH_INTERVAL: "0",
    },
    // A file's first test pays for loading the runners, which takes longer
    // than the default on Windows.
    testTimeout: process.platform === "win32" ? 20_000 : 5_000,
  },
});
