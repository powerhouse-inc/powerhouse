import type { DocumentModelModule } from "@powerhousedao/shared/document-model";
import type { LegacyDocumentModel } from "document-model/tooling";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { readLegacyDocumentModels } from "../../src/utils/legacy-document-models.js";
import { schemaFirstSpecPath } from "./package.js";

const SPEC = readFileSync(schemaFirstSpecPath, "utf8");
const GLOBAL = JSON.parse(SPEC) as {
  id: string;
  specifications: { version: number }[];
};

const generated = (literal: string) =>
  `import type { DocumentModelGlobalState } from "document-model";\n\nexport const documentModel: DocumentModelGlobalState = ${literal};\n`;

let root: string;

function write(files: Record<string, string>) {
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), text);
  }
}

function read(...legacyDocumentModels: LegacyDocumentModel[]) {
  return readLegacyDocumentModels({ packageRoot: root, legacyDocumentModels });
}

const GENERATED: LegacyDocumentModel = {
  directory: "./document-models/note",
  layout: "generated",
  documentTypes: [],
};

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ph-legacy-models-"));
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe("readLegacyDocumentModels", () => {
  it("fills a generated directory from its latest v<N>/gen/document-model.ts", () => {
    write({
      "document-models/note/v1/gen/document-model.ts": generated(
        JSON.stringify({ ...GLOBAL, id: "acme/old" }),
      ),
      "document-models/note/v2/gen/document-model.ts": generated(SPEC),
    });
    const [model] = read(GENERATED);
    expect(model).toMatchObject({
      directory: "./document-models/note",
      layout: "generated",
      documentTypes: [GLOBAL.id],
    });
    expect(model.reason).toBeUndefined();
    expect(
      model.models.map(({ source, global }) => [source, global.id]),
    ).toEqual([
      [
        { specifier: "./document-models/note/v2/gen/document-model.ts" },
        GLOBAL.id,
      ],
    ]);
    expect(
      model.models[0].global.specifications.map(({ version }) => version),
    ).toEqual(GLOBAL.specifications.map(({ version }) => version));
  });

  it("answers no model and the reason for an unreadable generated file", () => {
    write({
      "document-models/note/v1/gen/document-model.ts":
        "export const documentModel = build();\n",
    });
    expect(read(GENERATED)).toEqual([
      {
        directory: "./document-models/note",
        layout: "generated",
        documentTypes: [],
        models: [],
        reason:
          "document-models/note/v1/gen/document-model.ts does not export a documentModel of plain data.",
      },
    ]);
  });

  it("answers no model for a bare gen/ directory", () => {
    write({ "document-models/note/gen/types.ts": "export {};\n" });
    expect(read(GENERATED)).toEqual([
      {
        directory: "./document-models/note",
        layout: "generated",
        documentTypes: [],
        models: [],
        reason:
          "No v<N>/gen/document-model.ts holds the model, and note.json does not exist.",
      },
    ]);
  });

  it("reads a stored model from its file", () => {
    write({ "document-models/sub/sub.json": SPEC });
    const [model] = read({
      directory: "./document-models/sub",
      layout: "stored",
      specification: "./document-models/sub/sub.json",
      documentTypes: [],
    });
    expect(model.documentTypes).toEqual([GLOBAL.id]);
    expect(model.models.map(({ source }) => source)).toEqual([
      { specifier: "./document-models/sub/sub.json" },
    ]);
  });

  it("answers the reason for a stored file that is not a model", () => {
    write({ "document-models/sub/sub.json": "{" });
    const [model] = read({
      directory: "./document-models/sub",
      layout: "stored",
      specification: "./document-models/sub/sub.json",
      documentTypes: [],
    });
    expect(model).toMatchObject({
      models: [],
      reason: "document-models/sub/sub.json is not a stored document model.",
    });
  });

  it("parses a hand-written module's stored model and keeps its source", () => {
    const source = {
      specifier: "./document-models/hand/index.ts",
      exportPath: ["Hand"],
    } as const;
    const broken = {
      specifier: "./document-models/hand/index.ts",
      exportPath: ["Broken"],
    } as const;
    const module = (global: unknown) =>
      ({ documentModel: { global } }) as unknown as DocumentModelModule;
    const [model] = read({
      directory: "./document-models/hand",
      layout: "hand-written",
      entry: "./document-models/hand/index.ts",
      documentTypes: [GLOBAL.id],
      modules: [
        { source, path: ["Hand"], value: module(GLOBAL) },
        { source: broken, path: ["Broken"], value: module({ id: 1 }) },
      ],
    });
    expect(model.documentTypes).toEqual([GLOBAL.id]);
    expect(model.models.map((entry) => entry.source)).toEqual([source]);
    expect(model.reason).toBeUndefined();
  });

  it("answers the reason when no hand-written module holds plain data", () => {
    const [model] = read({
      directory: "./document-models/hand",
      layout: "hand-written",
      entry: "./document-models/hand/index.ts",
      documentTypes: [],
      modules: [
        {
          source: { specifier: "./document-models/hand/index.ts" },
          path: [],
          value: {
            documentModel: { global: {} },
          } as unknown as DocumentModelModule,
        },
      ],
    });
    expect(model).toMatchObject({
      models: [],
      reason:
        "document-models/hand/index.ts exports no stored model of plain data in documentModel.global.",
    });
  });
});
