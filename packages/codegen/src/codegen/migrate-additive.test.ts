import { linkProjectFile } from "../../test/project-links.js";
import { loadHost } from "@powerhousedao/host-core";
import { packageJsonExports } from "@powerhousedao/shared/clis/constants";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  readlinkSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { tsConfigTemplate } from "templates";
import { afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { writeGeneratedProcessorsFiles } from "../file-builders/boilerplate/generated-project-files.js";
import { regenerateDocumentModelBarrels } from "./document-model-generation.js";
import { classicSwitchboardPlugins } from "./migrate-hosts.js";
import { migrate } from "./migrate.js";

const VERSION = "6.2.3-dev.73";

const HOSTS = ["connect", "switchboard", "dev", "desktop", "assistant", "cli"];

const MCP = "@powerhousedao/switchboard/plugins/mcp";
const ATTACHMENTS = "@powerhousedao/switchboard/plugins/attachments";
const PRIVACY = "@powerhousedao/switchboard/plugins/privacy";
const WORKFLOWS = "@powerhousedao/switchboard/plugins/workflows";
const CONNECT_WORKFLOWS = "@powerhousedao/connect/plugins/workflows";

const temporary: string[] = [];

beforeAll(() => {
  // Defined at build time by tsdown; migrate maps over it.
  Object.assign(globalThis, { WORKSPACE_PACKAGES: [] });
});

afterEach(() => {
  for (const dir of temporary.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 10 });
  }
});

function write(projectDir: string, path: string, contents: string) {
  const filePath = join(projectDir, path);
  mkdirSync(dirname(filePath), { recursive: true });
  writeFileSync(filePath, contents);
}

const read = (projectDir: string, path: string) =>
  readFileSync(join(projectDir, path), "utf-8");

const readJson = (projectDir: string, path: string) =>
  JSON.parse(read(projectDir, path)) as Record<string, unknown>;

/** Every file under `root` with its contents, by posix path. */
function tree(root: string): Record<string, string> {
  return Object.fromEntries(
    readdirSync(root, { recursive: true, withFileTypes: true })
      .filter((entry) => entry.isFile())
      .map((entry): [string, string] => {
        const path = join(entry.parentPath, entry.name);
        return [
          relative(root, path).replaceAll("\\", "/"),
          readFileSync(path, "utf8"),
        ];
      }),
  );
}

function makeTemp(): string {
  // ts-morph can miss linked modules when the temp root is itself a symlink
  // (e.g. /var on macOS), hiding writes through their registration barrels.
  const dir = mkdtempSync(
    join(realpathSync.native(tmpdir()), "ph-migrate-additive-"),
  );
  temporary.push(dir);
  return dir;
}

/** A project of before the hosts/ folder: no hosts/, a package.json with
 * entries of its own, and the powerhouse.config.json given. */
function writeProject(
  dir: string,
  config: Record<string, unknown> = {},
  packageJson: Record<string, unknown> = {},
) {
  write(
    dir,
    "package.json",
    `${JSON.stringify(
      {
        name: "@acme/ledger",
        version: "1.0.0",
        type: "module",
        exports: {
          ".": { types: "./dist/old.d.ts", import: "./dist/old.js" },
          "./tools": "./dist/tools.js",
        },
        scripts: {
          tsc: "tsc",
          lint: "oxlint --deny-warnings",
          deploy: "node scripts/deploy.mjs",
        },
        dependencies: { luxon: "^3.0.0" },
        devDependencies: { "left-pad": "1.3.0" },
        ...packageJson,
      },
      null,
      2,
    )}\n`,
  );
  write(dir, "tsconfig.json", tsConfigTemplate);
  write(dir, "powerhouse.config.json", `${JSON.stringify(config, null, 2)}\n`);
  return dir;
}

/** The plugin modules a generated switchboard host lists, in order. */
function switchboardPlugins(dir: string): string[] {
  const host = read(dir, "hosts/switchboard/host.js");
  return [...host.matchAll(/^ {6}"(@powerhousedao\/[^"]+)",$/gm)].map(
    (match) => match[1],
  );
}

describe("the switchboard plugins a project runs today", () => {
  it("are mcp, attachments and privacy, and workflows when the config enables them", () => {
    expect(classicSwitchboardPlugins({})).toEqual([MCP, ATTACHMENTS, PRIVACY]);
    expect(classicSwitchboardPlugins({ workflows: {} })).toEqual([
      MCP,
      ATTACHMENTS,
      PRIVACY,
    ]);
    expect(
      classicSwitchboardPlugins({ workflows: { enabled: false } }),
    ).toEqual([MCP, ATTACHMENTS, PRIVACY]);
    expect(classicSwitchboardPlugins({ workflows: { enabled: true } })).toEqual(
      [MCP, ATTACHMENTS, PRIVACY, WORKFLOWS],
    );
  });
});

describe("ph migrate on tests of legacy document models", () => {
  it.each([
    "document-model",
    "@powerhousedao/codegen",
    "@powerhousedao/common",
    "@powerhousedao/common/utils",
    "@powerhousedao/shared/document-model",
  ])(
    "moves a generateMock import from %s to document-model/mock",
    async (old) => {
      const dir = writeProject(makeTemp());
      const test = "document-models/todo/v1/tests/items.test.ts";
      write(
        dir,
        test,
        `import { generateMock } from "${old}";\n\nexport const mock = generateMock;\n`,
      );

      const untouched = {
        "document-models/todo/v1/tests/own.test.ts":
          'import { generateMock } from "@anatine/zod-mock";\n\nexport const mock = generateMock;\n',
        "document-models/todo/helpers.ts":
          'import { generateMock } from "document-model";\n\nexport const mock = generateMock;\n',
      };
      for (const [path, text] of Object.entries(untouched))
        write(dir, path, text);

      const planned = await migrate(VERSION, dir, {
        skipInstall: true,
        dryRun: true,
      });
      expect(planned.changes.map(({ path }) => path)).toContain(
        join(dir, test),
      );
      await migrate(VERSION, dir, { skipInstall: true });

      expect(read(dir, test)).toBe(
        'import { generateMock } from "document-model/mock";\n\nexport const mock = generateMock;\n',
      );
      for (const [path, text] of Object.entries(untouched))
        expect(read(dir, path)).toBe(text);
    },
  );
});

describe("ph migrate with linked scaffold directories", () => {
  it.for([
    "directory",
    "ts",
    "mts",
    "tsx",
    "js",
    "mjs",
    "jsx",
    "nested model",
    "nested index",
    "nested tests",
    "nested .lookup",
    "nested example",
  ])(
    "rejects an external %s source before preview or apply writes anything",
    async (kind, { skip }) => {
      const dir = writeProject(makeTemp(), {
        documentModelsDir: "./src/models",
      });
      const other = makeTemp();
      write(other, "index.ts", "export const value = 1;\n");
      if (kind.startsWith("nested")) {
        const owner = kind === "nested model" ? "src/models/task" : "indexes";
        write(dir, owner + "/index.ts", 'export * from "./fields.js";\n');
        const part = ["nested index", "nested model"].includes(kind)
          ? "parts"
          : kind.slice("nested ".length);
        write(
          dir,
          owner + "/fields.ts",
          `export * from "./${part}/index.js";\n`,
        );
        symlinkSync(other, join(dir, owner, part), "junction");
      } else if (kind === "directory") {
        symlinkSync(other, join(dir, "indexes"), "junction");
      } else {
        mkdirSync(join(dir, "indexes"));
        linkProjectFile(
          join(other, "index.ts"),
          join(dir, "indexes", "index." + kind),
          skip,
        );
      }
      const before = tree(dir);
      for (const dryRun of [true, false]) {
        await expect(
          migrate(VERSION, dir, { skipInstall: true, dryRun }),
        ).rejects.toThrow("PH-CONFIG-SOURCE-OUTSIDE-PACKAGE");
        expect(tree(dir)).toEqual(before);
        expect(tree(other)).toEqual({
          "index.ts": "export const value = 1;\n",
        });
      }
    },
  );

  it.each(["gen", "v1/gen", "v2/gen"])(
    "rejects an external generated directory at %s even when the legacy entry is empty",
    async (layout) => {
      const dir = writeProject(makeTemp());
      const other = makeTemp();
      const task = join(dir, "document-models", "task");
      write(dir, "document-models/task/index.ts", "export {};");
      if (layout !== "gen") {
        mkdirSync(join(task, "gen"));
        mkdirSync(join(task, layout, ".."));
      }
      symlinkSync(other, join(task, layout), "junction");
      const before = tree(dir);
      for (const dryRun of [true, false]) {
        await expect(
          migrate(VERSION, dir, { skipInstall: true, dryRun }),
        ).rejects.toThrow("PH-CONFIG-SOURCE-OUTSIDE-PACKAGE");
        expect(tree(dir)).toEqual(before);
        expect(tree(other)).toEqual({});
      }
    },
  );

  it.each(["model", "index", "type"])(
    "checks declarations in legacy folders reached by a sibling %s entry without executing them",
    async (kind) => {
      const dir = writeProject(makeTemp());
      write(
        dir,
        "document-models/legacy/v1/gen/definition.ts",
        'import {defineDocumentModel,materialize} from "document-model"; export const task=materialize(defineDocumentModel({id:"demo/task"}).version({})); throw Error("must never run");',
      );
      const owner = kind === "index" ? "indexes" : "document-models/sibling";
      const entry =
        kind === "index" ? "../document-models/legacy" : "../legacy";
      write(
        dir,
        owner + "/index.ts",
        `export ${kind === "type" ? "type " : ""}{task} from "${entry}/v1/gen/definition.js";`,
      );
      const before = tree(dir);
      const preview = migrate(VERSION, dir, {
        skipInstall: true,
        dryRun: true,
      });
      if (kind === "model") await preview;
      else
        await expect(preview).rejects.toThrow("PH-PKG-DEFINITION-UNREGISTERED");
      expect(tree(dir)).toEqual(before);
    },
  );

  it.each([
    ["two files", "v1/gen/b.ts"],
    ["two declarations", "v1/gen/a.ts"],
    ["import only", "v1/gen/a.ts"],
    ["type export", "v1/gen/a.ts"],
    ["no entry", "declaration.ts"],
    ["local factory", "declaration.ts"],
    ["legacy re-export", "index.ts"],
  ])(
    "reports the missing model before migration (%s)",
    async (kind, missing) => {
      const dir = writeProject(makeTemp());
      const root = "document-models/old/";
      const definition =
        'import {defineDocumentModel as define,materialize} from "document-model";\n';
      const editor =
        'export const Editor = materialize(define({id:"demo/editor"}).version({}));\n';
      const catalog =
        'export const Catalog = materialize(define({id:"demo/catalog"}).version({}));\n';
      if (kind === "no entry" || kind === "local factory") {
        write(
          dir,
          root + "declaration.ts",
          kind === "local factory"
            ? 'import {define,materialize} from "./author.js";\n' + editor
            : definition + editor,
        );
        if (kind === "local factory")
          write(
            dir,
            root + "author.ts",
            'export {defineDocumentModel as define,materialize} from "document-model";',
          );
      } else if (kind === "legacy re-export") {
        write(dir, "lib/catalog.ts", definition + catalog);
        write(dir, root + "index.ts", 'export * from "../../lib/catalog.js";');
        mkdirSync(join(dir, root, "gen"));
      } else {
        write(
          dir,
          root + "v1/gen/a.ts",
          definition + editor + (kind === "two declarations" ? catalog : ""),
        );
        if (kind === "two files")
          write(dir, root + "v1/gen/b.ts", definition + catalog);
        const names = ' {Editor} from "../old/v1/gen/a.js";';
        write(
          dir,
          "document-models/active/index.ts",
          kind === "import only"
            ? "import" + names + 'export const greeting="hello";'
            : kind === "type export"
              ? "import" + names + "export type {Editor};"
              : "export" + names,
        );
      }
      const before = tree(dir);
      for (const dryRun of [true, false]) {
        const result = migrate(VERSION, dir, { skipInstall: true, dryRun });
        await expect(result).rejects.toThrow("PH-PKG-DEFINITION-UNREGISTERED");
        await expect(result).rejects.toThrow(root + missing);
        expect(tree(dir)).toEqual(before);
      }
    },
  );

  it.each([
    ["raw declaration", "export { definition };"],
    ["unmaterialized version", "export const draft=definition.version({});"],
    [
      "discarded module",
      "const title=(model)=>model.documentType; export const label=title(task);",
    ],
    [
      "ignored argument",
      "function second(a,b){return b;} export const models=second(task,{});",
    ],
    ["overwritten field", "export const models={...{task},task:null};"],
    ["constant condition", "export const models=false ? task : null;"],
  ])(
    "does not publish a %s as a model on preview or apply",
    async (_, body) => {
      const dir = writeProject(makeTemp());
      write(
        dir,
        "document-models/task/index.ts",
        [
          'import { defineDocumentModel, materialize } from "document-model";',
          'const definition=defineDocumentModel({id:"demo/task"});',
          "const task=materialize(definition.version({}));",
          body,
          'throw Error("preflight executed model code");',
        ].join("\n"),
      );
      const before = tree(dir);
      for (const dryRun of [true, false]) {
        await expect(
          migrate(VERSION, dir, { skipInstall: true, dryRun }),
        ).rejects.toThrow("PH-PKG-DEFINITION-UNREGISTERED");
        expect(tree(dir)).toEqual(before);
      }
    },
  );

  it.each([
    "export const {task:entry}={task};",
    "export const [entry]=[task];",
    "export const entry=[task][0];",
    "export const entry={task}.task;",
    "const first=(a,b)=>a;export const entry=first(task,null);",
    "export const entry=true ? task : null;",
    "export const entry=Object.freeze({task});",
  ])("follows the materialized value in %s", async (body) => {
    const dir = writeProject(makeTemp());
    write(
      dir,
      "document-models/task/index.ts",
      [
        'import {defineDocumentModel as define,materialize} from "document-model";',
        'const task=materialize(define({id:"demo/task"}).version({}));',
        body,
        'throw Error("preflight executed model code");',
      ].join("\n"),
    );
    const before = tree(dir);
    await migrate(VERSION, dir, { skipInstall: true, dryRun: true });
    expect(tree(dir)).toEqual(before);
  });

  it.each([
    "tests/sample.ts",
    "fixtures/sample.ts",
    "demo.example.ts",
    ".lookup/model.ts",
  ])("checks a module imported explicitly from %s", async (path) => {
    const dir = writeProject(makeTemp());
    write(
      dir,
      "document-models/task/" + path,
      'import {defineDocumentModel,materialize} from "document-model"; export const task=materialize(defineDocumentModel({id:"demo/task"}).version({}));',
    );
    write(
      dir,
      "document-models/task/index.ts",
      `import "./${path}";export const greeting="hello";`,
    );
    const before = tree(dir);
    for (const dryRun of [true, false]) {
      const result = migrate(VERSION, dir, { skipInstall: true, dryRun });
      await expect(result).rejects.toThrow("PH-PKG-DEFINITION-UNREGISTERED");
      await expect(result).rejects.toThrow(path);
      expect(tree(dir)).toEqual(before);
    }
  });

  it.skipIf(process.platform === "win32" || process.getuid?.() === 0)(
    "stops before installation if an unregistered source is not readable",
    async () => {
      const dir = writeProject(makeTemp());
      const path = "document-models/task/unreadable.ts";
      write(dir, path, "export {};");
      const before = tree(dir);
      fs.chmodSync(join(dir, path), 0);
      try {
        for (const dryRun of [true, false]) {
          const result = migrate(VERSION, dir, { skipInstall: true, dryRun });
          await expect(result).rejects.toThrow("PH-IMPORT-FAILED");
          await expect(result).rejects.toThrow(path);
        }
      } finally {
        fs.chmodSync(join(dir, path), 0o644);
      }
      expect(tree(dir)).toEqual(before);
    },
  );

  it("recognizes models in a re-exported collection across a legacy folder", async () => {
    const dir = writeProject(makeTemp());
    write(
      dir,
      "document-models/legacy/gen/task.ts",
      'import {defineDocumentModel as define,materialize} from "document-model";const task=define({id:"acme/task"}); export const current=materialize(task.version({}));',
    );
    write(
      dir,
      "document-models/current/collection.ts",
      'import {current} from "../legacy/gen/task.js"; export const models = {current, all: [current]} as const;',
    );
    write(
      dir,
      "document-models/current/index.ts",
      'export * from "./collection.js";',
    );
    const before = tree(dir);
    await migrate(VERSION, dir, { skipInstall: true, dryRun: true });
    expect(tree(dir)).toEqual(before);
  });

  it("ignores unreferenced fixtures in a legacy layout before migration", async () => {
    const dir = writeProject(makeTemp());
    const root = "document-models/old/v1/";
    write(dir, root + "gen/types.ts", "export {};");
    for (const path of [
      "tests/one.ts",
      "fixtures/two.ts",
      "examples/three.ts",
      "four.example.ts",
      "five.stories.tsx",
    ])
      write(
        dir,
        root + path,
        'import {defineDocumentModel} from "document-model";export const task=defineDocumentModel({id:"demo/task"});',
      );
    const before = tree(dir);
    await migrate(VERSION, dir, { skipInstall: true, dryRun: true });
    expect(tree(dir)).toEqual(before);
  });

  it("checks a generated junction even when the model has a stored specification", async () => {
    const base = makeTemp();
    const dir = writeProject(join(base, "app"));
    const root = "document-models/old/";
    write(dir, root + "old.json", "{}");
    const target = join(base, "generated");
    mkdirSync(target);
    mkdirSync(join(dir, root, "v1"));
    symlinkSync(target, join(dir, root, "v1/gen"), "junction");
    const before = tree(base);
    for (const dryRun of [true, false]) {
      await expect(
        migrate(VERSION, dir, { skipInstall: true, dryRun }),
      ).rejects.toThrow("PH-CONFIG-SOURCE-OUTSIDE-PACKAGE");
      expect(tree(base)).toEqual(before);
    }
  });

  it.each(["index.ts", "gen/index.ts", "v1/gen/index.ts"])(
    "identifies a model declaration under a generated layout in %s during preview and apply",
    async (entry) => {
      const dir = writeProject(makeTemp(), {
        documentModelsDir: "./src/models",
      });
      const task = "src/models/task/";
      if (entry !== "index.ts")
        write(
          dir,
          task + "index.ts",
          `export * from "./${entry.replace(/\.ts$/, ".js")}";`,
        );
      write(
        dir,
        task + entry,
        'import {defineDocumentModel as model} from "document-model"; export const definition=model({id:"demo/task"}); throw Error("must never run");',
      );
      if (entry === "index.ts") mkdirSync(join(dir, task, "gen"));
      const before = tree(dir);
      for (const dryRun of [true, false]) {
        await expect(
          migrate(VERSION, dir, { skipInstall: true, dryRun }),
        ).rejects.toThrow(/PH-PKG-DEFINITION-UNREGISTERED[\s\S]+gen\//);
        expect(tree(dir)).toEqual(before);
      }
    },
  );

  it.each([
    ["indexes", "../../outside.js"],
    ["src/models/task", "../../../../outside.js"],
  ])(
    "rejects an outside re-export from %s before preview or apply writes",
    async (owner, target) => {
      const workspace = makeTemp();
      const dir = writeProject(join(workspace, "app"), {
        documentModelsDir: "./src/models",
      });
      write(workspace, "outside.ts", 'throw new Error("unexpected import");\n');
      write(dir, owner + "/index.ts", 'export * from "./parts.js";\n');
      write(dir, owner + "/parts.ts", `export * from "${target}";\n`);
      const before = tree(workspace);
      for (const dryRun of [true, false]) {
        await expect(
          migrate(VERSION, dir, { skipInstall: true, dryRun }),
        ).rejects.toThrow(/PH-CONFIG-SOURCE-OUTSIDE-PACKAGE/);
        expect(tree(workspace)).toEqual(before);
      }
    },
  );

  it.each([
    "import {type Value}",
    "export {type Value as Item}",
    "import {}",
    "export {}",
  ])(
    "checks a retained module reference in %s before any writes",
    async (clause) => {
      const workspace = makeTemp();
      const app = writeProject(join(workspace, "app"));
      write(
        workspace,
        "outside.ts",
        'export type Value=string; throw Error("never run");',
      );
      write(app, "indexes/index.ts", `${clause} from "../../outside.js";`);
      const before = tree(workspace);
      for (const dryRun of [true, false]) {
        await expect(
          migrate(VERSION, app, { skipInstall: true, dryRun }),
        ).rejects.toThrow(/PH-CONFIG-SOURCE-OUTSIDE-PACKAGE[\s\S]+import type/);
        expect(tree(workspace)).toEqual(before);
      }
    },
  );

  it("ignores erased module references during the source check", async () => {
    const workspace = makeTemp();
    const app = writeProject(join(workspace, "app"));
    write(
      workspace,
      "outside.ts",
      'export type Value=string; throw Error("never run");',
    );
    write(
      app,
      "indexes/index.ts",
      [
        'import type {Value} from "../../outside.js";',
        'export type {Value as Item} from "../../outside.js";',
        'type Other=import("../../outside.js").Value;',
        "export type Group=Value|Other;",
      ].join("\n"),
    );
    const before = tree(workspace);
    await migrate(VERSION, app, { skipInstall: true, dryRun: true });
    expect(tree(workspace)).toEqual(before);
  });

  it.each([
    ["document-models/task", "./missing.js"],
    ["document-models/task", "../missing"],
    ["indexes", "./missing.json"],
    ["indexes", "./missing.mjs"],
    ["indexes", "#data/rates"],
  ])(
    "reports a missing runtime dependency of %s (%s) before any writes",
    async (owner, target) => {
      const dir = writeProject(makeTemp());
      write(
        dir,
        "tsconfig.json",
        JSON.stringify({
          compilerOptions: { paths: { "#data/*": ["./data/*"] } },
        }),
      );
      write(dir, owner + "/index.ts", 'export * from "./parts.js";');
      write(dir, owner + "/parts.ts", `export {};\nimport "${target}";`);
      const before = tree(dir);
      for (const dryRun of [true, false]) {
        const result = migrate(VERSION, dir, { skipInstall: true, dryRun });
        await expect(result).rejects.toThrow(
          /PH-CONFIG-SOURCE-INVALID[\s\S]+parts\.ts[\s\S]+line 2/,
        );
        await expect(result).rejects.toThrow(target);
        expect(tree(dir)).toEqual(before);
      }
    },
  );

  it.each([
    "indexes",
    "document-models",
    "document-models/task",
    "document-models/task/v1/gen",
  ])(
    "refuses a dangling discovery directory %s before migration",
    async (path) => {
      const dir = writeProject(makeTemp());
      const target = join(dir, "lookups");
      mkdirSync(target);
      mkdirSync(dirname(join(dir, path)), { recursive: true });
      symlinkSync(target, join(dir, path), "junction");
      rmSync(target, { recursive: true });
      const before = tree(dir);
      for (const dryRun of [true, false]) {
        await expect(
          migrate(VERSION, dir, { skipInstall: true, dryRun }),
        ).rejects.toThrow(/PH-CONFIG-SOURCE-INVALID|PH-IMPORT-FAILED/);
        expect(tree(dir)).toEqual(before);
      }
    },
  );

  it.for(["indexes", "document-models/task"])(
    "refuses a dangling discovery entry under %s before migration",
    async (owner, { skip }) => {
      const dir = writeProject(makeTemp());
      mkdirSync(join(dir, owner), { recursive: true });
      linkProjectFile(
        join(dir, "missing.ts"),
        join(dir, owner, "index.ts"),
        skip,
      );
      const before = tree(dir);
      for (const dryRun of [true, false]) {
        await expect(
          migrate(VERSION, dir, { skipInstall: true, dryRun }),
        ).rejects.toThrow(/PH-CONFIG-SOURCE-INVALID|PH-IMPORT-FAILED/);
        expect(tree(dir)).toEqual(before);
      }
    },
  );

  it("rejects a dangling runtime link before migration", async ({ skip }) => {
    const dir = writeProject(makeTemp());
    write(dir, "indexes/index.ts", 'export * from "./parts.js";');
    linkProjectFile(
      join(dir, "missing.ts"),
      join(dir, "indexes/parts.ts"),
      skip,
    );
    const before = tree(dir);
    for (const dryRun of [true, false]) {
      await expect(
        migrate(VERSION, dir, { skipInstall: true, dryRun }),
      ).rejects.toThrow(/PH-CONFIG-SOURCE-INVALID[\s\S]+parts\.js/);
      expect(tree(dir)).toEqual(before);
    }
  });

  it.each([
    ["settings.json", "./assets/settings.json"],
    ["notes.txt", "./assets/notes.txt?raw"],
    ["notes.txt", "../../other/notes.txt?raw"],
    ["settings.json", "./assets/settings.json?url"],
  ])(
    "checks where the imported asset %s (%s) lives before migration",
    async (file, target) => {
      const root = makeTemp();
      const dir = writeProject(join(root, "app"));
      write(root, "other/" + file, "{}");
      write(dir, "indexes/index.ts", 'import "' + target + '";');
      symlinkSync(join(root, "other"), join(dir, "indexes/assets"), "junction");
      const before = tree(root);
      for (const dryRun of [true, false]) {
        await expect(
          migrate(VERSION, dir, { skipInstall: true, dryRun }),
        ).rejects.toThrow(/PH-CONFIG-SOURCE-OUTSIDE-PACKAGE/);
        expect(tree(root)).toEqual(before);
      }
    },
  );

  it.each([
    "@/data/icon.svg",
    "@/data/notes.txt?raw",
    "@/data/description.d.ts?raw",
    "rates/prices?raw",
    "rates/prices.js?raw",
    "rates/list?raw",
    "../data/prices.js?url",
    "/data/prices?raw",
    "price-shim",
    "#prices?raw",
    "#icons/icon.svg",
    "#clock",
    "/data/notes.txt?raw",
    "/pub.svg",
  ])(
    "accepts the Vite runtime import %s before installation",
    async (specifier) => {
      const dir = writeProject(
        makeTemp(),
        {},
        {
          imports: {
            "#prices": "./data/prices.ts",
            "#icons/*": "./data/*",
            "#clock": { import: "luxon", default: "./missing.ts" },
          },
        },
      );
      write(
        dir,
        "tsconfig.json",
        JSON.stringify({
          compilerOptions: {
            paths: {
              "@/*": ["./missing/*", "./*"],
              "rates/*": ["./data/*"],
              "price-shim": ["./data/description.d.ts"],
            },
          },
        }),
      );
      write(dir, "data/prices.ts", "This is raw text.");
      write(dir, "data/list/index.ts", "Also raw text.");
      write(dir, "data/notes.txt", "Local price data");
      write(dir, "data/description.d.ts", "export declare const n:number;");
      write(dir, "data/icon.svg", "<svg/>");
      write(dir, "public/pub.svg", "<svg/>");
      write(dir, "indexes/index.ts", `import "${specifier}";`);
      const before = tree(dir);
      await migrate(VERSION, dir, { skipInstall: true, dryRun: true });
      expect(tree(dir)).toEqual(before);
    },
  );

  it.each([
    ["@/data/missing.txt?raw", "INVALID"],
    ["rates/missing.svg", "INVALID"],
    ["#missing?url", "INVALID"],
    ["#clock/bad", "INVALID"],
    ["/missing.svg", "INVALID"],
    ["@/links/icon.svg", "OUTSIDE-PACKAGE"],
    ["@/links/prices.js?raw", "OUTSIDE-PACKAGE"],
    ["@/links/prices?url", "OUTSIDE-PACKAGE"],
    ["#links/icon.svg?raw", "OUTSIDE-PACKAGE"],
    ["/links/icon.svg?url", "OUTSIDE-PACKAGE"],
    ["/icons/icon.svg", "OUTSIDE-PACKAGE"],
  ])(
    "checks the target of Vite import %s before writing",
    async (specifier, reason) => {
      const root = makeTemp();
      const dir = writeProject(
        join(root, "app"),
        {},
        {
          imports: { "#links/*": "./links/*", "#clock": "luxon" },
        },
      );
      write(
        dir,
        "tsconfig.json",
        JSON.stringify({
          compilerOptions: {
            paths: { "@/*": ["./*"], "rates/*": ["./prices/*"] },
          },
        }),
      );
      write(root, "other/icon.svg", "<svg/>");
      write(root, "other/prices.ts", "Raw data");
      write(dir, "indexes/index.ts", `import "${specifier}";`);
      mkdirSync(join(dir, "public"));
      symlinkSync(join(root, "other"), join(dir, "links"), "junction");
      symlinkSync(join(root, "other"), join(dir, "public/icons"), "junction");
      const before = tree(root);
      for (const dryRun of [true, false]) {
        await expect(
          migrate(VERSION, dir, { skipInstall: true, dryRun }),
        ).rejects.toThrow("PH-CONFIG-SOURCE-" + reason);
        expect(tree(root)).toEqual(before);
      }
    },
  );

  it.each([
    ["tsconfig.base.json", "./data/*", {}],
    ["config/tsconfig.base.json", "../data/*", {}],
    ["config/tsconfig.base.json", "./data/*", { baseUrl: ".." }],
    ["tsconfig.base.json", "./*", { baseUrl: "data" }],
    ["config/tsconfig.base.json", "${configDir}/data/*", {}],
    ["@acme/options", "${configDir}/data/*", {}],
    ["tsconfig.json", "./*", { baseUrl: "${configDir}/data" }],
    ["tsconfig.json", "${configDir}/data/*", { baseUrl: "src" }],
  ] as const)(
    "keeps the alias from %s (%s) through preview, apply, move and repeat",
    async (parent, target, options) => {
      const workspace = makeTemp();
      const dir = writeProject(join(workspace, "app"));
      const fromPackage = parent === "@acme/options";
      if (fromPackage)
        write(
          dir,
          `node_modules/${parent}/package.json`,
          JSON.stringify({ name: parent, version: "1.0.0" }),
        );
      write(
        dir,
        fromPackage ? `node_modules/${parent}/tsconfig.json` : parent,
        JSON.stringify({
          compilerOptions: { ...options, paths: { "rates/*": [target] } },
        }),
      );
      if (parent !== "tsconfig.json")
        write(
          dir,
          "tsconfig.json",
          JSON.stringify({ extends: fromPackage ? parent : "./" + parent }),
        );
      write(
        dir,
        "indexes/index.ts",
        'import "rates/prices"; import "rates/labels?raw";',
      );
      write(dir, "data/prices.ts", "export const prices = [1];");
      write(dir, "data/labels.ts", "Raw data");
      const before = tree(dir);
      await migrate(VERSION, dir, { skipInstall: true, dryRun: true });
      expect(tree(dir)).toEqual(before);
      await migrate(VERSION, dir, { skipInstall: true });
      const applied = tree(dir);
      const moved = join(workspace, "moved app");
      fs.renameSync(dir, moved);
      await migrate(VERSION, moved, { skipInstall: true });
      expect(tree(moved)).toEqual(applied);
    },
  );

  it("treats a package import of a linked dependency like a bare import", async () => {
    const workspace = makeTemp();
    const app = writeProject(
      join(workspace, "app"),
      {},
      { imports: { "#date": "luxon" } },
    );
    const lib = join(workspace, "lib");
    write(
      lib,
      "package.json",
      JSON.stringify({
        name: "luxon",
        version: "3.0.0",
        type: "module",
        exports: "./index.js",
      }),
    );
    write(lib, "index.js", 'throw new Error("not evaluated");');
    write(app, "indexes/index.ts", 'import "#date";');
    mkdirSync(join(app, "node_modules"));
    symlinkSync(lib, join(app, "node_modules/luxon"), "junction");
    const before = tree(workspace);
    await migrate(VERSION, app, { skipInstall: true, dryRun: true });
    expect(tree(workspace)).toEqual(before);
  });

  it("resolves local values separately from declarations and uninstalled packages", async () => {
    const dir = writeProject(makeTemp());
    write(
      dir,
      "indexes/index.ts",
      [
        'import "./prices.js";',
        'import "./settings.json";',
        'import "./notes.txt?raw";',
        'import "luxon";',
        'import type { Tax } from "./optional.js";',
        'export type { Rate } from "./optional.js";',
        'export const load = () => import("./optional.js");',
      ].join("\n"),
    );
    write(dir, "indexes/settings.json", "{}");
    write(dir, "indexes/notes.txt", "preview");
    write(dir, "indexes/prices.d.ts", "export declare const price: number;");
    await expect(
      migrate(VERSION, dir, { skipInstall: true, dryRun: true }),
    ).rejects.toThrow(/PH-CONFIG-SOURCE-INVALID[\s\S]+prices\.js/);
    write(dir, "indexes/prices.js", "export const price=1;");
    const before = tree(dir);
    await migrate(VERSION, dir, { skipInstall: true, dryRun: true });
    expect(tree(dir)).toEqual(before);
  });

  it.each(["document-models/task", "indexes"])(
    "reports a syntax error in an imported %s file during preview and apply",
    async (owner) => {
      const dir = writeProject(makeTemp());
      write(dir, owner + "/index.ts", 'export * from "./parts.js";');
      write(
        dir,
        owner + "/parts.ts",
        'throw Error("never run");\nexport const missing=;',
      );
      const before = tree(dir);
      for (const dryRun of [true, false]) {
        await expect(
          migrate(VERSION, dir, { skipInstall: true, dryRun }),
        ).rejects.toThrow(
          /PH-CONFIG-SOURCE-INVALID[\s\S]+parts\.ts[\s\S]+TS\d+[\s\S]+line 2/,
        );
        expect(tree(dir)).toEqual(before);
      }
    },
  );

  it.each(["document-models/task/index.ts", "indexes/parts.ts"])(
    "refuses a busy %s before any preview or apply writes",
    async (file) => {
      const dir = writeProject(makeTemp());
      write(dir, "document-models/task/index.ts", "export {};");
      write(dir, "indexes/index.ts", 'export * from "./parts.js";');
      write(dir, "indexes/parts.ts", "export {};");
      const before = tree(dir);
      const locked = realpathSync.native(join(dir, file));
      for (const dryRun of [true, false]) {
        const read = fs.readFileSync;
        const busy = vi
          .spyOn(fs, "readFileSync")
          .mockImplementation((name, ...args) => {
            if (typeof name === "string" && resolve(name) === locked)
              throw Object.assign(new Error("EBUSY: resource busy or locked"), {
                code: "EBUSY",
              });
            return read(name, ...args);
          });
        try {
          await expect(
            migrate(VERSION, dir, { skipInstall: true, dryRun }),
          ).rejects.toThrow(/PH-CONFIG-SOURCE-INVALID[\s\S]*Wait[\s\S]*retry/);
        } finally {
          busy.mockRestore();
        }
        expect(tree(dir)).toEqual(before);
      }
      await migrate(VERSION, dir, { skipInstall: true, dryRun: true });
      expect(tree(dir)).toEqual(before);
    },
  );

  it("reports ambiguous package index entries before importing them or writing", async () => {
    const dir = writeProject(makeTemp());
    write(dir, "indexes/index.ts", 'throw new Error("unexpected import");\n');
    write(dir, "indexes/index.mjs", "export {};\n");
    const before = tree(dir);
    for (const dryRun of [true, false]) {
      await expect(
        migrate(VERSION, dir, { skipInstall: true, dryRun }),
      ).rejects.toThrow(/PH-DM-INDEX-EXPORT.*Ambiguous index entry/);
      expect(tree(dir)).toEqual(before);
    }
  });

  it("permits a package index entry linked to a file in the project without importing it during preview", async () => {
    const dir = writeProject(makeTemp());
    write(
      dir,
      "src/lookup/index.ts",
      'throw new Error("unexpected import");\n',
    );
    symlinkSync(join(dir, "src/lookup"), join(dir, "indexes"), "junction");
    const before = tree(dir);
    await migrate(VERSION, dir, { skipInstall: true, dryRun: true });
    expect(tree(dir)).toEqual(before);
  });

  it.for([
    ["directory", "document-models"],
    ["directory", "src/models"],
    ["entry", "document-models"],
    ["entry", "src/models"],
  ])(
    "rejects an external model %s in %s before installing or writing",
    async ([kind, models], { skip }) => {
      const dir = writeProject(
        makeTemp(),
        models === "document-models"
          ? {}
          : { documentModelsDir: "./" + models },
      );
      const other = makeTemp();
      write(other, "index.ts", "export const value = 1;\n");
      const link = join(dir, models, "task");
      mkdirSync(dirname(link), { recursive: true });
      if (kind === "directory") symlinkSync(other, link, "junction");
      else {
        mkdirSync(link);
        linkProjectFile(join(other, "index.ts"), join(link, "index.ts"), skip);
      }
      const before = tree(dir);
      const outside = tree(other);
      for (const dryRun of [true, false]) {
        await expect(
          migrate(VERSION, dir, { skipInstall: true, dryRun }),
        ).rejects.toThrow("PH-CONFIG-SOURCE-OUTSIDE-PACKAGE");
        expect(tree(dir)).toEqual(before);
        expect(tree(other)).toEqual(outside);
      }
    },
  );

  it.each([
    "subgraphs",
    "editors",
    "processors",
    "hosts",
    "hosts/connect",
    "docker",
    ".github",
    ".github/workflows",
  ])(
    "stops before any writes for a linked %s with missing outputs",
    async (path) => {
      const dir = writeProject(makeTemp());
      const other = makeTemp();
      const link = join(dir, path);
      mkdirSync(dirname(link), { recursive: true });
      const target = join(other, "target");
      mkdirSync(target);
      symlinkSync(target, link, "junction");
      const linkedTo = readlinkSync(link);
      for (const dangling of [true, false]) {
        if (dangling) rmSync(target, { recursive: true });
        else write(target, "keep.txt", "authored\n");
        const before = tree(dir);
        const outside = tree(other);
        for (const dryRun of [false, true]) {
          await expect(
            migrate(VERSION, dir, { skipInstall: true, dryRun }),
          ).rejects.toThrow(`${path} is a symbolic link`);
          expect(tree(dir)).toEqual(before);
          expect(tree(other)).toEqual(outside);
          expect(existsSync(target)).toBe(!dangling);
          expect(readlinkSync(link)).toBe(linkedTo);
        }
      }
    },
  );

  it("stops before any writes when a linked processor scaffold needs an update", async () => {
    const dir = writeProject(makeTemp());
    write(dir, ".eslintrc.json", "{}\n");
    const other = makeTemp();
    await writeGeneratedProcessorsFiles(other);
    write(
      other,
      "processors/factory.ts",
      "export const processorFactory = null;\n",
    );
    const link = join(dir, "processors");
    symlinkSync(join(other, "processors"), link, "junction");
    const linkedTo = readlinkSync(link);
    const before = tree(dir);
    const outside = tree(other);
    for (const dryRun of [true, false]) {
      await expect(
        migrate(VERSION, dir, { skipInstall: true, dryRun }),
      ).rejects.toThrow("processors is a symbolic link");
      expect(tree(dir)).toEqual(before);
      expect(tree(other)).toEqual(outside);
      expect(readlinkSync(link)).toBe(linkedTo);
    }
  });

  const unregistered = {
    "subgraphs/index.ts": "export const own = 2;\n",
    "subgraphs/stats/index.ts":
      'import { BaseSubgraph } from "@powerhousedao/reactor-api"; export class Stats extends BaseSubgraph { name = "stats"; }\n',
    "editors/index.ts": "export const own = 3;\n",
    "editors/editors.ts": "export const editors = [];\n",
    "editors/lab/module.ts":
      'export const Lab: EditorModule = { documentTypes: ["powerhouse/document-drive"], config: { name: "Lab", id: "lab" } };\n',
    "processors/tally/processor.ts": "export class TallyProcessor {}\n",
    "processors/tally/factory.ts":
      "export const tallyFactoryBuilder = () => async () => [];\n",
    "processors/tally/index.ts": 'export * from "./factory.js";\n',
  };

  async function expectUnchangedOnRerun(dir: string, other: string) {
    const migrated = tree(dir);
    const outside = tree(other);
    for (const dryRun of [true, false]) {
      const result = await migrate(VERSION, dir, { skipInstall: true, dryRun });
      expect(result.changes).toEqual([]);
      expect(tree(dir)).toEqual(migrated);
      expect(tree(other)).toEqual(outside);
    }
  }

  it("leaves linked authored files alone on migration and rerun", async ({
    onTestFinished,
  }) => {
    const warnings = vi.spyOn(console, "warn");
    onTestFinished(() => {
      warnings.mockRestore();
    });
    const dir = writeProject(makeTemp());
    const other = makeTemp();
    const authored = {
      ...unregistered,
      "reactor/index.ts": "export const own = 1;\n",
      "hosts/lab/host.js": "export default {};\n",
      "hosts/connect/style.css": "body { color: orange; }\n",
      "docker/connect-entrypoint.sh": "echo connect\n",
      "docker/switchboard-entrypoint.sh": "echo switchboard\n",
      "docker/nginx.conf": "# custom nginx\n",
      ".github/workflows/sync-and-publish.yml": "name: Custom\n",
    };
    for (const [path, text] of Object.entries(authored))
      write(other, path, text);
    // The static processor scaffold is current. Only registration would
    // change the factory builders, after the scaffold's write checks.
    await writeGeneratedProcessorsFiles(other);
    const outside = tree(other);
    const links = readdirSync(other).map((name) => {
      const path = join(dir, name);
      symlinkSync(join(other, name), path, "junction");
      return { path, target: readlinkSync(path) };
    });
    const manifest = {
      name: "@acme/ledger",
      subgraphs: [{ id: "owned", name: "Kept subgraph" }],
      apps: [{ id: "owned", name: "Kept app" }],
      editors: [{ id: "owned", name: "Kept editor" }],
      processors: [{ id: "owned", name: "Kept processor" }],
    };
    write(dir, "powerhouse.manifest.json", JSON.stringify(manifest));
    const before = tree(dir);
    const preview = await migrate(VERSION, dir, {
      skipInstall: true,
      dryRun: true,
    });
    expect(preview.changes.map(({ path }) => path)).toContain(
      join(dir, "package.json"),
    );
    expect(tree(dir)).toEqual(before);
    expect(tree(other)).toEqual(outside);

    await migrate(VERSION, dir, { skipInstall: true });
    expect(tree(other)).toEqual(outside);
    for (const name of ["editors", "processors", "subgraphs"]) {
      expect(
        warnings.mock.calls.filter(([message]) =>
          String(message).includes(`Skipping registration for ${name} `),
        ),
      ).toHaveLength(2);
    }
    expect(read(dir, "package.json")).not.toBe(before["package.json"]);
    expect(readJson(dir, "powerhouse.manifest.json")).toMatchObject(manifest);
    await expectUnchangedOnRerun(dir, other);
    for (const { path, target } of links)
      expect(readlinkSync(path)).toBe(target);
  });

  it("preserves a linked editor module and registers unrelated local subgraphs", async () => {
    const dir = writeProject(makeTemp());
    const other = makeTemp();
    write(other, "module.ts", unregistered["editors/lab/module.ts"]);
    write(dir, "editors/index.ts", unregistered["editors/index.ts"]);
    write(
      dir,
      "subgraphs/stats/index.ts",
      unregistered["subgraphs/stats/index.ts"],
    );
    symlinkSync(other, join(dir, "editors/lab"), "junction");
    const outside = tree(other);

    await migrate(VERSION, dir, { skipInstall: true });
    expect(tree(other)).toEqual(outside);
    expect(read(dir, "editors/index.ts")).toBe(
      unregistered["editors/index.ts"],
    );
    expect(read(dir, "subgraphs/index.ts")).toContain("export * as Stats");
    await expectUnchangedOnRerun(dir, other);
  });

  it("preflights the shared manifest before a migration changes anything", async ({
    skip,
  }) => {
    const dir = writeProject(makeTemp());
    const other = makeTemp();
    const file = "powerhouse.manifest.json";
    write(other, file, '{"name":"@acme/ledger"}\n');
    linkProjectFile(join(other, file), join(dir, file), skip);
    const before = tree(dir);
    const outside = tree(other);
    for (const dryRun of [true, false]) {
      await expect(
        migrate(VERSION, dir, { skipInstall: true, dryRun }),
      ).rejects.toThrow("powerhouse.manifest.json is a symbolic link");
      expect(tree(dir)).toEqual(before);
      expect(tree(other)).toEqual(outside);
    }
  });

  it("registers the same modules in ordinary folders alongside a linked authored entry", async () => {
    const dir = writeProject(makeTemp());
    const other = makeTemp();
    write(other, "index.ts", "export const own = 1;\n");
    symlinkSync(other, join(dir, "reactor"), "junction");
    for (const [path, text] of Object.entries(unregistered))
      write(dir, path, text);
    write(dir, "processors/connect.ts", "export const own = 4;\n");

    await migrate(VERSION, dir, { skipInstall: true });
    expect(read(dir, "subgraphs/index.ts")).toContain(
      'export * as Stats from "./stats/index.js"',
    );
    expect(read(dir, "editors/index.ts")).toContain(
      'export { Lab } from "./lab/module.js"',
    );
    expect(read(dir, "editors/editors.ts")).toContain("Lab");
    expect(read(dir, "processors/switchboard.ts")).toContain(
      "tallyFactoryBuilder",
    );
    expect(read(dir, "processors/connect.ts")).toBe("export const own = 4;\n");
    expect(readJson(dir, "powerhouse.manifest.json")).toMatchObject({
      subgraphs: [{ id: "stats" }],
      apps: [{ id: "lab" }],
      processors: [{ id: "tally" }],
    });
    expect(read(other, "index.ts")).toBe("export const own = 1;\n");
    await expectUnchangedOnRerun(dir, other);
  });
});

describe("ph migrate on the project index.ts", () => {
  it.for(["missing", "generated"] as const)(
    "preflights a linked reactor directory with a %s entry before changing any project files",
    async (state) => {
      const dir = writeProject(makeTemp());
      const other = makeTemp();
      if (state === "generated")
        write(
          other,
          "index.ts",
          "/** This file is auto-generated and updated by codegen */\nexport const keep=1;\n",
        );
      symlinkSync(other, join(dir, "reactor"), "junction");
      const before = tree(dir);
      const outside = tree(other);
      for (const dryRun of [true, false]) {
        await expect(
          migrate(VERSION, dir, { skipInstall: true, dryRun }),
        ).rejects.toThrow("reactor is a symbolic link");
        expect(tree(dir)).toEqual(before);
        expect(tree(other)).toEqual(outside);
      }
    },
  );

  it("preflights a generated main entry before migrating package versions", async ({
    skip,
  }) => {
    const dir = writeProject(makeTemp());
    const other = makeTemp();
    write(
      other,
      "app.tsx",
      "/** This file is auto-generated and updated by codegen */\nexport const keep=2;\n",
    );
    linkProjectFile(join(other, "app.tsx"), join(dir, "main.tsx"), skip);
    const before = tree(dir);
    const outside = tree(other);
    await expect(migrate(VERSION, dir, { skipInstall: true })).rejects.toThrow(
      "main.tsx is a symbolic link",
    );
    expect(tree(dir)).toEqual(before);
    expect(tree(other)).toEqual(outside);
  });

  it("exports the aiTools of ai/tools.ts", async () => {
    const dir = writeProject(makeTemp());
    write(dir, "ai/tools.ts", "export const aiTools = [] as const;\n");

    await migrate(VERSION, dir, { skipInstall: true });

    expect(read(dir, "index.ts")).toContain(
      'export { aiTools } from "./ai/tools.js";',
    );
  });
});

describe("ph migrate on a project without hosts/", { timeout: 60_000 }, () => {
  it("adds hosts/ without workflows for a sparse config, and every host loads", async () => {
    const dir = writeProject(makeTemp());

    await migrate(VERSION, dir, { skipInstall: true });

    expect(switchboardPlugins(dir)).toEqual([MCP, ATTACHMENTS, PRIVACY]);
    for (const host of ["dev", "desktop", "cli"]) {
      expect(read(dir, `hosts/${host}/host.js`), host).not.toContain(
        CONNECT_WORKFLOWS,
      );
    }
    // The scope is not part of the names the hosts show.
    expect(read(dir, "hosts/connect/host.js")).toContain(
      'name: "ledger-connect"',
    );
    // The loader rejects any undefined value: a key the sparse config does
    // not set must be left out, not projected as undefined.
    for (const name of HOSTS) {
      const { host } = await loadHost(dir, name);
      expect(JSON.parse(JSON.stringify(host)), name).toEqual(host);
    }
    const switchboard = (await loadHost(dir, "switchboard")).host as {
      runner: { plugins: unknown[] };
    };
    expect(switchboard.runner.plugins).toEqual([MCP, ATTACHMENTS, PRIVACY]);
  });

  it("adds hosts/ with workflows on both sides when the config enables them", async () => {
    const dir = writeProject(makeTemp(), {
      workflows: { enabled: true },
      studio: { port: 3100 },
      connect: { drives: { allowAddDrive: false } },
    });

    await migrate(VERSION, dir, { skipInstall: true });

    expect(switchboardPlugins(dir)).toEqual([
      MCP,
      ATTACHMENTS,
      PRIVACY,
      WORKFLOWS,
    ]);
    for (const host of ["dev", "desktop", "cli"]) {
      expect(read(dir, `hosts/${host}/host.js`), host).toContain(
        CONNECT_WORKFLOWS,
      );
    }
    for (const name of HOSTS) await loadHost(dir, name);
    const connect = (await loadHost(dir, "connect")).host as {
      runner: { port: number; plugins: { config: unknown }[] };
    };
    expect(connect.runner.port).toBe(3100);
    expect(connect.runner.plugins[0].config).toEqual({ allowAddDrive: false });
  });

  it("merges package.json: the project's entries stay, the managed ones are set", async () => {
    const dir = writeProject(makeTemp());

    await migrate(VERSION, dir, { skipInstall: true });

    const pkg = readJson(dir, "package.json") as {
      exports: Record<string, unknown>;
      scripts: Record<string, string>;
      dependencies: Record<string, string>;
      devDependencies: Record<string, string>;
      peerDependencies: Record<string, string>;
    };
    expect(pkg.exports).toEqual({
      "./tools": "./dist/tools.js",
      ...packageJsonExports,
    });
    // `tsc` held a scaffold value, so it is updated; `lint` is the project's.
    expect(pkg.scripts.tsc).toBe(
      "ph-cli generate connect-routes && tsc && tsc -p hosts",
    );
    expect(pkg.scripts.lint).toBe("oxlint --deny-warnings");
    expect(pkg.scripts.deploy).toBe("node scripts/deploy.mjs");
    expect(pkg.scripts.dev).toBe("ph-cli run dev");
    expect(pkg.dependencies).toEqual({ luxon: "^3.0.0" });
    expect(pkg.devDependencies["left-pad"]).toBe("1.3.0");
    expect(pkg.devDependencies["@powerhousedao/ph-cli"]).toBe(VERSION);
    expect(pkg.peerDependencies["document-model"]).toBe(VERSION);
  });

  it("adds nothing of Vetra: no hosts/vetra, no script, no dependency", async () => {
    const dir = writeProject(makeTemp());

    await migrate(VERSION, dir, { skipInstall: true });

    expect(existsSync(join(dir, "hosts/vetra"))).toBe(false);
    const pkg = readJson(dir, "package.json") as {
      scripts: Record<string, string>;
      devDependencies: Record<string, string>;
      peerDependencies: Record<string, string>;
    };
    expect(pkg.scripts).not.toHaveProperty("vetra");
    for (const name of [
      "@powerhousedao/vetra-studio",
      "@powerhousedao/vetra",
    ]) {
      expect(pkg.devDependencies).not.toHaveProperty(name);
      expect(pkg.peerDependencies).not.toHaveProperty(name);
    }
  });

  it("leaves a formatted project formatted", async () => {
    const dir = writeProject(makeTemp(), {}, { resolutions: { zod: "4.1.0" } });
    write(dir, ".oxfmtrc.json", '{ "printWidth": 80 }\n');
    const bin = join(
      dirname(createRequire(import.meta.url).resolve("oxfmt/package.json")),
      "bin/oxfmt",
    );
    const oxfmt = (...args: string[]) => {
      const { stdout, stderr } = spawnSync(process.execPath, [bin, ...args], {
        cwd: dir,
        encoding: "utf8",
      });
      return stdout + stderr;
    };
    oxfmt();

    await migrate(VERSION, dir, { skipInstall: true });

    expect(oxfmt("--check")).toContain(
      "All matched files use the correct format",
    );
  });
});

describe("ph migrate on a project with hosts/", { timeout: 60_000 }, () => {
  it("leaves the project's hosts as they are and adds no host", async () => {
    const dir = writeProject(makeTemp(), { workflows: { enabled: true } });
    const own = "// the project's own host\nexport default {};\n";
    write(dir, "hosts/lab/host.js", own);
    const before = tree(join(dir, "hosts"));

    await migrate(VERSION, dir, { skipInstall: true });

    // The theme migration's stylesheet is the one file added.
    const { "connect/style.css": _theme, ...after } = tree(join(dir, "hosts"));
    expect(after).toEqual(before);
    expect(existsSync(join(dir, "agents"))).toBe(false);
    expect(readJson(dir, "package.json").scripts).toHaveProperty(
      "tsc",
      "ph-cli generate connect-routes && tsc",
    );
  });

  it("keeps a hosts/vetra project on that host: its script and plugins, no hosts/dev", async () => {
    const dir = writeProject(
      makeTemp(),
      {},
      {
        scripts: { vetra: "ph-cli vetra" },
        devDependencies: { "@powerhousedao/vetra-studio": "6.2.3-dev.1" },
      },
    );
    const own = "// the project's vetra host\nexport default {};\n";
    write(dir, "hosts/vetra/host.js", own);

    await migrate(VERSION, dir, { skipInstall: true });

    expect(read(dir, "hosts/vetra/host.js")).toBe(own);
    expect(existsSync(join(dir, "hosts/dev"))).toBe(false);
    const pkg = readJson(dir, "package.json") as {
      scripts: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    expect(pkg.scripts.vetra).toBe("ph-cli run vetra");
    expect(pkg.scripts).not.toHaveProperty("dev");
    expect(pkg.devDependencies["@powerhousedao/vetra-studio"]).toBe(VERSION);
  });

  it("does not add the Vetra Studio plugins to a project without hosts/vetra", async () => {
    const dir = writeProject(makeTemp());
    write(dir, "hosts/lab/host.js", "export default {};\n");

    await migrate(VERSION, dir, { skipInstall: true });

    const pkg = readJson(dir, "package.json") as {
      scripts: Record<string, string>;
      devDependencies: Record<string, string>;
    };
    expect(pkg.devDependencies).not.toHaveProperty(
      "@powerhousedao/vetra-studio",
    );
    expect(pkg.scripts).not.toHaveProperty("vetra");
    expect(pkg.scripts).not.toHaveProperty("dev");
  });
});

describe("ph migrate --dry-run", { timeout: 90_000 }, () => {
  it("writes nothing and returns the diff of a real run", async () => {
    const dir = writeProject(makeTemp());
    write(dir, ".eslintrc.json", "{}\n");
    const before = tree(dir);

    const result = await migrate(VERSION, dir, {
      skipInstall: true,
      dryRun: true,
    });

    expect(tree(dir)).toEqual(before);
    const changes = new Map(
      result.changes.map((change) => [
        relative(dir, change.path).replaceAll("\\", "/"),
        change,
      ]),
    );
    // Changed, with the file on disk as `before`.
    const pkg = changes.get("package.json");
    expect(pkg?.before).toBe(before["package.json"]);
    expect(JSON.parse(pkg?.after ?? "{}")).toMatchObject({
      scripts: {
        tsc: "ph-cli generate connect-routes && tsc && tsc -p hosts",
        lint: "oxlint --deny-warnings",
      },
      dependencies: { luxon: "^3.0.0" },
    });
    // Added.
    const switchboard = changes.get("hosts/switchboard/host.js");
    expect(switchboard?.before).toBeUndefined();
    expect(switchboard?.after).toContain(PRIVACY);
    expect(switchboard?.after).not.toContain(WORKFLOWS);
    // Deleted.
    expect(changes.get(".eslintrc.json")).toMatchObject({
      before: "{}\n",
      after: undefined,
    });
    // The steps it cannot preview are named, the install not: it was skipped.
    expect(result.notRun).toEqual([
      expect.stringContaining("Run ph model check"),
    ]);
  });

  it("is empty after a real run", async () => {
    const dir = writeProject(makeTemp(), { workflows: { enabled: true } });
    write(dir, ".eslintrc.json", "{}\n");

    const real = await migrate(VERSION, dir, { skipInstall: true });
    expect(real.changes).toEqual([]);
    const migrated = tree(dir);

    const again = await migrate(VERSION, dir, {
      skipInstall: true,
      dryRun: true,
    });
    expect(again.changes.map((change) => relative(dir, change.path))).toEqual(
      [],
    );
    expect(tree(dir)).toEqual(migrated);
  });
});

describe("ph migrate in a package of a monorepo", { timeout: 60_000 }, () => {
  // Shaped like pfnuer: the project is apps/connect of a pnpm workspace with
  // nx; the lock file and node_modules are the workspace root's.
  function makeMonorepo() {
    const root = makeTemp();
    write(
      root,
      "package.json",
      `${JSON.stringify({ name: "acme", private: true, packageManager: "pnpm@10.20.0" }, null, 2)}\n`,
    );
    write(root, "pnpm-workspace.yaml", 'packages:\n  - "apps/*"\n');
    write(root, "pnpm-lock.yaml", "lockfileVersion: '9.0'\n");
    write(root, "nx.json", "{}\n");
    write(root, "tsconfig.json", "{}\n");
    write(root, "apps/api/package.json", '{ "name": "@acme/api" }\n');
    const project = writeProject(join(root, "apps/connect"));
    return { root, project };
  }

  const outside = (root: string) =>
    Object.fromEntries(
      Object.entries(tree(root)).filter(
        ([path]) => !path.startsWith("apps/connect/"),
      ),
    );

  it("reports a broken parent tsconfig without generating into the workspace", async () => {
    const { root, project } = makeMonorepo();
    rmSync(join(project, "tsconfig.json"));
    write(root, "tsconfig.json", '{"compilerOptions":');
    const before = tree(root);
    const problem =
      "Cannot parse the parent tsconfig.json at ../../tsconfig.json (TS1109, line 1).";
    for (const dryRun of [true, false]) {
      await expect(
        migrate(VERSION, project, { skipInstall: true, dryRun }),
      ).rejects.toThrow(problem);
      expect(tree(root)).toEqual(before);
    }
    await expect(regenerateDocumentModelBarrels(project)).rejects.toThrow(
      problem,
    );
    expect(tree(root)).toEqual(before);

    write(root, "tsconfig.json", "{}");
    const repaired = tree(root);
    await expect(regenerateDocumentModelBarrels(project)).rejects.toThrow(
      /connect[\\/]tsconfig\.json/,
    );
    expect(tree(root)).toEqual(repaired);
  });

  it("writes nothing outside the project folder", async () => {
    const { root, project } = makeMonorepo();
    const before = outside(root);

    await migrate(VERSION, project, { skipInstall: true });

    expect(outside(root)).toEqual(before);
    expect(existsSync(join(project, "hosts/switchboard/host.js"))).toBe(true);
    expect(readJson(project, "package.json").dependencies).toEqual({
      luxon: "^3.0.0",
    });
  });

  it("names no file outside the project folder in a dry run", async () => {
    const { root, project } = makeMonorepo();
    const before = tree(root);

    const { changes } = await migrate(VERSION, project, {
      skipInstall: true,
      dryRun: true,
    });

    expect(tree(root)).toEqual(before);
    expect(changes.length).toBeGreaterThan(0);
    for (const { path } of changes) {
      expect(relative(project, path).startsWith(".."), path).toBe(false);
    }
  });
});
