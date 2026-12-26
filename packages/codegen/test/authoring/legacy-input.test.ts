import {
  existsSync,
  mkdirSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import type { Project } from "ts-morph";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  generateAllSubgraphs,
  generateSubgraph,
  generateSubgraphDir,
  modelGeneration,
} from "../../src/codegen/index.js";
import { registerProjectModules } from "../../src/codegen/document-model-generation.js";
import {
  createPackage,
  inProject,
  read,
  removePackage,
  scaffoldDocumentModelFiles,
  todo,
  tree,
  writeLegacyEditor,
  writeLegacyModel,
  writeLegacySubgraph,
} from "./package.js";

let dir: string;
beforeEach(async () => {
  dir = await createPackage();
  await inProject(dir, async (project) => {
    await scaffoldDocumentModelFiles(todo, project);
    await generateSubgraph("orders", project);
  });
  await writeLegacyModel(dir, "ledger");
  writeLegacyEditor(dir, "ledger-editor", "acme/ledger");
  writeLegacySubgraph(dir, "stock");
});
afterEach(() => removePackage(dir));

const MODEL = "document-models/ledger";
const SUBGRAPH = "subgraphs/stock";

/** Renames the legacy model's directory; the model keeps its name and type. */
function moveLedger(name: string) {
  renameSync(join(dir, MODEL), join(dir, "document-models", name));
  renameSync(
    join(dir, "document-models", name, "ledger.json"),
    join(dir, "document-models", name, `${name}.json`),
  );
}

function replaceInTodoList(from: string, to: string) {
  for (const [file, text] of Object.entries(
    tree(join(dir, "document-models/todo-list")),
  ))
    writeFileSync(
      join(dir, "document-models/todo-list", file),
      text.replaceAll(from, to),
    );
}

describe("ph generate on legacy modules", () => {
  it.each<{
    command: string;
    run: (project: Project) => Promise<unknown>;
    names: string;
  }>([
    {
      command: "document-model --all",
      run: (project) => modelGeneration.generateAllDocumentModels(project),
      names: MODEL,
    },
    {
      command: "document-model --dir",
      run: (project) =>
        modelGeneration.registerDocumentModel("ledger", project),
      names: MODEL,
    },
    {
      command: "editor --name",
      run: (project) =>
        modelGeneration.generateEditor(
          { editorName: "Second", documentTypes: ["acme/ledger"] },
          project,
        ),
      names: MODEL,
    },
    {
      command: "editor --all",
      run: (project) => modelGeneration.generateAllEditors(project),
      names: MODEL,
    },
    {
      command: "subgraph --all",
      run: (project) => generateAllSubgraphs(project),
      names: SUBGRAPH,
    },
    {
      command: "subgraph --dir",
      run: (project) => generateSubgraphDir("stock", project),
      names: SUBGRAPH,
    },
    {
      command: "subgraph --name",
      run: (project) => generateSubgraph("stock", project),
      names: SUBGRAPH,
    },
  ])("$command names them and writes nothing", async ({ run, names }) => {
    const before = tree(dir);
    await expect(inProject(dir, run)).rejects.toThrow(
      `ph generate no longer supports legacy document models and subgraphs, so nothing was written. This project has: ${names}.\nConvert them with \`ph migrate --document-models --subgraphs\`, then run this command again.`,
    );
    expect(tree(dir)).toStrictEqual(before);
  });

  it("scaffolds new modules beside them and keeps them registered", async () => {
    await inProject(dir, async (project) => {
      await modelGeneration.scaffoldDocumentModel(
        { ...todo, name: "notes", documentType: "acme/notes" },
        project,
      );
      await modelGeneration.generateEditor(
        { editorName: "Notes Editor", documentTypes: ["acme/notes"] },
        project,
      );
      await generateSubgraph("extra", project);
    });
    const barrel = read(dir, "document-models/index.ts");
    for (const name of ["LedgerV1", "LedgerV2", "TodoListV1", "NotesV1"])
      expect(barrel).toContain(name);
    expect(read(dir, "subgraphs/extra/index.ts")).toContain("extends Subgraph");
    expect(read(dir, "powerhouse.manifest.json")).toContain("acme/ledger");
  });

  it.each(["lib.ts", "resolvers.ts"])(
    "does not scaffold over a legacy subgraph that lost its index.ts but has %s",
    async (file) => {
      mkdirSync(join(dir, "subgraphs/lost"));
      writeFileSync(join(dir, "subgraphs/lost", file), "export {};\n");
      const before = tree(dir);
      await expect(
        inProject(dir, (project) => generateSubgraph("lost", project)),
      ).rejects.toThrow(`subgraphs/lost holds ${file} of a legacy subgraph`);
      expect(tree(dir)).toStrictEqual(before);
    },
  );

  it.each([
    {
      case: "the document type",
      args: { ...todo, name: "other", documentType: "acme/ledger" },
      message:
        "Document type acme/ledger is already declared by document-models/ledger.",
    },
    {
      case: "the directory",
      args: { ...todo, name: "ledger", documentType: "acme/other" },
      message: "document-models/ledger already holds a legacy document model",
    },
    {
      case: "the export name",
      args: { ...todo, name: "ledger", documentType: "acme/other" },
      directory: "accounts",
      message: "document-models/accounts already exports LedgerV1",
    },
  ])(
    "refuses to scaffold a model with $case of one",
    async ({ args, message, directory }) => {
      if (directory !== undefined) moveLedger(directory);
      const before = tree(dir);
      await expect(
        inProject(dir, (project) =>
          modelGeneration.scaffoldDocumentModel(args, project),
        ),
      ).rejects.toThrow(message);
      expect(tree(dir)).toStrictEqual(before);
    },
  );
});

describe("what counts as a legacy document model", () => {
  it.each([
    {
      case: "has no <name>.json",
      change: () => rmSync(join(dir, MODEL, "ledger.json")),
    },
    {
      case: "has a broken <name>.json and no gen/",
      change: () => {
        writeFileSync(join(dir, MODEL, "ledger.json"), "{oops");
        for (const version of ["v1", "v2"])
          rmSync(join(dir, MODEL, version, "gen"), { recursive: true });
      },
    },
  ])("refuses one that $case", async ({ change }) => {
    change();
    const before = tree(dir);
    await expect(
      inProject(dir, (project) =>
        modelGeneration.generateAllDocumentModels(project),
      ),
    ).rejects.toThrow(`This project has: ${MODEL}.`);
    expect(tree(dir)).toStrictEqual(before);
  });

  it.each(["shared/gen/types.ts", "shared/v1/gen/types.ts"])(
    "takes helpers in %s for no model",
    async (file) => {
      rmSync(join(dir, MODEL), { recursive: true });
      mkdirSync(dirname(join(dir, "document-models", file)), {
        recursive: true,
      });
      writeFileSync(join(dir, "document-models", file), "export {};\n");
      await expect(
        inProject(dir, (project) =>
          modelGeneration.generateAllDocumentModels(project),
        ),
      ).resolves.toEqual({
        documentModels: [{ id: "acme/todo-list", name: "Todo List" }],
        unreadableDirs: ["shared"],
      });
    },
  );
});

describe("ph generate document-model --dir", () => {
  // Only where the file system ignores letter case, as on macOS and Windows.
  it("takes a directory in another letter case", async (context) => {
    if (!existsSync(join(dir, "document-models/TODO-LIST"))) context.skip();
    await inProject(dir, (project) =>
      modelGeneration.registerDocumentModel("Todo-List", project),
    );
    await expect(
      inProject(dir, (project) =>
        modelGeneration.registerDocumentModel("Ledger", project),
      ),
    ).rejects.toThrow(`This project has: ${MODEL}.`);
  });

  it("rewrites the exports of the model in that directory", async () => {
    const barrel = read(dir, "document-models/index.ts");
    writeFileSync(join(dir, "document-models/index.ts"), "export {};\n");
    await inProject(dir, (project) =>
      modelGeneration.registerDocumentModel("todo-list", project),
    );
    expect(read(dir, "document-models/index.ts")).toBe(barrel);
  });

  it("takes a model that another directory exports too", async () => {
    mkdirSync(join(dir, "document-models/alias"));
    writeFileSync(
      join(dir, "document-models/alias/index.ts"),
      'export * from "../todo-list/index.js";\n',
    );
    await inProject(dir, (project) =>
      modelGeneration.registerDocumentModel("todo-list", project),
    );
    expect(read(dir, "document-models/index.ts")).toContain("TodoListV1");
  });

  it("names a directory that holds no model", async () => {
    mkdirSync(join(dir, "document-models/helpers"));
    const before = tree(dir);
    await expect(
      inProject(dir, (project) =>
        modelGeneration.registerDocumentModel("helpers", project),
      ),
    ).rejects.toThrow(
      "document-models/helpers has no index.ts that exports a document model.",
    );
    expect(tree(dir)).toStrictEqual(before);
  });
});

describe("a legacy and a current model that overlap", () => {
  it.each<{ command: string; run: (project: Project) => Promise<unknown> }>([
    { command: "ph migrate", run: registerProjectModules },
    {
      command: "document-model --dir",
      run: (project) =>
        modelGeneration.registerDocumentModel("todo-list", project),
    },
    {
      command: "document-model --name",
      run: (project) =>
        modelGeneration.scaffoldDocumentModel(
          { ...todo, name: "notes", documentType: "acme/notes" },
          project,
        ),
    },
  ])("$command refuses a shared document type", async ({ run }) => {
    replaceInTodoList("acme/todo-list", "acme/ledger");
    const before = tree(dir);
    await expect(inProject(dir, run)).rejects.toThrow(
      "document-models/ledger and document-models/todo-list/index.ts both declare document type acme/ledger.",
    );
    expect(tree(dir)).toStrictEqual(before);
  });

  it.each<{ command: string; run: (project: Project) => Promise<unknown> }>([
    {
      command: "editor --name",
      run: (project) =>
        modelGeneration.generateEditor(
          { editorName: "Fresh", documentTypes: ["acme/todo-list"] },
          project,
        ),
    },
    {
      command: "editor --all",
      run: (project) => modelGeneration.generateAllEditors(project),
    },
    { command: "ph migrate", run: registerProjectModules },
  ])(
    "$command refuses a shared export name before it writes a file",
    async ({ run }) => {
      rmSync(join(dir, "editors"), { recursive: true });
      writeLegacyEditor(dir, "todo-editor", "acme/todo-list");
      replaceInTodoList("Todo List", "Ledger");
      replaceInTodoList("TodoList", "Ledger");
      const before = tree(dir);
      await expect(inProject(dir, run)).rejects.toThrow(
        "document-models/index.ts already exports LedgerV1",
      );
      expect(tree(dir)).toStrictEqual(before);
    },
  );
});

describe("a legacy model whose specification cannot be read", () => {
  beforeEach(() =>
    writeFileSync(join(dir, MODEL, "ledger.json"), "not a specification"),
  );

  it.each<{ command: string; run: (project: Project) => Promise<unknown> }>([
    {
      command: "editor --name",
      run: (project) =>
        modelGeneration.generateEditor(
          { editorName: "Second", documentTypes: ["acme/ledger"] },
          project,
        ),
    },
    {
      command: "editor --all",
      run: (project) => modelGeneration.generateAllEditors(project),
    },
  ])("$command names it", async ({ run }) => {
    const before = tree(dir);
    await expect(inProject(dir, run)).rejects.toThrow(
      `This project has: ${MODEL}.`,
    );
    expect(tree(dir)).toStrictEqual(before);
  });

  it("keeps an editor of the type it shares with a current model when ph migrate runs", async () => {
    const editor = "export default () => null;\n";
    writeFileSync(join(dir, "editors/ledger-editor/editor.tsx"), editor);
    replaceInTodoList("acme/todo-list", "acme/ledger");
    await inProject(dir, registerProjectModules);
    expect(read(dir, "editors/ledger-editor/editor.tsx")).toBe(editor);
  });

  it("stays registered with its editor when ph migrate runs", async () => {
    await inProject(dir, registerProjectModules);
    expect(read(dir, "document-models/index.ts")).toContain("LedgerV1");
    expect(read(dir, "editors/editors.ts")).toContain("LedgerEditor");
    expect(read(dir, "powerhouse.manifest.json")).toContain("acme/ledger");
  });
});
