import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync, writeFileSync, rmSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import {
  parseIndexManifest,
  parseDefinitionInspectionReport,
  parseDefinitionCheckReport,
  verifyIndexDeclarations,
} from "document-model/tooling";
import { buildPackage } from "../src/services/package-build/run-build.js";
import { standardBuildSteps } from "../src/services/package-build/steps/standard.js";
import type { BuildArgs } from "../src/types.js";
import { check, inspect } from "./model-project.js";
import {
  indexProject,
  modelFile,
  selector,
  packageName,
  registration,
  publishTasks,
  useInstalledTasks,
  byOpen,
  task,
} from "./index-project.js";
import { verifyRelease } from "../src/services/release/verify.js";
import { parseReleaseApproval } from "../src/services/release/approval.js";
import { checkPackedConsumer } from "../src/services/release/consumer.js";
import { packRelease } from "../src/services/release/pack.js";
import { checkIndexReader } from "./index-consumer.js";

const args = {
  outDir: "dist",
  noSharedDeps: false,
  ignoreTypeErrors: false,
  release: false,
  debug: undefined,
  against: undefined,
  indexProfile: undefined,
} satisfies BuildArgs;
const original = process.cwd();
let made: ReturnType<typeof indexProject>;
beforeEach(() => {
  made = indexProject();
  process.chdir(made.root);
  vi.stubEnv("PH_INDEX_RELEASE_HISTORY", made.authority);
  vi.stubEnv("PH_INDEX_RELEASE_LINE", "default");
});
afterEach(() => {
  process.chdir(original);
  vi.unstubAllEnvs();
  made.dispose();
});

async function checkEntries(manifest: ReturnType<typeof parseIndexManifest>) {
  const packed = packRelease(made.root);
  try {
    return await checkPackedConsumer(made.root, packed, new Set(), undefined, {
      output: "dist",
      manifest,
    });
  } finally {
    packed.dispose();
  }
}

describe("managed package builds", () => {
  it.each(["output", "barrel"] as const)(
    "keeps previous files intact when the %s cannot be staged",
    async (blocked) => {
      const before = made.read("document-models/index.ts");
      if (blocked === "output") {
        made.write("previous/marker.txt", "still live");
        symlinkSync(join(made.root, "previous"), made.dist, "junction");
      } else {
        made.write("dist/marker.txt", "still live");
        made.write(".ph/preserved", "original");
        symlinkSync(
          join(made.root, ".ph"),
          join(made.root, "document-models/upgrade-manifests.ts"),
          "junction",
        );
      }
      await expect(
        buildPackage(args, { checkDefinitions: true }),
      ).rejects.toThrow(
        "An indexed package requires a stageable output directory",
      );
      expect(made.read("document-models/index.ts")).toBe(before);
      expect(made.read("dist/marker.txt")).toBe("still live");
      if (blocked === "barrel")
        expect(made.read(".ph/preserved")).toBe("original");
      expect(existsSync(join(made.root, "dist/index-manifest.json"))).toBe(
        false,
      );
    },
    30_000,
  );
  it("names the consumer declaration target when a project emits only private build types", async () => {
    made.write(
      "tsconfig.json",
      made.read("tsconfig.json").replace("./dist/types", "./.tsbuild"),
    );
    made.write("dist/previous.txt", "keep me");
    await expect(
      buildPackage(args, { checkDefinitions: true }),
    ).rejects.toThrow(
      /PH-DM-INDEX-EXPORT: .*dist\/types\/document-models\/index\.d\.ts.*declarationDir.*dist\/types.*\.\/document-models/,
    );
    expect(made.read("dist/previous.txt")).toBe("keep me");
    expect(existsSync(join(made.root, "dist/index-manifest.json"))).toBe(false);
  }, 120000);

  it("cleans the model barrel and manifest after deleting the only model-local index", async () => {
    rmSync(join(made.root, "indexes"), { recursive: true });
    await buildPackage(args, { checkDefinitions: true });
    expect(made.read("document-models/index.ts")).toContain("task");
    const previous = parseIndexManifest(
      JSON.parse(made.read("dist/index-manifest.json")),
    );
    expect(previous.plans.map(({ id }) => id)).toEqual([
      ["example/task", 1, "byTitle"],
    ]);
    rmSync(join(made.root, "document-models/task"), { recursive: true });
    await buildPackage(args, { checkDefinitions: true });
    expect(made.read("document-models/index.ts")).not.toContain("task");
    const retired = parseIndexManifest(
      JSON.parse(made.read("dist/index-manifest.json")),
    );
    expect(retired.plans).toEqual([]);
    expect(retired.catalogDigest).not.toBe(previous.catalogDigest);
  }, 120_000);
  it(
    "retires the last approved plan only after an exact migration and removes obsolete barrel exports",
    async () => {
      await buildPackage(args, { checkDefinitions: true });
      const previous = made.read("dist/index-manifest.json");
      const before = parseIndexManifest(JSON.parse(previous));
      made.write("previous.json", previous);
      const history = { ...registration.packages[0], accepted: [before] };
      writeFileSync(
        made.authority,
        JSON.stringify({ ...registration, packages: [history] }),
      );
      rmSync(join(made.root, "indexes"), { recursive: true });
      rmSync(join(made.root, "document-models/task"), { recursive: true });
      const original = made.read("document-models/index.ts");
      const release = { ...args, release: true, against: "previous.json" };
      await expect(buildPackage(release)).rejects.toThrow(
        "PH-DM-INDEX-COMPATIBILITY",
      );
      expect(made.read("dist/index-manifest.json")).toBe(previous);
      expect(made.read("document-models/index.ts")).toBe(original);
      const empty = parseDefinitionInspectionReport(
        JSON.parse((await inspect(made.root, true)).stdout),
      );
      expect(empty.catalogDigest).toBeDefined();
      writeFileSync(
        made.authority,
        JSON.stringify({
          ...registration,
          packages: [
            {
              ...history,
              migrations: [
                {
                  from: before.catalogDigest,
                  to: empty.catalogDigest,
                  evidenceRef: "approved-removal",
                },
              ],
            },
          ],
        }),
      );
      await buildPackage(release);
      expect(
        parseIndexManifest(JSON.parse(made.read("dist/index-manifest.json"))),
      ).toMatchObject({
        catalogDigest: empty.catalogDigest,
        plans: [],
        selectors: [],
        restrictions: [],
        publications: [],
      });
      expect(made.read("document-models/index.ts")).not.toContain(
        "packageIndexSource",
      );
      expect(verifyRelease(made.root).decision).toBe("approved");
    },
    3 * 120_000,
  );
  it("preserves argument requiredness, enum keys, nullable order, payloads and item identities", async () => {
    made.write(
      modelFile,
      task
        .replace(
          "title:ph.String({required:true}),open:ph.Boolean({required:true})",
          `title:ph.String(),open:ph.Boolean({required:true}),
       items:ph.list(ph.ref(ph.object("TaskItem",{fields:{
         id:ph.String({required:true}),status:ph.ref(ph.enum("Phase",{values:["ACTIVE","DONE"]}),{required:true}),
       }}),{required:true}),{required:true})`,
        )
        .replace('title:"",open:false', 'title:"",open:false,items:[]')
        .replace(
          "byTitle:index(doc.state.global.title)",
          `byTitle:index([doc.state.global.title,doc.state.global.open]).order([{nulls:"first"},"desc"]),
        byStatus:index.each(doc.state.global.items,item=>({id:item.id,key:[item.status],include:{title:doc.state.global.title}}))`,
        ),
    );
    made.write(
      "indexes/index.ts",
      byOpen.replace("{defineIndex}", "{defineIndex,ph}").replace(
        'query:({db})=>db.selectFrom("task")',
        `parameters:{enabled:ph.Boolean({required:true})},
        query:({db,params})=>db.selectFrom("task").where("task.open","=",params.enabled)`,
      ),
    );
    await buildPackage(args, { checkDefinitions: true });
    const manifest = parseIndexManifest(
      JSON.parse(made.read("dist/index-manifest.json")),
    );
    expect(manifest.plans.map(({ id }) => id.at(-1))).toEqual([
      "byOpen",
      "byStatus",
      "byTitle",
    ]);
    expect(manifest.plans[0].plan.parameters).toMatchObject({
      enabled: { required: true, type: "Boolean" },
    });
    expect(manifest.plans[1].plan).toMatchObject({
      mode: "item",
      key: [{ enumValues: ["ACTIVE", "DONE"] }],
      include: { title: { nullable: true } },
    });
    expect(manifest.plans[2].plan.key[0].nulls).toBe("first");
    checkIndexReader(
      made.root,
      `
      import { TaskV1, indexes } from "${packageName}/document-models";
      import { supportsModelIndexes, type IReactorClient } from "@powerhousedao/reactor";

      import { Subgraph, type GraphQLManager, type SchemaBuilder, type SubgraphSchemaEntry } from "@powerhousedao/reactor-api";

      import type * as Groups from "@powerhousedao/reactor-group/document-models/reactor-group";
      import type { createReactorDriveResolvers } from "@powerhousedao/reactor-drive/subgraph";

      type DriveQuery = ReturnType<typeof createReactorDriveResolvers>["Query"]["reactorDrive"];
      type Drive = NonNullable<Awaited<ReturnType<DriveQuery>>>;
      type Group = Pick<typeof Groups, "ReactorGroupV1" | "ReactorGroup" | "reactorGroupUpgradeManifest">;
      // A clean declaration build must retain the SDK types even before a workspace type check.
      type HasTypes<T> = { [K in keyof T]-?: 0 extends (1 & T[K]) ? false : true };
      const modelTypes: HasTypes<Group> = { ReactorGroupV1: true, ReactorGroup: true, reactorGroupUpgradeManifest: true };
      const driveTypes: HasTypes<Pick<Drive, "id" | "name" | "icon" | "sharingType" | "availableOffline">> = {
        id: true, name: true, icon: true, sharingType: true, availableOffline: true,
      };

      export function inspect(manager: GraphQLManager, signal: AbortSignal) {
        const run = manager.indexTools(undefined);
        // @ts-expect-error a query must include its request
        run({ method: "queryIndex" });
        // @ts-expect-error the tool only accepts index reads
        run({ method: "deleteDocument" });
        // @ts-expect-error the optional second argument must be an AbortSignal
        run({ method: "inspectIndexes" }, "abort");
        return run({ method: "inspectIndexes" }, signal);
      }

      export class Tasks extends Subgraph {
        static override readonly subgraphName = "tasks";
        static override getSchema(schema: SchemaBuilder<Tasks>): readonly SubgraphSchemaEntry<Tasks>[] {
          return schema.indexQueries("tasks", {
            typeName: "TaskQueries",
            fields: { byStatus: { index: TaskV1.indexes.byStatus, keyNames: ["status"] } },
          });
        }
      }

      export async function read(client: IReactorClient) {
        const { read } = client;
        if (!supportsModelIndexes(read)) throw new Error("Missing index support");
        const page = await read.queryIndex(TaskV1.indexes.byStatus, { eq: ["ACTIVE"] });
        for (const hit of page.results) {
          const status: "ACTIVE" | "DONE" = hit.key[0];
          const title: string | null = hit.value.title;
        }
        // @ts-expect-error reject values outside the declared enum
        await read.queryIndex(TaskV1.indexes.byStatus, { eq: ["CLOSED"] });
        // @ts-expect-error this lookup needs the enabled parameter
        await read.queryIndex(indexes.byOpen, {});
      }
    `,
    );
  }, 120_000);

  it("packs package indexes and restrictions together without dropping either export", async () => {
    made.write(
      "indexes/index.ts",
      byOpen +
        `
export const indexRestrictions = [{
          documentType: "example/task", version: 1, deny: [["header", "name"]]
        }] as const;`,
    );
    await buildPackage({ ...args, release: true, against: "absence.json" });
    const manifest = parseIndexManifest(
      JSON.parse(made.read("dist/index-manifest.json")),
    );
    expect(manifest.plans.map(({ plan }) => plan.name).sort()).toEqual([
      "byOpen",
      "byTitle",
    ]);
    expect(manifest.restrictions).toHaveLength(1);
    expect(verifyRelease(made.root).decision).toBe("approved");
    expect(await checkEntries(manifest)).toEqual([]);
  }, 120_000);

  it("packs a restrictions-only catalog, keeping restrictions separate from the empty plan collection", async () => {
    rmSync(join(made.root, "document-models/task"), { recursive: true });
    made.write(
      "indexes/index.ts",
      `export const indexRestrictions=[{
      documentType:"example/task",version:1,deny:[["header","name"]]
    }] as const;`,
    );
    await buildPackage({ ...args, release: true, against: "absence.json" });
    const manifest = parseIndexManifest(
      JSON.parse(made.read("dist/index-manifest.json")),
    );
    expect(manifest.plans).toEqual([]);
    expect(manifest.restrictions).toHaveLength(1);
    expect(verifyRelease(made.root).decision).toBe("approved");
    made.write(
      "dist/browser/index.js",
      `export const documentModels=[]; export const indexes={};
       export const manifest={name:"${packageName}"};`,
    );
    expect((await checkEntries(manifest)).join("\n")).toMatch(
      /browser.*root.*indexRestrictions/,
    );
  }, 120_000);
  it("builds a package-only plan and never claims complete coverage for an external family", async () => {
    useInstalledTasks(made);
    await buildPackage(
      { ...args, release: true, against: "absence.json" },
      { checkDefinitions: true },
    );
    const manifest = parseIndexManifest(
      JSON.parse(made.read("dist/index-manifest.json")),
    );
    expect(manifest.plans).toHaveLength(1);
    expect(manifest.plans[0].coverage).toEqual([
      {
        documentType: "example/task",
        coveredVersions: [1],
        inventory: "unknown",
      },
    ]);
    expect(manifest.sourceEvidence.packages).toContainEqual({
      name: "task-source",
      version: "3.2.1",
    });
    expect(verifyRelease(made.root).decision).toBe("approved");
    const metadata = "node_modules/task-source/package.json";
    made.write(metadata, made.read(metadata).replace("3.2.1", "3.2.2"));
    expect(verifyRelease(made.root)).toMatchObject({
      decision: "stale",
      reasons: [expect.stringContaining("task-source")],
    });
    made.write(metadata, made.read(metadata).replace('"version":"3.2.2",', ""));
    const unpinned = parseDefinitionCheckReport(
      JSON.parse((await check(made.root, true)).stdout),
    );
    expect(unpinned.status).toBe("invalid");
    expect(
      unpinned.diagnostics
        .filter((d) => d.code === "PH-DM-INDEX-SOURCE")
        .map((d) => d.message),
    ).toContainEqual(expect.stringContaining("task-source"));
  }, 120_000);

  it.each([
    [undefined, 1, "PH-DM-INDEX-COMPATIBILITY"],
    ["missing.json", 2, "PH-CONFIG-SOURCE-INVALID"],
  ] as const)(
    "refuses an unverifiable baseline %s before replacing output",
    async (against, exitCode, code) => {
      const barrel = made.read("document-models/index.ts");
      made.write("dist/previous.txt", "still live");
      const build = buildPackage({ ...args, release: true, against });
      await expect(build).rejects.toMatchObject({ exitCode });
      await expect(build).rejects.toThrow(code);
      expect(made.read("document-models/index.ts")).toBe(barrel);
      expect(made.read("dist/previous.txt")).toBe("still live");
      expect(existsSync(join(made.root, "dist/index-manifest.json"))).toBe(
        false,
      );
      expect(
        existsSync(join(made.root, ".ph/build/release-approval.json")),
      ).toBe(false);
    },
    120_000,
  );
  it.each(["entry", "folder"] as const)(
    "packs and approves the binding declared in the subgraphs %s",
    async (layout) => {
      publishTasks(made, layout);
      await buildPackage(
        { ...args, release: true, against: "absence.json" },
        { checkDefinitions: true },
      );
      const manifest = parseIndexManifest(
        JSON.parse(made.read("dist/index-manifest.json")),
      );
      expect(manifest.publications).toHaveLength(1);
      expect(manifest.publications[0]).toMatchObject({
        subgraph: "tasks",
        coordinate: "TaskQueries.named",
        target: ["example/task", 1, "byTitle"],
        binding: {
          scope: { driveId: "container" },
          audience: "project.members",
        },
      });
      expect(verifyRelease(made.root).decision).toBe("approved");
    },
    120_000,
  );
  it("approves the packed catalog and its independently verified baseline", async () => {
    await buildPackage(
      { ...args, release: true, against: "absence.json" },
      { checkDefinitions: true },
    );
    const manifest = parseIndexManifest(
      JSON.parse(made.read("dist/index-manifest.json")),
    );
    const read = parseReleaseApproval(
      made.read(".ph/build/release-approval.json"),
    );
    if (read.kind !== "found") throw new TypeError(read.reason);
    const approval = read.approval.indexes;
    expect(approval?.manifestDigest).toMatch(/^sha256:/);
    expect(approval?.baselineDigest).toMatch(/^sha256:/);
    expect(approval).toMatchObject({
      catalogDigest: manifest.catalogDigest,
      baseline: {
        kind: "powerhouse.index-baseline",
        state: "absent",
        packageName,
      },
    });
    expect(verifyRelease(made.root)).toEqual({
      decision: "approved",
      reasons: [],
    });
    const other = structuredClone(registration);
    vi.stubEnv("PH_INDEX_RELEASE_LINE", "preview");
    expect(verifyRelease(made.root)).toMatchObject({
      decision: "stale",
      reasons: [expect.stringContaining("release line")],
    });
    vi.stubEnv("PH_INDEX_RELEASE_LINE", "default");
    other.packages[0].registration.evidenceRef = "different-authority";
    writeFileSync(made.authority, JSON.stringify(other));
    expect(verifyRelease(made.root)).toMatchObject({
      decision: "stale",
      reasons: [expect.stringContaining("baseline")],
    });
    writeFileSync(made.authority, JSON.stringify(registration));
    expect(verifyRelease(made.root).decision).toBe("approved");
    made.write(
      "dist/index-manifest.json",
      JSON.stringify({ ...manifest, releaseLine: "other" }),
    );
    expect(verifyRelease(made.root).decision).toBe("stale");
  }, 120_000);

  it.each([
    [
      "browser/document-models/index.js",
      "export const indexes={};",
      "browser index collection",
    ],
    [
      "node/document-models/index.mjs",
      "export const indexes={};",
      "node index collection",
    ],
    [
      "types/document-models/index.d.ts",
      "export declare const indexes:any; export declare const TaskV1:any;",
      "declarations",
    ],
  ])(
    "rejects a replaced %s and rolls back every generated entry",
    async (file, bytes, diagnostic) => {
      const barrel = made.read("document-models/index.ts");
      const stored = made.read("powerhouse.manifest.json");
      made.write("dist/previous.txt", "keep me");
      await expect(
        buildPackage(args, {
          checkDefinitions: true,
          steps: [
            ...standardBuildSteps,
            {
              id: "replace-staged-entry",
              after: ["stylesheet"],
              run: ({ session }) => {
                writeFileSync(join(session.stage(), file), bytes);
                return Promise.resolve();
              },
            },
          ],
        }),
      ).rejects.toThrow(
        `PH-DM-INDEX-EXPORT: The ${diagnostic === "declarations" ? "staged document model declarations" : diagnostic}`,
      );
      expect(made.read("document-models/index.ts")).toBe(barrel);
      expect(made.read("powerhouse.manifest.json")).toBe(stored);
      expect(made.read("dist/previous.txt")).toBe("keep me");
      expect(existsSync(join(made.root, "dist/index-manifest.json"))).toBe(
        false,
      );
      expect(
        existsSync(join(made.root, ".ph/build/release-approval.json")),
      ).toBe(false);
    },
    120_000,
  );
  it("restores both generated package roots when a later build step fails", async () => {
    const banner = "// This file is auto-generated and updated by codegen\n";
    const before = banner + "export const documentModels = [];\n";
    const files = ["index.ts", "reactor/index.ts"];
    for (const file of files) made.write(file, before);
    await expect(
      buildPackage(args, {
        checkDefinitions: true,
        steps: [
          ...standardBuildSteps,
          {
            id: "interrupt-after-generation",
            after: ["index-barrels"],
            run: () => {
              for (const file of files)
                expect(made.read(file)).toContain("indexes");
              return Promise.reject(
                new Error("interrupted after generating package entries"),
              );
            },
          },
        ],
      }),
    ).rejects.toThrow("interrupted after generating package entries");
    expect(files.map(made.read)).toEqual([before, before]);
  }, 60_000);

  it("preserves edits to authored package roots when a checked build fails", async () => {
    const files = ["index.ts", "reactor/index.ts"];
    const edit = "export const custom = 2;\n";
    made.write(files[0], "export const custom = 1;\n");
    made.write(
      files[1],
      'export const note = "This file is auto-generated and updated by codegen";\n',
    );
    await expect(
      buildPackage(args, {
        checkDefinitions: true,
        steps: [
          ...standardBuildSteps,
          {
            id: "edit-custom-entries",
            after: ["index-barrels"],
            run: () => {
              for (const file of files) {
                expect(made.read(file)).not.toContain("indexes");
                made.write(file, edit);
              }
              return Promise.reject(new Error("build failed after edit"));
            },
          },
        ],
      }),
    ).rejects.toThrow("build failed after edit");
    expect(files.map(made.read)).toEqual([edit, edit]);
  }, 60_000);

  it("checks custom package and browser Reactor entries against the packed catalog", async () => {
    await buildPackage(args, { checkDefinitions: true });
    const manifest = parseIndexManifest(
      JSON.parse(made.read("dist/index-manifest.json")),
    );
    const metadata = JSON.parse(made.read("package.json")) as {
      exports: Record<string, Record<string, string>>;
    };
    metadata.exports["./reactor"] = {
      browser: "./dist/browser/reactor/index.js",
    };
    made.write("package.json", JSON.stringify(metadata));
    const app = (base: string, name: string, include: boolean, items: string) =>
      `import * as models from "${base}";
      export const manifest = { name: "${name}" };
      export const documentModels = [${items}];
      ${include ? "export const indexes = models.indexes;" : ""}`;
    const root = "dist/browser/index.js";
    const worker = "dist/browser/reactor/index.js";
    made.write(
      root,
      app("./document-models/index.js", packageName, true, "models.TaskV1"),
    );
    made.write(
      worker,
      app("../document-models/index.js", packageName, true, "models.TaskV1"),
    );
    expect(await checkEntries(manifest)).toEqual([]);
    made.write(
      root,
      app("./document-models/index.js", packageName, false, "models.TaskV1"),
    );
    made.write(
      worker,
      app("../document-models/index.js", "wrong-name", true, ""),
    );
    const failures = (await checkEntries(manifest)).join("\n");
    expect(failures).toMatch(/browser.*root.*indexes/);
    expect(failures).toMatch(/browser.*reactor.*manifest.name/);
    expect(failures).toMatch(/browser.*reactor.*example\/task@1/);
  }, 120_000);

  it("resolves the packed public exports even when the expected build files still exist", async () => {
    await buildPackage(args, { checkDefinitions: true });
    const manifest = parseIndexManifest(
      JSON.parse(made.read("dist/index-manifest.json")),
    );
    const metadata = JSON.parse(made.read("package.json")) as {
      exports: Record<string, Record<string, string>>;
    };
    const targets = metadata.exports["./document-models"];
    const check = async (entry: Record<string, unknown>) => {
      made.write(
        "package.json",
        JSON.stringify({
          ...metadata,
          exports: { "./document-models": entry },
        }),
      );
      return checkEntries(manifest);
    };
    expect(await check(targets)).toEqual([]);
    const { browser: _, ...nodeOnly } = targets;
    expect(await check(nodeOnly)).toContainEqual(
      expect.stringMatching(/browser.*\.\/document-models/u),
    );
    made.write("dist/types/stale.d.ts", "export declare const indexes: never;");
    expect(
      await check({ ...targets, types: "./dist/types/stale.d.ts" }),
    ).toContainEqual(expect.stringMatching(/types.*\.\/document-models/u));
    expect(
      await check({
        browser: {
          types: "./dist/types/stale.d.ts",
          default: targets.browser,
        },
        types: targets.types,
        node: targets.node,
      }),
    ).toContainEqual(expect.stringMatching(/types.*\.\/document-models/u));
    expect(
      await check({
        types: targets.types,
        browser: null,
        node: targets.node,
        default: targets.browser,
      }),
    ).toContainEqual(expect.stringMatching(/browser.*\.\/document-models/u));
  }, 120_000);
  it("generates and verifies a typed model and package collection against both runtime targets", async () => {
    const build = await buildPackage(args, { checkDefinitions: true });
    expect(build.typesOk).toBe(true);
    const manifest = parseIndexManifest(
      JSON.parse(made.read("dist/index-manifest.json")),
    );
    expect(manifest.plans.map((p) => p.id)).toEqual([
      [packageName, "byOpen"],
      ["example/task", 1, "byTitle"],
    ]);
    expect(made.read("dist/types/document-models/index.d.ts")).toContain(
      "indexes",
    );
    const checked = parseDefinitionCheckReport(
      JSON.parse((await check(made.root, true)).stdout),
    );
    const inspected = parseDefinitionInspectionReport(
      JSON.parse((await inspect(made.root, true)).stdout),
    );
    expect(checked.status).toBe("ok");
    expect(checked.definitions.find((d) => d.kind === "package")?.digest).toBe(
      manifest.catalogDigest,
    );
    expect(inspected.catalogDigest).toBe(manifest.catalogDigest);
    const directory = "dist/types/document-models";
    const declaration = directory + "/index.d.ts";
    made.write(directory + "/actual.d.ts", made.read(declaration));
    const checkKey = async (type: string) => {
      made.write(
        declaration,
        `
        export * from "./actual.js";
        export declare const TaskV1: { indexes: {
          byTitle: import("document-model").IndexHandle<{
            documentId:string; branch:string; key:readonly [${type}];
          }> & {source:"model"; kind:"ordered"; mode:"document"; version:1; name:"byTitle"};
        }};
      `,
      );
      return verifyIndexDeclarations(join(made.root, declaration), manifest);
    };
    expect(await checkKey("string")).toEqual([]);
    expect(await checkKey("any")).toContainEqual(
      expect.stringContaining("Key"),
    );
  }, 120_000);

  it.each([true, false])(
    "binds selectors to both bundles with checkDefinitions=%s and omits source from the manifest",
    async (checkDefinitions) => {
      made.write(modelFile, selector);
      made.write(
        "index.ts",
        `// This file is auto-generated and updated by codegen
      export const manifest={name:"${packageName}"};
      export {documentModels} from "./document-models/document-models.js";`,
      );
      made.write(
        "indexes/index.ts",
        byOpen
          .replace("{defineIndex}", "{defineIndex,from}")
          .replace(
            "task:TaskV1",
            "task:from(TaskV1.indexes.byFlag,hit=>({open:hit.key[0]}))",
          )
          .replace('["task.open","task.title"]', '["task.open"]'),
      );
      await buildPackage(args, { checkDefinitions });
      const manifest = parseIndexManifest(
        JSON.parse(made.read("dist/index-manifest.json")),
      );
      expect(manifest.selectors).toHaveLength(1);
      const nested = manifest.plans.find((plan) => plan.id.length === 2);
      const model = manifest.plans.find((plan) => plan.id.length === 3);
      expect(nested?.plan.dependencies[0].index?.planDigest).toEqual(
        model?.plan.planDigest,
      );
      expect(nested?.requiredCapabilities).toContain("isolatedSelectors");
      expect(nested?.operators).toContainEqual({
        name: "selector",
        version: 1,
      });
      expect(manifest.plans.find((p) => p.id.length === 3)?.plan).toMatchObject(
        {
          selector: {
            revision: 1,
            programDigest: manifest.selectors[0].programDigest,
          },
        },
      );
      expect(await checkEntries(manifest)).toEqual([]);
      made.write(
        "dist/browser/index.js",
        `import * as models from "./document-models/index.js";
      export const manifest={name:"${packageName}"};
      export const documentModels=[models.TaskV1];
      export const indexes=models.indexes;
      export const indexSelectorPrograms=[];`,
      );
      expect((await checkEntries(manifest)).join("\n")).toMatch(
        /browser.*root.*indexSelectorPrograms/,
      );
      expect(JSON.stringify(manifest)).not.toContain("=>");
      expect(JSON.stringify(manifest)).not.toContain(made.root);
    },
    120_000,
  );
});
