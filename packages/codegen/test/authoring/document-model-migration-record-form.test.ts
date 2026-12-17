import {
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join, relative } from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  migrateRecordFormErrors,
  type RecordFormErrorsMigration,
} from "../../src/codegen/index.js";
import {
  createPackage,
  importSource,
  read,
  removePackage,
  typeCheck,
} from "./package.js";

let dir: string;
beforeEach(async () => {
  dir = await createPackage();
});
afterEach(() => removePackage(dir));

const MODEL = "document-models/todo";
const ITEMS = `${MODEL}/v1/modules/items.ts`;
const ERRORS = `${MODEL}/v1/errors.ts`;
const DEFINITION = `${MODEL}/v1/definition.ts`;

const write = (path: string, text: string) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
};

function sources(): Map<string, string> {
  const files = new Map<string, string>();
  const visit = (current: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "node_modules") visit(path);
      } else if (/\.(?:[cm]?[jt]sx?|json)$/.test(entry.name)) {
        files.set(
          relative(dir, path).split("\\").join("/"),
          readFileSync(path, "utf8"),
        );
      }
    }
  };
  visit(dir);
  return files;
}

const migrate = () =>
  migrateRecordFormErrors({
    documentModelsDir: "document-models",
    dirName: "todo",
    files: sources(),
  });

function apply(migration: RecordFormErrorsMigration) {
  if (migration.kind !== "converted") {
    throw new Error(`not converted: ${JSON.stringify(migration)}`);
  }
  for (const file of migration.files) write(file.path, file.after!);
}

/** A model on the record form, as the converter wrote it before ph.error. */
function writeTodo(errors: {
  readonly addItem: string;
  readonly setDone: string;
  readonly removeItem: string;
}) {
  write(
    `${MODEL}/index.ts`,
    `import { defineDocumentModelFamily, materialize } from "document-model";
import { todoUpgradeManifest as declaredUpgradeManifest } from "./upgrades/index.js";
import { todoV1 } from "./v1/index.js";

const family = materialize(
  defineDocumentModelFamily({ versions: [todoV1], upgradeManifest: declaredUpgradeManifest }),
);

export const TodoV1 = family.at(1);
`,
  );
  write(
    `${MODEL}/upgrades/index.ts`,
    `import { latestVersionOf, type UpgradeManifest } from "document-model";

const supportedVersions = [1] as const;

export const todoUpgradeManifest: UpgradeManifest<typeof supportedVersions> = {
  documentType: "acme/todo",
  latestVersion: latestVersionOf(supportedVersions),
  supportedVersions,
  upgrades: {},
};
`,
  );
  write(
    `${MODEL}/v1/index.ts`,
    `import { todoModel } from "./definition.js";
import { todoItems } from "./modules/items.js";

export const todoV1 = todoModel.version({ modules: [todoItems] });
`,
  );
  write(
    DEFINITION,
    `import { defineDocumentModel, ph } from "document-model";

export const todoModel = defineDocumentModel({
  id: "acme/todo",
  name: "Todo",
  description: "",
  extension: "todo",
  version: 1,
  author: { name: "acme", website: null },
  scopes: {
    global: {
      schema: ph.object("TodoState", {
        fields: {
          ids: ph.list(ph.String({ required: true }), { required: true }),
        },
      }),
      initialValue: { ids: [] },
    },
  },
});
`,
  );
  write(
    ERRORS,
    `/**
 * Error classes of version 1 of Todo that code outside
 * the reducers declaring them throws or imports, kept from the schema-first
 * code. A reducer throws the classes its operation's context passes in errors.
 */
export type ErrorCode = "ItemNotFoundError" | "DuplicateItemError";

export interface ReducerError {
  errorCode: ErrorCode;
}

export class ItemNotFoundError extends Error implements ReducerError {
  errorCode = "ItemNotFoundError" as ErrorCode;
  constructor(message = "ItemNotFoundError") {
    super(message);
  }
}

export class DuplicateItemError extends Error implements ReducerError {
  errorCode = "DuplicateItemError" as ErrorCode;
  constructor(message = "DuplicateItemError") {
    super(message);
  }
}
`,
  );
  write(
    ITEMS,
    `import { ph } from "document-model";
import { todoModel } from "../definition.js";
import { DuplicateItemError, ItemNotFoundError } from "../errors.js";

function findItem(ids: readonly string[], id: string) {
  if (!ids.includes(id)) throw new ItemNotFoundError(\`No item \${id}\`);
}

export const todoItems = todoModel.module("items", {
  operations: ({ global }) => ({
    addItem: global({
      input: ph.input({ fields: { id: ph.String({ required: true }) } }),
      errors: ${errors.addItem},
      reduce(state, input) {
        if (state.ids.includes(input.id)) throw new DuplicateItemError(input.id);
        state.ids.push(input.id);
      },
    }),
    setDone: global({
      input: ph.input({ fields: { id: ph.String({ required: true }) } }),
      errors: ${errors.setDone},
      reduce(state, input, { errors }) {
        if (!state.ids.includes(input.id)) throw new errors.ItemNotFoundError(input.id);
      },
    }),
    removeItem: global({
      input: ph.input({ fields: { id: ph.String({ required: true }) } }),
      errors: ${errors.removeItem},
      reduce(state, input) {
        findItem(state.ids, input.id);
        state.ids.splice(state.ids.indexOf(input.id), 1);
      },
    }),
  }),
});
`,
  );
}

const RECORDS = {
  addItem: `{
        DuplicateItemError: { code: "DUPLICATE_ITEM", description: "The id is taken" },
        ItemNotFoundError: { code: "ITEM_NOT_FOUND_ERROR", description: "No item has the id" },
      }`,
  setDone: `{ ItemNotFoundError: { code: "ITEM_NOT_FOUND_ERROR", description: "No item has the id" } }`,
  removeItem: `{ ItemNotFoundError: { code: "ITEM_NOT_FOUND_ERROR", description: "No item to remove has the id" } }`,
};

type StoredErrors = {
  readonly name: string;
  readonly errors: readonly {
    readonly id: string;
    readonly name: string;
    readonly code: string;
    readonly description: string | null;
    readonly template: null;
  }[];
}[];

/**
 * The errors a model compiled from {@link RECORDS} holds. The ids are stored
 * data, so they are written out rather than derived.
 */
const STORED: StoredErrors = [
  {
    name: "ADD_ITEM",
    errors: [
      {
        id: "7b640f1b-a6fe-590b-b982-275d02b7bf38",
        name: "DuplicateItemError",
        code: "DUPLICATE_ITEM",
        description: "The id is taken",
        template: null,
      },
      {
        id: "117e3479-8246-55da-a4bc-8198aafb90cd",
        name: "ItemNotFoundError",
        code: "ITEM_NOT_FOUND_ERROR",
        description: "No item has the id",
        template: null,
      },
    ],
  },
  {
    name: "SET_DONE",
    errors: [
      {
        id: "9df55eeb-db83-587b-9eb6-154d3f9ff6cd",
        name: "ItemNotFoundError",
        code: "ITEM_NOT_FOUND_ERROR",
        description: "No item has the id",
        template: null,
      },
    ],
  },
  {
    name: "REMOVE_ITEM",
    errors: [
      {
        id: "9bf28338-cc4a-570b-b84a-63b466531b31",
        name: "ItemNotFoundError",
        code: "ITEM_NOT_FOUND_ERROR",
        description: "No item to remove has the id",
        template: null,
      },
    ],
  },
];
const [ADD_ITEM, SET_DONE, REMOVE_ITEM] = STORED;

type Loaded = Record<
  "TodoV1" | "Todo",
  {
    documentModel: {
      global: {
        specifications: {
          modules: { operations: { name: string; errors: unknown[] }[] }[];
        }[];
      };
    };
  }
>;

/** Rewrites a file of the package with `edit`. */
const edit = (path: string, change: (text: string) => string) =>
  write(path, change(read(dir, path)));

const lineOf = (path: string, text: string) =>
  read(dir, path)
    .split("\n")
    .findIndex((line) => line.includes(text)) + 1;

const storedErrors = async (exported: "TodoV1" | "Todo" = "TodoV1") => {
  const loaded = (await importSource(
    dir,
    `./${MODEL}/index.ts`,
  )) as unknown as Loaded;
  return loaded[
    exported
  ].documentModel.global.specifications[0].modules[0].operations.map(
    ({ name, errors }) => ({ name, errors }),
  );
};

/** A model written in one file, with no version directory. */
const ONE_FILE = `import { defineDocumentModel, materialize, ph } from "document-model";

const model = defineDocumentModel({
  id: "acme/todo",
  name: "Todo",
  description: "",
  extension: "todo",
  version: 1,
  author: { name: "acme", website: null },
  scopes: {
    global: {
      schema: ph.object("TodoState", {
        fields: { ids: ph.list(ph.String({ required: true }), { required: true }) },
      }),
      initialValue: { ids: [] },
    },
  },
});

const items = model.module("items", {
  operations: ({ global }) => ({
    addItem: global({
      input: ph.input({ fields: { id: ph.String({ required: true }) } }),
      errors: { DuplicateItem: { code: "DUPLICATE_ITEM" } },
      reduce(state, input) {
        state.ids.push(input.id);
      },
    }),
    removeItem: global({
      input: ph.input({ fields: { id: ph.String({ required: true }) } }),
      errors: { MissingItem: { code: "MISSING_ITEM", description: "No item has the id" } },
      reduce(state, input) {
        state.ids.splice(state.ids.indexOf(input.id), 1);
      },
    }),
  }),
});

export const Todo = materialize(model.version({ modules: [items] }));
`;

describe("migrateRecordFormErrors", () => {
  it("rewrites record-form errors to ph.error declarations that store the same errors and ids", async () => {
    writeTodo(RECORDS);
    write(
      "editors/todo/catch.ts",
      `import { ItemNotFoundError } from "../../${MODEL}/v1/errors.js";\n\nexport const missing = (error: unknown) => error instanceof ItemNotFoundError;\n`,
    );
    const migration = await migrate();
    apply(migration);

    expect(await storedErrors()).toEqual(STORED);
    const errors = read(dir, ERRORS);
    // The derived code is not written; a code that differs from it is.
    expect(errors).toContain(
      'export const ItemNotFoundError = ph.error("ItemNotFoundError", {\n  description: "No item has the id",\n});',
    );
    expect(errors).toContain('code: "DUPLICATE_ITEM"');
    expect(errors).not.toContain("class ");
    expect(errors).not.toContain("ReducerError");
    expect(errors).toContain(
      " * The operation errors of version 1 of acme/todo.",
    );
    const items = read(dir, ITEMS);
    expect(items).toContain("errors: [DuplicateItemError, ItemNotFoundError],");
    expect(items).toContain("errors: [ItemNotFoundError],");
    expect(items).toContain(
      'errors: [ItemNotFoundError.describe("No item to remove has the id")],',
    );
    expect(migration.kind === "converted" && migration.notes).toEqual([
      'Version 1 of acme/todo: rejections now report the codes the operations declare, where the classes in v1/errors.ts reported others: DuplicateItemError "DuplicateItemError" → "DUPLICATE_ITEM", ItemNotFoundError "ItemNotFoundError" → "ITEM_NOT_FOUND_ERROR".',
      "editors/todo/catch.ts:3 uses instanceof ItemNotFoundError, which matches only an instance thrown in the same process. To recognize a rejection, use ItemNotFoundError.is(value).",
    ]);
    typeCheck(dir);

    // A model on the list form is left as it is.
    expect(await migrate()).toEqual({ kind: "unchanged", dirName: "todo" });
  }, 120_000);

  it("rewrites the errors of an operation whose input is an object of fields, and keeps the input", async () => {
    writeTodo(RECORDS);
    edit(ITEMS, (text) =>
      text.replaceAll(
        /input: ph\.input\(\{ fields: (\{.*?\}\) \}) \}\)/g,
        "input: $1",
      ),
    );
    expect(read(dir, ITEMS)).not.toContain("ph.input");
    apply(await migrate());

    expect(await storedErrors()).toEqual(STORED);
    const items = read(dir, ITEMS);
    expect(items).toContain(
      "input: { id: ph.String({ required: true }) },\n      errors: [DuplicateItemError, ItemNotFoundError],",
    );
    expect(items).not.toContain("ph.input");
  }, 120_000);

  it("adds a declaration for a recorded error that errors.ts has no class for, and imports it", async () => {
    writeTodo({
      ...RECORDS,
      setDone: `{ ItemNotFoundError: { code: "ITEM_NOT_FOUND_ERROR", description: "No item has the id" }, NotDoneError: { code: "NOT_DONE" } }`,
    });
    apply(await migrate());
    expect(await storedErrors()).toEqual([
      ADD_ITEM,
      {
        name: "SET_DONE",
        errors: [
          ...SET_DONE.errors,
          {
            id: "cdb5db14-3d5d-55da-86b5-30b493ed653a",
            name: "NotDoneError",
            code: "NOT_DONE",
            description: null,
            template: null,
          },
        ],
      },
      REMOVE_ITEM,
    ]);
    expect(read(dir, ERRORS)).toContain(
      'export const NotDoneError = ph.error("NotDoneError", { code: "NOT_DONE" });',
    );
    expect(read(dir, ITEMS)).toContain(
      'import { DuplicateItemError, ItemNotFoundError, NotDoneError } from "../errors.js";',
    );
    typeCheck(dir);
  }, 120_000);

  it("returns each module with a placeholder error in place of every record, and the errors each one stands for", async () => {
    writeTodo({
      ...RECORDS,
      setDone: `{ ItemNotFoundError: { code: "ITEM_NOT_FOUND_ERROR", name: null } } as const`,
    });
    const items = read(dir, ITEMS);

    const migration = await migrate();

    if (migration.kind !== "converted") throw new Error("not converted");
    const [add, set, remove] = [...migration.recorded.keys()];
    expect(migration.placeheld).toEqual(
      new Map([
        [
          ITEMS,
          `${items
            .replace(RECORDS.addItem, `[placeholderPh.error("${add}")]`)
            .replace(RECORDS.removeItem, `[placeholderPh.error("${remove}")]`)
            .replace(
              /errors: \{.*\} as const/,
              `errors: [placeholderPh.error("${set}")] as const`,
            )}\nimport { ph as placeholderPh } from "document-model";\n`,
        ],
      ]),
    );
    expect([...migration.recorded]).toMatchObject([
      [
        add,
        [
          {
            key: "DuplicateItemError",
            name: "DuplicateItemError",
            code: "DUPLICATE_ITEM",
            description: "The id is taken",
            template: null,
          },
          { key: "ItemNotFoundError", description: "No item has the id" },
        ],
      ],
      [set, [{ key: "ItemNotFoundError", description: null }]],
      [remove, [{ key: "ItemNotFoundError" }]],
    ]);
  });

  it("refuses two records of one operation, which it could only merge", async () => {
    writeTodo(RECORDS);
    const copy = `${MODEL}/v1/modules/items.draft.ts`;
    write(
      copy,
      read(dir, ITEMS).replace(
        RECORDS.setDone,
        `{ NotDoneError: { code: "NOT_DONE" } }`,
      ),
    );

    const migration = await migrate();

    const refusals = migration.kind === "refused" ? migration.refusals : [];
    // Which record is the first one depends on the order files are read.
    expect(
      refusals.map(({ reason }) => reason.replaceAll(copy, ITEMS)),
    ).toEqual(
      ["addItem", "setDone", "removeItem"].map(
        (operation) =>
          expect.stringMatching(
            new RegExp(
              `^Version 1 of acme/todo: ${operation} of module items is declared twice, here and at ${ITEMS}:\\d+, so ph migrate cannot tell which errors the operation has\\.$`,
            ),
          ) as string,
      ),
    );
    expect(refusals[0].repair).toBe(
      "Remove or rename the declaration the version does not use, then migrate again.",
    );
  });

  it("leaves a test and a mock of a module alone", async () => {
    writeTodo(RECORDS);
    write(`${MODEL}/v1/__mocks__/items.ts`, read(dir, ITEMS));
    write(`${MODEL}/v1/modules/items.test.ts`, read(dir, ITEMS));

    const migration = await migrate();

    expect(
      migration.kind === "converted" &&
        migration.files.map(({ path }) => path).sort(),
    ).toEqual([ERRORS, ITEMS]);
  });

  it("refuses every code a ph.error declaration cannot keep, together and before writing", async () => {
    writeTodo({
      // An omitted code is stored as the key.
      addItem: `{ DuplicateItemError: {}, ItemTaken: { code: " ITEM_TAKEN " } }`,
      setDone: `{ ItemNotFoundError: { code: "ITEM_NOT_FOUND" } }`,
      removeItem: `{ ItemNotFoundError: { code: "NO_ITEM" } }`,
    });
    expect(await migrate()).toEqual({
      kind: "refused",
      dirName: "todo",
      refusals: [
        {
          file: ITEMS,
          line: 13,
          reason:
            'Version 1 of acme/todo: addItem declares error ItemTaken with the code " ITEM_TAKEN ", which has whitespace around it.',
          repair:
            "Remove the whitespace around the code in the model, then migrate again.",
        },
        {
          file: ITEMS,
          line: 13,
          reason:
            'Version 1 of acme/todo: operation addItem declares error DuplicateItemError with the code "DuplicateItemError", which is not SCREAMING_SNAKE_CASE.',
          repair:
            'Set code: "DUPLICATE_ITEM_ERROR" (or another SCREAMING_SNAKE_CASE code) on DuplicateItemError in each operation that declares it, then migrate again. Rejections then report that code instead of "DuplicateItemError".',
        },
        {
          file: ITEMS,
          line: 21,
          reason:
            'Version 1 of acme/todo: error ItemNotFoundError has 2 codes, "ITEM_NOT_FOUND" in operation setDone; "NO_ITEM" in operation removeItem. A ph.error declaration has one code, and an error name is one error per model version.',
          repair:
            "Give ItemNotFoundError one code in every operation, or split it into errors with their own names, then migrate again.",
        },
      ],
    });
  });

  it("refuses a record entry whose name differs from its key, since the error's id would change", async () => {
    writeTodo({
      ...RECORDS,
      addItem: `{ Taken: { name: "DuplicateItemError", code: "DUPLICATE_ITEM" } }`,
    });
    const migration = await migrate();
    expect(migration.kind === "refused" && migration.refusals[0]).toMatchObject(
      { file: ITEMS, line: 13 },
    );
    expect(migration.kind === "refused" && migration.refusals[0].reason).toBe(
      `Version 1 of acme/todo: error Taken of addItem is named "DuplicateItemError". Its id derives from the key Taken today and would derive from the name DuplicateItemError as a ph.error declaration, so the error's id would change.`,
    );
  });
  it("imports each listed error once per file when the version has no errors.ts yet", async () => {
    writeTodo(RECORDS);
    rmSync(join(dir, ERRORS));
    edit(ITEMS, (text) =>
      text
        .replace(
          /import \{ DuplicateItemError, ItemNotFoundError \} from "..\/errors.js";\n/,
          "",
        )
        .replace("new ItemNotFoundError(", "new Error(")
        .replace("new DuplicateItemError(", "new Error("),
    );
    apply(await migrate());

    expect(await storedErrors()).toEqual(STORED);
    const items = read(dir, ITEMS);
    expect(items.match(/from "\.\.\/errors\.js"/g)).toHaveLength(1);
    expect(items).toContain(
      'import { DuplicateItemError, ItemNotFoundError } from "../errors.js";',
    );
    typeCheck(dir);
  }, 120_000);

  it("refuses a record held in a variable or a shorthand, and leaves a list held in one alone", async () => {
    writeTodo({ ...RECORDS, addItem: "held", setDone: "SHORTHAND" });
    edit(ITEMS, (text) =>
      text
        .replace(
          "function findItem",
          `const held = { DuplicateItemError: { code: "DUPLICATE_ITEM" } };
const errors = { ItemNotFoundError: { code: "ITEM_NOT_FOUND_ERROR" } };

function findItem`,
        )
        .replace("errors: SHORTHAND,", "errors,"),
    );
    const migration = await migrate();
    expect(migration.kind).toBe("refused");
    const held = (migration.kind === "refused" ? migration.refusals : [])
      .filter(({ repair }) => repair.startsWith("Write the record inline"))
      .map(({ line }) => line);
    expect(held).toEqual([
      lineOf(ITEMS, "errors: held,"),
      lineOf(ITEMS, "      errors,"),
    ]);

    writeTodo(RECORDS);
    apply(await migrate());
    edit(ITEMS, (text) =>
      text
        .replace(
          "function findItem",
          "const listed = [ItemNotFoundError];\n\nfunction findItem",
        )
        .replace("errors: [ItemNotFoundError],", "errors: listed,"),
    );
    expect(await migrate()).toEqual({ kind: "unchanged", dirName: "todo" });
  }, 120_000);
  it("reads a document type held in a const, and refuses one it cannot read before writing", async () => {
    writeTodo(RECORDS);
    edit(DEFINITION, (text) =>
      text
        .replace(
          "export const todoModel",
          'const TODO_TYPE = "acme/todo";\n\nexport const todoModel',
        )
        .replace('id: "acme/todo",', "id: TODO_TYPE,"),
    );
    apply(await migrate());
    expect(await storedErrors()).toEqual(STORED);

    writeTodo(RECORDS);
    edit(DEFINITION, (text) =>
      text
        .replace(
          "export const todoModel",
          'const TODO_TYPE: string = "acme/todo";\n\nexport const todoModel',
        )
        .replace('id: "acme/todo",', "id: TODO_TYPE,"),
    );
    expect(await migrate()).toEqual({
      kind: "refused",
      dirName: "todo",
      refusals: [
        {
          file: DEFINITION,
          reason:
            "Version 1 of todo: ph migrate cannot read the document type its defineDocumentModel declares, so it cannot load the model to check the rewrite.",
          repair:
            "Write the id of defineDocumentModel as a string, or as a const that holds one, then migrate again.",
        },
      ],
    });
  }, 120_000);
  it("refuses an error that a module imports from errors.ts as a type only", async () => {
    writeTodo(RECORDS);
    edit(ITEMS, (text) =>
      text
        .replace(
          "import { DuplicateItemError,",
          "import type { DuplicateItemError,",
        )
        .replace("new ItemNotFoundError(", "new Error(")
        .replace("new DuplicateItemError(", "new Error("),
    );
    const migration = await migrate();
    expect(
      migration.kind === "refused" &&
        new Set(migration.refusals.map(({ repair }) => repair)),
    ).toEqual(
      new Set([
        "Import DuplicateItemError without `type`, then migrate again.",
        "Import ItemNotFoundError without `type`, then migrate again.",
      ]),
    );
  });
  it("rewrites a model written in one file, with errors.ts beside it", async () => {
    const entry = `${MODEL}/index.ts`;
    write(entry, ONE_FILE);

    const migration = await migrate();
    apply(migration);

    expect(await storedErrors("Todo")).toEqual([
      {
        name: "ADD_ITEM",
        errors: [
          {
            id: "f441f120-4dbe-5fbe-9807-e7dbf633155b",
            name: "DuplicateItem",
            code: "DUPLICATE_ITEM",
            description: null,
            template: null,
          },
        ],
      },
      {
        name: "REMOVE_ITEM",
        errors: [
          {
            id: "e8921140-1a21-5ca8-ad05-d0ee686aa3ae",
            name: "MissingItem",
            code: "MISSING_ITEM",
            description: "No item has the id",
            template: null,
          },
        ],
      },
    ]);
    expect(
      migration.kind === "converted" &&
        migration.files.map(({ path }) => path).sort(),
    ).toEqual([`${MODEL}/errors.ts`, entry]);
    expect(read(dir, entry)).toContain(
      'import { DuplicateItem, MissingItem } from "./errors.js";',
    );
    expect(read(dir, `${MODEL}/errors.ts`)).toContain(
      'export const MissingItem = ph.error("MissingItem", {\n  description: "No item has the id",\n});',
    );
    typeCheck(dir);
  }, 120_000);
  it("reads a model passed to a wrapper call, written in one file with no version directory", async () => {
    const entry = `${MODEL}/index.ts`;
    write(
      entry,
      ONE_FILE.replace(
        "const model = defineDocumentModel({",
        "const withDefaults = <T,>(model: T) => model;\n\nconst model = withDefaults(defineDocumentModel({",
      ).replace("\n});\n\nconst items", "\n}));\n\nconst items"),
    );

    const migration = await migrate();
    apply(migration);

    expect(
      migration.kind === "converted" &&
        migration.files.map(({ path }) => path).sort(),
    ).toEqual([`${MODEL}/errors.ts`, entry]);
    typeCheck(dir);
  }, 120_000);
  it("reads a shorthand id, imported, and version, and a model the module reaches through another variable", async () => {
    writeTodo(RECORDS);
    edit(DEFINITION, (text) =>
      text
        .replace(
          "export const todoModel",
          'import { id } from "./id.js";\n\nconst version = 1;\n\nexport const todoModel',
        )
        .replace('id: "acme/todo",', "id,")
        .replace("version: 1,", "version,"),
    );
    write(`${MODEL}/v1/id.ts`, 'export const id = "acme/todo";\n');
    edit(ITEMS, (text) =>
      text.replace(
        "export const todoItems = todoModel.module(",
        "const model = todoModel;\n\nexport const todoItems = model.module(",
      ),
    );
    const migration = await migrate();
    apply(migration);

    expect(migration.kind === "converted" && migration.documentType).toBe(
      "acme/todo",
    );
    expect(await storedErrors()).toEqual(STORED);
    typeCheck(dir);
  }, 120_000);
  it("reads a model through a namespace import, or the one model of its version directory", async () => {
    writeTodo(RECORDS);
    edit(ITEMS, (text) =>
      text
        .replace(
          'import { todoModel } from "../definition.js";',
          'import * as definition from "../definition.js";',
        )
        .replace("todoModel.module(", "definition.todoModel.module("),
    );
    apply(await migrate());
    expect(await storedErrors()).toEqual(STORED);
    typeCheck(dir);

    // A module built by a function names the model through a parameter;
    // v1/ defines one model, so the module is that model's.
    writeTodo(RECORDS);
    edit(ITEMS, (text) =>
      text
        .replace(
          "export const todoItems = todoModel.module(",
          "const itemsOf = (model: typeof todoModel) =>\n  model.module(",
        )
        .replace(
          /\}\);\n$/,
          "});\n\nexport const todoItems = itemsOf(todoModel);\n",
        ),
    );
    apply(await migrate());
    expect(await storedErrors()).toEqual(STORED);
  }, 120_000);

  it("refuses two versions defined in one directory, which would share one errors.ts", async () => {
    const versionOf = (version: number) => `
const model${version} = defineDocumentModel({
  id: "acme/todo",
  name: "Todo",
  description: "",
  extension: "todo",
  version: ${version},
  author: { name: "acme", website: null },
  scopes: { global: { schema: null, initialValue: {} } },
});

export const items${version} = model${version}.module("items", {
  operations: ({ global }) => ({
    addItem: global({
      input: ph.input({ fields: { id: ph.String({ required: true }) } }),
      errors: { DuplicateItem: { code: "DUPLICATE_ITEM" } },
      reduce() {},
    }),
  }),
});
`;
    write(
      `${MODEL}/index.ts`,
      `import { defineDocumentModel, ph } from "document-model";\n${versionOf(1)}${versionOf(2)}`,
    );
    const migration = await migrate();
    expect(migration.kind === "refused" && migration.refusals).toEqual([
      {
        file: `${MODEL}/index.ts`,
        reason:
          "Versions 1 and 2 of acme/todo are defined in one directory, and ph migrate writes each version's errors to the errors.ts beside its definition.",
        repair:
          "Define each version in its own v<N> directory, then migrate again.",
      },
    ]);
  });

  it("refuses a version defined twice, which would leave its errors.ts in two places", async () => {
    writeTodo(RECORDS);
    write(
      `${MODEL}/v1/modules/archive.ts`,
      `import { defineDocumentModel, ph } from "document-model";

const copy = defineDocumentModel({
  id: "acme/todo",
  name: "Todo",
  description: "",
  extension: "todo",
  version: 1,
  author: { name: "acme", website: null },
  scopes: { global: { schema: null, initialValue: {} } },
});

export const archive = copy.module("archive", {
  operations: ({ global }) => ({
    archiveItem: global({
      input: ph.input({ fields: { id: ph.String({ required: true }) } }),
      errors: { Archived: { code: "ARCHIVED" } },
      reduce() {},
    }),
  }),
});
`,
    );
    const migration = await migrate();
    // Which definition is the first one depends on the order files are read.
    expect(
      migration.kind === "refused" &&
        migration.refusals.filter(({ reason }) =>
          reason.includes("is defined twice"),
        ),
    ).toEqual([
      {
        file: expect.any(String) as string,
        reason: expect.stringMatching(
          /^Version 1 of acme\/todo is defined twice, in document-models\/todo\/v1\/(definition|modules\/archive)\.ts and document-models\/todo\/v1\/(definition|modules\/archive)\.ts, so ph migrate cannot tell where its errors\.ts goes\.$/,
        ) as string,
        repair: "Define each version once, then migrate again.",
      },
    ]);
  });

  it("refuses an option that is not a string literal and a record outside a module's operation", async () => {
    writeTodo({
      ...RECORDS,
      setDone: `{ ItemNotFoundError: { code: ITEM_NOT_FOUND } }`,
    });
    edit(ITEMS, (text) =>
      text.replace(
        "function findItem",
        `const ITEM_NOT_FOUND = "ITEM_NOT_FOUND_ERROR";

const later = {
  archiveItem: wrap({ input: null, errors: { Archived: { code: "ARCHIVED" } }, reduce() {} }),
};

function findItem`,
      ),
    );
    expect(await migrate()).toEqual({
      kind: "refused",
      dirName: "todo",
      refusals: [
        {
          file: ITEMS,
          line: lineOf(ITEMS, "archiveItem: wrap("),
          reason: `${ITEMS} declares record-form operation errors outside an operation of \`model.module("name", { ... })\`, so ph migrate cannot tell which operation they belong to.`,
          repair:
            "Declare the errors in an operation of a module, then migrate again.",
        },
        {
          file: ITEMS,
          line: lineOf(ITEMS, "code: ITEM_NOT_FOUND }"),
          reason:
            "Version 1 of acme/todo: error ItemNotFoundError of setDone has an option that is not a string literal, so ph migrate cannot read it.",
          repair:
            "Write its code, description and template as string literals, then migrate again.",
        },
      ],
    });
  });

  it("gives a declaration no description when one of its listings has none", async () => {
    // Two listings share a wording, and the third has none.
    writeTodo({
      ...RECORDS,
      removeItem: `{ ItemNotFoundError: { code: "ITEM_NOT_FOUND_ERROR" } }`,
    });
    apply(await migrate());

    expect(await storedErrors()).toEqual([
      ADD_ITEM,
      SET_DONE,
      {
        name: "REMOVE_ITEM",
        errors: [{ ...REMOVE_ITEM.errors[0], description: null }],
      },
    ]);
    expect(read(dir, ERRORS)).toContain(
      'export const ItemNotFoundError = ph.error("ItemNotFoundError");',
    );
    const items = read(dir, ITEMS);
    expect(items).toContain(
      'errors: [ItemNotFoundError.describe("No item has the id")],',
    );
    expect(items).toContain("errors: [ItemNotFoundError],");
  }, 120_000);

  it("lists an error a module imports under an alias by that alias", async () => {
    writeTodo(RECORDS);
    edit(ITEMS, (text) =>
      text
        .replace(
          "import { DuplicateItemError, ItemNotFoundError }",
          "import { DuplicateItemError, ItemNotFoundError as Missing }",
        )
        .replace("new ItemNotFoundError(", "new Missing("),
    );
    apply(await migrate());

    expect(await storedErrors()).toEqual(STORED);
    const items = read(dir, ITEMS);
    expect(items).toContain("errors: [DuplicateItemError, Missing],");
    expect(items).toContain(
      'errors: [Missing.describe("No item to remove has the id")],',
    );
    expect(items.match(/from "\.\.\/errors\.js"/g)).toHaveLength(1);
    expect(items).toContain(
      'import { DuplicateItemError, ItemNotFoundError as Missing } from "../errors.js";',
    );
    typeCheck(dir);
  }, 120_000);

  it("refuses an error a module binds to something other than its class in errors.ts", async () => {
    writeTodo(RECORDS);
    edit(ITEMS, (text) =>
      text
        .replace(
          "import { DuplicateItemError, ItemNotFoundError }",
          "import { DuplicateItemError }",
        )
        .replace(
          "function findItem",
          "class ItemNotFoundError extends Error {}\n\nfunction findItem",
        ),
    );
    const migration = await migrate();
    const refusals = migration.kind === "refused" ? migration.refusals : [];
    expect(refusals.map(({ line }) => line)).toEqual(
      read(dir, ITEMS)
        .split("\n")
        .flatMap((line, index) =>
          line.includes("errors: ") ? [index + 1] : [],
        ),
    );
    // One for each operation that lists ItemNotFoundError.
    expect(
      refusals.map(({ file, reason, repair }) => ({ file, reason, repair })),
    ).toEqual(
      Array(3).fill({
        file: ITEMS,
        reason: `Version 1 of acme/todo: ${ITEMS} binds ItemNotFoundError to something other than its class in v1/errors.ts, which an operation of the list form must name.`,
        repair:
          "Move the ItemNotFoundError class into v1/errors.ts and import it from there, then migrate again.",
      }),
    );
  });

  it("accepts a module that exports something else under an error's name", async () => {
    writeTodo(RECORDS);
    edit(
      ITEMS,
      (text) =>
        `${text
          .replace(
            "import { DuplicateItemError, ItemNotFoundError }",
            "import { ItemNotFoundError }",
          )
          .replace(
            "if (state.ids.includes(input.id)) throw new DuplicateItemError(input.id);",
            "if (state.ids.includes(input.id)) return;",
          )}\nexport { findItem as DuplicateItemError };\n`,
    );

    apply(await migrate());

    expect(read(dir, ITEMS)).toContain(
      'import { ItemNotFoundError, DuplicateItemError } from "../errors.js";',
    );
    typeCheck(dir);
  }, 120_000);

  it("refuses a name errors.ts binds to something other than an error class, and keeps declarations of other names", async () => {
    writeTodo(RECORDS);
    edit(ERRORS, (text) =>
      text
        .replace(
          /export class ItemNotFoundError [^]*?\n}\n/,
          'export const ItemNotFoundError = ph.error("ItemNotFoundError", {\n  description: "No item has the id",\n});\n',
        )
        .replace(
          /export class DuplicateItemError [^]*?\n}\n/,
          "export function DuplicateItemError() {}\n",
        )
        .replace(/^/, 'import { ph } from "document-model";\n'),
    );
    const before = sources();
    const migration = await migrate();
    expect(migration.kind === "refused" && migration.refusals).toEqual([
      {
        file: ERRORS,
        line: lineOf(ERRORS, "export function DuplicateItemError"),
        reason:
          "Version 1 of acme/todo: v1/errors.ts binds DuplicateItemError to something other than an error class, and ph migrate must declare the error DuplicateItemError there.",
        repair:
          "Remove or rename that DuplicateItemError in v1/errors.ts, then migrate again. ph migrate then declares DuplicateItemError there with the code and description the operations give it.",
      },
      {
        file: ERRORS,
        line: lineOf(ERRORS, "export const ItemNotFoundError"),
        reason:
          "Version 1 of acme/todo: v1/errors.ts already declares ItemNotFoundError with ph.error, and an operation still declares it in a record.",
        repair:
          "Rewrite each record that declares ItemNotFoundError as a list by hand, with ItemNotFoundError in it, then migrate again.",
      },
    ]);
    expect(sources()).toEqual(before);

    // A namespace re-export binds the name too.
    writeTodo(RECORDS);
    write(`${MODEL}/v1/other.ts`, "export const id = 1;\n");
    edit(
      ERRORS,
      (text) =>
        `${text.replace(/export class ItemNotFoundError [^]*?\n}\n/, "")}\nexport * as ItemNotFoundError from "./other.js";\n`,
    );
    const reexported = await migrate();
    expect(
      reexported.kind === "refused" &&
        reexported.refusals.map(({ file, line }) => ({ file, line })),
    ).toEqual([
      { file: ERRORS, line: lineOf(ERRORS, "export * as ItemNotFoundError") },
    ]);

    // An operation already lists a declaration of errors.ts; the records of
    // the others name other errors.
    writeTodo({ ...RECORDS, removeItem: "[ItemStale]" });
    edit(ERRORS, (text) =>
      text.replace(
        /^/,
        'import { ph } from "document-model";\n\nexport const ItemStale = ph.error("ItemStale");\n\n',
      ),
    );
    edit(ITEMS, (text) =>
      text.replace(
        "import { DuplicateItemError, ItemNotFoundError }",
        "import { DuplicateItemError, ItemNotFoundError, ItemStale }",
      ),
    );
    apply(await migrate());

    expect(await storedErrors()).toEqual([
      ADD_ITEM,
      SET_DONE,
      {
        name: "REMOVE_ITEM",
        errors: [
          {
            id: "38313a0b-b9c7-5ac1-8304-c9942a84cf93",
            name: "ItemStale",
            code: "ITEM_STALE",
            description: null,
            template: null,
          },
        ],
      },
    ]);
    const errors = read(dir, ERRORS);
    expect(errors.match(/export const \w+ = ph\.error\(/g)).toEqual([
      "export const ItemStale = ph.error(",
      "export const ItemNotFoundError = ph.error(",
      "export const DuplicateItemError = ph.error(",
    ]);
    expect(read(dir, ITEMS)).toContain("errors: [ItemStale],");
    typeCheck(dir);
  }, 120_000);

  it("keeps an interface or a type errors.ts gives an error's name, and adds no second type beside it", async () => {
    writeTodo(RECORDS);
    // An interface that merges with a class, and a type alone.
    edit(
      ERRORS,
      (text) =>
        `${text.replace(/export class DuplicateItemError [^]*?\n}\n/, "export type DuplicateItemError = string;\n")}\nexport interface ItemNotFoundError {\n  readonly id?: string;\n}\n`,
    );
    write(
      "editors/todo/missing.ts",
      `import type { ItemNotFoundError } from "../../${MODEL}/v1/errors.js";\n\nexport const idOf = (error: ItemNotFoundError) => error.id;\n`,
    );

    apply(await migrate());

    const errors = read(dir, ERRORS);
    expect(errors).toContain("export interface ItemNotFoundError {");
    expect(errors).toContain("export type DuplicateItemError = string;");
    expect(errors.match(/export const \w+ = ph\.error\(/g)).toHaveLength(2);
    expect(errors).not.toContain("InstanceType<");
    typeCheck(dir);
  }, 120_000);

  it("declares a type beside each replaced class a module, errors.ts or another file uses as a type", async () => {
    writeTodo(RECORDS);
    // The module names a class in a parameter type.
    edit(ITEMS, (text) =>
      text.replace(
        "export const todoItems",
        "export const describeMissing = (error: ItemNotFoundError) => error.message;\n\nexport const todoItems",
      ),
    );
    // errors.ts names its own class in a type predicate.
    edit(
      ERRORS,
      (text) =>
        `${text}\nexport const isDuplicate = (error: unknown): error is DuplicateItemError => error instanceof DuplicateItemError;\n`,
    );
    // A file outside the model names two classes no operation lists through
    // a namespace import, in a satisfies and an interface's extends.
    edit(ERRORS, (text) =>
      text.replace(
        "export class ItemNotFoundError",
        'export class StaleError extends Error {\n  errorCode = "STALE";\n}\n\nexport class LateError extends Error {\n  errorCode = "LATE";\n}\n\nexport class ItemNotFoundError',
      ),
    );
    write(
      "editors/todo/sample.ts",
      `import * as errors from "../../${MODEL}/v1/errors.js";\n\nexport const sample = new errors.StaleError() satisfies errors.StaleError;\nexport interface Late extends errors.LateError {\n  readonly at: string;\n}\n`,
    );

    apply(await migrate());

    const errors = read(dir, ERRORS);
    // The type follows the declaration.
    for (const name of [
      "ItemNotFoundError",
      "DuplicateItemError",
      "StaleError",
      "LateError",
    ]) {
      expect(errors).toMatch(
        new RegExp(
          `export const ${name} = ph\\.error\\([^;]*\\);\\nexport type ${name} = InstanceType<typeof ${name}>;\\n`,
        ),
      );
    }
    typeCheck(dir);
  }, 120_000);

  it("declares no type beside a class no file uses as a type, though another symbol of its name is one", async () => {
    writeTodo(RECORDS);
    // A type parameter of the class's name, and the class's own type.
    edit(ITEMS, (text) =>
      text.replace(
        "export const todoItems",
        "export const firstOf = <ItemNotFoundError,>(list: readonly ItemNotFoundError[]) => list[0];\nexport const errorClass: typeof DuplicateItemError = DuplicateItemError;\n\nexport const todoItems",
      ),
    );
    // An interface of the same name in a file that does not import the class.
    write(
      "editors/todo/local.ts",
      'interface ItemNotFoundError {\n  readonly id: string;\n}\n\nexport const missing: ItemNotFoundError = { id: "a" };\n',
    );

    apply(await migrate());

    expect(read(dir, ERRORS)).not.toContain("export type ");
    typeCheck(dir);
  }, 120_000);

  it("declares a class of errors.ts that no operation lists, and refuses one without a SCREAMING_SNAKE_CASE code", async () => {
    writeTodo(RECORDS);
    const extra = (code: string) =>
      edit(ERRORS, (text) =>
        text.replace(
          "export class ItemNotFoundError",
          `export class StaleError extends Error {\n  errorCode = "${code}";\n}\n\nexport class ItemNotFoundError`,
        ),
      );
    extra("stale");
    expect(await migrate()).toEqual({
      kind: "refused",
      dirName: "todo",
      refusals: [
        {
          file: ERRORS,
          reason:
            'Version 1 of acme/todo: no operation declares StaleError, a class in v1/errors.ts, and that class gives it the code "stale", which is not SCREAMING_SNAKE_CASE.',
          repair:
            "Declare StaleError with a SCREAMING_SNAKE_CASE code on the operations that throw it, or remove StaleError if nothing throws it, then migrate again.",
        },
      ],
    });

    writeTodo(RECORDS);
    extra("STALE");
    const migration = await migrate();
    apply(migration);

    expect(read(dir, ERRORS)).toContain(
      'export const StaleError = ph.error("StaleError", { code: "STALE" });',
    );
    expect(migration.kind === "converted" && migration.notes).toContain(
      "Version 1 of acme/todo: StaleError in v1/errors.ts is listed by no operation. It is now a ph.error declaration with its code STALE; list it on the operations that throw it.",
    );
    typeCheck(dir);
  }, 120_000);

  it("keeps ErrorCode and ReducerError in errors.ts, with the declared codes, while another file imports them", async () => {
    writeTodo(RECORDS);
    write(
      "editors/todo/codes.ts",
      `import type { ErrorCode, ReducerError } from "../../${MODEL}/v1/errors.js";\n\nexport const code: ErrorCode = "DUPLICATE_ITEM";\nexport type Rejection = ReducerError;\n`,
    );

    apply(await migrate());

    const errors = read(dir, ERRORS);
    expect(errors).toContain(
      'export type ErrorCode = "DUPLICATE_ITEM" | "ITEM_NOT_FOUND_ERROR";',
    );
    expect(errors).toContain(
      "export interface ReducerError {\n  errorCode: ErrorCode;\n}",
    );
    typeCheck(dir);
  }, 120_000);
});
