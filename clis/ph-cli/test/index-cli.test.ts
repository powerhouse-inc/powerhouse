import {
  existsSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { readProjectDefinitions } from "@powerhousedao/codegen/utils";
import {
  parseDefinitionCheckReport,
  parseDefinitionInspectionReport,
  type IndexManifest,
} from "document-model/tooling";
import { runModelCheck } from "../src/services/model/check.js";
import { runModelInspect } from "../src/services/model/inspect.js";
import { prepareIndexReview } from "../src/services/model/indexes.js";
import {
  indexProject,
  modelFile,
  packageName,
  task,
  selector,
  registration,
  absent,
  byOpen,
  publishTasks,
} from "./index-project.js";

let made: ReturnType<typeof indexProject>;
beforeEach(() => {
  made = indexProject();
  vi.stubEnv("PH_INDEX_RELEASE_HISTORY", made.authority);
  vi.stubEnv("PH_INDEX_RELEASE_LINE", "default");
});
afterEach(() => {
  vi.unstubAllEnvs();
  made.dispose();
});

async function model(
  command: "check" | "inspect",
  args: {
    release?: boolean;
    prepack?: boolean;
    selector?: string;
    indexProfile?: string;
    against?: string;
    json?: boolean;
  } = {},
) {
  let stdout = "";
  let stderr = "";
  const streams = {
    out: (text: string) => {
      stdout += text;
    },
    err: (text: string) => {
      stderr += text;
    },
  };
  const run = command === "check" ? runModelCheck : runModelInspect;
  const code = await run(
    { json: true, ...args },
    { projectRoot: made.root, streams },
  );
  if (args.json !== false && stdout) {
    expect(stdout.trim().split("\n")).toHaveLength(1);
    expect(stdout).not.toContain(made.root);
  }
  return { code, stdout, stderr };
}

async function manifest() {
  return readProjectDefinitions(made.root, async (project) => {
    const review = await prepareIndexReview(project, {});
    expect(review.diagnostics.filter((d) => d.severity === "error")).toEqual(
      [],
    );
    return review.manifest!;
  });
}

function accepted(
  manifests: readonly IndexManifest[],
  migrations: readonly object[] = [],
) {
  writeFileSync(
    made.authority,
    JSON.stringify({
      ...registration,
      packages: [
        {
          ...registration.packages[0],
          accepted: manifests,
          migrations,
        },
      ],
    }),
  );
}

const initial = { release: true, against: "absence.json" };

describe("index reports from unbuilt packages", () => {
  it.each([
    ["authored statements", 'export {TaskV1} from "./task/index.js";'],
    [
      "authored statements alongside a valid placeholder",
      'export const indexSelectorPrograms: readonly import("document-model").IndexSelectorProgram[] = []; export const extra = 1;',
    ],
    ["a modified placeholder", "export const indexSelectorPrograms = [{}];"],
    ["a mutable placeholder", "export let indexSelectorPrograms = [];"],
    [
      "duplicate placeholders",
      "export const indexSelectorPrograms = []; export const indexSelectorPrograms = [];",
    ],
  ])(
    "reports %s before a selector build and leaves the entry alone",
    async (_, text) => {
      made.write(modelFile, selector);
      const path = "document-models/index.ts";
      made.write(path, text);
      const result = await model("check");
      expect(result.code, result.stdout).toBe(1);
      const report = parseDefinitionCheckReport(JSON.parse(result.stdout));
      const issue = report.diagnostics.find(
        (d) => d.code === "PH-DM-INDEX-EXPORT",
      );
      expect(issue?.source?.specifier).toBe("./" + path);
      expect(issue?.repair).toContain("ph generate document-model --all");
      expect(readFileSync(join(made.root, path), "utf8")).toBe(text);
    },
    30_000,
  );

  it("allows generation before the first build and checks the export for release", async () => {
    made.write(modelFile, selector);
    const path = "document-models/index.ts";
    const edited = await model("check");
    expect(edited.code, edited.stdout).toBe(0);
    const pending = await model("check", initial);
    expect(pending.code, pending.stdout).toBe(1);
    expect(pending.stdout).toContain("PH-DM-INDEX-EXPORT");
    made.write(
      path,
      'export const indexSelectorPrograms: readonly import("document-model").IndexSelectorProgram[] = [];',
    );
    const generated = await model("check", initial);
    expect(generated.stdout).not.toContain("PH-DM-INDEX-EXPORT");
    expect(generated.code, generated.stdout).toBe(0);
  }, 60_000);

  it("retains the compiler's primary selector diagnostic without inventing a second missing program", async () => {
    made.write(
      modelFile,
      selector.replace("({open})=>[open]", "()=>[Date.now() > 0]"),
    );
    const result = await model("check");
    expect(result.stdout, result.stderr).toContain(
      "powerhouse.definition-check",
    );
    const report = parseDefinitionCheckReport(JSON.parse(result.stdout));
    expect(result.code).toBe(1);
    expect(report.diagnostics.map((d) => d.code)).toEqual([
      "PH-DM-INDEX-SELECTOR",
    ]);
    expect(report.diagnostics[0].path).toContain("byFlag");
    expect(report.diagnostics[0].source?.specifier).toBe("./" + modelFile);
    expect(report.definitions.some((d) => d.kind === "package")).toBe(false);
    const invalid = parseDefinitionInspectionReport(
      JSON.parse((await model("inspect")).stdout),
    );
    expect(invalid.status).toBe("invalid");
    expect(invalid.catalogDigest).toBeUndefined();
    expect(invalid.changes).toEqual([]);
  });
  it("withholds the package catalog when a model error prevents loading an index used by a subgraph", async () => {
    publishTasks(made, "entry");
    const entry = "subgraphs/index.ts";
    made.write(
      entry,
      made
        .read(entry)
        .replace(
          'import {TaskV1} from "../document-models/task/index.js"',
          'import {byOpen} from "../indexes/index.js"',
        )
        .replace('scope:{drive:"container"},', "")
        .replace(
          'TaskV1.indexes.byTitle,keyNames:["title"]',
          'byOpen,keyNames:["open"]',
        ),
    );
    const inspect = async () =>
      parseDefinitionInspectionReport(
        JSON.parse((await model("inspect")).stdout),
      );
    const before = await inspect();
    expect(before.diagnostics).toEqual([]);
    expect(before.publications).toMatchObject([
      { target: [packageName, "byOpen"] },
    ]);
    const original = made.read(modelFile);
    made.write(
      modelFile,
      'const names = {title:"byTitle"}; const alias = names; alias.title = "byTitle";\n' +
        original.replace("byTitle:index", "[names.title]:index"),
    );
    const result = await model("check");
    const check = parseDefinitionCheckReport(JSON.parse(result.stdout));
    const broken = await inspect();
    expect(result.code).toBe(1);
    for (const report of [check, broken]) {
      expect(report.status).toBe("invalid");
      expect(report.diagnostics.map((d) => d.code)).toEqual([
        "PH-DM-INDEX-REFERENCE",
      ]);
    }
    expect(check.definitions.some((item) => item.kind === "package")).toBe(
      false,
    );
    expect(check.indexRequirements).toBeUndefined();
    expect(broken.catalogDigest).toBeUndefined();
    expect(broken.changes).toEqual([]);
    made.write(modelFile, original);
    expect(await inspect()).toEqual(before);
  }, 60_000);
  it("checks a real typed subgraph and reports its wire argument mappings and required audiences", async () => {
    publishTasks(made, "entry");
    const inspected = await model("inspect");
    const report = parseDefinitionInspectionReport(
      JSON.parse(inspected.stdout),
    );
    expect(report.diagnostics).toEqual([]);
    expect(report.publications).toEqual([
      expect.objectContaining({
        subgraph: "tasks",
        coordinate: "TaskQueries.named",
        target: ["example/task", 1, "byTitle"],
        wireNames: ["title"],
        positions: [0],
        codecs: ["text-v1"],
        example: {
          container: { slot: "driveId", type: "DriveId", required: true },
          eq: { title: "example" },
        },
      }),
    ]);
    expect(report.publications?.[0].signature).toMatch(/^sha256:/);
    expect(inspected.code).toBe(0);
    const checked = await model("check", initial);
    const check = parseDefinitionCheckReport(JSON.parse(checked.stdout));
    expect(check.diagnostics).toEqual([]);
    expect(check.indexRequirements).toMatchObject({
      audiences: ["project.members"],
      publications: [["tasks", "TaskQueries.named"]],
    });
    expect(checked.code).toBe(0);
    const { capabilities, limits, publications } = check.indexRequirements!;
    const profile = (fields: readonly (readonly string[])[]) =>
      made.write(
        "deployment.json",
        JSON.stringify({
          formatVersion: 1,
          capabilities,
          limits,
          indexes: {
            audiences: { "project.members": { policy: "tasks", version: 1 } },
            routes: [{ kind: "graphql", fields }],
          },
        }),
      );
    const deploy = { ...initial, indexProfile: "deployment.json" };
    profile(publications);
    expect((await model("check", deploy)).code).toBe(0);
    profile([["tasks", "TaskQueries.removed"]]);
    const disallowed = await model("check", deploy);
    expect(disallowed.code).toBe(1);
    const messages = parseDefinitionCheckReport(JSON.parse(disallowed.stdout))
      .diagnostics.filter((d) => d.code === "PH-DM-INDEX-BINDING")
      .map((d) => d.message);
    expect(messages).toContainEqual(
      expect.stringContaining("TaskQueries.removed"),
    );
    expect(messages).toContainEqual(
      expect.stringContaining("TaskQueries.named"),
    );
  }, 45_000);
  it("warns when an imported latest alias rebinds to a different version", async () => {
    made.write("indexes/index.ts", byOpen.replaceAll("TaskV1", "Task"));
    const before = await manifest();
    expect(before.plans.find((p) => p.id.length === 2)?.latestAliases).toEqual([
      "Task",
    ]);
    accepted([before]);
    made.write("previous.json", JSON.stringify(before));
    made.write(
      modelFile,
      task.replaceAll("TaskV1", "TaskV2").replace("version:1", "version:2"),
    );
    const inspected = await model("inspect", { against: "previous.json" });
    const report = parseDefinitionInspectionReport(
      JSON.parse(inspected.stdout),
    );
    expect(
      report.diagnostics
        .filter(
          (d) => d.code === "PH-DM-INDEX-COVERAGE" && d.severity === "warning",
        )
        .map((d) => d.message),
    ).toContainEqual(expect.stringContaining("latest alias Task"));
  }, 45_000);
  it("checks a verified first installation, prints unverified edit impact and supports a pinned selection", async () => {
    const edit = await model("inspect");
    expect(edit.code).toBe(0);
    const report = parseDefinitionInspectionReport(JSON.parse(edit.stdout));
    expect(report.changes?.map((c) => c.change)).toEqual([
      "unverified",
      "unverified",
    ]);
    const first = await model("inspect", { against: initial.against });
    const compared = parseDefinitionInspectionReport(JSON.parse(first.stdout));
    expect(compared.changes).toHaveLength(2);
    for (const change of compared.changes ?? []) {
      expect(change).toMatchObject({
        beforeDigest: null,
        change: "added",
        causes: ["inventory"],
        actions: ["backfill"],
      });
    }
    const release = await model("check", initial);
    expect(release.code).toBe(0);
    const check = parseDefinitionCheckReport(JSON.parse(release.stdout));
    expect(check.profile).toBe("release");
    expect(check.definitions.find((d) => d.kind === "package")?.digest).toBe(
      compared.catalogDigest,
    );
    const selected = await model("inspect", { selector: "example/task@1" });
    expect(selected.code).toBe(0);
    const partial = parseDefinitionInspectionReport(
      JSON.parse(selected.stdout),
    );
    expect(partial.definition?.model.name).toBe("Task");
    expect(partial).not.toHaveProperty("packageIndexes");
    expect(partial).not.toHaveProperty("publications");
    expect(partial).not.toHaveProperty("changes");
    const human = await model("inspect", { json: false });
    expect(human.stdout).toContain("TaskV1.indexes.byTitle");
    expect(human.stdout).toContain("indexes.byOpen");
    expect(human.stdout).toContain("verifyBaseline");
    expect(existsSync(made.dist)).toBe(false);
  }, 60_000);

  it("distinguishes absent verification from unreadable configuration and never imports baseline code", async () => {
    const missing = await model("check", { release: true });
    expect(missing.code).toBe(1);
    expect(JSON.parse(missing.stdout)).toMatchObject({
      status: "invalid",
      diagnostics: [
        expect.objectContaining({ code: "PH-DM-INDEX-COMPATIBILITY" }),
      ],
    });
    for (const args of [
      { against: "not-here.json" },
      { indexProfile: "not-here.json" },
    ]) {
      const result = await model("check", { release: true, ...args });
      expect(result.code).toBe(2);
      expect(parseDefinitionCheckReport(JSON.parse(result.stdout)).status).toBe(
        "failed",
      );
    }
    made.write(
      "old.js",
      `import {writeFileSync} from "node:fs";writeFileSync(${JSON.stringify(join(made.root, "ran"))},"unexpected");`,
    );
    const malformed = await model("check", {
      release: true,
      against: "old.js",
    });
    expect(malformed.code).toBe(1);
    expect(existsSync(join(made.root, "ran"))).toBe(false);
    expect(
      (
        await model("inspect", {
          selector: "example/task@1",
          against: initial.against,
        })
      ).code,
    ).toBe(2);
    expect(
      (await model("check", { prepack: true, against: initial.against })).code,
    ).toBe(2);
    expect(
      (await model("check", { prepack: true, indexProfile: "profile.json" }))
        .code,
    ).toBe(2);
  }, 60_000);

  it("identifies the independent history setting when the supplied baseline cannot be verified", async () => {
    vi.stubEnv("PH_INDEX_RELEASE_HISTORY", undefined);
    const result = await model("check", initial);
    expect(result.code).toBe(1);
    const report = parseDefinitionCheckReport(JSON.parse(result.stdout));
    const issue = report.diagnostics.find(
      (item) => item.code === "PH-DM-INDEX-COMPATIBILITY",
    );
    expect(issue?.repair).toContain("PH_INDEX_RELEASE_HISTORY");
  }, 30_000);

  it("refuses self-issued absence, aliases into the candidate and unsupported release lines", async () => {
    const local = join(made.root, "self.json");
    made.write("self.json", JSON.stringify(registration));
    vi.stubEnv("PH_INDEX_RELEASE_HISTORY", local);
    expect((await model("check", initial)).code).toBe(1);
    symlinkSync(made.root, made.authority + ".link", "junction");
    vi.stubEnv(
      "PH_INDEX_RELEASE_HISTORY",
      join(made.authority + ".link", "self.json"),
    );
    expect((await model("check", initial)).code).toBe(1);
    vi.stubEnv("PH_INDEX_RELEASE_HISTORY", made.authority);
    vi.stubEnv("PH_INDEX_RELEASE_LINE", "next");
    expect((await model("check", initial)).code).toBe(1);
    vi.stubEnv("PH_INDEX_RELEASE_LINE", "default");
    made.write(
      "absence.json",
      JSON.stringify({ ...absent, evidenceRef: "self-declared" }),
    );
    expect((await model("check", initial)).code).toBe(1);
    made.write("absence.json", JSON.stringify(absent));
    const preIndex = {
      ...registration.packages[0],
      registration: { kind: "pre-index", evidenceRef: absent.evidenceRef },
    };
    writeFileSync(
      made.authority,
      JSON.stringify({ ...registration, packages: [preIndex] }),
    );
    expect((await model("check", initial)).code).toBe(1);
    writeFileSync(
      made.authority,
      JSON.stringify({
        ...registration,
        packages: [
          {
            ...preIndex,
            registration: {
              ...preIndex.registration,
              operations: ["Query.task"],
            },
          },
        ],
      }),
    );
    expect((await model("check", initial)).code).toBe(0);
  }, 60_000);

  it("requires the latest accepted manifest and explicit evidence for removal of the last plan", async () => {
    const first = await manifest();
    made.write("previous.json", JSON.stringify(first));
    accepted([first]);
    const equal = await model("inspect", { against: "previous.json" });
    expect(
      parseDefinitionInspectionReport(JSON.parse(equal.stdout)).changes?.map(
        (c) => c.change,
      ),
    ).toEqual(["unchanged", "unchanged"]);
    expect((await model("check", initial)).code).toBe(1);
    const second = { ...first, packageVersion: "1.0.1" };
    accepted([first, second]);
    expect(
      (await model("check", { release: true, against: "previous.json" })).code,
    ).toBe(1);
    made.write("previous.json", JSON.stringify(second));
    rmSync(join(made.root, "indexes"), { recursive: true });
    rmSync(join(made.root, "document-models/task"), { recursive: true });
    expect((await model("check", { release: true })).code).toBe(1);
    const unauthorized = await model("check", {
      release: true,
      against: "previous.json",
    });
    expect(unauthorized.code).toBe(1);
    const removal = await model("inspect", { against: "previous.json" });
    const report = parseDefinitionInspectionReport(JSON.parse(removal.stdout));
    expect(report.changes).toHaveLength(2);
    for (const change of report.changes ?? [])
      expect(change).toMatchObject({
        change: "removed",
        afterDigest: null,
        actions: ["migrateConsumers", "drain", "retire"],
      });
    accepted(
      [first, second],
      [
        {
          from: second.catalogDigest,
          to: report.catalogDigest,
          evidenceRef: "drain-complete",
        },
      ],
    );
    const allowed = await model("check", {
      release: true,
      against: "previous.json",
    });
    expect(allowed.code).toBe(0);
    expect(JSON.parse(allowed.stdout)).toMatchObject({
      status: "ok",
      definitions: [{ kind: "package", key: packageName }],
    });
  }, 60_000);

  it("binds deployment capabilities, plan-wide audience and routes, including a missing profile", async () => {
    made.write(
      modelFile,
      task.replace(
        "index(doc.state.global.title)",
        'index(doc.state.global.title).access({audience:"finance"})',
      ),
    );
    const edited = await model("check");
    const report = parseDefinitionCheckReport(JSON.parse(edited.stdout));
    expect(report.indexRequirements?.audiences).toEqual(["finance"]);
    const profile = {
      formatVersion: 1,
      indexes: {
        routes: [{ kind: "typed", plans: [["example/task", 1, "byTitle"]] }],
        audiences: { finance: { policy: "finance-readers", version: 1 } },
      },
      capabilities: report.indexRequirements!.capabilities,
      limits: {},
    };
    made.write("profile.json", JSON.stringify(profile));
    const args = { indexProfile: "profile.json" };
    expect((await model("check", args)).code).toBe(0);
    made.write(
      "profile.json",
      JSON.stringify({
        ...profile,
        indexes: {
          routes: [{ kind: "typed", plans: [[packageName, "unknown"]] }],
          audiences: {},
        },
        capabilities: [],
      }),
    );
    const invalid = await model("check", args);
    expect(invalid.code).toBe(1);
    expect(
      parseDefinitionCheckReport(JSON.parse(invalid.stdout)).diagnostics.map(
        (d) => d.code,
      ),
    ).toEqual(
      expect.arrayContaining(["PH-DM-INDEX-BINDING", "PH-DM-INDEX-CAPABILITY"]),
    );
  }, 60_000);

  it("rejects modified semantics under a retired revision and accepts an exact artifact rollback", async () => {
    made.write(modelFile, selector);
    const first = await manifest();
    expect(first.selectors).toHaveLength(1);
    made.write(
      modelFile,
      selector
        .replace("=>[open]", "=>[!open]")
        .replace("revision:1", "revision:2"),
    );
    const next = await manifest();
    expect(first.catalogDigest).not.toBe(next.catalogDigest);
    made.write(modelFile, task);
    const retired = await manifest();
    accepted([first, next, retired]);
    made.write("previous.json", JSON.stringify(retired));
    made.write(modelFile, selector.replace("=>[open]", "=>[!open]"));
    const rejected = await model("check", { against: "previous.json" });
    expect(rejected.code).toBe(1);
    expect(
      parseDefinitionCheckReport(JSON.parse(rejected.stdout)).diagnostics.map(
        (d) => d.code,
      ),
    ).toContain("PH-DM-INDEX-REVISION");
    made.write(modelFile, selector);
    const rollback = await model("check", { against: "previous.json" });
    expect(rollback.code).toBe(0);
    const edited = await model("inspect", { against: "previous.json" });
    const changed = parseDefinitionInspectionReport(JSON.parse(edited.stdout));
    expect(changed.changes?.map((c) => c.change)).toEqual([
      "unchanged",
      "added",
      "removed",
    ]);
  }, 60_000);

  it("classifies rebindings separately from storage changes and contract changes", async () => {
    const previous = await manifest();
    made.write("previous.json", JSON.stringify(previous));
    accepted([previous]);
    const change = async () =>
      parseDefinitionInspectionReport(
        JSON.parse(
          (await model("inspect", { against: "previous.json" })).stdout,
        ),
      ).changes?.[0];
    made.write(
      "indexes/index.ts",
      byOpen.replace(
        'name:"byOpen"',
        'name:"byOpen",access:{audience:"private"}',
      ),
    );
    expect(await change()).toMatchObject({
      change: "rebind",
      causes: ["policy"],
      actions: ["rebind"],
    });
    made.write(
      "indexes/index.ts",
      byOpen.replace('name:"byOpen"', 'name:"byOpen",execution:"materialized"'),
    );
    expect(await change()).toMatchObject({
      change: "rebuild",
      causes: ["storage"],
      actions: ["rebuild"],
    });
    made.write(
      "indexes/index.ts",
      byOpen.replace('key:["open"]', 'key:["title"]'),
    );
    expect(await change()).toMatchObject({
      change: "breaking",
      actions: ["rebuild", "migrateConsumers"],
    });
    expect(
      (await model("check", { release: true, against: "previous.json" })).code,
    ).toBe(1);
  }, 60_000);
});
