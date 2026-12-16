import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import http from "node:http";
import net from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it, vi } from "vitest";
import type * as HostCore from "@powerhousedao/host-core";
import {
  readRunRecord,
  runCompound,
  writeRunRecord,
  toStartedHandle,
  validateHost,
  type ResolvedPlugin,
  type RunnerContext,
  type RunnerModule,
} from "@powerhousedao/host-core";
import * as connectRunner from "../src/runners/connect.js";
import * as switchboardRunner from "../src/runners/switchboard.js";

/**
 * T2 runner contracts (typed-host-configs): strict per-runner host schemas,
 * typed outputs, and handles whose shutdown really stops the server. The
 * switchboard service is replaced by a real HTTP server on an ephemeral
 * port, so "the port is free again" is observed, not assumed.
 */

const servers = new Set<http.Server>();

vi.mock("@powerhousedao/ph-run/switchboard", () => ({
  startSwitchboard: vi.fn(async (args: { port: number }) => {
    const server = http.createServer((_req, res) => res.end("ok"));
    servers.add(server);
    await new Promise<void>((resolve) =>
      server.listen(args.port, "127.0.0.1", resolve),
    );
    const address = server.address() as net.AddressInfo;
    return {
      port: address.port,
      workflowsEnabled: false,
      mcpEnabled: true,
      defaultDriveUrl: undefined,
      reactor: { resolveIdOrSlug: () => Promise.resolve(undefined) },
      shutdown: () =>
        new Promise<void>((resolve, reject) =>
          server.close((error) => (error ? reject(error) : resolve())),
        ),
    };
  }),
}));
vi.mock("../src/services/build.js", () => ({
  runBuild: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("../src/services/switchboard-migrate.js", () => ({
  runSwitchboardMigrations: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@powerhousedao/switchboard/utils", () => ({
  ensureDrive: vi.fn().mockResolvedValue(undefined),
}));
vi.mock("@powerhousedao/host-core", async (importOriginal) => {
  const actual = await importOriginal<typeof HostCore>();
  return { ...actual, resolveHostPlugins: vi.fn().mockResolvedValue([]) };
});

const SWITCHBOARD_SRC = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "../src/runners/switchboard.ts",
);

const projects: string[] = [];
afterEach(() => {
  for (const server of servers) server.close();
  servers.clear();
  for (const dir of projects.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function makeProject(hosts: Record<string, string>): string {
  const dir = mkdtempSync(path.join(tmpdir(), "ph-runner-contracts-"));
  projects.push(dir);
  writeFileSync(
    path.join(dir, "package.json"),
    JSON.stringify({ name: "lab", type: "module" }),
  );
  for (const [name, source] of Object.entries(hosts)) {
    mkdirSync(path.join(dir, "hosts", name), { recursive: true });
    writeFileSync(path.join(dir, "hosts", name, "host.js"), source);
  }
  return dir;
}

/** A port nothing listens on right now. */
async function ephemeralPort(): Promise<number> {
  const probe = net.createServer();
  await new Promise<void>((resolve) => probe.listen(0, "127.0.0.1", resolve));
  const { port } = probe.address() as net.AddressInfo;
  await new Promise<void>((resolve) => probe.close(() => resolve()));
  return port;
}

async function isFree(port: number): Promise<boolean> {
  const probe = net.createServer();
  return new Promise((resolve) => {
    probe.once("error", () => resolve(false));
    probe.listen(port, "127.0.0.1", () => probe.close(() => resolve(true)));
  });
}

const runners: [string, RunnerModule, Record<string, unknown>][] = [
  [
    "@powerhousedao/ph-cli/runners/connect",
    { ...connectRunner } as RunnerModule,
    { openBrowser: true, strictPort: true, cspRegistrySync: true },
  ],
  [
    "@powerhousedao/ph-cli/runners/switchboard",
    { ...switchboardRunner } as RunnerModule,
    { dev: true, outDir: "dist" },
  ],
];

describe.each(runners)("%s host schema", (specifier, runner, options) => {
  const host = (runnerOptions: Record<string, unknown>) => ({
    name: "lab",
    runner: { module: specifier, port: 7001, ...runnerOptions },
  });

  it("accepts every runner option it declares", () => {
    expect(() =>
      validateHost(runner, specifier, host(options), "host.js"),
    ).not.toThrow();
  });

  it("rejects an unknown runner key", () => {
    expect(() =>
      validateHost(runner, specifier, host({ prot: 7002 }), "host.js"),
    ).toThrow(/runner: Unrecognized key: "prot"/);
  });

  it("rejects a defaultVerb typo", () => {
    expect(() =>
      validateHost(runner, specifier, host({ defaultVerb: "serv" }), "host.js"),
    ).toThrow(/defaultVerb "serv" is not a verb/);
  });

  it("rejects an option the runner never reads (https)", () => {
    expect(() =>
      validateHost(runner, specifier, host({ https: true }), "host.js"),
    ).toThrow(/Unrecognized key: "https"/);
  });
});

describe("connect host config", () => {
  it("is Connect's own schema: an unknown connect key fails", () => {
    const result = connectRunner.hostSchema.safeParse({
      name: "lab",
      runner: { module: "m" },
      config: { brandng: { appName: "Lab" } },
    });
    expect(result.success).toBe(false);
  });

  it("the switchboard reads no config, so a non-empty one fails", () => {
    const result = switchboardRunner.hostSchema.safeParse({
      name: "lab",
      runner: { module: "m" },
      config: { drives: {} },
    });
    expect(result.success).toBe(false);
  });
});

const ctx = (projectRoot: string): RunnerContext => ({
  projectRoot,
  verb: "run",
  env: {},
});

describe("switchboard handle", () => {
  it("shutdown frees the switchboard port (the compound's teardown call)", async () => {
    const port = await ephemeralPort();
    const host = switchboardRunner.hostSchema.parse({
      name: "lab-switchboard",
      runner: { module: "m", port },
    });
    // exactly what runCompound does with a member's return value
    const handle = toStartedHandle(
      await switchboardRunner.run(host, ctx("/lab")),
      "sb",
    );
    await handle.ready;
    expect(await isFree(port)).toBe(false);
    expect(switchboardRunner.outputsSchema.parse(handle.outputs)).toEqual({
      origin: `http://localhost:${port}`,
      endpoints: {
        graphql: `http://localhost:${port}/graphql`,
        mcp: `http://localhost:${port}/mcp`,
      },
      drives: {
        powerhouse: {
          id: "powerhouse",
          url: `http://localhost:${port}/d/powerhouse`,
        },
      },
    });
    await handle.shutdown?.();
    expect(await isFree(port)).toBe(true);
  });

  it("compound teardown through runCompound frees the member's port", async () => {
    const port = await ephemeralPort();
    const project = makeProject({
      switchboard: `export default { name: "lab-switchboard", runner: { module: ${JSON.stringify(SWITCHBOARD_SRC)}, port: ${port} } };`,
    });
    const result = await runCompound(
      {
        name: "stack",
        runner: { module: "@powerhousedao/host-core/runners/compound" },
        children: { sb: { host: "switchboard" } },
        config: { runtimeRecord: false },
      },
      ctx(project),
      { projectName: "lab", installSignalHandlers: false },
    );
    expect(result.started[0]?.handle.outputs).toMatchObject({
      origin: `http://localhost:${port}`,
    });
    expect(await isFree(port)).toBe(false);
    await result.shutdown();
    expect(await isFree(port)).toBe(true);
  });
});

function workflowsComposition(): ResolvedPlugin[] {
  return [
    {
      entry: {
        module: "@powerhousedao/switchboard/plugins/workflows",
        enabled: true,
        verbs: "*",
        config: { drive: { slug: "workflows", name: "Workflows" } },
      },
      provenance: "dependency",
      plugin: {
        name: "switchboard-workflows",
        appliesTo: "switchboard",
        contributions: {
          drives: [
            {
              slug: "workflows",
              name: "Workflows",
              preferredEditor: "workflow-studio",
              projectHash: "id",
            },
          ],
        },
      },
    },
  ];
}

describe("standalone ph run", () => {
  it("a switchboard writes a v2 record whose outputs validate and include drives.workflows", async () => {
    const hostCore = await import("@powerhousedao/host-core");
    vi.mocked(hostCore.resolveHostPlugins).mockResolvedValueOnce(
      workflowsComposition(),
    );
    const port = await ephemeralPort();
    const project = makeProject({
      switchboard: `export default {
  name: "lab-switchboard",
  runner: {
    module: ${JSON.stringify(SWITCHBOARD_SRC)},
    port: ${port},
    plugins: [{ module: "@powerhousedao/switchboard/plugins/workflows", config: { drive: { slug: "workflows", name: "Workflows" } } }],
  },
  reactor: { drives: [{ slug: "sektar", name: "Sektar" }] },
};`,
    });
    const { startRun } = await import("@powerhousedao/ph-run/start-run");
    const handle = (await startRun({
      host: "switchboard",
      projectRoot: project,
    })) as switchboardRunner.SwitchboardHandle;

    const record = readRunRecord(project, "lab-switchboard");
    expect(record).toMatchObject({
      version: 2,
      host: "lab-switchboard",
      projectName: "lab",
      kind: "reactor",
      verb: "run",
      pid: process.pid,
    });
    const outputs = switchboardRunner.outputsSchema.parse(record?.outputs);
    expect(Object.keys(outputs.drives)).toEqual(["sektar", "workflows"]);
    expect(outputs.drives.workflows).toEqual({
      id: hostCore.projectDriveId(project, "workflows"),
      url: `http://localhost:${port}/d/workflows`,
    });
    expect(outputs.origin).toBe(`http://localhost:${port}`);

    await handle.shutdown();
    expect(await isFree(port)).toBe(true);
  });

  it("the verb receives the parsed host, and a one-shot verb writes no record", async () => {
    const project = makeProject({
      switchboard: `export default { name: "lab-switchboard", runner: { module: ${JSON.stringify(SWITCHBOARD_SRC)}, outDir: "out" } };`,
    });
    const { startRun } = await import("@powerhousedao/ph-run/start-run");
    const { runBuild } = await import("../src/services/build.js");
    await startRun({
      host: "switchboard",
      verb: "build",
      projectRoot: project,
    });
    expect(vi.mocked(runBuild).mock.calls[0]?.[0]).toMatchObject({
      outDir: "out",
    });
    expect(readRunRecord(project, "lab-switchboard")).toBeUndefined();
  });

  it("a schema-invalid host fails before the verb runs", async () => {
    const project = makeProject({
      switchboard: `export default { name: "lab-switchboard", runner: { module: ${JSON.stringify(SWITCHBOARD_SRC)}, prot: 1 } };`,
    });
    const { startRun } = await import("@powerhousedao/ph-run/start-run");
    const { startSwitchboard } =
      await import("@powerhousedao/ph-run/switchboard");
    vi.mocked(startSwitchboard).mockClear();
    await expect(
      startRun({ host: "switchboard", projectRoot: project }),
    ).rejects.toThrow(/Unrecognized key: "prot"/);
    expect(vi.mocked(startSwitchboard)).not.toHaveBeenCalled();
  });

  it("a second start returns the live instance, starts nothing and binds no port", async () => {
    const port = await ephemeralPort();
    const project = makeProject({
      switchboard: `export default { name: "lab-switchboard", runner: { module: ${JSON.stringify(SWITCHBOARD_SRC)}, port: ${port} } };`,
    });
    // a live process of this project (the test runner's parent) holds it
    writeRunRecord(project, {
      version: 2,
      host: "lab-switchboard",
      projectName: "lab",
      kind: "reactor",
      verb: "run",
      pid: process.ppid,
      startedAt: new Date().toISOString(),
      outputs: {
        origin: "http://localhost:4801",
        endpoints: { graphql: "http://localhost:4801/graphql" },
        drives: {},
      },
    });
    const { startRun } = await import("@powerhousedao/ph-run/start-run");
    const { startSwitchboard } =
      await import("@powerhousedao/ph-run/switchboard");
    vi.mocked(startSwitchboard).mockClear();
    const log = vi.spyOn(console, "log").mockImplementation(() => undefined);
    try {
      await expect(
        startRun({ host: "switchboard", projectRoot: project }),
      ).resolves.toMatchObject({
        running: {
          pid: process.ppid,
          switchboardUrl: "http://localhost:4801",
          ports: { "lab-switchboard": 4801 },
          key: { host: "lab-switchboard", dataDir: project },
        },
      });
      expect(String(log.mock.calls[0]?.[0])).toContain(
        `lab-switchboard is already running for this project (pid ${process.ppid},`,
      );
    } finally {
      log.mockRestore();
    }
    expect(vi.mocked(startSwitchboard)).not.toHaveBeenCalled();
    expect(await isFree(port)).toBe(true);
    expect(readRunRecord(project, "lab-switchboard")?.pid).toBe(process.ppid);
  });

  it("a store verb runs beside a live instance: no lock, no server, no record of its own", async () => {
    const port = await ephemeralPort();
    const project = makeProject({
      switchboard: `export default { name: "lab-switchboard", runner: { module: ${JSON.stringify(SWITCHBOARD_SRC)}, port: ${port} } };`,
    });
    // the live instance `run` would refuse to start beside
    const live = {
      version: 2 as const,
      host: "lab-switchboard",
      projectName: "lab",
      kind: "reactor" as const,
      verb: "run",
      pid: process.ppid,
      startedAt: new Date().toISOString(),
      outputs: {},
    };
    writeRunRecord(project, live);
    const { startRun } = await import("@powerhousedao/ph-run/start-run");
    const { startSwitchboard } =
      await import("@powerhousedao/ph-run/switchboard");
    const { runSwitchboardMigrations } =
      await import("../src/services/switchboard-migrate.js");
    vi.mocked(startSwitchboard).mockClear();
    vi.mocked(runSwitchboardMigrations).mockClear();

    const result = await startRun({
      host: "switchboard",
      verb: "migrate-status",
      projectRoot: project,
    });
    expect(result).toBeUndefined();
    expect(vi.mocked(runSwitchboardMigrations)).toHaveBeenCalledTimes(1);
    expect(vi.mocked(runSwitchboardMigrations).mock.calls[0][0]).toMatchObject({
      statusOnly: true,
    });
    expect(vi.mocked(startSwitchboard)).not.toHaveBeenCalled();
    expect(await isFree(port)).toBe(true);
    // the live instance's record, untouched
    expect(readRunRecord(project, "lab-switchboard")).toMatchObject(live);
  });

  it("a compound refuses a store verb and names the member command", async () => {
    const project = makeProject({
      stack: `export default { name: "lab-stack", runner: { module: "fake-compound" }, children: { sb: { host: "switchboard" } } };`,
      switchboard: `export default { name: "lab-switchboard", runner: { module: ${JSON.stringify(SWITCHBOARD_SRC)} } };`,
    });
    const pkg = path.join(project, "node_modules", "fake-compound");
    mkdirSync(pkg, { recursive: true });
    writeFileSync(
      path.join(pkg, "package.json"),
      JSON.stringify({
        name: "fake-compound",
        type: "module",
        exports: "./index.js",
      }),
    );
    writeFileSync(
      path.join(pkg, "index.js"),
      `export const kind = "compound";
export const hostSchema = { safeParse: (host) => ({ success: true, data: host }) };
export async function run() { throw new Error("the compound started"); }
export const reset = run;`,
    );
    const { startRun } = await import("@powerhousedao/ph-run/start-run");
    const { runSwitchboardMigrations } =
      await import("../src/services/switchboard-migrate.js");
    vi.mocked(runSwitchboardMigrations).mockClear();
    for (const verb of ["migrate", "migrate-status", "reset"]) {
      await expect(
        startRun({ host: "stack", verb, projectRoot: project }),
      ).rejects.toThrow(
        new RegExp(
          `lab-stack is a compound host, and "${verb}" works on the stores of one reactor host\\.[\\s\\S]*ph run switchboard ${verb}`,
        ),
      );
    }
    expect(vi.mocked(runSwitchboardMigrations)).not.toHaveBeenCalled();
  });

  it("a runner without outputsSchema keeps its own record (no overwrite)", async () => {
    const project = makeProject({
      agent: `export default { name: "lab-agent", runner: { module: "fake-agent" } };`,
    });
    const pkg = path.join(project, "node_modules", "fake-agent");
    mkdirSync(pkg, { recursive: true });
    writeFileSync(
      path.join(pkg, "package.json"),
      JSON.stringify({
        name: "fake-agent",
        type: "module",
        exports: "./index.js",
      }),
    );
    writeFileSync(
      path.join(pkg, "index.js"),
      `export const kind = "reactor";
export const hostSchema = { safeParse: (host) => ({ success: true, data: host }) };
export async function run() { return { ready: Promise.resolve(), shutdown() {} }; }`,
    );
    const { startRun } = await import("@powerhousedao/ph-run/start-run");
    await startRun({ host: "agent", projectRoot: project });
    expect(readRunRecord(project, "lab-agent")).toBeUndefined();
  });
});

describe("ph run arguments", () => {
  /** A project whose `agent` host runs a runner that records its ctx.argv. */
  function agentProject(argsSchema?: string): {
    project: string;
    sink: string;
  } {
    const project = makeProject({
      agent: `export default { name: "lab-agent", runner: { module: "fake-agent" } };`,
    });
    const sink = path.join(project, "argv.json");
    const pkg = path.join(project, "node_modules", "fake-agent");
    mkdirSync(pkg, { recursive: true });
    writeFileSync(
      path.join(pkg, "package.json"),
      JSON.stringify({
        name: "fake-agent",
        type: "module",
        exports: "./index.js",
      }),
    );
    writeFileSync(
      path.join(pkg, "index.js"),
      `import { writeFileSync } from "node:fs";
export const kind = "reactor";
export const hostSchema = { safeParse: (host) => ({ success: true, data: host }) };
${argsSchema === undefined ? "" : `export const argsSchema = ${argsSchema};`}
export async function run(host, ctx) {
  writeFileSync(${JSON.stringify(sink)}, JSON.stringify(ctx.argv ?? null));
  return { ready: Promise.resolve(), shutdown() {} };
}
export async function build(host, ctx) {
  writeFileSync(${JSON.stringify(sink)}, JSON.stringify(ctx.argv ?? null));
}`,
    );
    return { project, sink };
  }
  const SCHEMA = `{ options: ["--port"], flags: ["--strictPort"], retired: { "--watch": "it is no longer needed." } }`;
  const argvOf = (sink: string) =>
    JSON.parse(readFileSync(sink, "utf8")) as string[] | null;

  it("the arguments after the verb reach the runner as ctx.argv", async () => {
    const { project, sink } = agentProject(SCHEMA);
    const { startRun } = await import("@powerhousedao/ph-run/start-run");
    await startRun({
      host: "agent",
      projectRoot: project,
      argv: ["--port", "4001", "--strictPort"],
    });
    expect(argvOf(sink)).toEqual(["--port", "4001", "--strictPort"]);
  });

  it("a bare run carries no argv", async () => {
    const { project, sink } = agentProject(SCHEMA);
    const { startRun } = await import("@powerhousedao/ph-run/start-run");
    await startRun({ host: "agent", projectRoot: project });
    expect(argvOf(sink)).toBeNull();
  });

  it("an argument the runner's schema lacks fails before the verb", async () => {
    const { project, sink } = agentProject(SCHEMA);
    const { startRun } = await import("@powerhousedao/ph-run/start-run");
    await expect(
      startRun({ host: "agent", projectRoot: project, argv: ["--open"] }),
    ).rejects.toThrow(
      /hosts\/agent: its runner fake-agent does not accept --open\.[\s\S]*It accepts: --port, --strictPort\./,
    );
    expect(existsSync(sink)).toBe(false);
  });

  it("an argument only another verb reads fails before the verb", async () => {
    const { project, sink } = agentProject(
      `{ options: [], flags: ["--strictPort"], onlyFor: { "--strictPort": ["build"] } }`,
    );
    const { startRun } = await import("@powerhousedao/ph-run/start-run");
    await expect(
      startRun({ host: "agent", projectRoot: project, argv: ["--strictPort"] }),
    ).rejects.toThrow(
      /hosts\/agent: the verb "run" does not take --strictPort\.[\s\S]*Pass --strictPort only with build\./,
    );
    expect(existsSync(sink)).toBe(false);
    await startRun({
      host: "agent",
      verb: "build",
      projectRoot: project,
      argv: ["--strictPort"],
    });
    expect(argvOf(sink)).toEqual(["--strictPort"]);
  });

  it("a verb typed after the arguments is pointed to its place", async () => {
    const { project, sink } = agentProject(
      `{ options: [], flags: ["--strictPort"], onlyFor: { "--strictPort": ["build"] } }`,
    );
    const { startRun } = await import("@powerhousedao/ph-run/start-run");
    // `ph run agent --strictPort build`, as ph-cli hands it on: verb "run".
    await expect(
      startRun({
        host: "agent",
        verb: "run",
        projectRoot: project,
        argv: ["--strictPort", "build"],
      }),
    ).rejects.toThrow(
      "hosts/agent: its runner fake-agent does not accept build.\n" +
        "  Hint: build is a verb: it goes right after the host name. It accepts: no arguments. Pass --strictPort only with build.",
    );
    expect(existsSync(sink)).toBe(false);
  });

  it("a runner without a schema takes no arguments", async () => {
    const { project, sink } = agentProject();
    const { startRun } = await import("@powerhousedao/ph-run/start-run");
    await expect(
      startRun({ host: "agent", projectRoot: project, argv: ["--port", "1"] }),
    ).rejects.toThrow(
      /hosts\/agent: its runner fake-agent accepts no arguments, but got: --port 1/,
    );
    expect(existsSync(sink)).toBe(false);
  });

  it("a retired switch warns once and does not reach the runner", async () => {
    const { project, sink } = agentProject(SCHEMA);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { startRun } = await import("@powerhousedao/ph-run/start-run");
      await startRun({
        host: "agent",
        projectRoot: project,
        argv: ["--watch", "--port", "4001"],
      });
      expect(argvOf(sink)).toEqual(["--port", "4001"]);
      expect(
        warn.mock.calls.filter((call) =>
          String(call[0]).startsWith("--watch is retired"),
        ),
      ).toHaveLength(1);
    } finally {
      warn.mockRestore();
    }
  });
});
