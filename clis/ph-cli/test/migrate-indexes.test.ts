import {
  parseIndexMigrationReport,
  indexMigrationSchemaV1,
} from "document-model/tooling";
import { Ajv2020 } from "ajv/dist/2020.js";
import { spawnSync } from "node:child_process";
import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { afterEach, describe, expect, it } from "vitest";
import {
  migrateSubgraphs,
  type MigrateSubgraphsOptions,
} from "../src/services/migrate-subgraphs.js";
import {
  candidate,
  entry,
  example,
  fixturePath,
  fixtures,
  from,
  lists,
  listsProject,
  mail,
  mapping,
  mappingPath,
  model,
  multipleSubgraphs,
  operation,
} from "./migrate-indexes-project.js";
import {
  linkProjectFile,
  snapshot,
  TWIN_FILES,
  writeProject,
} from "./migrate-subgraphs-project.js";

let root: string;
afterEach(() => {
  if (root) rmSync(root, { recursive: true, force: true });
});

async function migrate(options: Partial<MigrateSubgraphsOptions> = {}) {
  const chunks: string[] = [];
  const code = await migrateSubgraphs({
    projectDir: root,
    dirs: [],
    dryRun: true,
    json: true,
    ...options,
    out: (text) => chunks.push(text),
  });
  expect(chunks).toHaveLength(1);
  expect(chunks[0].trim().split("\n")).toHaveLength(1);
  const result = parseIndexMigrationReport(JSON.parse(chunks[0]));
  expect(code).toEqual(
    result.status === "blocked" ? 1 : result.status === "failed" ? 2 : 0,
  );
  expect(chunks[0]).not.toContain(root);
  return result;
}

const reviewed = { indexMappings: "./" + mappingPath };
const diagnostics = (report: Awaited<ReturnType<typeof migrate>>) =>
  JSON.stringify(report.diagnostics);

function cliWithEnv(env: NodeJS.ProcessEnv, ...args: string[]) {
  const tsx = pathToFileURL(
    createRequire(import.meta.url).resolve("tsx/esm"),
  ).href;
  const cli = join(import.meta.dirname, "../src/cli.ts");
  const result = spawnSync(process.execPath, ["--import", tsx, cli, ...args], {
    cwd: root,
    env: { ...process.env, PH_NO_TELEMETRY: "1", ...env },
    encoding: "utf8",
    timeout: 330_000,
  });
  expect(result.error, result.stderr).toBeUndefined();
  return result;
}

function invoke(...args: string[]) {
  return cliWithEnv({}, ...args);
}

function runCli(
  options: Partial<MigrateSubgraphsOptions>,
  env: NodeJS.ProcessEnv = {},
) {
  const result = cliWithEnv(
    env,
    "migrate",
    ...(options.dirs?.length
      ? options.dirs.flatMap((dir) => ["--subgraph", dir])
      : ["--subgraphs"]),
    ...(options.dryRun === false ? [] : ["--dry-run"]),
    "--json",
    ...(options.indexMappings
      ? ["--index-mappings", options.indexMappings]
      : []),
    ...(options.expectPlan ? ["--expect-plan", options.expectPlan] : []),
  );
  expect(result.stdout.trim().split("\n"), result.stderr).toHaveLength(1);
  expect(result.stdout, result.stderr).toContain("powerhouse.index-migration");
  const report = parseIndexMigrationReport(JSON.parse(result.stdout));
  expect(result.status, result.stderr).toBe(
    report.status === "blocked" ? 1 : report.status === "failed" ? 2 : 0,
  );
  expect(result.stdout).not.toContain(root);
  return report;
}

describe("index migration inventory", () => {
  it("reports a locked dependency before suggesting changes to the candidate", async () => {
    root = listsProject({
      [from]:
        'throw new Error("EBUSY: resource busy or locked, open dependency.ts");\n' +
        candidate,
    });
    const before = snapshot(root);
    const result = await migrate(reviewed);
    expect(result.status).toEqual("blocked");
    const busy = result.diagnostics.filter(({ message }) =>
      message.includes("EBUSY"),
    );
    expect(busy.length, diagnostics(result)).toBeGreaterThan(0);
    for (const diagnostic of busy)
      expect(diagnostic.repair).toMatch(/locked.*retry/i);
    expect(snapshot(root)).toEqual(before);
  });

  it("validates reports with a strict draft 2020-12 client and rejects empty column paths", async () => {
    const validate = new Ajv2020({ strict: true, allErrors: true }).compile(
      indexMigrationSchemaV1,
    );
    root = listsProject();
    const result = await migrate();
    expect(validate(result), JSON.stringify(validate.errors)).toBe(true);
    const field = result.fields[0];
    expect(
      validate({ ...result, fields: [{ ...field, columns: { id: [] } }] }),
    ).toBe(false);
    for (const constant of [false, "1", 1]) {
      expect(
        validate({
          ...result,
          fields: [{ ...field, binding: { public: true, constant } }],
        }),
      ).toBe(true);
    }
    expect(
      validate({
        ...result,
        fields: [{ ...field, binding: { public: true, constant: null } }],
      }),
    ).toBe(false);
  });
  it("reserves exit 2 for managed parser failures and disambiguates the model JSON flag before selectors", () => {
    root = writeProject({ "document-models/todo/index.ts": model });
    const before = snapshot(root);
    const bad = invoke("migrate", "--subgraphs", "--json", "--index-mappings");
    expect(bad.status, bad.stderr).toBe(2);
    expect(bad.stderr).toContain("index-mappings");
    expect(bad.stdout).toBe("");
    for (const extra of [
      ["--subgraph"],
      ["--expect-plan", "--dry-run"],
      ["--unknown-option"],
    ]) {
      const malformed = invoke("migrate", "--subgraphs", "--json", ...extra);
      expect(malformed.status, malformed.stderr).toBe(2);
      expect(malformed.stdout).toBe("");
    }
    const inspect = invoke("model", "inspect", "--json", "test/todo@2");
    expect(inspect.status, inspect.stderr).toBe(0);
    expect(JSON.parse(inspect.stdout)).toMatchObject({ status: "ok" });
    expect(snapshot(root)).toEqual(before);
  }, 120_000);
  it("reports Mail's effective column, structural gap and unproven public handler without importing source", async () => {
    root = writeProject({
      "subgraphs/mail/index.ts":
        mail + 'throw new Error("must never load the old package");',
      "subgraphs/index.ts": 'export { Mail } from "./mail/index.js";',
      "dist/subgraphs.js":
        'export const marker = Symbol.for("powerhouse.subgraph.index")',
      "dist/subgraphs.d.ts":
        'export type { IndexAccess } from "@powerhousedao/reactor-api";',
    });
    const before = snapshot(root);
    const report = await migrate();
    expect(report.status, diagnostics(report)).toEqual("blocked");
    expect(
      report.fields.map((field) => [field.coordinate, field.status]),
    ).toEqual([
      ["MailQueries.accounts", "needs-mapping"],
      ["MailQueries.messages", "needs-mapping"],
      ["MailQueries.version", "refused"],
    ]);
    expect(report.fields[0]).toMatchObject({
      declaredColumn: "document_id",
      column: "account_id",
      columns: { account_id: null },
      scope: { drive: "driveId" },
    });
    expect(report.fields[0].missingProof).toEqual(
      expect.arrayContaining(["structure", "source", "schema", "operations"]),
    );
    expect(report.inventory?.compiled).toEqual([
      "./dist/subgraphs.d.ts",
      "./dist/subgraphs.js",
    ]);
    expect(report.parity).toMatchObject({
      schema: "unverified",
      operations: "unverified",
    });
    expect(
      report.diagnostics.every(
        (item) =>
          item.code === "PH-INDEX-MIGRATION-REQUIRED" &&
          item.line > 0 &&
          item.field.startsWith("MailQueries.") &&
          item.repair.length > 0,
      ),
    ).toBe(true);
    const apply = await migrate({
      dryRun: false,
      expectPlan: report.planDigest,
    });
    expect(apply.status).toBe("blocked");
    expect(apply.planDigest).toEqual(report.planDigest);
    expect(snapshot(root)).toEqual(before);
  });

  it("recognizes an indirect import and inventories the previous tables, saved operations and workflows", async () => {
    root = listsProject({
      "subgraphs/forward.ts":
        'export {defineIndexSubgraph as legacy} from "@powerhousedao/reactor-api";',
      [entry]: lists
        .replace(
          'import { defineIndexSubgraph } from "@powerhousedao/reactor-api";',
          'import * as helper from "../forward.js";',
        )
        .replace("= defineIndexSubgraph(", "= helper.legacy("),
    });
    const report = await migrate();
    expect(report.status).toBe("blocked");
    expect(report.inventory).toMatchObject({
      operations: ["./client/lists.graphql"],
      workflows: ["./workflows/list.json"],
      tables: ["lists"],
    });
    expect(
      report.fields.find((item) => item.coordinate === "ListQueries.lists"),
    ).toMatchObject({
      status: "needs-mapping",
      columns: { document_id: null, title: null },
    });
  });

  it.each([
    ["dynamic SQL", 'db.selectFrom("lists")', "db.selectFrom(args.table)"],
    [
      "unchecked join",
      'db.selectFrom("lists")',
      'db.selectFrom("lists").innerJoin("x", "x.id", "lists.document_id")',
    ],
    ["unstable order", '.orderBy("document_id")', ""],
    ["lossy tie", '.orderBy("document_id")', '.orderBy("document_id", "desc")'],
    ["unbounded handler", ".limit(args.limit)", ""],
    [
      "unexplained collation",
      '.orderBy("title")',
      '.orderBy(sql.raw("title COLLATE C"))',
    ],
    ["wrong identity", 'column: "document_id"', 'column: "user_id"'],
  ])(
    "refuses %s before evaluating the candidate",
    async (_, beforeText, afterText) => {
      root = listsProject({
        [entry]: lists.replace(beforeText, afterText),
        [from]: 'throw new Error("candidate executed despite missing proof");',
      });
      const before = snapshot(root);
      const result = await migrate({ ...reviewed, dryRun: false });
      expect(result.status, diagnostics(result)).toBe("blocked");
      expect(result.fields[0].status).toBe("refused");
      expect(diagnostics(result)).not.toContain("candidate executed");
      expect(snapshot(root)).toEqual(before);
    },
  );

  it("requires one complete migration unit and leaves all members intact on an incomplete selection", async () => {
    root = listsProject({ "subgraphs/mail/index.ts": mail });
    const before = snapshot(root);
    const result = await migrate({ ...reviewed, dirs: ["lists"] });
    expect(result.status).toEqual("blocked");
    expect(result.diff).toContain("+++ b/" + entry);
    expect(
      result.fields.find((item) => item.coordinate === "MailQueries.accounts")
        ?.missingProof,
    ).toContain("selection");
    expect(
      (
        await migrate({
          ...reviewed,
          dirs: ["lists"],
          dryRun: false,
          expectPlan: result.planDigest,
        })
      ).status,
    ).toBe("blocked");
    expect(snapshot(root)).toEqual(before);
  });

  it("can migrate a selected ordinary class without loading an unrelated retired index", async () => {
    root = writeProject({
      ...TWIN_FILES,
      "subgraphs/mail/index.ts": mail + 'throw new Error("do not load Mail");',
      "subgraphs/index.ts": 'export { Mail } from "./mail/index.js";',
    });
    const before = snapshot(root);
    const preview = await migrate({ dirs: ["catalog"] });
    expect(preview.status, diagnostics(preview)).toBe("ready");
    expect(preview.parity).toBeNull();
    expect(preview.diff).toContain("subgraphs/catalog/index.ts");
    expect(preview.diff).not.toContain("subgraphs/mail/");
    expect(snapshot(root)).toEqual(before);
    const applied = await migrate({
      dirs: ["catalog"],
      dryRun: false,
      expectPlan: preview.planDigest,
    });
    expect(applied.status, diagnostics(applied)).toEqual("applied");
    const after = snapshot(root);
    expect(after["subgraphs/catalog/index.ts"]).toContain("extends Subgraph");
    expect(after["subgraphs/mail/index.ts"]).toEqual(
      before["subgraphs/mail/index.ts"],
    );
    expect(after["subgraphs/index.ts"]).toEqual(before["subgraphs/index.ts"]);
    expect((await migrate()).status).toBe("blocked");
    expect(snapshot(root)).toEqual(after);
  }, 120_000);

  it.each([
    ["collation", "locale", "order"],
    ["nulls", "first", "order"],
    ["identity", "row", "identity"],
    ["branch", "draft", "scope"],
    ["traversal", "unknown", "scope"],
  ])(
    "refuses an incompatible producer %s without loading the candidate",
    async (key, value, proof) => {
      const producers = {
        lists: { ...fixtures.producers.lists, [key]: value },
      };
      root = listsProject({
        [fixturePath]: JSON.stringify({ ...fixtures, producers }),
        [from]: 'throw new Error("not evaluated");',
      });
      const before = snapshot(root);
      const result = await migrate({ ...reviewed, dryRun: false });
      expect(result.status, diagnostics(result)).toBe("blocked");
      expect(result.fields[0].status).toBe("refused");
      expect(result.fields[0].missingProof).toContain(proof);
      expect(snapshot(root)).toEqual(before);
    },
  );

  it.each([
    ["missing caller", { policy: {} }],
    ["missing member", { documents: [] }],
    [
      "duplicate document",
      {
        documents: [
          ...fixtures.cases[0].sources.documents,
          fixtures.cases[0].sources.documents[0],
        ],
      },
    ],
    [
      "drive granted as document",
      { policy: { reader: { drives: [], documents: ["drive"] } } },
    ],
  ])(
    "rejects inconsistent synthetic source data with %s",
    async (_, changes) => {
      const first = fixtures.cases[0];
      const cases = [{ ...first, sources: { ...first.sources, ...changes } }];
      root = listsProject({
        [fixturePath]: JSON.stringify({ ...fixtures, cases }),
      });
      const before = snapshot(root);
      const result = await migrate({ ...reviewed, dryRun: false });
      expect(result.status, diagnostics(result)).toBe("failed");
      expect(snapshot(root)).toEqual(before);
    },
  );

  it("cannot put an opaque helper call in changes to bypass package-wide review", async () => {
    const source = "subgraphs/other/index.ts";
    root = listsProject({
      [source]:
        'import {defineIndexSubgraph as make} from "@powerhousedao/reactor-api"; export default make(getConfig());',
      "migration/other.ts": "export default {};",
      [mappingPath]: JSON.stringify({
        ...mapping,
        changes: [{ source, candidate: "migration/other.ts" }],
      }),
    });
    const before = snapshot(root);
    const result = await migrate({ ...reviewed, dryRun: false });
    expect(result.status, diagnostics(result)).toBe("blocked");
    expect(
      result.fields.find((field) => field.source === "./" + source),
    ).toMatchObject({ status: "refused", coordinate: "*" });
    expect(snapshot(root)).toEqual(before);
  });

  it("keeps unrelated exported types and re-exported class aliases in the proof", async () => {
    root = listsProject({
      [entry]: lists + "export type PublicResponse = { id:string };\n",
      "subgraphs/index.ts":
        'export { Lists, Lists as SavedLists, type PublicResponse } from "./lists/index.js";',
      "index.ts": 'export * from "./subgraphs/index.js";',
      "migration/barrel.ts": 'export { Lists } from "./lists/index.js";',
      [mappingPath]: JSON.stringify({
        ...mapping,
        changes: [
          { source: "subgraphs/index.ts", candidate: "migration/barrel.ts" },
        ],
      }),
    });
    const before = snapshot(root);
    const result = await migrate({ ...reviewed, dryRun: false });
    expect(result.status, diagnostics(result)).toBe("blocked");
    expect(diagnostics(result)).toContain("PublicResponse");
    expect(diagnostics(result)).toContain("SavedLists");
    expect(result.inventory?.exports).toContainEqual({
      source: "./index.ts",
      names: ["Lists", "PublicResponse", "SavedLists"],
    });
    expect(snapshot(root)).toEqual(before);
  });

  it("blocks defined plans with missing cases and records why a saved workflow is unverified", async () => {
    root = listsProject({
      [fixturePath]: JSON.stringify({ ...fixtures, cases: [] }),
    });
    const result = await migrate(reviewed);
    expect(result.status).toEqual("blocked");
    expect(result.fields[0].missingProof).toContain("operations");
    expect(diagnostics(result)).toContain("./workflows/list.json");
    expect(result.parity?.operations).toBe("unverified");
  });

  it("requires a previous-release case for a saved operation with a different name or workflow variables", async () => {
    root = listsProject({
      "client/renamed.gql": operation.replace("query Lists", "query Renamed"),
      "workflows/other.json": JSON.stringify({
        subgraph: "lists",
        query: operation,
        variables: { drive: "drive", first: 9 },
      }),
    });
    const result = await migrate(reviewed);
    expect(result.status).toBe("blocked");
    expect(diagnostics(result)).toContain("./client/renamed.gql");
    expect(diagnostics(result)).toContain("./workflows/other.json");
  });

  it("requires parity for anonymous and fragment-first saved TypeScript queries", async () => {
    root = listsProject({
      "client/short.ts":
        'export const request = `{todo{lists(driveId:"drive",limit:35){id}}}`;',
      "client/typed.ts":
        'export const doc = graphql(`{todo{lists(driveId:"drive"){title}}}`);',
      "client/fragment.ts":
        'export const query = `fragment IDs on Row { id } query Changed {todo{lists(driveId:"drive"){...IDs}}}`;',
      "client/unrelated.ts":
        'const x = "{todo:1}"; const query = "{other {id}}";',
    });
    const before = snapshot(root);
    const result = await migrate(reviewed);
    expect(result.status).toBe("blocked");
    expect(result.inventory?.operations).toEqual([
      "./client/fragment.ts",
      "./client/lists.graphql",
      "./client/short.ts",
      "./client/typed.ts",
    ]);
    for (const path of ["fragment", "short", "typed"])
      expect(diagnostics(result)).toContain("./client/" + path + ".ts");
    expect(snapshot(root)).toEqual(before);
  }, 30_000);

  it("requires exact workflow variables and blocks unresolved saved requests", async () => {
    root = listsProject({
      "workflows/missing.json": JSON.stringify({
        subgraph: "lists",
        query: operation,
      }),
      "workflows/changed.ts": `const query = ${JSON.stringify(operation)};
        ctx.reactor.query({subgraph: "lists", query, variables: {drive:"drive",first:42}});`,
      "workflows/unresolved.ts": `ctx.reactor.query({subgraph:"lists",query:queryFromRuntime(),variables:input});`,
      "client/dynamic.ts":
        "export const q = gql`query List { todo { lists { ${columns} } } }`;",
      "client/incomplete.graphql": "query Broken { todo {",
      "workflows/unrelated.json": JSON.stringify({
        subgraph: "unrelated",
        query: operation,
      }),
    });
    const before = snapshot(root);
    const result = await migrate({ ...reviewed, dryRun: false });
    expect(result.status, diagnostics(result)).toBe("blocked");
    for (const path of [
      "workflows/missing.json",
      "workflows/changed.ts",
      "workflows/unresolved.ts",
      "client/dynamic.ts",
      "client/incomplete.graphql",
    ])
      expect(diagnostics(result)).toContain(path);
    expect(diagnostics(result)).not.toContain("unrelated.json");
    expect(snapshot(root)).toEqual(before);
  });

  it("does not call a moved or edited replacement unchanged", async () => {
    root = listsProject({
      [entry]: candidate + "\nexport const changed=true;\n",
    });
    const before = snapshot(root);
    const result = await migrate({ ...reviewed, dryRun: false });
    expect(result.status, diagnostics(result)).toBe("blocked");
    expect(diagnostics(result)).toContain("reviewed replacement differs");
    expect(snapshot(root)).toEqual(before);
  });

  it("refuses a bundled retired marker with no corresponding source", async () => {
    root = writeProject({
      "dist/lib.js":
        'class Old { static [Symbol.for("powerhouse.subgraph.index")] = true }',
    });
    const result = await migrate();
    expect(result.status).toBe("blocked");
    expect(diagnostics(result)).toContain("package owner");
  });

  it.each([
    ["missing file", "migration/absent.json"],
    ["invalid JSON", "migration/not-json.json"],
    ["traversal", "../outside.json"],
    ["unknown version", "migration/v2.json"],
    ["duplicate target", "migration/duplicate.json"],
    ["candidate inside discovery", "migration/inside.json"],
  ])(
    "reports %s as a configuration failure without changes",
    async (_, indexMappings) => {
      root = listsProject({
        "migration/not-json.json": "{",
        "migration/v2.json": JSON.stringify({ ...mapping, formatVersion: 2 }),
        "migration/duplicate.json": JSON.stringify({
          ...mapping,
          subgraphs: [...mapping.subgraphs, ...mapping.subgraphs],
        }),
        "migration/inside.json": JSON.stringify({
          ...mapping,
          subgraphs: [{ ...mapping.subgraphs[0], candidate: "./" + entry }],
        }),
      });
      const before = snapshot(root);
      const result = await migrate({ indexMappings, dryRun: false });
      expect(result.status).toBe("failed");
      expect(result.diagnostics[0].code).toBe("PH-INDEX-MIGRATION-FAILED");
      expect(snapshot(root)).toEqual(before);
    },
  );

  it.for([
    ["subgraphs/legacy", ".ph/saved", "dir"],
    ["subgraphs/index.ts", ".ph/saved/index.ts", "file"],
    ["workflows/caller.ts", ".ph/saved/index.ts", "file"],
    ["dist", ".ph/saved", "dir"],
    ["build/legacy.js", ".ph/saved/index.ts", "file"],
  ] as const)(
    "cannot claim a complete inventory with linked input %s",
    async ([linked, target, kind], { skip }) => {
      root = writeProject({
        "subgraphs/.keep": "",
        "workflows/.keep": "",
        "build/.keep": "",
        ".ph/saved/index.ts": lists,
      });
      if (kind === "dir")
        symlinkSync(join(root, target), join(root, linked), "junction");
      else linkProjectFile(join(root, target), join(root, linked), skip);
      const before = snapshot(root);
      for (const dryRun of [true, false]) {
        const result = await migrate({ dryRun });
        expect(result.status).toBe("blocked");
        expect(result.diagnostics[0].source.specifier).toBe("./" + linked);
        expect(diagnostics(result)).toContain("symbolic link");
      }
      expect(snapshot(root)).toEqual(before);
    },
  );

  it("keeps ordinary migration independent of unrelated linked assets", async ({
    skip,
  }) => {
    root = writeProject({ ...TWIN_FILES, "notes.txt": "notes" });
    linkProjectFile(join(root, "notes.txt"), join(root, "readme.txt"), skip);
    const before = snapshot(root);
    const result = await migrate({ dirs: ["catalog"] });
    expect(result.status, diagnostics(result)).toBe("ready");
    expect(result.diff).toContain("subgraphs/catalog");
    expect(snapshot(root)).toEqual(before);
  }, 120_000);

  it("requires no credentials and reports unchanged only after a clean inventory", async () => {
    root = writeProject({
      "subgraphs/unrelated/index.ts":
        "const defineIndexSubgraph = () => 1; export const input = defineIndexSubgraph();",
    });
    const result = await migrate({ dryRun: false });
    expect(result).toMatchObject({
      status: "unchanged",
      parity: null,
      fields: [],
      diagnostics: [],
      diff: "",
    });
    expect(indexMigrationSchemaV1.title).toBe("powerhouse.index-migration v1");
    expect(() =>
      parseIndexMigrationReport({ ...result, requiredFeatures: ["new-input"] }),
    ).toThrow();
    expect(() =>
      parseIndexMigrationReport({ ...result, formatVersion: 2 }),
    ).toThrow();
    expect(() =>
      parseIndexMigrationReport({ ...result, extraOptionalField: 42 }),
    ).not.toThrow();
    expect(() =>
      parseIndexMigrationReport({ ...result, status: "ready" }),
    ).toThrow();
    expect(() =>
      parseIndexMigrationReport({ ...result, diff: "unexpected" }),
    ).toThrow();
  });
});

describe("staged Lists migration", () => {
  // Three cold CLI starts. Use the suite's fourfold Windows allowance.
  it(
    "retains other declared indexes and loads their compiled selector programs for replay",
    () => {
      const withSelector = model.replace(
        "byDriveTitle: index(",
        `
      byName: index.compute({
        key:[ph.String({required:true})],
        inputs:{name:doc.header.name},
        revision:1,
        select: ({name}) => [name],
      }),
      byDriveTitle: index(`,
      );
      root = listsProject({
        "document-models/todo/index.ts": withSelector,
        "tsconfig.json": JSON.stringify({
          compilerOptions: {
            module: "NodeNext",
            target: "ES2022",
            strict: true,
            skipLibCheck: true,
          },
        }),
      });
      const original = snapshot(root);
      const blocked = runCli(reviewed);
      expect(blocked.status, diagnostics(blocked)).toBe("blocked");
      const issue = blocked.diagnostics.find((diagnostic) =>
        diagnostic.message.startsWith("PH-DM-INDEX-EXPORT"),
      );
      expect(issue?.source.specifier).toBe("./document-models/index.ts");
      expect(issue?.repair).toContain("ph generate document-model --all");
      expect(snapshot(root)).toEqual(original);

      // Replace this fixture's handwritten re-export with Codegen's model entry.
      const barrel = join(root, "document-models/index.ts");
      rmSync(barrel);
      const generated = invoke("generate", "document-model", "--all");
      expect(generated.status, generated.stderr).toBe(0);
      expect(readFileSync(barrel, "utf8")).toContain("indexSelectorPrograms");

      const before = snapshot(root);
      const preview = runCli(reviewed);
      expect(preview.status, diagnostics(preview)).toBe("ready");
      expect(
        preview.comparison?.changes.some(
          (change) => change.id.at(-1) === "byName",
        ),
      ).toBe(true);
      expect(preview.parity?.operations).toBe("passed");
      expect(snapshot(root)).toEqual(before);
    },
    process.platform === "win32" ? 480_000 : 120_000,
  );
  it("checks two bound subgraphs and their shared exports as a single reviewed unit", () => {
    root = multipleSubgraphs();
    const before = snapshot(root);
    const incomplete = runCli({ ...reviewed, dirs: ["lists"], dryRun: false });
    expect(incomplete.status, diagnostics(incomplete)).toBe("blocked");
    expect(incomplete.fields[0].missingProof).toContain("selection");
    expect(snapshot(root)).toEqual(before);
    const preview = runCli({ ...reviewed, dirs: ["lists", "archive"] });
    expect(preview.status, diagnostics(preview)).toBe("ready");
    expect(preview.fields.map((field) => field.coordinate)).toEqual([
      "ArchiveQueries.lists",
      "ListQueries.lists",
    ]);
    expect(preview.parity?.schemas).toHaveLength(2);
    expect(preview.parity?.cases).toHaveLength(6);
    expect(preview.inventory?.exports).toContainEqual({
      source: "./subgraphs/index.ts",
      names: ["Archive", "IndexQuery", "Lists"],
    });
    expect(snapshot(root)).toEqual(before);
    const mapped = {
      ...reviewed,
      dryRun: false,
      expectPlan: preview.planDigest,
    };
    const applied = runCli(mapped);
    expect(applied.status, diagnostics(applied)).toBe("applied");
    expect(applied.fields.map((field) => field.status)).toEqual([
      "converted",
      "converted",
    ]);
    const after = snapshot(root);
    expect(after["index.ts"]).toEqual(before["index.ts"]);
    for (const [target, source] of [
      [entry, from],
      ["subgraphs/archive/index.ts", "migration/archive/index.ts"],
      ["subgraphs/index.ts", "migration/barrel.ts"],
      ["subgraphs/legacy.ts", "migration/legacy.ts"],
    ])
      expect(after[target]).toEqual(before[source]);
    expect(runCli(mapped)).toMatchObject({
      status: "unchanged",
      parity: null,
      diff: "",
    });
    expect(snapshot(root)).toEqual(after);
  }, 180_000);

  it("replays workflow variables as objects and JSON text, and verifies public constants independently of drive access", () => {
    const addVersion = (source: string) =>
      source.replace(
        "type ListQueries { lists",
        "type ListQueries { version: String! lists",
      );
    const old = addVersion(lists)
      .replace(
        'fields: { "ListQueries.lists"',
        'fields: { "ListQueries.version": {public:true}, "ListQueries.lists"',
      )
      .replace("queries: {", 'queries: { "ListQueries.version": () => "1",');
    const next = candidate.replace(
      "          lists: {",
      '          version: {public:true,constant:"1"},\n          lists: {',
    );
    const version = {
      ...example("denied", []),
      operation: "query Version { todo { version } }",
      variables: {},
      response: { data: { todo: { version: "1" } } },
    };
    const cases = [...fixtures.cases, version];
    const props = {
      subgraph: "lists",
      query: operation,
      variables: JSON.stringify({ drive: "drive", first: 1 }),
    };
    root = listsProject({
      [entry]: old,
      [from]: next,
      [fixturePath]: JSON.stringify({
        ...fixtures,
        sdl: addVersion(fixtures.sdl),
        cases,
      }),
      "workflows/props.json": JSON.stringify({ settings: { input: props } }),
      "workflows/version.json": JSON.stringify({
        subgraph: "lists",
        query: version.operation,
      }),
      "workflows/direct.ts": `const query=${JSON.stringify(operation)};
        const variables={"drive":"drive","first":1};
        ctx.reactor.query({subgraph:"lists",query,variables});`,
    });
    const before = snapshot(root);
    const result = runCli({ ...reviewed, dirs: ["lists"] });
    expect(result.status, diagnostics(result)).toBe("ready");
    expect(result.inventory?.workflows).toEqual([
      "./workflows/direct.ts",
      "./workflows/list.json",
      "./workflows/props.json",
      "./workflows/version.json",
    ]);
    expect(result.fields[1]).toMatchObject({
      coordinate: "ListQueries.version",
      plan: null,
      scope: null,
      binding: { public: true, constant: "1" },
      missingProof: [],
    });
    expect(result.parity?.cases.at(-1)?.status).toBe("passed");
    expect(snapshot(root)).toEqual(before);
    writeFileSync(
      join(root, from),
      next.replace('constant:"1"', 'constant:"2"'),
    );
    const changed = snapshot(root);
    const rejected = runCli({
      ...reviewed,
      dryRun: false,
      expectPlan: result.planDigest,
    });
    expect(rejected.status, diagnostics(rejected)).toBe("blocked");
    expect(rejected.fields[1].missingProof).toContain("visibility");
    expect(snapshot(root)).toEqual(changed);
  }, 120_000);

  it("requires a permitted nonempty case, even if two empty responses match", () => {
    const empty = example("reader", [], 1);
    const sources = {
      ...empty.sources,
      policy: { reader: { drives: ["drive"], documents: [] } },
    };
    root = listsProject({
      [fixturePath]: JSON.stringify({
        ...fixtures,
        cases: [{ ...empty, sources }],
      }),
    });
    const before = snapshot(root);
    const result = runCli({ ...reviewed, dryRun: false });
    expect(result.status, diagnostics(result)).toBe("blocked");
    expect(result.parity).toMatchObject({
      operations: "unverified",
      cases: [{ status: "passed" }],
    });
    expect(result.fields[0].missingProof).toContain("operations");
    expect(snapshot(root)).toEqual(before);
  }, 120_000);
  it.each([
    ["changed default", "defaultValue: 25", "defaultValue: 26", "schema"],
    ["different bound", "max: 100", "max: 99", "bounds"],
    ["wrong output", "title: hit.key[0]", "title: hit.documentId", "mapping"],
    ["renamed class", "class Lists ", "class Other ", "schema"],
    ["renamed graph", '= "lists"', '= "lists-v2"', "schema"],
  ])(
    "does not apply a %s",
    async (_, beforeText, afterText, missing) => {
      root = listsProject({ [from]: candidate.replace(beforeText, afterText) });
      const before = snapshot(root);
      const result = await migrate({ ...reviewed, dryRun: false });
      expect(result.status, diagnostics(result)).toBe("blocked");
      expect(result.fields[0].missingProof, diagnostics(result)).toContain(
        missing,
      );
      if (missing === "schema" && beforeText === "defaultValue: 25") {
        expect(result.parity?.schema).toBe("failed");
        expect(
          result.parity?.schemas[0].diff.map((item) => item.coordinate),
        ).toContain("ListQueries.lists");
      }
      expect(snapshot(root)).toEqual(before);
    },
    120_000,
  );

  it("checks staged model declarations and rejects a changed fixture against an authorized digest", () => {
    const revised = "migration/model.ts";
    const target = "document-models/todo/index.ts";
    root = listsProject({
      [target]: model.replace("byDriveTitle:", "earlier:"),
      [revised]: model,
      [mappingPath]: JSON.stringify({
        ...mapping,
        changes: [{ source: "./" + target, candidate: "./" + revised }],
      }),
    });
    const preview = runCli(reviewed);
    expect(preview.status, diagnostics(preview)).toBe("ready");
    expect(preview.diff).toContain("+++ b/" + target);
    writeFileSync(
      join(root, fixturePath),
      JSON.stringify({
        ...fixtures,
        cases: [...fixtures.cases, example("reader", ["a", "b"], 2)],
      }),
    );
    const before = snapshot(root);
    const conflict = runCli({
      ...reviewed,
      dryRun: false,
      expectPlan: preview.planDigest,
    });
    expect(conflict.status, diagnostics(conflict)).toBe("blocked");
    expect(conflict.planDigest).not.toBe(preview.planDigest);
    expect(conflict.parity?.operations).toBe("passed");
    expect(snapshot(root)).toEqual(before);
    const result = runCli({
      ...reviewed,
      dryRun: false,
      expectPlan: conflict.planDigest,
    });
    expect(result.status, diagnostics(result)).toBe("applied");
    expect(readFileSync(join(root, target), "utf8")).toBe(model);
  }, 180_000);

  it.each([
    ["utf16le", false],
    ["utf8", true],
  ] as const)(
    "applies a PowerShell preview redirected inside the project (%s, BOM already written %s)",
    (encoding, written) => {
      root = listsProject();
      const output = join(root, "plan.json");
      // Windows PowerShell pipes stdout and opens the destination before
      // the CLI starts. Either the preamble or no bytes can be visible.
      writeFileSync(output, written ? "\ufeff" : "", encoding);
      const preview = runCli(reviewed);
      expect(preview.status, diagnostics(preview)).toBe("ready");
      writeFileSync(
        output,
        "\ufeff" + JSON.stringify(preview) + "\r\n",
        encoding,
      );
      const apply = {
        ...reviewed,
        dryRun: false,
        expectPlan: preview.planDigest,
      };
      const unrelated = join(root, "input.json");
      writeFileSync(unrelated, "");
      const changed = runCli(apply);
      expect(changed.status).toBe("blocked");
      expect(changed.diagnostics[0]?.repair).toContain("outside the package");
      expect(changed.diagnostics[0]?.repair).toContain("--expect-plan");
      rmSync(unrelated);
      const saved = readFileSync(output);
      const applied = runCli(apply);
      expect(applied.status, diagnostics(applied)).toBe("applied");
      expect(applied.planDigest).toBe(preview.planDigest);
      expect(readFileSync(output)).toEqual(saved);
    },
    240_000,
  );

  it("reports a staged definition timeout separately from filesystem errors", () => {
    root = listsProject();
    const before = snapshot(root);
    const failed = runCli(reviewed, { PH_INDEX_MIGRATION_TIMEOUT_MS: "1" });
    expect(failed.status, diagnostics(failed)).toBe("failed");
    expect(failed.diagnostics[0]?.message).toContain("1 ms");
    expect(failed.diagnostics[0]?.repair).toContain(
      "PH_INDEX_MIGRATION_TIMEOUT_MS",
    );
    expect(snapshot(root)).toEqual(before);
    const invalid = runCli(reviewed, {
      PH_INDEX_MIGRATION_TIMEOUT_MS: "2147483648",
    });
    expect(invalid.status, diagnostics(invalid)).toBe("failed");
    expect(invalid.diagnostics[0]?.repair).toContain("2147483647");
    expect(snapshot(root)).toEqual(before);
  }, 120_000);

  it("replays actual authorized pages, enforces the digest and is byte-idempotent after commit", () => {
    root = listsProject();
    const before = snapshot(root);
    const preview = runCli(reviewed);
    expect(preview.status, diagnostics(preview)).toBe("ready");
    expect(preview.fields).toMatchObject([
      {
        coordinate: "ListQueries.lists",
        status: "convertible",
        plan: ["test/todo", 2, "byDriveTitle"],
        columns: mapping.subgraphs[0].fields[0].columns,
        missingProof: [],
      },
    ]);
    expect(preview.parity).toMatchObject({
      schema: "passed",
      operations: "passed",
      cases: fixtures.cases.map(() => ({ status: "passed" })),
    });
    expect(preview.diff).toContain("+++ b/" + entry);
    expect(preview.planDigest).toMatch(/^sha256:[0-9a-f]{64}$/);
    expect(snapshot(root)).toEqual(before);
    writeFileSync(join(root, "preview.json"), JSON.stringify(preview));
    const saved = snapshot(root);
    const missingDigest = runCli({ indexMappings: mappingPath, dryRun: false });
    expect(missingDigest.status).toBe("blocked");
    expect(missingDigest.diagnostics[0]?.message).toContain("--expect-plan");
    expect(missingDigest.comparison).toEqual(preview.comparison);
    expect(missingDigest.parity).toEqual(preview.parity);
    expect(missingDigest.planDigest).toBe(preview.planDigest);
    expect(snapshot(root)).toEqual(saved);
    const apply = {
      ...reviewed,
      dryRun: false,
      expectPlan: preview.planDigest,
    };
    const result = runCli(apply);
    expect(result.status, diagnostics(result)).toBe("applied");
    expect(result.fields[0].status).toBe("converted");
    expect(result.planDigest).toEqual(preview.planDigest);
    expect(readFileSync(join(root, entry), "utf8")).toBe(candidate);
    expect(existsSync(join(root, ".ph-index-migration"))).toBe(false);
    const after = snapshot(root);
    expect(runCli(apply)).toMatchObject({
      status: "unchanged",
      parity: null,
      diff: "",
    });
    expect(snapshot(root)).toEqual(after);
    expect(() =>
      parseIndexMigrationReport({ ...preview, status: "applied" }),
    ).toThrow();
    expect(() =>
      parseIndexMigrationReport({
        ...preview,
        parity: { ...preview.parity, operations: "failed" },
      }),
    ).toThrow();
    expect(() =>
      parseIndexMigrationReport({
        ...preview,
        fields: [{ ...preview.fields[0], missingProof: ["order"] }],
      }),
    ).toThrow();
  }, 180_000);

  it("records an explicitly reviewed stricter denial without permitting leaked data", () => {
    const denied = example("denied", [], 1);
    const response = {
      data: null,
      errors: [
        {
          message: "This index request is not allowed.",
          path: ["todo", "lists"],
          extensions: {
            code: "INDEX_DENIED",
            repair: "stop",
            retryable: false,
          },
        },
      ],
    };
    const reason =
      "The managed route refuses the drive before it may read any row.";
    const cases = [
      ...fixtures.cases,
      { ...denied, stricterDenial: { reason, response } },
    ];
    root = listsProject({
      [fixturePath]: JSON.stringify({ ...fixtures, cases }),
    });
    const ready = runCli(reviewed);
    expect(ready.status, diagnostics(ready)).toBe("ready");
    expect(ready.parity?.cases.at(-1)).toMatchObject({
      status: "passed",
      reviewedDenial: reason,
    });
    const invalid = [
      denied,
      {
        ...denied,
        stricterDenial: {
          reason,
          response: { ...response, data: { todo: { lists: [] } } },
        },
      },
      {
        ...denied,
        stricterDenial: {
          reason,
          response: {
            ...response,
            errors: [{ ...response.errors[0], path: ["wrong"] }],
          },
        },
      },
    ];
    writeFileSync(
      join(root, fixturePath),
      JSON.stringify({ ...fixtures, cases: [...fixtures.cases, ...invalid] }),
    );
    const before = snapshot(root);
    const rejected = runCli({
      ...reviewed,
      dryRun: false,
      expectPlan: ready.planDigest,
    });
    expect(rejected.status, diagnostics(rejected)).toBe("blocked");
    expect(rejected.parity?.cases.slice(-3).map((item) => item.status)).toEqual(
      ["failed", "failed", "failed"],
    );
    expect(rejected.parity?.cases.at(-2)?.reason).toContain(
      "without disclosing data",
    );
    expect(snapshot(root)).toEqual(before);
  }, 120_000);

  it("refuses to normalize a previous error, location or path for null and out-of-range arguments", () => {
    const invalid = [null, 0, 101].map((first) => ({
      ...example("reader", []),
      variables: { drive: "drive", first },
      response: {
        data: null,
        errors: [
          {
            message:
              first === null
                ? 'Argument "limit" of non-null type "Int!" must not be null.'
                : "Invalid limit",
            locations: [{ line: 2, column: first === null ? 40 : 10 }],
            path: ["todo", "lists"],
          },
        ],
      },
    }));
    root = listsProject({
      [fixturePath]: JSON.stringify({
        ...fixtures,
        cases: [...fixtures.cases, ...invalid],
      }),
    });
    const before = snapshot(root);
    const result = runCli({ ...reviewed, dryRun: false });
    expect(result.status, diagnostics(result)).toBe("blocked");
    const failures = result.parity?.cases.slice(-3) ?? [];
    expect(failures).toHaveLength(invalid.length);
    for (const failure of failures) {
      expect(failure.status).toBe("failed");
      expect(failure.reason).toContain("Staged execution differs");
    }
    expect(snapshot(root)).toEqual(before);
  }, 120_000);

  it("checks the staged package against the supplied release baseline and independent history", () => {
    const outside = mkdtempSync(join(tmpdir(), "ph-reviewed-release-"));
    try {
      const history = join(outside, "accepted.json");
      const baseline = {
        kind: "powerhouse.index-baseline",
        formatVersion: 1,
        packageName: "@acme/catalog",
        releaseLine: "default",
        state: "absent",
        evidenceRef: "registered-migration",
      };
      writeFileSync(
        history,
        JSON.stringify({
          kind: "powerhouse.index-release-history",
          formatVersion: 1,
          packages: [
            {
              packageName: baseline.packageName,
              releaseLine: "default",
              registration: {
                kind: "initial",
                evidenceRef: baseline.evidenceRef,
              },
              accepted: [],
            },
          ],
        }),
      );
      const env = {
        PH_INDEX_RELEASE_HISTORY: history,
        PH_INDEX_RELEASE_LINE: "default",
      };
      root = listsProject({
        "migration/baseline.json": JSON.stringify(baseline),
        [mappingPath]: JSON.stringify({
          ...mapping,
          against: "./migration/baseline.json",
        }),
      });
      const ready = runCli(reviewed, env);
      expect(ready.status, diagnostics(ready)).toBe("ready");
      expect(ready.comparison?.baselineDigest).toMatch(/^sha256:/);
      expect(ready.comparison?.changes).toContainEqual(
        expect.objectContaining({ change: "added" }),
      );
      writeFileSync(
        join(root, "migration/baseline.json"),
        JSON.stringify({ ...baseline, evidenceRef: "forged" }),
      );
      const before = snapshot(root);
      const rejected = runCli(
        { ...reviewed, dryRun: false, expectPlan: ready.planDigest },
        env,
      );
      expect(rejected.status, diagnostics(rejected)).toBe("blocked");
      expect(diagnostics(rejected)).toContain("PH-DM-INDEX-COMPATIBILITY");
      expect(snapshot(root)).toEqual(before);
    } finally {
      rmSync(outside, { recursive: true, force: true });
    }
  }, 120_000);

  it("rejects a baseline that silently includes a hidden document", () => {
    const cases = [
      example("reader", ["hidden"], 1),
      ...fixtures.cases.slice(1),
    ];
    root = listsProject({
      [fixturePath]: JSON.stringify({ ...fixtures, cases }),
    });
    const before = snapshot(root);
    const result = runCli({ ...reviewed, dryRun: false });
    expect(result.status, diagnostics(result)).toBe("blocked");
    expect(result.parity?.operations).toBe("failed");
    expect(result.parity?.cases[0]?.reason).toContain("Previous response");
    expect(snapshot(root)).toEqual(before);
  }, 120_000);
});
