import type { DocumentModelGlobalState } from "@powerhousedao/shared/document-model";
import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, join, relative } from "node:path";
import type { Project } from "ts-morph";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { modelGeneration } from "../../src/codegen/index.js";
import { loadDocumentModel } from "../../src/codegen/utils.js";
import { buildTsMorphProject } from "../../src/utils/index.mjs";
import {
  createPackage,
  scaffoldDocumentModelFiles,
  removePackage,
  schemaFirstSpecPath,
  todo,
} from "./package.js";

const caseInsensitiveFs = (() => {
  const probe = mkdtempSync(join(tmpdir(), "ph-case-"));
  try {
    mkdirSync(join(probe, "Tasks"));
    return existsSync(join(probe, "tasks"));
  } finally {
    rmSync(probe, { recursive: true, force: true });
  }
})();

const packages: string[] = [];
let dir: string;
let spec: DocumentModelGlobalState;

beforeEach(async () => {
  dir = await createPackage();
  packages.push(dir);
  await scaffoldDocumentModelFiles(todo, buildTsMorphProject(dir));
  spec = await loadDocumentModel(schemaFirstSpecPath);
});
afterEach(() => {
  for (const created of packages.splice(0)) removePackage(created);
});

const generation = () => modelGeneration;

/** Every file and directory outside node_modules, with file bytes. */
function disk(root: string): Record<string, string | null> {
  return Object.fromEntries(
    readdirSync(root, { recursive: true, withFileTypes: true })
      .filter(
        ({ parentPath, name }) =>
          ![parentPath, name].some((part) => part.includes("node_modules")),
      )
      .map((entry): [string, string | null] => {
        const path = join(entry.parentPath, entry.name);
        return [
          relative(root, path),
          entry.isFile() ? readFileSync(path, "utf8") : null,
        ];
      })
      .sort(([a], [b]) => a.localeCompare(b)),
  );
}

function inMemory(project: Project): Record<string, string> {
  return Object.fromEntries(
    project
      .getSourceFiles()
      .map((file) => [file.getFilePath(), file.getFullText()]),
  );
}

function openProject() {
  const project = buildTsMorphProject(dir);
  project.addSourceFilesAtPaths(join(dir, "document-models/**/*.ts"));
  return project;
}

async function expectRefusedWithoutWrites(
  run: (project: Project) => Promise<unknown>,
  ...messages: string[]
) {
  const project = openProject();
  const diskBefore = disk(dir);
  const memoryBefore = inMemory(project);
  const error = await run(project).then(
    () => undefined,
    (caught: unknown) => caught,
  );
  expect(error).toBeInstanceOf(Error);
  expect(disk(dir)).toStrictEqual(diskBefore);
  expect(inMemory(project)).toStrictEqual(memoryBefore);
  for (const message of messages) {
    expect((error as Error).message).toContain(message);
  }
  await project.save();
  expect(disk(dir)).toStrictEqual(diskBefore);
}

/**
 * Moves the scaffolded model. Outside the models directory it is reached
 * through `document-models/<name>-entry/index.ts`, which re-exports it.
 */
function moveDeclaredModel(to: string) {
  mkdirSync(join(dir, to, ".."), { recursive: true });
  renameSync(join(dir, "document-models/todo-list"), join(dir, to));
  if (!to.startsWith("document-models/")) {
    reexportFrom(`document-models/${basename(to)}-entry`, to);
  }
}

/** A model directory whose entry re-exports the `defineDocumentModel` model at `from`. */
function reexportFrom(entryDir: string, from: string) {
  mkdirSync(join(dir, entryDir), { recursive: true });
  writeFileSync(
    join(dir, entryDir, "index.ts"),
    `export * from "${relative(join(dir, entryDir), join(dir, from)).replaceAll("\\", "/")}/index.js";\n`,
  );
}

function storeSpec(dirName: string, state: DocumentModelGlobalState) {
  mkdirSync(join(dir, "document-models", dirName), { recursive: true });
  writeFileSync(
    join(dir, "document-models", dirName, `${dirName}.json`),
    JSON.stringify(state, null, 2),
  );
}

describe("generating one legacy model in a package of defineDocumentModel models", () => {
  it("refuses a document type a defineDocumentModel model has, under another name", async () => {
    await expectRefusedWithoutWrites(
      (project) =>
        generation().generateDocumentModel(
          { ...spec, id: todo.documentType, name: "Other List" },
          project,
        ),
      'the schema-first model "Other List" and ./document-models/todo-list/index.ts both declare document type acme/todo-list.',
    );
  });

  it("refuses the name of a defineDocumentModel model under another document type", async () => {
    await expectRefusedWithoutWrites(
      (project) =>
        generation().generateDocumentModel(
          { ...spec, id: "acme/imported", name: "Todo List" },
          project,
        ),
      'the schema-first model "Todo List" would overwrite document-models/todo-list/index.ts, loaded from ./document-models/todo-list/index.ts, while writing document-models/todo-list.',
      'the schema-first model "Todo List" and ./document-models/todo-list/index.ts both export TodoListV1 from document-models/index.ts.',
    );
  });

  it("refuses the name of a defineDocumentModel model whose source lives under src", async () => {
    moveDeclaredModel("src/todo-list");
    await expectRefusedWithoutWrites(
      (project) =>
        generation().generateDocumentModel(
          { ...spec, id: "acme/imported", name: "Todo List" },
          project,
        ),
      'the schema-first model "Todo List" and ./document-models/todo-list-entry/index.ts both export TodoListV1 from document-models/index.ts.',
    );
  });

  it("refuses a directory that holds a model source of another name", async () => {
    moveDeclaredModel("document-models/tasks");
    await expectRefusedWithoutWrites(
      (project) =>
        generation().generateDocumentModel(
          { ...spec, id: "acme/tasks", name: "Tasks" },
          project,
        ),
      'the schema-first model "Tasks" would overwrite document-models/tasks/index.ts, loaded from ./document-models/tasks/index.ts, while writing document-models/tasks.',
    );
  });

  it("refuses a directory that links to a defineDocumentModel model directory", async () => {
    moveDeclaredModel("document-models/tasks");
    symlinkSync(
      join(dir, "document-models/tasks"),
      join(dir, "document-models/chores"),
      "junction",
    );
    await expectRefusedWithoutWrites(
      (project) =>
        generation().generateDocumentModel(
          { ...spec, id: "acme/chores", name: "Chores" },
          project,
        ),
      "would overwrite document-models/tasks/index.ts",
      "./document-models/chores/index.ts",
    );
  });

  it.runIf(caseInsensitiveFs)(
    "refuses a directory that differs from a defineDocumentModel model directory only in case",
    async () => {
      moveDeclaredModel("document-models/Tasks");
      await expectRefusedWithoutWrites(
        (project) =>
          generation().generateDocumentModel(
            { ...spec, id: "acme/tasks", name: "Tasks" },
            project,
          ),
        'the schema-first model "Tasks" would overwrite document-models/Tasks/index.ts, loaded from ./document-models/Tasks/index.ts, while writing document-models/tasks.',
      );
    },
  );

  it("checks existing stored specifications before generating another model", async () => {
    storeSpec("zz-clash", { ...spec, id: todo.documentType, name: "Zz Clash" });
    await expectRefusedWithoutWrites(
      (project) => generation().generateDocumentModel(spec, project),
      "document-models/zz-clash/zz-clash.json and ./document-models/todo-list/index.ts both declare document type acme/todo-list.",
    );
  });

  it.each([false, true])(
    "preserves authored files another entry imports, with stored specification present: %s",
    async (withSpec) => {
      moveDeclaredModel("document-models/tasks");
      reexportFrom("document-models/tasks-entry", "document-models/tasks");
      if (withSpec)
        storeSpec("tasks", { ...spec, id: "acme/tasks", name: "Tasks" });
      // Without a stored file, tasks/ is a model directory whose own entry loads it.
      await expectRefusedWithoutWrites(
        (project) =>
          generation().generateDocumentModel(
            { ...spec, id: "acme/tasks", name: "Tasks" },
            project,
          ),
        `document-models/tasks/index.ts, loaded from ./document-models/${withSpec ? "tasks-entry" : "tasks"}/index.ts`,
      );
    },
  );

  it("generates a model that shares nothing with the defineDocumentModel model", async () => {
    moveDeclaredModel("document-models/tasks");
    const project = buildTsMorphProject(dir);
    await generation().generateDocumentModel(spec, project);
    await project.save();
    expect(
      existsSync(join(dir, "document-models/subgraph-module/v1/module.ts")),
    ).toBe(true);
    expect(
      readFileSync(join(dir, "document-models/tasks/index.ts"), "utf8"),
    ).toContain("export const TodoList");
  });
});

describe("generating every model in a package of defineDocumentModel models", () => {
  beforeEach(() => {
    storeSpec("subgraph-module", spec);
  });

  it.each(["generateAllDocumentModels", "generateAll"] as const)(
    "%s checks every stored spec before it writes the first one",
    async (method) => {
      storeSpec("zz-clash", {
        ...spec,
        id: todo.documentType,
        name: "Zz Clash",
      });
      await expectRefusedWithoutWrites(
        (project) => generation()[method](project),
        "document-models/zz-clash/zz-clash.json and ./document-models/todo-list/index.ts both declare document type acme/todo-list.",
      );
    },
  );

  it.each(["generateAllDocumentModels", "generateAll"] as const)(
    "%s preserves authored files another entry imports, beside a stored specification",
    async (method) => {
      moveDeclaredModel("document-models/tasks");
      reexportFrom("document-models/tasks-entry", "document-models/tasks");
      storeSpec("tasks", { ...spec, id: "acme/tasks", name: "Tasks" });
      await expectRefusedWithoutWrites(
        (project) => generation()[method](project),
        "document-models/tasks/index.ts, loaded from ./document-models/tasks-entry/index.ts",
      );
    },
  );

  it.each([
    "generateAllDocumentModels",
    "generateAll",
    "generateDocumentModel",
  ] as const)(
    "%s refuses duplicate aggregate names before any writes",
    async (method) => {
      cpSync(
        join(dir, "document-models/todo-list"),
        join(dir, "document-models/other"),
        { recursive: true },
      );
      for (const path of ["v1/definition.ts", "upgrades/index.ts"]) {
        const file = join(dir, "document-models/other", path);
        writeFileSync(
          file,
          readFileSync(file, "utf8").replaceAll(
            todo.documentType,
            "acme/other",
          ),
        );
      }
      await expectRefusedWithoutWrites(
        (project) =>
          method === "generateDocumentModel"
            ? generation().generateDocumentModel(spec, project)
            : generation()[method](project),
        "both export TodoListV1",
      );
    },
  );

  it.each([
    "generateAllDocumentModels",
    "generateAll",
    "generateDocumentModel",
  ] as const)(
    "%s preflights exports from old modules without a readable stored spec",
    async (method) => {
      mkdirSync(join(dir, "document-models/orphan/v1"), { recursive: true });
      const moduleText = readFileSync(
        new URL(
          "../../../vetra/document-models/subgraph-module/v1/module.ts",
          import.meta.url,
        ),
        "utf8",
      );
      writeFileSync(
        join(dir, "document-models/orphan/v1/module.ts"),
        moduleText.replace(
          "export const SubgraphModule",
          "export const TodoList",
        ),
      );
      await expectRefusedWithoutWrites(
        (project) =>
          method === "generateDocumentModel"
            ? generation().generateDocumentModel(spec, project)
            : generation()[method](project),
        "document-models/orphan/v1/module.ts",
        "TodoListV1",
      );
    },
  );

  it("names the actual dependency file when a definition imports stored-model output", async () => {
    const project = buildTsMorphProject(dir);
    await generation().generateDocumentModel(spec, project);
    await project.save();
    const definition = join(dir, "document-models/todo-list/v1/definition.ts");
    writeFileSync(
      definition,
      readFileSync(definition, "utf8") +
        '\nexport { documentType as storedType } from "../../subgraph-module/v1/gen/document-type.js";\n',
    );
    await expectRefusedWithoutWrites(
      (project) => generation().generateAllDocumentModels(project),
      "./document-models/todo-list/index.ts",
      "document-models/subgraph-module/v1/gen/document-type.ts",
    );
  });

  it("refuses a stored spec left inside a defineDocumentModel model directory", async () => {
    storeSpec("todo-list", {
      ...spec,
      id: "acme/imported",
      name: "Todo List",
    });
    await expectRefusedWithoutWrites(
      (project) => generation().generateAll(project),
      "PH-PKG-DEFINITION-UNREGISTERED",
      "./document-models/todo-list/ stores a legacy document model's specification",
    );
  });
});

it("checks the actual names of stored versions a single-model command will not rewrite", async () => {
  const existing = buildTsMorphProject(dir);
  await generation().generateDocumentModel(spec, existing);
  await existing.save();
  const moduleFile = join(dir, "document-models/subgraph-module/v1/module.ts");
  writeFileSync(
    moduleFile,
    readFileSync(moduleFile, "utf8").replace(
      "export const SubgraphModule",
      "export const TodoList",
    ),
  );
  await expectRefusedWithoutWrites(
    (project) =>
      generation().generateDocumentModel(
        { ...spec, id: "acme/another", name: "Another Model" },
        project,
      ),
    "document-models/subgraph-module/v1/module.ts",
    "TodoListV1",
  );
});
