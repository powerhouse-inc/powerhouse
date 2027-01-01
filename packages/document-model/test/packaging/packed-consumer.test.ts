import { execFileSync } from "node:child_process";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join, relative, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

const PACKAGES = join(import.meta.dirname, "..", "..", "..");
const WORKSPACE = [
  { name: "document-model", root: join(PACKAGES, "document-model") },
  { name: "@powerhousedao/shared", root: join(PACKAGES, "shared") },
];
const TSC = join(
  dirname(createRequire(import.meta.url).resolve("typescript/package.json")),
  "bin",
  "tsc",
);

type Manifest = {
  exports: Record<string, Record<string, string>>;
  dependencies?: Record<string, string>;
  peerDependencies?: Record<string, string>;
};

let scratch: string | undefined;
let consumer: string;
let installed: Manifest;

// Match an isolated install. Hoisting shared or Kysely hides declarations
// that only work if a consumer can import a transitive dependency directly.
const nodeModule = (name: string, from = consumer) =>
  join(from, "node_modules", ...name.split("/"));
const packed = (name: string) =>
  name === "document-model"
    ? nodeModule(name)
    : nodeModule(name, nodeModule("document-model"));

function resolvedFrom(from: string, name: string): string | undefined {
  for (let directory = from; ; directory = dirname(directory)) {
    const candidate = join(directory, "node_modules", ...name.split("/"));
    if (existsSync(join(candidate, "package.json"))) {
      return realpathSync.native(candidate);
    }
    if (dirname(directory) === directory) return undefined;
  }
}

function link(name: string, target: string, from = consumer): void {
  const at = nodeModule(name, from);
  if (existsSync(at)) return;
  mkdirSync(dirname(at), { recursive: true });
  symlinkSync(target, at, process.platform === "win32" ? "junction" : "dir");
}

beforeAll(() => {
  scratch = realpathSync.native(mkdtempSync(join(tmpdir(), "dm-packed-")));
  consumer = join(scratch, "consumer");
  mkdirSync(consumer);
  writeFileSync(
    join(consumer, "package.json"),
    `${JSON.stringify({ name: "packed-consumer", private: true, type: "module" })}\n`,
  );
  for (const { name, root } of WORKSPACE) {
    const tarballs = join(scratch, "tarballs", name);
    mkdirSync(tarballs, { recursive: true });
    // pnpm pack rewrites workspace: ranges, as the release does.
    execFileSync("pnpm", ["pack", "--pack-destination", tarballs], {
      cwd: root,
      stdio: "ignore",
      shell: process.platform === "win32",
    });
    const [tarball] = readdirSync(tarballs);
    mkdirSync(packed(name), { recursive: true });
    // Relative POSIX paths: GNU tar reads a drive letter's colon as a remote
    // host and a backslash as part of the name.
    const tarPath = (path: string) =>
      relative(scratch!, path).split(sep).join("/");
    execFileSync(
      "tar",
      [
        "-xzf",
        tarPath(join(tarballs, tarball)),
        "--strip-components=1",
        "-C",
        tarPath(packed(name)),
      ],
      { cwd: scratch },
    );
  }
  for (const { name, root } of WORKSPACE) {
    const manifest = JSON.parse(
      readFileSync(join(packed(name), "package.json"), "utf8"),
    ) as Manifest;
    if (name === "document-model") installed = manifest;
    for (const dependency of Object.keys({
      ...manifest.dependencies,
      ...manifest.peerDependencies,
    })) {
      const target = resolvedFrom(root, dependency);
      if (target !== undefined) link(dependency, target, packed(name));
    }
  }
  const types = resolvedFrom(WORKSPACE[0].root, "@types/node");
  if (types !== undefined) link("@types/node", types);
}, 300_000);

afterAll(() => {
  if (scratch !== undefined) rmSync(scratch, { recursive: true, force: true });
});

function packageOf(url: string): string | undefined {
  if (!url.startsWith("file:")) return undefined;
  const file = fileURLToPath(url);
  if (!existsSync(file)) return undefined;
  const path = realpathSync.native(file);
  const inside = path.split(`${sep}node_modules${sep}`);
  if (inside.length === 1) return undefined;
  const [scope, base] = inside[inside.length - 1].split(sep);
  return scope.startsWith("@") ? `${scope}/${base}` : scope;
}

function run(
  source: string,
  conditions: readonly string[] = [],
): {
  readonly value: unknown;
  readonly packages: readonly string[];
  readonly builtinImporters: readonly string[];
} {
  const file = join(consumer, `run-${Math.random().toString(36).slice(2)}.mjs`);
  writeFileSync(
    file,
    `import { registerHooks } from "node:module";
const resolved = [];
registerHooks({
  resolve(specifier, context, nextResolve) {
    const result = nextResolve(specifier, context);
    resolved.push([result.url, context.parentURL]);
    return result;
  },
});
const value = await (async () => {
${source}
})();
process.stdout.write(JSON.stringify({ value, resolved }));
`,
  );
  const stdout = execFileSync(
    process.execPath,
    [...conditions.map((condition) => `--conditions=${condition}`), file],
    { cwd: consumer, encoding: "utf8" },
  );
  const { value, resolved } = JSON.parse(stdout) as {
    value: unknown;
    resolved: [string, string | undefined][];
  };
  const sorted = (names: (string | undefined)[]) =>
    [...new Set(names.filter((name) => name !== undefined))].sort();
  return {
    value,
    packages: sorted(resolved.map(([url]) => packageOf(url))),
    builtinImporters: sorted(
      resolved
        .filter(([url]) => url.startsWith("node:"))
        .map(([, parent]) => (parent ? packageOf(parent) : undefined)),
    ),
  };
}

const GRAPHQL = /^(graphql|@graphql-tools\/.*|@apollo\/.*)$/;

describe("the packed document-model", () => {
  it("ships a standalone selector host and runs the same artifact in offline preview", () => {
    const { value } = run(`
const {IndexSelectorHost} = await import("document-model/index-selector-host");
const {defineDocumentModel, materialize, ph, markModelIndexSelector, projectModelIndex, sealIndexSelectorProgram} = await import("document-model");
const {previewIndex} = await import("document-model/tooling");
const program = sealIndexSelectorProgram({
  id:["test/packed",1,"byScore","select"], revision:1, toolchain:"packed",
  body:["array",[["get",["slot",0],["literal","score"]]]],
});
const review = defineDocumentModel({
  name:"Review",id:"test/packed",extension:"review",version:1,description:"",author:{name:"Test"},
  scopes:{global:{schema:ph.object("ReviewState",{fields:{score:ph.Int({required:true})}}),initialValue:{score:81}}},
});
const Review = materialize(review.version({
  modules:[],
  indexes:({index,doc})=>({
    byScore:index.compute({
      key:[ph.Int({required:true})],revision:1,inputs:{score:doc.state.global.score},
      select:markModelIndexSelector(() => { throw new Error("Called package code"); }, program.programDigest),
    }),
  }),
}));
const handle = Review.indexes.byScore;
const doc = Review.utils.createDocument();
const programs = [program];
const host = new IndexSelectorHost();
try {
  await host.start(programs);
  const projection = await projectModelIndex(handle, doc, {selectorExecutor:host.bind(programs)});
  const {id,branch,documentType} = doc.header;
  const fixture = {header:{id,branch,documentType}, state:{document:{version:1},global:doc.state.global}};
  const preview = await previewIndex(handle, fixture, undefined, {programs});
  const limited = await previewIndex(handle, fixture, undefined, {programs,selectorLimits:{outputBytes:2}});
  return {active:host.available, live:projection.entries[0].key, preview:preview.status === "ok" ? preview.entries[0].key : preview, failure:limited.diagnostics[0]?.code};
} finally {
  await host.shutdown();
}
`);
    expect(value).toEqual({
      active: true,
      live: [81],
      preview: [81],
      failure: "PH-DM-INDEX-LIMIT",
    });
  }, 30_000);
  it("contains every file its exports map names but those of ./test, which its build does not emit", () => {
    const missing = Object.entries(installed.exports).flatMap(
      ([subpath, conditions]) =>
        Object.entries(conditions)
          .filter(([condition]) => condition !== "source")
          .filter(
            ([, target]) =>
              !existsSync(join(nodeModule("document-model"), target)),
          )
          .map(([condition, target]) => `${subpath} ${condition} ${target}`),
    );

    expect(missing).toEqual([
      "./test import ./dist/test/index.js",
      "./test types ./dist/test/index.d.ts",
    ]);
  });

  it("loads the model, scalars and general tooling without GraphQL or a compiler", () => {
    const { value, packages } = run(`
const model = await import("document-model");
const tooling = await import("document-model/tooling");
const scalars = await import("document-model/scalars");
return {
  model: typeof model.baseCreateDocument,
  authoring: typeof model.defineDocumentModel,
  scalars: typeof scalars.defineScalar,
  tooling: Object.keys(tooling).length > 0,
};`);

    expect(value).toEqual({
      model: "function",
      authoring: "function",
      scalars: "function",
      tooling: true,
    });
    expect(packages).toContain("document-model");
    expect(packages).toContain("@powerhousedao/shared");
    expect(packages.filter((name) => GRAPHQL.test(name))).toEqual([]);
    expect(packages).not.toContain("typescript");
    expect(packages).not.toContain("typescript-5.9");
  });

  it("resolves index declarations through the dedicated Node entry", () => {
    const { value } = run(`
const {createIndexDeclarationResolver} = await import("document-model/tooling/index-declarations");
const resolve = createIndexDeclarationResolver({
  root: process.cwd(),
  files: new Map(),
  imports: new Map(),
});
return resolve({fileName: "missing.ts", start: 0, end: 1}) === undefined;`);
    expect(value).toBe(true);
  });

  it("imports under browser conditions with no Node built-in of its own and no GraphQL implementation", () => {
    const { value, packages, builtinImporters } = run(
      `const model = await import("document-model");
return typeof model.baseCreateDocument;`,
      ["browser"],
    );

    expect(value).toBe("function");
    expect(packages).toContain("document-model");
    expect(packages.filter((name) => GRAPHQL.test(name))).toEqual([]);
    // Node applies its own "node" condition too, so a dependency with a Node
    // variant still picks it here; a bundler would not.
    expect(builtinImporters).toEqual(["@noble/hashes", "fflate"]);
  });

  it("emits Node and browser declarations for consumers with exported index helpers", () => {
    writeFileSync(
      join(consumer, "node-consumer.ts"),
      `import { baseCreateDocument, ph, type PHDocument } from "document-model";
import { defineScalar } from "document-model/scalars";
import { IndexSelectorHost } from "document-model/index-selector-host";
import * as tooling from "document-model/tooling";
import { createIndexDeclarationResolver } from "document-model/tooling/index-declarations";

export const create: typeof baseCreateDocument = baseCreateDocument;
export const host = new IndexSelectorHost({ timeoutMs: 1000 });
export type Document = PHDocument;
export const toolingExports: readonly string[] = Object.keys(tooling);
export const resolveDeclaration = createIndexDeclarationResolver({
  root: process.cwd(), files: new Map(), imports: new Map(),
});
export const scalar: typeof defineScalar = defineScalar;
// @ts-expect-error the authoring types resolve, so a wrong option is refused
ph.String({ required: "yes" });
`,
    );
    writeFileSync(
      join(consumer, "browser-consumer.ts"),
      `import { baseCreateDocument, type PHDocument } from "document-model";
import { IndexSelectorHost } from "document-model/index-selector-host";

export const create: typeof baseCreateDocument = baseCreateDocument;
export const host = new IndexSelectorHost();
export type Document = PHDocument;
`,
    );
    writeFileSync(
      join(consumer, "helpers.ts"),
      `import { defineDocumentModel, ph, type ModelIndexContextOf } from "document-model";

const model = defineDocumentModel({
  name: "Report", id: "test/report", version: 1,
  extension: "report", description: "", author: { name: "Test" },
  scopes: {
    global: {
      schema: ph.object("ReportState", { fields: {
        score: ph.Int({ required: true }),
        tags: ph.list(ph.String({ required: true }), { required: true }),
        note: ph.String(),
        risk: ph.ref(ph.enum("Risk", { values: ["higher", "low"] }), { required: true }),
      } }),
      initialValue: { score: 0, tags: [], note: null, risk: "low" },
    },
  },
});
type Context = ModelIndexContextOf<typeof model>;
const level = ph.enum("Level", { values: ["higher", "low"] });

export const scoreRef = ({ doc }: Context) => doc.state.global.score;
export const tagsRef = ({ doc }: Context) => doc.state.global.tags;
export const riskRef = ({ doc }: Context) => doc.state.global.risk;
export const isHigh = ({ doc, eb }: Context) => eb(doc.state.global.score, ">", 80);
export const priority = ({ doc, eb }: Context) =>
  eb.case().when(doc.state.global.score, ">", 80).then("higher" as const).else("low" as const).end();
export const expressions = ({ eb }: Context) => eb;
export const builder = ({ index }: Context) => index;
export const isNew = (context: Context) => context.eb.or([isHigh(context), context.eb(context.doc.state.global.score, "=", 0)]);
export const label = ({ eb }: Context) => eb.val("label");
export const nullableRef = ({ doc }: Context) => doc.state.global.note;
export const stateRef = ({ doc }: Context) => doc.state.global;

export const byScore = ({ doc, index }: Context) =>
  index(doc.state.global.score).order(["desc"]);
export const byTag = ({ doc, index }: Context) => index.each(doc.state.global.tags);
export const byLevel = ({ doc, index }: Context) =>
  index.compute({
    key: [level],
    inputs: { score: doc.state.global.score },
    revision: 1,
    select: ({ score }) => [score > 80 ? "higher" : "low"],
  });

export const compute = ({ index }: Context) => index.compute;
export const computeMany = ({ index }: Context) => index.computeMany;
export const startCase = ({ eb }: Context) => eb.case;
export const caseBuilder = ({ eb }: Context) => eb.case();
export const casePredicate = ({ doc, eb }: Context) =>
  eb.case().when(doc.state.global.score, ">", 80);
export const firstArm = ({ doc, eb }: Context) =>
  eb.case().when(doc.state.global.score, ">", 80).then("higher" as const);
export const bothArms = ({ doc, eb }: Context) =>
  eb.case().when(doc.state.global.score, ">", 80).then("higher" as const).else("low" as const);
export const simpleCase = ({ doc, eb }: Context) => eb.case(doc.state.global.score);
export const each = ({ index }: Context) => index.each;
export const path = ({ index }: Context) => index.path;
export const match = ({ index }: Context) => index.match;
export const pairs = ({ index }: Context) => index.pairs;
export const coalesce = ({ eb }: Context) => eb.fn.coalesce;

function invalid({ doc, index }: Context) {
  // @ts-expect-error local state is absent on this model
  index(doc.state.local.score);
  // @ts-expect-error the score must use a declared field
  index(doc.state.global.unknown);
}
`,
    );
    const config = (name: string, options: object, include: string) =>
      writeFileSync(
        join(consumer, name),
        JSON.stringify({
          compilerOptions: {
            target: "ES2022",
            lib: ["ES2022", "DOM"],
            strict: true,
            declaration: true,
            emitDeclarationOnly: true,
            noEmitOnError: true,
            outDir: "types",
            skipLibCheck: true,
            ...options,
          },
          include: [include, "helpers.ts"],
        }),
      );
    config(
      "tsconfig.node.json",
      { module: "NodeNext", moduleResolution: "NodeNext", types: ["node"] },
      "node-consumer.ts",
    );
    config(
      "tsconfig.browser.json",
      {
        module: "Preserve",
        moduleResolution: "bundler",
        customConditions: ["browser"],
        types: [],
      },
      "browser-consumer.ts",
    );

    for (const project of ["tsconfig.node.json", "tsconfig.browser.json"]) {
      let output = "";
      try {
        execFileSync(process.execPath, [TSC, "-p", project], {
          cwd: consumer,
          encoding: "utf8",
        });
      } catch (error) {
        output = String((error as { stdout?: string }).stdout ?? error);
      }
      expect(output, project).toBe("");
    }
  }, 120_000);
});
