import { cpSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Project } from "ts-morph";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { registerProjectModules } from "../../src/codegen/document-model-generation.js";
import { modelGeneration } from "../../src/codegen/index.js";
import { buildTsMorphProject } from "../../src/utils/index.mjs";
import {
  createPackage,
  removePackage,
  scaffoldDocumentModelFiles,
  schemaFirstSpecPath,
  todo,
  tree,
} from "./package.js";

let dir: string;
beforeEach(async () => {
  dir = await createPackage();
  await scaffoldDocumentModelFiles(todo, buildTsMorphProject(dir));
});
afterEach(() => removePackage(dir));

const commands: Record<string, (project: Project) => Promise<unknown>> = {
  generateAllDocumentModels: (project) =>
    modelGeneration.generateAllDocumentModels(project),
  registerProjectModules,
};

/** `run` throws `message`, and neither it nor a later save writes a file. */
async function expectRefusedWithoutWrites(
  run: (project: Project) => Promise<unknown>,
  ...messages: string[]
) {
  const project = buildTsMorphProject(dir);
  const before = tree(dir);
  const error = await run(project).then(
    () => undefined,
    (caught: unknown) => caught as Error,
  );
  for (const message of messages) expect(error?.message).toContain(message);
  expect(tree(dir)).toStrictEqual(before);
}

describe("two models that need one name", () => {
  it.each(Object.keys(commands))(
    "%s refuses two defineDocumentModel models before any write",
    async (command) => {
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
      await expectRefusedWithoutWrites(commands[command], "TodoListV1");
    },
  );

  it("registerProjectModules refuses a legacy module with the name before any write", async () => {
    mkdirSync(join(dir, "document-models/orphan/v1/gen"), { recursive: true });
    writeFileSync(
      join(dir, "document-models/orphan/v1/module.ts"),
      readFileSync(
        new URL("../fixtures/subgraph-module.ts.txt", import.meta.url),
        "utf8",
      ).replace("export const SubgraphModule", "export const TodoList"),
    );
    await expectRefusedWithoutWrites(registerProjectModules, "TodoListV1");
  });
});

it("registerProjectModules refuses a stored specification left inside a defineDocumentModel model directory", async () => {
  writeFileSync(
    join(dir, "document-models/todo-list/todo-list.json"),
    readFileSync(schemaFirstSpecPath, "utf8"),
  );
  await expectRefusedWithoutWrites(
    registerProjectModules,
    "PH-PKG-DEFINITION-UNREGISTERED",
    "./document-models/todo-list/ stores a legacy document model's specification",
  );
});
