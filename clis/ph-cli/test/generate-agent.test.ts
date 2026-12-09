import { parse } from "cmd-ts";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { generateAgentCmd } from "../src/commands/generate-agent.js";
import { startGenerateAgent } from "../src/services/generate-agent.js";
import type { GenerateAgentArgs } from "../src/types.js";

const PIN = "6.4.0-next.9";

let root: string;
let logged: string[];

function args(overrides: Partial<GenerateAgentArgs>): GenerateAgentArgs {
  return {
    name: undefined,
    role: "main",
    parent: undefined,
    all: false,
    skipInstall: true,
    debug: undefined,
    ...overrides,
  };
}

const read = (path: string) => readFileSync(join(root, path), "utf8");
const readJson = (path: string) =>
  JSON.parse(read(path)) as Record<string, unknown>;
const manifestAgents = () =>
  readJson("powerhouse.manifest.json").agents as { id: string; name: string }[];
const profileNames = () =>
  (JSON.parse(read("agents/profiles.json")) as { name: string }[]).map(
    (profile) => profile.name,
  );

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "ph-generate-agent-")));
  writeFileSync(
    join(root, "package.json"),
    JSON.stringify(
      {
        name: "@acme/books",
        version: "0.1.0",
        type: "module",
        peerDependencies: { "document-model": PIN },
        devDependencies: { "document-model": PIN },
      },
      null,
      2,
    ),
  );
  writeFileSync(
    join(root, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { module: "nodenext" } }, null, 2),
  );
  // What `ph init` seeds in agents/.
  mkdirSync(join(root, "agents", "agent-profiles"), { recursive: true });
  writeFileSync(
    join(root, "agents", "profiles.json"),
    '[\n  { "name": "booksAgent", "sections": ["AgentBase.md"] }\n]\n',
  );
  writeFileSync(
    join(root, "agents", "agent-profiles", "AgentBase.md"),
    "# Base\n",
  );
  logged = [];
  vi.spyOn(console, "log").mockImplementation((line: string) => {
    logged.push(line);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

describe("ph generate agent", () => {
  it("parses its arguments", async () => {
    const full = await parse(generateAgentCmd, [
      "--name",
      "helper",
      "--role",
      "sub",
      "--parent",
      "main",
      "--skip-install",
    ]);
    expect(full._tag === "ok" && full.value).toMatchObject({
      name: "helper",
      role: "sub",
      parent: "main",
      all: false,
      skipInstall: true,
    });
    const bare = await parse(generateAgentCmd, ["--all"]);
    expect(bare._tag === "ok" && bare.value).toMatchObject({
      name: undefined,
      role: "main",
      parent: undefined,
      all: true,
    });
    const badRole = await parse(generateAgentCmd, [
      "--name",
      "x",
      "--role",
      "boss",
    ]);
    expect(badRole._tag).toBe("error");
    const noDir = await parse(generateAgentCmd, ["--dir", "x"]);
    expect(noDir._tag).toBe("error");
  });

  it("--name writes the agent, the Cli, the host, the profile and the manifest", async () => {
    await startGenerateAgent(args({ name: "main" }), root);

    for (const file of [
      "cli/index.ts",
      "agents/agent.ts",
      "agents/main.agent.ts",
      "agents/agent-profiles/main.md",
      "hosts/agent/host.js",
    ]) {
      expect(existsSync(join(root, file)), file).toBe(true);
    }
    expect(read("cli/index.ts")).toContain('name: "books"');
    expect(read("agents/main.agent.ts")).toContain(
      'instructions: m.getAgentInstructions("main")',
    );
    expect(read("hosts/agent/host.js")).toContain(
      'module: "@powerhousedao/clint/cli-runner"',
    );
    expect(profileNames()).toEqual(["booksAgent", "main"]);
    expect(manifestAgents()).toEqual([{ id: "main", name: "Main" }]);

    // The cli and agent features: clint and the Mastra peers, not installed.
    const pkg = readJson("package.json") as {
      peerDependencies: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    expect(Object.keys(pkg.peerDependencies).sort()).toEqual([
      "@mastra/core",
      "@mastra/libsql",
      "@mastra/mcp",
      "@mastra/memory",
      "@powerhousedao/clint",
      "document-model",
    ]);
    expect(pkg.peerDependencies["@powerhousedao/clint"]).toBe(PIN);
    expect(pkg.devDependencies["@mastra/core"]).toMatch(/^\d+\.\d+\.\d+$/);
    expect(logged).toEqual([
      'Generated main agent "main":',
      "  wrote cli/index.ts",
      "  wrote agents/agent.ts",
      "  wrote agents/main.agent.ts",
      "  wrote agents/agent-profiles/main.md",
      "  wrote hosts/agent/host.js",
      "  wrote agents/profiles.json",
      "  wrote powerhouse.manifest.json",
      "Then `pnpm build`, `ph run agent build` (compiles the profiles), and `ph run agent` beside a running switchboard.",
      expect.stringMatching(
        /^Added to package.json: @powerhousedao\/clint \(peer .*\), @mastra\/core \(peer \^\d+\.\d+\.\d+, dev \d+\.\d+\.\d+\), @mastra\/memory .*, @mastra\/libsql .*, @mastra\/mcp .*$/,
      ),
      expect.stringMatching(/^Run `.+` to install them\.$/),
    ]);
  });

  it("a second run refuses the name", async () => {
    await startGenerateAgent(args({ name: "main" }), root);
    await expect(
      startGenerateAgent(args({ name: "main" }), root),
    ).rejects.toThrow("agents/main.agent.ts exists: an agent is written once.");
  });

  it("refuses a name that gives no agent id", async () => {
    await expect(
      startGenerateAgent(args({ name: "2fast" }), root),
    ).rejects.toThrow("must match /^[a-z][a-z0-9-]*$/");
    expect(existsSync(join(root, "cli"))).toBe(false);
  });

  it("--role sub --parent edits the parent's agents record", async () => {
    await startGenerateAgent(args({ name: "main" }), root);
    logged.length = 0;
    await startGenerateAgent(
      args({ name: "helper", role: "sub", parent: "main" }),
      root,
    );

    const parent = read("agents/main.agent.ts");
    expect(parent).toContain(
      'import { createHelperAgent } from "./helper.agent.js";',
    );
    expect(parent).toContain("helper: await createHelperAgent(ctx, m),");
    expect(read("agents/helper.agent.ts")).not.toContain("memory");
    expect(profileNames()).toEqual(["booksAgent", "main", "helper"]);
    expect(manifestAgents()).toEqual([
      { id: "main", name: "Main" },
      { id: "helper", name: "Helper" },
    ]);
    expect(logged).toEqual([
      'Generated sub agent "helper":',
      "  wrote agents/helper.agent.ts",
      "  wrote agents/agent-profiles/helper.md",
      "  wrote agents/profiles.json",
      "  wrote powerhouse.manifest.json",
      "  wrote agents/main.agent.ts",
      "  kept hosts/agent/host.js",
    ]);
  });

  it("keeps a hand-written cli/index.ts and says what to add to it", async () => {
    mkdirSync(join(root, "cli"));
    writeFileSync(join(root, "cli", "index.ts"), "export const cli = 1;\n");

    await startGenerateAgent(args({ name: "main" }), root);

    expect(read("cli/index.ts")).toBe("export const cli = 1;\n");
    expect(logged).toEqual(
      expect.arrayContaining([
        "  kept cli/index.ts",
        '  cli/index.ts was kept: add "main" to the Cli\'s `prompts.agents` (or to agents/profiles.json, if the Cli reads it).',
      ]),
    );
    expect(logged).not.toContain("  wrote cli/index.ts");
  });

  it("--parent without --role sub is refused", async () => {
    await startGenerateAgent(args({ name: "main" }), root);
    await expect(
      startGenerateAgent(args({ name: "helper", parent: "main" }), root),
    ).rejects.toThrow("pass --role sub with it");
  });

  it("--all after a hand-added .agent.ts syncs profiles.json and the manifest", async () => {
    await startGenerateAgent(args({ name: "main" }), root);
    writeFileSync(
      join(root, "agents", "extra.agent.ts"),
      'import { Agent } from "@mastra/core/agent";\nexport const createExtraAgent = () =>\n  new Agent({ id: "extra", name: "Extra", instructions: "x", model: "m/x" });\n',
    );
    logged.length = 0;

    await startGenerateAgent(args({ all: true }), root);

    expect(profileNames()).toEqual(["booksAgent", "main", "extra"]);
    expect(existsSync(join(root, "agents/agent-profiles/extra.md"))).toBe(true);
    expect(manifestAgents()).toEqual([
      { id: "main", name: "Main" },
      { id: "extra", name: "Extra" },
    ]);
    // The main agent's files are the user's now: untouched.
    expect(read("agents/main.agent.ts")).toContain("agents: {}");
    expect(logged).toEqual([
      'Synced agent "extra" from agents/extra.agent.ts',
      'Synced agent "main" from agents/main.agent.ts',
    ]);
  });

  it("--all says when there is no agent", async () => {
    await startGenerateAgent(args({ all: true }), root);
    expect(logged).toEqual(["No agents found in agents/ (no *.agent.ts)."]);
  });

  it("asks for a name or --all", async () => {
    await startGenerateAgent(args({}), root);
    expect(logged).toEqual(["Please specify one of `name` or `all`."]);
  });
});
