import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ILogger } from "document-model";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { startSwitchboard } from "../src/server.mjs";
import { bootSwitchboard } from "./boot-helpers.js";

type Switchboard = Awaited<ReturnType<typeof startSwitchboard>>;

function stubLogger(): ILogger {
  const logger = {
    verbose: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: vi.fn(),
  };
  logger.child.mockReturnValue(logger);
  return logger as unknown as ILogger;
}

const ENV = ["PH_REACTOR_DATABASE_URL"];
let previousEnv: (readonly [string, string | undefined])[] = [];
let tempRoots: string[] = [];
const running: Switchboard[] = [];

beforeEach(() => {
  previousEnv = ENV.map((name) => [name, process.env[name]] as const);
});

// Each host flushes two independent, on-disk PGlite stores before returning.
afterEach(async () => {
  const stopped = await Promise.allSettled(
    running.splice(0).map((switchboard) => switchboard.shutdown()),
  );
  for (const [name, value] of previousEnv) {
    if (value === undefined) delete process.env[name];
    else process.env[name] = value;
  }
  for (const root of tempRoots) {
    await rm(root, { recursive: true, force: true });
  }
  tempRoots = [];
  for (const result of stopped) {
    if (result.status === "rejected") throw result.reason;
  }
}, 60_000);

async function expectHealthy(port: number) {
  const response = await fetch(`http://localhost:${port}/health`);
  await response.text();
  expect(response.status).toBe(200);
}

// The reactor database comes from process env, so instances boot one at a time.
async function boot(): Promise<Switchboard> {
  const tempRoot = await mkdtemp(join(tmpdir(), "switchboard-port-zero-"));
  tempRoots.push(tempRoot);
  process.env.PH_REACTOR_DATABASE_URL = join(tempRoot, "reactor-storage");
  const switchboard = await bootSwitchboard(
    {
      server: { port: 0 },
      storage: { readModel: { url: join(tempRoot, "read-model") } },
      features: { workflows: false, mcp: false },
      packages: { disableLocal: true },
      identity: { keypairPath: join(tempRoot, "identity.json") },
      drive: {
        slug: "default-drive",
        global: { name: "Default Drive" },
      },
    },
    { logger: stubLogger() },
  );
  running.push(switchboard);
  return switchboard;
}

describe("booting Switchboard on port 0", () => {
  it("reports the port the OS picked", async () => {
    const { port, defaultDriveUrl } = await boot();

    expect(port).toBeGreaterThan(0);
    await expectHealthy(port);
    const graphql = await fetch(`http://localhost:${port}/graphql`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      // Routed to a subgraph, which the gateway fetches at its own port.
      body: JSON.stringify({ query: "{ system { __typename } }" }),
    });
    expect(await graphql.json()).toEqual({
      data: { system: { __typename: "SystemInfo" } },
    });
    expect(defaultDriveUrl).toBe(`http://localhost:${port}/d/default-drive`);
  }, 60_000);

  it("gives a second instance its own port while the first runs", async () => {
    const first = await boot();
    const second = await boot();

    expect(second.port).toBeGreaterThan(0);
    expect(second.port).not.toBe(first.port);
    await expectHealthy(first.port);
    await expectHealthy(second.port);
  }, 120_000);
});
