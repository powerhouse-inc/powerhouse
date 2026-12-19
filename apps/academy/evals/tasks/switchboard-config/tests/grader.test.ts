// Hidden grader: test.sh copies it into the project and runs it with the
// project's Vitest. It checks the switchboard host as `ph run switchboard`
// does, with and without the database variable, and asks the switchboard
// runner which stores it would open (`resolveStores`) and on which port
// (`runner.port`, 4001 without one), from the host file resolved against the
// environment.
import {
  processResolveEnv,
  resolveHostOutputs,
  resolveRunnerModule,
} from "@powerhousedao/host-core";
import { describe, expect, it } from "vitest";
import {
  PROJECT_ROOT,
  checkProjectHost,
  loadProjectHost,
} from "./grader-kit/host-check.js";

const DATABASE = "postgres://reader:secret@db.internal:5432/reading";
const ENV = { PH_SWITCHBOARD_DATABASE_URL: DATABASE };
const DEFAULT_PORT = 4001;

/** The host as `ph run switchboard` starts it under `env`: tokens resolved, parsed by its runner. */
async function resolvedSwitchboard(env: Record<string, string>) {
  const { host }: any = await loadProjectHost("switchboard");
  const runner: any = await resolveRunnerModule(
    PROJECT_ROOT,
    host.runner.module,
  );
  const { host: resolved } = resolveHostOutputs(
    host,
    processResolveEnv(PROJECT_ROOT, env),
    { deferSelf: "outputs" },
  ) as { host: unknown };
  const parsed = runner.hostSchema.parse(resolved);
  const stores = await runner.resolveStores(parsed, {
    projectRoot: PROJECT_ROOT,
    env,
    verb: "run",
  });
  return { port: parsed.runner.port ?? DEFAULT_PORT, stores };
}

describe("the switchboard host", () => {
  it("has no issues when PH_SWITCHBOARD_DATABASE_URL is set", async () => {
    expect(
      (await checkProjectHost("switchboard", { env: ENV })).issues,
    ).toEqual([]);
  });

  it("serves on port 4100, with documents and read models in that database", async () => {
    const { port, stores } = await resolvedSwitchboard(ENV);
    expect(port).toBe(4100);
    expect(stores).toMatchObject({ reactor: DATABASE, readModel: DATABASE });
  });

  it("refuses to start without PH_SWITCHBOARD_DATABASE_URL", async () => {
    const { issues } = await checkProjectHost("switchboard", { env: {} });
    expect(issues).not.toEqual([]);
  });
});
