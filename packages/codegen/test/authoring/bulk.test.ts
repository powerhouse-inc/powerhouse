import { migrate } from "../../src/codegen/migrate.js";
import { SCAFFOLDED_CONNECT_INSTANCE } from "../../src/codegen/migrate-powerhouse-config.js";
import { mkdirSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  generateAllDocumentModels as generatePublicModels,
  modelGeneration,
} from "../../src/codegen/index.js";
import { registerProjectModules } from "../../src/codegen/document-model-generation.js";
import { createOrUpdateManifest } from "../../src/file-builders/manifest.js";
import {
  documentModelsIndexTemplate,
  documentModelsTemplate,
  upgradeManifestsTemplate,
} from "../../src/templates/index.mjs";
import { buildTsMorphProject, formatSafe } from "../../src/utils/index.mjs";
import {
  addTodoListVersion2,
  createPackage,
  inProject,
  read,
  readJson,
  removePackage,
  todo,
  tree,
  writeConfig,
  scaffoldDocumentModelFiles,
  writeLegacyEditor,
  writeLegacyModel,
} from "./package.js";

const AGGREGATES = [
  ["document-models/index.ts", documentModelsIndexTemplate],
  ["document-models/document-models.ts", documentModelsTemplate],
  ["document-models/upgrade-manifests.ts", upgradeManifestsTemplate],
] as const;

const packages: string[] = [];
let dir: string;

async function newPackage() {
  const created = await createPackage();
  packages.push(created);
  return created;
}

afterEach(() => {
  for (const created of packages.splice(0)) removePackage(created);
});

const generation = () => modelGeneration;

const aggregates = () => AGGREGATES.map(([path]) => read(dir, path));
const manifest = () => readJson(dir, "powerhouse.manifest.json");

describe("ph migrate's registration in a package with both kinds of models", () => {
  let generated: string[];

  beforeEach(async () => {
    dir = await newPackage();
    await writeLegacyModel(dir, "subgraph-module");
    writeLegacyEditor(dir, "subgraph-editor", "powerhouse/subgraph");
    await scaffoldDocumentModelFiles(todo, buildTsMorphProject(dir));
    await inProject(dir, (project) =>
      generation().generateEditor(
        { editorName: "Todo Editor", documentTypes: ["acme/todo-list"] },
        project,
      ),
    );
    generated = aggregates();
  });

  it("rebuilds the aggregates and the manifest from both kinds", async () => {
    for (const [path, template] of AGGREGATES) {
      writeFileSync(join(dir, path), await formatSafe(template));
    }
    writeFileSync(
      join(dir, "powerhouse.manifest.json"),
      `${JSON.stringify({ ...manifest(), documentModels: [], editors: [] }, null, 2)}\n`,
    );

    await inProject(dir, registerProjectModules);

    expect(aggregates()).toStrictEqual(generated);
    expect(manifest().documentModels).toStrictEqual([
      { id: "powerhouse/subgraph", name: "Subgraph Module" },
      { id: "acme/todo-list", name: "Todo List" },
    ]);
    expect(
      (manifest().editors as { id: string }[]).map(({ id }) => id),
    ).toEqual(expect.arrayContaining(["subgraph-editor", "todo-editor"]));
  });

  it("rewrites the codeFirstSource alias of a 6.3 dev release", async () => {
    for (const [path] of AGGREGATES) {
      const text = read(dir, path);
      expect(text).toContain("modelSource0");
      writeFileSync(
        join(dir, path),
        text.replaceAll("modelSource", "codeFirstSource"),
      );
    }

    await inProject(dir, registerProjectModules);

    expect(aggregates()).toStrictEqual(generated);
  });

  it("refuses malformed config before migration writes any file", async () => {
    Object.assign(globalThis, { WORKSPACE_PACKAGES: [] });
    writeFileSync(join(dir, "powerhouse.config.json"), "{ broken");
    const before = tree(dir);
    await expect(
      migrate("6.2.3-dev.90", dir, { skipInstall: true }),
    ).rejects.toThrow(/powerhouse\.config\.json.*Fix its JSON/);
    expect(tree(dir)).toEqual(before);
  });

  it("keeps both models and the defineDocumentModel model's editor during migration", async () => {
    Object.assign(globalThis, { WORKSPACE_PACKAGES: [] });
    writeConfig(dir, { connect: { instance: SCAFFOLDED_CONNECT_INSTANCE } });
    await migrate("6.2.3-dev.90", dir, { skipInstall: true });
    expect(readJson(dir, "powerhouse.config.json")).toHaveProperty(
      "connect",
      {},
    );
    expect(read(dir, "document-models/document-models.ts")).toContain(
      "SubgraphModuleV1",
    );
    expect(read(dir, "document-models/document-models.ts")).toContain(
      "modelSource0.TodoList",
    );
    expect(read(dir, "editors/todo-editor/module.ts")).toContain(
      'from "../../document-models/todo-list/index.js";',
    );
    expect(
      readJson(dir, "powerhouse.manifest.json").documentModels,
    ).toContainEqual({ id: todo.documentType, name: "Todo List" });
  });

  it("removes entries nothing in the package declares", async () => {
    await createOrUpdateManifest(
      {
        documentModels: [{ id: "acme/gone", name: "Gone" }],
        editors: [{ id: "gone-editor", name: "Gone", documentTypes: [] }],
      },
      dir,
    );
    await inProject(dir, registerProjectModules);
    expect(manifest().documentModels).toStrictEqual([
      { id: "powerhouse/subgraph", name: "Subgraph Module" },
      { id: "acme/todo-list", name: "Todo List" },
    ]);
    expect(
      (manifest().editors as { id: string }[]).map(({ id }) => id),
    ).toEqual(["todo-editor", "subgraph-editor"]);
  });

  it("fails before writing anything when a model source cannot be loaded", async () => {
    const before = tree(dir);
    writeFileSync(
      join(dir, "document-models/todo-list/v1/modules/items.ts"),
      "export const broken = ;\n",
    );
    await expect(inProject(dir, registerProjectModules)).rejects.toThrow(
      "PH-IMPORT-FAILED",
    );
    const after = tree(dir);
    delete after["document-models/todo-list/v1/modules/items.ts"];
    delete before["document-models/todo-list/v1/modules/items.ts"];
    expect(after).toStrictEqual(before);
  });
});

describe("bulk generation of defineDocumentModel models", () => {
  beforeEach(async () => {
    dir = await newPackage();
    await scaffoldDocumentModelFiles(todo, buildTsMorphProject(dir));
  });

  it("answers the same models through the public bulk entry point", async () => {
    const barrels = aggregates();
    expect(
      await inProject(dir, (project) => generatePublicModels(project)),
    ).toEqual({
      documentModels: [{ id: "acme/todo-list", name: "Todo List" }],
      unreadableDirs: [],
    });
    expect(aggregates()).toStrictEqual(barrels);
  });

  it.each([
    {
      holding: "nothing",
      prepare: () => mkdirSync(join(dir, "document-models/broken")),
    },
    {
      holding: "an entry that exports no model",
      prepare: () => {
        mkdirSync(join(dir, "document-models/broken"));
        writeFileSync(
          join(dir, "document-models/broken/index.ts"),
          "export const helper = 1;\n",
        );
      },
    },
  ])(
    "keeps every model entry when a model directory holds $holding",
    async ({ prepare }) => {
      prepare();
      await createOrUpdateManifest(
        { documentModels: [{ id: "acme/stale", name: "Stale" }] },
        dir,
      );
      const registered = manifest().documentModels;
      const result = await inProject(dir, (project) =>
        generation().generateAllDocumentModels(project),
      );
      expect(result.unreadableDirs).toStrictEqual(["broken"]);
      expect(manifest().documentModels).toStrictEqual(registered);
    },
  );

  it.each(["all", "zzz"])(
    "prunes stale entries when model directory %s re-exports the defineDocumentModel model",
    async (alias) => {
      mkdirSync(join(dir, "document-models", alias));
      writeFileSync(
        join(dir, "document-models", alias, "index.ts"),
        'export * from "../todo-list/index.js";\n',
      );
      await createOrUpdateManifest(
        { documentModels: [{ id: "acme/stale", name: "Stale" }] },
        dir,
      );
      const result = await inProject(dir, (project) =>
        generation().generateAllDocumentModels(project),
      );
      expect(result.unreadableDirs).toStrictEqual([]);
      expect(manifest().documentModels).toStrictEqual([
        { id: "acme/todo-list", name: "Todo List" },
      ]);
    },
  );

  it("lists a model with two versions once and exports both versions", async () => {
    addTodoListVersion2(dir);
    const result = await inProject(dir, (project) =>
      generation().generateAllDocumentModels(project),
    );
    expect(result.documentModels).toStrictEqual([
      { id: "acme/todo-list", name: "Todo List" },
    ]);
    expect(read(dir, "document-models/index.ts")).toContain(
      "export const TodoListV2 = modelSource0.TodoList;\nexport const TodoListV1 = modelSource0.TodoListV1;",
    );
    expect(read(dir, "document-models/document-models.ts")).toContain(
      "modelSource0.TodoList,\n  modelSource0.TodoListV1,",
    );
  });
});

describe("ph migrate's registration with a model source outside document-models", () => {
  it("keeps every field of the manifest entries it keeps", async () => {
    dir = await newPackage();
    await writeLegacyModel(dir, "subgraph-module");
    await scaffoldDocumentModelFiles(todo, buildTsMorphProject(dir));
    mkdirSync(join(dir, "src"));
    renameSync(
      join(dir, "document-models/todo-list"),
      join(dir, "src/todo-list"),
    );
    mkdirSync(join(dir, "document-models/todo-list"));
    writeFileSync(
      join(dir, "document-models/todo-list/index.ts"),
      'export * from "../../src/todo-list/index.js";\n',
    );
    const schemaFirst = {
      id: "powerhouse/subgraph",
      name: "Subgraph Module",
      description: "schema-first, kept by hand",
    };
    const declared = {
      id: todo.documentType,
      name: "Todo List",
      description: "kept by hand",
    };
    writeFileSync(
      join(dir, "powerhouse.manifest.json"),
      JSON.stringify({
        ...manifest(),
        documentModels: [
          schemaFirst,
          { id: "acme/gone", name: "Gone" },
          declared,
        ],
      }),
    );

    await inProject(dir, registerProjectModules);

    expect(manifest().documentModels).toStrictEqual([schemaFirst, declared]);
  });
});

describe("bulk generation in a package without models", () => {
  it("leaves the barrels without a model export", async () => {
    dir = await newPackage();
    await inProject(dir, registerProjectModules);
    expect(aggregates()).toStrictEqual([
      `/**
 * WARNING: DO NOT EDIT
 * This file is auto-generated and updated by codegen
 */
export { upgradeManifests } from "./upgrade-manifests.js";
`,
      await formatSafe(documentModelsTemplate),
      await formatSafe(upgradeManifestsTemplate),
    ]);
  });
});

it("generates a package with no stored model", async () => {
  const root = await newPackage();
  await scaffoldDocumentModelFiles(todo, buildTsMorphProject(root));
  const generation = modelGeneration;
  await inProject(root, (project) =>
    generation.generateEditor(
      { editorName: "Todo Editor", documentTypes: [todo.documentType] },
      project,
    ),
  );
  await inProject(root, registerProjectModules);
  expect(read(root, "document-models/document-models.ts")).toContain(
    "modelSource",
  );
  expect(read(root, "editors/todo-editor/module.ts")).toContain(
    'from "../../document-models/todo-list/index.js";',
  );
});
