import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join, posix, relative } from "node:path";
import { Node, Project } from "ts-morph";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  assertDocumentModelBarrelsWritable,
  migrateDocumentModel,
  regenerateDocumentModelBarrels,
  type DocumentModelMigration,
} from "../../src/codegen/index.js";
import { formatFileText } from "../../src/utils/format-with-prettier.js";
import {
  createPackage,
  importSource,
  read,
  removePackage,
  typeCheck,
  writeLegacyModel,
} from "./package.js";

let dir: string;
beforeEach(async () => {
  dir = await createPackage();
  // Real projects resolve document-models/<dir> through tsconfig paths.
  const tsconfig = JSON.parse(read(dir, "tsconfig.json")) as {
    compilerOptions: Record<string, unknown>;
  };
  tsconfig.compilerOptions.paths = {
    "document-models/*": ["./document-models/*/index.ts"],
  };
  writeFileSync(join(dir, "tsconfig.json"), JSON.stringify(tsconfig));
  // Generated schema-first code imports zod, so every such project has it.
  symlinkSync(
    realpathSync(
      fileURLToPath(new URL("../../node_modules/zod", import.meta.url)),
    ),
    join(dir, "node_modules", "zod"),
    "junction",
  );
});
afterEach(() => removePackage(dir));

const model = (version: number) => `document-models/ledger/v${version}`;

function write(path: string, text: string) {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
}

/**
 * The import cycles among the package's files that load when `entry` loads,
 * each as the path from the first file on the cycle back to it. Only
 * `import type` and `export type` load nothing: the fixture sets
 * verbatimModuleSyntax, which keeps `import { type A }` as `import {}`.
 */
function loadTimeCycles(entry: string): string[][] {
  const project = new Project({ skipFileDependencyResolution: true });
  const resolveFrom = (from: string, specifier: string) => {
    const base = specifier.startsWith(".")
      ? posix.join(posix.dirname(from), specifier)
      : specifier.startsWith("document-models/")
        ? specifier
        : undefined;
    if (base === undefined) return undefined;
    const stem = base.replace(/\.js$/, "");
    return [`${stem}.ts`, `${stem}/index.ts`].find((path) =>
      existsSync(join(dir, path)),
    );
  };
  const cycles: string[][] = [];
  const stack: string[] = [];
  const done = new Set<string>();
  const visit = (path: string) => {
    stack.push(path);
    const file = project.createSourceFile(path, read(dir, path), {
      overwrite: true,
    });
    for (const declaration of [
      ...file.getImportDeclarations(),
      ...file.getExportDeclarations(),
    ]) {
      if (declaration.isTypeOnly()) continue;
      const specifier = declaration.getModuleSpecifierValue();
      const target =
        specifier === undefined ? undefined : resolveFrom(path, specifier);
      if (target === undefined || done.has(target)) continue;
      const open = stack.indexOf(target);
      if (open >= 0) cycles.push([...stack.slice(open), target]);
      else visit(target);
    }
    stack.pop();
    done.add(path);
  };
  visit(entry);
  return cycles;
}

/** The names each entry exports, and whether each is a value or only a type. */
function exportSurface(
  entries: readonly string[],
): Map<string, Map<string, "value" | "type">> {
  const project = new Project({
    tsConfigFilePath: join(dir, "tsconfig.json"),
    skipAddingFilesFromTsConfig: true,
  });
  return new Map(
    entries.map((entry) => {
      const file = project.addSourceFileAtPath(join(dir, entry));
      return [
        entry,
        new Map(
          [...file.getExportedDeclarations()].map(([name, declarations]) => [
            name,
            declarations.every(
              (declaration) =>
                Node.isTypeAliasDeclaration(declaration) ||
                Node.isInterfaceDeclaration(declaration),
            )
              ? ("type" as const)
              : ("value" as const),
          ]),
        ),
      ] as const;
    }),
  );
}

/** The module names a file's import and export declarations name. */
const moduleSpecifiers = (text: string) =>
  [...text.matchAll(/(?:\bfrom|^import)\s*["']([^"']+)["']/gm)].map(
    (match) => match[1],
  );

/** The package's sources, by project-relative path, as ph migrate reads them. */
function sources(): Map<string, string> {
  const files = new Map<string, string>();
  const visit = (current: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true })) {
      const path = join(current, entry.name);
      if (entry.isDirectory()) {
        if (entry.name !== "node_modules") visit(path);
      } else if (/\.(?:[cm]?[jt]sx?|json|graphql)$/.test(entry.name)) {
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

function apply(migration: DocumentModelMigration) {
  if (migration.kind !== "converted") {
    throw new Error(
      `not converted: ${migration.refusals.map((refusal) => refusal.reason).join("; ")}`,
    );
  }
  for (const file of migration.files) {
    if (file.after === null) {
      rmSync(join(dir, file.path));
      // ph migrate removes the directories the deletions empty.
      for (
        let parent = dirname(join(dir, file.path));
        readdirSync(parent).length === 0;
        parent = dirname(parent)
      ) {
        rmSync(parent, { recursive: true });
      }
    } else {
      write(file.path, file.after);
    }
  }
}

const migrate = (renameConflictingTypes = false, dirName = "ledger") =>
  migrateDocumentModel({
    documentModelsDir: "document-models",
    dirName,
    files: sources(),
    renameConflictingTypes,
  });

/** Asserts a refusal, whatever else the migration also refused. */
function expectRefusal(
  migration: DocumentModelMigration,
  {
    reason,
    repair,
    ...at
  }: { file?: string; line?: number; reason: string; repair?: string },
) {
  const refusals = migration.kind === "refused" ? migration.refusals : [];
  for (const refusal of refusals) {
    expect(`${refusal.reason}\n${refusal.repair}`).not.toMatch(
      /(schema|code)[- ]first/i,
    );
  }
  const found = refusals.find((refusal) => refusal.reason.includes(reason));
  expect(
    found,
    `no refusal contains "${reason}"; refused: ${refusals.map((refusal) => refusal.reason).join(" | ")}`,
  ).toMatchObject(at);
  expect(found?.repair ?? "").toContain(repair ?? "");
}

/** The fixture package installs no React, so it drops the generated hooks. */
function withoutHooks(version: string) {
  rmSync(join(dir, version, "hooks.ts"));
  const index = read(dir, `${version}/index.ts`);
  write(
    `${version}/index.ts`,
    index.replace('export * from "./hooks.js";\n', ""),
  );
}

/** Reducers written the ways real projects write them. */
async function implementLedger(dir: string) {
  await writeLegacyModel(dir, "ledger");
  for (const version of [1, 2]) {
    withoutHooks(model(version));
    write(
      `${model(version)}/src/rules.ts`,
      "export function trimmed(text: string | null | undefined): string | null {\n  return text?.trim() || null;\n}\n",
    );
    const helper = `
/** Refuses an id the ledger already holds. */
export function assertNew(entries: readonly LedgerEntry[], id: string) {
  if (entries.some((entry) => entry.id === id)) {
    throw new DuplicateEntryError(\`Entry \${id} exists\`);
  }
}
`;
    // Version 1 throws its declared error in the reducer, version 2 in a helper.
    const check =
      version === 1
        ? `if (state.entries.some((entry) => entry.id === input.id)) {
      throw new DuplicateEntryError(\`Entry \${input.id} exists\`);
    }`
        : "assertNew(state.entries, input.id);";
    write(
      `${model(version)}/src/reducers/entries.ts`,
      `import type { LedgerEntriesOperations${version === 1 ? "" : ", LedgerEntry"} } from "document-models/ledger/v${version}";
import { DuplicateEntryError } from "../../gen/entries/error.js";
import { AddEntryInputSchema } from "../../gen/schema/zod.js";
import { trimmed } from "../rules.js";
${version === 1 ? "" : helper}
export const ledgerEntriesOperations: LedgerEntriesOperations = {
  // Entries keep the order they were added in.
  addEntryOperation(state, { input }) {
    AddEntryInputSchema().parse(input);
    ${check}
    state.entries.push({ id: input.id, amount: input.amount${version > 1 ? ", note: input.note ?? null" : ""} });
  },
  setTitleOperation: (ledger, action) => {
    const _input = action.input;
    ledger.title = trimmed(_input.title);
  },
};
`,
    );
  }
  write(
    "document-models/ledger/upgrades/v2.ts",
    `import type { Action, PHDocument, UpgradeTransition } from "document-model";
import type { LedgerPHState as StateV1 } from "document-models/ledger/v1";
import type { LedgerPHState as StateV2 } from "document-models/ledger/v2";

function upgradeReducer(document: PHDocument<StateV1>, action: Action): PHDocument<StateV2> {
  const global = (state: StateV1["global"]) => ({
    ...state,
    entries: state.entries.map((entry) => ({ ...entry, note: null })),
  });
  return {
    ...document,
    state: { ...document.state, global: global(document.state.global) },
    initialState: { ...document.initialState, global: global(document.initialState.global) },
    operations: { ...document.operations },
    clipboard: [],
  } as unknown as PHDocument<StateV2>;
  void action;
}

export const v2: UpgradeTransition = { toVersion: 2, upgradeReducer, description: "Entries have a note." };
`,
  );
  write(
    `${model(2)}/src/tests/rules.test.ts`,
    'import { expect, it } from "vitest";\nimport { trimmed } from "../rules.js";\n\nit("trims", () => expect(trimmed(" a ")).toBe("a"));\n',
  );
  write(
    "editors/ledger/lazy.ts",
    'export const load = () => import("../../document-models/ledger/v2/gen/index.js");\n',
  );
  // A consumer outside the model that reached into the generated code.
  write(
    "editors/ledger/summary.ts",
    `import { addEntry, AddEntryInputSchema, type AcmeCursor, type LedgerEntry, type LedgerTag } from "../../document-models/ledger/v2/gen/index.js";
import { isLedgerDocument } from "document-models/ledger";

export const first = addEntry({ id: "e1", amount: 1 });
export const isLedger = isLedgerDocument;
export const fields = AddEntryInputSchema().shape.amount;
export const idOnly = AddEntryInputSchema().pick({ id: true });
export const tag: LedgerTag = { name: "a", children: [{ name: "b", children: [] }] };
// @ts-expect-error a recursive type keeps its field types
export const wrong: LedgerTag = { name: 1, children: [] };
export type Summary = { readonly entries: readonly LedgerEntry[]; readonly cursor: AcmeCursor | null | undefined };
`,
  );
}

type Module = {
  reducer: (
    document: unknown,
    action: unknown,
  ) => {
    state: { global: { title: string | null; entries: unknown[] } };
    operations: { global: { error?: string }[] };
  };
  actions: Record<string, (input: unknown) => unknown>;
  utils: { createDocument: () => unknown; fileExtension: string };
};

async function expectLedgerLoads() {
  await regenerateDocumentModelBarrels(dir);
  expect(loadTimeCycles("document-models/ledger/index.ts")).toEqual([]);
  typeCheck(dir);
  const namespace = await importSource(
    dir,
    "./document-models/ledger/index.ts",
  );
  const { reducer: reduce, actions, utils } = namespace.Ledger as Module;
  const document = reduce(
    utils.createDocument(),
    actions.addEntry({ id: "e1", amount: 5, note: "rent" }),
  );
  expect(document.state.global.entries).toEqual([
    { id: "e1", amount: 5, note: "rent" },
  ]);
}

describe("migrateDocumentModel", () => {
  it.each([
    ["spread", "...{},"],
    ["extra property", "extra: 1,"],
    ["accessor", "get extra() { return 1; },"],
    ["computed property", '["extra"]: 1,'],
    ["duplicate operation", "addEntryOperation() {},"],
  ])("refuses an operations object with a %s", async (_, member) => {
    await implementLedger(dir);
    editFile(
      REDUCER,
      "ledgerEntriesOperations: LedgerEntriesOperations = {",
      `ledgerEntriesOperations: LedgerEntriesOperations = { ${member}`,
    );
    const before = sources();
    expectRefusal(await migrate(), {
      file: REDUCER,
      reason: "whose behavior cannot be preserved",
    });
    expect(sources()).toEqual(before);
  });

  it.each([
    ["keeps a stored module name as the module's key", "Entries", "Entries"],
    [
      "declares a stored module name that cannot be a key under its camelCase",
      "entries!",
      "entries",
    ],
  ])("%s", async (_, storedName, key) => {
    await implementLedger(dir);
    editSpecification((specification) => {
      specification.modules[0].name = storedName;
    });
    const migration = await migrate();
    apply(migration);
    const moduleNames = (documentModel: unknown) =>
      (
        documentModel as {
          specifications: { modules: { name: string }[] }[];
        }
      ).specifications[0].modules.map((module) => module.name);
    const { LedgerV1 } = (await importSource(
      dir,
      "./document-models/ledger/index.ts",
    )) as { LedgerV1: { documentModel: { global: unknown } } };
    expect(moduleNames(LedgerV1.documentModel.global)).toEqual([key]);
    const version = await importSource(
      dir,
      "./document-models/ledger/v1/index.ts",
    );
    expect(moduleNames(version.documentModel)).toEqual([storedName]);
    const renamed =
      migration.kind === "converted" &&
      migration.notes.some((note) => note.includes(`${storedName} → ${key}`));
    expect(renamed).toBe(storedName !== key);
  });

  it.each(["pLNotes", "plNotes"])(
    "keeps the reducer and manifest spelling %s for a model named P&L Notes",
    async (camel) => {
      await implementLedger(dir);
      for (const [path, text] of sources()) {
        const renamed = text
          .replaceAll("Ledger", "PLNotes")
          .replace(/\bledger(?=[A-Z])/g, camel)
          .replaceAll('"PLNotes"', '"P&L Notes"');
        if (text !== renamed) write(path, renamed);
      }
      await regenerateDocumentModelBarrels(dir);
      const manifest = camel + "UpgradeManifest";
      expect(read(dir, "document-models/upgrade-manifests.ts")).toContain(
        manifest,
      );
      apply(await migrate());
      assertDocumentModelBarrelsWritable(dir);
      await regenerateDocumentModelBarrels(dir);
      expect(await regenerateDocumentModelBarrels(dir)).toEqual([]);
      expect(read(dir, model(1) + "/modules/entries.ts")).toContain("trimmed");
      typeCheck(dir);
    },
  );

  it("leaves unchanged package files alone on a conversion retry", async () => {
    await implementLedger(dir);
    apply(await migrate());
    await regenerateDocumentModelBarrels(dir);
    const file = join(dir, "powerhouse.manifest.json");
    const time = new Date("2020-01-01T00:00:00.000Z");
    utimesSync(file, time, time);
    const before = sources();
    expect(await regenerateDocumentModelBarrels(dir)).toEqual([]);
    expect(sources()).toEqual(before);
    expect(statSync(file).mtime).toEqual(time);
  });

  it("loads a migrated model when a file-only caller leaves empty generated folders", async () => {
    await implementLedger(dir);
    apply(await migrate());
    mkdirSync(join(dir, model(1), "gen", "schema"), { recursive: true });
    await regenerateDocumentModelBarrels(dir);
    expect(read(dir, "document-models/index.ts")).toContain(
      "export const LedgerV1",
    );
    expect(await regenerateDocumentModelBarrels(dir)).toEqual([]);
    typeCheck(dir);
  });

  it("keeps the original generated type names when the first version value was renamed", async () => {
    await implementLedger(dir);
    const entry = model(1) + "/module.ts";
    write(
      entry,
      read(dir, entry).replace("const Ledger =", "const Register ="),
    );
    await regenerateDocumentModelBarrels(dir);
    expect(read(dir, "document-models/index.ts")).toContain(
      "Register as RegisterV1",
    );
    apply(await migrate());
    await regenerateDocumentModelBarrels(dir);
    expect(await regenerateDocumentModelBarrels(dir)).toEqual([]);
    write(
      "consumer.ts",
      [
        'import {RegisterV1, LedgerV1} from "./document-models/index.js";',
        'import {Register, type LedgerPHState,type LedgerEntriesOperations} from "./document-models/ledger/v1/index.js";',
        "export type Before = [LedgerPHState, LedgerEntriesOperations];",
        "export const same = RegisterV1===LedgerV1 && Register===LedgerV1;",
      ].join("\n"),
    );
    expect((await importSource(dir, "./consumer.ts")).same).toBe(true);
    typeCheck(dir);
  });

  it("regenerates after migration with distinct legacy version and manifest names", async () => {
    await implementLedger(dir);
    const module = model(2) + "/module.ts";
    write(module, read(dir, module).replace("const Ledger =", "const Book ="));
    for (const leaf of ["upgrade-manifest", "index"]) {
      const path = "document-models/ledger/upgrades/" + leaf + ".ts";
      write(
        path,
        read(dir, path).replaceAll("ledgerUpgradeManifest", "bookManifest"),
      );
    }
    await regenerateDocumentModelBarrels(dir);
    expect(read(dir, "document-models/index.ts")).toContain("Book as BookV2");
    expect(read(dir, "document-models/upgrade-manifests.ts")).toContain(
      "bookManifest",
    );
    assertDocumentModelBarrelsWritable(dir);
    apply(await migrate());

    // A retry in a different process has no list of converted directories.
    assertDocumentModelBarrelsWritable(dir);
    await regenerateDocumentModelBarrels(dir, new Set(["ledger"]));
    expect(await regenerateDocumentModelBarrels(dir)).toEqual([]);
    write(
      "consumer.ts",
      [
        'import { BookV2, LedgerV2 as canonicalV2 } from "./document-models/index.js";',
        'import { LedgerV2, bookManifest as rootManifest } from "./document-models/ledger/index.js";',
        'import { Book } from "./document-models/ledger/v2/index.js";',
        'import { bookManifest, ledgerUpgradeManifest } from "./document-models/ledger/upgrades/index.js";',
        "export const same = Book === LedgerV2 && BookV2 === canonicalV2 && canonicalV2 === LedgerV2 && bookManifest === ledgerUpgradeManifest && rootManifest.documentType === bookManifest.documentType;",
      ].join("\n"),
    );
    expect((await importSource(dir, "./consumer.ts")).same).toBe(true);
    typeCheck(dir);
  });

  it("protects live replacements for the converted model's own names", async () => {
    await implementLedger(dir);
    apply(await migrate());
    const original = sources();
    for (const path of ["module.ts", "index.ts"]) {
      const entry = model(1) + "/" + path;
      write(entry, "export const Ledger = { mine: true };\n");
      expect(() => assertDocumentModelBarrelsWritable(dir)).toThrow("Ledger");
      await expect(
        regenerateDocumentModelBarrels(dir, new Set(["ledger"])),
      ).rejects.toThrow("Ledger");
      for (const file of [
        "index.ts",
        "document-models.ts",
        "upgrade-manifests.ts",
      ]) {
        const barrel = "document-models/" + file;
        expect(read(dir, barrel)).toEqual(original.get(barrel));
      }
      const text = original.get(entry);
      if (text === undefined) rmSync(join(dir, entry));
      else write(entry, text);
    }
    await regenerateDocumentModelBarrels(dir);
    expect(await regenerateDocumentModelBarrels(dir)).toEqual([]);
  });

  it("recognizes only the converted family's original barrel entries on a later run", async () => {
    await implementLedger(dir);
    apply(await migrate());
    for (const [file, binding, replacement] of [
      ["index.ts", "Ledger as LedgerV1", "helper as helperV1"],
      ["document-models.ts", "Ledger", "helper"],
      ["upgrade-manifests.ts", "ledgerUpgradeManifest", "v2"],
    ]) {
      const path = "document-models/" + file;
      const original = read(dir, path);
      const edited = original.replaceAll(binding, replacement);
      expect(edited).not.toBe(original);
      write(path, edited);
      await expect(regenerateDocumentModelBarrels(dir)).rejects.toThrow(
        replacement,
      );
      await expect(
        regenerateDocumentModelBarrels(dir, new Set(["ledger"])),
      ).rejects.toThrow(replacement);
      expect(read(dir, path)).toBe(edited);
      write(path, original);
    }
    await regenerateDocumentModelBarrels(dir);
    expect(await regenerateDocumentModelBarrels(dir)).toEqual([]);
    typeCheck(dir);
  });

  it("selects the imported operations binding rather than a preceding helper object", async () => {
    await implementLedger(dir);
    const text = read(dir, REDUCER);
    const start = text.indexOf("export const ledgerEntriesOperations");
    const declaration = text.slice(start);
    write(
      REDUCER,
      text.slice(0, start) +
        declaration
          .replace("export const ledgerEntriesOperations", "const decoy")
          .replace(
            "ledger.title = trimmed(_input.title);",
            'ledger.title = "wrong";',
          ) +
        declaration,
    );
    const checkTitle = ({ reducer, actions, utils }: Module) => {
      expect(
        reducer(utils.createDocument(), actions.setTitle({ title: " Q1 " }))
          .state.global.title,
      ).toBe("Q1");
    };
    const original = await importSource(
      dir,
      "./document-models/ledger/v1/index.ts",
    );
    checkTitle(original.Ledger as Module);
    apply(await migrate());
    await regenerateDocumentModelBarrels(dir);
    typeCheck(dir);
    const migrated = await importSource(
      dir,
      "./document-models/ledger/index.ts",
    );
    checkTitle(migrated.LedgerV1 as Module);
  }, 120_000);

  it("preserves initialization from an unused named value import", async () => {
    await implementLedger(dir);
    const config = JSON.parse(read(dir, "tsconfig.json")) as {
      compilerOptions: Record<string, unknown>;
    };
    config.compilerOptions.verbatimModuleSyntax = true;
    write("tsconfig.json", JSON.stringify(config));
    write(
      "scripts/bootstrap.ts",
      'declare global { var migrationImportInit: string | undefined; } export const boot = (globalThis.migrationImportInit = "initialized");',
    );
    write(
      REDUCER,
      'import { boot } from "../../../../../scripts/bootstrap.js";\n' +
        read(dir, REDUCER).replace(
          "ledger.title = trimmed(_input.title);",
          'ledger.title = globalThis.migrationImportInit ?? "missing";',
        ),
    );
    const check = async (specifier: `./${string}`, name: string) => {
      Reflect.deleteProperty(globalThis, "migrationImportInit");
      const namespace = await importSource(dir, specifier);
      const { reducer, actions, utils } = namespace[name] as Module;
      expect(
        reducer(utils.createDocument(), actions.setTitle({ title: "ignored" }))
          .state.global.title,
      ).toBe("initialized");
    };
    try {
      await check("./document-models/ledger/v1/index.ts", "Ledger");
      apply(await migrate());
      await regenerateDocumentModelBarrels(dir);
      await check("./document-models/ledger/index.ts", "LedgerV1");
    } finally {
      Reflect.deleteProperty(globalThis, "migrationImportInit");
    }
  }, 120_000);

  it("refuses an exported reducer alias with a same-named local decoy", async () => {
    await implementLedger(dir);
    const text = read(dir, REDUCER);
    const start = text.indexOf("export const ledgerEntriesOperations");
    const declaration = text.slice(start);
    write(
      REDUCER,
      text.slice(0, start) +
        declaration
          .replace(
            "export const ledgerEntriesOperations",
            "const ledgerEntriesOperations",
          )
          .replace(
            "ledger.title = trimmed(_input.title);",
            'ledger.title = "wrong";',
          ) +
        declaration.replace(
          "export const ledgerEntriesOperations",
          "const actual",
        ) +
        "\nexport { actual as ledgerEntriesOperations };\n",
    );
    const original = await importSource(
      dir,
      "./document-models/ledger/v1/index.ts",
    );
    const { reducer, actions, utils } = original.Ledger as Module;
    expect(
      reducer(utils.createDocument(), actions.setTitle({ title: " Q1 " })).state
        .global.title,
    ).toBe("Q1");
    const before = sources();
    expectRefusal(await migrate(), {
      file: REDUCER,
      reason: "No directly exported reducer object",
      repair: "Declare the operations object directly with export const",
    });
    expect(sources()).toEqual(before);
  }, 120_000);

  it.each(["package export", "exact TypeScript path"])(
    "keeps an imported action usable when its %s only maps the old file",
    async (kind) => {
      await implementLedger(dir);
      const path = "document-models/ledger/v1/gen/creators";
      const specifier =
        kind === "package export" ? `@acme/things/${path}` : path;
      if (kind === "package export") {
        write(
          "package.json",
          JSON.stringify({
            name: "@acme/things",
            type: "module",
            exports: { [`./${path}`]: `./${path}.ts` },
          }),
        );
      } else {
        write(
          "tsconfig.json",
          JSON.stringify({
            compilerOptions: {
              module: "nodenext",
              target: "esnext",
              strict: true,
              skipLibCheck: true,
              paths: {
                [path]: [`./${path}.ts`],
                "document-models/ledger/v1": [
                  "./document-models/ledger/v1/index.ts",
                ],
                "document-models/ledger/v2": [
                  "./document-models/ledger/v2/index.ts",
                ],
                "document-models/ledger/upgrades": [
                  "./document-models/ledger/upgrades/index.ts",
                ],
              },
            },
          }),
        );
      }
      write(
        "alias-consumer.ts",
        `import { setTitle } from ${JSON.stringify(specifier)};\nexport const action = setTitle({ title: "Q1" });\n`,
      );
      const expected = {
        action: { type: "SET_TITLE", input: { title: "Q1" } },
      };
      expect(await importSource(dir, "./alias-consumer.ts")).toMatchObject(
        expected,
      );
      apply(await migrate());
      expect(await importSource(dir, "./alias-consumer.ts")).toMatchObject(
        expected,
      );
    },
    120_000,
  );

  it("keeps sibling declarations and their exports when replacing the operations object", async () => {
    await implementLedger(dir);
    editFile(
      REDUCER,
      "export const ledgerEntriesOperations",
      'export const prefix = "[", ledgerEntriesOperations',
    );
    editFile(REDUCER, /\n};\n$/, '\n}, suffix = "]";\n');
    editFile(
      REDUCER,
      "ledger.title = trimmed(_input.title);",
      "ledger.title = prefix + trimmed(_input.title) + suffix;",
    );
    write(
      "labels.ts",
      `export { prefix, suffix } from "./${REDUCER.replace(/\.ts$/, ".js")}";\n`,
    );
    expect(await importSource(dir, "./labels.ts")).toMatchObject({
      prefix: "[",
      suffix: "]",
    });
    apply(await migrate());
    await regenerateDocumentModelBarrels(dir);
    typeCheck(dir);
    expect(await importSource(dir, "./labels.ts")).toMatchObject({
      prefix: "[",
      suffix: "]",
    });
    const namespace = await importSource(
      dir,
      "./document-models/ledger/index.ts",
    );
    const { reducer, actions, utils } = namespace.LedgerV1 as Module;
    expect(
      reducer(utils.createDocument(), actions.setTitle({ title: " Q1 " })).state
        .global.title,
    ).toBe("[Q1]");
  }, 120_000);

  it("writes the converted layout without a compat folder and keeps each reducer's behaviour and the generated names", async () => {
    await implementLedger(dir);
    const generated = await Promise.all(
      [1, 2].map(async (version) =>
        Object.keys(await importSource(dir, `./${model(version)}/index.ts`)),
      ),
    );
    const generatedRoot = Object.keys(
      await importSource(dir, "./document-models/ledger/index.ts"),
    );
    apply(await migrate());
    expect(await regenerateDocumentModelBarrels(dir)).toEqual(
      expect.arrayContaining([
        "document-models/document-models.ts",
        "document-models/index.ts",
      ]),
    );
    expect(read(dir, "document-models/index.ts")).not.toContain("module.js");

    expect(existsSync(join(dir, "document-models/ledger/compat"))).toBe(false);
    for (const version of [1, 2]) {
      for (const gone of [
        "gen",
        "src",
        "hooks.ts",
        "module.ts",
        "actions.ts",
      ]) {
        expect(existsSync(join(dir, model(version), gone))).toBe(false);
      }
      for (const file of [
        "definition.ts",
        "version.ts",
        "index.ts",
        "schema.ts",
        "names.ts",
        "custom.ts",
        "modules/entries.ts",
        "rules.ts",
        "utils.ts",
      ]) {
        expect(existsSync(join(dir, model(version), file))).toBe(true);
      }
      expect(read(dir, `${model(version)}/version.ts`)).toContain(
        `export const ledgerV${version} = ledgerModel.version({`,
      );
      const index = read(dir, `${model(version)}/index.ts`);
      for (const file of ["schema", "names", "custom"]) {
        expect(index).toContain(`export * from "./${file}.js";`);
      }
      // src/index.ts moves to custom.ts.
      expect(read(dir, `${model(version)}/custom.ts`)).toContain(
        'export * from "./utils.js";',
      );
      expect(read(dir, `${model(version)}/names.ts`)).toContain(
        'from "../family.js"',
      );
      // schema.ts reads the definition and nothing the model loads.
      expect(
        moduleSpecifiers(read(dir, `${model(version)}/schema.ts`)),
      ).toEqual(expect.arrayContaining(["./definition.js"]));
      for (const specifier of moduleSpecifiers(
        read(dir, `${model(version)}/schema.ts`),
      )) {
        expect(["document-model", "zod", "./definition.js"]).toContain(
          specifier,
        );
      }
      // Every operation input is declared in the definition.
      const definition = read(dir, `${model(version)}/definition.ts`);
      for (const input of ["AddEntryInput", "SetTitleInput"]) {
        expect(definition).toContain(
          `export const ${input} = ph.input("${input}", {`,
        );
      }
      expect(read(dir, `${model(version)}/modules/entries.ts`)).not.toContain(
        "ph.input(",
      );
    }
    for (const gone of [
      "ledger.json",
      "upgrades/upgrade-manifest.ts",
      "upgrades/versions.ts",
    ]) {
      expect(existsSync(join(dir, "document-models/ledger", gone))).toBe(false);
    }
    const family = read(dir, "document-models/ledger/family.ts");
    for (const version of [1, 2]) {
      expect(family).toContain(
        `import { ledgerV${version} } from "./v${version}/version.js";`,
      );
    }
    expect(family).toContain(
      "export const ledgerUpgradeManifest = family.upgradeManifest;",
    );
    const root = read(dir, "document-models/ledger/index.ts");
    expect(root).toContain(
      'export { Ledger, ledgerUpgradeManifest, LedgerV1, LedgerV2 } from "./family.js";',
    );
    expect(root).toContain('export { v2 } from "./upgrades/v2.js";');
    expect(root).toContain('export * from "./v2/index.js";');
    expect(read(dir, "document-models/ledger/upgrades/index.ts")).toContain(
      "upgrades: { v2 },",
    );
    expect(read(dir, "document-models/ledger/upgrades/v2.ts")).toContain(
      "entries.map((entry) => ({ ...entry, note: null }))",
    );

    // Each version declares its errors once in errors.ts, writing the code
    // because it differs from the one the name derives. The reducer and the
    // helper throw the declared class, which the operation lists.
    for (const version of [1, 2]) {
      expect(read(dir, `${model(version)}/errors.ts`)).toContain(
        'export const DuplicateEntryError = ph.error("DuplicateEntryError", {\n  code: "DUPLICATE_ENTRY",\n  description: "The id is taken",\n});',
      );
      const entries = read(dir, `${model(version)}/modules/entries.ts`);
      expect(entries).toContain(
        'import { DuplicateEntryError } from "../errors.js";',
      );
      expect(entries).toContain("errors: [DuplicateEntryError],");
    }
    expect(read(dir, `${model(1)}/modules/entries.ts`)).toContain(
      "reduce(state, _input, { action: { input } }) {",
    );

    // The reducer body and its helper move unchanged; parameters bind from the context.
    const module = read(dir, `${model(2)}/modules/entries.ts`);
    expect(module).toContain("export function assertNew(");
    expect(module).toContain("reduce(state, _input, { action: { input } }) {");
    // The reducer declares _input itself, so the input parameter takes another name.
    expect(module).toContain("reduce(ledger, _input2, { action }) {");
    expect(module).toContain('import { trimmed } from "../rules.js";');

    // A test under src/ keeps running, and a lazy import of the generated
    // barrel names the version's index.ts.
    expect(read(dir, `${model(2)}/tests/rules.test.ts`)).toContain(
      'from "../rules.js"',
    );
    expect(read(dir, "editors/ledger/lazy.ts")).toContain(
      'import("../../document-models/ledger/v2/index.js")',
    );
    // A reducer reads the input schema from schema.ts and the input from the
    // definition, neither of which loads the module.
    const entries = read(dir, `${model(1)}/modules/entries.ts`);
    expect(entries).toContain(
      'import { AddEntryInputSchema } from "../schema.js";',
    );
    expect(entries).toContain(
      'import { AddEntryInput, ledgerModel, SetTitleInput } from "../definition.js";',
    );
    expect(entries).toContain("input: AddEntryInput,");

    // graphql-codegen named the SDL type ACMECursor AcmeCursor.
    const names = `${read(dir, `${model(2)}/schema.ts`)}${read(dir, `${model(2)}/names.ts`)}`;
    for (const name of [
      "export type AcmeCursor",
      "export function AcmeCursorSchema",
      "export const { addEntry, setTitle }",
      "export function isLedgerDocument",
      "export function createLedgerDocument",
      "export const ledgerDocumentType",
      "export interface LedgerEntriesOperations",
      "export const { supportedVersions, latestVersion }",
      "export const isDefinedNonNullAny",
      "export const definedNonNullAnySchema",
    ]) {
      expect(names).toContain(name);
    }

    // A consumer of a removed generated file now names the files that
    // declare its names; one of the model's index.ts is left as it is.
    const summary = read(dir, "editors/ledger/summary.ts");
    expect(summary).toContain(
      'import { addEntry } from "../../document-models/ledger/v2/names.js";',
    );
    expect(summary).toContain(
      'from "../../document-models/ledger/v2/schema.js"',
    );
    expect(summary).toContain(
      'import { isLedgerDocument } from "document-models/ledger";',
    );

    typeCheck(dir);

    const operationNames = (model: unknown) =>
      (
        model as {
          specifications: { modules: { operations: { name: string }[] }[] }[];
        }
      ).specifications.flatMap((specification) =>
        specification.modules.flatMap((module) =>
          module.operations.map((operation) => operation.name),
        ),
      );
    for (const version of [1, 2]) {
      const names = await importSource(dir, `./${model(version)}/index.ts`);
      expect(Object.keys(names)).toEqual(
        expect.arrayContaining(generated[version - 1]),
      );
      // The version's document model keeps the operation names the stored
      // specification held, here one that is not its action type.
      expect(operationNames(names.documentModel)).toEqual(
        expect.arrayContaining(["addEntry", "SET_TITLE"]),
      );
    }

    const namespace = await importSource(
      dir,
      "./document-models/ledger/index.ts",
    );
    expect(Object.keys(namespace)).toEqual(
      expect.arrayContaining([
        ...generatedRoot,
        "Ledger",
        "LedgerV1",
        "LedgerV2",
        "ledgerUpgradeManifest",
      ]),
    );
    // The model's Ledger is the family's, not the version's re-export.
    expect(namespace.Ledger).toBe(namespace.LedgerV2);
    const { reducer, actions, utils } = namespace.LedgerV2 as Module;
    expect(utils.fileExtension).toBe("");
    // The model itself stores each operation under its action type.
    expect(
      operationNames(
        (namespace.LedgerV2 as { documentModel: { global: unknown } })
          .documentModel.global,
      ),
    ).toEqual(expect.arrayContaining(["ADD_ENTRY", "SET_TITLE"]));
    let document = reducer(
      utils.createDocument(),
      actions.addEntry({ id: "e1", amount: 5, note: "rent" }),
    );
    document = reducer(document, actions.setTitle({ title: "  Q1  " }));
    expect(document.state.global).toMatchObject({
      title: "Q1",
      entries: [{ id: "e1", amount: 5, note: "rent" }],
    });
    document = reducer(document, actions.addEntry({ id: "e1", amount: 7 }));
    expect(document.operations.global.at(-1)?.error).toBe("Entry e1 exists");
    expect(document.state.global.entries).toHaveLength(1);

    const v1 = namespace.LedgerV1 as Module;
    const add = v1.actions.addEntry({ id: "e1", amount: 1 });
    const duplicate = v1.reducer(
      v1.reducer(v1.utils.createDocument(), add),
      add,
    );
    expect(duplicate.operations.global.at(-1)?.error).toBe("Entry e1 exists");
  }, 240_000);

  it("points other files at the declared errors, notes their instanceof checks and changed codes, and moves src/ files beside the existing ones", async () => {
    await implementLedger(dir);
    // Another file catches version 2's class; version 1's generated class
    // reports its name, which the declared code does not.
    write(
      "editors/ledger/catch.ts",
      'import { DuplicateEntryError } from "../../document-models/ledger/v2/gen/entries/error.js";\nexport const isDuplicate = (error: unknown) => error instanceof DuplicateEntryError;\n',
    );
    // v2/errors.ts keeps the types another file imports.
    write(
      "editors/ledger/codes.ts",
      'import type { ErrorCode, ReducerError } from "../../document-models/ledger/v2/gen/entries/error.js";\n\nexport const code: ErrorCode = "DUPLICATE_ENTRY";\nexport type Rejection = ReducerError;\n',
    );
    const error = `${model(1)}/gen/entries/error.ts`;
    write(
      error,
      read(dir, error).replace(
        'errorCode = "DUPLICATE_ENTRY"',
        'errorCode = "DuplicateEntryError"',
      ),
    );
    write(`${model(2)}/rules.ts`, "export const kept = true;\n");
    const migration = await migrate();
    apply(migration);
    await regenerateDocumentModelBarrels(dir);
    for (const version of [1, 2]) {
      expect(read(dir, `${model(version)}/modules/entries.ts`)).toContain(
        'import { DuplicateEntryError } from "../errors.js";',
      );
      expect(read(dir, `${model(version)}/modules/entries.ts`)).toContain(
        "errors: [DuplicateEntryError]",
      );
    }
    expect(read(dir, "editors/ledger/catch.ts")).toContain(
      'from "../../document-models/ledger/v2/errors.js"',
    );
    expect(read(dir, "editors/ledger/codes.ts")).toContain(
      'from "../../document-models/ledger/v2/errors.js"',
    );
    expect(read(dir, `${model(2)}/errors.ts`)).toContain(
      'export type ErrorCode = "DUPLICATE_ENTRY";\n\nexport interface ReducerError {\n  errorCode: ErrorCode;\n}',
    );
    expect(migration.kind === "converted" && migration.notes).toEqual(
      expect.arrayContaining([
        'Version 1 of acme/ledger: rejections now report the codes the model declares, where the generated error classes reported others: DuplicateEntryError "DuplicateEntryError" → "DUPLICATE_ENTRY".',
        "editors/ledger/catch.ts:2 uses instanceof DuplicateEntryError, which matches only an instance thrown in the same process. To recognize a rejection, use DuplicateEntryError.is(value).",
      ]),
    );
    expect(read(dir, `${model(2)}/rules.ts`)).toBe(
      "export const kept = true;\n",
    );
    expect(read(dir, `${model(2)}/rules-2.ts`)).toContain(
      "export function trimmed(",
    );
    expect(read(dir, `${model(2)}/modules/entries.ts`)).toContain(
      'import { trimmed } from "../rules-2.js";',
    );
    typeCheck(dir);
  }, 240_000);

  it("declares a shared error once and describes each operation whose wording differs", async () => {
    await implementLedger(dir);
    editSpecification((specification) => {
      const [addEntry, setTitle] = specification.modules[0].operations;
      setTitle.errors.push(
        {
          ...addEntry.errors[0],
          id: "duplicate-title",
          description: "The title names an existing entry",
        },
        {
          id: "too-long",
          name: "TitleTooLong",
          code: "TITLE_TOO_LONG",
          description: "",
          template: "",
        },
      );
    });
    const stored = (
      JSON.parse(read(dir, SPEC)) as StoredLedger
    ).specifications[0].modules[0].operations.map(({ errors }) =>
      errors.map(({ name, code, description }) => ({
        name,
        code,
        description: description || null,
      })),
    );
    apply(await migrate());
    const errors = read(dir, `${model(1)}/errors.ts`);
    // Two listings, two wordings: no description is the declaration's.
    expect(errors).toContain(
      'export const DuplicateEntryError = ph.error("DuplicateEntryError", {\n  code: "DUPLICATE_ENTRY",\n});',
    );
    // A code the name derives is not written.
    expect(errors).toContain(
      'export const TitleTooLong = ph.error("TitleTooLong");',
    );
    const entries = read(dir, `${model(1)}/modules/entries.ts`);
    expect(entries).toContain(
      'errors: [DuplicateEntryError.describe("The id is taken")],',
    );
    expect(entries).toContain(
      'DuplicateEntryError.describe("The title names an existing entry"),\n        TitleTooLong,',
    );
    expect(entries).toContain(
      'import { TitleTooLong, DuplicateEntryError } from "../errors.js";',
    );
    const { LedgerV1 } = (await importSource(
      dir,
      "./document-models/ledger/index.ts",
    )) as {
      LedgerV1: {
        documentModel: {
          global: {
            specifications: {
              modules: {
                operations: {
                  errors: {
                    name: string;
                    code: string;
                    description: string | null;
                  }[];
                }[];
              }[];
            }[];
          };
        };
      };
    };
    expect(
      LedgerV1.documentModel.global.specifications[0].modules[0].operations.map(
        ({ errors }) =>
          errors.map(({ name, code, description }) => ({
            name,
            code,
            description,
          })),
      ),
    ).toEqual(stored);
    await regenerateDocumentModelBarrels(dir);
    typeCheck(dir);
  }, 240_000);

  it("lists each error by the reducer's own binding, and imports one under a free name when the reducer binds none", async () => {
    await implementLedger(dir);
    // Version 1 imports the class under an alias.
    editFile(
      REDUCER,
      "import { DuplicateEntryError } from",
      "import { DuplicateEntryError as Duplicate } from",
    );
    editFile(REDUCER, "throw new DuplicateEntryError(", "throw new Duplicate(");
    // Version 2 imports it as a type only, which binds no value.
    const reducer2 = `${model(2)}/src/reducers/entries.ts`;
    editFile(
      reducer2,
      "import { DuplicateEntryError } from",
      "import type { DuplicateEntryError } from",
    );
    editFile(reducer2, "throw new DuplicateEntryError(", "throw new Error(");

    apply(await migrate());

    const entries1 = read(dir, `${model(1)}/modules/entries.ts`);
    expect(entries1).toContain("errors: [Duplicate]");
    expect(entries1).toContain(
      'import { DuplicateEntryError as Duplicate } from "../errors.js";',
    );
    const entries2 = read(dir, `${model(2)}/modules/entries.ts`);
    expect(entries2).toContain("errors: [DuplicateEntryError2]");
    expect(entries2).toContain(
      'import { DuplicateEntryError as DuplicateEntryError2 } from "../errors.js";',
    );
    await regenerateDocumentModelBarrels(dir);
    typeCheck(dir);
  }, 240_000);

  it("declares a type beside each error a reducer, a helper file or another file of the project uses as a type", async () => {
    await implementLedger(dir);
    // Version 1's reducer names the class under an alias.
    editFile(
      REDUCER,
      "import { DuplicateEntryError } from",
      "import { DuplicateEntryError as Duplicate } from",
    );
    editFile(REDUCER, "throw new DuplicateEntryError(", "throw new Duplicate(");
    editFile(
      REDUCER,
      "export const ledgerEntriesOperations",
      "export const describeDuplicate = (error: Duplicate) => error.message;\n\nexport const ledgerEntriesOperations",
    );
    // A helper of version 2 imports it as a type only, in a generic argument.
    write(
      `${model(2)}/src/describe.ts`,
      'import type { DuplicateEntryError } from "../gen/entries/error.js";\n\nexport const messages = (errors: Array<DuplicateEntryError>) => errors.map((error) => error.message);\n',
    );
    // A file outside the model checks a value against it.
    write(
      "editors/ledger/sample.ts",
      'import * as errors from "../../document-models/ledger/v1/gen/entries/error.js";\n\nexport const sample = new errors.DuplicateEntryError("Entry e1 exists") satisfies errors.DuplicateEntryError;\n',
    );

    apply(await migrate());

    for (const version of [1, 2]) {
      // The type follows the declaration.
      expect(read(dir, `${model(version)}/errors.ts`)).toMatch(
        /export const DuplicateEntryError = ph\.error\([^;]*\);\nexport type DuplicateEntryError = InstanceType<typeof DuplicateEntryError>;\n/,
      );
    }
    await regenerateDocumentModelBarrels(dir);
    typeCheck(dir);
  }, 240_000);

  it("declares no type beside an error no file uses as a type, though another symbol of its name is one", async () => {
    await implementLedger(dir);
    // A type parameter of the class's name, and the class's own type.
    editFile(
      REDUCER,
      "export const ledgerEntriesOperations",
      "export const firstOf = <DuplicateEntryError,>(list: readonly DuplicateEntryError[]) => list[0];\nexport const errorClass: typeof DuplicateEntryError = DuplicateEntryError;\n\nexport const ledgerEntriesOperations",
    );

    apply(await migrate());

    for (const version of [1, 2]) {
      expect(read(dir, `${model(version)}/errors.ts`)).not.toContain(
        "export type DuplicateEntryError",
      );
    }
    await regenerateDocumentModelBarrels(dir);
    typeCheck(dir);
  }, 240_000);

  it("declares a class the reducers throw that no operation lists, with the code its generated declaration gives", async () => {
    await implementLedger(dir);
    // The stored model dropped the error after ph generate wrote the code.
    editSpecification((specification) => {
      specification.modules[0].operations[0].errors = [];
    });
    const migration = await migrate();
    apply(migration);
    expect(read(dir, `${model(1)}/errors.ts`)).toContain(
      'export const DuplicateEntryError = ph.error("DuplicateEntryError", {\n  code: "DUPLICATE_ENTRY",\n});',
    );
    expect(read(dir, `${model(1)}/modules/entries.ts`)).not.toContain(
      "errors:",
    );
    expect(migration.kind === "converted" && migration.notes).toContain(
      "Version 1 of acme/ledger: the project's code imports DuplicateEntryError from a generated error file, and no operation of the stored model declares it. v1/errors.ts declares it with the code DUPLICATE_ENTRY from v1/gen/document-model.ts, which lists it on addEntry; list it on the operations that throw it.",
    );
    await regenerateDocumentModelBarrels(dir);
    typeCheck(dir);
  }, 240_000);

  it("refuses a thrown class no declaration gives a code, with every other error refusal of the model", async () => {
    await implementLedger(dir);
    editSpecification((specification) => {
      specification.modules[0].operations[0].errors = [];
    });
    const generated = `${model(1)}/gen/document-model.ts`;
    write(
      generated,
      read(dir, generated).replace(
        /name: "DuplicateEntryError"/,
        'name: "Other"',
      ),
    );
    const stored = JSON.parse(read(dir, SPEC)) as StoredLedger;
    stored.specifications[1].modules[0].operations[0].errors[0].code = "dup";
    write(SPEC, JSON.stringify(stored, null, 2));
    const migration = await migrate();
    expect(migration.kind === "refused" && migration.refusals).toEqual([
      {
        file: generated,
        reason:
          "Version 1 of acme/ledger: no operation declares DuplicateEntryError, a class of a generated error file that the project's code imports, and v1/gen/document-model.ts declares no code for it.",
        repair:
          "Declare DuplicateEntryError with a SCREAMING_SNAKE_CASE code on the operations that throw it, or remove DuplicateEntryError if nothing throws it, then migrate again.",
      },
      {
        file: SPEC,
        reason:
          'Version 2 of acme/ledger: operation addEntry declares error DuplicateEntryError with the code "dup", which is not SCREAMING_SNAKE_CASE.',
        repair:
          'Set the code to SCREAMING_SNAKE_CASE in the model, such as "DUPLICATE_ENTRY_ERROR", then migrate again.',
      },
    ]);
  }, 120_000);

  it("refuses a thrown class whose generated declaration gives a code that is not SCREAMING_SNAKE_CASE", async () => {
    await implementLedger(dir);
    editSpecification((specification) => {
      specification.modules[0].operations[0].errors = [];
    });
    const generated = `${model(1)}/gen/document-model.ts`;
    editFile(generated, 'code: "DUPLICATE_ENTRY"', 'code: "duplicate"');
    const migration = await migrate();
    expect(migration.kind === "refused" && migration.refusals).toEqual([
      {
        file: generated,
        reason:
          'Version 1 of acme/ledger: no operation declares DuplicateEntryError, a class of a generated error file that the project\'s code imports, and v1/gen/document-model.ts gives it the code "duplicate", which is not SCREAMING_SNAKE_CASE.',
        repair:
          "Declare DuplicateEntryError with a SCREAMING_SNAKE_CASE code on the operations that throw it, or remove DuplicateEntryError if nothing throws it, then migrate again.",
      },
    ]);
  }, 120_000);

  it("refuses a reducer helper that reads a value of the model from the version's index.ts", async () => {
    await implementLedger(dir);
    write(
      `${model(2)}/src/creators.ts`,
      'import { actions } from "document-models/ledger/v2";\n\nexport const creators = () => actions;\n',
    );
    const reducer = `${model(2)}/src/reducers/entries.ts`;
    write(
      reducer,
      `import { creators } from "../creators.js";\n${read(dir, reducer)}\nexport const used = creators;\n`,
    );
    const file = `${model(2)}/creators.ts`;
    expectRefusal(await migrate(), {
      file,
      line: 1,
      reason: `${file} uses actions from ./names.js when it runs. The converted model loads ${file}, and ./names.js now reads the model, so the import would be a cycle: ${file} → ${model(2)}/names.ts → document-models/ledger/family.ts → ${model(2)}/version.ts → ${model(2)}/modules/entries.ts → ${file}.`,
      repair: "Import actions only as a type",
    });
  }, 120_000);

  it("converts a reducer helper that uses a declared type's and an input's zod schema without an import cycle", async () => {
    await implementLedger(dir);
    write(
      `${model(2)}/src/validate.ts`,
      'import { AddEntryInputSchema, LedgerEntrySchema } from "../gen/schema/zod.js";\n\nexport const validInput = (input: unknown) => AddEntryInputSchema().safeParse(input).success;\nexport const validEntry = (entry: unknown) => LedgerEntrySchema().safeParse(entry).success;\n',
    );
    const reducer = `${model(2)}/src/reducers/entries.ts`;
    editFile(
      reducer,
      'import { trimmed } from "../rules.js";',
      'import { trimmed } from "../rules.js";\nimport { validEntry, validInput } from "../validate.js";',
    );
    editFile(
      reducer,
      "assertNew(state.entries, input.id);",
      'assertNew(state.entries, input.id);\n    if (!validInput(input)) throw new Error("invalid input");',
    );
    editFile(
      reducer,
      "note: input.note ?? null });",
      'note: input.note ?? null });\n    if (!validEntry(state.entries.at(-1))) throw new Error("invalid entry");',
    );
    apply(await migrate());
    await regenerateDocumentModelBarrels(dir);
    expect(moduleSpecifiers(read(dir, `${model(2)}/validate.ts`))).toEqual([
      "./schema.js",
    ]);
    for (const version of [1, 2]) {
      for (const specifier of moduleSpecifiers(
        read(dir, `${model(version)}/schema.ts`),
      )) {
        expect(["document-model", "zod", "./definition.js"]).toContain(
          specifier,
        );
      }
    }
    expect(loadTimeCycles("document-models/ledger/index.ts")).toEqual([]);
    typeCheck(dir);
    const namespace = await importSource(
      dir,
      "./document-models/ledger/index.ts",
    );
    const { reducer: reduce, actions, utils } = namespace.Ledger as Module;
    const document = reduce(
      utils.createDocument(),
      actions.addEntry({ id: "e1", amount: 5, note: "rent" }),
    );
    expect(document.operations.global.at(-1)?.error).toBeUndefined();
    expect(document.state.global.entries).toEqual([
      { id: "e1", amount: 5, note: "rent" },
    ]);
  }, 240_000);

  it("converts a reducer that imports a generated action type with an inline type modifier", async () => {
    await implementLedger(dir);
    const reducer = `${model(2)}/src/reducers/entries.ts`;
    editFile(
      reducer,
      'import { trimmed } from "../rules.js";',
      'import { trimmed } from "../rules.js";\nimport { type SetTitleAction } from "../../gen/entries/actions.js";',
    );
    editFile(
      reducer,
      "setTitleOperation: (ledger, action) =>",
      "setTitleOperation: (ledger, action: SetTitleAction) =>",
    );
    apply(await migrate());
    await expectLedgerLoads();
    expect(read(dir, `${model(2)}/modules/entries.ts`)).not.toMatch(
      /import \{[^}]*\} from "\.\.\/names\.js"/,
    );
  }, 240_000);

  it("converts a reducer helper that imports a generated action type with an inline type modifier", async () => {
    await implementLedger(dir);
    write(
      `${model(2)}/src/ids.ts`,
      'import { type AddEntryAction } from "../gen/entries/actions.js";\n\nexport const entryId = (action: AddEntryAction) => action.input.id;\n',
    );
    const reducer = `${model(2)}/src/reducers/entries.ts`;
    write(
      reducer,
      `import { entryId } from "../ids.js";\n${read(dir, reducer)}\nexport const idOf = entryId;\n`,
    );
    apply(await migrate());
    await expectLedgerLoads();
    expect(read(dir, `${model(2)}/ids.ts`)).toContain(
      'import type { AddEntryAction } from "./names.js";',
    );
  }, 240_000);

  it("converts a reducer that imports from the version's index.ts with inline type modifiers", async () => {
    await implementLedger(dir);
    editFile(
      `${model(2)}/src/reducers/entries.ts`,
      'import type { LedgerEntriesOperations, LedgerEntry } from "document-models/ledger/v2";',
      'import { type LedgerEntriesOperations, type LedgerEntry } from "document-models/ledger/v2";',
    );
    apply(await migrate());
    await expectLedgerLoads();
  }, 240_000);

  it("writes a reducer's re-export of a generated type with an inline type modifier as export type", async () => {
    await implementLedger(dir);
    const reducer = `${model(2)}/src/reducers/entries.ts`;
    write(
      reducer,
      `${read(dir, reducer)}\nexport { type SetTitleAction } from "../../gen/entries/actions.js";\n`,
    );
    apply(await migrate());
    await expectLedgerLoads();
    expect(read(dir, `${model(2)}/modules/entries.ts`)).toContain(
      'export type { SetTitleAction } from "../names.js";',
    );
  }, 240_000);

  it("converts a reducer that imports a generated creator only for its type", async () => {
    await implementLedger(dir);
    const reducer = `${model(2)}/src/reducers/entries.ts`;
    write(
      reducer,
      `import { type SetTitleAction, setTitle } from "../../gen/index.js";\n${read(dir, reducer)}\nexport type TitleCreator = typeof setTitle;\nexport type TitleAction = SetTitleAction;\n`,
    );
    apply(await migrate());
    await expectLedgerLoads();
    expect(read(dir, `${model(2)}/modules/entries.ts`)).toContain(
      'import type { SetTitleAction, setTitle } from "../names.js";',
    );
  }, 240_000);

  function writeTypeOnlyImportOfProjectFile() {
    write(
      "scripts/ledger-actions.ts",
      'import { actions } from "../document-models/ledger/v2/index.js";\n\nexport const ledgerActions = actions;\n',
    );
    const reducer = `${model(2)}/src/reducers/entries.ts`;
    write(
      reducer,
      `import { ledgerActions } from "../../../../../scripts/ledger-actions.js";\n${read(dir, reducer)}\nexport type LedgerActions = typeof ledgerActions;\n`,
    );
  }

  it("refuses a reducer whose import of a project file loads the model, though it reads nothing from it", async () => {
    await implementLedger(dir);
    writeTypeOnlyImportOfProjectFile();
    const file = `${model(2)}/modules/entries.ts`;
    const from = "../../../../scripts/ledger-actions.js";
    expectRefusal(await migrate(), {
      file,
      reason: `${file} reads nothing from ${from} when it runs, but with verbatimModuleSyntax, which the project sets, the import still loads ${from}. The converted model loads ${file}, and ${from} now loads the model, so the import would be a cycle: ${file} → scripts/ledger-actions.ts → ${model(2)}/index.ts → ${model(2)}/names.ts → document-models/ledger/family.ts → ${model(2)}/version.ts → ${file}.`,
      repair: "Write it as `import type`",
    });
  }, 120_000);

  it("detects a cycle when a referenced project keeps the reducer's imports", async () => {
    await implementLedger(dir);
    write("tsconfig.app.json", read(dir, "tsconfig.json"));
    write(
      "tsconfig.json",
      JSON.stringify({
        compilerOptions: { verbatimModuleSyntax: false },
        references: [{ path: "./tsconfig.app.json" }],
      }),
    );
    writeTypeOnlyImportOfProjectFile();
    expectRefusal(await migrate(), {
      file: `${model(2)}/modules/entries.ts`,
      reason: "with verbatimModuleSyntax, which the project sets",
      repair: "Write it as `import type`",
    });
  }, 120_000);

  it("refuses a reducer whose import of a project file only types read when the project's tsconfig extends a package's", async () => {
    await implementLedger(dir);
    const config = JSON.parse(read(dir, "tsconfig.json")) as {
      compilerOptions: Record<string, unknown>;
      extends?: string;
    };
    delete config.compilerOptions.verbatimModuleSyntax;
    config.extends = "@acme/tsconfig/base.json";
    write("tsconfig.json", JSON.stringify(config));
    writeTypeOnlyImportOfProjectFile();
    const file = `${model(2)}/modules/entries.ts`;
    expectRefusal(await migrate(), {
      file,
      reason: `${file} reads nothing from ../../../../scripts/ledger-actions.js when it runs, but with verbatimModuleSyntax, which ph init projects set and the project may set in a tsconfig ph migrate does not follow, the import would still load`,
      repair: "Write it as `import type`",
    });
  }, 120_000);

  it("converts a reducer whose import of a project file only types read when the project does not set verbatimModuleSyntax", async () => {
    await implementLedger(dir);
    const config = JSON.parse(read(dir, "tsconfig.json")) as {
      compilerOptions: Record<string, unknown>;
    };
    delete config.compilerOptions.verbatimModuleSyntax;
    write("tsconfig.json", JSON.stringify(config));
    writeTypeOnlyImportOfProjectFile();
    apply(await migrate());
    await regenerateDocumentModelBarrels(dir);
    typeCheck(dir);
    const namespace = await importSource(
      dir,
      "./document-models/ledger/index.ts",
    );
    const { reducer: reduce, actions, utils } = namespace.Ledger as Module;
    const document = reduce(
      utils.createDocument(),
      actions.addEntry({ id: "e1", amount: 5, note: "rent" }),
    );
    expect(document.state.global.entries).toEqual([
      { id: "e1", amount: 5, note: "rent" },
    ]);
  }, 240_000);

  it("keeps a reducer's inline type import of a helper, which still runs the helper when the model loads", async () => {
    await implementLedger(dir);
    write(
      `${model(2)}/src/setup.ts`,
      'export type Prefix = string;\n(globalThis as { ledgerPrefix?: string }).ledgerPrefix = "X-";\n',
    );
    const reducer = `${model(2)}/src/reducers/entries.ts`;
    write(
      reducer,
      `import { type Prefix } from "../setup.js";\n${read(dir, reducer)}`,
    );
    editFile(
      reducer,
      "ledger.title = trimmed(_input.title);",
      'const prefix: Prefix = (globalThis as { ledgerPrefix?: string }).ledgerPrefix ?? "none-";\n    ledger.title = prefix + (trimmed(_input.title) ?? "");',
    );
    apply(await migrate());
    expect(read(dir, `${model(2)}/modules/entries.ts`)).toContain(
      'import { type Prefix } from "../setup.js";',
    );
    await regenerateDocumentModelBarrels(dir);
    const namespace = await importSource(
      dir,
      "./document-models/ledger/index.ts",
    );
    const { reducer: reduce, actions, utils } = namespace.Ledger as Module;
    const document = reduce(
      utils.createDocument(),
      actions.setTitle({ title: "t" }),
    );
    expect(document.state.global.title).toBe("X-t");
  }, 240_000);

  it("refuses a reducer whose class extends a helper's class that reads the model, when the project does not set verbatimModuleSyntax", async () => {
    await implementLedger(dir);
    const config = JSON.parse(read(dir, "tsconfig.json")) as {
      compilerOptions: Record<string, unknown>;
    };
    delete config.compilerOptions.verbatimModuleSyntax;
    write("tsconfig.json", JSON.stringify(config));
    write(
      `${model(2)}/src/base.ts`,
      'import { actions } from "document-models/ledger/v2";\n\nexport class EntryBase {\n  static readonly creators = Object.keys(actions);\n}\n',
    );
    const reducer = `${model(2)}/src/reducers/entries.ts`;
    write(
      reducer,
      `import { EntryBase } from "../base.js";\n${read(dir, reducer)}\nexport class Entry extends EntryBase {}\n`,
    );
    const file = `${model(2)}/base.ts`;
    expectRefusal(await migrate(), {
      file,
      line: 1,
      reason: `${file} uses actions from`,
    });
  }, 120_000);

  it("refuses a JavaScript reducer helper whose unused import loads the model, though the project does not set verbatimModuleSyntax", async () => {
    await implementLedger(dir);
    const config = JSON.parse(read(dir, "tsconfig.json")) as {
      compilerOptions: Record<string, unknown>;
    };
    delete config.compilerOptions.verbatimModuleSyntax;
    write("tsconfig.json", JSON.stringify(config));
    write(
      `${model(2)}/src/legacy.js`,
      'import { setTitle } from "../gen/creators.js";\n\nexport const legacyFlag = 1;\n',
    );
    const reducer = `${model(2)}/src/reducers/entries.ts`;
    write(
      reducer,
      `import { legacyFlag } from "../legacy.js";\nexport const flag = legacyFlag;\n${read(dir, reducer)}`,
    );
    const file = `${model(2)}/legacy.js`;
    expectRefusal(await migrate(), {
      file,
      line: 1,
      reason: `${file} reads nothing from ./names.js when it runs, but a JavaScript import still loads ./names.js.`,
      repair: "Remove the import if nothing uses it",
    });
  }, 120_000);

  it("converts a reducer helper that calls an input's zod schema when it loads", async () => {
    await implementLedger(dir);
    write(
      `${model(2)}/src/titles.ts`,
      'import { SetTitleInputSchema } from "../gen/schema/zod.js";\n\nconst S = SetTitleInputSchema();\n\nexport const parsedTitle = (input: unknown) => S.parse(input).title;\n',
    );
    const reducer = `${model(2)}/src/reducers/entries.ts`;
    editFile(
      reducer,
      'import { trimmed } from "../rules.js";',
      'import { trimmed } from "../rules.js";\nimport { parsedTitle } from "../titles.js";',
    );
    editFile(
      reducer,
      "ledger.title = trimmed(_input.title);",
      "ledger.title = trimmed(parsedTitle(_input));",
    );
    apply(await migrate());
    await regenerateDocumentModelBarrels(dir);
    expect(read(dir, `${model(2)}/titles.ts`)).toContain(
      'import { SetTitleInputSchema } from "./schema.js";',
    );
    expect(loadTimeCycles("document-models/ledger/index.ts")).toEqual([]);
    typeCheck(dir);
    const namespace = await importSource(
      dir,
      "./document-models/ledger/index.ts",
    );
    const { reducer: reduce, actions, utils } = namespace.Ledger as Module;
    expect(
      reduce(utils.createDocument(), actions.setTitle({ title: " Q1 " })).state
        .global.title,
    ).toBe("Q1");
  }, 240_000);

  it("converts a model whose name appears in a join() argument and an object literal, with a note for each", async () => {
    await implementLedger(dir);
    const paths = "scripts/paths.ts";
    const text =
      'import { join } from "node:path";\n\nexport const generated = join("..", "document-models/ledger/v2/gen/document-model.ts");\nexport const aliases = {\n  ledger: "../document-models/ledger/v2/gen/index.ts",\n};\nexport const spec = join("..", "document-models/ledger/ledger.json");\n';
    write(paths, text);
    const migration = await migrate();
    expect(migration.kind === "converted" && migration.notes).toEqual(
      expect.arrayContaining([
        expect.stringContaining(
          `${paths}:3 names document-models/ledger/v2/gen/document-model.ts as a string. The migration replaces ${model(2)}/gen/document-model.ts, so check what the string is used for.`,
        ),
        `${paths}:5 names ../document-models/ledger/v2/gen/index.ts as a string. The migration replaces ${model(2)}/gen/index.ts, so check what the string is used for. The names it exported now come from ${model(2)}/index.ts.`,
        `${paths}:7 names document-models/ledger/ledger.json as a string. The migration replaces document-models/ledger/ledger.json, so check what the string is used for. The model's definition.ts declares the model instead.`,
      ]),
    );
    apply(migration);
    expect(read(dir, paths)).toBe(text);
  }, 120_000);

  it("refuses an import() through a module reference whose mapping the migration cannot rewrite, and notes a plain string", async () => {
    await implementLedger(dir);
    const file = "editors/ledger/self-lazy.ts";
    const specifier = "@acme/things/ledger-generated";
    const reference = (kind: "dynamic-import" | "other", line: number) => ({
      file,
      specifier,
      targets: [`${model(2)}/gen/index.ts`],
      uses: [{ kind, line }],
    });
    const migrateWith = (kind: "dynamic-import" | "other", line: number) =>
      migrateDocumentModel({
        documentModelsDir: "document-models",
        dirName: "ledger",
        files: sources(),
        moduleReferences: [reference(kind, line)],
      });
    write(file, `export const load = () =>\n  import("${specifier}");\n`);
    expectRefusal(await migrateWith("dynamic-import", 2), {
      file,
      line: 2,
      reason: `The import() of "${specifier}" resolves to ${model(2)}/gen/index.ts, which the migration replaces, through a mapping it cannot rewrite`,
      repair:
        "Import the names from the model's index.ts or its v<N>/index.ts, which keep exporting them",
    });

    const text = `export const entry = "${specifier}";\n`;
    write(file, text);
    const migration = await migrateWith("other", 1);
    expect(migration.kind === "converted" && migration.notes).toContain(
      `${file}:1 names ${specifier} as a string. The migration replaces ${model(2)}/gen/index.ts, so check what the string is used for. The names it exported now come from ${model(2)}/index.ts.`,
    );
    apply(migration);
    expect(read(dir, file)).toBe(text);
  }, 120_000);

  it("refuses a default import of the stored specification beside imports of the generated code, as spec tooling writes it", async () => {
    await implementLedger(dir);
    const specs = "codegen/specs.ts";
    write(
      specs,
      'import ledgerSpec from "../document-models/ledger/ledger.json" with { type: "json" };\nimport { reducer } from "../document-models/ledger/v2/gen/index.js";\n\nexport const specs = [{ spec: ledgerSpec, reducer }];\n',
    );
    const migration = await migrate();
    expectRefusal(migration, {
      file: specs,
      line: 1,
      reason: `${specs} imports ../document-models/ledger/ledger.json, the stored specification of the model, which the migration removes. The model's definition.ts declares the model instead.`,
      repair:
        "Read the specification from the documentModel the model's index.ts exports, which holds the same specification (ph model inspect prints it), then migrate again.",
    });
    expect(
      migration.kind === "refused" &&
        migration.refusals.filter((refusal) => refusal.file === specs),
    ).toHaveLength(1);

    // The repair: read the documentModel the model's index.ts exports.
    write(
      specs,
      'import { documentModel } from "../document-models/ledger/index.js";\nimport { reducer } from "../document-models/ledger/v2/gen/index.js";\n\nexport const specs = [{ spec: documentModel, reducer }];\n',
    );
    apply(await migrate());
    expect(read(dir, specs)).toBe(
      'import { documentModel } from "../document-models/ledger/index.js";\nimport { reducer } from "../document-models/ledger/v2/names.js";\n\nexport const specs = [{ spec: documentModel, reducer }];\n',
    );
  }, 120_000);

  it("keeps every name the model's index.ts and each version's index.ts exported, with values still values", async () => {
    await implementLedger(dir);
    const entries = [
      "document-models/ledger/index.ts",
      `${model(1)}/index.ts`,
      `${model(2)}/index.ts`,
      "document-models/ledger/upgrades/index.ts",
    ];
    const before = exportSurface(entries);
    for (const entry of entries.slice(0, 3)) {
      expect(before.get(entry)!.size).toBeGreaterThan(20);
    }
    const legacyModel = (await importSource(dir, `./${model(2)}/index.ts`))
      .documentModel as Record<string, unknown>;
    apply(await migrate());
    await regenerateDocumentModelBarrels(dir);
    const after = exportSurface(entries);
    for (const entry of entries) {
      const kept = after.get(entry)!;
      const lost = [...before.get(entry)!].filter(
        ([name, kind]) =>
          !kept.has(name) || (kind === "value" && kept.get(name) !== "value"),
      );
      expect(lost, entry).toEqual([]);
      const loaded = await importSource(dir, `./${entry}`);
      const values = [...before.get(entry)!]
        .filter(([, kind]) => kind === "value")
        .map(([name]) => name);
      expect(Object.keys(loaded)).toEqual(expect.arrayContaining(values));
    }
    // The stored specification keeps its shape, without the base state.
    const converted = (await importSource(dir, `./${model(2)}/index.ts`))
      .documentModel as Record<string, unknown>;
    expect(Object.keys(converted).sort()).toEqual(
      Object.keys(legacyModel).sort(),
    );
  }, 240_000);

  it("refuses custom utils that replace a generated one", async () => {
    await implementLedger(dir);
    write(
      `${model(2)}/src/utils.ts`,
      'export function createDocument() {\n  throw new Error("custom");\n}\n',
    );
    expectRefusal(await migrate(), {
      file: `${model(2)}/src/utils.ts`,
      reason: "exports createDocument, which replace the generated utils",
    });
  }, 120_000);

  it.each([
    {
      shape: "a guarded statement",
      utils:
        "if (globalThis.ready === undefined) {\n  globalThis.ready = true;\n}\n",
      at: "src/utils.ts",
      line: 1,
    },
    {
      shape: "a call in an initializer",
      utils:
        "export const ready = Object.assign(globalThis, { ready: true });\n",
      at: "src/utils.ts",
      line: 1,
    },
    {
      shape: "a default export that calls",
      utils: "export default Object.assign(globalThis, { ready: true });\n",
      at: "src/utils.ts",
      line: 1,
    },
    {
      shape: "a static field that calls",
      utils:
        "export class Setup {\n  static readonly ready = Object.assign(globalThis, {});\n}\n",
      at: "src/utils.ts",
      line: 1,
    },
    {
      shape: "a bare package import",
      utils: 'import "notes-prefix-init";\n',
      at: "src/utils.ts",
      line: 1,
    },
    {
      shape: "an enum member that calls",
      utils:
        "export enum Ready {\n  Yes = Object.keys(globalThis).length,\n}\n",
      at: "src/utils.ts",
      line: 1,
    },
    {
      shape: "a computed method name that calls",
      utils:
        "export const handlers = {\n  [String(Object.assign(globalThis, { ready: true }))]() {},\n};\n",
      at: "src/utils.ts",
      line: 1,
    },
    {
      shape: "a setup module outside the model",
      utils: 'import "../../../../lib/setup.js";\n',
      at: "../../../lib/setup.ts",
      line: 1,
    },
    {
      shape: "a setup module a path alias names",
      utils:
        'import { ready } from "scalars/setup.js";\n\nexport const isReady = () => ready;\n',
      at: "../../../scalars/setup.ts",
      line: 2,
    },
    {
      shape: "a setup module in a shared folder of the model",
      utils:
        'import { ready } from "../../shared/setup.js";\n\nexport const isReady = () => ready;\n',
      at: "../shared/setup.ts",
      line: 2,
    },
    {
      shape: "a custom setup file in the version root",
      utils:
        'import { ready } from "../setup.js";\n\nexport const isReady = () => ready;\n',
      at: "setup.ts",
      line: 2,
    },
    {
      shape: "a custom setup file in the model root",
      utils:
        'import { ready } from "../../setup.js";\n\nexport const isReady = () => ready;\n',
      at: "../setup.ts",
      line: 2,
    },
    {
      shape: "a custom helper in the upgrades folder",
      utils:
        'import { ready } from "../../upgrades/setup.js";\n\nexport const isReady = () => ready;\n',
      at: "../upgrades/setup.ts",
      line: 2,
    },
    {
      shape: "an empty import of a package",
      utils: 'import {} from "notes-prefix-init";\n',
      at: "src/utils.ts",
      line: 1,
    },
    {
      shape: "a re-export of a whole package",
      utils: 'export * from "notes-prefix-init";\n',
      at: "src/utils.ts",
      line: 1,
    },
    {
      shape: "a computed key in a destructuring pattern",
      utils:
        "export const { [String(Object.assign(globalThis, {}))]: picked } = {} as Record<string, string>;\n",
      at: "src/utils.ts",
      line: 1,
    },
    {
      shape: "a constructor argument that runs code when iterated",
      utils:
        'const seed = {\n  *[Symbol.iterator]() {\n    yield ["a", String(Object.assign(globalThis, {}))] as const;\n  },\n};\nexport const cache = new Map(seed);\n',
      at: "src/utils.ts",
      line: 6,
    },
    {
      shape: "a local class named like a built-in",
      utils:
        "class Map {\n  constructor() {\n    Object.assign(globalThis, { ready: true });\n  }\n}\nexport const cache = new Map();\n",
      at: "src/utils.ts",
      line: 6,
    },
    {
      shape: "a destructuring default that calls",
      utils:
        "export const { ready = Object.assign(globalThis, {}) } = {} as {\n  ready?: object;\n};\n",
      at: "src/utils.ts",
      line: 1,
    },
    {
      shape: "a computed class member name that calls",
      utils:
        "export class Setup {\n  [String(Object.assign(globalThis, {}))]() {}\n}\n",
      at: "src/utils.ts",
      line: 1,
    },
  ])(
    "refuses an earlier version's load-time code through $shape",
    async ({ utils, at, line }) => {
      await implementLedger(dir);
      write(`${model(1)}/src/utils.ts`, utils);
      write("lib/setup.ts", "globalThis.ready = true;\n");
      const setup = "export const ready = true;\nglobalThis.ready = ready;\n";
      write("scalars/setup.ts", setup);
      write("document-models/ledger/shared/setup.ts", setup);
      write(`${model(1)}/setup.ts`, setup);
      write("document-models/ledger/setup.ts", setup);
      write("document-models/ledger/upgrades/setup.ts", setup);
      const file = posix.normalize(`${model(1)}/${at}`);
      expectRefusal(await migrate(), {
        file,
        line,
        reason: `${file} runs code when it loads`,
      });
    },
    120_000,
  );

  it("refuses load-time code a reducer imports only as a type", async () => {
    await implementLedger(dir);
    write(
      `${model(1)}/src/setup.ts`,
      "export type Marker = number;\nglobalThis.ready = true;\n",
    );
    write(`${model(1)}/src/utils.ts`, 'import "./setup.js";\n');
    // A compiler drops this import, so the reducer does not load setup.ts.
    write(
      REDUCER,
      `import { Marker } from "../setup.js";\nexport type Seen = Marker;\n${read(dir, REDUCER)}`,
    );
    expectRefusal(await migrate(), {
      file: `${model(1)}/src/setup.ts`,
      line: 2,
      reason: `${model(1)}/src/setup.ts runs code when it loads`,
    });
  }, 120_000);

  it("converts the latest version's load-time code, which still runs when the model's index.ts loads", async () => {
    await implementLedger(dir);
    write(
      `${model(2)}/src/marks.ts`,
      'declare global {\n  var ledgerMarks: string[] | undefined;\n}\nexport const marks: string[] = (globalThis.ledgerMarks ??= []);\nmarks.push("loaded");\n',
    );
    write(
      `${model(2)}/src/utils.ts`,
      'import { marks } from "./marks.js";\n\nexport const markCount = () => marks.length;\n',
    );
    const migration = await migrate();
    apply(migration);
    await regenerateDocumentModelBarrels(dir);
    expect(read(dir, `${model(2)}/marks.ts`)).toContain(
      'marks.push("loaded");',
    );
    typeCheck(dir);
    try {
      Reflect.deleteProperty(globalThis, "ledgerMarks");
      const namespace = await importSource(
        dir,
        "./document-models/ledger/index.ts",
      );
      expect((globalThis as { ledgerMarks?: string[] }).ledgerMarks).toEqual([
        "loaded",
      ]);
      expect((namespace.utils as { markCount: () => number }).markCount()).toBe(
        1,
      );
      const { reducer, actions, utils } = namespace.Ledger as Module;
      expect(
        reducer(utils.createDocument(), actions.setTitle({ title: " Q1 " }))
          .state.global.title,
      ).toBe("Q1");
    } finally {
      Reflect.deleteProperty(globalThis, "ledgerMarks");
    }
  }, 240_000);

  it("converts custom utils that only declare", async () => {
    await implementLedger(dir);
    write(
      `${model(2)}/src/utils.ts`,
      'export class Setup {\n  static readonly ready = 1;\n}\n\nexport const cache = new Map<string, number>([["a", 1]]);\nexport const seen = new Set(["a"]);\n\nexport const label = (title: string) => `${title}!`;\n',
    );
    apply(await migrate());
    const utils = read(dir, `${model(2)}/utils.ts`);
    expect(utils).toContain("static readonly ready = 1;");
    expect(utils).toContain('new Map<string, number>([["a", 1]])');
    expect(utils).toContain('new Set(["a"])');
  }, 120_000);

  it("refuses an earlier version's custom code the model would stop running when it loads", async () => {
    await implementLedger(dir);
    write(
      `${model(1)}/src/utils.ts`,
      'import { marks } from "./marks.js";\n\nexport const describeEntry = () => marks.length;\n',
    );
    write(
      `${model(1)}/src/marks.ts`,
      'export const marks: string[] = [];\nmarks.push("loaded");\n',
    );
    expectRefusal(await migrate(), {
      file: `${model(1)}/src/marks.ts`,
      line: 2,
      reason: `${model(1)}/src/marks.ts runs code when it loads`,
    });

    // A reducer loads it too, so it still runs when the model loads.
    write(REDUCER, `import "../marks.js";\n${read(dir, REDUCER)}`);
    apply(await migrate());
    expect(read(dir, `${model(1)}/marks.ts`)).toContain(
      'marks.push("loaded");',
    );
  }, 120_000);

  it("moves JavaScript custom code a reducer loads, with a call inside a class", async () => {
    await implementLedger(dir);
    const marks =
      'export class Marks {\n  add(mark) {\n    console.log("marking");\n    return mark;\n  }\n}\n\nglobalThis.marks = new Marks();\n';
    write(`${model(2)}/src/marks.mjs`, marks);
    write(`${model(2)}/src/utils.ts`, 'import "./marks.mjs";\n');
    const reducer = `${model(2)}/src/reducers/entries.ts`;
    write(reducer, `import "../marks.mjs";\n${read(dir, reducer)}`);
    apply(await migrate());
    expect(read(dir, `${model(2)}/marks.mjs`)).toBe(marks);
  }, 120_000);

  it("converts custom utils that load setup code an upgrade transition loads too", async () => {
    await implementLedger(dir);
    write(
      "document-models/ledger/upgrades/setup.ts",
      "export const ready = true;\nglobalThis.ready = ready;\n",
    );
    write(
      `${model(2)}/src/utils.ts`,
      'import { ready } from "../../upgrades/setup.js";\n\nexport const isReady = () => ready;\n',
    );
    const transition = "document-models/ledger/upgrades/v2.ts";
    write(transition, `import "./setup.js";\n${read(dir, transition)}`);
    apply(await migrate());
    expect(read(dir, `${model(2)}/utils.ts`)).toContain("isReady");
  }, 120_000);

  it("refuses a reducer that calls another through this", async () => {
    await implementLedger(dir);
    const path = `${model(2)}/src/reducers/entries.ts`;
    write(
      path,
      read(dir, path).replace(
        "assertNew(state.entries, input.id);",
        "assertNew(state.entries, input.id);\n    this.setTitleOperation(state, { input: { title: null } } as never);",
      ),
    );
    expectRefusal(await migrate(), { file: path, reason: "uses this" });
  }, 120_000);

  it("refuses a type named like a catalog scalar unless asked to rename it", async () => {
    await writeLegacyModel(dir, "ledger", (text) =>
      text.replaceAll("LedgerEntry", "Address"),
    );
    expectRefusal(await migrate(), {
      reason:
        "declares a type named Address, which is also a Powerhouse catalog scalar",
      repair: "--rename-conflicting-types",
    });

    const migration = await migrate(true);
    expect(
      migration.kind === "converted" ? migration.renamedTypes : migration,
    ).toEqual([
      { version: 1, from: "Address", to: "LedgerAddress" },
      { version: 2, from: "Address", to: "LedgerAddress" },
    ]);
    apply(migration);
    const definition = read(dir, `${model(2)}/definition.ts`);
    expect(definition).toContain('ph.object("LedgerAddress"');
    expect(definition).not.toContain('"Address"');
    expect(read(dir, `${model(2)}/schema.ts`)).toContain(
      "export type Address = Mutable<SourceOf<typeof declared.LedgerAddress>>;",
    );
  }, 120_000);

  it("leaves imports that name the model's entries through the package's own name", async () => {
    await implementLedger(dir);
    const tsconfig = JSON.parse(read(dir, "tsconfig.json")) as {
      compilerOptions: { paths: Record<string, string[]> };
    };
    tsconfig.compilerOptions.paths["@acme/things/document-models/*"] = [
      "./document-models/*/index.ts",
    ];
    writeFileSync(join(dir, "tsconfig.json"), JSON.stringify(tsconfig));
    const self =
      'import { isLedgerDocument } from "@acme/things/document-models/ledger";\nimport type { LedgerPHState } from "@acme/things/document-models/ledger/v2";\n\nexport const isLedger = isLedgerDocument;\nexport type State = LedgerPHState;\n';
    write("editors/ledger/self.ts", self);
    apply(await migrate());
    await regenerateDocumentModelBarrels(dir);
    expect(read(dir, "editors/ledger/self.ts")).toBe(self);
    typeCheck(dir);
  }, 240_000);

  it("formats a file whose imports it rewrites only when the project had it formatted", async () => {
    await implementLedger(dir);
    const importsGenerated = (from: string) =>
      formatFileText(
        "file.ts",
        `import { addEntry, AddEntryInputSchema, type AcmeCursor, type LedgerEntry, type LedgerTag } from "${from}";\n\nexport const used = [addEntry, AddEntryInputSchema] as const;\nexport type Used = AcmeCursor | LedgerEntry | LedgerTag;\n`,
      );
    const moved = await importsGenerated("../../gen/index.js");
    const kept = await importsGenerated(
      "../../document-models/ledger/v2/gen/index.js",
    );
    write(`${model(2)}/src/tests/moved.test.ts`, moved);
    write("editors/ledger/kept.ts", kept);
    // Formatted some other way: the rewrite must not reformat it.
    const ownStyle = kept.replaceAll(";\n", "\n");
    write("editors/ledger/own-style.ts", ownStyle);
    expect(moved).toContain("\n} from");
    apply(await migrate());

    for (const path of [
      `${model(2)}/tests/moved.test.ts`,
      "editors/ledger/kept.ts",
    ]) {
      const text = read(dir, path);
      expect(text).not.toContain("/gen/");
      expect(text).toBe(await formatFileText("file.ts", text));
    }
    const rewritten = read(dir, "editors/ledger/own-style.ts");
    expect(rewritten).not.toContain("/gen/");
    const body = (text: string) => text.slice(text.indexOf("export"));
    expect(body(rewritten)).toBe(body(ownStyle));
    expect(body(ownStyle)).not.toContain(";");
  });

  it("rewrites JavaScript consumers and refuses to replace a file the project wrote", async () => {
    await implementLedger(dir);
    write(
      "scripts/consumer.mjs",
      'export { addEntry } from "../document-models/ledger/v2/gen/index.js";\n',
    );
    write(
      "scripts/slash.ts",
      'export { addEntry } from "../document-models/ledger/v2/gen/";\n',
    );
    // An import() passed on to another call is still an import to rewrite.
    write(
      "scripts/lazy.ts",
      'export const load = () =>\n  Promise.resolve(import("../document-models/ledger/v2/gen/index.js"));\n',
    );
    write(
      "scripts/types.ts",
      'export type Entry = import("../document-models/ledger/v2/gen/index.js").LedgerEntry;\n',
    );
    // A path written only with escapes is still a path, even in a file with
    // no plain relative path or alias.
    write(
      "scripts/escaped.ts",
      'export const load = () =>\n  import("\\u002e\\u002e\\u002fdocument\\u002dmodels/ledger/v2/gen/index.js");\n',
    );
    write(`${model(2)}/src/label.mjs`, 'export const label = "entry";\n');
    // An explicit .mjs names that file, not a .ts file of the same name.
    write(`${model(2)}/src/label.ts`, 'export const label = "ts";\n');
    // A query is no path, so moving its importer keeps it as written.
    write(
      `${model(2)}/src/consumer.mjs`,
      'export { label } from "./label.mjs?path=/../../gone";\n',
    );
    // A moved file's string naming a sibling that moves with it stays valid.
    write(
      `${model(2)}/src/tests/fixture.ts`,
      'export const fixture = "../label.mjs";\n',
    );
    // An explicit .mjs names that file, even beside its .mts source whose
    // move takes another name.
    write(`${model(2)}/src/helper.mjs`, "export const answer = 42;\n");
    write(`${model(2)}/src/helper.mts`, "export const answer = 17;\n");
    write(`${model(2)}/helper.mts`, "export const answer = 99;\n");
    write(
      "scripts/helper.mjs",
      `export { answer } from "../${model(2)}/src/helper.mjs";\n`,
    );
    // ".." names the directory's index like "../".
    write(
      `${model(2)}/tests/bare-dots.ts`,
      'export const load = () => import("..");\n',
    );
    // Percent-encoding the loader decodes is refused rather than rewritten.
    write(
      "scripts/percent.mjs",
      `export { label } from "../${model(2)}/src/%6cabel.mjs";\n`,
    );
    // .mjs names the .mts it compiles from.
    write(`${model(2)}/src/answer.mts`, "export const answer = 42;\n");
    write(
      "scripts/answer.mts",
      `export { answer } from "../${model(2)}/src/answer.mjs";\n`,
    );
    // A string of only dots and slashes names no module.
    write(
      `${model(2)}/src/paths.ts`,
      'export const isLocal = (path: string) => path.startsWith("./");\n',
    );
    write(
      "scripts/label.mjs",
      `export { label } from "../${model(2)}/src/label.mjs";\nexport { label as fresh } from "../${model(2)}/src/label.mjs?fresh=1";\n`,
    );
    // A query on a file the migration replaces would apply to other code.
    write(
      "scripts/query.ts",
      'export const load = () =>\n  import("../document-models/ledger/v2/gen/index.js?fresh=1");\n',
    );
    // A call inside a class body of a JavaScript file, outside the model and
    // in its src/, which the migration moves.
    const tool = (from: string) =>
      `import { addEntry } from "${from}";\n\nexport class Tool {\n  add() {\n    console.log("adding");\n    return addEntry({ id: "e1", amount: 1 });\n  }\n}\n`;
    write(
      "scripts/tool.mjs",
      tool("../document-models/ledger/v2/gen/index.js"),
    );
    const labeller =
      'import { label } from "./label.mjs";\n\nexport class Labeller {\n  print() {\n    console.log("printing");\n    return label;\n  }\n}\n';
    write(`${model(2)}/src/labeller.mjs`, labeller);
    write(`${model(2)}/definition.ts`, "export const kept = true;\n");
    expectRefusal(await migrate(), {
      file: `${model(2)}/definition.ts`,
      reason: `${model(2)}/definition.ts exists`,
    });

    rmSync(join(dir, `${model(2)}/definition.ts`));
    expectRefusal(await migrate(), {
      file: "scripts/query.ts",
      line: 2,
      reason:
        "scripts/query.ts imports ../document-models/ledger/v2/gen/index.js?fresh=1, which the migration replaces. Its query or fragment",
    });
    rmSync(join(dir, "scripts/query.ts"));
    expectRefusal(await migrate(), {
      file: "scripts/percent.mjs",
      line: 1,
      reason: `scripts/percent.mjs imports ../${model(2)}/src/%6cabel.mjs, which the migration moves or replaces, through a percent-encoded path`,
    });
    rmSync(join(dir, "scripts/percent.mjs"));
    apply(await migrate());
    expect(read(dir, "scripts/consumer.mjs")).toBe(
      'export { addEntry } from "../document-models/ledger/v2/names.js";\n',
    );
    expect(read(dir, "scripts/tool.mjs")).toBe(
      tool("../document-models/ledger/v2/names.js"),
    );
    expect(read(dir, `${model(2)}/labeller.mjs`)).toBe(labeller);
    // Written without an extension, so rewritten without one.
    expect(read(dir, "scripts/slash.ts")).toBe(
      'export { addEntry } from "../document-models/ledger/v2/names";\n',
    );
    expect(read(dir, "scripts/lazy.ts")).toBe(
      'export const load = () =>\n  Promise.resolve(import("../document-models/ledger/v2/index.js"));\n',
    );
    expect(read(dir, "scripts/types.ts")).toContain(
      'import("../document-models/ledger/v2/schema.js").LedgerEntry',
    );
    expect(read(dir, `${model(2)}/label.mjs`)).toBe(
      'export const label = "entry";\n',
    );
    expect(read(dir, "scripts/label.mjs")).toBe(
      `export { label } from "../${model(2)}/label.mjs";\nexport { label as fresh } from "../${model(2)}/label.mjs?fresh=1";\n`,
    );
    expect(read(dir, `${model(2)}/consumer.mjs`)).toBe(
      'export { label } from "./label.mjs?path=/../../gone";\n',
    );
    expect(read(dir, `${model(2)}/tests/fixture.ts`)).toBe(
      'export const fixture = "../label.mjs";\n',
    );
    // A test in the model that names the version's index.ts keeps it.
    expect(read(dir, `${model(2)}/tests/bare-dots.ts`)).toBe(
      'export const load = () => import("..");\n',
    );
    expect(read(dir, "scripts/helper.mjs")).toBe(
      `export { answer } from "../${model(2)}/helper.mjs";\n`,
    );
    expect(read(dir, "scripts/answer.mts")).toBe(
      `export { answer } from "../${model(2)}/answer.mjs";\n`,
    );
    expect(read(dir, `${model(2)}/paths.ts`)).toBe(
      'export const isLocal = (path: string) => path.startsWith("./");\n',
    );
    expect(read(dir, "scripts/escaped.ts")).toBe(
      'export const load = () => import("../document-models/ledger/v2/index.js");\n',
    );
  }, 240_000);

  it("leaves a mock of the model's index.ts and points a mock of a generated file at the file that now provides its names", async () => {
    await implementLedger(dir);
    const spread = (target: string) =>
      `import { vi } from "vitest";\n\nvi.mock("${target}", async (original) => ({\n  ...(await original<object>()),\n  addEntry: () => null,\n}));\n`;
    const actual = (target: string) =>
      `import { jest } from "@jest/globals";\n\njest.mock("${target}", () => {\n  const helper = () => {\n    return 1;\n  };\n  return { ...jest.requireActual("${target}"), addEntry: helper };\n});\n`;
    const stored = (target: string) =>
      `import { vi } from "vitest";\n\nvi.mock("${target}", async (importOriginal) => {\n  const mod = await importOriginal<typeof import("${target}")>();\n  const addEntry = vi.fn(() => null);\n  return { ...mod, addEntry };\n});\n`;
    const esModule = (target: string) =>
      `import { jest } from "@jest/globals";\n\njest.mock("${target}", () => ({\n  __esModule: true,\n  ...jest.requireActual("${target}"),\n  addEntry: () => null,\n}));\n`;
    write("editors/ledger/spread.test.ts", spread("document-models/ledger"));
    write("editors/ledger/actual.test.ts", actual("document-models/ledger"));
    write("editors/ledger/stored.test.ts", stored("document-models/ledger"));
    write(
      "editors/ledger/es-module.test.ts",
      esModule("document-models/ledger"),
    );
    // Two mocks of one module collapse to the last before and after.
    const twice = (target: string) =>
      `${spread(target)}\nvi.doMock("${target}", async (original) => ({\n  ...(await original<object>()),\n  addEntry: () => 1,\n}));\n`;
    write("editors/ledger/twice.test.ts", twice("document-models/ledger"));
    const typed = (target: string) =>
      `import { vi } from "vitest";\n\nvi.mock(import("${target}"), async (original) => ({\n  ...(await original()),\n  addEntry: () => null,\n}));\n`;
    write("editors/ledger/typed.test.ts", typed("document-models/ledger"));
    const template = (target: string) =>
      `import { vi } from "vitest";\n\nvi.mock(\`${target}\`, async (original) => ({\n  ...(await original<object>()),\n  addEntry: () => null,\n}));\n`;
    write(
      "editors/ledger/template.test.ts",
      template("document-models/ledger"),
    );
    // vitest exports its utilities as `vitest` as well as `vi`.
    const vitestActual = (target: string) =>
      `import { vitest } from "vitest";\n\nvitest.mock("${target}", async () => ({\n  ...(await vitest.importActual("${target}")),\n  addEntry: () => null,\n}));\n`;
    write(
      "editors/ledger/vitest-actual.test.ts",
      vitestActual("document-models/ledger"),
    );
    const aliased = (target: string) =>
      `import { vi as v } from "vitest";\n\nv.mock("${target}", async () => ({\n  ...(await v.importActual("${target}")),\n  addEntry: () => null,\n}));\n`;
    write("editors/ledger/aliased.test.ts", aliased("document-models/ledger"));
    // The same mock in a JavaScript test.
    write("editors/ledger/aliased.test.mjs", aliased("document-models/ledger"));
    // Mocks the migration once refused to move; the model's index.ts keeps
    // its names, so they stay as written.
    const untouched = {
      "editors/ledger/family.test.ts":
        'import { vi } from "vitest";\n\nvi.mock("document-models/ledger", async (original) => ({\n  ...(await original<object>()),\n  addEntry: () => null,\n  Ledger: {},\n}));\n',
      "editors/ledger/whole.test.ts":
        'import { vi } from "vitest";\n\nvi.mock("document-models/ledger", () => ({ addEntry: () => null }));\n',
      "editors/ledger/second-spread.test.ts":
        'import { vi } from "vitest";\n\nvi.mock("document-models/ledger", async (original) => {\n  const overrides = { Ledger: {} };\n  return { ...(await original<object>()), ...overrides, addEntry: () => null };\n});\n',
      "editors/ledger/reassigned.test.ts":
        'import { vi } from "vitest";\n\nvi.mock("document-models/ledger", async (original) => {\n  let mod = await original<object>();\n  mod = {};\n  return { ...mod, addEntry: () => null };\n});\n',
      "editors/ledger/unawaited.test.ts":
        'import { vi } from "vitest";\n\nvi.mock("document-models/ledger", (original) => ({\n  ...original(),\n  addEntry: () => null,\n}));\n',
      "editors/ledger/late-spread.test.ts":
        'import { vi } from "vitest";\n\nvi.mock("document-models/ledger", async (original) => ({\n  addEntry: () => null,\n  ...(await original<object>()),\n}));\n',
      "editors/ledger/read-elsewhere.test.ts":
        'import { vi } from "vitest";\n\nvi.mock("document-models/ledger", async (original) => {\n  const mod = await original<{ addEntry: () => null }>();\n  return { ...mod, addEntry: vi.fn(mod.addEntry) };\n});\n',
      "editors/ledger/arguments.test.ts":
        'import { vi } from "vitest";\n\nvi.mock("document-models/ledger", async (original) => ({\n  ...(await original("other")),\n  addEntry: () => null,\n}));\n',
      "editors/ledger/rebound.test.ts":
        'import { vi } from "vitest";\n\nvi.mock("document-models/ledger", async (original) => {\n  const reset = (original = async () => ({}));\n  return { ...(await original()), addEntry: reset };\n});\n',
      "editors/ledger/runs.test.ts":
        'import { vi } from "vitest";\n\nvi.mock("document-models/ledger", async (original) => {\n  const value = compute();\n  return { ...(await original<object>()), addEntry: value };\n});\n',
      "editors/ledger/shadowed.test.ts":
        'import { vi } from "vitest";\n\nvi.mock("document-models/ledger", async () => {\n  const vi = { importActual: async (_specifier: string) => ({}) };\n  return {\n    ...(await vi.importActual("document-models/ledger")),\n    addEntry: () => null,\n  };\n});\n',
      "editors/ledger/typed-whole.test.ts":
        'import { vi } from "vitest";\n\nvi.mock(import("document-models/ledger"), () => ({\n  addEntry: () => null,\n}));\n',
      // Without a loader parameter, no zero-argument call is the original.
      "editors/ledger/no-loader.test.ts":
        'import { vi } from "vitest";\n\nvi.mock("document-models/ledger", async () => ({\n  ...(await (async () => ({}))()),\n  addEntry: () => null,\n}));\n',
      "editors/ledger/foreign.test.ts":
        'import { vi } from "vitest";\n\nvi.mock("document-models/ledger", async () => ({\n  ...(await vi.importActual("./fake.js")),\n  addEntry: () => null,\n}));\n',
    };
    // Each mock is safe alone, but both would move to v2/names.ts, and a
    // test shares its setup files' mocks.
    const colliding = "editors/ledger/colliding.test.ts";
    write(
      colliding,
      'import { vi } from "vitest";\n\nvi.mock("../../document-models/ledger/v2/gen/creators.js", async (original) => ({\n  ...(await original<object>()),\n  addEntry: () => null,\n}));\n',
    );
    const setup = "editors/ledger/setup.ts";
    write(
      setup,
      'import { vi } from "vitest";\n\nvi.mock("../../document-models/ledger/v2/gen/index.js", async (original) => ({\n  ...(await original<object>()),\n  addEntry: () => null,\n}));\n',
    );
    // A string naming a removed file that the migration does not follow as a
    // module name is refused when a call that loads or mocks a module takes it.
    const namespace = "editors/ledger/namespace.test.ts";
    write(
      namespace,
      'import * as testApi from "vitest";\n\ntestApi.vi.doMock("../../document-models/ledger/v2/gen/creators.js", async (original) => ({\n  ...(await original<object>()),\n  addEntry: () => null,\n}));\n',
    );
    const localAlias = "editors/ledger/local-alias.test.ts";
    write(
      localAlias,
      'import { vi } from "vitest";\n\nconst v = vi;\nv.doMock("../../document-models/ledger/v2/gen/creators.js", () => ({\n  addEntry: () => null,\n}));\n',
    );
    const held = "editors/ledger/held.test.ts";
    write(
      held,
      'import { vi } from "vitest";\n\nconst target = "../../document-models/ledger/v2/gen/creators.js";\nvi.doMock(target, () => ({ addEntry: () => null }));\n',
    );
    // A file the migration moves out of src/ keeps its strings' meaning.
    const movedHeld = `${model(2)}/src/tests/held.test.ts`;
    write(
      movedHeld,
      'import { vi } from "vitest";\n\nconst target = "../../gen/creators.js";\nvi.doMock(target, () => ({ addEntry: () => null }));\n',
    );
    // ... including one that names a file the migration keeps.
    const movedKept = `${model(2)}/src/tests/kept.test.ts`;
    write(
      movedKept,
      'import { vi } from "vitest";\n\nconst target = "../../../../../editors/ledger/spread.test.js";\nvi.doMock(target, () => ({}));\n',
    );
    // "./" held for import() names the model index, unlike `p.startsWith("./")`.
    const heldDir = "document-models/ledger/held-dir.test.ts";
    write(
      heldDir,
      'const path = "./";\nexport const load = () => import(path);\n',
    );
    // An unrecognized call may load "./"; only string methods read it as text.
    const dotsCall = "document-models/ledger/dots-call.test.ts";
    write(
      dotsCall,
      'import { vi } from "vitest";\n\nexport const model = await vi.importActual.call(vi, "./");\n',
    );
    const later = "editors/ledger/later.test.ts";
    write(
      later,
      'import { vi } from "vitest";\n\nvi.doMock.call(vi, "../../document-models/ledger/v2/gen/creators.js", () => ({\n  addEntry: () => null,\n}));\n',
    );
    // vi.mock(await import("…")) names its module like vi.mock(import("…")).
    const awaited = "editors/ledger/awaited.test.ts";
    write(
      awaited,
      'import { vi } from "vitest";\n\nvi.mock(await import("../../document-models/ledger/v2/gen/creators.js"), () => ({\n  addEntry: () => null,\n}));\n',
    );
    const aliasedWhole = "editors/ledger/aliased-whole.test.ts";
    write(
      aliasedWhole,
      'import { vi as v } from "vitest";\n\nv.mock("../../document-models/ledger/v2/gen/creators.js", () => ({\n  addEntry: () => null,\n}));\n',
    );
    const vitestWhole = "editors/ledger/vitest-whole.test.ts";
    write(
      vitestWhole,
      'import { vitest } from "vitest";\n\nvitest.mock("../../document-models/ledger/v2/gen/creators.js", () => ({\n  addEntry: () => null,\n}));\n',
    );
    // Spacing and comments in the callee do not hide the mock.
    const spaced = "editors/ledger/spaced.test.ts";
    write(
      spaced,
      'import { vi } from "vitest";\n\nvi /* mock */ . mock(import("../../document-models/ledger/v2/gen/creators.js"), () => ({\n  addEntry: () => null,\n}));\n',
    );
    // Parentheses and casts around the typed form do not hide the mock.
    const wrapped = "editors/ledger/wrapped.test.ts";
    write(
      wrapped,
      'import { vi } from "vitest";\n\nvi.mock((import("../../document-models/ledger/v2/gen/creators.js")!) as never, () => ({\n  addEntry: () => null,\n}));\n',
    );
    // One generated file's names now share v2/names.ts with the others'.
    const generated = "editors/ledger/creators.test.ts";
    write(
      generated,
      'import { vi } from "vitest";\n\nvi.mock("../../document-models/ledger/v2/gen/creators.js", function () {\n  return { addEntry: () => null };\n});\n',
    );
    for (const [path, text] of Object.entries(untouched)) write(path, text);
    const migration = await migrate();
    const refusedFiles =
      migration.kind === "refused"
        ? migration.refusals.map((refusal) => refusal.file)
        : [];
    // The model's index.ts keeps every name, so a mock of it stays as written.
    for (const file of [
      ...Object.keys(untouched),
      "editors/ledger/spread.test.ts",
      "editors/ledger/actual.test.ts",
      "editors/ledger/stored.test.ts",
      "editors/ledger/es-module.test.ts",
      "editors/ledger/twice.test.ts",
      "editors/ledger/typed.test.ts",
      "editors/ledger/template.test.ts",
      "editors/ledger/vitest-actual.test.ts",
      "editors/ledger/aliased.test.ts",
      "editors/ledger/aliased.test.mjs",
    ]) {
      expect(refusedFiles).not.toContain(file);
    }

    for (const [file, verb, module] of [
      [colliding, "mocks", "../../document-models/ledger/v2/gen/creators.js"],
      [setup, "mocks", "../../document-models/ledger/v2/gen/index.js"],
    ] as const) {
      expectRefusal(migration, {
        file,
        line: 3,
        reason: `${file} ${verb} ${module}, and another mock or unmock in the package names a different module whose names move to the same file`,
        repair: "Mock or unmock the model's index.ts instead",
      });
    }
    for (const [file, line] of [
      [namespace, 3],
      [localAlias, 4],
      [later, 3],
    ] as const) {
      expectRefusal(migration, {
        file,
        line,
        reason: `${file} names ../../document-models/ledger/v2/gen/creators.js in a string the migration does not follow as a module name`,
        repair: "Name the module directly",
      });
    }
    // A string outside a call that loads or mocks a module gets a note, and
    // "./" in the model names its index.ts, which keeps its names.
    for (const file of [held, movedHeld, movedKept, heldDir, dotsCall]) {
      expect(refusedFiles).not.toContain(file);
    }
    for (const file of [wrapped, spaced, vitestWhole, aliasedWhole, awaited]) {
      expectRefusal(migration, {
        file,
        line: 3,
        reason: `${file} mocks ../../document-models/ledger/v2/gen/creators.js, which the migration replaces`,
      });
    }
    expectRefusal(migration, {
      file: generated,
      line: 3,
      reason: `${generated} mocks ../../document-models/ledger/v2/gen/creators.js`,
    });

    for (const path of [
      generated,
      colliding,
      setup,
      vitestWhole,
      aliasedWhole,
      namespace,
      localAlias,
      later,
      awaited,
      spaced,
      wrapped,
    ]) {
      rmSync(join(dir, path));
    }
    // Alone, a mock of a removed generated file moves to the file that
    // declares the names it replaces.
    const generatedSpread = "editors/ledger/generated-spread.test.ts";
    write(
      generatedSpread,
      spread("../../document-models/ledger/v2/gen/index.js"),
    );
    const before = sources();
    const converted = await migrate();
    expect(converted.kind === "converted" && converted.notes).toEqual(
      expect.arrayContaining([
        `${held}:3 names ../../document-models/ledger/v2/gen/creators.js as a string. The migration replaces ${model(2)}/gen/creators.ts, so check what the string is used for. The names it exported now come from ${model(2)}/names.ts.`,
        expect.stringContaining(
          `${movedHeld}:3 names ../../gen/creators.js as a string.`,
        ),
        `${movedKept}:3 names ../../../../../editors/ledger/spread.test.js as a string, which named editors/ledger/spread.test.ts from where the file was. The migration moves the file to ${model(2)}/tests/kept.test.ts, so check what the string is used for.`,
      ]),
    );
    expect(
      converted.kind === "converted" &&
        converted.notes.filter(
          (note) => note.startsWith(heldDir) || note.startsWith(dotsCall),
        ),
    ).toEqual([]);
    apply(converted);
    expect(read(dir, generatedSpread)).toBe(
      spread("../../document-models/ledger/v2/names.js"),
    );
    for (const path of [
      ...Object.keys(untouched),
      "editors/ledger/spread.test.ts",
      "editors/ledger/actual.test.ts",
      "editors/ledger/stored.test.ts",
      "editors/ledger/es-module.test.ts",
      "editors/ledger/twice.test.ts",
      "editors/ledger/typed.test.ts",
      "editors/ledger/template.test.ts",
      "editors/ledger/vitest-actual.test.ts",
      "editors/ledger/aliased.test.ts",
      "editors/ledger/aliased.test.mjs",
      held,
      heldDir,
      dotsCall,
    ]) {
      expect(read(dir, path)).toBe(before.get(path));
    }
  }, 240_000);

  it("refuses a string that a require from createRequire loads, naming a file the migration moves", async () => {
    await implementLedger(dir);
    // require reads a percent sign as part of the file name.
    write(`${model(2)}/src/odd%20name.cjs`, "module.exports = 1;\n");
    write(
      "scripts/odd.mjs",
      `import { createRequire } from "node:module";\nexport const odd = createRequire(import.meta.url)("../${model(2)}/src/odd%20name.cjs");\n`,
    );
    expectRefusal(await migrate(), {
      file: "scripts/odd.mjs",
      line: 2,
      reason: `scripts/odd.mjs names ../${model(2)}/src/odd%20name.cjs in a string the migration does not follow as a module name`,
    });
  }, 120_000);

  it("points an unmock of a generated file at the file its mock moves to", async () => {
    await implementLedger(dir);
    const creators = "../../document-models/ledger/v2/gen/creators.js";
    const files = {
      "editors/ledger/setup.ts": `import { vi } from "vitest";\n\nvi.mock("${creators}", async (original) => ({\n  ...(await original<object>()),\n  addEntry: () => null,\n}));\n`,
      "editors/ledger/unmock.test.ts": `import { vi } from "vitest";\n\nvi.unmock("${creators}");\n`,
      "editors/ledger/typed-unmock.test.ts": `import { vi } from "vitest";\n\nvi.unmock(import("${creators}"));\n`,
      "editors/ledger/vitest-unmock.test.ts": `import { vitest } from "vitest";\n\nvitest.unmock(import("${creators}"));\n`,
    };
    for (const [path, text] of Object.entries(files)) write(path, text);
    apply(await migrate());
    const targets = Object.keys(files).map(
      (path) => /"(\.\.\/[^"]+)"/.exec(read(dir, path))?.[1],
    );
    expect(targets[0]).not.toBe(creators);
    expect(new Set(targets)).toEqual(new Set([targets[0]]));
  }, 120_000);

  it("refuses a CommonJS consumer of a generated file it replaces", async () => {
    await implementLedger(dir);
    write(
      "scripts/consumer.cts",
      'module.exports = require("../document-models/ledger/v2/gen/index.js");\n',
    );
    write(
      "scripts/equals.cts",
      'import ledger = require("../document-models/ledger/v2/gen/index.js");\nexport = ledger;\n',
    );
    const migration = await migrate();
    for (const file of ["scripts/consumer.cts", "scripts/equals.cts"]) {
      expectRefusal(migration, {
        file,
        line: 1,
        reason: `${file} loads ../document-models/ledger/v2/gen/index.js with require. The migration removes that file`,
      });
    }
  }, 120_000);

  it("refuses an import of the stored specification it removes", async () => {
    await implementLedger(dir);
    write(
      "scripts/spec.ts",
      'import spec from "../document-models/ledger/ledger.json" with { type: "json" };\nexport const id: string = spec.id;\n',
    );
    expectRefusal(await migrate(), {
      file: "scripts/spec.ts",
      line: 1,
      reason:
        "scripts/spec.ts imports ../document-models/ledger/ledger.json, the stored specification of the model, which the migration removes.",
      repair:
        "Read the specification from the documentModel the model's index.ts exports",
    });
  }, 120_000);

  it("refuses an import of a generated name nothing provides any more", async () => {
    await implementLedger(dir);
    write(
      "editors/ledger/errors.ts",
      'import { errors } from "../../document-models/ledger/v2/gen/entries/error.js";\nexport const all = errors;\n',
    );
    expectRefusal(await migrate(), {
      file: "editors/ledger/errors.ts",
      line: 1,
      reason:
        "imports errors from ../../document-models/ledger/v2/gen/entries/error.js",
    });
  }, 120_000);

  // The state nests five levels deep, each with ten strings, a reference to
  // the next level and a list of it. Converted without care, its declaration
  // files exceed what TypeScript serializes.
  it("converts a deeply nested model to code whose declaration files TypeScript can write", async () => {
    await writeLegacyModel(dir, "nested");
    withoutHooks("document-models/nested/v1");
    apply(await migrate(false, "nested"));
    await regenerateDocumentModelBarrels(dir);
    expect(typeCheck(dir, { declarations: true })).toBe("");
  }, 120_000);

  it("converts a local scope, enums, interfaces, input defaults, deprecations and a union in a cycle", async () => {
    await writeLegacyModel(dir, "board");
    const version = "document-models/board/v1";
    withoutHooks(version);
    write(
      `${version}/src/reducers/board.ts`,
      `import type { BoardBoardOperations } from "document-models/board/v1";

// Has the name of a definition type a moved input names.
const BoardStatus = { open: "OPEN" } as const;

export const boardBoardOperations: BoardBoardOperations = {
  renameOperation(state, action) {
    state.name = action.input.name ?? "untitled";
    state.status = action.input.status ?? BoardStatus.open;
  },
  addItemOperation(state, action) {
    state.items.push({ name: action.input.name, weight: action.input.weight ?? null });
  },
};
`,
    );
    write(
      `${version}/src/reducers/view.ts`,
      `import type { BoardViewOperations } from "document-models/board/v1";
import type { ToggleInput } from "../../gen/schema/types.js";

const collapsed = (input: ToggleInput) => input.collapsed;

export const boardViewOperations: BoardViewOperations = {
  toggleOperation(state, action) {
    state.collapsed = collapsed(action.input);
  },
};
`,
    );
    const generated = Object.keys(
      await importSource(dir, `./${version}/index.ts`),
    );
    const migration = await migrate(false, "board");
    expect(migration.kind === "converted" && migration.notes).toEqual(
      expect.arrayContaining([
        expect.stringContaining(
          "Version 1: RenameInput.name has a default, so a caller of the converted model may omit it",
        ),
      ]),
    );
    apply(migration);
    await regenerateDocumentModelBarrels(dir);

    const definition = read(dir, `${version}/definition.ts`);
    for (const text of [
      'ph.enum("BoardStatus"',
      'ph.interface("BoardNamed"',
      'deprecated: "Use name"',
      'deprecated: "Archive instead"',
      '"BoardAudit"',
      '"BoardLocalState"',
      'name: ph.String({ required: true, defaultValue: "untitled" })',
      'status: ph.ref(BoardStatus, { defaultValue: "OPEN" })',
    ]) {
      expect(definition).toContain(text);
    }
    // The definition declares every input, including one two modules use.
    for (const name of [
      "RenameInput",
      "AddItemInput",
      "BoardTagInput",
      "ToggleInput",
    ]) {
      expect(definition).toContain(`export const ${name} = ph.input(`);
    }
    const board = read(dir, `${version}/modules/board.ts`);
    expect(board).not.toContain("ph.input(");
    expect(board).toContain("input: RenameInput,");
    // The reducer code's own BoardStatus stays; the module no longer names
    // the definition's.
    expect(board).toContain(
      'import { AddItemInput, boardModel, RenameInput } from "../definition.js";',
    );
    expect(board).toContain('const BoardStatus = { open: "OPEN" } as const;');
    const view = read(dir, `${version}/modules/view.ts`);
    // The reducer code imports the ToggleInput type from schema.ts, so the
    // module takes the input under another name.
    expect(view).toContain(
      'import { boardModel, ToggleInput as ToggleInput2 } from "../definition.js";',
    );
    expect(view).toContain('import type { ToggleInput } from "../schema.js";');
    expect(view).toContain("input: ToggleInput2,");
    typeCheck(dir);

    const names = await importSource(dir, `./${version}/index.ts`);
    expect(Object.keys(names)).toEqual(expect.arrayContaining(generated));

    const namespace = await importSource(
      dir,
      "./document-models/board/index.ts",
    );
    const { reducer, actions, utils } = namespace.BoardV1 as Module;
    expect(utils.fileExtension).toBe("brd");
    let document = reducer(
      utils.createDocument(),
      actions.rename({ name: "Plan" }),
    ) as unknown as {
      state: {
        global: { name: string; status: string; items: unknown[] };
        local: { collapsed: boolean };
      };
    };
    document = reducer(document, actions.addItem({ name: "a" })) as never;
    document = reducer(document, actions.toggle({ collapsed: true })) as never;
    expect(document.state.global).toMatchObject({
      name: "Plan",
      status: "OPEN",
      items: [{ name: "a", weight: null }],
    });
    expect(document.state.local).toEqual({ collapsed: true });
  }, 240_000);

  it.each([
    {
      case: "only a nullable _empty",
      schema: "input SetTitleInput {\n  _empty: Boolean\n}",
      declared: [
        'export const SetTitleInput = ph.input("SetTitleInput", { fields: {} });',
      ],
    },
    {
      case: "an _empty with a description and a default",
      schema:
        'input SetTitleInput {\n  "Not used"\n  _empty: Boolean = true\n}',
      declared: [
        'export const SetTitleInput = ph.input("SetTitleInput", { fields: {} });',
      ],
    },
    {
      case: "a nested input with only _empty",
      schema:
        "input MarkerInput {\n  _empty: Boolean\n}\n\ninput SetTitleInput {\n  marker: MarkerInput\n}",
      declared: [
        "fields: { _empty: ph.Boolean() },",
        "fields: { marker: ph.ref(MarkerInput) },",
      ],
    },
    {
      case: "a required _empty",
      schema: "input SetTitleInput {\n  _empty: Boolean!\n}",
      declared: ["fields: { _empty: ph.Boolean({ required: true }) },"],
    },
    {
      case: "_empty beside another field",
      schema: "input SetTitleInput {\n  _empty: Boolean\n  title: String\n}",
      declared: ["fields: { _empty: ph.Boolean(), title: ph.String() },"],
    },
  ])(
    "declares the input of an operation with $case",
    async ({ schema, declared }) => {
      await writeLegacyModel(dir, "ledger");
      editSpecification((specification) => {
        specification.modules[0].operations[1].schema = schema;
      });
      const migration = await migrate();
      expect(migration.kind).toBe("converted");
      const definition =
        migration.kind === "converted"
          ? migration.files.find(
              ({ path }) => path === `${model(1)}/definition.ts`,
            )?.after
          : undefined;
      for (const text of declared) expect(definition).toContain(text);
    },
    240_000,
  );
});

const SPEC = "document-models/ledger/ledger.json";
const REDUCER = `${model(1)}/src/reducers/entries.ts`;

type StoredLedger = {
  specifications: {
    version: number;
    state: Record<"global" | "local", { schema: string; initialValue: string }>;
    modules: {
      id: string;
      name: string;
      description: string;
      operations: {
        id: string;
        name: string;
        description: string;
        schema: string;
        template: string;
        reducer: string;
        examples: unknown[];
        scope: string;
        errors: {
          id: string;
          name: string;
          code: string;
          description: string;
          template: string;
        }[];
      }[];
    }[];
  }[];
};

/** Changes version 1 of the stored ledger. */
function editSpecification(
  change: (specification: StoredLedger["specifications"][number]) => void,
) {
  const stored = JSON.parse(read(dir, SPEC)) as StoredLedger;
  change(stored.specifications[0]);
  write(SPEC, JSON.stringify(stored, null, 2));
}

function editFile(path: string, from: string | RegExp, to: string) {
  const before = read(dir, path);
  const after = before.replace(from, to);
  if (after === before) throw new Error(`${path} has no ${String(from)}`);
  write(path, after);
}

const globalState = (
  specification: StoredLedger["specifications"][number],
  from: string,
  to: string,
) => {
  specification.state.global.schema = specification.state.global.schema.replace(
    from,
    to,
  );
};

describe("migrateDocumentModel refusals", () => {
  it.each<{
    case: string;
    change: () => void;
    file: string;
    reason: string;
    repair?: string;
  }>([
    {
      case: "a document-scope operation",
      change: () =>
        editSpecification((specification) => {
          (specification.modules[0].operations[1] as { scope: string }).scope =
            "document";
        }),
      file: SPEC,
      reason:
        'The operation SET_TITLE of version 1 has the scope "document". Only models of the platform itself may declare document operations, so converting it would move every new SET_TITLE action to the global scope.',
      repair:
        "Set the operation's scope to global or local in the model's specification, then migrate again. Everyone who can read a document can read its document scope.",
    },
    {
      case: "an operation with a scope that is not one",
      change: () =>
        editSpecification((specification) => {
          (specification.modules[0].operations[1] as { scope: string }).scope =
            "foo";
        }),
      file: SPEC,
      reason:
        'The operation SET_TITLE of version 1 has the scope "foo", which is not a scope.',
      repair: "Set the operation's scope to global or local",
    },
    {
      case: "a specification that is not JSON",
      change: () => write(SPEC, "{"),
      file: SPEC,
      reason: `${SPEC} is not JSON`,
    },
    {
      case: "a specification that is not a document model",
      change: () => write(SPEC, "null"),
      file: SPEC,
      reason: `${SPEC} is not a stored document model`,
    },
    {
      case: "a specification with a malformed version",
      change: () =>
        editSpecification((specification) => {
          (specification.state as { local?: unknown }).local = undefined;
        }),
      file: SPEC,
      reason: "at specifications.0.state.local",
    },
    {
      case: "SDL that does not parse",
      change: () =>
        editSpecification((specification) =>
          globalState(specification, "type LedgerTag {", "type LedgerTag {{"),
        ),
      file: SPEC,
      reason: "does not parse",
    },
    {
      case: "a type declared twice",
      change: () =>
        editSpecification((specification) => {
          specification.modules[0].operations[1].schema +=
            "\n\ntype LedgerTag {\n  name: String!\n}";
        }),
      file: SPEC,
      reason: "declares the type LedgerTag twice",
    },
    {
      case: "a scalar declaration",
      change: () =>
        editSpecification((specification) =>
          globalState(
            specification,
            "type LedgerTag {",
            "scalar Money\n\ntype LedgerTag {",
          ),
        ),
      file: SPEC,
      reason:
        "has a ScalarTypeDefinition, which a document model written with defineDocumentModel cannot declare",
    },
    {
      case: "a directive",
      change: () =>
        editSpecification((specification) =>
          globalState(
            specification,
            "  title: String\n",
            "  title: String @audited\n",
          ),
        ),
      file: SPEC,
      reason: "uses the directive @audited",
    },
    {
      case: "a field with arguments",
      change: () =>
        editSpecification((specification) =>
          globalState(
            specification,
            "  title: String\n",
            "  title(locale: String): String\n",
          ),
        ),
      file: SPEC,
      reason: "takes arguments, which a document model state field cannot",
    },
    {
      case: "a field of an undeclared type",
      change: () =>
        editSpecification((specification) =>
          globalState(specification, "  title: String\n", "  title: Missing\n"),
        ),
      file: SPEC,
      reason: "has the type Missing, which version 1 does not declare",
    },
    {
      case: "two operations with one key",
      change: () =>
        editSpecification((specification) => {
          specification.modules[0].operations[1].name = "ADD_ENTRY";
        }),
      file: SPEC,
      reason:
        "has two operations, addEntry and ADD_ENTRY, with the key addEntry",
    },
    {
      case: "an operation whose key does not derive its action type",
      change: () =>
        editSpecification((specification) => {
          specification.modules[0].operations[1].name = "SET_A_B";
        }),
      file: SPEC,
      reason:
        "The operation SET_A_B of version 1 has the action type SET_A_B, which the converted model's operation key setAB does not derive",
    },
    {
      case: "an operation without its input",
      change: () =>
        editSpecification((specification) => {
          specification.modules[0].operations[1].schema =
            "input RetitleInput {\n  title: String\n}";
        }),
      file: SPEC,
      reason:
        "The operation SET_TITLE of version 1 declares no input SetTitleInput",
      repair:
        "For an operation without input, write input SetTitleInput { _empty: Boolean }. Then migrate again.",
    },
    {
      case: "an error without a name",
      change: () =>
        editSpecification((specification) => {
          specification.modules[0].operations[0].errors[0].name = " ";
        }),
      file: SPEC,
      reason: "Version 1 of acme/ledger: an error of addEntry has no name.",
    },
    {
      case: "an error code that is not SCREAMING_SNAKE_CASE",
      change: () =>
        editSpecification((specification) => {
          specification.modules[0].operations[0].errors[0].code =
            "DuplicateEntry";
        }),
      file: SPEC,
      reason:
        'Version 1 of acme/ledger: operation addEntry declares error DuplicateEntryError with the code "DuplicateEntry", which is not SCREAMING_SNAKE_CASE.',
      repair:
        'Set the code to SCREAMING_SNAKE_CASE in the model, such as "DUPLICATE_ENTRY_ERROR", then migrate again.',
    },
    {
      case: "an error without a code, whose code is its name",
      change: () =>
        editSpecification((specification) => {
          specification.modules[0].operations[0].errors[0].code = "";
        }),
      file: SPEC,
      reason:
        'Version 1 of acme/ledger: operation addEntry declares error DuplicateEntryError with the code "DuplicateEntryError", which is not SCREAMING_SNAKE_CASE.',
    },
    {
      case: "an error name with two codes",
      change: () =>
        editSpecification((specification) => {
          specification.modules[0].operations[1].errors.push({
            ...specification.modules[0].operations[0].errors[0],
            code: "DUPLICATE",
          });
        }),
      file: SPEC,
      reason:
        'Version 1 of acme/ledger: error DuplicateEntryError has 2 codes, "DUPLICATE_ENTRY" in operation addEntry; "DUPLICATE" in operation SET_TITLE. A ph.error declaration has one code, and an error name is one error per model version.',
      repair:
        "Give DuplicateEntryError one code in every operation, or split it into errors with their own names, then migrate again.",
    },
    {
      case: "an error name with two templates",
      change: () =>
        editSpecification((specification) => {
          specification.modules[0].operations[1].errors.push({
            ...specification.modules[0].operations[0].errors[0],
            template: "Entry {id} exists",
          });
        }),
      file: SPEC,
      reason:
        'Version 1 of acme/ledger: error DuplicateEntryError has 2 templates, no template, "Entry {id} exists".',
    },
    {
      case: "an error name that is not PascalCase",
      change: () =>
        editSpecification((specification) => {
          specification.modules[0].operations[0].errors[0].name =
            "duplicateEntryError";
        }),
      file: SPEC,
      reason:
        'Version 1 of acme/ledger: addEntry declares the error "duplicateEntryError", and a ph.error name is PascalCase',
      repair: "Rename the error to DuplicateEntryError in the model",
    },
    {
      case: "an initial value that is not JSON",
      change: () =>
        editSpecification((specification) => {
          specification.state.global.initialValue = "{";
        }),
      file: SPEC,
      reason: "The global initial value of version 1 is not JSON",
    },
    {
      case: "interfaces that implement each other",
      change: () =>
        editSpecification((specification) =>
          globalState(
            specification,
            "type LedgerTag {",
            "interface LedgerNamed implements LedgerLabeled {\n  name: String!\n}\n\ninterface LedgerLabeled implements LedgerNamed {\n  name: String!\n}\n\ntype LedgerTag {",
          ),
        ),
      file: SPEC,
      reason: "again through union members or implemented interfaces",
    },
    {
      case: "a state type the model's name does not derive",
      change: () =>
        editSpecification((specification) =>
          globalState(specification, "type LedgerState {", "type LedgerRoot {"),
        ),
      file: SPEC,
      reason: "declares no object type LedgerState",
    },
    {
      case: "two modules with one key",
      change: () =>
        editSpecification((specification) => {
          specification.modules.push({
            ...specification.modules[0],
            id: "entries-again",
            name: "Entries",
            operations: [],
          });
        }),
      file: SPEC,
      reason: "Two modules of version 1 derive the same key",
    },
    {
      case: "a version without an upgrade transition",
      change: () => rmSync(join(dir, "document-models/ledger/upgrades/v2.ts")),
      file: "document-models/ledger/upgrades/v2.ts",
      reason: "Version 2 has no upgrade transition in upgrades/v2.ts",
    },
    {
      case: "a version that was never generated",
      change: () => {
        rmSync(join(dir, `${model(2)}/gen`), { recursive: true });
        rmSync(join(dir, "document-models/ledger/upgrades/v2.ts"));
      },
      file: `${model(2)}/gen/index.ts`,
      reason: "Version 2 has no generated code",
    },
    {
      case: "an upgrade that does not export its transition",
      change: () =>
        editFile(
          "document-models/ledger/upgrades/v2.ts",
          "export const v2:",
          "export const toV2:",
        ),
      file: "document-models/ledger/upgrades/v2.ts",
      reason: "upgrades/v2.ts exports no transition named v2",
    },
    {
      case: "a version without generated code",
      change: () =>
        rmSync(join(dir, `${model(1)}/gen`), { recursive: true, force: true }),
      file: `${model(1)}/gen/index.ts`,
      reason: "Version 1 has no generated code",
    },
    {
      case: "a module file the project already has",
      change: () =>
        write(`${model(1)}/modules/entries.ts`, "export const kept = true;\n"),
      file: `${model(1)}/modules/entries.ts`,
      reason: `${model(1)}/modules/entries.ts already exists`,
    },
    {
      case: "a reducer object without an operation",
      change: () =>
        editFile(
          REDUCER,
          / {2}setTitleOperation: \(ledger[\s\S]*?\n {2}},\n/,
          "",
        ),
      file: REDUCER,
      reason: "ledgerEntriesOperations has no setTitleOperation",
    },
    {
      case: "a reducer that is a value",
      change: () =>
        editFile(
          REDUCER,
          /setTitleOperation: \(ledger, action\) => \{[\s\S]*?\n {2}},/,
          "setTitleOperation: [] as never,",
        ),
      file: REDUCER,
      reason:
        "ledgerEntriesOperations.setTitleOperation is neither a method nor a function",
    },
    ...[
      'function selected(this: unknown, state: { title: string | null }, action: { input: { title?: string | null } }) { state.title = this === undefined ? "lost receiver" : action.input.title ?? null; }',
      "let selected = (state: { title: string | null }, action: { input: { title?: string | null } }) => { state.title = action.input.title ?? null; };",
    ].map((helper) => ({
      case: `a reference whose receiver or selected callable can change: ${helper}`,
      change: () => {
        editFile(
          REDUCER,
          "export const ledgerEntriesOperations",
          `${helper}\nexport const ledgerEntriesOperations`,
        );
        editFile(
          REDUCER,
          / {2}setTitleOperation: \(ledger[\s\S]*?\n {2}},\n/,
          "  setTitleOperation: selected,\n",
        );
      },
      file: REDUCER,
      reason: "selected is not an immutable arrow reference",
    })),
    {
      case: "a referenced reducer with a local Reflect binding",
      change: () => {
        editFile(
          REDUCER,
          "export const ledgerEntriesOperations",
          "const Reflect = {}; const selected = () => {};\nexport const ledgerEntriesOperations",
        );
        editFile(
          REDUCER,
          / {2}setTitleOperation: \(ledger[\s\S]*?\n {2}},\n/,
          "  setTitleOperation: selected,\n",
        );
      },
      file: REDUCER,
      reason: "this file declares Reflect",
    },
    {
      case: "a reducer method without a body",
      change: () =>
        editFile(
          REDUCER,
          / {2}setTitleOperation: \(ledger[\s\S]*?\n {2}},\n/,
          "  setTitleOperation(ledger, action);\n",
        ),
      file: REDUCER,
      reason: "ledgerEntriesOperations.setTitleOperation has no body",
    },
    {
      case: "an async reducer",
      change: () =>
        editFile(
          REDUCER,
          "addEntryOperation(state",
          "async addEntryOperation(state",
        ),
      file: REDUCER,
      reason:
        "ledgerEntriesOperations.addEntryOperation is async or a generator",
    },
    {
      case: "a reducer with a rest parameter",
      change: () =>
        editFile(
          REDUCER,
          "setTitleOperation: (ledger, action) => {",
          "setTitleOperation: (...[ledger, action]) => {",
        ),
      file: REDUCER,
      reason:
        "ledgerEntriesOperations.setTitleOperation takes a rest parameter",
    },
    {
      case: "a reducer that reads its arguments object",
      change: () =>
        editFile(
          REDUCER,
          "addEntryOperation(state, { input }) {",
          "addEntryOperation(state, { input }) { void arguments[1];",
        ),
      file: REDUCER,
      reason: "reads arguments, whose values change",
    },
    {
      case: "a reducer that reads its call frame through direct eval",
      change: () =>
        editFile(
          REDUCER,
          "addEntryOperation(state, { input }) {",
          'addEntryOperation(state, { input }) { void eval("arguments[1].input");',
        ),
      file: REDUCER,
      reason: "calls eval, which can read bindings and arguments",
    },
    {
      case: "a reducer sibling helper that evaluates the removed operations binding",
      change: () =>
        write(
          REDUCER,
          `${readFileSync(join(dir, REDUCER), "utf8")}\nfunction observesBinding() { return eval("typeof notesEntriesOperations"); }\nvoid observesBinding;`,
        ),
      file: REDUCER,
      reason: "calls eval, which can read bindings and arguments",
    },
    {
      case: "a relocated helper with a relative asset URL",
      change: () => {
        write(
          `${model(1)}/src/read.ts`,
          'import { readFileSync } from "node:fs"; export const read = () => readFileSync(new URL("./note.txt", import.meta.url), "utf8");',
        );
        write(`${model(1)}/src/note.txt`, "authored asset");
      },
      file: `${model(1)}/src/read.ts`,
      reason: "reads import.meta, whose module location changes",
    },
    ...[
      {
        source:
          'function observesBinding() { return eval("typeof ledgerEntriesOperations"); } void observesBinding;',
        reason: "calls eval, which can read bindings and arguments",
      },
      {
        source: "export const sourceUrl = import.meta.url;",
        reason: "reads import.meta, whose module location changes",
      },
    ].map(({ source, reason }) => ({
      case: `a selected reducer outside the usual source directory: ${source}`,
      change: () => {
        const relocated = `${model(1)}/shared/src/reducers/entries.ts`;
        write(
          relocated,
          `${readFileSync(join(dir, REDUCER), "utf8")}\n${source}\n`,
        );
        rmSync(join(dir, REDUCER));
        editFile(
          `${model(1)}/gen/reducer.ts`,
          "../src/reducers/entries.js",
          "../shared/src/reducers/entries.js",
        );
      },
      file: `${model(1)}/shared/src/reducers/entries.ts`,
      reason,
    })),
    {
      case: "a named function-expression reducer",
      change: () =>
        editFile(
          REDUCER,
          "setTitleOperation: (ledger, action) => {",
          "setTitleOperation: function recur(ledger, action) {",
        ),
      file: REDUCER,
      reason: "is a named function expression",
    },
    {
      case: "a fourth reducer parameter with a default",
      change: () =>
        editFile(
          REDUCER,
          "setTitleOperation: (ledger, action) => {",
          'setTitleOperation: (ledger, action, dispatch, suffix = "!") => {',
        ),
      file: REDUCER,
      reason: "declares parameters beyond state, action and dispatch",
    },
    {
      case: "this in a reducer parameter initializer",
      change: () =>
        editFile(
          REDUCER,
          "addEntryOperation(state, { input }) {",
          "addEntryOperation(state, { input }, dispatch = this) {",
        ),
      file: REDUCER,
      reason: "uses this, which means ledgerEntriesOperations",
    },
    ...[
      {
        case: "arguments in a computed method name",
        body: "const nested = { [arguments[1].input.id]() {} }; void nested;",
        reason: "reads arguments",
      },
      {
        case: "this in a computed method name",
        body: "const nested = { [this.addEntryOperation.name]() {} }; void nested;",
        reason: "uses this",
      },
      {
        case: "this in a method parameter decorator",
        body: "const mark = (_value: unknown): ParameterDecorator => () => {}; class Nested { method(@mark(this) value?: string) { void value; } } void Nested;",
        reason: "uses this",
      },
      {
        case: "arguments in a constructor parameter decorator",
        body: "const mark = (_value: unknown): ParameterDecorator => () => {}; class Nested { constructor(@mark(arguments[1]) value?: string) { void value; } } void Nested;",
        reason: "reads arguments",
      },
      {
        case: "this in class heritage",
        body: "class Nested extends (this === undefined ? class {} : class {}) {} void Nested;",
        reason: "uses this",
      },
    ].map(({ case: name, body, reason }) => ({
      case: name,
      change: () =>
        editFile(
          REDUCER,
          "addEntryOperation(state, { input }) {",
          `addEntryOperation(state, { input }) { ${body}`,
        ),
      file: REDUCER,
      reason,
    })),
    {
      case: "a side-effect-only import of the reducer file",
      change: () =>
        write(
          "initialize.ts",
          `import "./${REDUCER.replace(/\.ts$/, ".js")}";\n`,
        ),
      file: "initialize.ts",
      reason: "only for its side effects",
    },
    {
      case: "a module without a reducer object",
      change: () => {
        editFile(
          REDUCER,
          "LedgerEntriesOperations = {",
          "LedgerEntriesOperations = Object.freeze({",
        );
        editFile(REDUCER, /\n};\n$/, "\n});\n");
      },
      file: REDUCER,
      reason:
        "No directly exported reducer object for the entries module was found",
    },
    {
      case: "a reducer file that uses its own reducer object",
      change: () =>
        write(
          REDUCER,
          `${read(dir, REDUCER)}\nexport const operationNames = Object.keys(ledgerEntriesOperations);\n`,
        ),
      file: REDUCER,
      reason: "The reducer file calls ledgerEntriesOperations itself",
    },
  ])(
    "refuses $case",
    async ({ change, file, reason, repair }) => {
      await implementLedger(dir);
      change();
      expectRefusal(await migrate(), { file, reason, repair });
    },
    120_000,
  );

  it.each([
    ["an empty", ""],
    ["an absent", undefined],
    ["a null", null],
  ])(
    "converts %s scope as global",
    async (_case, scope) => {
      await implementLedger(dir);
      editSpecification((specification) => {
        (specification.modules[0].operations[1] as { scope: unknown }).scope =
          scope;
      });
      const migration = await migrate();
      if (migration.kind !== "converted") {
        throw new Error(
          migration.refusals.map(({ reason }) => reason).join("; "),
        );
      }
      expect(
        migration.files.find(
          ({ path }) => path === `${model(1)}/modules/entries.ts`,
        )?.after,
      ).toMatch(/setTitle: scopes\.global\(/);
    },
    120_000,
  );

  it.each([
    "setTitleOperation",
    "state",
    "_input",
    "context",
    "action",
    "dispatch",
    "st\\u0061te",
  ])(
    "keeps the referenced reducer %s without capturing its name",
    async (helper) => {
      const canonical = helper.replace("st\\u0061te", "state");
      await implementLedger(dir);
      editFile(
        REDUCER,
        "export const ledgerEntriesOperations: LedgerEntriesOperations = {",
        `const ${helper} = (ledger: { title: string | null }, action: { input: { title?: string | null } }) => {\n  ledger.title = trimmed(action.input.title);\n};\n\nexport const ledgerEntriesOperations: LedgerEntriesOperations = {\n  ${helper === "setTitleOperation" ? helper : `setTitleOperation: ${helper}`},`,
      );
      editFile(
        REDUCER,
        / {2}setTitleOperation: \(ledger[\s\S]*?\n {2}},\n/,
        "",
      );
      const migration = await migrate();
      if (migration.kind !== "converted") {
        throw new Error(
          migration.refusals.map(({ reason }) => reason).join("; "),
        );
      }
      const module = migration.files.find(
        ({ path }) => path === `${model(1)}/modules/entries.ts`,
      );
      expect(module?.after).toContain(
        `// ph migrate: ${canonical} keeps its signature from the legacy document model and all three arguments.`,
      );
      expect(migration.notes).toContainEqual(
        expect.stringContaining(
          `Version 1: the SET_TITLE reducer calls ${canonical} through Reflect.apply`,
        ),
      );
      apply(migration);
      await regenerateDocumentModelBarrels(dir);
      typeCheck(dir);
      const namespace = await importSource(
        dir,
        "./document-models/ledger/index.ts",
      );
      const { reducer, actions, utils } = namespace.LedgerV1 as Module;
      expect(
        reducer(utils.createDocument(), actions.setTitle({ title: " Q1 " }))
          .state.global.title,
      ).toBe("Q1");
    },
    120_000,
  );
});
