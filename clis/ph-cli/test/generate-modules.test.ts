import {
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  afterAll,
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";
import { startGenerateApp } from "../src/services/generate-app.js";
import { startGenerateDocumentModel } from "../src/services/generate-document-model.js";
import { startGenerateEditor } from "../src/services/generate-editor.js";
import { startGeneratePiece } from "../src/services/generate-piece.js";
import { startGenerateProcessor } from "../src/services/generate-processor.js";
import { startGenerateSubgraph } from "../src/services/generate-subgraph.js";
import type { GeneratePieceArgs } from "../src/types.js";
import { createProject, linkPackages, writeJson } from "./generated-project.js";
import { writeLegacyModel } from "./legacy-model.js";
import { copyLegacySubgraph } from "./subgraph-project.js";

let base: string;
let root: string;
let logged: string[];
let warned: string[];

const common = { dir: undefined, debug: undefined };
const editorArgs = (overrides: object) => ({
  ...common,
  name: undefined,
  documentType: undefined,
  all: false,
  ...overrides,
});
const processorArgs = (overrides: object) => ({
  ...common,
  name: undefined,
  type: "analytics" as const,
  documentTypes: [],
  apps: ["switchboard" as const, "connect" as const],
  all: false,
  skipInstall: true,
  ...overrides,
});
const documentModelArgs = (overrides: object) => ({
  ...common,
  all: false,
  name: undefined,
  id: undefined,
  extension: undefined,
  force: false,
  ...overrides,
});
const pieceArgs = (
  overrides: Partial<GeneratePieceArgs>,
): GeneratePieceArgs => ({
  namePositional: undefined,
  name: undefined,
  id: undefined,
  auth: "custom",
  description: undefined,
  dir: undefined,
  all: false,
  skipInstall: true,
  debug: undefined,
  ...overrides,
});
const subgraphArgs = (overrides: object) => ({
  ...common,
  name: undefined,
  all: false,
  force: false,
  skipInstall: true,
  ...overrides,
});

function readManifest() {
  return JSON.parse(
    readFileSync(join(root, "powerhouse.manifest.json"), "utf8"),
  ) as Record<
    "documentModels" | "editors" | "pieces" | "processors" | "subgraphs",
    { id: string }[]
  >;
}
const ids = (kind: "documentModels" | "editors" | "processors" | "subgraphs") =>
  readManifest()[kind].map((entry) => entry.id);

// Scaffolds once: a document model with its editor, a processor and a subgraph.
beforeAll(async () => {
  base = await createProject();
  writeJson(base, "package.json", {
    name: "@acme/stockroom",
    type: "module",
    devDependencies: { "document-model": "6.0.0" },
    peerDependencies: { "document-model": "6.0.0" },
  });
  vi.spyOn(console, "log").mockImplementation(() => {});
  await startGenerateDocumentModel(
    documentModelArgs({ name: "Subgraph Module", id: "powerhouse/subgraph" }),
    base,
  );
  await startGenerateProcessor(
    processorArgs({
      name: "Stock Indexer",
      type: "relationalDb",
      documentTypes: ["powerhouse/subgraph"],
    }),
    base,
  );
  await startGenerateSubgraph(subgraphArgs({ name: "Stock" }), base);
  await startGeneratePiece(pieceArgs({ namePositional: "Stock Feed" }), base);
  vi.restoreAllMocks();
}, 120_000);

afterAll(() => {
  rmSync(base, { recursive: true, force: true });
});

beforeEach(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), "ph-generate-modules-")));
  // On Windows cpSync copies a junction's target, which then misses its dependencies.
  const linked = join(base, "node_modules");
  cpSync(base, root, { recursive: true, filter: (path) => path !== linked });
  linkPackages(root);
  logged = [];
  warned = [];
  vi.spyOn(console, "log").mockImplementation((line: string) => {
    logged.push(line);
  });
  vi.spyOn(console, "warn").mockImplementation((line: string) => {
    warned.push(line);
  });
});

afterEach(() => {
  vi.restoreAllMocks();
  rmSync(root, { recursive: true, force: true });
});

describe("ph-cli generate document-model", () => {
  it("--all keeps the manifest's document models", async () => {
    await startGenerateDocumentModel(documentModelArgs({ all: true }), root);

    expect(ids("documentModels")).toEqual(["powerhouse/subgraph"]);
    expect(logged).toContain(
      'Updated the exports of document model "Subgraph Module"',
    );
  });

  it("--all keeps the manifest's document models when a directory exports no model", async () => {
    mkdirSync(join(root, "document-models/half-model"));

    await startGenerateDocumentModel(documentModelArgs({ all: true }), root);

    expect(ids("documentModels")).toEqual(["powerhouse/subgraph"]);
    expect(warned).toEqual([
      expect.stringContaining("Skipped document-models/half-model"),
    ]);
  });

  it("--all drops the entry of a document model whose directory is gone", async () => {
    rmSync(join(root, "document-models/subgraph-module"), { recursive: true });

    await startGenerateDocumentModel(documentModelArgs({ all: true }), root);

    expect(ids("documentModels")).toEqual([]);
    expect(logged).toEqual(["No document models found in document-models/."]);
  });

  it.each([
    "subgraph-module",
    "document-models/subgraph-module",
    "document-models/subgraph-module/index.ts",
  ])("--dir %s updates the exports of the document model", async (dir) => {
    const barrel = join(root, "document-models/index.ts");
    writeFileSync(barrel, "export {};\n");
    await startGenerateDocumentModel(documentModelArgs({ dir }), root);

    expect(readFileSync(barrel, "utf8")).toContain("./subgraph-module/");
    expect(logged).toContain(
      "Updated the exports of document-models/subgraph-module",
    );
  });

  it("--dir says what it expects", async () => {
    await expect(
      startGenerateDocumentModel(
        documentModelArgs({ dir: "missing-model" }),
        root,
      ),
    ).rejects.toThrow(
      'No directory in document-models/ for --dir "missing-model": expected its name ("my-document-model") or its path ("document-models/my-document-model").',
    );
  });

  it("--dir says when the directory exports no model", async () => {
    mkdirSync(join(root, "document-models/half-model"));

    await expect(
      startGenerateDocumentModel(
        documentModelArgs({ dir: "half-model" }),
        root,
      ),
    ).rejects.toThrow(
      "document-models/half-model has no index.ts that exports a document model.",
    );
  });
});

describe("ph-cli generate piece", () => {
  it.each(["stock-feed", "pieces/stock-feed", "pieces/stock-feed/index.ts"])(
    "--dir %s re-registers the piece",
    async (dir) => {
      await startGeneratePiece(pieceArgs({ dir }), root);

      expect(logged).toContain("Re-registered the piece in pieces/stock-feed");
      expect(readManifest().pieces.map((piece) => piece.id)).toEqual([
        "@acme/piece-stock-feed",
      ]);
    },
  );

  it("--dir rejects the pieces folder itself", async () => {
    await expect(
      startGeneratePiece(pieceArgs({ dir: "pieces" }), root),
    ).rejects.toThrow(
      'No directory in pieces/ for --dir "pieces": expected its name ("my-piece") or its path ("pieces/my-piece").',
    );
  });
});

describe("ph-cli generate editor", () => {
  it("--all keeps the manifest's editors", async () => {
    await startGenerateEditor(editorArgs({ all: true }), root);

    expect(ids("editors")).toEqual(["subgraph-module-editor"]);
    expect(logged).toEqual([
      'Updated editor "Subgraph Module Editor" in editors/subgraph-module-editor',
    ]);
  });

  it("--all keeps the manifest's editors when a module.ts can't be read", async () => {
    writeFileSync(
      join(root, "editors", "subgraph-module-editor", "module.ts"),
      'const id = "subgraph-module-editor";\nexport const SubgraphModuleEditor = { config: { id } };\n',
    );

    await startGenerateEditor(editorArgs({ all: true }), root);

    expect(ids("editors")).toEqual(["subgraph-module-editor"]);
    expect(warned).toEqual([
      expect.stringContaining("Skipped editors/subgraph-module-editor"),
    ]);
  });

  it.each([
    "subgraph-module-editor",
    "editors/subgraph-module-editor",
    "editors/subgraph-module-editor/module.ts",
  ])("--dir %s updates the editor", async (dir) => {
    await startGenerateEditor(editorArgs({ dir }), root);

    expect(logged).toEqual([
      'Updated editor "Subgraph Module Editor" in editors/subgraph-module-editor',
    ]);
  });

  it("--dir says what it expects", async () => {
    await expect(
      startGenerateEditor(editorArgs({ dir: "missing-editor" }), root),
    ).rejects.toThrow(
      'No directory in editors/ for --dir "missing-editor": expected its name ("my-editor") or its path ("editors/my-editor").',
    );
  });

  it("--dir rejects a drive app", async () => {
    await startGenerateApp(
      {
        ...common,
        name: "Stockroom App",
        allowedDocumentTypes: undefined,
        disableDragAndDrop: false,
        all: false,
      },
      root,
    );

    await expect(
      startGenerateEditor(editorArgs({ dir: "stockroom-app" }), root),
    ).rejects.toThrow(
      "editors/stockroom-app is a drive app, not a document editor",
    );
  });
});

describe("ph-cli generate processor", () => {
  it("--all keeps the manifest's processors", async () => {
    await startGenerateProcessor(processorArgs({ all: true }), root);

    expect(ids("processors")).toEqual(["stock-indexer"]);
    expect(logged).toEqual(["Updated processor in processors/stock-indexer"]);
  });

  it.each([
    "stock-indexer",
    "processors/stock-indexer",
    "processors/stock-indexer/factory.ts",
  ])("--dir %s updates the processor in place", async (dir) => {
    await startGenerateProcessor(processorArgs({ dir }), root);

    expect(logged).toEqual(["Updated processor in processors/stock-indexer"]);
    expect(ids("processors")).toEqual(["stock-indexer"]);
    expect(readFileSync(join(root, "processors/switchboard.ts"), "utf8")).toBe(
      readFileSync(join(base, "processors/switchboard.ts"), "utf8"),
    );
  });

  it("--dir says what it expects", async () => {
    await expect(
      startGenerateProcessor(processorArgs({ dir: "processors" }), root),
    ).rejects.toThrow(
      'No directory in processors/ for --dir "processors": expected its name ("my-processor") or its path ("processors/my-processor").',
    );
  });
});

describe("ph-cli generate subgraph", () => {
  it("adds reactor-api, which the subgraph imports, to package.json", () => {
    const manifest = JSON.parse(
      readFileSync(join(root, "package.json"), "utf8"),
    ) as Record<"peerDependencies" | "devDependencies", Record<string, string>>;

    expect(manifest.peerDependencies["@powerhousedao/reactor-api"]).toBe(
      "6.0.0",
    );
    expect(manifest.devDependencies["@powerhousedao/reactor-api"]).toBe(
      "6.0.0",
    );
  });

  it("--all keeps the manifest's subgraphs", async () => {
    await startGenerateSubgraph(subgraphArgs({ all: true }), root);

    expect(ids("subgraphs")).toEqual(["stock"]);
    expect(logged).toEqual(['Updated the exports of subgraph "stock"']);
  });

  it("--all keeps the manifest's subgraphs when an index.ts can't be read", async () => {
    writeFileSync(
      join(root, "subgraphs", "stock", "index.ts"),
      "export class StockSubgraph {}\n",
    );

    await startGenerateSubgraph(subgraphArgs({ all: true }), root);

    expect(ids("subgraphs")).toEqual(["stock"]);
    expect(warned).toEqual([
      expect.stringContaining("Skipped subgraphs/stock"),
    ]);
  });

  it.each(["stock", "subgraphs/stock"])(
    "--dir %s updates the exports of the subgraph",
    async (dir) => {
      await startGenerateSubgraph(subgraphArgs({ dir }), root);

      expect(logged).toEqual(['Updated the exports of subgraph "stock"']);
    },
  );

  it("--dir says what it can't read", async () => {
    writeFileSync(
      join(root, "subgraphs", "stock", "index.ts"),
      "export class StockSubgraph {}\n",
    );

    await expect(
      startGenerateSubgraph(subgraphArgs({ dir: "stock" }), root),
    ).rejects.toThrow(
      "Could not read subgraphs/stock/index.ts: expected a class extending Subgraph with a string literal `static subgraphName`.",
    );
  });

  it("refuses a name a document model's subgraph has", async () => {
    await expect(
      startGenerateSubgraph(subgraphArgs({ name: "Subgraph Module" }), root),
    ).rejects.toThrow(
      'Subgraph name "subgraph-module" is already used by the document model "Subgraph Module"',
    );
    expect(existsSync(join(root, "subgraphs", "subgraph-module"))).toBe(false);
  });
});

describe("ph-cli generate on a project with legacy modules", () => {
  const files = () =>
    Object.fromEntries(
      readdirSync(root, { recursive: true, withFileTypes: true })
        .filter(
          (entry) =>
            entry.isFile() && !entry.parentPath.includes("node_modules"),
        )
        .map(({ parentPath, name }) => join(parentPath, name))
        .map((path) => [path, readFileSync(path, "utf8")]),
    );

  beforeEach(async () => {
    await writeLegacyModel(root, "notes");
    copyLegacySubgraph(root, "ledger");
  });

  it.each<[string, () => Promise<unknown>]>([
    [
      "document-model --all",
      () => startGenerateDocumentModel(documentModelArgs({ all: true }), root),
    ],
    [
      "document-model --dir",
      () =>
        startGenerateDocumentModel(documentModelArgs({ dir: "notes" }), root),
    ],
    [
      "editor --name",
      () =>
        startGenerateEditor(
          editorArgs({ name: "Notes", documentType: "acme/notes" }),
          root,
        ),
    ],
    [
      "subgraph --all",
      () => startGenerateSubgraph(subgraphArgs({ all: true }), root),
    ],
    [
      "subgraph --dir",
      () => startGenerateSubgraph(subgraphArgs({ dir: "ledger" }), root),
    ],
    [
      "subgraph --name",
      () => startGenerateSubgraph(subgraphArgs({ name: "ledger" }), root),
    ],
  ])("%s names ph migrate and changes no file", async (_, run) => {
    const before = files();

    await expect(run()).rejects.toThrow(
      "ph migrate --document-models --subgraphs",
    );

    expect(files()).toEqual(before);
    expect(logged).toEqual([]);
  });
});
