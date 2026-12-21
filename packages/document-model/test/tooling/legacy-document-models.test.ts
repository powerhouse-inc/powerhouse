import type { DocumentModelModule } from "@powerhousedao/shared/document-model";
import { describe, expect, it } from "vitest";
import { isLegacyDocumentModelModule } from "@powerhousedao/shared/definition/runtime/inspection";
import type { NormalizedDocumentModelArtifact } from "../../src/definition/tooling/adapters/types.js";
import type { LoadedDefinition } from "../../src/definition/tooling/definition-source-types.js";
import type { DocumentModelDirectory } from "../../src/definition/tooling/model-directories.js";
import { findLegacyDocumentModels } from "../../src/definition/tooling/project/legacy-document-models.js";
import { TaskV1, TaskV2 } from "../definition/fixtures/family-model.js";

const ROOT = "/pkg";
const MODELS = `${ROOT}/document-models`;

/** A module shaped like the ones `ph generate` wrote before defineDocumentModel. */
function legacyModule(id: unknown): DocumentModelModule {
  const { definition: _definition, ...rest } = TaskV1;
  return {
    ...rest,
    documentModel: {
      ...TaskV1.documentModel,
      global: { ...TaskV1.documentModel.global, id },
    },
  } as unknown as DocumentModelModule;
}

const LEGACY = legacyModule("acme/hand");
const LEGACY_NO_ID = legacyModule("");

function moduleDir(name: string): DocumentModelDirectory {
  return {
    name,
    path: `${MODELS}/${name}`,
    kind: "module",
    entry: `./document-models/${name}/index.ts`,
  };
}

function loaded(
  name: string,
  value: object,
  exportPath: readonly string[],
): LoadedDefinition<DocumentModelModule> {
  return {
    source: { specifier: `./document-models/${name}/index.ts`, exportPath },
    path: exportPath,
    value: value as DocumentModelModule,
  };
}

function storedArtifact(
  specification: `./${string}`,
  documentType: string,
): NormalizedDocumentModelArtifact {
  return {
    kind: "powerhouse.document-model-artifact",
    source: { specifier: specification },
    documentType,
    version: 1,
  } as NormalizedDocumentModelArtifact;
}

type Row = {
  readonly name: string;
  readonly directories: readonly DocumentModelDirectory[];
  readonly documentModels?: readonly LoadedDefinition<DocumentModelModule>[];
  readonly artifacts?: readonly NormalizedDocumentModelArtifact[];
  readonly expected: readonly unknown[];
};

const ROWS: readonly Row[] = [
  {
    name: "a stored model that loaded",
    directories: [
      {
        name: "todo",
        path: `${MODELS}/todo`,
        kind: "stored",
        specification: "./document-models/todo/todo.json",
      },
    ],
    artifacts: [
      storedArtifact("./document-models/todo/todo.json", "acme/todo"),
      storedArtifact("./document-models/todo/todo.json", "acme/todo"),
      storedArtifact("./document-models/other/other.json", "acme/other"),
    ],
    expected: [
      {
        directory: "./document-models/todo",
        layout: "stored",
        specification: "./document-models/todo/todo.json",
        documentTypes: ["acme/todo"],
      },
    ],
  },
  {
    name: "a stored model whose file did not load",
    directories: [
      {
        name: "todo",
        path: `${MODELS}/todo`,
        kind: "stored",
        specification: "./document-models/todo/todo.json",
      },
    ],
    expected: [
      {
        directory: "./document-models/todo",
        layout: "stored",
        specification: "./document-models/todo/todo.json",
        documentTypes: [],
      },
    ],
  },
  {
    name: "generated code without its stored file",
    directories: [{ name: "note", path: `${MODELS}/note`, kind: "generated" }],
    expected: [
      {
        directory: "./document-models/note",
        layout: "generated",
        documentTypes: [],
      },
    ],
  },
  {
    name: "a hand-written module",
    directories: [moduleDir("hand")],
    documentModels: [loaded("hand", LEGACY, ["Hand"])],
    expected: [
      {
        directory: "./document-models/hand",
        layout: "hand-written",
        entry: "./document-models/hand/index.ts",
        modules: [loaded("hand", LEGACY, ["Hand"])],
        documentTypes: ["acme/hand"],
      },
    ],
  },
  {
    name: "a hand-written module with no document type",
    directories: [moduleDir("hand")],
    documentModels: [loaded("hand", LEGACY_NO_ID, ["Hand"])],
    expected: [
      {
        directory: "./document-models/hand",
        layout: "hand-written",
        entry: "./document-models/hand/index.ts",
        modules: [loaded("hand", LEGACY_NO_ID, ["Hand"])],
        documentTypes: [],
      },
    ],
  },
  {
    name: "a defineDocumentModel module",
    directories: [moduleDir("task")],
    documentModels: [loaded("task", TaskV1, ["Task"])],
    expected: [],
  },
  {
    name: "a family of defineDocumentModel modules",
    directories: [moduleDir("task")],
    documentModels: [
      loaded("task", TaskV1, ["TaskFamily", "modules", "0"]),
      loaded("task", TaskV2, ["TaskFamily", "modules", "1"]),
    ],
    expected: [],
  },
  {
    name: "an entry that exports both kinds",
    directories: [moduleDir("both")],
    documentModels: [
      loaded("both", LEGACY, ["Hand"]),
      loaded("both", TaskV1, ["Task"]),
    ],
    expected: [
      {
        directory: "./document-models/both",
        layout: "hand-written",
        entry: "./document-models/both/index.ts",
        modules: [loaded("both", LEGACY, ["Hand"])],
        documentTypes: ["acme/hand"],
      },
    ],
  },
  {
    name: "an entry that exports nothing",
    directories: [moduleDir("empty")],
    expected: [],
  },
  {
    name: "a legacy module another directory's entry exports",
    directories: [moduleDir("all"), moduleDir("hand")],
    documentModels: [loaded("hand", LEGACY, ["Hand"])],
    expected: [
      {
        directory: "./document-models/hand",
        layout: "hand-written",
        entry: "./document-models/hand/index.ts",
        modules: [loaded("hand", LEGACY, ["Hand"])],
        documentTypes: ["acme/hand"],
      },
    ],
  },
  {
    name: "invalid and none directories",
    directories: [
      { name: "broken", path: `${MODELS}/broken`, kind: "invalid" },
      { name: "notes", path: `${MODELS}/notes`, kind: "none" },
    ],
    documentModels: [loaded("broken", LEGACY, ["Hand"])],
    expected: [],
  },
];

function find(row: Row) {
  return findLegacyDocumentModels({
    packageRoot: ROOT,
    directories: row.directories,
    documentModels: row.documentModels ?? [],
    artifacts: row.artifacts ?? [],
  });
}

describe("findLegacyDocumentModels", () => {
  it.each(ROWS)("lists $name", (row) => {
    expect(find(row)).toEqual(row.expected);
  });

  it.each(ROWS)("agrees with isLegacyDocumentModelModule for $name", (row) => {
    const listed = new Set(
      find(row).flatMap((model) =>
        model.layout === "hand-written" ? model.modules : [],
      ),
    );
    for (const module of row.documentModels ?? []) {
      const inModuleDirectory = row.directories.some(
        (directory) =>
          directory.kind === "module" &&
          directory.entry === module.source.specifier,
      );
      if (!inModuleDirectory) continue;
      expect(listed.has(module)).toBe(
        isLegacyDocumentModelModule(module.value),
      );
    }
  });

  it("keeps discovery's order", () => {
    const listed = find({
      name: "",
      directories: [
        { name: "a", path: `${MODELS}/a`, kind: "generated" },
        moduleDir("b"),
        { name: "c", path: `${MODELS}/c`, kind: "generated" },
      ],
      documentModels: [loaded("b", LEGACY, ["B"])],
      expected: [],
    });
    expect(listed.map(({ directory }) => directory)).toEqual([
      "./document-models/a",
      "./document-models/b",
      "./document-models/c",
    ]);
  });
});
