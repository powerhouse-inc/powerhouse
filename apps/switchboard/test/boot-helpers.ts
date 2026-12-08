import { switchboardConfigFromEnv } from "../src/config/from-env.js";
import { callerOverEnv } from "../src/config/merge.js";
import type { SwitchboardConfigInput } from "../src/config/schema.js";
import { startSwitchboard, type SwitchboardDeps } from "../src/server.mjs";

/**
 * What every test's switchboard runs with unless its env says otherwise: no
 * background refresh of credential records, so no test reaches a real Renown
 * (`vitest.config.ts` sets it for the process too). A test about the refresh
 * names its own value.
 */
export const TEST_SWITCHBOARD_ENV = {
  PH_CREDENTIAL_REFRESH_INTERVAL: "0",
} as const;

/** The env a test's switchboard boots from: `env` over the harness defaults. */
export function testSwitchboardEnv(
  env: NodeJS.ProcessEnv = process.env,
): NodeJS.ProcessEnv {
  return { ...TEST_SWITCHBOARD_ENV, ...env };
}

/** Boots the way an edge does: the caller's layer over `env`'s. A
 * `deps.pluginComposition` is a declared composition, as the runner passes. */
export function bootSwitchboard(
  config: SwitchboardConfigInput,
  deps: SwitchboardDeps = {},
  env: NodeJS.ProcessEnv = process.env,
): ReturnType<typeof startSwitchboard> {
  return startSwitchboard(
    callerOverEnv(
      switchboardConfigFromEnv(testSwitchboardEnv(env), {
        logger: deps.logger,
      }),
      config,
      { declaredComposition: deps.pluginComposition !== undefined },
    ),
    deps,
  );
}
