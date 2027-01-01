import type * as Codegen from "@powerhousedao/codegen";
import {
  formatFileText,
  readProjectDefinitions,
} from "@powerhousedao/codegen/utils";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readlinkSync,
  renameSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { parseCircular, parseDependencyTree } from "dpdm";
import { dirname, join } from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  definitionDifferences,
  errorIdDifferences,
  migrateDocumentModels,
} from "../src/services/migrate-document-models.js";
import { writeLegacyModel } from "./legacy-model.js";
import { linkProjectFile, snapshot } from "./migrate-subgraphs-project.js";
import {
  check,
  createModelProject,
  type Project,
  storedModel,
} from "./model-project.js";

/**
 * Edits the converted definition.ts, or a file a record-form rewrite writes,
 * standing in for a conversion bug.
 */
const conversion = vi.hoisted(() => ({
  tamper: undefined as ((definition: string) => string) | undefined,
  tamperRecordForm: undefined as
    | ((path: string, text: string) => string)
    | undefined,
}));
vi.mock("@powerhousedao/codegen", async (original) => {
  const codegen = await original<typeof Codegen>();
  return {
    ...codegen,
    migrateDocumentModel: async (
      options: Parameters<typeof codegen.migrateDocumentModel>[0],
    ) => {
      const migration = await codegen.migrateDocumentModel(options);
      const tamper = conversion.tamper;
      if (tamper === undefined || migration.kind !== "converted") {
        return migration;
      }
      return {
        ...migration,
        files: migration.files.map((file) =>
          file.path.endsWith("/v1/definition.ts") && file.after !== null
            ? { ...file, after: tamper(file.after) }
            : file,
        ),
      };
    },
    migrateRecordFormErrors: async (
      options: Parameters<typeof codegen.migrateRecordFormErrors>[0],
    ) => {
      const migration = await codegen.migrateRecordFormErrors(options);
      const tamper = conversion.tamperRecordForm;
      if (tamper === undefined || migration.kind !== "converted") {
        return migration;
      }
      return {
        ...migration,
        files: migration.files.map((file) =>
          file.after === null
            ? file
            : { ...file, after: tamper(file.path, file.after) },
        ),
      };
    },
  };
});

const REDUCER = "document-models/notes/v1/src/reducers/notes.ts";
const reducer = (
  prelude = "",
) => `import type { NotesNotesOperations } from "../../gen/notes/operations.js";
${prelude}
export const notesNotesOperations: NotesNotesOperations = {
  addNoteOperation(state, action) {
    state.notes.push({ id: action.input.id, text: action.input.text.trim() });
  },
};
`;

let project: Project | undefined;
afterEach(() => {
  conversion.tamper = undefined;
  conversion.tamperRecordForm = undefined;
  vi.unstubAllEnvs();
  project?.dispose();
});

/** A package with the schema-first Notes model, its reducer implemented. */
async function notesProject(
  prelude = "",
  fixture: "notes" | "notes-with-empty-inputs" = "notes",
): Promise<string> {
  project = createModelProject("empty", {
    "tsconfig.json": JSON.stringify({
      compilerOptions: {
        module: "nodenext",
        strict: true,
        skipLibCheck: true,
        paths: { "document-models/*": ["./document-models/*/index.ts"] },
      },
    }),
  });
  const { root } = project;
  await writeLegacyModel(root, fixture);
  const path = join(root, REDUCER);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, reducer(prelude));
  return root;
}

async function run(
  root: string,
  dryRun = false,
  dirs: string[] = [],
  renameConflictingTypes = false,
) {
  let output = "";
  const code = await migrateDocumentModels({
    projectDir: root,
    dirs,
    dryRun,
    renameConflictingTypes,
    out: (text) => void (output += text),
  });
  // What ph migrate prints names neither authoring style.
  expect(output).not.toMatch(/(schema|code)[- ]first/i);
  return { code, output };
}

/** Adds a stored Places model whose Address type has a catalog scalar's name. */
const addPlaces = (root: string) => writeLegacyModel(root, "places");

/**
 * The files of a Notes model written with defineDocumentModel that still
 * declares its operation errors in the record form `errors`.
 */
function recordFormFiles(errors: string): Record<string, string> {
  const model = "document-models/notes";
  return {
    [`${model}/index.ts`]: `import { materialize } from "document-model";
import { notesV1 } from "./v1/index.js";

export const Notes = materialize(notesV1);
`,
    [`${model}/v1/index.ts`]: `import { notesModel } from "./definition.js";
import { notesNotes } from "./modules/notes.js";

export const notesV1 = notesModel.version({ modules: [notesNotes] });
`,
    [`${model}/v1/definition.ts`]: `import { defineDocumentModel, ph } from "document-model";

export const notesModel = defineDocumentModel({
  id: "acme/notes",
  name: "Notes",
  description: "",
  extension: "",
  version: 1,
  author: { name: "Acme", website: null },
  scopes: {
    global: {
      schema: ph.object("NotesState", {
        fields: { ids: ph.list(ph.String({ required: true }), { required: true }) },
      }),
      initialValue: { ids: [] },
    },
    local: { schema: null, initialValue: {} },
  },
});
`,
    [`${model}/v1/errors.ts`]: `export class NoteExistsError extends Error {
  errorCode = "NoteExistsError";
}
`,
    [`${model}/v1/modules/notes.ts`]: `import { ph } from "document-model";
import { notesModel } from "../definition.js";
import { NoteExistsError } from "../errors.js";

export const notesNotes = notesModel.module("notes", {
  operations: ({ global }) => ({
    addNote: global({
      input: ph.input("AddNoteInput", { fields: { id: ph.String({ required: true }) } }),
      errors: ${errors},
      reduce(state, input) {
        if (state.ids.includes(input.id)) throw new NoteExistsError(input.id);
        state.ids.push(input.id);
      },
    }),
    removeNote: global({
      input: ph.input("RemoveNoteInput", { fields: { id: ph.String({ required: true }) } }),
      errors: { MissingNoteError: { code: "NO_NOTE" } },
      reduce(state, input, { errors }) {
        if (!state.ids.includes(input.id)) throw new errors.MissingNoteError(input.id);
        state.ids.splice(state.ids.indexOf(input.id), 1);
      },
    }),
  }),
});
`,
  };
}

/** `files` with a Tasks model in place of the Notes one, and the other way round. */
function asTasks(files: Readonly<Record<string, string>>) {
  const words: Record<string, string> = {
    note: "task",
    Note: "Task",
    NOTE: "TASK",
    task: "note",
    Task: "Note",
  };
  const swap = (text: string) =>
    text.replace(/note|Note|NOTE|task|Task/g, (word) => words[word]);
  return Object.fromEntries(
    Object.entries(files).map(([path, text]) => [swap(path), swap(text)]),
  );
}

/** A package with the record-form Notes model, and `files` on top. */
function recordFormProject(
  errors: string,
  files: Readonly<Record<string, string>> = {},
): string {
  project = createModelProject("empty", {
    ...recordFormFiles(errors),
    ...files,
  });
  return project.root;
}

const NOTES_MODULE = "document-models/notes/v1/modules/notes.ts";
const RECORD = `{ NoteExistsError: { code: "NOTE_EXISTS" } }`;

/** Edits a file of the project. */
function edit(root: string, path: string, change: (text: string) => string) {
  const file = join(root, path);
  const before = readFileSync(file, "utf8");
  const after = change(before);
  if (after === before) throw new Error(`nothing to edit in ${path}`);
  writeFileSync(file, after);
}

describe("ph migrate --document-models", () => {
  it.each([
    ["malformed", '{"compilerOptions":{"paths":'],
    ["invalid target", '{"compilerOptions":{"paths":{"lib":null}}}'],
    ["inherited", '{"extends":"./base.json"}'],
    ["missing base", '{"extends":"./absent.json"}'],
    ["missing package", '{"extends":["./valid.json","@acme/config/base"]}'],
    ["circular", '{"extends":"./tsconfig.json"}'],
    ["scalar paths", '{"compilerOptions":{"paths":"./lib"}}'],
  ])(
    "leaves the source untouched when tsconfig is %s",
    async (kind, config) => {
      const root = await notesProject();
      writeFileSync(join(root, "valid.json"), "{}");
      writeFileSync(join(root, "tsconfig.json"), config);
      writeFileSync(join(root, "base.json"), '{"compilerOptions":{"paths":');
      const before = snapshot(root);
      for (const dryRun of [true, false]) {
        const result = await run(root, dryRun);
        expect(result.code).toBe(1);
        expect(result.output).toContain("tsconfig.json");
        expect(result.output).not.toMatch(
          /Debug Failure|TypeError|not a function/,
        );
        if (kind === "inherited") expect(result.output).toContain("base.json");
        if (kind === "missing base")
          expect(result.output).toContain("absent.json");
        if (kind === "missing package")
          expect(result.output).toContain("@acme/config/base");
        expect(snapshot(root)).toEqual(before);
      }
    },
  );

  it.each(["dist", "build"])(
    "refuses a model alias whose runtime condition loads a different file in %s",
    async (outputDir) => {
      const root = await notesProject();
      const source = "./document-models/notes/v1/gen/creators.ts";
      const runtime = `./${outputDir}/creators.js`;
      writeFileSync(
        join(root, "package.json"),
        JSON.stringify({
          name: "ph-fixture-model-project",
          type: "module",
          exports: {
            "./document-models/notes/v1/gen/creators": {
              types: source,
              node: runtime,
              default: source,
            },
          },
        }),
      );
      mkdirSync(join(root, outputDir));
      writeFileSync(
        join(root, runtime),
        "export const addNote = () => 'runtime';\n",
      );
      writeFileSync(
        join(root, "consumer.ts"),
        'export { addNote } from "ph-fixture-model-project/document-models/notes/v1/gen/creators";\n',
      );
      const before = snapshot(root);
      for (const dryRun of [true, false]) {
        const result = await run(root, dryRun);
        expect(result.code).toBe(1);
        expect(result.output).toContain(
          'consumer.ts:1: The re-export of "ph-fixture-model-project/document-models/notes/v1/gen/creators" resolves to ',
        );
        expect(result.output).toContain("through a mapping it cannot rewrite");
        expect(snapshot(root)).toEqual(before);
      }
    },
    120_000,
  );

  it.each([
    "package import",
    "conditional import",
    "tsconfig path",
    "redirected generated alias",
  ])(
    "refuses an unrewriteable %s before deleting its model target",
    async (kind) => {
      const root = await notesProject();
      const target = "./document-models/notes/v1/gen/creators.ts";
      let specifier = "#legacy";
      if (kind.includes("import")) {
        const path = join(root, "package.json");
        const pkg = {
          name: "ph-fixture-model-project",
          version: "0.0.0",
          private: true,
          type: "module",
          imports: {
            "#legacy":
              kind === "conditional import"
                ? { custom: target, default: "./other-creators.ts" }
                : target,
          },
        };
        writeFileSync(path, JSON.stringify(pkg));
      } else {
        specifier =
          kind === "tsconfig path"
            ? "legacy-creators"
            : "document-models/notes/v1/gen/creators";
        const path = join(root, "tsconfig.json");
        const config = {
          compilerOptions: {
            module: "nodenext",
            strict: true,
            skipLibCheck: true,
            paths: {
              "document-models/*": ["./document-models/*/index.ts"],
              [specifier]: [
                kind === "tsconfig path" ? target : "./other-creators.ts",
              ],
            },
          },
        };
        writeFileSync(path, JSON.stringify(config));
      }
      writeFileSync(
        join(root, "other-creators.ts"),
        "export const addNote = (input: unknown) => ({ input });\n",
      );
      writeFileSync(
        join(root, "consumer.ts"),
        `export { addNote } from ${JSON.stringify(specifier)};\n`,
      );
      const before = snapshot(root);
      for (const dryRun of [true, false]) {
        const result = await run(root, dryRun);
        expect(result.code).toBe(1);
        expect(result.output).toContain(
          `consumer.ts:1: The re-export of ${JSON.stringify(specifier)} resolves to `,
        );
        expect(result.output).toContain("through a mapping it cannot rewrite");
        expect(snapshot(root)).toEqual(before);
      }
    },
    120_000,
  );

  it("stops before converting a model if the generated package entry is linked", async ({
    skip,
  }) => {
    const root = await notesProject();
    const target = join(root, "saved.ts");
    const link = join(root, "index.ts");
    const original =
      "/** This file is auto-generated and updated by codegen */\nexport { indexes } from './document-models/index.js';\n";
    writeFileSync(target, original);
    rmSync(link, { force: true });
    linkProjectFile(target, link, skip);
    const before = snapshot(root);
    for (const dryRun of [true, false]) {
      const result = await run(root, dryRun);
      expect(result.code).toBe(1);
      expect(result.output).toContain("index.ts is a symbolic link");
      expect(snapshot(root)).toEqual(before);
      expect(readFileSync(target, "utf8")).toBe(original);
    }
  });

  it("names a linked models directory before planning a migration", async () => {
    const root = await notesProject();
    symlinkSync(
      join(root, "document-models"),
      join(root, "models"),
      "junction",
    );
    writeFileSync(
      join(root, "powerhouse.config.json"),
      JSON.stringify({ documentModelsDir: "./models" }),
    );
    const before = snapshot(root);
    for (const preview of [true, false]) {
      const { code, output } = await run(root, preview);
      expect(code).toBe(1);
      expect(output).toContain("models is a symbolic link");
      expect(output).toContain("documentModelsDir");
      expect(snapshot(root)).toEqual(before);
    }
  });

  it("uses the on-disk spelling of the models directory for migration", async ({
    skip,
  }) => {
    const root = await notesProject();
    if (!existsSync(join(root, "DOCUMENT-MODELS")))
      return skip("case-sensitive volume");
    writeFileSync(
      join(root, "powerhouse.config.json"),
      JSON.stringify({ documentModelsDir: "./DOCUMENT-MODELS" }),
    );
    const before = snapshot(root);
    const preview = await run(root, true);
    expect(preview.code, preview.output).toBe(0);
    expect(snapshot(root)).toEqual(before);
    const migrated = await run(root);
    expect(migrated.code, migrated.output).toBe(0);
    expect(
      existsSync(join(root, "document-models/notes/v1/definition.ts")),
    ).toBe(true);
  }, 120_000);

  it.for(["file", "directory", "manifest"] as const)(
    "refuses a symlinked output %s without overwriting its authored target",
    { timeout: 120_000 },
    async (kind, { skip }) => {
      const root = await notesProject();
      const version = join(root, "document-models/notes/v1");
      const target =
        kind === "manifest"
          ? join(root, "authored-manifest.json")
          : kind === "file"
            ? join(version, "authored-definition.ts")
            : join(version, "custom-modules/notes.ts");
      const link =
        kind === "manifest"
          ? join(root, "powerhouse.manifest.json")
          : join(version, kind === "file" ? "definition.ts" : "modules");
      const authored =
        kind === "manifest"
          ? readFileSync(link, "utf8")
          : "export const authored = 42;\n";
      mkdirSync(dirname(target), { recursive: true });
      writeFileSync(target, authored);
      if (kind === "manifest") rmSync(link);
      if (kind === "directory") symlinkSync(dirname(target), link, "junction");
      else linkProjectFile(target, link, skip);
      const before = snapshot(root);
      const linkedTo = readlinkSync(link);
      const preview = await run(root, true);
      expect(preview.code).toBe(1);
      expect(preview.output).toContain("symbolic link");
      expect(snapshot(root)).toEqual(before);
      const result = await run(root);
      expect(readFileSync(target, "utf8")).toBe(authored);
      expect(result.code).toBe(1);
      expect(result.output).toContain("symbolic link");
      expect(snapshot(root)).toEqual(before);
      expect(readlinkSync(link)).toBe(linkedTo);
    },
  );

  it("converts the model, checks every version against its stored definition and regenerates the barrels", async () => {
    const root = await notesProject();
    const { code, output } = await run(root);
    expect(output).toContain(
      "document-models/notes: converted acme/notes (versions 1); every version keeps its definition",
    );
    expect(output).toContain("Regenerated");
    expect(code).toBe(0);
    expect(existsSync(join(root, "document-models/notes/notes.json"))).toBe(
      false,
    );
    expect(existsSync(join(root, "document-models/notes/v1/gen"))).toBe(false);
    expect(
      readFileSync(
        join(root, "document-models/notes/v1/modules/notes.ts"),
        "utf8",
      ),
    ).toContain("text: action.input.text.trim()");
    expect(
      readFileSync(join(root, "document-models/document-models.ts"), "utf8"),
    ).not.toContain("module.js");
    expect((await check(root, true)).code).toBe(0);

    expect(await run(root)).toEqual({
      code: 0,
      output: "No legacy document models to convert.\n",
    });
    expect(await run(root, false, ["notes"])).toEqual({
      code: 0,
      output:
        "document-models/notes: not a legacy document model; nothing to convert\n",
    });
  }, 240_000);

  it("converts an operation without input, and keeps a nested input that has only _empty", async () => {
    const root = await notesProject("", "notes-with-empty-inputs");
    const reducers = join(root, REDUCER);
    writeFileSync(
      reducers,
      readFileSync(reducers, "utf8").replace(
        /\n};\n$/,
        "\n  clearNotesOperation(state) {\n    state.notes = [];\n  },\n  markNotesOperation() {},\n};\n",
      ),
    );
    const { code, output } = await run(root);
    expect(output).toContain(
      "document-models/notes: converted acme/notes (versions 1); every version keeps its definition",
    );
    expect(code).toBe(0);
    const definition = readFileSync(
      join(root, "document-models/notes/v1/definition.ts"),
      "utf8",
    );
    expect(definition).toContain('ph.input("ClearNotesInput", { fields: {} })');
    expect(definition).toContain("fields: { _empty: ph.Boolean() }");
    expect((await check(root, true)).code).toBe(0);
  }, 240_000);

  it("converts a model beside a stored file that is not a model, and still regenerates the barrels", async () => {
    const root = await notesProject();
    const bad = join(root, "document-models/zbad/zbad.json");
    mkdirSync(dirname(bad), { recursive: true });
    writeFileSync(bad, "null");
    const { code, output } = await run(root);
    expect(output).toContain("document-models/notes: converted acme/notes");
    expect(output).toContain(
      "document-models/zbad: not converted\n  document-models/zbad/zbad.json: document-models/zbad/zbad.json is not a stored document model",
    );
    expect(output).toContain("Regenerated");
    expect(code).toBe(1);
    expect(readFileSync(bad, "utf8")).toBe("null");
    expect(
      readFileSync(join(root, "document-models/index.ts"), "utf8"),
    ).not.toContain("module.js");
    rmSync(dirname(bad), { recursive: true });
    expect((await check(root, true)).code).toBe(0);
  }, 240_000);

  it.each([
    {
      dirs: ["src/notes"],
      output:
        "src/notes: not a directory of document-models/. Name a model directory, such as document-models/notes.\n",
    },
    {
      dirs: ["missing"],
      output:
        "document-models/missing: not found. Name a directory of document-models/ that holds a document model.\n",
    },
  ])(
    "refuses $dirs without converting anything",
    async ({ dirs, output }) => {
      const root = await notesProject();
      const before = snapshot(root, join(root, "document-models"));
      expect(await run(root, false, dirs)).toEqual({ code: 1, output });
      expect(snapshot(root, join(root, "document-models"))).toEqual(before);
    },
    240_000,
  );

  it("converts a model whose stored specification is gone from its generated code", async () => {
    const root = await notesProject();
    const stored = join(root, "document-models/notes/notes.json");
    rmSync(stored);
    const note =
      "Note: document-models/notes has no notes.json, so its specification was read from document-models/notes/v1/gen/document-model.ts, which an earlier ph generate wrote from it.\n";
    const preview = await run(root, true, ["notes"]);
    expect(preview.code).toBe(0);
    expect(preview.output).toContain(note);
    expect(preview.output).not.toContain("a/document-models/notes/notes.json");

    const before = snapshot(root, join(root, "document-models"));
    conversion.tamper = (definition) => {
      const changed = definition.replace(
        "text: ph.String(",
        "body: ph.String(",
      );
      if (changed === definition) throw new Error("no Note.text to rename");
      return changed;
    };
    const refused = await run(root);
    expect(refused.output).toContain(
      "document-models/notes: not converted; its files are restored.",
    );
    expect(refused.code).toBe(1);
    expect(snapshot(root, join(root, "document-models"))).toEqual(before);
    conversion.tamper = undefined;

    const { code, output } = await run(root);
    expect(output).toContain(
      "document-models/notes: converted acme/notes (versions 1); every version keeps its definition",
    );
    expect(output).toContain(note);
    expect(code).toBe(0);
    expect(existsSync(stored)).toBe(false);
    expect(existsSync(join(root, "document-models/notes/v1/gen"))).toBe(false);
    expect((await check(root, true)).code).toBe(0);
  }, 240_000);

  it("says it could not check a directory whose entry does not load", async () => {
    const root = await notesProject();
    const entry = join(root, "document-models/broken/index.ts");
    mkdirSync(dirname(entry), { recursive: true });
    writeFileSync(entry, 'throw new Error("broken entry");\n');
    const { code, output } = await run(root, false, ["broken"]);
    expect(output).toContain("document-models/broken: not checked.");
    expect(output).toContain("broken entry");
    expect(output).not.toContain("not a legacy document model");
    expect(code).toBe(1);
  }, 240_000);

  it("refuses a hand-written legacy document model and says why", async () => {
    const root = await notesProject();
    const entry = join(root, "document-models/hand/index.ts");
    mkdirSync(dirname(entry), { recursive: true });
    writeFileSync(
      entry,
      `export const handDocumentModelModule = {
  version: 1,
  documentModel: {
    global: { id: "acme/hand", name: "Hand", extension: "", description: "", author: { name: "", website: null }, specifications: [] },
  },
  reducer: (document: unknown) => document,
  actions: {},
  utils: {},
};
`,
    );
    const before = snapshot(root, dirname(entry));
    const refusal =
      "document-models/hand: not converted\n  document-models/hand/index.ts: It exports acme/hand, a legacy document model with no hand.json and no generated code, such as one written by hand. ph migrate converts a legacy document model from the code ph generate wrote for it, one reducer per operation.\n    Write the model with defineDocumentModel, keeping its document type, state and operations. If it comes from a package, upgrade that package instead.\n";
    expect(await run(root, false, ["hand"])).toEqual({
      code: 1,
      output: refusal,
    });
    const { code, output } = await run(root);
    expect(output).toContain(refusal);
    expect(output).toContain(
      "document-models/notes: converted acme/notes (versions 1); every version keeps its definition",
    );
    expect(code).toBe(1);
    expect(snapshot(root, dirname(entry))).toEqual(before);
  }, 240_000);

  it("refuses exactly the directories the project loader lists as hand-written", async () => {
    const root = await notesProject();
    const entry = join(root, "document-models/hand/index.ts");
    mkdirSync(dirname(entry), { recursive: true });
    writeFileSync(
      entry,
      `export const handDocumentModelModule = {
  version: 1,
  documentModel: {
    global: { id: "acme/hand", name: "Hand", extension: "", description: "", author: { name: "", website: null }, specifications: [] },
  },
  reducer: (document: unknown) => document,
  actions: {},
  utils: {},
};
`,
    );
    const handWritten = await readProjectDefinitions(root, (project) =>
      project.legacyDocumentModels.flatMap((model) =>
        model.layout === "hand-written"
          ? [{ directory: model.directory, documentTypes: model.documentTypes }]
          : [],
      ),
    );
    expect(handWritten).toEqual([
      { directory: "./document-models/hand", documentTypes: ["acme/hand"] },
    ]);
    const { code, output } = await run(root, true, ["hand"]);
    expect(code).toBe(1);
    expect(output).toContain(
      "It exports acme/hand, a legacy document model with no hand.json and no generated code",
    );
  }, 240_000);

  it("converts a named directory, named twice and with a trailing slash, beside a broken model it leaves alone", async () => {
    const root = await notesProject();
    const broken = join(root, "document-models/broken/broken.json");
    mkdirSync(dirname(broken), { recursive: true });
    writeFileSync(
      broken,
      storedModel("acme/broken", "Broken", {
        globalSchema: "type BrokenState {\n  title: Missing\n}",
      }),
    );
    const { code, output } = await run(root, false, [
      "document-models/notes/",
      "notes",
    ]);
    expect(output).toContain(
      "document-models/notes: converted acme/notes (versions 1); every version keeps its definition",
    );
    expect(code).toBe(0);
  }, 240_000);

  it("converts the models it can, and renames a type off a scalar's name only when asked", async () => {
    const root = await notesProject();
    await addPlaces(root);
    const places = join(root, "document-models/places");
    const before = snapshot(root, places);

    const refused = await run(root);
    expect(refused.output).toContain(
      "document-models/notes: converted acme/notes",
    );
    expect(refused.output).toContain(
      "declares a type named Address, which is also a Powerhouse catalog scalar",
    );
    expect(refused.output).toContain("--rename-conflicting-types");
    expect(refused.code).toBe(1);
    expect(snapshot(root, places)).toEqual(before);

    const renamed = await run(root, false, [], true);
    expect(renamed.output).toContain(
      "document-models/places: converted acme/places (versions 1); every version keeps its definition",
    );
    expect(renamed.output).toContain(
      "Note: Version 1: the GraphQL type Address is now PlacesAddress",
    );
    expect(renamed.code).toBe(0);
    expect(readFileSync(join(places, "v1/definition.ts"), "utf8")).toContain(
      'ph.object("PlacesAddress"',
    );
    expect((await check(root, true)).code).toBe(0);
  }, 240_000);

  it("converts nothing when the project's document-model is older than ph-cli", async () => {
    const root = await notesProject();
    vi.stubEnv("WORKSPACE_VERSION", "999.0.0");
    const before = snapshot(root, join(root, "document-models"));
    const { code, output } = await run(root);
    expect(output).toContain(
      "No legacy document model was converted. This project has document-model",
    );
    expect(output).toContain("Run ph migrate 999.0.0");
    expect(code).toBe(1);
    expect(snapshot(root, join(root, "document-models"))).toEqual(before);

    const preview = await run(root, true);
    expect(preview.output).toContain(
      "Until then, a real run converts nothing.",
    );
    expect(preview.output).toContain("would convert acme/notes");
  }, 240_000);

  it.each([
    { dirs: [], dryRun: false },
    { dirs: ["notes"], dryRun: false },
    { dirs: ["places"], dryRun: false },
    { dirs: [], dryRun: true },
  ])(
    "stops before any write when a model is on the unversioned (5.x) layout, with %o",
    async ({ dirs, dryRun }) => {
      const root = await notesProject();
      await addPlaces(root);
      const places = join(root, "document-models/places");
      for (const name of ["src", "gen"]) {
        renameSync(join(places, "v1", name), join(places, name));
      }
      rmSync(join(places, "v1"), { recursive: true });
      const before = snapshot(root);

      const refused = run(root, dryRun, dirs);

      await expect(refused).rejects.toThrow(
        "5.x layout (no v1/src/ folder): places.",
      );
      await expect(refused).rejects.toThrow("ph-cli@6.2.4 migrate 6.2.4");
      expect(snapshot(root)).toEqual(before);
    },
    240_000,
  );

  it("converts nothing when a barrel holds a statement codegen did not write", async () => {
    const root = await notesProject();
    const barrel = join(root, "document-models/index.ts");
    writeFileSync(
      barrel,
      `${readFileSync(barrel, "utf8")}export const custom = 42;\n`,
    );
    const before = snapshot(root, join(root, "document-models"));
    const { code, output } = await run(root);
    expect(code).toBe(1);
    expect(output).toContain("No legacy document model was converted.");
    expect(output).toContain("export const custom = 42;");
    expect(snapshot(root, join(root, "document-models"))).toEqual(before);
  }, 240_000);

  it("replaces the barrel statement older codegen wrote for the model it converts", async () => {
    const root = await notesProject();
    const barrel = join(root, "document-models/index.ts");
    writeFileSync(
      barrel,
      `${readFileSync(barrel, "utf8")}export { module as LegacyNotes } from "./notes/index.js";\n`,
    );
    const { code, output } = await run(root);
    expect(output).toContain("document-models/notes: converted acme/notes");
    expect(code).toBe(0);
    expect(readFileSync(barrel, "utf8")).not.toContain("LegacyNotes");
  }, 240_000);

  it("restores every file when the converted model loads with a different definition", async () => {
    const root = await notesProject();
    const files = snapshot(root, join(root, "document-models"));
    conversion.tamper = (definition) => {
      const changed = definition.replace(
        "text: ph.String(",
        "body: ph.String(",
      );
      if (changed === definition) throw new Error("no Note.text to rename");
      return changed;
    };
    const { code, output } = await run(root);
    expect(output).toContain(
      "document-models/notes: not converted; its files are restored.",
    );
    expect(output).toContain(
      "Version 1 of the converted model has a different definition:",
    );
    expect(output).toContain("Note.fields");
    expect(output).not.toContain("Regenerated");
    expect(code).toBe(1);
    expect(snapshot(root, join(root, "document-models"))).toEqual(files);
  }, 240_000);

  it("rewrites a model's record-form errors to ph.error declarations, keeping its definition and error ids", async () => {
    const root = recordFormProject(
      `{ NoteExistsError: { code: "NOTE_EXISTS", description: "The id is taken" } }`,
    );
    const models = join(root, "document-models");
    const before = snapshot(root, models);
    const preview = await run(root, true);
    expect(preview.output).toContain(
      "document-models/notes: would rewrite the record-form errors of acme/notes (versions 1) to ph.error declarations, if every version keeps its definition and error ids when loaded",
    );
    expect(preview.output).toContain(
      "+++ b/document-models/notes/v1/errors.ts",
    );
    expect(preview.code).toBe(0);
    expect(snapshot(root, models)).toEqual(before);

    const { code, output } = await run(root);
    expect(output).toContain(
      "document-models/notes: rewrote the record-form errors of acme/notes (versions 1) to ph.error declarations; every version keeps its definition and error ids",
    );
    expect(output).toContain(
      'Note: Version 1 of acme/notes: rejections now report the codes the operations declare, where the classes in v1/errors.ts reported others: NoteExistsError "NoteExistsError" → "NOTE_EXISTS".',
    );
    expect(preview.output).not.toContain("No legacy document model");
    expect(output).not.toContain("No legacy document model");
    expect(code).toBe(0);
    expect(readFileSync(join(models, "notes/v1/errors.ts"), "utf8")).toContain(
      'export const NoteExistsError = ph.error("NoteExistsError"',
    );
    expect((await check(root, true)).code).toBe(0);

    const rewritten = snapshot(root, models);
    expect(await run(root)).toEqual({
      code: 0,
      output: "No legacy document models to convert.\n",
    });
    expect(await run(root, false, ["notes"])).toEqual({
      code: 0,
      output:
        "document-models/notes: not a legacy document model; nothing to convert\n",
    });
    expect(snapshot(root, models)).toEqual(rewritten);
  }, 240_000);

  it("refuses a record-form code a ph.error declaration cannot keep, before writing, in the dry run too", async () => {
    // Without a code, the record form stores the key as the code.
    const root = recordFormProject("{ NoteExistsError: {} }");
    const models = join(root, "document-models");
    const before = snapshot(root, models);
    for (const dryRun of [true, false]) {
      const { code, output } = await run(root, dryRun);
      expect(output).toContain(
        'document-models/notes: not converted\n  document-models/notes/v1/modules/notes.ts:9: Version 1 of acme/notes: operation addNote declares error NoteExistsError with the code "NoteExistsError", which is not SCREAMING_SNAKE_CASE.\n    Set code: "NOTE_EXISTS_ERROR" (or another SCREAMING_SNAKE_CASE code) on NoteExistsError in each operation that declares it, then migrate again. Rejections then report that code instead of "NoteExistsError".',
      );
      expect(code).toBe(1);
    }
    expect(snapshot(root, models)).toEqual(before);
  }, 240_000);

  it("restores a record-form rewrite that changes an error id, and says why", async () => {
    const root = recordFormProject(
      `{ NoteExistsError: { code: "NOTE_EXISTS" } }`,
    );
    const models = join(root, "document-models");
    const before = snapshot(root, models);
    // The camelCase module key is the same, so only the derived ids change.
    conversion.tamperRecordForm = (path, text) => {
      if (!path.endsWith("/v1/modules/notes.ts")) return text;
      const changed = text.replace('.module("notes",', '.module("Notes",');
      if (changed === text) throw new Error("no notes module to rename");
      return changed;
    };

    const { code, output } = await run(root);

    expect(output).toContain(
      "document-models/notes: not rewritten; its files are restored. Version 1 of the converted model has a different definition:",
    );
    expect(output).toMatch(
      /error id of notes\.addNote\.NoteExistsError: stored "[^"]+", converted undefined/,
    );
    expect(output).toMatch(
      /error id of Notes\.addNote\.NoteExistsError: stored undefined, converted "[^"]+"/,
    );
    expect(output).not.toContain("rewrote the record-form errors");
    expect(code).toBe(1);
    expect(snapshot(root, models)).toEqual(before);
  }, 240_000);

  it.each([
    ["code", '"NOTE_EXISTS"', '"NOTE_TAKEN"', 'code: stored "NOTE_EXISTS"'],
    [
      "description",
      '"The id is taken"',
      '"Taken"',
      'description: stored "The id is taken"',
    ],
  ])(
    "restores a record-form rewrite that changes an error's %s",
    async (_, from, to, difference) => {
      const root = recordFormProject(
        `{ NoteExistsError: { code: "NOTE_EXISTS", description: "The id is taken" } }`,
      );
      const models = join(root, "document-models");
      const before = snapshot(root, models);
      conversion.tamperRecordForm = (path, text) =>
        path.endsWith("/v1/errors.ts") ? text.replace(from, to) : text;

      const { code, output } = await run(root);

      expect(output).toContain(
        "document-models/notes: not rewritten; its files are restored. Version 1 of the converted model has a different definition:",
      );
      expect(output).toContain(difference);
      expect(code).toBe(1);
      expect(snapshot(root, models)).toEqual(before);
    },
    240_000,
  );

  it("restores a record-form rewrite of a model that declares an error in both forms", async () => {
    const root = recordFormProject(RECORD);
    const models = join(root, "document-models");
    edit(
      root,
      "document-models/notes/v1/errors.ts",
      (text) =>
        `import { ph } from "document-model";\n\nexport const Taken = ph.error("NoteExistsError", { code: "NOTE_EXISTS" });\n\n${text}`,
    );
    edit(root, NOTES_MODULE, (text) =>
      text
        .replace(
          'import { NoteExistsError } from "../errors.js";',
          'import { NoteExistsError, Taken } from "../errors.js";',
        )
        .replace(
          'errors: { MissingNoteError: { code: "NO_NOTE" } },',
          "errors: [Taken],",
        )
        .replace("throw new errors.MissingNoteError(input.id)", "return"),
    );
    const before = snapshot(root, models);

    const { code, output } = await run(root);

    expect(output).toContain(
      "document-models/notes: not rewritten; its files are restored. The converted model does not pass ph model check:",
    );
    expect(output).toContain("NoteExistsError");
    expect(code).toBe(1);
    expect(snapshot(root, models)).toEqual(before);
  }, 240_000);

  it("names a version the model does not export, whose rewrite it cannot check", async () => {
    const files = recordFormFiles(RECORD);
    const root = recordFormProject(
      RECORD,
      Object.fromEntries(
        Object.entries(files)
          .filter(([path]) => path.includes("/v1/"))
          .map(([path, text]) => [
            path.replace("/v1/", "/v2/"),
            text.replace("version: 1", "version: 2"),
          ]),
      ),
    );
    const before = snapshot(root, join(root, "document-models"));

    const { code, output } = await run(root);

    expect(output).toContain(
      "document-models/notes: not rewritten. document-models/notes does not export version 2 of acme/notes, so the rewrite could not be checked. Export it from document-models/notes/index.ts, or rewrite its records by hand, then migrate again.",
    );
    expect(code).toBe(1);
    expect(snapshot(root, join(root, "document-models"))).toEqual(before);
  }, 240_000);

  it("prints why a model does not load without its recorded errors", async () => {
    const root = recordFormProject(RECORD);
    const models = join(root, "document-models");
    edit(
      root,
      NOTES_MODULE,
      (text) => `${text}\nthrow new Error("broken module");\n`,
    );
    const before = snapshot(root, models);

    const { code, output } = await run(root);

    expect(output).toContain(
      "document-models/notes: not rewritten. Version 1 of acme/notes could not be loaded without its recorded errors, so the rewrite could not be checked:\n",
    );
    expect(output).toContain("broken module");
    expect(output).not.toContain("ph migrate --document-models");
    expect(code).toBe(1);
    expect(snapshot(root, models)).toEqual(before);
  }, 240_000);

  it.each(["beside a record it reads", "alone"])(
    "says how to rewrite a record it cannot read by hand, %s",
    async (position) => {
      const root = recordFormProject(RECORD);
      const models = join(root, "document-models");
      let shared = "";
      edit(root, NOTES_MODULE, (text) =>
        text
          .replace(/input: (ph\.input\("RemoveNoteInput".*),\n/, (_, input) => {
            shared = `const shared = { input: ${input} };\n\n`;
            return "...shared,\n";
          })
          .replace("export const", () => `${shared}export const`)
          .replace(
            `errors: ${RECORD},`,
            position === "alone" ? "" : `errors: ${RECORD},`,
          ),
      );
      const before = snapshot(root, models);

      const { code, output } = await run(root);

      expect(output).toContain(
        'these operations declare a record: "removeNote".',
      );
      expect(output).toContain(
        "ph migrate cannot rewrite these records: it reads the ones written inline, beside input and reduce, in the .ts files of document-models/notes. It doesn't follow symbolic links. If another model declares them, migrate that model first. Otherwise declare each error with ph.error and list its class, as in errors: [ItemNotFound].",
      );
      expect(output).not.toContain("Run ph migrate --document-models");
      expect(code).toBe(1);
      expect(snapshot(root, models)).toEqual(before);
    },
    240_000,
  );

  it("rewrites models whose modules import each other in one run", async () => {
    const notes = recordFormFiles(RECORD);
    notes[NOTES_MODULE] =
      `import { taskLimit } from "../../../tasks/v1/modules/tasks.js";\n${notes[NOTES_MODULE].replace("state.ids.push(", "if (state.ids.length < taskLimit) state.ids.push(")}\nexport const noteLimit = 9;\n`;
    const root = recordFormProject(RECORD, { ...notes, ...asTasks(notes) });

    expect((await run(root, true)).code).toBe(0);
    const { code, output } = await run(root);

    for (const name of ["notes", "tasks"]) {
      expect(output).toContain(
        `document-models/${name}: rewrote the record-form errors of acme/${name} (versions 1) to ph.error declarations; every version keeps its definition and error ids`,
      );
    }
    expect(code).toBe(0);
    expect((await check(root, true)).code).toBe(0);
  }, 240_000);

  it("rewrites a copy of a module no version includes beside the module that replaced it", async () => {
    const root = recordFormProject(RECORD, {
      "document-models/notes/v1/taken.ts": `import { ph } from "document-model";

export const Taken = ph.error("Taken");
`,
      // No version includes this copy.
      "document-models/notes/v1/modules/draft.ts":
        recordFormFiles(RECORD)[NOTES_MODULE],
    });
    edit(root, NOTES_MODULE, (text) =>
      text
        .replace(
          'import { NoteExistsError } from "../errors.js";',
          'import { NoteExistsError } from "../errors.js";\nimport { Taken } from "../taken.js";',
        )
        .replace(/errors: \{.*\},\n/g, "errors: [Taken],\n")
        .replace("throw new errors.MissingNoteError(input.id)", "return"),
    );
    const module = readFileSync(join(root, NOTES_MODULE), "utf8");

    const { code, output } = await run(root);

    expect(output).toContain("document-models/notes: rewrote");
    expect(code).toBe(0);
    expect(readFileSync(join(root, NOTES_MODULE), "utf8")).toBe(module);
  }, 240_000);

  it("rewrites a module that two versions share, beside a record of the second", async () => {
    const files = recordFormFiles(RECORD);
    const model = "document-models/notes";
    const root = recordFormProject(RECORD, {
      [NOTES_MODULE]: files[NOTES_MODULE].replace(
        "export const notesNotes = notesModel.module(",
        "export const buildNotes = (model: typeof notesModel) => model.module(",
      ),
      [`${model}/v1/index.ts`]: `import { notesModel } from "./definition.js";
import { buildNotes } from "./modules/notes.js";

export const notesV1 = notesModel.version({ modules: [buildNotes(notesModel)] });
`,
      [`${model}/v2/definition.ts`]: files[`${model}/v1/definition.ts`].replace(
        "version: 1",
        "version: 2",
      ),
      [`${model}/v2/index.ts`]: `import { buildNotes } from "../v1/modules/notes.js";
import { notesModel } from "./definition.js";
import { notesTags } from "./modules/tags.js";

export const notesV2 = notesModel.version({
  modules: [buildNotes(notesModel as never), notesTags],
});
`,
      [`${model}/v2/modules/tags.ts`]: `import { ph } from "document-model";
import { notesModel } from "../definition.js";

export const notesTags = notesModel.module("tags", {
  operations: ({ global }) => ({
    tagNote: global({
      input: ph.input("TagNoteInput", { fields: { id: ph.String({ required: true }) } }),
      errors: { TagTakenError: { code: "TAG_TAKEN" } },
      reduce() {},
    }),
  }),
});
`,
      [`${model}/upgrades/index.ts`]: `import type { UpgradeManifest } from "document-model";

export const notesUpgradeManifest: UpgradeManifest<readonly [1, 2]> = {
  documentType: "acme/notes",
  latestVersion: 2,
  supportedVersions: [1, 2],
  upgrades: {
    v2: { toVersion: 2, description: "", upgradeReducer: (document) => document },
  },
};
`,
      [`${model}/index.ts`]: `import { defineDocumentModelFamily, materialize } from "document-model";
import { notesUpgradeManifest } from "./upgrades/index.js";
import { notesV1 } from "./v1/index.js";
import { notesV2 } from "./v2/index.js";

const family = materialize(
  defineDocumentModelFamily({
    versions: [notesV1, notesV2],
    upgradeManifest: notesUpgradeManifest,
  }),
);

export const NotesV1 = family.at(1);
export const Notes = family.at(2);
`,
    });
    const { code, output } = await run(root);
    expect(output).toContain(
      "document-models/notes: rewrote the record-form errors of acme/notes (versions 1, 2)",
    );
    expect(code).toBe(0);
    expect((await check(root, true)).code).toBe(0);
  }, 240_000);

  it("rewrites models that use each other's modules", async () => {
    const notes = recordFormFiles(RECORD);
    notes["document-models/notes/v1/extra.ts"] =
      `import { ph } from "document-model";
import type { notesModel } from "./definition.js";

export const noteExtra = (model: typeof notesModel) => model.module("note-extra", {
  operations: ({ global }) => ({
    pinNote: global({
      input: ph.input("PinNoteInput", { fields: { id: ph.String({ required: true }) } }),
      errors: { NotePinnedError: { code: "NOTE_PINNED" } },
      reduce() {},
    }),
  }),
});
`;
    notes["document-models/notes/v1/index.ts"] =
      `import { taskExtra } from "../../tasks/v1/extra.js";
import { notesModel } from "./definition.js";
import { notesNotes } from "./modules/notes.js";

export const notesV1 = notesModel.version({ modules: [notesNotes, taskExtra(notesModel as never)] });
`;
    const root = recordFormProject(RECORD, { ...notes, ...asTasks(notes) });

    const { code, output } = await run(root);

    for (const name of ["notes", "tasks"]) {
      expect(output).toContain(`document-models/${name}: rewrote`);
    }
    expect(code).toBe(0);
    expect((await check(root, true)).code).toBe(0);
  }, 240_000);

  it("converts a legacy model once every record-form model beside it loads", async () => {
    const root = await notesProject();
    const models = join(root, "document-models");
    // The record omits its code, which the rewrite refuses.
    for (const [path, text] of Object.entries(
      asTasks(recordFormFiles("{ NoteExistsError: {} }")),
    )) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    const before = snapshot(root, models);

    for (const dirs of [[], ["notes"]]) {
      expect((await run(root, true, dirs)).output).toContain(
        "Note: A real run converts no legacy document model until the record-form errors of ./document-models/tasks/index.ts are rewritten.",
      );
      const refused = await run(root, false, dirs);
      expect(refused.output).toContain(
        "No legacy document model was converted. The document-models barrels are regenerated from every model, and ./document-models/tasks/index.ts cannot load while its operations declare their errors as a record.",
      );
      expect(refused.code).toBe(1);
      expect(snapshot(root, models)).toEqual(before);
    }

    edit(root, "document-models/tasks/v1/modules/tasks.ts", (text) =>
      text.replace(
        "{ TaskExistsError: {} }",
        '{ TaskExistsError: { code: "TASK_EXISTS" } }',
      ),
    );
    const { code, output } = await run(root);
    expect(output).toContain(
      "document-models/tasks: rewrote the record-form errors of acme/tasks (versions 1)",
    );
    expect(output).toContain("document-models/notes: converted acme/notes");
    expect(output).toContain("Regenerated document-models/");
    expect(code).toBe(0);
    expect((await check(root, true)).code).toBe(0);
  }, 240_000);

  it("rewrites the records of a module no version includes", async () => {
    const draft = "document-models/notes/v1/modules/draft.ts";
    const root = recordFormProject(RECORD, {
      [draft]: recordFormFiles(RECORD)[NOTES_MODULE].replace(
        '.module("notes",',
        '.module("draft",',
      ),
    });

    const { code, output } = await run(root);

    expect(output).toContain("document-models/notes: rewrote");
    expect(readFileSync(join(root, draft), "utf8")).toContain(
      "errors: [NoteExistsError],",
    );
    expect(code).toBe(0);
  }, 240_000);

  it("rewrites nothing when the project's document-model is older than ph-cli", async () => {
    const root = recordFormProject(
      `{ NoteExistsError: { code: "NOTE_EXISTS" } }`,
    );
    vi.stubEnv("WORKSPACE_VERSION", "999.0.0");
    const models = join(root, "document-models");
    const before = snapshot(root, models);

    const { code, output } = await run(root);

    expect(output).toContain(
      "document-models/notes: not rewritten. This project has document-model",
    );
    expect(output).toContain("Run ph migrate 999.0.0");
    expect(code).toBe(1);
    expect(snapshot(root, models)).toEqual(before);

    const preview = await run(root, true);
    expect(preview.output).toContain(
      "Until then, a real run rewrites nothing.",
    );
    expect(preview.output).toContain(
      "document-models/notes: would rewrite the record-form errors of acme/notes",
    );
  }, 240_000);

  it("writes nothing with --dry-run", async () => {
    const root = await notesProject();
    const before = snapshot(root, join(root, "document-models"));
    const { code, output } = await run(root, true);
    expect(code).toBe(0);
    expect(output).toContain("document-models/notes: would convert acme/notes");
    expect(output).toContain("+++ b/document-models/notes/v1/definition.ts");
    expect(snapshot(root, join(root, "document-models"))).toEqual(before);
  }, 240_000);

  it("leaves a build copy git ignores as it is, and reads every file outside a work tree", async () => {
    const root = await notesProject();
    const consumer = (models: string) =>
      `export { addNote } from "${models}/notes/v1/gen/creators.js";\n`;
    // A desktop shell's staged copy of the package, beside its sources.
    const copy = "hosts/desktop/dist-stack/consumer.ts";
    writeFileSync(join(root, "consumer.ts"), consumer("./document-models"));
    mkdirSync(join(root, dirname(copy)), { recursive: true });
    writeFileSync(join(root, copy), consumer("../../../document-models"));
    writeFileSync(join(root, ".gitignore"), "node_modules/\ndist-stack/\n");

    const outside = await run(root, true);
    expect(outside.output).toContain(`+++ b/${copy}`);

    // Nothing is added: untracked files git does not ignore still count.
    expect(spawnSync("git", ["init", "--quiet"], { cwd: root }).status).toBe(0);
    const preview = await run(root, true);
    expect(preview.code, preview.output).toBe(0);
    expect(preview.output).toContain("+++ b/consumer.ts");
    expect(preview.output).not.toContain(copy);

    const { code, output } = await run(root);
    expect(code, output).toBe(0);
    expect(readFileSync(join(root, "consumer.ts"), "utf8")).toBe(
      'export { addNote } from "./document-models/notes/v1/names.js";\n',
    );
    expect(readFileSync(join(root, copy), "utf8")).toBe(
      consumer("../../../document-models"),
    );
  }, 240_000);

  it("refuses a document-scope operation before writing, in the dry run too", async () => {
    const root = await notesProject();
    const stored = join(root, "document-models/notes/notes.json");
    const json = readFileSync(stored, "utf8");
    expect(json).toContain('"scope": "global"');
    writeFileSync(
      stored,
      json.replace('"scope": "global"', '"scope": "document"'),
    );
    const before = snapshot(root, join(root, "document-models"));
    for (const dryRun of [true, false]) {
      const { code, output } = await run(root, dryRun);
      expect(output).toContain(
        `document-models/notes: not converted\n  document-models/notes/notes.json: The operation ADD_NOTE of version 1 has the scope "document". Only models of the platform itself may declare document operations, so converting it would move every new ADD_NOTE action to the global scope.\n    Set the operation's scope to global or local in the model's specification, then migrate again. Everyone who can read a document can read its document scope.`,
      );
      expect(code).toBe(1);
    }
    expect(snapshot(root, join(root, "document-models"))).toEqual(before);
  }, 240_000);

  it("converts a model whose project holds string literals that cannot name a file", async () => {
    const root = await notesProject();
    mkdirSync(join(root, "subgraphs"), { recursive: true });
    writeFileSync(
      join(root, "src-literals.ts"),
      [
        `export const LONG = ${JSON.stringify(`./${"x".repeat(300)}`)};`,
        `export const SDL = ${JSON.stringify(`type Query { a: Int } # subgraphs/${"y".repeat(300)}`)};`,
        `export const NUL = "./subgraphs/\\0";`,
        "",
      ].join("\n"),
    );
    for (const dryRun of [true, false]) {
      const { code, output } = await run(root, dryRun);
      expect(output).not.toContain("ENAMETOOLONG");
      expect(output).toContain(
        dryRun
          ? "document-models/notes: would convert acme/notes"
          : "document-models/notes: converted acme/notes",
      );
      expect(code).toBe(0);
    }
  }, 240_000);

  it("converts custom code that reads the generated schemas when it loads, and writes no import cycle", async () => {
    const root = await notesProject();
    writeFileSync(
      join(root, "document-models/notes/v1/src/helper.ts"),
      `import { AddNoteInputSchema, NoteSchema } from "../gen/schema/zod.js";

// Built when the module loads, before any reducer runs.
const input = AddNoteInputSchema();

export function checked(value: unknown): { id: string; text: string } {
  const note = input.parse(value);
  return NoteSchema().parse({ id: note.id, text: note.text.trim() });
}
`,
    );
    writeFileSync(
      join(root, REDUCER),
      `import type { NotesNotesOperations } from "../../gen/notes/operations.js";
import { checked } from "../helper.js";

export const notesNotesOperations: NotesNotesOperations = {
  addNoteOperation(state, action) {
    state.notes.push(checked(action.input));
  },
};
`,
    );
    const { code, output } = await run(root);
    expect(output).toContain(
      "document-models/notes: converted acme/notes (versions 1); every version keeps its definition",
    );
    expect(code).toBe(0);
    expect(
      readFileSync(join(root, "document-models/notes/v1/helper.ts"), "utf8"),
    ).toContain(
      'import { AddNoteInputSchema, NoteSchema } from "./schema.js";',
    );
    const tree = await parseDependencyTree("document-models/**/*.ts", {
      context: root,
      transform: true,
      tsconfig: join(root, "tsconfig.json"),
    });
    expect(parseCircular(tree)).toEqual([]);
    expect((await check(root, true)).code).toBe(0);
  }, 240_000);

  it("leaves a formatted test whose imports it rewrites formatted", async () => {
    const root = await notesProject();
    const path = "document-models/notes/v1/tests/schemas.test.ts";
    const original = await formatFileText(
      "schemas.test.ts",
      `import { addNote, AddNoteInputSchema, NoteSchema, type AddNoteInput, type Note } from "../gen/index.js";

export const used = [addNote, AddNoteInputSchema, NoteSchema] as const;
export type Used = AddNoteInput | Note;
`,
    );
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), original);
    const { code } = await run(root);
    expect(code).toBe(0);
    const migrated = readFileSync(join(root, path), "utf8");
    expect(migrated).not.toContain("/gen/");
    expect(migrated).toBe(await formatFileText("schemas.test.ts", migrated));
  }, 240_000);

  it("converts a model whose project names its files in strings, and notes each one", async () => {
    const root = await notesProject();
    writeFileSync(
      join(root, "paths.ts"),
      `import { join } from "node:path";

export const entry = "document-models/notes/v1/index.ts";
export const stored = join(".", "document-models/notes/notes.json");
export const aliases = { notes: "document-models/notes/v1/gen/index.ts" };
`,
    );
    for (const dryRun of [true, false]) {
      const { code, output } = await run(root, dryRun);
      expect(output).toContain(
        "Note: paths.ts:4 names document-models/notes/notes.json as a string. The migration replaces document-models/notes/notes.json, so check what the string is used for. The model's definition.ts declares the model instead.",
      );
      expect(output).toContain(
        "Note: paths.ts:5 names document-models/notes/v1/gen/index.ts as a string. The migration replaces document-models/notes/v1/gen/index.ts, so check what the string is used for. The names it exported now come from document-models/notes/v1/index.ts.",
      );
      // The version's index.ts keeps every name, so that string still holds.
      expect(output).not.toContain("paths.ts:3");
      expect(code).toBe(0);
    }
  }, 240_000);

  it("refuses an import() through a mapping the conversion cannot rewrite, with its line", async () => {
    const root = await notesProject();
    const tsconfig = JSON.parse(
      readFileSync(join(root, "tsconfig.json"), "utf8"),
    ) as { compilerOptions: { paths: Record<string, string[]> } };
    tsconfig.compilerOptions.paths["generated/*"] = [
      "./document-models/notes/v1/gen/*",
    ];
    writeFileSync(join(root, "tsconfig.json"), JSON.stringify(tsconfig));
    writeFileSync(
      join(root, "lazy.ts"),
      'export const load = () =>\n  import("generated/index.js");\n',
    );
    const before = snapshot(root, join(root, "document-models"));
    for (const dryRun of [true, false]) {
      const { code, output } = await run(root, dryRun);
      expect(output).toContain(
        `document-models/notes: not converted\n  lazy.ts:2: The import() of "generated/index.js" resolves to document-models/notes/v1/gen/index.ts, which the migration replaces, through a mapping it cannot rewrite, such as the package's own name or a tsconfig path.\n    Import the names from the model's index.ts or its v<N>/index.ts, which keep exporting them, or name the file with a relative path, then migrate again.`,
      );
      expect(code).toBe(1);
    }
    expect(snapshot(root, join(root, "document-models"))).toEqual(before);
  }, 240_000);

  it("restores every file when the converted model does not load", async () => {
    // The schema-first reducer only runs inside the generated reducer; after
    // the conversion it runs whenever the model is imported.
    const root = await notesProject(
      'if (!process.env.NOTES_READY) throw new Error("notes cannot load");\n',
    );
    const before = snapshot(root, join(root, "document-models"));
    const { code, output } = await run(root);
    expect(output).toContain(
      "document-models/notes: not converted; its files are restored. The converted model does not pass ph model check:",
    );
    expect(output).toContain("could not be imported");
    expect(output).toContain("Received: Error: notes cannot load");
    expect(code).toBe(1);
    expect(snapshot(root, join(root, "document-models"))).toEqual(before);
  }, 240_000);

  it("prints what the converted model's import threw when another model already fails to import", async () => {
    const root = await notesProject(
      'if (!process.env.NOTES_READY) throw new Error("notes cannot load");\n',
    );
    mkdirSync(join(root, "document-models/broken"), { recursive: true });
    writeFileSync(
      join(root, "document-models/broken/index.ts"),
      'throw new Error("broken model");\n',
    );
    const { code, output } = await run(root, false, ["notes"]);
    expect(output).toContain("Received: Error: notes cannot load");
    expect(output).not.toContain("broken model");
    expect(code).toBe(1);
  }, 240_000);

  it("converts a reducer with an inline type import in both the dry run and the real run", async () => {
    const root = await notesProject(
      'import { type AddNoteAction } from "../../gen/notes/actions.js";\n\nexport type AddedNote = AddNoteAction["input"];\n',
    );
    const tsconfig = JSON.parse(
      readFileSync(join(root, "tsconfig.json"), "utf8"),
    ) as { compilerOptions: Record<string, unknown> };
    tsconfig.compilerOptions.verbatimModuleSyntax = true;
    writeFileSync(join(root, "tsconfig.json"), JSON.stringify(tsconfig));
    const dry = await run(root, true);
    expect(dry.output).toContain(
      "document-models/notes: would convert acme/notes (versions 1)",
    );
    expect(dry.code).toBe(0);
    const { code, output } = await run(root);
    expect(output).toContain(
      "document-models/notes: converted acme/notes (versions 1); every version keeps its definition",
    );
    expect(code).toBe(0);
  }, 240_000);
});

describe("definitionDifferences", () => {
  const definition = (values: string[], name = "SET_TITLE") => ({
    kind: "powerhouse.document-model",
    compatibility: { identity: "explicit-schema-first" },
    model: {
      documentType: "acme/notes",
      name: "Notes",
      description: "",
      extension: "",
    },
    specifications: [
      {
        version: 1,
        changeLog: [],
        scalars: [],
        graphQLCompatibility: null,
        types: [{ kind: "enum", name: "Mood", values }],
        state: {
          global: { root: { name: "NotesState" }, initialValue: {} },
          local: { root: null, initialValue: "" },
        },
        modules: [
          {
            id: "a",
            key: "notes",
            name: "notes",
            description: "",
            operations: [
              {
                id: "b",
                key: "setTitle",
                name,
                actionType: "SET_TITLE",
                creatorKey: "setTitle",
                scope: "global",
                description: null,
                template: "",
                reducer: "state.title = action.input.title",
                input: { kind: "input", name: "SetTitleInput", fields: [] },
                errors: [],
                examples: [],
              },
            ],
          },
        ],
      },
    ],
  });

  it("ignores IDs, stored names, reducer text and empty-text spellings", () => {
    expect(
      definitionDifferences(definition(["HAPPY"]), {
        ...definition(["HAPPY"], "SetTitle"),
        compatibility: { identity: "derived-v1" },
      }),
    ).toEqual([]);
  });

  it("matches a module declared under its stored name with the stored definition's camelCase key", () => {
    const withModuleKey = (key: string) => {
      const value = definition(["HAPPY"]);
      value.specifications[0].modules[0].key = key;
      return value;
    };
    expect(
      definitionDifferences(
        withModuleKey("lineItems"),
        withModuleKey("line_items"),
      ),
    ).toEqual([]);
    expect(
      definitionDifferences(withModuleKey("lineItems"), withModuleKey("items")),
    ).toEqual([
      'specifications[0].modules[0].key: stored "lineItems", converted "items"',
    ]);
  });

  it("compares input defaults exactly", () => {
    const withDefault = (defaultValue: unknown) => {
      const value = definition(["HAPPY"]);
      value.specifications[0].types.push({
        kind: "input",
        name: "TitleDefaults",
        fields: [{ name: "title", defaultValue }],
      } as never);
      return value;
    };
    expect(definitionDifferences(withDefault(""), withDefault(null))).toEqual([
      'specifications[0].types.TitleDefaults.fields[0].defaultValue: stored "", converted null',
    ]);
  });

  it("compares a member the rules do not list, and the scalar coercion", () => {
    const withExtra = (extra: number, coercion: string) => {
      const value = definition(["HAPPY"]);
      Object.assign(value.specifications[0].modules[0].operations[0], {
        extra,
      });
      return {
        ...value,
        compatibility: { ...value.compatibility, scalarCoercion: coercion },
      };
    };
    expect(
      definitionDifferences(withExtra(1, "catalog-v1"), withExtra(2, "strict")),
    ).toEqual([
      'compatibility.scalarCoercion: stored "catalog-v1", converted "strict"',
      "specifications[0].modules[0].operations[0].extra: stored 1, converted 2",
    ]);
  });

  it("reports a changed type", () => {
    expect(
      definitionDifferences(definition(["HAPPY"]), definition(["SAD"])),
    ).toEqual([
      'specifications[0].types.Mood.values[0]: stored "HAPPY", converted "SAD"',
    ]);
  });
});

describe("errorIdDifferences", () => {
  const definition = (ids: Record<string, string>) => ({
    specifications: [
      {
        modules: [
          {
            key: "notes",
            operations: [
              {
                key: "addNote",
                errors: Object.entries(ids).map(([name, id]) => ({ name, id })),
              },
            ],
          },
        ],
      },
    ],
  });

  it("reports nothing when every error keeps its id", () => {
    expect(
      errorIdDifferences(
        definition({ NoteExists: "a" }),
        definition({ NoteExists: "a" }),
      ),
    ).toEqual([]);
  });

  it("reports an error whose id changed, or that only one side has", () => {
    expect(
      errorIdDifferences(
        definition({ NoteExists: "a", Locked: "b" }),
        definition({ NoteExists: "c", Missing: "d" }),
      ),
    ).toEqual([
      'error id of notes.addNote.NoteExists: stored "a", converted "c"',
      'error id of notes.addNote.Locked: stored "b", converted undefined',
      'error id of notes.addNote.Missing: stored undefined, converted "d"',
    ]);
  });
});
