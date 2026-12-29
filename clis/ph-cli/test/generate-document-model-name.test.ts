import { parse } from "cmd-ts";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { generateDocumentModelCmd } from "../src/commands/generate-document-model.js";
import { startGenerateDocumentModel } from "../src/services/generate-document-model.js";
import { startGenerateEditor } from "../src/services/generate-editor.js";
import type { GenerateDocumentModelArgs } from "../src/types.js";
import {
  createProject,
  printed,
  read,
  readJson,
  writeJson,
} from "./generated-project.js";

const modelArgs = (
  overrides: Partial<GenerateDocumentModelArgs>,
): GenerateDocumentModelArgs => ({
  dir: undefined,
  all: false,
  name: undefined,
  id: undefined,
  extension: undefined,
  force: false,
  debug: undefined,
  ...overrides,
});

const editorArgs = {
  name: undefined,
  documentType: undefined,
  dir: undefined,
  all: true,
  debug: undefined,
};

const projects: string[] = [];
afterAll(() => {
  for (const dir of projects) rmSync(dir, { recursive: true, force: true });
});

async function project(config: object = {}) {
  const dir = await createProject(config);
  projects.push(dir);
  return dir;
}

describe("ph generate document-model", () => {
  it("reads --name", async () => {
    const given = await parse(generateDocumentModelCmd, [
      "--name",
      "todo list",
    ]);
    const absent = await parse(generateDocumentModelCmd, []);
    expect(given._tag === "ok" && given.value).toMatchObject({
      name: "todo list",
    });
    expect(absent._tag === "ok" && absent.value).toMatchObject({
      name: undefined,
    });
  });

  it("reads --id and --extension", async () => {
    const given = await parse(generateDocumentModelCmd, [
      "--name",
      "todo list",
      "--id",
      "acme/todo-list",
      "--extension",
      "tdl",
    ]);
    const absent = await parse(generateDocumentModelCmd, ["--name", "todo"]);
    expect(given._tag === "ok" && given.value).toMatchObject({
      id: "acme/todo-list",
      extension: "tdl",
    });
    expect(absent._tag === "ok" && absent.value).toMatchObject({
      id: undefined,
      extension: undefined,
    });
  });
});

describe("--name", () => {
  let dir: string;
  let output: string[];

  beforeAll(async () => {
    dir = await project();
    output = await printed(() =>
      startGenerateDocumentModel(modelArgs({ name: " todo list " }), dir),
    );
  }, 120_000);

  it("prints what it wrote and the editor", () => {
    const model = "document-models/todo-list";
    expect(output).toEqual([
      `Wrote ${model}/v1/definition.ts`,
      `Wrote ${model}/v1/errors.ts`,
      `Wrote ${model}/v1/modules/items.ts`,
      `Wrote ${model}/v1/index.ts`,
      `Wrote ${model}/v1/tests/document-model.test.ts`,
      `Wrote ${model}/v1/tests/items.test.ts`,
      `Wrote ${model}/upgrades/index.ts`,
      `Wrote ${model}/index.ts`,
      "Wrote document-models/index.ts",
      "Wrote document-models/document-models.ts",
      "Wrote document-models/upgrade-manifests.ts",
      "Wrote powerhouse.manifest.json",
      'Created document model "Todo List" with document type acme-things/todo-list and extension .todo-list',
      'Generated editor "Todo List Editor" in editors/todo-list-editor',
    ]);
    expect(read(dir, `${model}/v1/definition.ts`)).toContain(
      'extension: ".todo-list",',
    );
  });

  it("leaves the config alone and lists the model with its editor in the manifest", () => {
    expect(readJson(dir, "powerhouse.config.json")).toEqual({});
    expect(readJson(dir, "powerhouse.manifest.json")).toMatchObject({
      documentModels: [{ id: "acme-things/todo-list", name: "Todo List" }],
      editors: [{ id: "todo-list-editor", name: "Todo List Editor" }],
    });
    expect(read(dir, "editors/todo-list-editor/module.ts")).toContain(
      '"acme-things/todo-list"',
    );
    expect(read(dir, "editors/editors.ts")).toContain("todo-list-editor");
  });

  it("keeps the model and editor when each kind is updated, from discovery alone", async () => {
    const files = [
      "document-models/index.ts",
      "document-models/document-models.ts",
      "document-models/upgrade-manifests.ts",
      "editors/editors.ts",
      "editors/todo-list-editor/editor.tsx",
      "editors/todo-list-editor/module.ts",
    ];
    const before = files.map((path) => read(dir, path));
    expect(before[1]).toContain("TodoList");

    await printed(() =>
      startGenerateDocumentModel(modelArgs({ all: true }), dir),
    );
    await printed(() => startGenerateEditor(editorArgs, dir));

    expect(files.map((path) => read(dir, path))).toEqual(before);
  }, 120_000);

  it("reports the model and editor when each kind regenerates", async () => {
    expect(
      await printed(() =>
        startGenerateDocumentModel(modelArgs({ all: true }), dir),
      ),
    ).toEqual(['Updated the exports of document model "Todo List"']);
    expect(await printed(() => startGenerateEditor(editorArgs, dir))).toEqual([
      'Updated editor "Todo List Editor" in editors/todo-list-editor',
    ]);
  }, 120_000);

  it("refuses the same --name again, before writing", async () => {
    const config = read(dir, "powerhouse.config.json");
    await expect(
      startGenerateDocumentModel(modelArgs({ name: "todo list" }), dir),
    ).rejects.toThrow("editors/todo-list-editor already exists");
    expect(read(dir, "powerhouse.config.json")).toBe(config);
  });
});

describe("--name that an existing subgraph has", () => {
  let dir: string;
  beforeAll(async () => {
    dir = await project();
    mkdirSync(join(dir, "subgraphs", "sales"), { recursive: true });
    writeFileSync(
      join(dir, "subgraphs", "sales", "index.ts"),
      'import { Subgraph } from "@powerhousedao/reactor-api";\n\nexport class OrdersSubgraph extends Subgraph {\n  static override readonly subgraphName = "orders";\n}\n',
    );
  });

  it("is refused before writing", async () => {
    await expect(
      startGenerateDocumentModel(modelArgs({ name: "Orders" }), dir),
    ).rejects.toThrow(
      'Document model "Orders" needs the subgraph name "orders", which subgraphs/sales already uses, so Switchboard would serve the model and stop serving that subgraph. Rename the subgraph or choose another model name. To create it anyway, pass --force.',
    );
    expect(existsSync(join(dir, "document-models/orders"))).toBe(false);
    expect(existsSync(join(dir, "editors/orders-editor"))).toBe(false);
  }, 120_000);

  it("is created with a warning under --force", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    try {
      await printed(() =>
        startGenerateDocumentModel(
          modelArgs({ name: "Orders", force: true }),
          dir,
        ),
      );
      expect(warn.mock.calls).toEqual([
        [
          '⚠ Subgraph "orders" has the name of a document model subgraph, so the server refuses it. Rename the subgraph.',
        ],
      ]);
    } finally {
      warn.mockRestore();
    }
    expect(existsSync(join(dir, "document-models/orders/index.ts"))).toBe(true);
  }, 120_000);
});

describe("--name with --id and --extension", () => {
  let dir: string;
  let output: string[];

  beforeAll(async () => {
    dir = await project();
    output = await printed(() =>
      startGenerateDocumentModel(
        modelArgs({
          name: "todo list",
          id: " acme/todo-list ",
          extension: "tdl",
        }),
        dir,
      ),
    );
  }, 120_000);

  it("prints the document type and extension it used", () => {
    expect(output).toContain(
      'Created document model "Todo List" with document type acme/todo-list and extension tdl',
    );
  });

  it("writes the id and extension into the model, its editor and the manifest", () => {
    const definition = read(dir, "document-models/todo-list/v1/definition.ts");
    expect(definition).toContain('id: "acme/todo-list",');
    expect(definition).toContain('extension: "tdl",');
    expect(read(dir, "document-models/todo-list/upgrades/index.ts")).toContain(
      'documentType: "acme/todo-list",',
    );
    expect(
      read(dir, "document-models/todo-list/v1/tests/document-model.test.ts"),
    ).toContain('toBe("acme/todo-list")');
    expect(read(dir, "editors/todo-list-editor/module.ts")).toContain(
      'documentTypes: ["acme/todo-list"]',
    );
    expect(readJson(dir, "powerhouse.manifest.json")).toMatchObject({
      documentModels: [{ id: "acme/todo-list", name: "Todo List" }],
      editors: [{ id: "todo-list-editor", documentTypes: ["acme/todo-list"] }],
    });
  });

  it("keeps the id and extension when each kind is updated", async () => {
    const files = [
      "document-models/todo-list/v1/definition.ts",
      "document-models/todo-list/upgrades/index.ts",
      "editors/todo-list-editor/module.ts",
      "powerhouse.manifest.json",
    ];
    const before = files.map((path) => read(dir, path));
    await printed(() =>
      startGenerateDocumentModel(modelArgs({ all: true }), dir),
    );
    await printed(() => startGenerateEditor(editorArgs, dir));
    expect(files.map((path) => read(dir, path))).toEqual(before);
  }, 120_000);

  it("refuses the same --id under another --name, before writing", async () => {
    await expect(
      startGenerateDocumentModel(
        modelArgs({ name: "tasks", id: "acme/todo-list" }),
        dir,
      ),
    ).rejects.toThrow(
      "Document type acme/todo-list is already declared by ./document-models/todo-list/index.ts. Choose another name or document type.",
    );
    expect(existsSync(join(dir, "document-models", "tasks"))).toBe(false);
    expect(existsSync(join(dir, "editors", "tasks-editor"))).toBe(false);
  });
});

describe("--id and --extension values", () => {
  let dir: string;

  beforeAll(async () => {
    dir = await project();
  });

  it.each([
    ["invoice", " acme.io/billing/invoice_v2 ", " .inv "],
    ["note", "note", "N-1"],
  ])(
    "%s: accepts --id %j and --extension %j, trimmed",
    async (name, id, extension) => {
      await printed(() =>
        startGenerateDocumentModel(modelArgs({ name, id, extension }), dir),
      );
      const definition = read(dir, `document-models/${name}/v1/definition.ts`);
      expect(definition).toContain(`id: "${id.trim()}",`);
      expect(definition).toContain(`extension: "${extension.trim()}",`);
    },
    120_000,
  );
});

describe("--id, --extension and --force refusals", () => {
  let dir: string;

  beforeAll(async () => {
    dir = await project();
    writeJson(dir, "powerhouse.manifest.json", {
      name: "things",
      description: "",
      category: "",
      publisher: { name: "", url: "" },
      documentModels: [{ id: "acme/listed", name: "Listed" }],
      apps: [],
      editors: [],
      processors: [],
      subgraphs: [],
      config: [],
    });
  });

  const notAnId = (id: string) =>
    `--id "${id}" is not a document type id. Use letters, digits, ".", "_" and "-", in segments joined by "/" that start with a letter or digit, such as acme/todo-list.`;
  const notAnExtension = (extension: string) =>
    `--extension "${extension}" is not a file extension. Use letters, digits, "_" and "-", with an optional leading dot, such as tdl or .tdl.`;

  it.each([
    [
      { id: "acme/todo-list" },
      "--id can only be used with --name, when creating a new document model.",
    ],
    [
      { extension: "tdl", dir: "todo" },
      "--extension can only be used with --name, when creating a new document model.",
    ],
    [
      { id: "acme/todo-list", extension: "tdl", all: true },
      "--id and --extension can only be used with --name, when creating a new document model.",
    ],
    [
      { force: true, all: true },
      "--force can only be used with --name, when creating a new document model.",
    ],
    [{ name: "todo", id: "  " }, "--id needs a value."],
    [{ name: "todo", extension: "" }, "--extension needs a value."],
    [{ name: "todo", id: "acme/todo list" }, notAnId("acme/todo list")],
    [{ name: "todo", id: "a*/b" }, notAnId("a*/b")],
    [{ name: "todo", id: "acme//todo" }, notAnId("acme//todo")],
    [{ name: "todo", id: "../todo" }, notAnId("../todo")],
    [{ name: "todo", extension: "a/b" }, notAnExtension("a/b")],
    [{ name: "todo", extension: "a\\b" }, notAnExtension("a\\b")],
    [{ name: "todo", extension: "." }, notAnExtension(".")],
    [{ name: "todo", extension: "tar.gz" }, notAnExtension("tar.gz")],
    [{ name: "todo", extension: "t d l" }, notAnExtension("t d l")],
    [
      { name: "todo", id: "acme/listed" },
      "Document type acme/listed is already registered in powerhouse.manifest.json. Choose another name or document type.",
    ],
  ])("refuses %o before writing", async (overrides, message) => {
    const listing = () =>
      ["document-models", "editors"].map((path) =>
        readdirSync(join(dir, path)),
      );
    const before = listing();
    const barrel = read(dir, "document-models/index.ts");
    await expect(
      startGenerateDocumentModel(modelArgs(overrides), dir),
    ).rejects.toThrow(new Error(message));
    expect(listing()).toEqual(before);
    expect(read(dir, "document-models/index.ts")).toBe(barrel);
  });

  it("refuses --name in a package without a name, before writing", async () => {
    const unnamed = await project();
    writeJson(unnamed, "package.json", { type: "module" });
    await expect(
      startGenerateDocumentModel(
        modelArgs({ name: "todo", id: "acme/todo" }),
        unnamed,
      ),
    ).rejects.toThrow(
      "--name uses the package name as the author and the default document type namespace. Add a name to package.json.",
    );
    expect(existsSync(join(unnamed, "document-models", "todo"))).toBe(false);
  });
});

describe("a package without models", () => {
  let dir: string;

  beforeAll(async () => {
    dir = await project();
  });

  it("refuses --name with another generation mode and writes nothing", async () => {
    await expect(
      startGenerateDocumentModel(modelArgs({ name: "todo", all: true }), dir),
    ).rejects.toThrow(
      "Cannot specify multiple generation mode options. You provided: --name, --all",
    );
    expect(readJson(dir, "powerhouse.config.json")).toEqual({});
    expect(existsSync(join(dir, "document-models", "todo"))).toBe(false);
  });

  it("prints the usage line without loading any model", async () => {
    writeJson(dir, "powerhouse.config.json", { documentModelsDir: 42 });
    expect(
      await printed(() => startGenerateDocumentModel(modelArgs({}), dir)),
    ).toEqual(["Please specify one of `name`, `dir`, or `all`."]);
  });
});

it("says how to move a 5.x model given with --dir when its JSON is missing", async () => {
  const dir = await project();
  const model = join(dir, "document-models/note-doc");
  mkdirSync(join(model, "gen"), { recursive: true });
  writeFileSync(join(model, "gen/document-model.ts"), "export {};\n");
  await expect(
    startGenerateDocumentModel(modelArgs({ dir: "note-doc" }), dir),
  ).rejects.toThrow(
    /5\.x layout[\s\S]*Restore the missing note-doc\/note-doc\.json/,
  );
  expect(readdirSync(model)).toEqual(["gen"]);
});

it("refuses malformed config before generating anything", async () => {
  const dir = await createProject();
  try {
    writeFileSync(
      join(dir, "powerhouse.config.json"),
      '{"documentModelsDir": }',
    );
    const barrel = read(dir, "document-models/index.ts");
    await expect(
      startGenerateDocumentModel(modelArgs({ all: true }), dir),
    ).rejects.toThrow(/Cannot read .*powerhouse\.config\.json\. Fix its JSON/);
    expect(read(dir, "document-models/index.ts")).toBe(barrel);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
