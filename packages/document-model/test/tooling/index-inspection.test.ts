import { realpathSync } from "node:fs";
import {
  compileSubgraph,
  createSubgraphEntryBuilders,
} from "@powerhousedao/shared/definition/subgraph/index";
import { describe, expect, it, vi } from "vitest";
import {
  compareIndexManifests,
  definitionCheckSchemaV3,
  definitionInspectionSchemaV4,
  explainIndex,
  indexManifestSchemaV1,
  parseDefinitionCheckReport,
  parseDefinitionInspectionReport,
  parseIndexExplanationReport,
  parseIndexManifest,
  parseIndexMigrationReport,
  parseIndexPreviewReport,
  previewIndex,
  inspectProjectDefinitions,
  reviewProjectIndexes,
  checkProjectDefinitions,
} from "document-model/tooling";
import { loadFixture } from "./project-fixtures.js";
import { declaration, indexedTask } from "./indexed-task.js";

const byItem = `({doc,index})=>({
 byCompletion:index.each(doc.state.global.todos,item=>({id:item.id,key:[item.completed,item.title]}))
})`;
const packageIndex = `import {defineIndex as compile,from} from "document-model";
import { TaskV2 as Pinned } from "../document-models/task/index.js";
export const byTitle=compile({
  name:"byTitle",sources:{task:from(Pinned.indexes.byCompletion, hit=>({title:hit.key[1],completed:hit.key[0]}))},
  query:({db})=>db.selectFrom("task").select(["task.title","task.completed"]),key:["title"],
});`;
const declarations = {
  "indexes/index.ts": 'export { byTitle } from "./title.js";',
  "indexes/title.ts": packageIndex,
};
const owner = "ph-fixture-control";
const roundTrip = (data: unknown): unknown => JSON.parse(JSON.stringify(data));
const digest: unknown = expect.stringMatching(/^sha256:[0-9a-f]{64}$/);

describe("managed package inspection", () => {
  // The first fixture compiles a real package. A loaded Windows worker can take eight seconds.
  it(
    "offers a valid scan when a tight plan budget excludes synthetic filters",
    { timeout: 15_000 },
    async () => {
      const { project, report } = await loadFixture("control", {
        files: indexedTask(`({doc,index})=>({
      byTitle:index(doc.state.global.title).limits({maxQueryBytes:2})
    })`),
      });
      expect(report.status).toBe("ok");
      const full = inspectProjectDefinitions(project);
      expect(full.families[0].versions[0].indexes[0].example).toEqual({});
      expect(parseDefinitionInspectionReport(roundTrip(full))).toEqual(full);
    },
  );
  it("points at a broken selected version without advising authors to add it again", async () => {
    const { project } = await loadFixture("control", {
      files: indexedTask(byItem.replace("item.title", "item.titel")),
    });
    const inspect = (version: number) =>
      inspectProjectDefinitions(project, {
        selection: { documentType: "example/task", version },
      });
    const report = inspect(2);
    expect(report.diagnostics).toMatchObject([
      {
        code: "PH-DM-INDEX-PATH",
        path: ["version", "indexes", "byCompletion", "key", 1],
      },
    ]);
    expect(report.diagnostics[0].repair).toContain("title");
    expect(parseDefinitionInspectionReport(roundTrip(report))).toEqual(report);
    expect(inspect(3).diagnostics.map((d) => d.code)).toContain(
      "PH-INSPECT-SELECTION-UNKNOWN",
    );
  }, 15000);

  it.each([
    [
      "repeated re-export",
      declarations["indexes/index.ts"] +
        "\n" +
        declarations["indexes/index.ts"],
    ],
    [
      "two names in one clause",
      'export { byTitle, byTitle } from "./title.js";',
    ],
    [
      "an alias of the same local",
      'import { byTitle as name } from "./title.js"; export { name as byTitle }; export { name as byTitle };',
    ],
  ])(
    "locates duplicate package value exports before loading the entry (%s)",
    async (_, entry) => {
      const { report } = await loadFixture("control", {
        files: indexedTask(byItem, {
          ...declarations,
          "indexes/index.ts": entry,
        }),
      });
      expect(report.diagnostics).toMatchObject([
        {
          code: "PH-DM-INDEX-EXPORT",
          source: { specifier: "./indexes/index.ts", exportPath: ["byTitle"] },
          path: ["indexes", "byTitle"],
        },
      ]);
      const [issue] = report.diagnostics;
      expect(issue.expected).toContain("byTitle");
      expect(issue.repair).toContain("./indexes/index.ts");
      expect(issue.related?.[0].message).toMatch(/first.*\d+:\d+/i);
      expect(parseDefinitionCheckReport(roundTrip(report))).toEqual(report);
    },
    15000,
  );

  it("allows an explicit export alongside star exports and type aliases", async () => {
    const { report } = await loadFixture("control", {
      files: indexedTask(byItem, {
        ...declarations,
        "indexes/types.ts": "export interface Row { value: string; }",
        "indexes/index.ts":
          declarations["indexes/index.ts"] +
          '\nexport * from "./title.js"; export type { Row as byTitle } from "./types.js";',
      }),
    });
    expect(report.diagnostics).toEqual([]);
  }, 15000);

  it("reports the declaration if even the smallest request cannot fit", async () => {
    const { project, report } = await loadFixture("control", {
      files: indexedTask(`({doc,index})=>({
      byTitle:index(doc.state.global.title).limits({maxQueryBytes:1})
    })`),
    });
    expect(report.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "PH-DM-INDEX-LIMIT",
        path: ["version", "indexes", "byTitle", "limits", "maxQueryBytes"],
      }),
    );
    expect(inspectProjectDefinitions(project).status).toBe("invalid");
  });
  it("explains both arms, predicates, payload and item identity with a stable dependency trace", async () => {
    const { project, report } = await loadFixture("control", {
      files: indexedTask(`({doc,index,eb})=>({
      byUrgency:index(eb.case().when(doc.state.global.open,"=",true).then(doc.header.name).else(doc.state.global.title).end())
        .where(eb(doc.state.global.open,"=",true)).include({summary:doc.header.name}),
      byTask:index.each(doc.state.global.todos,t=>({id:t.id,key:[t.completed,t.title]}))
    })`),
    });
    expect(report.diagnostics).toEqual([]);
    const full = inspectProjectDefinitions(project);
    const [byTask, byUrgency] = full.families[0].versions[0].indexes;
    expect(byTask.trace?.fields).toContainEqual(
      expect.objectContaining({
        target: ["id", 0],
        alias: "doc",
        path: ["state", "global", "todos", "id"],
        codec: "text-v1",
      }),
    );
    expect(byUrgency.trace?.fields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          target: ["key", 0],
          via: [
            { name: "case", version: 1, argument: 0, role: "when" },
            { name: "=", version: 1, argument: 0 },
          ],
          path: ["state", "global", "open"],
          codec: "boolean-v1",
        }),
        expect.objectContaining({
          target: ["key", 0],
          via: [{ name: "case", version: 1, argument: 2, role: "else" }],
          path: ["state", "global", "title"],
        }),
        expect.objectContaining({
          target: ["where", 0],
          path: ["state", "global", "open"],
        }),
        expect.objectContaining({
          target: ["include", "summary"],
          path: ["header", "name"],
        }),
      ]),
    );
    const plan = project.indexDeclarations!.plans.find(
      ({ plan }) => plan.name === "byUrgency",
    )!.plan;
    const explanation = await explainIndex(plan);
    expect(explanation).toMatchObject({ status: "ok", trace: byUrgency.trace });
    expect(parseIndexExplanationReport(roundTrip(explanation))).toEqual(
      explanation,
    );
    if (explanation.status === "ok") {
      const invalid = {
        ...explanation,
        trace: {
          ...explanation.trace,
          fields: [
            {
              ...explanation.trace.fields[0],
              via: [{ name: "case", version: 1, argument: -1 }],
            },
          ],
        },
      };
      expect(() => parseIndexExplanationReport(invalid)).toThrow();
    }
    expect(parseDefinitionInspectionReport(roundTrip(full))).toEqual(full);
  });
  it.each(["missing", "different nested"] as const)(
    "reports a %s runtime version without a package index entry",
    async (scenario) => {
      const files = indexedTask(byItem);
      const dependency = (version?: string) => ({
        "node_modules/task-field/package.json": JSON.stringify({
          name: "task-field",
          type: "module",
          exports: "./index.js",
          version,
        }),
        "node_modules/task-field/index.js":
          "export const title = ph => ph.String();",
      });
      const packages =
        scenario === "missing"
          ? dependency()
          : {
              ...dependency("1.0.0"),
              ...Object.fromEntries(
                Object.entries(dependency("2.0.0")).map(([path, value]) => [
                  "src/" + path,
                  value,
                ]),
              ),
            };
      const model = "src/task-descriptor.ts";
      const { report } = await loadFixture("control", {
        files: {
          ...files,
          [model]:
            'import {title} from "task-field";\n' +
            files[model].replace("title:ph.String(),", "title:title(ph),"),
          ...packages,
        },
      });
      const problem = report.diagnostics.find(
        (entry) =>
          entry.code === "PH-DM-INDEX-SOURCE" &&
          entry.source?.specifier === "./src/task-descriptor.ts",
      );
      expect(problem?.message).toContain("task-field");
      expect(report.status).toBe("invalid");
    },
  );

  it("pins the installed JavaScript dependency even when TypeScript resolves a separate @types package", async () => {
    const { project, report } = await loadFixture("control", {
      files: indexedTask(byItem, {
        ...declarations,
        "indexes/title.ts":
          'import {source} from "task-source";\n' +
          packageIndex.replace("from(Pinned.", "from(source(Pinned)."),
        "node_modules/task-source/package.json": JSON.stringify({
          name: "task-source",
          type: "module",
          main: "./index.js",
          version: "3.2.1",
        }),
        "node_modules/task-source/index.js":
          "export const source = model => model;",
        "node_modules/@types/task-source/package.json": JSON.stringify({
          name: "@types/task-source",
          version: "3.4.0",
          types: "index.d.ts",
        }),
        "node_modules/@types/task-source/index.d.ts":
          "export declare function source<T>(model: T): T;",
      }),
    });
    expect(report.diagnostics).toEqual([]);
    expect(project.indexDeclarations?.sourceEvidence.packages).toContainEqual({
      name: "task-source",
      version: "3.2.1",
    });
  });
  it("omits declaration-level type imports and re-exports from runtime dependency evidence", async () => {
    const { project, report } = await loadFixture("control", {
      files: indexedTask(byItem, {
        ...declarations,
        "indexes/title.ts":
          'import type {Task} from "task-source";\n' + packageIndex,
        "indexes/index.ts":
          'export type {Task} from "task-source";\n' +
          declarations["indexes/index.ts"],
        "node_modules/task-source/package.json": JSON.stringify({
          name: "task-source",
          type: "module",
          exports: "./index.js",
        }),
        "node_modules/task-source/index.js": "export const Task = 1;",
      }),
    });
    expect(report.diagnostics).toEqual([]);
    expect(
      project.indexDeclarations?.sourceEvidence.packages.map(
        ({ name }) => name,
      ),
    ).not.toContain("task-source");
  });
  it.each(["import", "export"])(
    "records the runtime dependency of an inline type %s and requires its version",
    async (kind) => {
      const inspect = (version?: string) =>
        loadFixture("control", {
          files: indexedTask(byItem, {
            ...declarations,
            "indexes/title.ts":
              kind + ' {type Task} from "task-source";\n' + packageIndex,
            "node_modules/task-source/package.json": JSON.stringify({
              name: "task-source",
              type: "module",
              exports: "./index.js",
              version,
            }),
            "node_modules/task-source/index.js": "export const Task = 1;",
          }),
        });
      const { project, report } = await inspect("3.2.1");
      expect(report.diagnostics).toEqual([]);
      expect(project.indexDeclarations?.sourceEvidence.packages).toContainEqual(
        {
          name: "task-source",
          version: "3.2.1",
        },
      );
      const missing = await inspect();
      const diagnostic = missing.report.diagnostics.find(
        (issue) => issue.code === "PH-DM-INDEX-SOURCE",
      );
      expect(diagnostic?.source?.specifier).toBe("./indexes/title.ts");
      expect(diagnostic?.message).toContain("task-source");
    },
  );
  it.each([false, true])(
    "requires a version for an installed source reached through a package plan (alternate path spelling %s)",
    async (alternate) => {
      // TypeScript canonicalizes file names, including Windows path separators.
      // An equivalent path with a dot segment exercises this on POSIX as well.
      const native = realpathSync.native;
      const path = vi.spyOn(realpathSync, "native");
      if (alternate)
        path.mockImplementation((file) =>
          native(file).replace(/([\\/])title\.ts$/, "$1.$1title.ts"),
        );
      try {
        const { report } = await loadFixture("control", {
          files: indexedTask(byItem, {
            ...declarations,
            "indexes/title.ts":
              'import {source} from "task-source";\n' +
              packageIndex.replace("from(Pinned.", "from(source(Pinned)."),
            "node_modules/task-source/package.json": JSON.stringify({
              name: "task-source",
              type: "module",
              exports: "./index.js",
            }),
            "node_modules/task-source/index.js":
              "export const source = model => model;",
            "node_modules/@types/task-source/package.json": JSON.stringify({
              name: "@types/task-source",
              version: "3.4.0",
              types: "index.d.ts",
            }),
            "node_modules/@types/task-source/index.d.ts":
              "export declare function source<T>(model: T): T;",
          }),
        });
        expect(
          report.diagnostics.map((d) => [d.code, d.source?.specifier]),
        ).toContainEqual(["PH-DM-INDEX-SOURCE", "./indexes/title.ts"]);
        expect(report.diagnostics[0].message).toContain("task-source");
        expect(report.status).toBe("invalid");
      } finally {
        path.mockRestore();
      }
    },
  );
  it("checks an Amount conversion before importing the entry and records its operator and deployment capability", async () => {
    const files = indexedTask("()=>({})");
    files["src/task-descriptor.ts"] = files["src/task-descriptor.ts"]
      .replace(
        "title:ph.String(),open:",
        "price:ph.Amount({required:true}),title:ph.String(),open:",
      )
      .replace(
        "initialValue:{title:",
        'initialValue:{price:{unit:"USD",value:0},title:',
      );
    const entry = `import {defineIndex,from} from "document-model";
      import {TaskV2} from "../document-models/task/index.js";
      export const totalCost=defineIndex({
        name:"totalCost",
        sources:{t:from(TaskV2,({doc,amount})=>{
          const price=amount(doc.state.global.price,{scale:2});
          return {amount:price.minor,currency:price.unit};
        })},
        query:({db})=>db.selectFrom("t").select("t.currency")
          .select(eb=>eb.fn.sum("t.amount").as("total")).groupBy("t.currency"),
        key:["currency"],measures:{total:{unit:"currency"}}
      });`;
    const { report, project } = await loadFixture("control", {
      files: { ...files, "indexes/index.ts": entry },
    });
    expect(report.diagnostics).toEqual([]);
    expect(report.indexRequirements?.capabilities).toEqual(
      expect.arrayContaining(["amount-v1", "bigint-v1"]),
    );
    const inspection = parseDefinitionInspectionReport(
      roundTrip(inspectProjectDefinitions(project)),
    );
    const plan = inspection.packageIndexes?.[0];
    expect(plan?.operators).toEqual([
      { name: "amount", version: 1 },
      { name: "sum", version: 1 },
    ]);
    expect(plan?.signature.include.total).toMatchObject({
      type: "integerString",
      codec: "bigint-v1",
    });
    expect(plan?.trace?.fields).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          target: ["sources", "t", 0, "amount"],
          path: ["state", "global", "price"],
          alias: "t",
          codec: "bigint-v1",
          via: [{ name: "amount", version: 1, argument: 0 }],
        }),
        expect.objectContaining({
          target: ["query", "aggregates", 0],
          path: ["amount"],
          alias: "t",
          via: [{ name: "sum", version: 1, argument: 0 }],
        }),
      ]),
    );
    const manifest = parseIndexManifest(
      roundTrip(reviewProjectIndexes(project).manifest),
    );
    expect(manifest.plans[0].operators).toEqual(plan?.operators);

    const invalid = await loadFixture("control", {
      files: {
        ...files,
        "indexes/index.ts":
          'throw new Error("must remain unevaluated");\n' +
          entry.replace("scale:2", "scale:doc.state.global.price"),
      },
    });
    expect(invalid.report.diagnostics.map((d) => d.code)).toEqual([
      "PH-DM-INDEX-REFERENCE",
    ]);
  });

  it("marks historical cuts as required substitutions and preserves the bound model version and adapter", async () => {
    const { project, report } = await loadFixture("control", {
      files: indexedTask("()=>({})", {
        "indexes/index.ts": `import {defineIndex,externalFacts,ph} from "document-model";
        import {TaskV2} from "../document-models/task/index.js";
        const facts=externalFacts({source:"external",model:TaskV2,adapter:"time-log",version:3,
          purpose:"review",audience:"audit",fields:{minutes:ph.Int({required:true}),category:ph.String({required:true})}});
        export const byCategory=defineIndex({name:"byCategory",sources:{facts},
          query:({db})=>db.selectFrom("facts").select(["facts.category","facts.minutes"]),key:["category"]});`,
      }),
    });
    expect(report.diagnostics).toEqual([]);
    const inspection = parseDefinitionInspectionReport(
      roundTrip(inspectProjectDefinitions(project)),
    );
    expect(inspection.packageIndexes?.[0]).toMatchObject({
      id: [owner, "byCategory"],
      coverage: [
        {
          documentType: "example/task",
          coveredVersions: [2],
          uncoveredVersions: [],
        },
      ],
      example: {
        cut: { slot: "cut", type: "HistoryCut", required: true },
        eq: ["example"],
      },
      defaults: { consistency: "complete", failOnProjectionError: true },
    });
    expect(report.indexRequirements?.capabilities).toContain("time-log@3");
    expect(report.indexRequirements?.audiences).toContain("audit");
    expect(
      parseIndexManifest(roundTrip(reviewProjectIndexes(project).manifest))
        .plans,
    ).toHaveLength(1);
  });
  it("requests a rebuild for contributions that crossed a cap and only rebinds query limits", async () => {
    const load = async (n: number) => {
      const { report, project } = await loadFixture("control", {
        files: indexedTask(
          `({doc,index})=>({
          byTitle:index(doc.state.global.title).limits({maxPageSize:${n}}),
          byCompleted:index.each(doc.state.global.todos,item=>({id:item.id,key:[item.completed]})).limits({items:${n}}),
          byName:index(doc.header.name).limits({keyBytes:${n}}),
          byOpen:index(doc.state.global.open).limits({rows:${n}}),
          byTopics:index.each(doc.state.global.todos,item=>({id:item.id,key:[item.title]})).limits({bytes:${n}})
        })`,
          {
            "indexes/index.ts": `import {defineIndex} from "document-model";
          import { TaskV2 } from "../document-models/task/index.js";
          export const live=defineIndex({
            name:"live",sources:{t:TaskV2},limits:{maxRows:${n}},
            query:({db})=>db.selectFrom("t").select("t.open"),key:["open"]
          });
          export const stored=defineIndex({
            name:"stored",execution:"materialized",sources:{t:TaskV2},limits:{maxRows:${n}},
            query:({db})=>db.selectFrom("t").select("t.open"),key:["open"]
          });`,
          },
        ),
      });
      expect(report.status).toBe("ok");
      return parseIndexManifest(
        roundTrip(reviewProjectIndexes(project).manifest),
      );
    };
    const current = await load(300);
    const next = await load(150);
    for (const [before, after] of [
      [current, next],
      [next, current],
    ]) {
      const changes = compareIndexManifests(before, after);
      expect(changes).toHaveLength(7);
      for (const { change, actions, id } of changes) {
        const query = id.at(-1) === "byTitle" || id.at(-1) === "live";
        expect(change).toBe(query ? "rebind" : "rebuild");
        expect(actions).toEqual(query ? ["rebind"] : ["rebuild", "rebind"]);
      }
    }
  });

  it("compares consecutive model versions and reports the missing declared arm", async () => {
    const files = indexedTask("()=>({})");
    const { report, project } = await loadFixture("control", {
      files: {
        ...files,
        "src/task-v1.ts": files["src/task-descriptor.ts"].replace(
          "version:2",
          "version:1",
        ),
        "document-models/task/v1/index.js": `import {task} from "../../../src/task-v1.js";
        export const taskV1=task.version({modules:[],indexes:${byItem}});`,
        "document-models/task/index.ts": `import {materialize,defineDocumentModelFamily} from "document-model";
        import {taskV1} from "./v1/index.js";
        import {taskV2} from "./v2/index.js";
        export const family=materialize(defineDocumentModelFamily({versions:[taskV1,taskV2],upgradeManifest:{
          documentType:"example/task",latestVersion:2,supportedVersions:[1,2],
          upgrades:{v2:{toVersion:2,upgradeReducer:doc=>doc}},
        }}));
        export const TaskV1=family.at(1);
        export const TaskV2=family.at(2);
        export const Task=TaskV2;`,
        "indexes/index.ts": packageIndex.replace("TaskV2", "TaskV1"),
      },
    });
    expect(report.diagnostics.filter((d) => d.severity === "error")).toEqual(
      [],
    );
    expect(report.diagnostics.map((d) => d.code)).toEqual([
      "PH-DM-INDEX-COVERAGE",
      "PH-DM-INDEX-COVERAGE",
    ]);
    const full = parseDefinitionInspectionReport(
      roundTrip(inspectProjectDefinitions(project)),
    );
    const versions = full.families[0].versions;
    expect(versions.map((v) => v.version)).toEqual([1, 2]);
    expect(versions[1].indexes).toEqual([]);
    const coverage = [
      {
        documentType: "example/task",
        coveredVersions: [1],
        uncoveredVersions: [2],
      },
    ];
    expect(versions[0].indexes[0].coverage).toEqual(coverage);
    expect(full.packageIndexes?.[0].coverage).toEqual(coverage);
  });

  it("explains the order and pagination difference for a proven prefix", async () => {
    const { report } = await loadFixture("control", {
      files: indexedTask(`({doc,index})=>({
        byOpen:index(doc.state.global.open),
        byOpenRepeated:index([doc.state.global.open,doc.state.global.open]),
      })`),
    });
    expect(report.diagnostics.map(({ code }) => code)).toEqual([
      "PH-DM-INDEX-OVERLAP",
    ]);
    expect(report.diagnostics[0].message).toContain(
      "byOpen is a proven key prefix of byOpenRepeated",
    );
    expect(report.diagnostics[0].repair).toContain("ordering and pagination");
  });
  it("reports equivalent handles but excludes unsafe prefixes and distinct audiences", async () => {
    const { report } = await loadFixture("control", {
      files: indexedTask(`({doc,index})=>({
      byOpen:index(doc.state.global.open),
      byEnabled:index(doc.state.global.open),
      byViewer:index(doc.state.global.open).access({audience:"viewer"}),
      byOpenAndOptionalTitle:index([doc.state.global.open,doc.state.global.title]),
    })`),
    });
    expect(report.diagnostics.map((d) => d.code)).toEqual([
      "PH-DM-INDEX-OVERLAP",
    ]);
    expect(report.diagnostics[0].message).toContain("byEnabled and byOpen");
  });

  it("rejects mismatched checked handles, contradictory coverage, and incomplete release changes", async () => {
    const { project } = await loadFixture("control", {
      files: indexedTask(byItem, declarations),
    });
    const full = inspectProjectDefinitions(project);
    const plan = full.packageIndexes![0];
    for (const invalid of [
      { ...plan, handle: { ...plan.handle, exportPath: ["indexes", "other"] } },
      {
        ...plan,
        coverage: [
          {
            documentType: "example/task",
            coveredVersions: [2],
            uncoveredVersions: [2],
          },
        ],
      },
      { ...plan, key: [] },
      { ...plan, hit: { kind: "document" } },
      { ...plan, declaration: { specifier: "./../outside.ts" } },
    ])
      expect(() =>
        parseDefinitionInspectionReport({ ...full, packageIndexes: [invalid] }),
      ).toThrow();
    expect(() =>
      parseDefinitionInspectionReport({ ...full, changes: [] }),
    ).toThrow();
    expect(() =>
      parseDefinitionInspectionReport({
        ...full,
        changes: full.changes!.map((change) => ({
          ...change,
          actions: ["retire"],
        })),
      }),
    ).toThrow();
  });
  it("does not compare or advertise a partial catalog when a selector program is missing", async () => {
    const files = indexedTask(`({doc,index})=>({
      byTitle:index(doc.state.global.title),
      byFlag:index.compute({key:[ph.Boolean({required:true})],
        inputs:{open:doc.state.global.open},revision:1,select:({open})=>[open]})
    })`);
    files[declaration] =
      'import {ph} from "document-model";\n' + files[declaration];
    const { project, report } = await loadFixture("control", { files });
    expect(project.diagnostics).toEqual([]);
    expect(project.indexDeclarations?.plans).toHaveLength(2);
    const source = project.indexDeclarations?.plans.find(
      ({ plan }) => plan.name === "byFlag",
    );
    if (!source) throw new Error("Expected the computed index.");
    const { definition } = compileSubgraph({
      name: "tasks",
      entries: createSubgraphEntryBuilders().indexQueries("tasks", {
        typeName: "TaskQueries",
        fields: { flagged: { index: source.plan } },
      }),
    });
    if (definition?.schemaKind !== "typed")
      throw new Error("Expected a typed subgraph.");
    const subgraphs = [
      {
        name: "tasks",
        source: { specifier: "./subgraphs/index.ts" as const },
        definition,
      },
    ];
    for (const release of [false, true]) {
      const review = reviewProjectIndexes(project, { release, subgraphs });
      expect(review.diagnostics.map((d) => d.code)).toEqual([
        "PH-DM-INDEX-SELECTOR",
      ]);
      expect(review.manifest).toBeUndefined();
      expect(review.requirements).toBeUndefined();
      expect(review.changes).toEqual([]);
    }
    const removed = reviewProjectIndexes(
      { artifacts: project.artifacts },
      { packageName: project.indexDeclarations?.packageName, subgraphs },
    );
    expect(removed.diagnostics.map((d) => d.code)).toEqual([
      "PH-DM-INDEX-PUBLICATION",
    ]);
    expect(removed.manifest).toBeUndefined();
    expect(report.indexRequirements).toBeUndefined();
    const inspection = inspectProjectDefinitions(project);
    expect(inspection.catalogDigest).toBeUndefined();
    expect(inspection.changes).toEqual([]);
  });
  it("requires independent release evidence even if the edit review is already loaded", async () => {
    const { project } = await loadFixture("control", {
      files: indexedTask(byItem),
    });
    const indexReview = reviewProjectIndexes(project);
    const report = await checkProjectDefinitions(
      { ...project, indexReview },
      { profile: "release" },
    );
    expect(report.status).toBe("invalid");
    expect(report.diagnostics.map((d) => d.code)).toEqual([
      "PH-DM-INDEX-COMPATIBILITY",
    ]);
  });
  it("round-trips exact edit and import locations, checked inventory, sorted key components and defaults", async () => {
    const { project, report } = await loadFixture("control", {
      files: indexedTask(byItem, declarations),
    });
    expect(report.diagnostics).toEqual([]);
    expect(report.status).toBe("ok");
    const full = inspectProjectDefinitions(project);
    const [task] = full.families[0].versions;
    expect(task.indexes).toHaveLength(1);
    expect(task.indexes[0]).toMatchObject({
      id: ["example/task", 2, "byCompletion"],
      name: "byCompletion",
      planDigest: digest,
      declaration: {
        specifier: "./document-models/task/v2/index.js",
        exportPath: ["taskV2"],
      },
      handle: {
        specifier: owner + "/document-models",
        exportPath: ["TaskV2", "indexes", "byCompletion"],
      },
      coverage: [
        {
          documentType: "example/task",
          coveredVersions: [2],
          uncoveredVersions: [],
        },
      ],
      key: [
        {
          type: "Boolean",
          nullable: false,
          direction: "asc",
          nulls: "skip",
          codec: "boolean-v1",
        },
        {
          type: "String",
          nullable: false,
          direction: "asc",
          nulls: "skip",
          codec: "text-v1",
        },
      ],
      hit: { kind: "item", itemId: "String" },
      defaults: { consistency: "eventual", failOnProjectionError: false },
      example: { prefix: [false] },
    });
    expect(full.packageIndexes).toHaveLength(1);
    expect(full.packageIndexes?.[0]).toMatchObject({
      id: [owner, "byTitle"],
      declaration: { specifier: "./indexes/title.ts", exportPath: ["byTitle"] },
      handle: {
        specifier: owner + "/document-models",
        exportPath: ["indexes", "byTitle"],
      },
      key: [{ name: "title", codec: "text-v1" }],
    });
    expect(full.changes?.map((c) => c.change)).toEqual([
      "unverified",
      "unverified",
    ]);
    expect(full.changes?.[0].dependents).toEqual([[owner, "byTitle"]]);
    expect(full.changes?.[0]).not.toHaveProperty("beforeDigest");
    expect(report.definitions).toContainEqual({
      kind: "package",
      key: owner,
      digest: full.catalogDigest,
      source: { specifier: "./package.json" },
    });
    const selected = inspectProjectDefinitions(project, {
      selection: { documentType: "example/task", version: 2 },
    });
    expect(selected.catalogDigest).toBe(full.catalogDigest);
    expect(selected.definition).toEqual(project.artifacts[0].definition);
    expect(selected.families[0].versions[0]).toEqual(task);
    for (const key of [
      "packageIndexes",
      "publications",
      "changes",
      "indexRestrictions",
    ])
      expect(selected).not.toHaveProperty(key);
    for (const inspection of [full, selected]) {
      expect(parseDefinitionInspectionReport(roundTrip(inspection))).toEqual(
        inspection,
      );
    }
    expect(parseDefinitionCheckReport(roundTrip(report))).toEqual(report);
    const { manifest } = reviewProjectIndexes(project);
    expect(parseIndexManifest(roundTrip(manifest))).toEqual(manifest);
    expect(manifest?.plans[1].plan.packageName).toBe(owner);
    expect(manifest?.sourceEvidence.files.map((f) => f.specifier)).toContain(
      "./indexes/title.ts",
    );
    expect(JSON.stringify(full)).not.toContain(project.packageRoot);
  });

  it("does not change family or discovery identity after adding a lookup", async () => {
    const before = await loadFixture("control", {
      files: indexedTask("()=>({})"),
    });
    const after = await loadFixture("control", { files: indexedTask(byItem) });
    expect(after.project.artifacts[0].digest).toBe(
      before.project.artifacts[0].digest,
    );
    expect(after.project.artifacts[0].definition).toEqual(
      before.project.artifacts[0].definition,
    );
    expect(after.project.sourceSet.digest).toEqual(
      before.project.sourceSet.digest,
    );
    expect(inspectProjectDefinitions(after.project).catalogDigest).toEqual(
      digest,
    );
    expect(
      inspectProjectDefinitions(before.project).catalogDigest,
    ).toBeUndefined();
  });

  it("checks a restrictions-only package as a real catalog and refuses a prohibited model path", async () => {
    const files = {
      "indexes/index.ts": `export const indexRestrictions=[{
      documentType:"example/task",version:2,deny:[["state","global","todos","title"]]
    }];`,
    };
    const only = await loadFixture("control", { files });
    expect(only.report.status).toBe("ok");
    expect(only.report.definitions).toEqual([
      {
        kind: "package",
        key: owner,
        source: { specifier: "./package.json" },
        digest: digest,
      },
    ]);
    expect(inspectProjectDefinitions(only.project)).toMatchObject({
      families: [],
      packageIndexes: [],
      indexRestrictions: [{ documentType: "example/task" }],
      publications: [],
      changes: [],
    });
    const blocked = await loadFixture("control", {
      files: indexedTask(byItem, files),
    });
    expect(blocked.report.status).toBe("invalid");
    expect(blocked.report.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "PH-DM-INDEX-ACCESS",
        source: {
          specifier: "./document-models/task/v2/index.js",
          exportPath: ["taskV2"],
        },
      }),
    );
  });

  it("exposes parseable schemas, tolerates additions, and rejects incompatible or inconsistent reports", async () => {
    const { project, report } = await loadFixture("control", {
      files: indexedTask(byItem),
    });
    const full = inspectProjectDefinitions(project);
    const { manifest } = reviewProjectIndexes(project);
    for (const schema of [
      definitionCheckSchemaV3,
      definitionInspectionSchemaV4,
      indexManifestSchemaV1,
    ]) {
      expect(roundTrip(schema)).toMatchObject({
        $schema: "https://json-schema.org/draft/2020-12/schema",
      });
    }
    expect(
      parseDefinitionCheckReport({ ...report, clientInfo: true }),
    ).toMatchObject({ clientInfo: true });
    expect(
      parseDefinitionInspectionReport({ ...full, clientInfo: true }),
    ).toMatchObject({ clientInfo: true });
    expect(() =>
      parseDefinitionInspectionReport({ ...full, formatVersion: 3 }),
    ).toThrow();
    expect(() =>
      parseDefinitionInspectionReport({
        ...full,
        requiredFeatures: ["unknown"],
      }),
    ).toThrow();
    expect(() =>
      parseDefinitionInspectionReport({ ...full, status: "invalid" }),
    ).toThrow();
    const { changes: _, ...partial } = full;
    expect(() => parseDefinitionInspectionReport(partial)).toThrow();
    expect(() =>
      parseDefinitionCheckReport({
        ...report,
        summary: { warnings: 1, errors: 0 },
      }),
    ).toThrow();
    expect(() =>
      parseIndexManifest({
        ...manifest,
        catalogDigest: "sha256:" + "0".repeat(64),
      }),
    ).toThrow();
    expect(() =>
      parseIndexManifest({ ...manifest, requiredFeatures: ["future"] }),
    ).toThrow();
    const sourceEvidence = manifest!.sourceEvidence;
    expect(() =>
      parseIndexManifest({
        ...manifest,
        sourceEvidence: {
          ...sourceEvidence,
          files: [...sourceEvidence.files, sourceEvidence.files[0]],
        },
      }),
    ).toThrow("source evidence");
    expect(() =>
      parseIndexManifest({
        ...manifest,
        sourceEvidence: {
          ...sourceEvidence,
          packages: [
            { name: "source", version: "0.1.0" },
            { name: "source", version: "0.2.0" },
          ],
        },
      }),
    ).toThrow("source evidence");
    expect(() =>
      parseIndexManifest({
        ...manifest,
        plans: [...manifest!.plans, ...manifest!.plans],
      }),
    ).toThrow();
    const migration = {
      kind: "powerhouse.index-migration",
      formatVersion: 1,
      dryRun: true,
      status: "unchanged",
      planDigest: manifest!.catalogDigest,
      fields: [],
      diagnostics: [],
      parity: null,
      diff: "",
    };
    expect(parseIndexMigrationReport(migration)).toEqual(migration);
    expect(() =>
      parseIndexMigrationReport({ ...migration, status: "applied" }),
    ).toThrow();
  });

  it("round-trips offline query examples and explanations through their report validators", async () => {
    const { project } = await loadFixture("control", {
      files: indexedTask(byItem),
    });
    const plan = project.indexDeclarations!.plans[0].plan;
    const preview = await previewIndex(plan, {
      header: { id: "id", branch: "main" },
      state: {
        document: { version: 2 },
        global: {
          todos: [{ id: "a", completed: false, title: "Write unit tests" }],
        },
      },
    });
    expect(preview.status).toBe("ok");
    expect(parseIndexPreviewReport(roundTrip(preview))).toEqual(preview);
    expect(() =>
      parseIndexPreviewReport({ ...preview, status: "unsupported" }),
    ).toThrow();
    const explanation = await explainIndex(plan, { prefix: [false] });
    expect(explanation.status).toBe("ok");
    expect(parseIndexExplanationReport(roundTrip(explanation))).toEqual(
      explanation,
    );
    expect(() =>
      parseIndexExplanationReport({ ...explanation, formatVersion: 0 }),
    ).toThrow();
  });
});
