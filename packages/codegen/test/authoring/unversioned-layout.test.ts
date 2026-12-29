import {
  cpSync,
  mkdirSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type { Project } from "ts-morph";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerProjectModules } from "../../src/codegen/document-model-generation.js";
import { modelGeneration } from "../../src/codegen/index.js";
import {
  createPackage,
  createUnversionedModel,
  inProject,
  read,
  removePackage,
  scaffoldDocumentModelFiles,
  schemaFirstSpecPath,
  todo,
  tree,
} from "./package.js";

let dir: string;
beforeEach(async () => {
  dir = await createPackage();
});
afterEach(() => removePackage(dir));

const editor = (documentType: string) => ({
  editorName: "Things",
  documentTypes: [documentType],
});

const commands: Record<string, (project: Project) => Promise<unknown>> = {
  "generate document-model --dir": (project) =>
    modelGeneration.registerDocumentModel("todo-list", project),
  "generate document-model --all": (project) =>
    modelGeneration.generateAllDocumentModels(project),
  "generate document-model --name": (project) =>
    modelGeneration.scaffoldDocumentModel(
      { ...todo, name: "notes", documentType: "acme/notes" },
      project,
    ),
  "generate editor --name": (project) =>
    modelGeneration.generateEditor(editor(todo.documentType), project),
  "generate editor --all": (project) =>
    modelGeneration.generateAllEditors(project),
  migrate: registerProjectModules,
};

describe("a document model on the unversioned (5.x) layout", () => {
  it.each(Object.keys(commands))(
    "stops ph %s before any write",
    async (name) => {
      await inProject(dir, (project) =>
        scaffoldDocumentModelFiles(todo, project),
      );
      await createUnversionedModel(dir);
      const before = tree(dir);
      const refused = inProject(dir, commands[name]);
      await expect(refused).rejects.toThrow(
        "5.x layout (no v1/src/ folder): subgraph-module.",
      );
      await expect(refused).rejects.toThrow("ph-cli@6.2.4 migrate 6.2.4");
      expect(tree(dir)).toStrictEqual(before);
    },
  );

  it("is refused with the v1/ a failed 6.2 ph generate left", async () => {
    await createUnversionedModel(dir, { partialV1: true });
    const before = tree(dir);
    await expect(
      inProject(dir, commands["generate document-model --all"]),
    ).rejects.toThrow("subgraph-module");
    expect(tree(dir)).toStrictEqual(before);
  });

  it.each(["generate document-model --dir", "migrate"])(
    "stops ph %s when the specification is missing, and asks to restore it",
    async (name) => {
      const model = await createUnversionedModel(dir);
      rmSync(join(model, "subgraph-module.json"));
      const before = tree(dir);
      await expect(inProject(dir, commands[name])).rejects.toThrow(
        "Restore the missing subgraph-module/subgraph-module.json",
      );
      expect(tree(dir)).toStrictEqual(before);
    },
  );

  it.skipIf(process.platform === "win32")(
    "is refused through a symlinked model folder",
    async () => {
      const model = await createUnversionedModel(dir);
      renameSync(model, join(dir, "subgraph-module"));
      symlinkSync("../subgraph-module", model);
      const before = tree(dir);
      await expect(
        inProject(dir, commands["generate document-model --all"]),
      ).rejects.toThrow("5.x layout");
      expect(tree(dir)).toStrictEqual(before);
    },
  );

  it("is not a folder of helpers with a JSON file of the same name", async () => {
    const helpers = join(dir, "document-models/fixtures");
    mkdirSync(join(helpers, "src"), { recursive: true });
    writeFileSync(join(helpers, "fixtures.json"), '{ "a": 1 }\n');
    writeFileSync(join(helpers, "src/a.ts"), "export const a = 1;\n");
    await inProject(dir, (project) =>
      scaffoldDocumentModelFiles(todo, project),
    );
    await inProject(dir, commands.migrate);
    expect(read(dir, "document-models/index.ts")).toContain("TodoList");
  });

  it("is not a hidden folder, which discovery skips", async () => {
    await inProject(dir, (project) =>
      scaffoldDocumentModelFiles(todo, project),
    );
    const model = await createUnversionedModel(dir);
    renameSync(model, join(dir, "document-models/.subgraph-module-old"));
    await inProject(dir, commands["generate document-model --all"]);
    expect(read(dir, "document-models/index.ts")).toContain("TodoList");
  });

  it("is not a folder that holds only its specification, a legacy model", async () => {
    const model = join(dir, "document-models/subgraph-module");
    mkdirSync(model);
    cpSync(schemaFirstSpecPath, join(model, "subgraph-module.json"));
    await expect(
      inProject(dir, commands["generate document-model --all"]),
    ).rejects.toThrow("This project has: document-models/subgraph-module.");
  });
});
