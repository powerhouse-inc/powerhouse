import { REACTOR_API_PACKAGE } from "@powerhousedao/shared/clis";
import { existsSync, mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Project } from "ts-morph";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import {
  generateAllSubgraphs,
  generateSubgraph,
  generateSubgraphDir,
  migrate,
} from "../../src/codegen/index.js";
import { createOrUpdateManifest } from "../../src/file-builders/manifest.js";
import { registerProjectModules } from "../../src/codegen/document-model-generation.js";
import { registerAllSubgraphs } from "../../src/codegen/subgraph-generation.js";
import { subgraphDirStyle } from "../../src/utils/index.mjs";
import {
  createPackage,
  inProject,
  readJson,
  removePackage,
  tree,
  writeLegacySubgraph,
} from "./package.js";

/** Every `Subgraph` class directory of the fixture; `shared` holds their base. */
const CLASS_DIRS = ["invoices", "renamed-orders", "reports", "shared"];

const dirs: string[] = [];
beforeAll(() => {
  // Defined at build time by tsdown; migrate maps over it.
  Object.assign(globalThis, { WORKSPACE_PACKAGES: [] });
});
afterEach(() => {
  for (const dir of dirs.splice(0)) removePackage(dir);
});

function write(dir: string, path: string, text: string) {
  mkdirSync(join(dir, path, ".."), { recursive: true });
  writeFileSync(join(dir, path), text);
}

/**
 * `Subgraph` classes in `invoices`, in `orders`, whose directory was renamed,
 * and in `reports`, whose `Subgraph` comes through a shared base file; `legacy`
 * adds a legacy `ledger`.
 */
async function subgraphProject({ legacy = false } = {}) {
  const dir = await createPackage();
  dirs.push(dir);
  await inProject(dir, async (project) => {
    await generateSubgraph("invoices", project);
    await generateSubgraph("orders", project);
  });
  renameSync(
    join(dir, "subgraphs/orders"),
    join(dir, "subgraphs/renamed-orders"),
  );
  write(
    dir,
    "subgraphs/shared/base.ts",
    `import { Subgraph } from "${REACTOR_API_PACKAGE}";\n\nexport abstract class AppSubgraph extends Subgraph {}\n`,
  );
  write(
    dir,
    "subgraphs/reports/index.ts",
    [
      `import { type SchemaBuilder } from "${REACTOR_API_PACKAGE}";`,
      'import { ph } from "document-model";',
      'import { AppSubgraph } from "../shared/base.js";',
      "",
      "export class ReportsSubgraph extends AppSubgraph {",
      '  static override readonly subgraphName = "reports";',
      "",
      "  static override getSchema(schema: SchemaBuilder<ReportsSubgraph>) {",
      "    return [",
      '      schema.query("reportCount", {',
      "        type: ph.Int({ required: true }),",
      "        resolve: () => 0,",
      "      }),",
      "    ];",
      "  }",
      "}",
      "",
    ].join("\n"),
  );
  if (legacy) writeLegacySubgraph(dir, "ledger");
  return { dir, before: tree(dir) };
}

const filesUnder = (files: Record<string, string>, subgraphDir: string) =>
  Object.fromEntries(
    Object.entries(files).filter(([path]) =>
      path.startsWith(`subgraphs/${subgraphDir}/`),
    ),
  );

function expectClassDirsUntouched(dir: string, before: Record<string, string>) {
  const after = tree(dir);
  for (const subgraphDir of CLASS_DIRS) {
    expect(filesUnder(after, subgraphDir)).toEqual(
      filesUnder(before, subgraphDir),
    );
    for (const [path, text] of Object.entries(filesUnder(after, subgraphDir))) {
      expect(text, path).not.toMatch(/\bgql\s*`/);
      expect(path).not.toMatch(/\/(lib|resolvers)\.ts$/);
    }
  }
  // The renamed directory keeps its path; its old one is not recreated.
  expect(existsSync(join(dir, "subgraphs/orders"))).toBe(false);
}

function expectRegistered(dir: string, legacy: readonly string[] = []) {
  const barrel = tree(dir)["subgraphs/index.ts"];
  for (const line of [
    'export * as InvoicesSubgraph from "./invoices/index.js";',
    // An existing line is never rewritten, as on main: renaming a directory
    // leaves its barrel line for the author to edit.
    'export * as OrdersSubgraph from "./orders/index.js";',
    'export * as ReportsSubgraph from "./reports/index.js";',
  ]) {
    expect(barrel).toContain(line);
  }
  expect(barrel).not.toContain("./renamed-orders/index.js");
  const ids = (
    readJson(dir, "powerhouse.manifest.json").subgraphs as { id: string }[]
  )
    .map(({ id }) => id)
    .sort();
  expect(ids).toEqual(["invoices", ...legacy, "orders", "reports"]);
}

type Route = {
  route: string;
  run: (project: Project) => Promise<unknown>;
};

const routes: Route[] = [
  {
    route: "ph generate subgraph --all",
    run: async (project) =>
      expect(await generateAllSubgraphs(project)).toEqual({
        subgraphNames: ["invoices", "orders", "reports"],
        unreadableDirs: [],
      }),
  },
  { route: "ph migrate", run: registerProjectModules },
  {
    route: "ph generate subgraph --dir, for every directory",
    run: async (project) => {
      const names = [];
      for (const dirName of ["invoices", "renamed-orders", "reports"])
        names.push((await generateSubgraphDir(dirName, project)).subgraphName);
      expect(names).toEqual(["invoices", "orders", "reports"]);
    },
  },
  {
    route: "ph generate subgraph --name on existing subgraphs",
    run: async (project) => {
      for (const name of ["invoices", "orders", "reports"])
        await generateSubgraph(name, project);
    },
  },
];

describe("a project with subgraphs", () => {
  it.each(routes)(
    "$route registers each directory and changes no source",
    async ({ run }) => {
      const { dir, before } = await subgraphProject();
      await inProject(dir, run);
      expectClassDirsUntouched(dir, before);
      expectRegistered(dir);
    },
  );

  it("ph migrate also registers a legacy subgraph and leaves its source as it is", async () => {
    const { dir, before } = await subgraphProject({ legacy: true });
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      await migrate("6.2.3-dev.73", dir, { skipInstall: true });
    } finally {
      warn.mockRestore();
    }
    expectClassDirsUntouched(dir, before);
    expect(filesUnder(tree(dir), "ledger")).toEqual(
      filesUnder(before, "ledger"),
    );
    expect(tree(dir)["subgraphs/index.ts"]).toContain(
      'export * as LedgerSubgraph from "./ledger/index.js";',
    );
    expectRegistered(dir, ["ledger"]);
  });

  it("--all drops the manifest entry of a subgraph whose directory is gone", async () => {
    const { dir } = await subgraphProject();
    await createOrUpdateManifest(
      { subgraphs: [{ id: "gone", name: "gone" }] },
      dir,
    );
    await inProject(dir, (project) => generateAllSubgraphs(project));
    expectRegistered(dir);
  });

  it.each<{ directory: string; files: Record<string, string> }>([
    {
      directory:
        "a helper folder that re-exports a legacy subgraph from elsewhere",
      files: {
        "lib/shared.ts": `import { BaseSubgraph } from "${REACTOR_API_PACKAGE}";\nexport class SharedSubgraph extends BaseSubgraph {\n  name = "shared";\n}\n`,
        "subgraphs/shared/index.ts":
          'export { SharedSubgraph } from "../../lib/shared.js";\n',
      },
    },
    {
      directory: "a folder without a Subgraph class",
      files: { "subgraphs/shared/index.ts": "export const helper = 1;\n" },
    },
  ])("--name and --dir do not call $directory legacy", async ({ files }) => {
    const { dir } = await subgraphProject();
    for (const [path, text] of Object.entries(files)) write(dir, path, text);
    const before = tree(dir);
    await expect(
      inProject(dir, (project) => generateSubgraph("shared", project)),
    ).rejects.toThrow(
      "subgraphs/shared/index.ts exists but declares no class that extends Subgraph",
    );
    expect(tree(dir)).toEqual(before);
    await expect(
      inProject(dir, (project) => generateSubgraphDir("shared", project)),
    ).resolves.toHaveProperty("style", "legacy");
  });

  it("skips a Subgraph class directory it cannot read, with nothing written", async () => {
    const { dir } = await subgraphProject();
    const unreadable = `import { Subgraph } from "${REACTOR_API_PACKAGE}";\n\nconst name = "broken";\nexport class BrokenSubgraph extends Subgraph {\n  static override readonly subgraphName = name;\n}\n`;
    write(dir, "subgraphs/broken/index.ts", unreadable);
    const result = await inProject(dir, (project) =>
      generateAllSubgraphs(project),
    );
    expect(result.unreadableDirs).toEqual(["broken"]);
    expect(filesUnder(tree(dir), "broken")).toEqual({
      "subgraphs/broken/index.ts": unreadable,
    });
    await expect(
      inProject(dir, (project) => generateSubgraph("broken", project)),
    ).rejects.toThrow(
      "subgraphs/broken declares a class that extends Subgraph but none with a string literal `static subgraphName`",
    );
    expect(filesUnder(tree(dir), "broken")).toEqual({
      "subgraphs/broken/index.ts": unreadable,
    });
  });
});

describe("Subgraph classes the classifier must still see", () => {
  it("an anonymous default class: regeneration writes no SDL file and does not throw", async () => {
    const index = `import { Subgraph } from "${REACTOR_API_PACKAGE}";\nexport default class extends Subgraph {\n  static override readonly subgraphName = "items";\n}\n`;
    const dir = await createPackage();
    dirs.push(dir);
    write(dir, "subgraphs/items/index.ts", index);
    await inProject(dir, (project) => generateSubgraph("items", project));
    await inProject(dir, (project) => generateAllSubgraphs(project));
    expect(Object.keys(filesUnder(tree(dir), "items")).sort()).toEqual([
      "subgraphs/items/index.ts",
    ]);
    expect(tree(dir)["subgraphs/items/index.ts"]).toBe(index);
  });

  it("a class re-exported from another file: regeneration writes no SDL file and the barrel lists it", async () => {
    const index = 'export { ItemsSubgraph } from "./items.js";\n';
    const items = `import { Subgraph } from "${REACTOR_API_PACKAGE}";\nexport class ItemsSubgraph extends Subgraph {\n  static override readonly subgraphName = "items";\n}\n`;
    const dir = await createPackage();
    dirs.push(dir);
    write(dir, "subgraphs/items/index.ts", index);
    write(dir, "subgraphs/items/items.ts", items);
    await inProject(dir, (project) => generateSubgraph("items", project));
    await inProject(dir, (project) => generateAllSubgraphs(project));
    expect(filesUnder(tree(dir), "items")).toEqual({
      "subgraphs/items/index.ts": index,
      "subgraphs/items/items.ts": items,
    });
    expect(tree(dir)["subgraphs/index.ts"]).toContain(
      'export * as ItemsSubgraph from "./items/index.js";',
    );
  });

  it("a class in a subfolder re-exported by index.ts: the barrel names the top-level directory", async () => {
    const index = 'export { ItemsSubgraph } from "./src/items.js";\n';
    const items = `import { Subgraph } from "${REACTOR_API_PACKAGE}";\nexport class ItemsSubgraph extends Subgraph {\n  static override readonly subgraphName = "items";\n}\n`;
    const dir = await createPackage();
    dirs.push(dir);
    write(dir, "subgraphs/items/index.ts", index);
    write(dir, "subgraphs/items/src/items.ts", items);
    await inProject(dir, (project) => generateSubgraph("items", project));
    await inProject(dir, (project) => generateAllSubgraphs(project));
    expect(filesUnder(tree(dir), "items")).toEqual({
      "subgraphs/items/index.ts": index,
      "subgraphs/items/src/items.ts": items,
    });
    expect(tree(dir)["subgraphs/index.ts"]).toBe(
      'export * as ItemsSubgraph from "./items/index.js";\n',
    );
  });
});

describe("legacy behavior next to Subgraph classes", () => {
  const schemaFirstIndex = `import { BaseSubgraph } from "${REACTOR_API_PACKAGE}";\nimport { cents } from "../shared/money.js";\n\nexport class SdlSubgraph extends BaseSubgraph {\n  name = "sdl";\n  rate = cents(1);\n}\n`;

  it("registers a BaseSubgraph that imports a helper from a module holding an unnamed Subgraph base", async () => {
    const dir = await createPackage();
    dirs.push(dir);
    write(
      dir,
      "subgraphs/shared/money.ts",
      `import { Subgraph } from "${REACTOR_API_PACKAGE}";\nexport const cents = (n: number) => n * 100;\nexport abstract class ShopBase extends Subgraph {}\n`,
    );
    write(dir, "subgraphs/sdl/index.ts", schemaFirstIndex);
    expect(subgraphDirStyle(join(dir, "subgraphs"), "sdl")).toBe("legacy");
    const result = await inProject(dir, registerAllSubgraphs);
    expect(result).toEqual({ subgraphNames: ["sdl"], unreadableDirs: [] });
    expect(filesUnder(tree(dir), "sdl")).toEqual({
      "subgraphs/sdl/index.ts": schemaFirstIndex,
    });
    expect(tree(dir)["subgraphs/index.ts"]).toBe(
      'export * as SdlSubgraph from "./sdl/index.js";\n',
    );
  });

  it("keeps a hand-written barrel line byte for byte", async () => {
    const dir = await createPackage();
    dirs.push(dir);
    await inProject(dir, (project) => generateSubgraph("foo", project));
    const handWritten = 'export * as FooSubgraph from "./foo";\n';
    write(dir, "subgraphs/index.ts", handWritten);
    await inProject(dir, (project) => generateSubgraph("bar", project));
    expect(tree(dir)["subgraphs/index.ts"]).toBe(
      `export * as BarSubgraph from "./bar/index.js";\n${handWritten}`,
    );
    await inProject(dir, (project) => generateAllSubgraphs(project));
    expect(tree(dir)["subgraphs/index.ts"]).toBe(
      `export * as BarSubgraph from "./bar/index.js";\n${handWritten}`,
    );
  });
});
