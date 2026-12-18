// Live Switchboard: start the project's Switchboard in dev mode, as
// `ph run switchboard dev` does, wait until /ready answers, and stop it.
import { spawn } from "node:child_process";
import { mkdtempSync, openSync, readFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";

export const PROJECT_DIR = "/app/project";

export type LiveSwitchboard = {
  /** The supergraph, such as http://localhost:4100/graphql. */
  graphqlUrl: string;
  origin: string;
  /** Asks Switchboard to stop as Ctrl-C does, and waits until it has. */
  stop(): Promise<void>;
};

function freePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = createServer();
    server.once("error", reject);
    server.listen(0, () => {
      const { port } = server.address() as { port: number };
      server.close(() => resolve(port));
    });
  });
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Starts the project's Switchboard on a free port with its own storage in a
 * new temporary folder (PH_USER_DATA_DIR), so a Switchboard or Vetra that the
 * agent left running doesn't share its port or its documents. It loads the
 * project's source, so it serves the agent's document models and subgraphs.
 */
export async function startSwitchboard(
  options: { timeoutMs?: number; env?: Record<string, string> } = {},
): Promise<LiveSwitchboard> {
  const port = await freePort();
  const dataDir = mkdtempSync(path.join(tmpdir(), "ph-evals-switchboard-"));
  const log = path.join(dataDir, "switchboard.log");
  const child = spawn(
    path.join(PROJECT_DIR, "node_modules/.bin/ph-cli"),
    ["run", "switchboard", "dev", "--port", String(port), "--strictPort"],
    {
      cwd: PROJECT_DIR,
      // Its own process group, so stop() reaches every process it starts.
      detached: true,
      stdio: ["ignore", openSync(log, "w"), openSync(log, "a")],
      env: { ...process.env, PH_USER_DATA_DIR: dataDir, ...options.env },
    },
  );
  const exit = new Promise<void>((resolve) =>
    child.once("exit", () => resolve()),
  );
  const exited = () => child.exitCode !== null || child.signalCode !== null;
  const tail = () =>
    readFileSync(log, "utf8").split("\n").slice(-40).join("\n");

  const origin = `http://localhost:${port}`;
  const signalGroup = (signal: NodeJS.Signals) => {
    try {
      process.kill(-child.pid!, signal);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ESRCH") throw error;
    }
  };
  const stop = async () => {
    if (!exited()) {
      signalGroup("SIGINT");
      await Promise.race([exit, sleep(20_000)]);
    }
    signalGroup("SIGKILL");
  };

  const deadline = Date.now() + (options.timeoutMs ?? 180_000);
  for (;;) {
    if (exited()) {
      throw new Error(`Switchboard exited before it was ready:\n${tail()}`);
    }
    const ready = await fetch(`${origin}/ready`).then(
      (response) => response.ok,
      () => false,
    );
    if (ready) return { graphqlUrl: `${origin}/graphql`, origin, stop };
    if (Date.now() > deadline) {
      await stop();
      throw new Error(`Switchboard wasn't ready on ${origin}:\n${tail()}`);
    }
    await sleep(500);
  }
}
