import {
  existsSync,
  mkdirSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import { registerProjectModules } from "../../src/codegen/document-model-generation.js";
import {
  detectFeatures,
  generateAgent,
  generateAllAgents,
  modelGeneration,
} from "../../src/codegen/index.js";
import {
  createPackage,
  inProject,
  read,
  readJson,
  removePackage,
  tree,
  typeCheck,
} from "./package.js";

const PIN = "6.4.0-next.9";

const packagesDir = fileURLToPath(new URL("../../../", import.meta.url));
const goldenPath = (file: string) =>
  fileURLToPath(new URL(`./goldens/agent/${file}`, import.meta.url));

const dirs: string[] = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) removePackage(dir);
});

/** A package as `ph init` leaves it for the agent: a name and version (the
 * Cli reads both), the document-model pin and the seeded agents/ folder. */
async function agentPackage(): Promise<string> {
  const dir = await createPackage();
  dirs.push(dir);
  writeFileSync(
    join(dir, "package.json"),
    `${JSON.stringify(
      {
        name: "@acme/books",
        version: "0.1.0",
        type: "module",
        peerDependencies: { "document-model": PIN },
        devDependencies: { "document-model": PIN },
      },
      null,
      2,
    )}\n`,
  );
  mkdirSync(join(dir, "agents", "agent-profiles"), { recursive: true });
  writeFileSync(
    join(dir, "agents", "profiles.json"),
    '[\n  { "name": "booksAgent", "sections": ["AgentBase.md"] }\n]\n',
  );
  writeFileSync(
    join(dir, "agents", "agent-profiles", "AgentBase.md"),
    "# books Agent\n",
  );
  return dir;
}

/** What a project installs for the agent: clint and the Mastra peers, from
 * the monorepo. `@mastra/mcp` is in the catalog but no workspace package
 * installs it, so its types are a fake: only `MCPClient` is named. */
function linkAgentDependencies(dir: string) {
  const modules = join(dir, "node_modules");
  symlinkSync(
    join(packagesDir, "clint"),
    join(modules, "@powerhousedao", "clint"),
    "junction",
  );
  mkdirSync(join(modules, "@mastra"));
  for (const pkg of ["core", "memory", "libsql"]) {
    symlinkSync(
      realpathSync.native(
        join(packagesDir, "clint", "node_modules", "@mastra", pkg),
      ),
      join(modules, "@mastra", pkg),
      "junction",
    );
  }
  const mcp = join(modules, "@mastra", "mcp");
  mkdirSync(mcp);
  writeFileSync(
    join(mcp, "package.json"),
    JSON.stringify({
      name: "@mastra/mcp",
      version: "0.0.0-fake",
      type: "module",
      types: "./index.d.ts",
      exports: { ".": { types: "./index.d.ts", default: "./index.js" } },
    }),
  );
  writeFileSync(
    join(mcp, "index.d.ts"),
    "export declare class MCPClient {\n  constructor(options?: unknown);\n}\n",
  );
}

const manifestAgents = (dir: string) =>
  (readJson(dir, "powerhouse.manifest.json") as { agents?: unknown }).agents;
const profiles = (dir: string) =>
  JSON.parse(read(dir, "agents/profiles.json")) as { name: string }[];

const generated = (files: Record<string, string>) =>
  Object.keys(files)
    .filter(
      (path) =>
        /^(agents|cli|hosts)\//.test(path) ||
        path === "powerhouse.manifest.json",
    )
    .sort();

describe("ph generate agent", () => {
  it("writes a main agent and a sub-agent that type-check against clint and Mastra", async () => {
    const dir = await agentPackage();

    const main = await inProject(dir, (project) =>
      generateAgent({ name: "main" }, project),
    );
    expect(main.names).toEqual({
      kebabName: "main",
      camelName: "main",
      pascalName: "Main",
      agentId: "main",
    });
    expect(main.written).toEqual([
      "cli/index.ts",
      "agents/agent.ts",
      "agents/main.agent.ts",
      "agents/agent-profiles/main.md",
      "hosts/agent/host.js",
      "agents/profiles.json",
      "powerhouse.manifest.json",
    ]);
    expect(main.kept).toEqual([]);

    const helper = await inProject(dir, (project) =>
      generateAgent({ name: "helper", role: "sub", parent: "main" }, project),
    );
    expect(helper.written).toEqual([
      "agents/helper.agent.ts",
      "agents/agent-profiles/helper.md",
      "agents/profiles.json",
      "powerhouse.manifest.json",
      "agents/main.agent.ts",
    ]);
    // The host is the main agent's; the Cli and the assembly are not touched.
    expect(helper.kept).toEqual(["hosts/agent/host.js"]);

    // profiles.json is the one profile list: merged by name, the seed kept.
    expect(profiles(dir)).toEqual([
      { name: "booksAgent", sections: ["AgentBase.md"] },
      { name: "main", sections: ["main.md"], skills: [] },
      { name: "helper", sections: ["helper.md"], skills: [] },
    ]);
    expect(manifestAgents(dir)).toEqual([
      { id: "main", name: "Main" },
      { id: "helper", name: "Helper" },
    ]);
    const parent = read(dir, "agents/main.agent.ts");
    expect(parent).toContain(
      'import { createHelperAgent } from "./helper.agent.js";',
    );
    expect(parent).toContain("helper: await createHelperAgent(ctx, m),");
    // A sub-agent has no memory, no workspace and no sub-agents of its own.
    const sub = read(dir, "agents/helper.agent.ts");
    expect(sub).not.toContain("memory");
    expect(sub).toContain("include: []");
    expect(detectFeatures(dir)).toEqual(
      expect.arrayContaining(["cli", "agent"]),
    );

    const files = tree(dir);
    const paths = generated(files);
    await expect(`${paths.join("\n")}\n`).toMatchFileSnapshot(
      goldenPath("FILES.txt"),
    );
    for (const path of paths) {
      await expect(files[path]).toMatchFileSnapshot(
        goldenPath(`tree/${path}.txt`),
      );
    }

    // Linked after `tree`, which would otherwise walk the store through them.
    linkAgentDependencies(dir);
    expect(typeCheck(dir, { declarations: true })).toBe("");
  }, 180_000);

  it("refuses the name of an agent that exists, and leaves it alone", async () => {
    const dir = await agentPackage();
    await inProject(dir, (project) => generateAgent({ name: "main" }, project));
    const before = tree(dir);

    await expect(
      inProject(dir, (project) => generateAgent({ name: "Main" }, project)),
    ).rejects.toThrow(
      "agents/main.agent.ts exists: an agent is written once. Edit it, or pick another name.",
    );
    expect(tree(dir)).toEqual(before);
  });

  it("refuses a name whose kebab-case form is no agent id", async () => {
    const dir = await agentPackage();
    await expect(
      inProject(dir, (project) => generateAgent({ name: "2fast" }, project)),
    ).rejects.toThrow(
      '"2fast" does not give an agent id: its kebab-case form "2fast" must match /^[a-z][a-z0-9-]*$/',
    );
    expect(existsSync(join(dir, "agents", "2fast.agent.ts"))).toBe(false);
  });

  it("refuses a profile name that is taken", async () => {
    const dir = await agentPackage();
    writeFileSync(
      join(dir, "agents", "profiles.json"),
      '[{ "name": "main", "sections": ["AgentBase.md"] }]\n',
    );
    await expect(
      inProject(dir, (project) => generateAgent({ name: "main" }, project)),
    ).rejects.toThrow(
      'agents/profiles.json already has a profile named "main". Pick another name, or remove that entry.',
    );
    expect(existsSync(join(dir, "agents", "main.agent.ts"))).toBe(false);
  });

  it("takes --parent only with --role sub", async () => {
    const dir = await agentPackage();
    await expect(
      inProject(dir, (project) =>
        generateAgent({ name: "helper", parent: "main" }, project),
      ),
    ).rejects.toThrow("pass --role sub with it");
  });

  it("refuses a parent that does not exist", async () => {
    const dir = await agentPackage();
    await expect(
      inProject(dir, (project) =>
        generateAgent(
          { name: "helper", role: "sub", parent: "ghost" },
          project,
        ),
      ),
    ).rejects.toThrow(
      'No agent "ghost" to add the sub-agent to: agents/ghost.agent.ts does not exist.',
    );
    expect(existsSync(join(dir, "agents", "helper.agent.ts"))).toBe(false);
  });

  it("says what to paste when the parent has no agents record, and writes nothing", async () => {
    const dir = await agentPackage();
    writeFileSync(
      join(dir, "agents", "plain.agent.ts"),
      'import { Agent } from "@mastra/core/agent";\nexport const createPlainAgent = () =>\n  new Agent({ id: "plain", name: "Plain", instructions: "x", model: "m/x" });\n',
    );
    const before = tree(dir);

    await expect(
      inProject(dir, (project) =>
        generateAgent({ name: "aide", role: "sub", parent: "plain" }, project),
      ),
    ).rejects.toThrow(
      "agents/plain.agent.ts has no `agents: { ... }` record in its `new Agent({ ... })` to add the sub-agent to. Add it by hand:\n" +
        '  import { createAideAgent } from "./aide.agent.js";\n' +
        '  agents: { "aide": await createAideAgent(ctx, m) },',
    );
    expect(tree(dir)).toEqual(before);
  });

  it("--all syncs profiles.json and the manifest from the factories on disk", async () => {
    const dir = await agentPackage();
    await inProject(dir, (project) => generateAgent({ name: "main" }, project));
    await inProject(dir, (project) =>
      generateAgent({ name: "helper", role: "sub", parent: "main" }, project),
    );
    // Two factories written by hand (one with its own profile entry already),
    // and one that is gone.
    writeFileSync(
      join(dir, "agents", "extra.agent.ts"),
      'import { Agent } from "@mastra/core/agent";\nexport const createExtraAgent = () =>\n  new Agent({ id: "extra", name: "Extra Hand", instructions: "x", model: "m/x" });\n',
    );
    writeFileSync(
      join(dir, "agents", "ready.agent.ts"),
      'import { Agent } from "@mastra/core/agent";\nexport const createReadyAgent = () =>\n  new Agent({ id: "ready", name: "Ready", instructions: "x", model: "m/x" });\n',
    );
    const own = [
      ...profiles(dir),
      { name: "ready", sections: ["AgentBase.md"], skills: [] },
    ];
    writeFileSync(
      join(dir, "agents", "profiles.json"),
      `${JSON.stringify(own, null, 2)}\n`,
    );
    rmSync(join(dir, "agents", "helper.agent.ts"));

    const agents = await inProject(dir, (project) =>
      generateAllAgents(project),
    );
    expect(agents).toEqual([
      {
        file: "agents/extra.agent.ts",
        kebabName: "extra",
        id: "extra",
        name: "Extra Hand",
      },
      {
        file: "agents/main.agent.ts",
        kebabName: "main",
        id: "main",
        name: "Main",
      },
      {
        file: "agents/ready.agent.ts",
        kebabName: "ready",
        id: "ready",
        name: "Ready",
      },
    ]);
    // Profiles are merged, never removed: helper's entry is the user's, and
    // so is ready's (its sections untouched).
    expect(profiles(dir)).toEqual([
      ...own,
      { name: "extra", sections: ["extra.md"], skills: [] },
    ]);
    // A stub instruction only for the agent that had no entry.
    expect(read(dir, "agents/agent-profiles/extra.md")).toContain(
      "# Extra Hand",
    );
    expect(existsSync(join(dir, "agents/agent-profiles/ready.md"))).toBe(false);
    // The manifest follows the disk: helper pruned, extra and ready added.
    expect(manifestAgents(dir)).toEqual([
      { id: "main", name: "Main" },
      { id: "extra", name: "Extra Hand" },
      { id: "ready", name: "Ready" },
    ]);
  });

  it("ph migrate syncs the agents too", async () => {
    const dir = await agentPackage();
    await inProject(dir, (project) => generateAgent({ name: "main" }, project));
    await inProject(dir, (project) =>
      generateAgent({ name: "helper", role: "sub", parent: "main" }, project),
    );
    rmSync(join(dir, "agents", "helper.agent.ts"));

    await inProject(dir, registerProjectModules);

    expect(manifestAgents(dir)).toEqual([{ id: "main", name: "Main" }]);
    expect(profiles(dir).map((profile) => profile.name)).toEqual([
      "booksAgent",
      "main",
      "helper",
    ]);
  }, 60_000);

  it("--all on a project without agents changes nothing", async () => {
    const dir = await agentPackage();
    const before = tree(dir);
    expect(
      await inProject(dir, (project) => generateAllAgents(project)),
    ).toEqual([]);
    expect(tree(dir)).toEqual(before);
  });
});
