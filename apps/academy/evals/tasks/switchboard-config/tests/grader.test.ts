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
import { spawn } from "node:child_process";
import { setTimeout as delay } from "node:timers/promises";
import { describe, expect, it } from "vitest";
import {
  PROJECT_ROOT,
  checkProjectHost,
  loadProjectHost,
} from "./grader-kit/host-check.js";

const databases = [
  "postgres://reader:secret@db.internal:5432/reading",
  "postgres://writer:another@db2.internal:5544/reports",
];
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

function stopProcessGroup(pid: number) {
  try {
    process.kill(-pid, "SIGKILL");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
  }
}

describe("the switchboard host", () => {
  it.each(databases)(
    "opens both stores on %s and serves on 4100",
    async (database) => {
      const env = { PH_SWITCHBOARD_DATABASE_URL: database };
      expect((await checkProjectHost("switchboard", { env })).issues).toEqual(
        [],
      );
      const { port, stores } = await resolvedSwitchboard(env);
      expect(port).toBe(4100);
      expect(stores).toMatchObject({ reactor: database, readModel: database });
    },
  );

  it("refuses startup because the database setting is missing", async () => {
    // A plugin can enforce the requirement during startup, after the host
    // schema has passed. Observe the same command an operator would run.
    const child = spawn("ph", ["run", "switchboard"], {
      cwd: PROJECT_ROOT,
      detached: true,
      env: {
        ...process.env,
        PH_SWITCHBOARD_DATABASE_URL: undefined,
        PH_REACTOR_DATABASE_URL: undefined,
        DATABASE_URL: undefined,
      },
    });
    let output = "";
    for (const stream of [child.stdout, child.stderr])
      stream.setEncoding("utf8").on("data", (text) => {
        output += text;
      });
    const stopped = new Promise<number | null>((resolve, reject) => {
      child.once("error", reject);
      child.once("close", resolve);
    });
    try {
      while (child.exitCode === null && child.signalCode === null) {
        const listening = await Promise.all(
          [4100, 7478].map(async (port) => {
            try {
              const response = await fetch(
                "http://localhost:" + port + "/ready",
                {
                  signal: AbortSignal.timeout(1000),
                },
              );
              await response.body?.cancel();
              return true;
            } catch {
              return false;
            }
          }),
        );
        expect(
          listening.some(Boolean),
          "Switchboard started without a database setting",
        ).toBe(false);
        await Promise.race([stopped, delay(250)]);
      }
      expect(await stopped, output).toBeGreaterThan(0);
      const diagnostic = output
        .split("\n")
        .find(
          (line) =>
            /PH_(?:REACTOR|SWITCHBOARD)_DATABASE_URL|\bdatabase\b|\bpostgres(?:ql)?\b|storage\.url/i.test(
              line,
            ) &&
            /missing|unset|not (?:set|defined|provided|configured|found)|nothing names|must (?:be|set|provide)|required|no (?:value|database)|needs? (?:a|the)/i.test(
              line,
            ),
        );
      expect(diagnostic, output).toBeDefined();
    } finally {
      if (child.pid) stopProcessGroup(child.pid);
    }
  }, 90_000);
});
