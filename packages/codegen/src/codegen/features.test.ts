import {
  AGENT_FACTORY_SUFFIX,
  AGENTS_DIR,
  ANALYTICS_ENGINE_CORE_PACKAGE,
  CLI_ENTRY,
  CLINT_PACKAGE,
  FEATURE_DEPENDENCIES,
  KYSELY_PACKAGE,
  MASTRA_CORE_PACKAGE,
  MASTRA_LIBSQL_PACKAGE,
  MASTRA_MCP_PACKAGE,
  MASTRA_MEMORY_PACKAGE,
  PIECES_FRAMEWORK_PACKAGE,
  REACTOR_API_PACKAGE,
  VERSIONED_DEV_DEPENDENCIES,
} from "@powerhousedao/shared/clis";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";
import { buildTsMorphProject } from "../utils/ts-morph-project.js";
import { detectFeatures, syncFeatureDependencies } from "./features.js";
import { generateProcessor } from "./generate.js";
import { migratedPackageJson, resolveManagedDependencies } from "./migrate.js";
import { generateSubgraph } from "./subgraph-generation.js";

const PIN = "6.2.3-dev.13";

type Deps = Record<string, string> | undefined;
type Manifest = {
  dependencies?: Deps;
  peerDependencies?: Deps;
  devDependencies?: Deps;
};

const created: string[] = [];

afterEach(() => {
  for (const dir of created.splice(0)) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function makeProject(overrides: Record<string, unknown> = {}): string {
  const dir = mkdtempSync(join(tmpdir(), "ph-features-"));
  created.push(dir);
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify(
      {
        name: "test-project",
        version: "1.0.0",
        peerDependencies: { "document-model": PIN },
        devDependencies: { "document-model": PIN },
        ...overrides,
      },
      null,
      2,
    ),
  );
  return dir;
}

function writePiecesIndex(dir: string): void {
  mkdirSync(join(dir, "pieces"), { recursive: true });
  writeFileSync(join(dir, "pieces", "index.ts"), "export const pieces = [];\n");
}

function writePiece(dir: string, name: string): void {
  mkdirSync(join(dir, "pieces", name), { recursive: true });
  writeFileSync(
    join(dir, "pieces", name, "index.ts"),
    "export const piece = {};\n",
  );
}

const readManifest = (dir: string) =>
  JSON.parse(readFileSync(join(dir, "package.json"), "utf-8")) as Manifest;

describe("piece feature detection", () => {
  it("does not detect the feature in a project with no pieces", () => {
    expect(detectFeatures(makeProject())).not.toContain("piece");
  });

  it("does not detect the feature from a bare pieces/index.ts", () => {
    const dir = makeProject();
    writePiecesIndex(dir);
    expect(detectFeatures(dir)).not.toContain("piece");
  });

  it("detects the feature from a pieces/<name>/index.ts", () => {
    const dir = makeProject();
    writePiecesIndex(dir);
    writePiece(dir, "my-piece");
    expect(detectFeatures(dir)).toContain("piece");
  });
});

describe("piece feature dependencies", () => {
  it("declares the framework dev-only", () => {
    expect(FEATURE_DEPENDENCIES.piece).toEqual({
      peerVersioned: [],
      peerExternal: {},
      devVersioned: [PIECES_FRAMEWORK_PACKAGE],
    });
  });

  it("keeps the framework out of the every-project dev list", () => {
    expect(VERSIONED_DEV_DEPENDENCIES).not.toContain(PIECES_FRAMEWORK_PACKAGE);
  });
});

describe("syncFeatureDependencies for a piece", () => {
  it("writes a dev entry at the document-model pin and no peer entry", async () => {
    const dir = makeProject();
    writePiece(dir, "my-piece");
    expect(await syncFeatureDependencies(detectFeatures(dir), dir)).toEqual([
      PIECES_FRAMEWORK_PACKAGE,
    ]);

    const manifest = readManifest(dir);
    expect(manifest.devDependencies?.[PIECES_FRAMEWORK_PACKAGE]).toBe(PIN);
    expect(manifest.peerDependencies).not.toHaveProperty(
      PIECES_FRAMEWORK_PACKAGE,
    );
  });

  it("leaves the package.json untouched on a second run", async () => {
    const dir = makeProject();
    writePiece(dir, "my-piece");
    await syncFeatureDependencies(detectFeatures(dir), dir);
    const afterFirst = readFileSync(join(dir, "package.json"), "utf-8");
    expect(await syncFeatureDependencies(detectFeatures(dir), dir)).toEqual([]);
    expect(readFileSync(join(dir, "package.json"), "utf-8")).toBe(afterFirst);
  });

  it("refuses without a document-model version to anchor to", async () => {
    const dir = makeProject({ peerDependencies: {}, devDependencies: {} });
    writePiece(dir, "my-piece");
    await expect(
      syncFeatureDependencies(detectFeatures(dir), dir),
    ).rejects.toThrow("Run `ph migrate` first");
  });
});

describe("migrate and the piece feature", () => {
  const NEXT = "6.3.0-dev.1";
  // Empty on purpose: with the workspace-name fallback off, only membership of
  // the managed dev list can move the framework's pin.
  const workspacePackageNames: string[] = [];

  it("moves an existing framework pin to the migrated version", () => {
    const { devDependencies, peerDependencies } = resolveManagedDependencies({
      packageJson: {
        devDependencies: { [PIECES_FRAMEWORK_PACKAGE]: "6.0.0" },
      },
      features: ["piece"],
      fullyQualifiedVersion: NEXT,
      workspacePackageNames,
    });
    expect(devDependencies[PIECES_FRAMEWORK_PACKAGE]).toBe(NEXT);
    expect(peerDependencies).not.toHaveProperty(PIECES_FRAMEWORK_PACKAGE);
  });

  it("adds the framework to a project that has a piece but not the dep", () => {
    const { devDependencies } = resolveManagedDependencies({
      packageJson: {},
      features: ["piece"],
      fullyQualifiedVersion: NEXT,
      workspacePackageNames,
    });
    expect(devDependencies[PIECES_FRAMEWORK_PACKAGE]).toBe(NEXT);
  });

  it("strips a stray peer entry for the framework", () => {
    const { peerDependencies, devDependencies } = resolveManagedDependencies({
      packageJson: {
        peerDependencies: { [PIECES_FRAMEWORK_PACKAGE]: "6.0.0" },
      },
      features: ["piece"],
      fullyQualifiedVersion: NEXT,
      workspacePackageNames,
    });
    expect(peerDependencies).not.toHaveProperty(PIECES_FRAMEWORK_PACKAGE);
    expect(devDependencies[PIECES_FRAMEWORK_PACKAGE]).toBe(NEXT);
  });

  it("leaves the framework alone for a project with no piece", () => {
    const { devDependencies } = resolveManagedDependencies({
      packageJson: {
        devDependencies: { [PIECES_FRAMEWORK_PACKAGE]: "6.0.0" },
      },
      features: [],
      fullyQualifiedVersion: NEXT,
      workspacePackageNames,
    });
    expect(devDependencies[PIECES_FRAMEWORK_PACKAGE]).toBe("6.0.0");
  });
});

describe("migrate and connect-core", () => {
  it("adds connect-core as a peer and dev dependency to a project without it", () => {
    const { peerDependencies, devDependencies } = resolveManagedDependencies({
      packageJson: {
        peerDependencies: { "document-model": "6.0.0" },
        devDependencies: { "@powerhousedao/connect": "6.0.0" },
      },
      features: [],
      fullyQualifiedVersion: "6.3.0-dev.1",
      workspacePackageNames: [],
    });
    expect(peerDependencies["@powerhousedao/connect-core"]).toBe("6.3.0-dev.1");
    expect(devDependencies["@powerhousedao/connect-core"]).toBe("6.3.0-dev.1");
  });
});

function writeCli(dir: string): void {
  mkdirSync(join(dir, "cli"), { recursive: true });
  writeFileSync(join(dir, CLI_ENTRY), "export const cli = {};\n");
}

describe("cli feature", () => {
  // The dev pin every project gets (VERSIONED_DEV_DEPENDENCIES), at a version
  // of its own so the test tells it from the document-model pin.
  const DEV_PIN = "6.2.3-dev.9";

  it("is not detected without a cli/index.ts", () => {
    const dir = makeProject();
    mkdirSync(join(dir, "cli"));
    writeFileSync(join(dir, "cli", "commands.ts"), "export {};\n");
    expect(detectFeatures(dir)).not.toContain("cli");
  });

  it("is detected from a cli/index.ts", () => {
    const dir = makeProject();
    writeCli(dir);
    expect(detectFeatures(dir)).toEqual(["cli"]);
  });

  it("declares clint as a versioned peer", () => {
    expect(FEATURE_DEPENDENCIES.cli).toEqual({
      peerVersioned: [CLINT_PACKAGE],
      peerExternal: {},
      devVersioned: [],
    });
  });

  it("adds clint as a peer at the document-model pin and keeps the dev pin", async () => {
    const dir = makeProject({
      devDependencies: { "document-model": PIN, [CLINT_PACKAGE]: DEV_PIN },
    });
    writeCli(dir);

    expect(await syncFeatureDependencies(detectFeatures(dir), dir)).toEqual([
      CLINT_PACKAGE,
    ]);
    const manifest = readManifest(dir);
    expect(manifest.peerDependencies?.[CLINT_PACKAGE]).toBe(PIN);
    expect(manifest.devDependencies?.[CLINT_PACKAGE]).toBe(DEV_PIN);
  });

  it("leaves the package.json untouched on a second run", async () => {
    const dir = makeProject();
    writeCli(dir);
    await syncFeatureDependencies(detectFeatures(dir), dir);
    const afterFirst = readFileSync(join(dir, "package.json"), "utf-8");
    expect(await syncFeatureDependencies(detectFeatures(dir), dir)).toEqual([]);
    expect(readFileSync(join(dir, "package.json"), "utf-8")).toBe(afterFirst);
  });
});

async function scaffoldSubgraph(dir: string, name: string) {
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { module: "nodenext" } }, null, 2),
  );
  const project = buildTsMorphProject(dir);
  await generateSubgraph(name, project);
  await project.save();
}

describe("subgraph feature", () => {
  it("is not detected from the aggregate subgraphs/index.ts alone", () => {
    const dir = makeProject();
    mkdirSync(join(dir, "subgraphs"));
    writeFileSync(join(dir, "subgraphs", "index.ts"), "export {};\n");
    expect(detectFeatures(dir)).not.toContain("subgraph");
  });

  it("detects an exported class in the package entry without a subdirectory", () => {
    const dir = makeProject();
    mkdirSync(join(dir, "subgraphs"));
    writeFileSync(
      join(dir, "subgraphs", "index.ts"),
      'import { Subgraph as Root } from "@powerhousedao/reactor-api"; export class Search extends Root {}',
    );
    expect(detectFeatures(dir)).toContain("subgraph");
  });

  it("is detected from a scaffolded subgraph", async () => {
    const dir = makeProject();
    await scaffoldSubgraph(dir, "Stock");
    expect(detectFeatures(dir)).toContain("subgraph");
  });

  it("adds reactor-api as a peer and dev dependency at the document-model pin", async () => {
    const dir = makeProject();
    await scaffoldSubgraph(dir, "Stock");

    expect(await syncFeatureDependencies(detectFeatures(dir), dir)).toEqual([
      REACTOR_API_PACKAGE,
    ]);
    const manifest = readManifest(dir);
    expect(manifest.peerDependencies?.[REACTOR_API_PACKAGE]).toBe(PIN);
    expect(manifest.devDependencies?.[REACTOR_API_PACKAGE]).toBe(PIN);
  });

  it("moves a reactor-api in dependencies to a peer and dev pin", async () => {
    const dir = makeProject({
      dependencies: { [REACTOR_API_PACKAGE]: PIN, luxon: "^3.0.0" },
    });
    await scaffoldSubgraph(dir, "Stock");

    expect(await syncFeatureDependencies(detectFeatures(dir), dir)).toEqual([
      REACTOR_API_PACKAGE,
    ]);

    const manifest = readManifest(dir);
    expect(manifest.dependencies).toEqual({ luxon: "^3.0.0" });
    expect(manifest.peerDependencies?.[REACTOR_API_PACKAGE]).toBe(PIN);
    expect(manifest.devDependencies?.[REACTOR_API_PACKAGE]).toBe(PIN);
  });

  it("migrates a reactor-api in dependencies to a peer and dev pin", () => {
    const managed = resolveManagedDependencies({
      packageJson: {
        dependencies: { [REACTOR_API_PACKAGE]: "6.0.0" },
        peerDependencies: { [REACTOR_API_PACKAGE]: "6.0.0" },
      },
      features: ["subgraph"],
      fullyQualifiedVersion: "6.3.0-dev.1",
      workspacePackageNames: [],
    });
    const migrated = migratedPackageJson(
      { dependencies: { [REACTOR_API_PACKAGE]: "6.0.0" } },
      managed,
    );
    expect(migrated.dependencies).toBeUndefined();
    expect(migrated.peerDependencies?.[REACTOR_API_PACKAGE]).toBe(
      "6.3.0-dev.1",
    );
    expect(migrated.devDependencies?.[REACTOR_API_PACKAGE]).toBe("6.3.0-dev.1");
  });

  it("moves reactor-api to the migrated version", () => {
    const { peerDependencies, devDependencies } = resolveManagedDependencies({
      packageJson: {
        peerDependencies: { [REACTOR_API_PACKAGE]: "6.0.0" },
        devDependencies: { [REACTOR_API_PACKAGE]: "6.0.0" },
      },
      features: ["subgraph"],
      fullyQualifiedVersion: "6.3.0-dev.1",
      workspacePackageNames: [],
    });
    expect(peerDependencies[REACTOR_API_PACKAGE]).toBe("6.3.0-dev.1");
    expect(devDependencies[REACTOR_API_PACKAGE]).toBe("6.3.0-dev.1");
  });
});

async function scaffoldProcessor(
  dir: string,
  processorType: "analytics" | "relationalDb",
) {
  writeFileSync(
    join(dir, "tsconfig.json"),
    JSON.stringify({ compilerOptions: { module: "nodenext" } }, null, 2),
  );
  const project = buildTsMorphProject(dir);
  await generateProcessor(
    {
      processorName: "Stock Indexer",
      processorType,
      processorApps: ["switchboard"],
      documentTypes: ["acme/stock-item"],
    },
    project,
  );
  await project.save();
}

describe("relational db processor feature", () => {
  it("is detected from a scaffolded relational db processor only", async () => {
    const relational = makeProject();
    await scaffoldProcessor(relational, "relationalDb");
    const analytics = makeProject();
    await scaffoldProcessor(analytics, "analytics");

    expect(detectFeatures(relational)).toEqual(["relationalDbProcessor"]);
    expect(detectFeatures(analytics)).toEqual(["analyticsProcessor"]);
  });

  it("adds kysely as a peer and a pinned dev dependency", async () => {
    const dir = makeProject();
    await scaffoldProcessor(dir, "relationalDb");

    expect(await syncFeatureDependencies(detectFeatures(dir), dir)).toEqual([
      KYSELY_PACKAGE,
    ]);
    const manifest = readManifest(dir);
    expect(manifest.peerDependencies?.[KYSELY_PACKAGE]).toBe("^0.28");
    expect(manifest.devDependencies?.[KYSELY_PACKAGE]).toBe("0.28.16");
  });
});

describe("agent feature", () => {
  const MASTRA_PEERS = [
    MASTRA_CORE_PACKAGE,
    MASTRA_MEMORY_PACKAGE,
    MASTRA_LIBSQL_PACKAGE,
    MASTRA_MCP_PACKAGE,
  ];

  it("is detected from an agents/<name>.agent.ts, not from agents/agent.ts", () => {
    const dir = makeProject();
    expect(detectFeatures(dir)).not.toContain("agent");
    mkdirSync(join(dir, AGENTS_DIR));
    writeFileSync(join(dir, AGENTS_DIR, "agent.ts"), "export {};\n");
    writeFileSync(join(dir, AGENTS_DIR, "index.ts"), "export {};\n");
    expect(detectFeatures(dir)).not.toContain("agent");
    writeFileSync(
      join(dir, AGENTS_DIR, `main${AGENT_FACTORY_SUFFIX}`),
      "export {};\n",
    );
    expect(detectFeatures(dir)).toEqual(["agent"]);
  });

  it("declares the Mastra peers external, at the catalog's pins", () => {
    const spec = FEATURE_DEPENDENCIES.agent;
    expect(spec.peerVersioned).toEqual([]);
    expect(spec.devVersioned).toEqual([]);
    expect(Object.keys(spec.peerExternal).sort()).toEqual(
      [...MASTRA_PEERS].sort(),
    );
    for (const { peer, dev } of Object.values(spec.peerExternal)) {
      expect(dev).toMatch(/^\d+\.\d+\.\d+$/);
      expect(peer).toBe(`^${dev}`);
    }
  });

  it("adds the Mastra peers as peer ranges and pinned dev dependencies", async () => {
    const dir = makeProject();
    mkdirSync(join(dir, AGENTS_DIR));
    writeFileSync(
      join(dir, AGENTS_DIR, `main${AGENT_FACTORY_SUFFIX}`),
      "export {};\n",
    );

    expect(
      (await syncFeatureDependencies(detectFeatures(dir), dir)).sort(),
    ).toEqual([...MASTRA_PEERS].sort());
    const manifest = readManifest(dir);
    for (const pkg of MASTRA_PEERS) {
      const { peer, dev } =
        FEATURE_DEPENDENCIES.agent.peerExternal[
          pkg as keyof typeof FEATURE_DEPENDENCIES.agent.peerExternal
        ];
      expect(manifest.peerDependencies?.[pkg]).toBe(peer);
      expect(manifest.devDependencies?.[pkg]).toBe(dev);
    }
    expect(manifest.dependencies).toBeUndefined();
  });
});

// A project `ph use-local` linked to a monorepo: every Powerhouse peer is "*"
// and every dev pin a `link:` into the monorepo.
describe("syncFeatureDependencies in a use-local project", () => {
  function makeMonorepo(parent: string): string {
    const root = join(parent, "monorepo");
    for (const [dir, name] of [
      ["packages/document-model", "document-model"],
      ["packages/reactor-api", REACTOR_API_PACKAGE],
      ["packages/analytics-engine/core", ANALYTICS_ENGINE_CORE_PACKAGE],
      ["packages/pieces-framework", PIECES_FRAMEWORK_PACKAGE],
    ]) {
      mkdirSync(join(root, dir), { recursive: true });
      writeFileSync(join(root, dir, "package.json"), JSON.stringify({ name }));
    }
    return root;
  }

  function makeLinkedProject(
    documentModel: { peer?: string; dev: (root: string) => string },
    overrides: Record<string, unknown> = {},
  ) {
    const parent = mkdtempSync(join(tmpdir(), "ph-features-linked-"));
    created.push(parent);
    const root = makeMonorepo(parent);
    const dir = join(parent, "project");
    mkdirSync(dir);
    writeFileSync(
      join(dir, "package.json"),
      JSON.stringify(
        {
          name: "test-project",
          version: "1.0.0",
          ...(documentModel.peer === undefined
            ? {}
            : { peerDependencies: { "document-model": documentModel.peer } }),
          devDependencies: { "document-model": documentModel.dev(root) },
          ...overrides,
        },
        null,
        2,
      ),
    );
    return { dir, root };
  }

  const absoluteLink = (root: string) =>
    `link:${join(root, "packages/document-model")}`;

  it("links a new subgraph peer into the same monorepo", async () => {
    const { dir, root } = makeLinkedProject({ peer: "*", dev: absoluteLink });
    await scaffoldSubgraph(dir, "Stock");

    expect(await syncFeatureDependencies(detectFeatures(dir), dir)).toEqual([
      REACTOR_API_PACKAGE,
    ]);
    const manifest = readManifest(dir);
    expect(manifest.peerDependencies?.[REACTOR_API_PACKAGE]).toBe("*");
    expect(manifest.devDependencies?.[REACTOR_API_PACKAGE]).toBe(
      `link:${join(root, "packages/reactor-api")}`,
    );
  });

  it("links analytics-engine-core to its nested directory", async () => {
    const { dir, root } = makeLinkedProject({ peer: "*", dev: absoluteLink });
    await scaffoldProcessor(dir, "analytics");

    await syncFeatureDependencies(detectFeatures(dir), dir);
    const manifest = readManifest(dir);
    expect(manifest.peerDependencies?.[ANALYTICS_ENGINE_CORE_PACKAGE]).toBe(
      "*",
    );
    expect(manifest.devDependencies?.[ANALYTICS_ENGINE_CORE_PACKAGE]).toBe(
      `link:${join(root, "packages/analytics-engine/core")}`,
    );
  });

  it("keeps a relative link relative to the project", async () => {
    const { dir } = makeLinkedProject({
      peer: "*",
      dev: () => `link:${join("..", "monorepo", "packages/document-model")}`,
    });
    await scaffoldSubgraph(dir, "Stock");

    await syncFeatureDependencies(detectFeatures(dir), dir);
    expect(readManifest(dir).devDependencies?.[REACTOR_API_PACKAGE]).toBe(
      `link:${join("..", "monorepo", "packages/reactor-api")}`,
    );
  });

  it("links a dev-only package without adding a peer", async () => {
    const { dir, root } = makeLinkedProject({ peer: "*", dev: absoluteLink });
    writePiece(dir, "my-piece");

    await syncFeatureDependencies(detectFeatures(dir), dir);
    const manifest = readManifest(dir);
    expect(manifest.devDependencies?.[PIECES_FRAMEWORK_PACKAGE]).toBe(
      `link:${join(root, "packages/pieces-framework")}`,
    );
    expect(manifest.peerDependencies).not.toHaveProperty(
      PIECES_FRAMEWORK_PACKAGE,
    );
  });

  it("leaves a third-party peer at its published range", async () => {
    const { dir } = makeLinkedProject({ peer: "*", dev: absoluteLink });
    await scaffoldProcessor(dir, "relationalDb");

    await syncFeatureDependencies(detectFeatures(dir), dir);
    const manifest = readManifest(dir);
    expect(manifest.peerDependencies?.[KYSELY_PACKAGE]).toBe("^0.28");
    expect(manifest.devDependencies?.[KYSELY_PACKAGE]).toBe("0.28.16");
  });

  it("moves a linked runtime dependency to a peer and a dev link", async () => {
    const { dir, root } = makeLinkedProject(
      { peer: "*", dev: absoluteLink },
      { dependencies: { [REACTOR_API_PACKAGE]: "link:/elsewhere" } },
    );
    await scaffoldSubgraph(dir, "Stock");

    await syncFeatureDependencies(detectFeatures(dir), dir);
    const manifest = readManifest(dir);
    expect(manifest.dependencies).toBeUndefined();
    expect(manifest.peerDependencies?.[REACTOR_API_PACKAGE]).toBe("*");
    expect(manifest.devDependencies?.[REACTOR_API_PACKAGE]).toBe(
      `link:${join(root, "packages/reactor-api")}`,
    );
  });

  it("keeps document-model's peer range when only its dev pin is linked", async () => {
    const { dir, root } = makeLinkedProject({
      peer: "^6.3.0-dev.1",
      dev: absoluteLink,
    });
    await scaffoldSubgraph(dir, "Stock");

    await syncFeatureDependencies(detectFeatures(dir), dir);
    const manifest = readManifest(dir);
    expect(manifest.peerDependencies?.[REACTOR_API_PACKAGE]).toBe(
      "^6.3.0-dev.1",
    );
    expect(manifest.devDependencies?.[REACTOR_API_PACKAGE]).toBe(
      `link:${join(root, "packages/reactor-api")}`,
    );
  });

  it("never writes a link as a peer", async () => {
    const { dir } = makeLinkedProject({ dev: absoluteLink });
    await scaffoldSubgraph(dir, "Stock");

    await syncFeatureDependencies(detectFeatures(dir), dir);
    expect(readManifest(dir).peerDependencies?.[REACTOR_API_PACKAGE]).toBe("*");
  });

  it.each(["dependencies", "optionalDependencies"])(
    "finds a link kept in %s",
    async (field) => {
      const { dir, root } = makeLinkedProject(
        { peer: "*", dev: absoluteLink },
        { devDependencies: {} },
      );
      writeFileSync(
        join(dir, "package.json"),
        JSON.stringify({
          ...readManifest(dir),
          [field]: { "document-model": absoluteLink(root) },
        }),
      );
      await scaffoldSubgraph(dir, "Stock");

      await syncFeatureDependencies(detectFeatures(dir), dir);
      expect(readManifest(dir).devDependencies?.[REACTOR_API_PACKAGE]).toBe(
        `link:${join(root, "packages/reactor-api")}`,
      );
    },
  );

  it("does not copy a linked document-model peer", async () => {
    const { dir } = makeLinkedProject({
      peer: `link:${join(tmpdir(), "anywhere")}`,
      dev: absoluteLink,
    });
    await scaffoldSubgraph(dir, "Stock");

    await syncFeatureDependencies(detectFeatures(dir), dir);
    expect(readManifest(dir).peerDependencies?.[REACTOR_API_PACKAGE]).toBe("*");
  });

  it("keeps the version anchor when the linked monorepo is gone", async () => {
    const gone = join(tmpdir(), "ph-features-missing-monorepo");
    const { dir } = makeLinkedProject({
      peer: "*",
      dev: () => `link:${join(gone, "packages/document-model")}`,
    });
    await scaffoldSubgraph(dir, "Stock");

    await syncFeatureDependencies(detectFeatures(dir), dir);
    const manifest = readManifest(dir);
    expect(manifest.peerDependencies?.[REACTOR_API_PACKAGE]).toBe("*");
    expect(manifest.devDependencies?.[REACTOR_API_PACKAGE]).toBe("*");
  });

  it("keeps the version anchor for a package the monorepo lacks", async () => {
    const { dir, root } = makeLinkedProject({
      peer: "^6.3.0",
      dev: absoluteLink,
    });
    rmSync(join(root, "packages/reactor-api"), { recursive: true });
    await scaffoldSubgraph(dir, "Stock");

    await syncFeatureDependencies(detectFeatures(dir), dir);
    const manifest = readManifest(dir);
    expect(manifest.peerDependencies?.[REACTOR_API_PACKAGE]).toBe("^6.3.0");
    expect(manifest.devDependencies?.[REACTOR_API_PACKAGE]).toBe("^6.3.0");
  });

  it("leaves the package.json untouched on a second run", async () => {
    const { dir } = makeLinkedProject({ peer: "*", dev: absoluteLink });
    await scaffoldSubgraph(dir, "Stock");
    await scaffoldProcessor(dir, "analytics");
    await syncFeatureDependencies(detectFeatures(dir), dir);
    const afterFirst = readFileSync(join(dir, "package.json"), "utf-8");

    expect(await syncFeatureDependencies(detectFeatures(dir), dir)).toEqual([]);
    expect(readFileSync(join(dir, "package.json"), "utf-8")).toBe(afterFirst);
  });
});

describe("syncFeatureDependencies with non-registry specs", () => {
  it("copies a workspace: pin as before", async () => {
    const dir = makeProject({
      peerDependencies: { "document-model": "workspace:*" },
      devDependencies: { "document-model": "workspace:*" },
    });
    await scaffoldSubgraph(dir, "Stock");

    await syncFeatureDependencies(detectFeatures(dir), dir);
    const manifest = readManifest(dir);
    expect(manifest.peerDependencies?.[REACTOR_API_PACKAGE]).toBe(
      "workspace:*",
    );
    expect(manifest.devDependencies?.[REACTOR_API_PACKAGE]).toBe("workspace:*");
  });

  it("uses the peer range over a file: dev pin as before", async () => {
    const dir = makeProject({
      devDependencies: { "document-model": "file:../document-model" },
    });
    await scaffoldSubgraph(dir, "Stock");

    await syncFeatureDependencies(detectFeatures(dir), dir);
    const manifest = readManifest(dir);
    expect(manifest.peerDependencies?.[REACTOR_API_PACKAGE]).toBe(PIN);
    expect(manifest.devDependencies?.[REACTOR_API_PACKAGE]).toBe(PIN);
  });
});
