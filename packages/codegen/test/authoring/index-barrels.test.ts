import { checkMigrationSourcePaths } from "document-model/tooling";
import { linkProjectFile } from "../project-links.js";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";
import { selectorProgramExport } from "../../src/codegen/index-selectors/program-export.js";
import { checkIndexSelectorEntry } from "../../src/codegen/index-selectors/check-entry.js";
import { regenerateDocumentModelBarrels } from "../../src/codegen/document-model-generation.js";
import { loadDocumentModelInventory } from "../../src/file-builders/document-model/document-model-inventory.js";
import {
  createPackage,
  removePackage,
  importSource,
  read,
  typeCheck,
  writeConfig,
  writeLegacyModel,
} from "./package.js";

let root: string;
const barrel = "document-models/index.ts";
function put(file: string, contents: string) {
  const path = join(root, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, contents);
}
beforeEach(async () => {
  root = await createPackage();
});
afterEach(() => removePackage(root));

const model = `import {defineDocumentModel,materialize,ph} from "document-model";
const task=defineDocumentModel({
  id:"acme/task",name:"Task",description:"",version:1,extension:"task",
  author:{name:"Acme",website:null},
  scopes:{global:{schema:ph.object("TaskState",{fields:{
    title:ph.String({required:true}),open:ph.Boolean({required:true})
  }}),initialValue:{title:"",open:false}}},
});
export const TaskV1=materialize(task.version({modules:[],indexes:({doc,index})=>({
  byTitle:index(doc.state.global.title),
})}));
export const Task=TaskV1;`;
const declaration = `import {defineIndex as plan} from "document-model";
import {TaskV1} from "../models/task/index.js";
export const byOpen=plan({
  name:"byOpen",sources:{task:TaskV1},
  query:({db})=>db.selectFrom("task").select(["task.open","task.title"]),
  key:["open"],
});`;
const restriction = `export const indexRestrictions=[{documentType:"acme/task",version:1,deny:[["header","name"]]}] as const;`;
const changed = async () => {
  await regenerateDocumentModelBarrels(root);
  const first = read(root, barrel);
  await regenerateDocumentModelBarrels(root);
  expect(read(root, barrel)).toBe(first);
  return first;
};

describe("model registration during migration and generation", () => {
  const entry = "models/task/index.ts";
  const setup = model
    .slice(0, model.indexOf("export const TaskV1"))
    .replace(
      "defineDocumentModel,",
      "defineDocumentModel,defineDocumentModelFamily,",
    );
  const version = "const v1=task.version({modules:[]});";
  const family =
    'const family=materialize(defineDocumentModelFamily({versions:[v1],upgradeManifest:{documentType:"acme/task",supportedVersions:[1],latestVersion:1,upgrades:{}}}));';
  const preview = () =>
    checkMigrationSourcePaths({
      configFile: join(root, "powerhouse.config.json"),
    });
  beforeEach(() => writeConfig(root, { documentModelsDir: "./models" }));

  it.each([
    ["incomplete", '{"compilerOptions":{"paths":'],
    ["inherited", '{"extends":"./base.json"}'],
    ["missing base", '{"extends":"./absent.json"}'],
    ["circular", '{"extends":"./tsconfig.json"}'],
    ["scalar paths", '{"compilerOptions":{"paths":"./lib"}}'],
    ["invalid base URL", '{"compilerOptions":{"baseUrl":42}}'],
    ["invalid target list", '{"compilerOptions":{"paths":{"lib":null}}}'],
    ["string target", '{"compilerOptions":{"paths":{"lib":"./lib"}}}'],
    ["invalid member", '{"compilerOptions":{"paths":{"lib":["./lib",false]}}}'],
  ])(
    "reports %s tsconfig paths before migration and accepts a repair",
    async (_, config) => {
      put(entry, model);
      put("tsconfig.json", config);
      put("base.json", '{"compilerOptions":{"paths":');
      const diagnostics = await preview();
      expect(diagnostics).toHaveLength(1);
      const [issue] = diagnostics;
      expect(issue).toMatchObject({
        code: "PH-CONFIG-SOURCE-INVALID",
        source: { specifier: "./tsconfig.json" },
      });
      expect(issue.message).toContain("tsconfig.json");
      expect(issue.repair).toContain("tsconfig.json");
      put(
        "tsconfig.json",
        '{ /* valid JSONC */ "compilerOptions":{"paths":{"lib":["./lib"]}},}',
      );
      expect(await preview()).toEqual([]);
    },
  );

  it.each([
    ["workspace", "../../tsconfig.base.json"],
    ["absolute", "../common/拡張.json"],
    ["local", "./größe/basis"],
    ["package", "@studio/編輯/base"],
  ])(
    "names a missing %s config without exposing the absolute checkout",
    async (kind, name) => {
      put(entry, model);
      put(
        "tsconfig.json",
        JSON.stringify({
          extends: kind === "absolute" ? join(root, name) : name,
        }),
      );
      const [issue] = await preview();
      expect(issue.code).toBe("PH-CONFIG-SOURCE-INVALID");
      expect(issue.message).toContain(name);
      expect(issue.message).not.toContain(root);
    },
  );

  it("recovers when the last missing parent of a solution config is added", async () => {
    put(entry, model);
    put(
      "tsconfig.json",
      '{"extends":["./base","./other"],"files":[],"references":[{"path":"./app"}]}',
    );
    put("base.json", '{"extends":"./shared"}');
    put("other.json", '{"compilerOptions":{"strict":true}}');
    const diagnostics = await preview();
    expect(diagnostics).toHaveLength(1);
    expect(diagnostics[0].message).toContain("base.json");
    expect(diagnostics[0].message).not.toContain(root);
    put("shared.json", '{"compilerOptions":{"paths":{"lib":["./lib"]}}}');
    expect(await preview()).toEqual([]);
  });

  it.each([
    ["modules", "export const models=family.modules;"],
    ["array element", "export const Task=family.modules[0];"],
    ["zero-based lookup", "export const Task=family.modules.at(0);"],
    ["last element", "export const Task=family.modules.at(-1);"],
    ["spread", "export const models=[...family.modules];"],
    ["destructuring", "export const {modules,upgradeManifest}=family;"],
    ["nested", "export const {modules:[Task]}=family;"],
    ["rest", "export const {upgradeManifest,...rest}=family;"],
  ])("loads a family exported through %s", async (_, exported) => {
    put(entry, setup + version + family + exported);
    expect(await preview()).toEqual([]);
    await changed();
  });

  it.each([
    ["map", "export const models=[v1].map(v=>materialize(v));"],
    [
      "chaining",
      "export const models=[materialize(v1)].filter(Boolean).concat([]);",
    ],
    [
      "reducer",
      "export const models=[v1].reduce((out,v)=>[...out,materialize(v)],[]);",
    ],
    ["push", "export const models=[]; models.push(materialize(v1));"],
    [
      "loop",
      "export const models=[];for (const v of [v1]) models.push(materialize(v));",
    ],
    [
      "append helper",
      "export const models=[];const add=v=>models.push(materialize(v));add(v1);",
    ],
    [
      "object assignment",
      "export const models={};Object.assign(models,{Task:materialize(v1)});",
    ],
    ["assigned collection", "export let models; models=[materialize(v1)];"],
    [
      "await",
      "async function build(){return materialize(v1)} export const Task=await build();",
    ],
    [
      "object result",
      "const build=()=>({model:materialize(v1)}); export const {model:Task}=build();",
    ],
    ["optional fallback", "export const Task=null ?? materialize(v1);"],
    [
      "parameter",
      "const build=({v})=>materialize(v); export const Task=build({v:v1});",
    ],
    [
      "static field",
      "class Holder {static task=materialize(v1)} export const Task=Holder.task;",
    ],
    ["let", "let definition=v1; export const Task=materialize(definition);"],
  ])("loads a runtime collection using %s", async (_, body) => {
    put(entry, setup + version + body);
    expect(await preview()).toEqual([]);
    await changed();
  });

  it.each(["namespace", "dynamic import"])(
    "loads a collection assembled from a %s",
    async (kind) => {
      put("models/task/version.ts", model);
      put(
        entry,
        kind === "namespace"
          ? 'import * as version from "./version.js"; export const models={...version};'
          : 'export const models={...await import("./version.js")};',
      );
      expect(await preview()).toEqual([]);
      await changed();
    },
  );

  it.each([
    [
      "map",
      "const first=materialize(v1);export const models=[v1].map(v=>materialize(v));",
    ],
    [
      "factory",
      "const load=()=>materialize(v1);export const Task=load();const other=load();",
    ],
    [
      "family",
      'const spec=defineDocumentModelFamily({versions:[v1],upgradeManifest:{documentType:"acme/task",supportedVersions:[1],latestVersion:1,upgrades:{}}}); const first=materialize(spec);export const Task=materialize(spec).at(1);',
    ],
  ])(
    "accepts another materialization of the same definition (%s)",
    async (_, body) => {
      put(entry, setup + version + body);
      expect(await preview()).toEqual([]);
      await changed();
    },
  );

  const indexedVersion =
    "const v1=task.version({modules:[],indexes:({doc,index})=>({byTitle:index(doc.state.global.title)})});";
  it.each([
    [
      "family",
      "const local=materialize(v1);",
      "export const {modules}=family;",
    ],
    ["version", "", "export const Task=materialize(v1);"],
    [
      "version copied with metadata",
      "const m=materialize(v1);",
      'export const Task=Object.assign({label:"copy"},m);',
    ],
    [
      "version in a registry",
      "const tasks=new Map();",
      'tasks.set("first",materialize(v1)); export const models=[...tasks.values()];',
    ],
    [
      "version through a collector",
      "",
      "export const models=[v1].map(v=>materialize(v));",
    ],
    [
      "version through a direct map callback",
      "",
      "export const models=[v1].map(materialize);",
    ],
    [
      "version through a renamed Array.from callback",
      "const build=materialize;",
      "export const models=Array.from([v1],build);",
    ],
    [
      "version through a flatMap callback",
      "",
      "export const models=[v1].flatMap(materialize);",
    ],
    [
      "class registry",
      "",
      "class R {models=[];add(m){this.models.push(m)}list(){return this.models}};const r=new R;r.add(family.at(1));export const models=r.list();",
    ],
    [
      "private registry field",
      "",
      "class R {#models=[];add(m){this.#models.push(m)}list(){return this.#models}};const r=new R;r.add(family.at(1));export const models=r.list();",
    ],
    [
      "object registry",
      "",
      "const r={models:[],add(m){this.models.push(m)},list(){return this.models}};r.add(family.at(1));export const models=r.list();",
    ],
    [
      "populated field",
      "",
      "const r={models:[],list(){return this.models}};r.models.push(family.at(1));export const models=r.list();",
    ],
    [
      "registry with its own map method",
      "",
      "class R {models=[];add(m){this.models.push(m)}map(){return this.models}};const r=new R;r.add(family.at(1));export const models=r.map();",
    ],
    [
      "constructed registry",
      "",
      "class R {constructor(m){this.models=[m]}list(){return this.models}};const r=new R(family.at(1));export const models=r.list();",
    ],
    [
      "mapped registry field",
      "",
      "const r={data:[v1],list(){return this.data.map(materialize)}};export const models=r.list();",
    ],
    [
      "direct argument of a method",
      "",
      "class R {get(m){return [m]}};const r=new R;export const models=r.get(family.at(1));",
    ],
    [
      "mapped collection returned by a method",
      "",
      "const r={data:[v1], list(){return this.data.map(x=>materialize(x))}};export const models=r.list();",
    ],
    [
      "same family twice",
      family.replace("const family=", "const local="),
      "export const Task=family.at(1);",
    ],
    ["version before family", "export const Task=materialize(v1);", ""],
  ])(
    "recognizes a shared version when exporting the %s",
    async (_, before, after) => {
      put(entry, setup + indexedVersion + before + family + after);
      expect(await preview()).toEqual([]);
      await changed();
    },
  );

  it("recognizes a shared version in a complete upgrade family but preserves the family boundary", async () => {
    const v2 =
      setup
        .slice(setup.indexOf("const task="))
        .replace("const task=", "const second=")
        .replace("version:1,", "version:2,") +
      "const v2=second.version({modules:[]});";
    const pair = family
      .replace("[v1]", "[v1,v2]")
      .replace(
        "[1],latestVersion:1,upgrades:{}",
        "[1,2],latestVersion:2,upgrades:{v2:{toVersion:2,upgradeReducer:doc=>doc}}",
      );
    const source = setup + indexedVersion + v2 + pair;
    put(entry, source + "const local=materialize(v1); export {family};");
    expect(await preview()).toEqual([]);
    const before = await changed();

    put(
      entry,
      source + "export const TaskV1=materialize(v1), TaskV2=family.at(2);",
    );
    await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
      "PH-PKG-DEFINITION-UNREGISTERED",
    );
    expect(read(root, barrel)).toBe(before);
  });

  it("keeps a different token out of the exported one-member family", async () => {
    put(
      entry,
      setup +
        indexedVersion +
        family +
        "const other=task.version({modules:[]});export const Task=Object.assign({unpublished:v1},materialize(other));",
    );
    expect(await preview()).toContainEqual(
      expect.objectContaining({ code: "PH-PKG-DEFINITION-UNREGISTERED" }),
    );
  });

  it.each([
    "Object.assign({},materialize(pick(other,v1)))",
    "Object.assign({task:materialize(v1)}, {task:materialize(other)})",
    "Object.assign({},Object.assign({task:materialize(v1)},{task:materialize(other)}))",
    "({map(){return [materialize(other)]},extra:v1}).map(materialize)",
    "({data:[other],extra:v1,list(){return this.data.map(materialize)}}).list()",
    "[pick(other,v1)].map(materialize)",
    "Array.from([other],materialize,v1)",
    "Object.assign({label:'copy'}, {task:materialize(pick(other,v1))})",
    "Object.assign({},materialize(other), {unpublished:v1})",
  ])("does not materialize a discarded version in %s", async (expression) => {
    put(
      entry,
      setup +
        indexedVersion +
        family +
        "const other=task.version({modules:[]});const pick=(a,b)=>a;export const models=" +
        expression +
        ";",
    );
    expect(await preview()).toContainEqual(
      expect.objectContaining({ code: "PH-PKG-DEFINITION-UNREGISTERED" }),
    );
    await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
      "PH-PKG-DEFINITION-UNREGISTERED",
    );
  });

  it("distinguishes independent tokens at the same version in a one-member family", async () => {
    const source =
      setup + indexedVersion + family + "export const Task=family.at(1);";
    put(entry, source);
    const before = await changed();
    put(
      entry,
      source +
        "const other=materialize(task.version({modules:[],indexes:({doc,index})=>({byTitle:index(doc.state.global.open)})}));",
    );
    await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
      "PH-PKG-DEFINITION-UNREGISTERED",
    );
    expect(read(root, barrel)).toBe(before);
  });

  it("does not merge independent version definitions with different indexes", async () => {
    put(entry, setup + version + "export const Task=materialize(v1);");
    const before = await changed();
    put(
      entry,
      setup +
        version +
        "export const Task=materialize(v1);const lost=materialize(task.version({modules:[],indexes:({doc,index})=>({byTitle:index(doc.state.global.title)})}));",
    );
    await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
      "acme/task@1",
    );
    expect(read(root, barrel)).toBe(before);
  });

  it("checks the complete id of a computed declaration", async () => {
    put(entry, model.replace('"acme/task"', '"acme/"+ "task"'));
    expect(await preview()).toEqual([]);
    await changed();
  });

  it("checks every call to the same builder with different arguments", async () => {
    const book = setup
      .slice(setup.indexOf("const task="))
      .replaceAll("Task", "Book")
      .replaceAll("task", "book");
    const build = "const build=({input})=>materialize(input);";
    const source =
      setup +
      version +
      book +
      build +
      "const a=build({input:v1});const b=build({input:book.version({modules:[]})});";
    put(entry, source + "export const models=[a,b];");
    expect(await preview()).toEqual([]);
    const before = await changed();
    put(entry, source + "export const models=[a,b].filter(item=>item===a);");
    expect(await preview()).toEqual([]);
    await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
      "PH-PKG-DEFINITION-UNREGISTERED",
    );
    expect(read(root, barrel)).toBe(before);
    put(entry, source + "export {a};export const getBook=()=>b;");
    expect(await preview()).toContainEqual(
      expect.objectContaining({ code: "PH-PKG-DEFINITION-UNREGISTERED" }),
    );
  });

  it.each(["local builder", "mutable alias", "inline builder"])(
    "keeps the existing barrel after an unexported %s call",
    async (kind) => {
      const builder =
        kind === "local builder"
          ? 'import {define} from "../../lib/define.js";'
          : kind === "inline builder"
            ? "const define=opts=>defineDocumentModel(opts);"
            : "let define=defineDocumentModel;";
      put(
        "lib/define.ts",
        'import {defineDocumentModel} from "document-model"; export const define=(options)=>defineDocumentModel(options);',
      );
      const other = setup
        .slice(setup.indexOf("const task="))
        .replace("defineDocumentModel(", "define(")
        .replaceAll("Task", "Book")
        .replaceAll("task", "book");
      const source =
        model +
        "\n" +
        builder +
        other +
        "const Book=materialize(book.version({modules:[]}));";
      put(entry, source + "export {Book};");
      expect(await preview()).toEqual([]);
      const before = await changed();
      put(entry, source);
      expect(await preview()).toContainEqual(
        expect.objectContaining({ code: "PH-PKG-DEFINITION-UNREGISTERED" }),
      );
      await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
        "PH-PKG-DEFINITION-UNREGISTERED",
      );
      expect(read(root, barrel)).toBe(before);
    },
  );

  const config = setup.slice(
    setup.indexOf("defineDocumentModel({") + "defineDocumentModel(".length,
    setup.lastIndexOf(");"),
  );
  const factory = `import {defineDocumentModel,materialize,ph} from "document-model";
    export function make(v, key="acme/task"){
      const config={...${config},id:key,version:v};
      return materialize(defineDocumentModel(config).version({modules:[],indexes:({doc,index})=>({byTitle:index(doc.state.global.title)})}));
    }`;

  it.each([
    [
      "filtered versions",
      "export const models=[1,2].map(v=>make(v)).filter(m=>m.version===1);",
      "acme/task@2",
    ],
    [
      "filtered ids",
      'export const models=["task","book"].map(key=>make(1,"acme/"+key)).slice(0,1);',
      "acme/book@1",
    ],
    [
      "second helper call",
      "export const Task=make(1);const Lost=make(2);",
      "acme/task@2",
    ],
    [
      "duplicate instance",
      "export const Task=make(1);const Lost=make(1);",
      "acme/task@1",
    ],
    [
      "different id",
      'export const Task=make(1);const Lost=make(1,"acme/book");',
      "acme/book@1",
    ],
  ])(
    "compares every creation to the actual exports (%s)",
    async (_, code, identity) => {
      put("lib/factory.ts", factory);
      const from = 'import {make} from "../../lib/factory.js";';
      put(
        entry,
        from + "export const TaskV1=make(1);export const TaskV2=make(2);",
      );
      const before = await changed();
      expect(before).toContain("TaskV2");
      put(entry, from + code);
      if (code.includes("const Lost="))
        expect(await preview()).toContainEqual(
          expect.objectContaining({ code: "PH-PKG-DEFINITION-UNREGISTERED" }),
        );
      await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
        identity,
      );
      expect(read(root, barrel)).toBe(before);
    },
  );

  it("refuses an unexported computed version of a separately materialized model", async () => {
    const second = setup
      .slice(setup.indexOf("const task="))
      .replace("const task=", "const other=")
      .replace("version:1", "version:Number('2')");
    const contents =
      model + second + "const TaskV2=materialize(other.version({modules:[]}));";
    put(entry, contents + "export {TaskV2};");
    const before = await changed();
    put(entry, contents);
    await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
      "acme/task@2",
    );
    expect(read(root, barrel)).toBe(before);
  });

  it.each([
    [
      "forEach",
      "export const models=[];family.modules.forEach(m=>models.push(m));",
    ],
    [
      "computed key",
      "export const models={};family.modules.forEach(m=>{models['V'+m.version]=m});",
    ],
    [
      "entries",
      "export const models=[];Object.entries(family.modules).forEach(([k,m])=>models.push(m));",
    ],
    [
      "map",
      "const map=new Map();map.set('t',family.at(1));export const models=[...map.values()];",
    ],
    [
      "set",
      "const set=new Set();set.add(family.at(1));export const models=[...set];",
    ],
    [
      "class",
      "class Store {items=[];add(m){this.items.push(m)}}const s=new Store;s.add(family.at(1));export const models=s.items;",
    ],
    [
      "generator",
      "function* built(){yield* family.modules}export const models=[...built()];",
    ],
    [
      "property",
      "export const models={};Object.defineProperty(models,'Task',{value:family.at(1),enumerable:true});",
    ],
    [
      "callback",
      "const models=[];function visit(cb){for(const m of family.modules)cb(m)}visit(m=>models.push(m));export {models};",
    ],
    [
      "rest",
      "function collect(...list){return list}export const models=collect(...family.modules);",
    ],
    [
      "chained map",
      "const r=new Map(); r.set('empty',null).set('one',family.at(1)); export const models=[...r.values()];",
    ],
    [
      "chained set",
      "const r=new Set(); r.add(null).add(family.at(1)); export const models=[...r];",
    ],
    [
      "class register",
      "class Register{items=[];register(m){this.items.push(m)}} const r=new Register();r.register(family.at(1));export const models=r.items;",
    ],
    [
      "object register",
      "const r={items:[],register(m){this.items.push(m)}};r.register(family.at(1));export const models=r.items;",
    ],
    [
      "aliased Map",
      "const r=new Map(); const alias=r; alias['set']('one',family.at(1));export const all=[...r.values()];",
    ],
    [
      "object method",
      "const r={items:[],publish(m){this.items.push(m)}};r.publish(family.at(1));export const list=r.items;",
    ],
    ["nested", "const tag=x=>x;export const models=tag(tag(family.modules));"],
  ])("supports a runtime registry constructed by %s", async (_, code) => {
    put(entry, setup + version + family + code);
    expect(await preview()).toEqual([]);
    await changed();
    const inventory = await loadDocumentModelInventory(root);
    expect(inventory.documentModels).toHaveLength(1);
  });

  it("ignores an inactive helper without calling it", async () => {
    put(entry, model + "const make=opt=>defineDocumentModel(opt);");
    expect(await preview()).toEqual([]);
    await changed();
  });

  it.each([
    'cfg.id="acme/task";cfg.version=1;',
    'Object.assign(cfg,{id:"acme/task",version:1});',
    'const alias=cfg; alias.id="acme/task"; alias.version=1;',
    'function configure(value){value.id="acme/task";value.version=1;} configure(cfg);',
  ])(
    "resolves the final identity for indexed models with %s",
    async (edits) => {
      const initial = config
        .replace("acme/task", "draft/task")
        .replace("version:1", "version:7");
      put(
        entry,
        model.replace(
          `const task=defineDocumentModel(${config})`,
          `const cfg=${initial}; ${edits} const task=defineDocumentModel(cfg)`,
        ),
      );
      expect(await preview()).toEqual([]);
      expect(await changed()).toContain("TaskV1");
    },
  );
  it("uses the final identity of a model configured before declaration", async () => {
    put(
      entry,
      model.replace(
        `defineDocumentModel(${config})`,
        `(()=>{const cfg=${config.replace("acme/task", "draft/task")};cfg.id="acme/task";return defineDocumentModel(cfg)})()`,
      ),
    );
    expect(await preview()).toEqual([]);
    await changed();
  });

  function aliasPackage() {
    put(
      "package.json",
      JSON.stringify({
        name: "@acme/things",
        type: "module",
        dependencies: { "document-model": "*", "@powerhousedao/shared": "*" },
        imports: {
          "#models": "document-model",
          "#core": "document-model/core",
          "#common": "@powerhousedao/shared/definition",
        },
      }),
    );
  }

  it("resolves a package alias within its scope and leaves a local helper with factory names untouched", async () => {
    aliasPackage();
    put(
      "lib/package.json",
      JSON.stringify({ type: "module", imports: { "#models": "./util.ts" } }),
    );
    put(
      "lib/util.ts",
      "export const defineDocumentModel = x=>x;export const materialize=x=>x;",
    );
    put(
      "lib/check.ts",
      'import * as util from "#models";util.defineDocumentModel({});util.materialize("label");',
    );
    put(
      entry,
      model.replace('"document-model"', '"#models"') +
        '\nimport "../../lib/check.js";',
    );
    expect(await preview()).toEqual([]);
    await changed();
  });

  it.each([
    ...["#models", "#core", "#common"].map((specifier) => [
      `package alias ${specifier}`,
      `import {defineDocumentModel,materialize,ph} from "${specifier}";`,
    ]),
    [
      "dynamic package alias",
      'const {defineDocumentModel,materialize,ph}=await import("#" + "models");',
    ],
    [
      "core",
      'import { defineDocumentModel, materialize, ph } from "document-model/core";',
    ],
    [
      "shared",
      'import { defineDocumentModel, materialize, ph } from "@powerhousedao/shared/definition";',
    ],
    [
      "dynamic",
      'const { defineDocumentModel, materialize, ph }=await import("document-" + "model");',
    ],
    [
      "escaped",
      String.raw`import { defineDocumentModel, materialize, ph } from "\x64ocument-model";`,
    ],
  ])(
    "checks every creation from a %s import without replacing shared factory identities",
    async (_, imports) => {
      aliasPackage();
      put(
        "lib/factory.ts",
        factory.replace(factory.split("\n")[0], imports) +
          "export {defineDocumentModel, materialize};",
      );
      const source =
        model +
        `
      import {make,defineDocumentModel as define, materialize as build} from "../../lib/factory.js";
      if(define!==defineDocumentModel || build!==materialize) throw Error("factory identity changed");
    `;
      put(entry, source + "export const models=[2,3].map(v=>make(v));");
      const before = await changed();
      put(
        entry,
        source + "export const models=[2,3].map(v=>make(v)).slice(0,1);",
      );
      await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
        "acme/task@3",
      );
      expect(read(root, barrel)).toBe(before);
    },
  );

  it.each([
    ["map", "export const all=[1].map(v=>make(v));"],
    ["named callback", "const run=v=>make(v); export const all=[1].map(run);"],
    ["Array.from", "export const all=Array.from([1],v=>make(v));"],
    ["wrapper", "const run=f=>f(1); export const all=run(v=>make(v));"],
    ["immediate call", "export const all=(()=>make(1))();"],
    ["forEach", "const all=[];[1].forEach(v=>all.push(make(v)));export {all};"],
    [
      "branch",
      "function build(v){if(v)return make(v)}export const module=build(1);",
    ],
    [
      "try",
      "function build(v){try{return make(v)}finally{}}export const module=build(1);",
    ],
    [
      "record",
      "function build(v){return {task:make(v)}}export const all=build(1);",
    ],
  ])(
    "detects a dormant call through %s without importing the source",
    async (_, use) => {
      put(entry, model);
      const before = await changed();
      put(
        "models/task/draft.ts",
        factory.replace('key="acme/task"', 'key="acme/"+"task"') +
          use +
          'throw new Error("Do not run the dormant file");',
      );
      expect(await preview()).toContainEqual(
        expect.objectContaining({ code: "PH-PKG-DEFINITION-UNREGISTERED" }),
      );
      await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
        "PH-PKG-DEFINITION-UNREGISTERED",
      );
      expect(read(root, barrel)).toBe(before);
    },
  );

  it.each([
    "const r = new Set(); r.has(family.at(1)); export const models = [...r];",
    "const r = []; r.includes(family.at(1)); export const models=r;",
    "const r = new Map(); r.get(family.at(1)); export const models=[...r.values()];",
  ])(
    "does not count a read of an empty registry as a write (%s)",
    async (statements) => {
      put(entry, setup + version + family + statements);
      expect(await preview()).toContainEqual(
        expect.objectContaining({ code: "PH-PKG-DEFINITION-UNREGISTERED" }),
      );
    },
  );

  it("leaves a dormant helper alone until there is an invocation", async () => {
    put(entry, model);
    put("models/task/draft.ts", factory);
    expect(await preview()).toEqual([]);
    await changed();
  });

  it.each([
    ["spread", "export const Task={...materialize(v1)};"],
    [
      "assign",
      "const m=materialize(v1);export const Task=Object.assign({},m);",
    ],
    ["family", family + "export const Task={...family.at(1)};"],
  ])(
    "accepts a module copy made by %s but rejects a replaced plan",
    async (_, expr) => {
      put(entry, setup + indexedVersion + expr);
      expect(await preview()).toEqual([]);
      const before = await changed();
      put(
        entry,
        setup +
          indexedVersion +
          "const original=materialize(v1);export const Task={...original,indexes:{}};",
      );
      await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
        "PH-PKG-DEFINITION-UNREGISTERED",
      );
      expect(read(root, barrel)).toBe(before);
    },
  );

  const indexedByRisk = model.replace(
    "byTitle:index(doc.state.global.title)",
    'byRisk:index.compute({key:[Risk],inputs:{open:doc.state.global.open},revision:1,select:({open})=>[open?"higher":"low"]})',
  );
  const riskDefinition =
    'const Risk=ph.enum("Risk",{values:["higher","low"]});';

  it.each([
    [
      "static",
      'import {ph as fields} from "document-model";const enumeration=fields["enum"];',
    ],
    [
      "dynamic",
      'const fields=(await import("document-model")).ph;const enumeration=fields.enum;',
    ],
    ["destructured", "const {enum:enumeration}=ph;"],
    [
      "literal key",
      'const name="enum" as const; const {[name]:enumeration}=ph;',
    ],
    ["renamed", "const scalar=ph; const enumeration=scalar.enum;"],
    [
      "nested",
      'import * as model from "document-model";const {ph:{enum:enumeration}}=model;',
    ],
    [
      "nested dynamic",
      'const {ph:{enum:enumeration}}=await import("document-model");',
    ],
    [
      "object",
      "const fields={choice:ph.enum};const {choice:enumeration}=fields;",
    ],
    [
      "tuple",
      "const fields=[ph.String,ph.enum] as const;const [,enumeration]=fields;",
    ],
  ])("resolves the enum factory through %s bindings", async (_, bindings) => {
    put(
      entry,
      bindings +
        riskDefinition.replace("ph.enum", "enumeration") +
        indexedByRisk,
    );
    await changed();
  });

  it.each([
    [
      "destructured namespace",
      'export {ph} from "document-model";',
      "const {ph:fields}=api;const choice=fields.enum;",
    ],
    [
      "nested namespace",
      'export {ph} from "document-model";',
      "const {ph:{enum:choice}}=api;",
    ],
    [
      "namespace member",
      'export {ph} from "document-model";',
      "const choice=api.ph.enum;",
    ],
    [
      "constant re-export",
      'import {ph as fields} from "document-model";export const ph=fields;',
      "const {ph:{enum:choice}}=api;",
    ],
    [
      "renamed constant",
      'import {ph as fields} from "document-model"; const p=fields;export {p as values};',
      "const {values:{enum:choice}}=api;",
    ],
    [
      "literal dynamic import",
      'import {ph as fields} from "document-model";export const ph=fields;',
      'const {ph:{enum:choice}}=await import("../../lib/fields.js");',
    ],
    [
      "frozen descriptor",
      "",
      "const {choice}=Object.freeze({choice:ph.enum});",
    ],
    [
      "unused property",
      "",
      "const {choice}={choice:ph.enum,generatedAt:new Date()};",
    ],
    [
      "an independent timestamp",
      "",
      "const box={choice:ph.enum,now:new Date()};const choice=box.choice;",
    ],
    [
      "a sibling assignment",
      "",
      "const box={choice:ph.enum};box.note=3;const choice=box.choice;",
    ],
    [
      "a renamed key and an unrelated write",
      "",
      "const box={f:ph.enum};box.note=3;const {f:choice}=box;",
    ],
    [
      "a merged sibling",
      "",
      "const box={choice:ph.enum};Object.assign(box,{label:'Risk'});const choice=box.choice;",
    ],
    [
      "a written nested sibling",
      "",
      "const box={data:{choice:ph.enum}};box.data.note=3;const choice=box.data.choice;",
    ],
    [
      "an independent alias",
      "",
      "const box={choice:ph.enum}; const pick=(x,y)=>x;pick({},box).choice=ph.String;const choice=box.choice;",
    ],
    [
      "a saved binding",
      "",
      "const box={field:ph.enum};const choice=box.field;box.field=ph.String;",
    ],
    [
      "a statically computed property",
      "",
      "const box={field:ph.enum};const key='field';const choice=box[key];",
    ],
    [
      "a sibling array element",
      "",
      "const box=[ph.enum,new Date()];box[1]=null;const choice=box[0];",
    ],
    [
      "an unrelated function argument",
      "",
      "const box={choice:ph.enum};function tag(input){input.note=3}tag(box);const choice=box.choice;",
    ],
    [
      "a sibling defined by name",
      "",
      "const box={choice:ph.enum};Object.defineProperty(box,'title',{value:'Risk'});const choice=box.choice;",
    ],
    [
      "separate calls of an identity helper",
      "",
      "const box={choice:ph.enum};function identity(v){return v};identity(box);identity({}).choice=ph.String;const choice=box.choice;",
    ],
    [
      "separate calls returning a field",
      "",
      "const box={choice:ph.enum};const pick=w=>w.value;pick({value:box});pick({value:{}}).choice=ph.String;const choice=box.choice;",
    ],
    [
      "a statically named update on an alias",
      "",
      "const box={choice:ph.enum};const label='title';Reflect.set(box,label,'ok');const choice=box.choice;",
    ],
    [
      "a method with unrelated storage",
      "",
      "const box={choice:ph.enum};const store={data:box,update(){this.data.caption='Risk'}};store.update();const choice=box.choice;",
    ],
    [
      "a returned tuple sibling",
      "",
      "const box={choice:ph.enum}; const list=[{},box]; list.at(0).choice=ph.String;const choice=box.choice;",
    ],
    [
      "a saved field of a typed object",
      "",
      "const box={field:ph.enum} as {field:typeof ph.enum};const choice=box.field;box.field=ph.String;",
    ],
    [
      "a restored tuple helper",
      "",
      "const list=[ph.enum] as const;const [choice]=list.map(x=>x);",
    ],
    [
      "a merge with an independently edited object",
      "",
      "const changes={};changes.label='Risk';const box={choice:ph.enum};Object.assign(box,changes);const choice=box.choice;",
    ],
    [
      "a recursive writer in an unrelated branch",
      "",
      "const box={choice:ph.enum};function update(w,n){if(n){update(w.left,n-1);update(w.right,n-1)}else w.choice=ph.String}; update({left:{},right:{}},1);const choice=box.choice;",
    ],
    [
      "a frozen factory property",
      "",
      "const box=Object.freeze({choice:ph.enum});const choice=box.choice;",
    ],
    [
      "a named namespace import",
      'export * as dm from "document-model";',
      'import {dm as pkg} from "../../lib/fields.js";const choice=pkg.ph.enum;',
    ],
    [
      "a namespace re-export",
      'export * as dm from "document-model";',
      "const choice=api.dm.ph.enum;",
    ],
    [
      "the default descriptor export",
      'import {ph} from "document-model";export default ph;',
      "const choice=api.default.enum;",
    ],
    [
      "call on another object",
      "",
      "const box={choice:ph.enum};function update(a){a.choice=ph.String}update.call(null,{});const choice=box.choice;",
    ],
    [
      "an unrelated argument by position",
      "",
      "const box={choice:ph.enum};function update(a,b){b.choice=ph.String}update.apply(null,[box,{}]);const choice=box.choice;",
    ],
    [
      "a separately applied identity",
      "",
      "const box={choice:ph.enum};function id(v){return v}id.call(null,box);id.call(null,{}).choice=ph.String;const choice=box.choice;",
    ],
    [
      "an unused bound function",
      "",
      "const box={choice:ph.enum};function update(a){a.choice=ph.String}const saved=update.bind(null,box);const choice=box.choice;",
    ],
    [
      "a bound identity applied to another value",
      "",
      "const box={choice:ph.enum};function id(a){return a}const bound=id.bind(null);bound(box);bound({}).choice=ph.String;const choice=box.choice;",
    ],
    [
      "a local method named apply",
      "",
      "const box={choice:ph.enum};const helper={apply(a,b){a.choice=ph.String}};helper.apply({},[box]);const choice=box.choice;",
    ],
    [
      "argument binding an untouched rest index",
      "",
      "const box={choice:ph.enum};function edit(...args){args[1].choice=ph.String}edit(box,{});const choice=box.choice;",
    ],
    [
      "argument binding an overwritten rest slot",
      "",
      "const box={choice:ph.enum};function edit(...args){args[0]={choice:ph.String}}edit(box);const choice=box.choice;",
    ],
    [
      "argument binding an untouched rest return",
      "",
      "const box={choice:ph.enum};function first(...args){return args[0]}first({},box).choice=ph.String;const choice=box.choice;",
    ],
    [
      "argument binding a rest slot unrelated to a nested value",
      "",
      "const box={choice:ph.enum};function set(...args){args[0][0].choice=ph.String}set([{}],[box]);const choice=box.choice;",
    ],
    [
      "argument binding pushing into rest",
      "",
      "const box={choice:ph.enum};function add(...args){args.push({choice:ph.String})}add(box);const choice=box.choice;",
    ],
    [
      "argument binding a second default after an explicit argument",
      "",
      "const box={choice:ph.enum};function change(a=box){a.choice=ph.String}change({});const choice=box.choice;",
    ],
    [
      "kit method callback",
      "",
      "const kit={choice:ph.enum,configure(cb){const o={};cb(o);return o}};kit.configure(o=>{o.note=1});const choice=kit.choice;",
    ],
    [
      "kit method callback same key",
      "",
      "const kit={choice:ph.enum,configure(cb){const o={};cb(o);return o}};kit.configure(o=>{o.choice=1});const choice=kit.choice;",
    ],
    [
      "kit field object callback",
      "",
      "const kit={fields:{choice:ph.enum},configure(cb){const o={};cb(o);return o}};kit.configure(o=>{o.choice=1});const choice=kit.fields.choice;",
    ],
    [
      "kit method reduce name",
      "",
      "const kit={choice:ph.enum,reduce(cb,x){return cb(x)}};kit.reduce(o=>{o.note=1;return o},{});const choice=kit.choice;",
    ],
    [
      "structured nested copy",
      "",
      "const box={choice:ph.enum};const copy=Object.assign({},box);copy.choice=ph.String;const choice=box.choice;",
    ],
    [
      "a callback inside a method named map",
      "",
      "const kit={choice:ph.enum,map(cb){return cb({})}};kit.map(b=>b.choice=ph.String);const choice=kit.choice;",
    ],
    [
      "a second argument after a rest binding",
      "",
      "const box={choice:ph.enum};const [,...rest]=[box,{}];rest[0].choice=ph.String;const choice=box.choice;",
    ],
    [
      "a changed map entry with a different key",
      "",
      "const box={choice:ph.enum};const m=new Map([['first',box],['second',{}]]);m.get('second').choice=ph.String;const choice=box.choice;",
    ],
    [
      "a copied Object.fromEntries record",
      "",
      "const box={choice:ph.enum};const copy=Object.fromEntries([['choice',box.choice]]);copy.choice=ph.String;const choice=box.choice;",
    ],
    [
      "unrelated callbacks on the same helper",
      "",
      "const box={choice:ph.enum};const tap=(v,f)=>{f(v);return v};tap({},o=>{o.choice=1});const b=tap(box,()=>{});const choice=b.choice;",
    ],
    [
      "two nested helpers that edit a different argument",
      "",
      "const box={choice:ph.enum};const inner=(f,x)=>f(x);const outer=(f,x)=>inner(f,x);outer(a=>a.choice=ph.String,{});outer(()=>{},box);const choice=box.choice;",
    ],
    [
      "different callbacks on a local iterator",
      "",
      "const box={choice:ph.enum};const each=(xs,f)=>xs.forEach(x=>f(x));each([{}],v=>v.choice=ph.String);each([box],()=>{});const choice=box.choice;",
    ],
    [
      "a callback in a different options object",
      "",
      "const box={choice:ph.enum};const visit=(v,o)=>o.enter(v);visit({},{enter(v){v.choice=ph.String}});visit(box,{enter(){}});const choice=box.choice;",
    ],
    [
      "a callback return value from another call",
      "",
      "const box={choice:ph.enum};const visit=(v,f)=>f(v);visit(box,a=>a);visit({},b=>b).choice=ph.String;const choice=box.choice;",
    ],
    [
      "a separate Promise.all slot",
      "",
      "const box={choice:ph.enum};const [b]=await Promise.all([{},box]);b.choice=ph.String;const choice=box.choice;",
    ],
    [
      "a different arguments slot",
      "",
      "const box={choice:ph.enum};function edit(){arguments[1].choice=ph.String}edit(box,{});const choice=box.choice;",
    ],
    [
      "a retained element before a toSpliced insertion",
      "",
      "const box={choice:ph.enum};[box].toSpliced(0,0,{})[0].choice=ph.String;const choice=box.choice;",
    ],
    [
      "an element replaced by with",
      "",
      "const box={choice:ph.enum};[box].with(0,{})[0].choice=ph.String;const choice=box.choice;",
    ],
    [
      "a copied arguments slot",
      "",
      "const box={choice:ph.enum};function change(){arguments[0]={}}change(box);const choice=box.choice;",
    ],
    [
      "a callback in an unselected array slot",
      "",
      "const box={choice:ph.enum};const hooks=[b=>{b.choice=ph.String},()=>{}];hooks[1](box);const choice=box.choice;",
    ],
    [
      "a separate instance of the same map wrapper",
      "",
      "const box={choice:ph.enum};class R{m=new Map();add(b){this.m.set('k',b)}get(){return this.m.get('k')}}const a=new R,b=new R;a.add(box);b.add({});const c=b;c.get().choice=ph.String;const choice=box.choice;",
    ],
    [
      "a separate map using the same insertion helper",
      "",
      "const box={choice:ph.enum};const a=new Map(),b=new Map();function add(m,x){m.set('hi',x)}add(a,box);add(b,{});b.get('hi').choice=ph.String;const choice=box.choice;",
    ],
    [
      "a different array slot accessed from the end",
      "",
      "const box={choice:ph.enum};const obj={bs:[box,{}]};const b=obj.bs.at(-1);b.choice=ph.String;const choice=box.choice;",
    ],
    [
      "independent calls beyond the recursive path limit",
      "",
      "const box={choice:ph.enum};const call=(o,f)=>f(o);const apply=(send,o,f)=>send(o,f);" +
        "apply(call,{},x=>x.choice=ph.String);".repeat(80) +
        "apply(call,box,x=>x);const choice=box.choice;",
    ],
    [
      "two closures created with different callbacks",
      "",
      "const box={choice:ph.enum};const get=f=>v=>f(v);const act=get(x=>x.choice=ph.String);const ignore=get(x=>{});act({});ignore(box);const choice=box.choice;",
    ],
    [
      "different keys passed through the same map accessor",
      "",
      "const box={choice:ph.enum};class R{m=new Map();add(k,b){this.m.set(k,b)}get(k){return this.m.get(k)}}const m=new R;m.add('a',box);m.add('b',{});m.get('b').choice=ph.String;const choice=box.choice;",
    ],
    [
      "a promise callback reused for a different input",
      "",
      "const box={choice:ph.enum};const identity=x=>x;await Promise.resolve(box).then(identity);const b=await Promise.resolve({}).then(identity);b.choice=ph.String;const choice=box.choice;",
    ],
    [
      "a callback reading arguments in an unrelated call",
      "",
      "const box={choice:ph.enum};function apply(x,fn){fn(x)}apply({},function(){arguments[0].choice=ph.String});apply(box,()=>{});const choice=box.choice;",
    ],
    [
      "two maps created by the same constructor",
      "",
      "const box={choice:ph.enum};class R{ constructor(){this.m=new Map()}add(b){this.m.set('k',b)}get(){return this.m.get('k')}}const a=new R,b=new R;a.add(box);b.add({});b.get().choice=ph.String;const choice=box.choice;",
    ],
    [
      "an uncalled map handler",
      "",
      "const box={choice:ph.enum};const hooks=new Map();hooks.set('a',o=>{o.choice=ph.String});hooks.set('b',()=>{});hooks.get('b')(box);const choice=box.choice;",
    ],
    [
      "two callback sets",
      "",
      "const box={choice:ph.enum};const a=new Set(),b=new Set();a.add(o=>{o.choice=ph.String});b.add(()=>{});for(const f of b)f(box);const choice=box.choice;",
    ],
    [
      "a fluent map wrapped by a separate object",
      "",
      "const box={choice:ph.enum};class R{m=new Map();add(k,b){this.m.set(k,b);return this}}const a=new R().add('k',box);const b=new R().add('k',{});b.m.get('k').choice=ph.String;const choice=box.choice;",
    ],
    [
      "a fluent set wrapped by a separate object",
      "",
      "const box={choice:ph.enum};class R{s=new Set();add(b){this.s.add(b);return this}}const a=new R().add(box);const b=new R().add({});for(const x of b.s)x.choice=ph.String;const choice=box.choice;",
    ],
    [
      "an array field on a different object",
      "",
      "const box={choice:ph.enum};class R{items=[];add(b){this.items.push(b)}}const a=new R,b=new R;a.add(box);b.add({});b.items[0].choice=ph.String;const choice=box.choice;",
    ],
    [
      "an instance created by a second factory call",
      "",
      "const box={choice:ph.enum};class R{m=new Map();add(k,b){this.m.set(k,b)}get(k){return this.m.get(k)}}const create=()=>new R();const a=create(),b=create();a.add('k',box);b.add('k',{});b.get('k').choice=ph.String;const choice=box.choice;",
    ],
    [
      "a returned method with a distinct captured parameter",
      "",
      "const box={choice:ph.enum};const create=x=>({get:()=>x});create(box);create({}).get().choice=ph.String;const choice=box.choice;",
    ],
    [
      "a returned method with a different local variable",
      "",
      "const box={choice:ph.enum};const store=init=>{let current=init;return{get(){return current}}};const a=store(box),b=store({});b.get().choice=ph.String;const choice=box.choice;",
    ],
    [
      "two memoized factories",
      "",
      "const box={choice:ph.enum};const memo=f=>{const cache=new Map();return k=>{if(!cache.has(k))cache.set(k,f(k));return cache.get(k)}};const a=memo(()=>box),b=memo(()=>({}));a('k');b('k').choice=ph.String;const choice=box.choice;",
    ],
    [
      "a different event channel",
      "",
      "const box={choice:ph.enum};class Bus{h=new Map();on(k,f){const l=this.h.get(k)??[];l.push(f);this.h.set(k,l)}emit(k,v){for(const f of this.h.get(k)??[])f(v)}}const bus=new Bus();bus.on('a',o=>{o.choice=ph.String});bus.on('b',o=>{});bus.emit('a',{});bus.emit('b',box);const choice=box.choice;",
    ],
    [
      "distinct object and name arguments",
      "",
      "const box={choice:ph.enum};const set=(o,k,v)=>{o[k]=v};set({},'choice',ph.String);set(box,'label','x');const choice=box.choice;",
    ],
    [
      "a computed identifier and a default",
      "",
      "const box={choice:ph.enum};const set=(o,k='choice')=>{o[k]=ph.String};set(box,'note');const choice=box.choice;",
    ],
    [
      "separate keys passed through Reflect.set",
      "",
      "const box={choice:ph.enum};function set(o,k,v){Reflect.set(o,k,v)}set(box,'note',12);set({},'choice',ph.String);const choice=box.choice;",
    ],
    [
      "different deferred results",
      "",
      "const box={choice:ph.enum};const a=Promise.withResolvers(),b=Promise.withResolvers();a.resolve(box);b.resolve({});(await b.promise).choice=ph.String;const choice=box.choice;",
    ],
    [
      "a rejected promise reason",
      "",
      "const box={choice:ph.enum};const {promise,reject}=Promise.withResolvers();reject(box);const other=await promise.catch(()=>({}));other.choice=ph.String;const choice=box.choice;",
    ],
    [
      "an omitted callback",
      "",
      "const box={choice:ph.enum};const visit=(v,f)=>{if(f)f(v);return v};visit({},v=>{v.choice=1});const choice=visit(box).choice;",
    ],
    [
      "a fixed object in an if statement",
      "",
      "const keep=o=>{if(o)return o;return o};const k=keep({choice:ph.enum});const choice=k.choice;",
    ],
    [
      "a helper descending through frozen values",
      "",
      "const deep=o=>{for(const v of Object.values(o))if(v&&typeof v==='object')deep(v);return Object.freeze(o)};const k=deep({choice:ph.enum,n:{a:1,empty:null,children:[{label:'x'}]}});const choice=k.choice;",
    ],
    [
      "a field selected by a fixed boolean",
      "",
      "const get=enabled=>{if(enabled)return ph.enum;return ph.String};const choice=get(true);",
    ],
    [
      "factory map distinct on an independent value",
      "",
      "const box={choice:ph.enum};const mk=()=>new Map();const a=mk(),b=mk();a.set(1,box);b.set(1,{});b.get(1).choice=ph.String;const choice=box.choice;",
    ],
    [
      "factory array distinct on an independent value",
      "",
      "const box={choice:ph.enum};const mk=()=>[];const a=mk(),b=mk();a.push(box);b.push({});b[0].choice=ph.String;const choice=box.choice;",
    ],
    [
      "factory set distinct on an independent value",
      "",
      "const box={choice:ph.enum};const mk=()=>new Set();const a=mk(),b=mk();a.add(box);b.add({});for(const x of b)x.choice=ph.String;const choice=box.choice;",
    ],
    [
      "factory of factories on an independent value",
      "",
      "const box={choice:ph.enum};class R{m=new Map;insert(v){this.m.set(1,v);return this}}const mk=()=>new R;const get=()=>mk().insert({});const a=mk().insert(box),b=get();b.m.get(1).choice=ph.String;const choice=box.choice;",
    ],
    [
      "executor factory pair on an independent value",
      "",
      "const box={choice:ph.enum};const pair=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return{promise,resolve}};const a=pair(),b=pair();a.resolve(box);b.resolve({});(await b.promise).choice=ph.String;const choice=box.choice;",
    ],
    [
      "nested getter on an independent value",
      "",
      "const box={choice:ph.enum};const mk=x=>({state:{get:()=>x}});const a=mk(box),b=mk({});b.state.get().choice=ph.String;const choice=box.choice;",
    ],
    [
      "factory nested for on an independent value",
      "",
      "const box={choice:ph.enum};const make=()=>{const list=[];return{put(o){list.push(o)},touch(){for(const o of list)o.choice=ph.String}}};const a=make(),b=make();a.put(box);b.put({});b.touch();const choice=box.choice;",
    ],
    [
      "callback registration spread on an independent value",
      "",
      "const box={choice:ph.enum};const items=[];items.push(...[x=>{x.choice=ph.String}]);const a=box,b={};items[0](b);const choice=box.choice;",
    ],
    [
      "nested methods on a common list on an independent value",
      "",
      "const box={choice:ph.enum};const list=[];const mk=()=>({save(v){list.push(v)},run(){for(const item of list)item.choice=ph.String}});const a=box,b={};mk().save(b);mk().run();const choice=box.choice;",
    ],
    [
      "a map key reset on insertion on an independent value",
      "",
      "const box={choice:ph.enum};const m=new Map;function save(k,v){k='shared';m.set(k,v)}const a=box,b={};save('own',b);m.get('shared').choice=ph.String;const choice=box.choice;",
    ],
    [
      "a map key reset on lookup on an independent value",
      "",
      "const box={choice:ph.enum};const m=new Map;function get(k){k='shared';return m.get(k)}const a=box,b={};m.set('shared',b);get('own').choice=ph.String;const choice=box.choice;",
    ],
    [
      "a list returned by several calls on an independent value",
      "",
      "const box={choice:ph.enum};const list=[];function append(v){list.push(v);return list}const a=box,b={};append(b);append({})[0].choice=ph.String;const choice=box.choice;",
    ],
    [
      "a keyed callback registration helper",
      "",
      "const box={choice:ph.enum};const h=new Map();const on=(k,f)=>h.set(k,f);on('edit',o=>{o.choice=1});on('read',o=>o.choice);h.get('edit')({});h.get('read')(box);const choice=box.choice;",
    ],
    [
      "a registry with constant event names",
      "",
      "const box={choice:ph.enum};const EV={edit:'edit',read:'read'};const h=new Map();const on=(k,f)=>h.set(k,f);on(EV.edit,o=>{o.choice=1});on(EV.read,o=>o.choice);h.get(EV.edit)({});h.get(EV.read)(box);const choice=box.choice;",
    ],
    [
      "a registry with prefixed event names",
      "",
      "const box={choice:ph.enum};const h=new Map();const on=(k,f)=>h.set(`on:${k}`,f);on('edit',o=>{o.choice=1});on('read',o=>o.choice);h.get('on:read')(box);const choice=box.choice;",
    ],
    [
      "a keyed value registration helper",
      "",
      "const box={choice:ph.enum};const m=new Map();const put=(k,v)=>m.set(k,v);put('a',box);put('b',{});m.get('b').choice=1;const choice=box.choice;",
    ],
    [
      "a registry returned by a factory",
      "",
      "const box={choice:ph.enum};const mk=()=>{const m=new Map();return{on(k,f){m.set(k,f)},run(k,v){m.get(k)(v)}}};const h=mk();h.on('edit',o=>{o.choice=1});h.on('read',o=>o.choice);h.run('edit',{});h.run('read',box);const choice=box.choice;",
    ],
    [
      "separate register and dispatch helpers",
      "",
      "const box={choice:ph.enum};const m=new Map();function on(k,f){m.set(k,f)}function emit(k,v){m.get(k)(v)}on('edit',o=>{o.choice=1});on('read',o=>o.choice);emit('edit',{});emit('read',box);const choice=box.choice;",
    ],
    [
      "a setter with a forwarded key",
      "",
      "const box={choice:ph.enum};const set=(o,k,v)=>{o[k]=v};const put=(o,k,v)=>set(o,k,v);put({},'choice',1);put(box,'label','x');const choice=box.choice;",
    ],
    [
      "a fluent factory returning its local API",
      "",
      "const box={choice:ph.enum};const make=()=>{const items=[];const api={add(v){items.push(v);return api},first(){return items[0]}};return api};const a=make().add(box);const b=make().add({});b.first().choice=1;const choice=box.choice;",
    ],
    [
      "a recursive freeze walking nested records with forEach",
      "",
      "const box={choice:ph.enum};const deep=o=>{Object.values(o).forEach(v=>{if(typeof v==='object'&&v)deep(v)});return Object.freeze(o)};const k=deep({choice:ph.enum,labels:{a:'A'}});const choice=k.choice;",
    ],
    [
      "an overridden fluent method using super",
      "",
      "const box={choice:ph.enum};class A{m=new Map();add(k,b){this.m.set(k,b);return this}}class R extends A{add(k,b){return super.add(k,b)}};const a=new R().add('k',box),b=new R().add('k',{});b.m.get('k').choice=1;const choice=box.choice;",
    ],
    [
      "a fresh record built with Object.assign",
      "",
      "const kit=Object.assign({},{choice:ph.enum},{label:'x'});const choice=kit.choice;",
    ],
    [
      "an identity helper setting a sibling of the requested field",
      "",
      "const box={choice:ph.enum};const tap=(k,f)=>{f(k);return k};tap({},k=>{k.choice=1});const kit=tap({...box},k=>{k.label='x'});const choice=kit.choice;",
    ],
    [
      "separate deferred class instances",
      "",
      "const box={choice:ph.enum};class D{constructor(){this.promise=new Promise(r=>{this.resolve=r})}};const a=new D,b=new D;a.resolve(box);b.resolve({});(await b.promise).choice=1;const choice=box.choice;",
    ],
    [
      "a fixed task list with one result per iteration",
      "",
      "const box={choice:ph.enum};const pool=async(fs)=>{const out=[];for(const f of fs)out.push(await f());return out};const r=await pool([async()=>({}),async()=>box]);r[0].choice=1;const choice=box.choice;",
    ],
    [
      "the stable positions of appended callbacks",
      "",
      "const box={choice:ph.enum};const fs=[];fs.push(o=>o.choice);fs.push(o=>{o.choice=1},o=>o.choice);fs[0](box);fs[1]({});fs[2](box);const choice=box.choice;",
    ],
    [
      "a position past the initial elements",
      "",
      "const box={choice:ph.enum};const list=[box];list.push({},{});list[1].choice=1;const choice=box.choice;",
    ],
    [
      "two keyed registration wrappers",
      "",
      'const box={choice:ph.enum};const m=new Map();const save=(k,v)=>m.set(k,v);const outer=(k,v)=>save(k,v);outer("a",box);outer("b",{});m.get("b").choice=1;const choice=box.choice;',
    ],
    [
      "a read-only callback on an object",
      "",
      'const box={choice:ph.enum};const actions={register(k,f){this.m.set(k,f)},m:new Map,run(k,v){this.m.get(k)(v)}};actions.register("a",o=>o.choice=1);actions.register("b",o=>o.choice);actions.run("a",{});actions.run("b",box);const choice=box.choice;',
    ],
    [
      "an independent deferred closure",
      "",
      "const box={choice:ph.enum};const gate=()=>{let open;const ready=new Promise(r=>{open=v=>r(v)});return{open,ready}};const g=gate(),b=gate();g.open(box);b.open({});(await b.ready).choice=1;const choice=box.choice;",
    ],
    ["fixed tuple map", "", "const [choice]=[ph.enum].map(field=>field);"],
  ])(
    "tracks the original field factory through %s",
    async (_, exports, local) => {
      if (exports) put("lib/fields.ts", exports);
      const load =
        exports && !local.includes("await import")
          ? 'import * as api from "../../lib/fields.js";'
          : "";
      put(
        entry,
        load +
          local +
          riskDefinition.replace("ph.enum", "choice") +
          indexedByRisk,
      );
      expect(await preview()).toEqual([]);
      await changed();
    },
  );

  it.each([
    [
      "for of",
      "const box={choice:ph.enum};for(const holder of [box]) holder.choice=replace;",
      "box.choice",
    ],
    [
      "forEach callback",
      "const box={choice:ph.enum};[box].forEach(holder=>{holder.choice=replace});",
      "box.choice",
    ],
    [
      "map callback",
      "const box={choice:ph.enum};[box].map(holder=>holder.choice=replace);",
      "box.choice",
    ],
    [
      "named callback",
      "const box={choice:ph.enum};function update(a){a.choice=replace};[box].forEach(update);",
      "box.choice",
    ],
    [
      "entries iterator",
      "const box={choice:ph.enum};for(const [,holder] of [box].entries()) holder.choice=replace;",
      "box.choice",
    ],
    [
      "Array.from callback",
      "const box={choice:ph.enum};Array.from([box],holder=>holder.choice=replace);",
      "box.choice",
    ],
    [
      "helper result",
      "const box={choice:ph.enum};const current=()=>box;current().choice=replace;",
      "box.choice",
    ],
    [
      "parameter returned from a helper",
      "const box={choice:ph.enum};function id(x){return x};id(box).choice=replace;",
      "box.choice",
    ],
    [
      "an aliased helper result",
      "const box={choice:ph.enum};const current=()=>box;const alias=current();alias.choice=replace;",
      "box.choice",
    ],
    [
      "a tuple destructuring",
      "const box={choice:ph.enum};const [holder]=[box];holder.choice=replace;",
      "box.choice",
    ],
    [
      "array lookup",
      "const box={choice:ph.enum};[box].at(0).choice=replace;",
      "box.choice",
    ],
    [
      "object values",
      "const box={choice:ph.enum};for(const holder of Object.values({x:box}))holder.choice=replace;",
      "box.choice",
    ],
    [
      "object method receiver",
      "const box={choice:ph.enum};const r={field:box,update(){this.field.choice=replace}};r.update();",
      "box.choice",
    ],
    [
      "a getter",
      "const box={choice:ph.enum};const registry={get current(){return box}};registry.current.choice=replace;",
      "box.choice",
    ],
    [
      "a destructured callback input",
      "const box={choice:ph.enum};const wrappers=[{value:box}];wrappers.forEach(({value})=>value.choice=replace);",
      "box.choice",
    ],
    [
      "a property of a parameter",
      "const box={choice:ph.enum};function update(w){w.value.choice=replace};update({value:box});",
      "box.choice",
    ],
    [
      "a returned property",
      "const box={choice:ph.enum};const pick=w=>w.value;pick({value:box}).choice=replace;",
      "box.choice",
    ],
    [
      "a computed write",
      "const box={choice:ph.enum};box[Math.random()<1?'choice':'other']=replace;",
      "box.choice",
    ],
    [
      "a nested property with an alias",
      "const box={choice:ph.enum};const outer={inner:box};const {inner}=outer;inner.choice=replace;",
      "box.choice",
    ],
    [
      "a direct write before a snapshot",
      "const box={choice:ph.enum};box.choice=replace;const snap=box.choice;",
      "snap",
    ],
    [
      "a previously populated array",
      "const box={choice:ph.enum};const list=[];list.push(box); for(const b of list)b.choice=replace;",
      "box.choice",
    ],
    [
      "a mapped return value",
      "const box={choice:ph.enum};const list=[box].map(item=>item);list[0].choice=replace;",
      "box.choice",
    ],
    [
      "a copied array",
      "const box={choice:ph.enum};const list=[box];list.slice().forEach(b=>b.choice=replace);",
      "box.choice",
    ],
    [
      "a spread array lookup",
      "const box={choice:ph.enum};const list=[box];[...list][0].choice=replace;",
      "box.choice",
    ],
    [
      "a filtered array",
      "const box={choice:ph.enum};[box].filter(Boolean).forEach(item=>{item.choice=replace});",
      "box.choice",
    ],
    [
      "a member returned by find",
      "const box={choice:ph.enum};const b=[box].find(Boolean);b.choice=replace;",
      "box.choice",
    ],
    [
      "a stored descriptor",
      "const box={choice:ph.enum};const more={};more.choice=replace;Object.assign(box,more);",
      "box.choice",
    ],
    [
      "a helper calling another helper",
      "const box={choice:ph.enum};const get=x=>x;const read=y=>get(y.value);read({value:box}).choice=replace;",
      "box.choice",
    ],
    [
      "a class field",
      "const box={choice:ph.enum};class R{entry=box};new R().entry.choice=replace;",
      "box.choice",
    ],
    [
      "a class constructor parameter",
      "const box={choice:ph.enum};class R{constructor(value){this.field=value}};const r=new R(box);r.field.choice=replace;",
      "box.choice",
    ],
    [
      "a nested binding default",
      "const box={choice:ph.enum};const {holder=box}={};holder.choice=replace;",
      "box.choice",
    ],
    [
      "an array accessed through a callback",
      "const box={choice:ph.enum};[box].forEach((_,i,all)=>{all[i].choice=replace});",
      "box.choice",
    ],
    [
      "a destructured entry",
      "const box={choice:ph.enum};Object.entries({x:box}).forEach(([,b])=>{b.choice=replace});",
      "box.choice",
    ],
    [
      "an object spread into an alias",
      "const box={choice:ph.enum};const orig={inner:box};const copy={...orig};copy.inner.choice=replace;",
      "box.choice",
    ],
    [
      "a mapped tuple updated by index",
      "const items=[ph.enum]; items[0]=replace;const [choice]=items.map(item=>item);",
      "choice",
    ],
    [
      "a wrapped nested array",
      "const box={values:['higher','low'] as string[]};box.values.push('extra');",
      "ph.enum",
    ],
    [
      "a saved object reference",
      "const outer={inside:{choice:ph.enum}};const hold=outer.inside;outer.inside.choice=replace;",
      "hold.choice",
    ],
    [
      "a nested destructured binding",
      "const {data:{holder}}={data:{holder:{choice:ph.enum}}};holder.choice=replace;",
      "holder.choice",
    ],
    [
      "a recursive writer",
      "const box={choice:ph.enum};function update(w,n){if(n){update(w.left,n-1);update(w.right,n-1)}else w.choice=replace}; update({left:box,right:{}},1);",
      "box.choice",
    ],
    [
      "a typed nested options object",
      "const store={input:{choice:ph.enum} as const}; store.input.choice=replace;",
      "store.input.choice",
    ],
    [
      "a copied field descriptor",
      "const values=['higher','low'];const options={values}; const holder={content:options};holder.content.values.push('unexpected');const box=holder.content;",
      "ph.enum",
    ],
    [
      "destructured parameter",
      "const box={choice:ph.enum}; const update=({target})=>{target.choice=replace};update({target:box});",
      "box.choice",
    ],
    [
      "parameter with a local name",
      "const box={choice:ph.enum}; const update=target=>{const alias=target;alias.choice=replace};update(box);",
      "box.choice",
    ],
    [
      "transitive helper",
      "const box={choice:ph.enum}; function set(b){b.choice=replace} const update=target=>set(target);update(box);",
      "box.choice",
    ],
    [
      "stored alias",
      "const box={choice:ph.enum}; const obj={inner:box};obj.inner.choice=replace;",
      "box.choice",
    ],
    [
      "indirect array member",
      "const box={choice:ph.enum}; const all=[box];all[0].choice=replace;",
      "box.choice",
    ],
    [
      "destructured writer",
      "const box={choice:ph.enum};const {assign}=Object;assign(box,{choice:replace});",
      "box.choice",
    ],
    [
      "lexical method",
      "const box={choice:ph.enum};const update={setField(b){b.choice=replace}};update.setField(box);",
      "box.choice",
    ],
    [
      "destructuring assignment",
      "const box={choice:ph.enum};({pick:box.choice}={pick:replace});",
      "box.choice",
    ],
    [
      "property definition",
      "const box={choice:ph.enum};Object.defineProperty(box,'choice',{value:replace});",
      "box.choice",
    ],
    [
      "reflected write",
      "const box={choice:ph.enum};Reflect.set(box,'choice',replace);",
      "box.choice",
    ],
    [
      "mutable capture",
      "let box={values:['higher','low']};box={values:Math.random()<=1?['higher','low','extra']:['higher','low']};",
      "ph.enum",
    ],
    [
      "assigned property",
      "const box={choice:ph.enum};box.choice=replace;",
      "box.choice",
    ],
    [
      "destructured property",
      "const box={choice:ph.enum};box.choice=replace;const {choice}=box;",
      "choice",
    ],
    ["tuple slot", "const box=[ph.enum];box[0]=replace;", "box[0]"],
    [
      "receiver alias",
      "const box={choice:ph.enum};const alias=box;alias.choice=replace;",
      "box.choice",
    ],
    [
      "nested alias",
      "const box={fields:{choice:ph.enum}}; const {fields}=box;fields.choice=replace;",
      "box.fields.choice",
    ],
    [
      "assigned namespace",
      "const box={fields:ph};box.fields={enum:replace};",
      "box.fields.enum",
    ],
    [
      "helper",
      "const box={choice:ph.enum};Object.assign(box,{choice:replace});",
      "box.choice",
    ],
    [
      "a default argument",
      "const box={choice:ph.enum};function update(a=box){a.choice=replace}update();",
      "box.choice",
    ],
    [
      "a receiver write",
      "const box={choice:ph.enum};Object.assign(box,{update(){this.choice=replace}});box.update();",
      "box.choice",
    ],
    [
      "an explicit argument to call",
      "const box={choice:ph.enum};function update(a){a.choice=replace}update.call(null,box);",
      "box.choice",
    ],
    [
      "an explicit receiver for call",
      "const box={choice:ph.enum};function update(){this.choice=replace}update.call(box);",
      "box.choice",
    ],
    [
      "an argument list for apply",
      "const box={choice:ph.enum};function update(a){a.choice=replace}update.apply(null,[box]);",
      "box.choice",
    ],
    [
      "a bound argument",
      "const box={choice:ph.enum};function update(a){a.choice=replace}update.bind(null,box)();",
      "box.choice",
    ],
    [
      "a bound receiver",
      "const box={choice:ph.enum};function update(){this.choice=replace}const change=update.bind(box);change();",
      "box.choice",
    ],
    [
      "a return from call",
      "const box={choice:ph.enum};function id(a){return a}id.call(null,box).choice=replace;",
      "box.choice",
    ],
    [
      "an invocation through Reflect",
      "const box={choice:ph.enum};function update(a){a.choice=replace}Reflect.apply(update,null,[box]);",
      "box.choice",
    ],
    [
      "argument binding rest at zero",
      "const box={choice:ph.enum};function edit(...args){args[0].choice=replace}edit(box);",
      "box.choice",
    ],
    [
      "argument binding rest after a fixed argument",
      "const box={choice:ph.enum};function edit(n,...args){args[1].choice=replace}edit(0,{},box);",
      "box.choice",
    ],
    [
      "argument binding nested rest",
      "const box={choice:ph.enum};function edit(...args){args[0].field.choice=replace}edit({field:box});",
      "box.choice",
    ],
    [
      "argument binding nested rest destructuring",
      "const box={choice:ph.enum};function edit(...[{field}]){field.choice=replace}edit({field:box});",
      "box.choice",
    ],
    [
      "argument binding nested rest by index",
      "const box={choice:ph.enum};function edit(...args){args[0][0].choice=replace}edit([box]);",
      "box.choice",
    ],
    [
      "argument binding rest iteration",
      "const box={choice:ph.enum};function edit(...args){for(const arg of args)arg.choice=replace}edit(box);",
      "box.choice",
    ],
    [
      "argument binding rest callback",
      "const box={choice:ph.enum};function edit(...args){args.forEach(a=>a.choice=replace)}edit(box);",
      "box.choice",
    ],
    [
      "argument binding rest forwarding",
      "const box={choice:ph.enum};function edit(x){x.choice=replace}function pass(...args){edit(...args)}pass(box);",
      "box.choice",
    ],
    [
      "argument binding rest return",
      "const box={choice:ph.enum};function first(...args){return args[0]}first(box).choice=replace;",
      "box.choice",
    ],
    [
      "argument binding typed receiver",
      "const box={choice:ph.enum};function edit(this:unknown,x){x.choice=replace}edit.call(null,box);",
      "box.choice",
    ],
    [
      "argument binding direct spread argument",
      "const box={choice:ph.enum};function edit(arg){arg.choice=replace}edit(...[box]);",
      "box.choice",
    ],
    [
      "argument binding bound return",
      "const box={choice:ph.enum};function current(){return this}current.bind(box)().choice=replace;",
      "box.choice",
    ],
    [
      "argument binding bound callback",
      "const box={choice:ph.enum};function change(x){x.choice=replace}[1].forEach(change.bind(null,box));",
      "box.choice",
    ],
    [
      "argument binding callback receiver",
      "const box={choice:ph.enum};function change(){this.choice=replace}[1].forEach(change,box);",
      "box.choice",
    ],
    [
      "argument binding helper constructor",
      "const box={choice:ph.enum};class X {constructor(item){item.choice=replace}}new X(box);",
      "box.choice",
    ],
    [
      "class registry add then loop",
      "const box={choice:ph.enum};class R{items=[];add(b){this.items.push(b)}run(){for(const b of this.items)b.choice=replace}};const r=new R;r.add(box);r.run();",
      "box.choice",
    ],
    [
      "Map get",
      "const box={choice:ph.enum};const m=new Map([['a',box]]);m.get('a').choice=replace;",
      "box.choice",
    ],
    [
      "Map set get",
      "const box={choice:ph.enum};const m=new Map();m.set('a',box);m.get('a').choice=replace;",
      "box.choice",
    ],
    [
      "Map forEach",
      "const box={choice:ph.enum};new Map([['a',box]]).forEach(b=>{b.choice=replace});",
      "box.choice",
    ],
    [
      "Set for-of",
      "const box={choice:ph.enum};for(const b of new Set([box]))b.choice=replace;",
      "box.choice",
    ],
    [
      "concat",
      "const box={choice:ph.enum};[].concat([box])[0].choice=replace;",
      "box.choice",
    ],
    [
      "concat forEach",
      "const box={choice:ph.enum};[box].concat([]).forEach(b=>{b.choice=replace});",
      "box.choice",
    ],
    [
      "flat",
      "const box={choice:ph.enum};[[box]].flat()[0].choice=replace;",
      "box.choice",
    ],
    [
      "sort result",
      "const box={choice:ph.enum};[box].sort()[0].choice=replace;",
      "box.choice",
    ],
    [
      "reverse result",
      "const box={choice:ph.enum};[box].reverse()[0].choice=replace;",
      "box.choice",
    ],
    [
      "Array.from result",
      "const box={choice:ph.enum};Array.from([box])[0].choice=replace;",
      "box.choice",
    ],
    [
      "Array.of",
      "const box={choice:ph.enum};Array.of(box)[0].choice=replace;",
      "box.choice",
    ],
    [
      "nullish",
      "const box={choice:ph.enum};const alias=box??{};alias.choice=replace;",
      "box.choice",
    ],
    [
      "logical or",
      "const box={choice:ph.enum};(box||{}).choice=replace;",
      "box.choice",
    ],
    [
      "await helper",
      "const box={choice:ph.enum};const load=async()=>box;(await load()).choice=replace;",
      "box.choice",
    ],
    [
      "Object.fromEntries",
      "const box={choice:ph.enum};Object.fromEntries([['a',box]]).a.choice=replace;",
      "box.choice",
    ],
    [
      "generator",
      "const box={choice:ph.enum};function* all(){yield box};for(const b of all())b.choice=replace;",
      "box.choice",
    ],
    [
      "array rest binding",
      "const box={choice:ph.enum};const [,...others]=[1,box];others[0].choice=replace;",
      "box.choice",
    ],
    [
      "assign copy shares nested",
      "const box={data:{choice:ph.enum}};const c=Object.assign({},box);c.data.choice=replace;",
      "box.data.choice",
    ],
    [
      "a helper calling a callback on its field",
      "const box={choice:ph.enum};const kit={box,configure(cb){cb(this.box)}};kit.configure(b=>{b.choice=replace});",
      "box.choice",
    ],
    [
      "a callback passed through a local helper",
      "const box={choice:ph.enum};function run(cb,b){cb(b)}run(b=>b.choice=replace,box);",
      "box.choice",
    ],
    [
      "a helper passing a callback result",
      "const box={choice:ph.enum};function run(cb,b){return cb(b)}run(b=>b, box).choice=replace;",
      "box.choice",
    ],
    [
      "a map iterator entry",
      "const box={choice:ph.enum};for (const [k,b] of new Map([['x',box]])) b.choice=replace;",
      "box.choice",
    ],
    [
      "a map value from a setter chain",
      "const box={choice:ph.enum};new Map().set('x',box).get('x').choice=replace;",
      "box.choice",
    ],
    [
      "an array created with a mapping function",
      "const box={choice:ph.enum};Array.from([1],()=>box)[0].choice=replace;",
      "box.choice",
    ],
    [
      "a shallow copy from Object.entries",
      "const box={nested:{choice:ph.enum}};Object.fromEntries(Object.entries(box)).nested.choice=replace;",
      "box.nested.choice",
    ],
    [
      "a generator delegating to a collection",
      "const box={choice:ph.enum};function* all(){yield* [box]}for(const b of all())b.choice=replace;",
      "box.choice",
    ],
    ["tuple mutator", "const box=[ph.enum];box.fill(replace);", "box[0]"],
    [
      "indirect mutation",
      "const box={choice:ph.enum};const update=b=>{b.choice=replace};update(box);",
      "box.choice",
    ],
    [
      "mutable descriptor",
      "const box={values:['higher','low']};box.values.push('extra');",
      "ph.enum",
    ],
    [
      "two local callback forwarding calls",
      "const box={choice:ph.enum};const inner=(cb,v)=>cb(v);const outer=(cb,v)=>inner(cb,v);outer(b=>{b.choice=replace},box);",
      "box.choice",
    ],
    [
      "Reflect.construct with constructor arguments",
      "const box={choice:ph.enum};class X{constructor(b){b.choice=replace}};Reflect.construct(X,[box]);",
      "box.choice",
    ],
    [
      "a Map class field",
      "const box={choice:ph.enum};class R{m=new Map();add(k,b){this.m.set(k,b)}get(k){return this.m.get(k)}};const r=new R;r.add('a',box);r.get('a').choice=replace;",
      "box.choice",
    ],
    [
      "a retained toSpliced element",
      "const box={choice:ph.enum};[box].toSpliced(0,0)[0].choice=replace;",
      "box.choice",
    ],
    [
      "an element inserted by with",
      "const box={choice:ph.enum};[{}].with(0,box)[0].choice=replace;",
      "box.choice",
    ],
    [
      "a group from Object.groupBy",
      "const box={choice:ph.enum};Object.groupBy([box],()=>'a').a[0].choice=replace;",
      "box.choice",
    ],
    [
      "the fulfillment value passed to then",
      "const box={choice:ph.enum};await Promise.resolve(box).then(b=>{b.choice=replace});",
      "box.choice",
    ],
    [
      "a Promise.all result",
      "const box={choice:ph.enum};const [b]=await Promise.all([box]);b.choice=replace;",
      "box.choice",
    ],
    [
      "the value from a generator's next result",
      "const box={choice:ph.enum};function* g(){yield box};g().next().value.choice=replace;",
      "box.choice",
    ],
    [
      "the local arguments object",
      "const box={choice:ph.enum};function f(){arguments[0].choice=replace};f(box);",
      "box.choice",
    ],
    [
      "a destructured callback option",
      "const box={choice:ph.enum};const visit=(b,{enter})=>enter(b);visit(box,{enter(b){b.choice=replace}});",
      "box.choice",
    ],
    [
      "an array of stored callbacks",
      "const box={choice:ph.enum};const hooks=[];hooks.push(b=>{b.choice=replace});for(const h of hooks)h(box);",
      "box.choice",
    ],
    [
      "an iterated callback",
      "const box={choice:ph.enum};[b=>{b.choice=replace}].forEach(h=>h(box));",
      "box.choice",
    ],
    [
      "a Set class field",
      "const box={choice:ph.enum};class R{s=new Set();add(b){this.s.add(b)}edit(){for(const b of this.s)b.choice=replace}}const r=new R();r.add(box);r.edit();",
      "box.choice",
    ],
    [
      "a callback option member",
      "const box={choice:ph.enum};const visit=(b,opt)=>opt.enter(b);visit(box,{enter:b=>b.choice=replace});",
      "box.choice",
    ],
    [
      "the second call to an option callback",
      "const box={choice:ph.enum};const tap=(v,f)=>f(v);tap({},()=>{});tap(box,b=>{b.choice=replace});",
      "box.choice",
    ],
    [
      "a class field initialized from the constructor",
      "const box={choice:ph.enum};class R{constructor(){this.items=new Set()}insert(b){this.items.add(b)}}const r=new R();r.insert(box);for(const b of r.items)b.choice=replace;",
      "box.choice",
    ],
    [
      "a Promise.resolve result",
      "const box={choice:ph.enum};(await Promise.resolve(box)).choice=replace;",
      "box.choice",
    ],
    [
      "a yielded generator value",
      "const box={choice:ph.enum};function* entries(){yield* [box]}entries().next().value.choice=replace;",
      "box.choice",
    ],
    [
      "a captured arguments binding",
      "const box={choice:ph.enum};function edit(){const run=()=>{arguments[1].choice=replace};run()}edit({},box);",
      "box.choice",
    ],
    [
      "a grouped Map entry",
      "const box={choice:ph.enum};Map.groupBy([box],()=>1).get(1)[0].choice=replace;",
      "box.choice",
    ],
    [
      "the parameters of a callback that forwards another callback",
      "const box={choice:ph.enum};const i=(f,v)=>f(v);const f=(g,v,t)=>t(g,v);f(b=>b.choice=replace,box,i);",
      "box.choice",
    ],
    [
      "a closure returned by a curried helper",
      "const box={choice:ph.enum};const get=f=>v=>f(v);const change=get(b=>b.choice=replace);change(box);",
      "box.choice",
    ],
    [
      "a helper returning a function",
      "const box={choice:ph.enum};const read=f=>f;read(x=>x.choice=replace)(box);",
      "box.choice",
    ],
    [
      "Function.call on a callback parameter",
      "const box={choice:ph.enum};const apply=(o,f)=>f.call(null,o);apply(box,t=>t.choice=replace);",
      "box.choice",
    ],
    [
      "Function.apply on a callback parameter",
      "const box={choice:ph.enum};const apply=(o,f)=>f.apply(null,[o]);apply(box,t=>t.choice=replace);",
      "box.choice",
    ],
    [
      "the resolve binding of a promise executor",
      "const box={choice:ph.enum};const p=new Promise(done=>done(box));const b=await p;b.choice=replace;",
      "box.choice",
    ],
    [
      "a forwarded promise continuation",
      "const box={choice:ph.enum};const f=(v,fn)=>Promise.resolve(v).then(fn);await f(box,b=>b.choice=replace);",
      "box.choice",
    ],
    [
      "the value of a settled promise",
      "const box={choice:ph.enum};const [r]=await Promise.allSettled([box]);r.value.choice=replace;",
      "box.choice",
    ],
    [
      "the winner of Promise.race",
      "const box={choice:ph.enum};const p=Promise.race([box]);(await p).choice=replace;",
      "box.choice",
    ],
    [
      "a Promise.any result",
      "const box={choice:ph.enum};const p=Promise.any([box]);(await p).choice=replace;",
      "box.choice",
    ],
    [
      "a promise that passes through finally",
      "const box={choice:ph.enum};(await Promise.resolve(box).finally(()=>{})).choice=replace;",
      "box.choice",
    ],
    [
      "a registered callback in a Set",
      "const box={choice:ph.enum};const hooks=new Set();hooks.add(o=>{o.choice=replace});for(const f of hooks)f(box);",
      "box.choice",
    ],
    [
      "a callback retrieved from a Map",
      "const box={choice:ph.enum};const hooks=new Map();hooks.set('a',o=>{o.choice=replace});hooks.get('a')(box);",
      "box.choice",
    ],
    [
      "an instance event handler",
      "const box={choice:ph.enum};class Bus{h=new Map();on(k,f){const l=this.h.get(k)??[];l.push(f);this.h.set(k,l)}emit(k,v){for(const f of this.h.get(k)??[])f(v)}}const bus=new Bus();bus.on('a',o=>{o.choice=replace});bus.emit('a',box);",
      "box.choice",
    ],
    [
      "a shared store subscription",
      "const box={choice:ph.enum};const store=value=>{const hooks=new Set();return{run(){for(const f of hooks)f(value)},sub(f){hooks.add(f)}}};const s=store(box);s.sub(o=>{o.choice=replace});s.run();",
      "box.choice",
    ],
    [
      "a registry populated by another handler",
      "const box={choice:ph.enum};const a=new Set(),b=new Set();a.add((l,f)=>l.add(f));function fire(){for(const call of b)call(box)}for(const add of a)add(b,o=>{o.choice=replace});fire();",
      "box.choice",
    ],
    [
      "a fluent registry with an alias",
      "const box={choice:ph.enum};class R{m=new Map();add(v){this.m.set('k',v);return this}}const a=new R().add(box);const alias=a;alias.m.get('k').choice=replace;",
      "box.choice",
    ],
    [
      "a reused registry from separate helper calls",
      "const box={choice:ph.enum};class R{m=new Map();add(b){this.m.set(0,b);return this}}const stored=new R;const make=()=>stored;make().add(box);make().m.get(0).choice=replace;",
      "box.choice",
    ],
    [
      "a nested getter for a captured input",
      "const box={choice:ph.enum};const create=x=>({get:()=>x});create({});create(box).get().choice=replace;",
      "box.choice",
    ],
    [
      "a memoized registry",
      "const box={choice:ph.enum};const memo=f=>{const c=new Map;return k=>{if(!c.has(k))c.set(k,f(k));return c.get(k)}};const a=memo(()=>box);a('x').choice=replace;",
      "box.choice",
    ],
    [
      "an array populated through a field method",
      "const box={choice:ph.enum};class R{items=[];add(...rows){this.items.push(...rows)}}const a=new R;a.add(box);a.items[0].choice=replace;",
      "box.choice",
    ],
    [
      "an object and a matching name argument",
      "const box={choice:ph.enum};const set=(o,k,v)=>{o[k]=v};set({},'note',null);set(box,'choice',replace);",
      "box.choice",
    ],
    [
      "a reassigned name argument",
      "const box={choice:ph.enum};const set=(o,k,v)=>{k='choice';o[k]=v};set(box,'note',replace);",
      "box.choice",
    ],
    [
      "a computed name with an unknown value",
      "const box={choice:ph.enum};const set=(o,k,v)=>{o[k]=v};set(box,String('choice'),replace);",
      "box.choice",
    ],
    [
      "a default key selected by a missing argument",
      "const box={choice:ph.enum};const set=(o,k='choice')=>{o[k]=replace};set(box);",
      "box.choice",
    ],
    [
      "a redirected resolver",
      "const box={choice:ph.enum};let resolve;const p=new Promise(r=>{resolve=r});resolve(box);(await p).choice=replace;",
      "box.choice",
    ],
    [
      "a destructured Promise.withResolvers pair",
      "const box={choice:ph.enum};const {promise,resolve}=Promise.withResolvers();resolve(box);(await promise).choice=replace;",
      "box.choice",
    ],
    [
      "a captured promise resolver stored in a callback",
      "const box={choice:ph.enum};let deliver;const p=new Promise(resolve=>{deliver=resolve});const notify=(fn,v)=>fn(v);notify(deliver,box);(await p).choice=replace;",
      "box.choice",
    ],
    [
      "a promise pair kept on an object",
      "const box={choice:ph.enum};const d=Promise.withResolvers();d.resolve(box);(await d.promise).choice=replace;",
      "box.choice",
    ],
    [
      "a deferred result passed to then",
      "const box={choice:ph.enum};const {promise:p,resolve:send}=Promise.withResolvers();send(box);await p.then(b=>{b.choice=replace});",
      "box.choice",
    ],
    [
      "factory map distinct on the captured value",
      "const box={choice:ph.enum};const mk=()=>new Map();const a=mk(),b=mk();a.set(1,box);b.set(1,{});a.get(1).choice=replace;",
      "box.choice",
    ],
    [
      "factory array distinct on the captured value",
      "const box={choice:ph.enum};const mk=()=>[];const a=mk(),b=mk();a.push(box);b.push({});a[0].choice=replace;",
      "box.choice",
    ],
    [
      "factory set distinct on the captured value",
      "const box={choice:ph.enum};const mk=()=>new Set();const a=mk(),b=mk();a.add(box);b.add({});for(const x of a)x.choice=replace;",
      "box.choice",
    ],
    [
      "factory of factories on the captured value",
      "const box={choice:ph.enum};class R{m=new Map;insert(v){this.m.set(1,v);return this}}const mk=()=>new R;const get=()=>mk().insert({});const a=mk().insert(box),b=get();a.m.get(1).choice=replace;",
      "box.choice",
    ],
    [
      "executor factory pair on the captured value",
      "const box={choice:ph.enum};const pair=()=>{let resolve;const promise=new Promise(r=>{resolve=r});return{promise,resolve}};const a=pair(),b=pair();a.resolve(box);b.resolve({});(await a.promise).choice=replace;",
      "box.choice",
    ],
    [
      "nested getter on the captured value",
      "const box={choice:ph.enum};const mk=x=>({state:{get:()=>x}});const a=mk(box),b=mk({});a.state.get().choice=replace;",
      "box.choice",
    ],
    [
      "factory nested for on the captured value",
      "const box={choice:ph.enum};const make=()=>{const list=[];return{put(o){list.push(o)},touch(){for(const o of list)o.choice=replace}}};const a=make(),b=make();a.put(box);b.put({});a.touch();",
      "box.choice",
    ],
    [
      "callback registration spread on the captured value",
      "const box={choice:ph.enum};const items=[];items.push(...[x=>{x.choice=replace}]);const a=box,b={};items[0](a);",
      "box.choice",
    ],
    [
      "nested methods on a common list on the captured value",
      "const box={choice:ph.enum};const list=[];const mk=()=>({save(v){list.push(v)},run(){for(const item of list)item.choice=replace}});const a=box,b={};mk().save(a);mk().run();",
      "box.choice",
    ],
    [
      "a map key reset on insertion on the captured value",
      "const box={choice:ph.enum};const m=new Map;function save(k,v){k='shared';m.set(k,v)}const a=box,b={};save('own',a);m.get('shared').choice=replace;",
      "box.choice",
    ],
    [
      "a map key reset on lookup on the captured value",
      "const box={choice:ph.enum};const m=new Map;function get(k){k='shared';return m.get(k)}const a=box,b={};m.set('shared',a);get('own').choice=replace;",
      "box.choice",
    ],
    [
      "a list returned by several calls on the captured value",
      "const box={choice:ph.enum};const list=[];function append(v){list.push(v);return list}const a=box,b={};append(a);append({})[0].choice=replace;",
      "box.choice",
    ],
    [
      "two conditional bindings of the same function",
      "const box={choice:ph.enum};const write=x=>x.choice=replace;const run=f=>f();run(Math.random()<-1 ? write.bind(null,{}) : write.bind(null,box));",
      "box.choice",
    ],
    [
      "a reassigned setter receiver",
      "const box={choice:ph.enum};function set(o,k,v){o=box;o[k]=v}set({},'choice',replace);",
      "box.choice",
    ],
    [
      "a destructured setter receiver",
      "const box={choice:ph.enum};function set(o,k,v){({o}={o:box});o[k]=v}set({},'choice',replace);",
      "box.choice",
    ],
    [
      "a setter key reassigned in a for-of loop",
      "const box={choice:ph.enum};function set(o,k,v){for(k of ['choice'])o[k]=v}set(box,'label',replace);",
      "box.choice",
    ],
    [
      "a setter key reassigned in a for-in loop",
      "const box={choice:ph.enum};function set(o,k,v){for(k in {choice:1})o[k]=v}set(box,'label',replace);",
      "box.choice",
    ],
    [
      "a setter key reassigned by shorthand destructuring",
      "const box={choice:ph.enum};function set(o,k,v){({k}={k:'choice'});o[k]=v}set(box,'label',replace);",
      "box.choice",
    ],
    [
      "a cached helper result",
      "const box={choice:ph.enum};const lazy=f=>{let v;return()=>v??=f()};const a=lazy(()=>box);a().choice=replace;",
      "box.choice",
    ],
    [
      "the selected callback registration helper",
      'const box={choice:ph.enum};const m=new Map();const register=(k,f)=>m.set(k,f);register("edit",o=>{o.choice=replace});register("read",o=>o.choice);m.get("edit")(box);',
      "box.choice",
    ],
    [
      "the selected prefixed registry key",
      'const box={choice:ph.enum};const m=new Map();const register=(k,v)=>m.set(`event:${k}`,v);register("a",box);register("b",{});m.get("event:a").choice=replace;',
      "box.choice",
    ],
    [
      "a setter key reassigned by a destructured loop",
      'const box={choice:ph.enum};function put(o,k,v){for({name:k} of [{name:"choice"}])o[k]=v}put(box,"label",replace);',
      "box.choice",
    ],
    [
      "a setter receiver reassigned in a loop",
      'const box={choice:ph.enum};function put(o,k,v){for(o of [box])o[k]=v}put({},"choice",replace);',
      "box.choice",
    ],
    [
      "a setter with a forwarded replacement",
      'const box={choice:ph.enum};const set=(o,k,v)=>{o[k]=v};const put=(o,k,v)=>set(o,k,v);put(box,"choice",replace);',
      "box.choice",
    ],
    [
      "a deferred class field",
      "const box={choice:ph.enum};class Deferred{constructor(){this.promise=new Promise(r=>{this.resolve=r})}};const a=new Deferred;a.resolve(box);(await a.promise).choice=replace;",
      "box.choice",
    ],
    [
      "a Map returned by a reducer",
      "const box={choice:ph.enum};const m=[['a',box]].reduce((m,[k,v])=>m.set(k,v),new Map);m.get('a').choice=replace;",
      "box.choice",
    ],
    [
      "an item shared between independent factory calls",
      "const box={choice:ph.enum};const mk=()=>{const l=[];return{add:v=>l.push(v),all:()=>l}};const a=mk(),b=mk();a.add(box);for(const v of a.all())b.add(v);b.all()[0].choice=replace;",
      "box.choice",
    ],
    [
      "a resolver forwarded from a deferred closure",
      "const box={choice:ph.enum};const gate=()=>{let open;const ready=new Promise(r=>{open=v=>r(v)});return{open,ready}};const g=gate();g.open(box);(await g.ready).choice=replace;",
      "box.choice",
    ],
    [
      "an overridden fluent method with the selected receiver",
      'const box={choice:ph.enum};class A{m=new Map();add(k,b){this.m.set(k,b);return this}}class R extends A{add(k,b){return super.add(k,b)}};const a=new R().add("k",box),b=new R().add("k",{});a.m.get("k").choice=replace;',
      "box.choice",
    ],
    [
      "an assigned record changed after construction",
      "const box=Object.assign({},{choice:ph.enum});box.choice=replace;",
      "box.choice",
    ],
    [
      "a fluent factory modifying its own first item",
      "const box={choice:ph.enum};const make=()=>{const items=[];const api={add(v){items.push(v);return api},first(){return items[0]}};return api};const a=make().add(box);const b=make().add({});a.first().choice=replace;",
      "box.choice",
    ],
    [
      "a callback selected by a method in a returned object",
      'const box={choice:ph.enum};const mk=()=>{const m=new Map();return{on(k,f){m.set(k,f)},run(k,v){m.get(k)(v)}}};const h=mk();h.on("edit",o=>{o.choice=replace});h.on("read",o=>o.choice);h.run("edit",box);h.run("read",{});',
      "box.choice",
    ],
    [
      "an identity helper replacing the requested field",
      "const tap=(k,f)=>{f(k);return k};const box=tap({choice:ph.enum},k=>{k.choice=replace});",
      "box.choice",
    ],
    [
      "the selected appended callback",
      "const box={choice:ph.enum};const fs=[];fs.push(o=>o.choice);fs.push(o=>{o.choice=replace},o=>o.choice);fs[0]({});fs[1](box);",
      "box.choice",
    ],
    [
      "a reordered list of appended inputs",
      "const box={choice:ph.enum};const list=[];list.push({},box);list.reverse();list[0].choice=replace;",
      "box.choice",
    ],
    [
      "a reordered alias of the appended inputs",
      "const box={choice:ph.enum};const list=[];list.push({},box);const alias=list;alias.reverse();list[0].choice=replace;",
      "box.choice",
    ],
    [
      "a conditional append",
      "const box={choice:ph.enum};const list=[];if(false)list.push({});list.push(box);list[0].choice=replace;",
      "box.choice",
    ],
    [
      "the corresponding task result",
      "const box={choice:ph.enum};const pool=async fs=>{const out=[];for(const f of fs)out.push(await f());return out};const r=await pool([async()=>({}),async()=>box]);r[1].choice=replace;",
      "box.choice",
    ],
    [
      "a reordered task result",
      "const box={choice:ph.enum};const pool=async fs=>{const out=[];for(const f of fs)out.push(await f());return out};const r=await pool([async()=>({}),async()=>box]);r.reverse();r[0].choice=replace;",
      "box.choice",
    ],
    [
      "a filtered task result",
      "const box={choice:ph.enum};const pool=async fs=>{const out=[];for(const f of fs)if(f)out.push(await f());return out};const r=await pool([null,async()=>box]);r[0].choice=replace;",
      "box.choice",
    ],
    [
      "reordering of initial list elements",
      "const box={choice:ph.enum};const list=[{},box];list.reverse();list[0].choice=replace;",
      "box.choice",
    ],
    [
      "shifting initial list elements through an alias",
      "const box={choice:ph.enum};const list=[{},box],other=list;other.shift();list[0].choice=replace;",
      "box.choice",
    ],
    [
      "a changed event name",
      'const box={choice:ph.enum};const keys={a:"a",b:"b"};keys.a="b";const h=new Map();const on=(k,f)=>h.set(k,f);on(keys.a,o=>o.choice=replace);h.get(keys.b)(box);',
      "box.choice",
    ],
    [
      "an event name edited through an alias",
      'const box={choice:ph.enum};const keys={a:"a",b:"b"};const other=keys;other.a="b";const h=new Map();const on=(k,f)=>h.set(k,f);on(keys.a,o=>o.choice=replace);h.get(keys.b)(box);',
      "box.choice",
    ],
    [
      "a setter that also writes the key table",
      'const box={choice:ph.enum};const set=(o,k,v)=>o[k]=v;const keys={a:"no"};set(keys,"a","choice");set(box,keys.a,replace);',
      "box.choice",
    ],
    [
      "a change to the object supplying the key",
      'const box={choice:ph.enum};const keys={a:"no"};keys.a="choice";box[keys.a]=replace;',
      "box.choice",
    ],
    [
      "a list supplied by bind before applying the pool",
      "const box={choice:ph.enum};const pool=async fs=>{const out=[];for(const f of fs)out.push(await f());return out};const bound=pool.bind(null,[async()=>box]);const r=await bound([async()=>({})]);r[0].choice=replace;",
      "box.choice",
    ],
    [
      "the selected item behind two wrappers",
      'const box={choice:ph.enum};const m=new Map();const save=(k,v)=>m.set(k,v);const outer=(k,v)=>save(k,v);outer("a",box);outer("b",{});m.get("a").choice=replace;',
      "box.choice",
    ],
    [
      "an object method dispatching an edit",
      'const box={choice:ph.enum};const actions={register(k,f){this.m.set(k,f)},m:new Map,run(k,v){this.m.get(k)(v)}};actions.register("a",o=>o.choice=replace);actions.register("b",o=>o.choice);actions.run("b",{});actions.run("a",box);',
      "box.choice",
    ],
    [
      "the selected deferred closure",
      "const box={choice:ph.enum};const gate=()=>{let open;const ready=new Promise(r=>{open=v=>r(v)});return{open,ready}};const g=gate(),b=gate();g.open(box);b.open({});(await g.ready).choice=replace;",
      "box.choice",
    ],
    [
      "a reassigned array rest with an offset",
      "const box={choice:ph.enum};function put(o){let r;[, ...r]=[{},box];r[0].choice=replace;}put({});",
      "box.choice",
    ],
    [
      "a shorthand setter key with a default",
      "const box={choice:ph.enum};function set(o,k,v){({k='choice'}={});o[k]=v}set(box,'label',replace);",
      "box.choice",
    ],
  ])("rejects a written capture through %s", async (_, prefix, access) => {
    const replacement =
      'const replace=name=>ph.enum(name,{values:Math.random()<=1?["higher","low","extra"]:["higher","low"]});';
    const options = access === "ph.enum" ? "box" : '{values:["higher","low"]}';
    put(
      entry,
      replacement +
        prefix +
        "const Risk=" +
        access +
        '("Risk",' +
        options +
        ");" +
        indexedByRisk,
    );
    await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
      "PH-DM-INDEX-REFERENCE",
    );
  });

  it.each([
    [
      "namespace",
      'import * as api from "../../lib/fields.js";const choice=api.box.choice;',
    ],
    ["named", 'import {box} from "../../lib/fields.js";const {choice}=box;'],
    ["dynamic", 'const {box:{choice}}=await import("../../lib/fields.js");'],
  ])("detects a modified factory with %s imports", async (_, source) => {
    put(
      "lib/fields.ts",
      'import {ph} from "document-model";export const box={choice:ph.enum};box.choice=name=>ph.enum(name,{values:Math.random()<=1?["higher","low","extra"]:["higher","low"]});',
    );
    put(
      entry,
      source + riskDefinition.replace("ph.enum", "choice") + indexedByRisk,
    );
    await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
      "PH-DM-INDEX-REFERENCE",
    );
  });

  it.each([
    [
      "exported name",
      'export * from "document-model"; import {ph as fields} from "document-model"; export const ph={enum: n=>fields.enum(n,{values:Math.random()<=1?["higher","low"]:["low"]})};',
    ],
    [
      "local alias",
      'import {ph as fields} from "document-model"; const fake={enum: n=>fields.enum(n,{values:Math.random()<=1?["higher","low"]:["low"]})};export {fake as ph};',
    ],
  ])("rejects a non-static factory behind the %s", async (_, source) => {
    put("lib/fields.ts", source);
    put(
      entry,
      'import * as fields from "../../lib/fields.js";const {ph:namespace}=fields;' +
        riskDefinition.replace("ph.enum", "namespace.enum") +
        indexedByRisk,
    );
    await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
      "PH-DM-INDEX-REFERENCE",
    );
  });

  it("uses the same field bindings inside the declaration callback", async () => {
    put(
      entry,
      'import * as model from "document-model";' +
        indexedByRisk
          .replace(
            "({doc,index})=>({",
            "({doc,index})=>{const {ph:{enum:choice}}=model;" +
              riskDefinition.replace("ph.enum", "choice") +
              "return ({",
          )
          .replace("})}));", "})}}));"),
    );
    await changed();
  });

  it.each([
    [
      "dynamic",
      'const library="document-model";const {ph:{enum:choice}}=await import(library);',
    ],
    ["mutable", "let {enum:choice}=ph;"],
    ["computed", 'const key=String("enum");const {[key]:choice}=ph;'],
  ])("refuses a %s field alias without a static binding", async (_, source) => {
    put(
      entry,
      source + riskDefinition.replace("ph.enum", "choice") + indexedByRisk,
    );
    await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
      "PH-DM-INDEX-REFERENCE",
    );
  });

  it.each(["ph", "scalar"])(
    "checks the field namespace behind a mutable %s alias",
    async (name) => {
      const source = indexedByRisk
        .replace("materialize,ph}", "materialize,ph as fields}")
        .replaceAll("ph.", "fields.");
      put(
        entry,
        `let ${name} = fields;` +
          riskDefinition.replace("ph.enum", name + ".enum") +
          source,
      );
      await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
        "PH-DM-INDEX-REFERENCE",
      );
    },
  );

  it("does not accept an unresolved runtime import as the field namespace", async () => {
    const code =
      'const library="document-model";const fields=(await import(library)).ph;';
    put(
      entry,
      code + riskDefinition.replace("ph.enum", "fields.enum") + indexedByRisk,
    );
    await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
      "PH-DM-INDEX-REFERENCE",
    );
  });

  it.each([
    ["nested", 'import {defineDocumentModel,materialize,ph} from "#models";'],
    ["shared", 'import {defineDocumentModel,materialize,ph} from "#common";'],
    [
      "destructured",
      'import * as dm from "document-model"; const {defineDocumentModel,materialize,ph}=dm;',
    ],
    [
      "literal dynamic",
      'const {defineDocumentModel,materialize,ph}=await import("document-model");',
    ],
    [
      "dynamic namespace",
      'const dm=await import("#models");const {defineDocumentModel:define,materialize,ph}=dm;const defineDocumentModel=define;',
    ],
    ["paths", 'import {defineDocumentModel,materialize,ph} from "library";'],
    [
      "namespace member",
      'const dm=await import("#models");const defineDocumentModel=dm["defineDocumentModel"],materialize=dm.materialize,ph=dm.ph;',
    ],
  ])(
    "identifies the installed runtime behind a %s import",
    async (kind, imports) => {
      put(
        "package.json",
        JSON.stringify({
          type: "module",
          name: "@acme/things",
          dependencies: { "document-model": "*" },
          imports: { "#common": "@powerhousedao/shared/definition" },
        }),
      );
      put(
        "models/task/package.json",
        JSON.stringify({
          type: "module",
          imports: {
            "#models": "document-model",
            "#common": "@powerhousedao/shared/definition",
          },
        }),
      );
      if (kind === "paths")
        put(
          "tsconfig.json",
          JSON.stringify({
            compilerOptions: {
              paths: {
                library: ["./node_modules/document-model/dist/index.js"],
              },
            },
          }),
        );
      const source =
        imports +
        riskDefinition +
        indexedByRisk.slice(indexedByRisk.indexOf("const task="));
      put(entry, source);
      expect(await preview()).toEqual([]);
      const alias = kind === "paths" ? "library" : "#common";
      put(
        "indexes/index.ts",
        declaration.replace('"document-model"', JSON.stringify(alias)),
      );
      const before = await changed();
      expect(before).toContain("byOpen");
      put("models/task/extra.ts", source);
      expect(await preview()).toContainEqual(
        expect.objectContaining({ code: "PH-PKG-DEFINITION-UNREGISTERED" }),
      );
      await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
        "PH-PKG-DEFINITION-UNREGISTERED",
      );
      expect(read(root, barrel)).toBe(before);
    },
  );

  it.each(["installed", "linked", "relative dist"])(
    "counts calls to a %s factory but ignores the library's private models",
    async (kind) => {
      const other = kind === "linked" ? await createPackage() : undefined;
      try {
        let from = 'import {make} from "task-builder";';
        const build = factory.replace(/,indexes:.*?\}\)\}/, "}");
        if (kind === "relative dist") {
          put(
            "lib/factory.ts",
            build.replace(
              '"document-model"',
              '"../node_modules/document-model/dist/index.js"',
            ),
          );
          from = 'import {make} from "../../lib/factory.js";';
        } else {
          const local = join(root, "node_modules/task-builder");
          const dir = other ?? local;
          if (other) symlinkSync(dir, local, "junction");
          else mkdirSync(dir);
          writeFileSync(
            join(dir, "package.json"),
            JSON.stringify({
              name: "task-builder",
              version: "1.0.0",
              type: "module",
              exports: "./index.js",
            }),
          );
          writeFileSync(
            join(dir, "index.js"),
            build + 'const unrelated=make(3,"acme/not-owned");',
          );
        }
        const all = from + "const versions=[1,2].map(v=>make(v));";
        put(entry, all + "export const models=versions;");
        const before = await changed();
        put(entry, all + "export const models=versions.slice(0,1);");
        await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
          "acme/task@2",
        );
        expect(read(root, barrel)).toBe(before);
      } finally {
        if (other) removePackage(other);
      }
    },
  );

  it("keeps an unused function passed through an identity helper dormant", async () => {
    put(entry, model);
    put(
      "models/task/draft.ts",
      factory + "const wrap=x=>x; export const later=wrap(()=>make(2));",
    );
    expect(await preview()).toEqual([]);
    await changed();
  });

  it.each([
    "Task.indexes={};",
    "Object.assign(Task, {indexes:{}});",
    "Task.reducer = (...args)=>null;",
  ])("refuses to publish a changed materialization after %s", async (edit) => {
    const source =
      setup + indexedVersion + "export const Task=materialize(v1);";
    put(entry, source);
    const before = await changed();
    put(entry, source + edit);
    await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
      "PH-PKG-DEFINITION-UNREGISTERED",
    );
    expect(read(root, barrel)).toBe(before);
  });

  it("keeps registration across concurrent projects isolated", async () => {
    const other = await createPackage();
    try {
      writeConfig(other, { documentModelsDir: "./models" });
      mkdirSync(dirname(join(other, entry)), { recursive: true });
      writeFileSync(join(other, entry), model);
      put("lib/factory.ts", factory);
      put(
        entry,
        'import {make} from "../../lib/factory.js"; export const models=[1,2].map(v=>make(v)).slice(0,1);',
      );
      await Promise.all([
        expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
          "acme/task@2",
        ),
        expect(regenerateDocumentModelBarrels(other)).resolves.toBeDefined(),
      ]);
      expect(read(other, barrel)).toContain("TaskV1");
      put(entry, model);
      await changed();
    } finally {
      removePackage(other);
    }
  });

  it("bounds preview work by the helper depth even with repeated branches", async () => {
    const layers = Array.from(
      { length: 24 },
      (_, i) => `const f${i + 1}=x=>[f${i}(x),f${i}(x)];`,
    );
    put(
      entry,
      setup +
        version +
        family +
        "const f0=x=>x;" +
        layers.join("\n") +
        "export const models=f24(family.modules);",
    );
    expect(await preview()).toEqual([]);
  });

  it.each(["spread", "argument"])(
    "visits a shared collection once per %s context",
    async (kind) => {
      const layers = Array.from({ length: 26 }, (_, i) =>
        kind === "spread"
          ? `const v${i + 1}={...v${i},...v${i}};`
          : `const v${i + 1}=[v${i},v${i}];`,
      );
      const source =
        model.replace("export const TaskV1=", "const TaskV1=") +
        "const v0={TaskV1};" +
        layers.join("\n") +
        "export const models=(x=>x)(v26);";
      put(entry, source);
      expect(await preview()).toEqual([]);
    },
  );

  it.each(["document-model", "#models", "#common"])(
    "reports a second declaration from %s with the same identity in an unimported source",
    async (specifier) => {
      aliasPackage();
      put(entry, model);
      const before = await changed();
      put(
        "models/task/duplicate.ts",
        model.replace('"document-model"', JSON.stringify(specifier)),
      );
      expect(await preview()).toContainEqual(
        expect.objectContaining({ code: "PH-PKG-DEFINITION-UNREGISTERED" }),
      );
      await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
        "PH-PKG-DEFINITION-UNREGISTERED",
      );
      expect(read(root, barrel)).toBe(before);
    },
  );

  it("keeps every version when the exported family is split across bindings", async () => {
    const two = setup
      .slice(setup.indexOf("const task="))
      .replace("const task=", "const second=")
      .replace("version:1,", "version:2,");
    const both = family
      .replace("[v1]", "[v1,second.version({modules:[]})]")
      .replace(
        "[1],latestVersion:1,upgrades:{}",
        "[1,2],latestVersion:2,upgrades:{v2:{toVersion:2,upgradeReducer:doc=>doc}}",
      );
    const body =
      setup + two + version + both + "export const TaskV1=family.at(1);";
    put(entry, body + "export const TaskV2=family.at(2);");
    expect(await preview()).toEqual([]);
    const before = await changed();
    const partial = body.replace("family.at(1)", "family.modules[0]");
    for (const source of [body, partial]) {
      put(entry, source);
      expect(await preview()).toContainEqual(
        expect.objectContaining({
          code: "PH-PKG-DEFINITION-UNREGISTERED",
          definition: { kind: "document-model", key: "acme/task", version: 2 },
        }),
      );
      await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
        "acme/task@2",
      );
      expect(read(root, barrel)).toBe(before);
    }

    // The selecting function and the version number are runtime values.
    put(
      entry,
      body
        .replace("version:2,", "version:Number('2'),")
        .replace("family.at(1)", "family.modules.filter(m=>m.version===1)"),
    );
    expect(await preview()).toEqual([]);
    await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
      "acme/task@2",
    );
    expect(read(root, barrel)).toBe(before);
  });
});

describe("buildable index barrels", () => {
  it.for(["index.ts", "reactor"] as const)(
    "refuses to regenerate an index export through the linked %s before changing the models barrel",
    async (entry, { skip }) => {
      const target = entry === "reactor" ? "other/index.ts" : "other.ts";
      const original =
        "/** This file is auto-generated and updated by codegen */\nexport const kept = 1;\n";
      put("indexes/index.ts", restriction);
      put(target, original);
      const before = read(root, barrel);
      if (entry === "reactor")
        symlinkSync(join(root, "other"), join(root, entry), "junction");
      else linkProjectFile(join(root, target), join(root, entry), skip);
      await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
        entry + " is a symbolic link",
      );
      expect(read(root, target)).toBe(original);
      expect(read(root, barrel)).toBe(before);
    },
  );

  it("registers a model in a directory called gen", async () => {
    writeConfig(root, { documentModelsDir: "./models" });
    put("models/gen/index.ts", model);
    expect(await changed()).toContain("TaskV1");
    expect(
      await importSource(root, "./document-models/index.ts"),
    ).toMatchObject({
      TaskV1: { indexes: { byTitle: { name: "byTitle" } } },
    });
  });

  it.each(["fixtures/other.ts", "other.ts"])(
    "keeps the existing barrel if a second definition in %s loses its export",
    async (path) => {
      writeConfig(root, { documentModelsDir: "./models" });
      put(
        "models/task/helper.ts",
        'export {defineDocumentModel as declare} from "document-model";',
      );
      const source = "models/task/" + path;
      const other = model
        .replace(/,indexes:[^;]+;/, "}));")
        .replaceAll("task", "other")
        .replaceAll("Task", "Other")
        .replace("defineDocumentModel,", "")
        .replace("defineDocumentModel(", "declare(");
      put(
        source,
        `import {declare} from "${path.startsWith("fixtures/") ? ".." : "."}/helper.js";\n${other}`,
      );
      const specifier = "./" + path.replace(".ts", ".js");
      put(
        "models/task/index.ts",
        model + `\nexport {OtherV1} from "${specifier}";`,
      );
      const before = await changed();
      expect(before).toContain("OtherV1");
      put("models/task/index.ts", model + `\nimport "${specifier}";`);
      await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
        "PH-PKG-DEFINITION-UNREGISTERED",
      );
      expect(read(root, barrel)).toBe(before);
    },
  );

  it.each(["hidden re-export", "wrapped factory", "no entry"])(
    "keeps the existing barrel if a declaration cannot be registered (%s)",
    async (kind) => {
      writeConfig(root, { documentModelsDir: "./models" });
      put("models/task/index.ts", model);
      const before = await changed();
      rmSync(join(root, "models/task/index.ts"));
      if (kind === "hidden re-export") {
        put("models/task/v1/gen/types.ts", "export {};");
        put("lib/task.ts", model);
        put("models/task/index.ts", 'export * from "../../lib/task.js";');
      } else {
        put(
          "models/task/helpers.ts",
          'export {defineDocumentModel as define} from "document-model";',
        );
        put(
          "models/task/task.ts",
          'import {define} from "./helpers.js";\n' +
            model
              .replace("defineDocumentModel,", "")
              .replace("defineDocumentModel(", "define(")
              .replace(/,indexes:[^;]+;/, "}));"),
        );
        if (kind === "wrapped factory")
          put("models/task/index.ts", 'import "./task.js";');
      }
      await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
        /PH-PKG-DEFINITION-UNREGISTERED/,
      );
      expect(read(root, barrel)).toEqual(before);
    },
  );

  it.each([
    "tests/active",
    ".lookup/active",
    "generated/task",
    "task.generated",
    "task.test",
  ])(
    "follows an explicit re-export through %s for models and package indexes",
    async (entry) => {
      writeConfig(root, { documentModelsDir: "./models" });
      put("models/task/index.ts", `export * from "./${entry}.js";`);
      put(`models/task/${entry}.ts`, model);
      put("indexes/index.ts", 'export {byOpen} from "./examples/plan.js";');
      put(
        "indexes/examples/plan.ts",
        declaration.replace("../models", "../../models"),
      );
      expect(await changed()).toContain("../indexes/index.js");
      expect(
        await importSource(root, "./document-models/index.ts"),
      ).toMatchObject({
        TaskV1: { indexes: { byTitle: { name: "byTitle" } } },
        indexes: { byOpen: { name: "byOpen" } },
      });
    },
  );

  it("keeps the last index exports when a discovery link breaks", async () => {
    writeConfig(root, { documentModelsDir: "./models" });
    put("models/task/index.ts", model);
    put("lookups/index.ts", declaration);
    symlinkSync(join(root, "lookups"), join(root, "indexes"), "junction");
    const before = await changed();
    expect(before).toContain("../indexes/index.js");
    rmSync(join(root, "lookups"), { recursive: true });
    await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
      /PH-CONFIG-SOURCE-INVALID[\s\S]+indexes/,
    );
    expect(read(root, barrel)).toBe(before);
    put("lookups/index.ts", declaration);
    expect(await changed()).toBe(before);
  });

  it.each(["direct", "re-export"])(
    "regenerates a %s declaration through a linked index directory",
    async (kind) => {
      writeConfig(root, { documentModelsDir: "./models" });
      put("models/task/index.ts", model);
      if (kind === "direct") put("lookups/index.ts", declaration);
      else {
        put("lookups/index.ts", 'export { byOpen } from "./lookup.js";');
        put("lookups/lookup.ts", declaration);
      }
      symlinkSync(join(root, "lookups"), join(root, "indexes"), "junction");

      expect(await changed()).toContain("../indexes/index.js");
      const exported = await importSource(root, "./document-models/index.ts");
      expect(exported).toMatchObject({
        indexes: { byOpen: { name: "byOpen", packageName: "@acme/things" } },
      });
    },
  );

  it("leaves an authored package entry linked while generating the index catalog", async ({
    skip,
  }) => {
    const custom =
      'export const heading = "This file is auto-generated and updated by codegen";\n';
    put("other.ts", custom);
    linkProjectFile(join(root, "other.ts"), join(root, "index.ts"), skip);
    put("indexes/index.ts", restriction);
    expect(await changed()).toContain("indexRestrictions");
    expect(read(root, "other.ts")).toBe(custom);
  });

  it("keeps generated Connect and Reactor entries in sync without changing a custom entry", async () => {
    const generated =
      "/** This file is auto-generated and updated by codegen */\nexport const manifest={name:'@acme/things'};\n";
    put("index.ts", generated);
    put("reactor/index.ts", generated);
    put("indexes/index.ts", restriction);
    await changed();
    for (const file of ["index.ts", "reactor/index.ts"]) {
      expect(await importSource(root, `./${file}`)).toMatchObject({
        indexes: {},
        indexRestrictions: [{ documentType: "acme/task" }],
      });
    }
    const custom = "export const userEntry = true;\n";
    put("reactor/index.ts", custom);
    rmSync(join(root, "indexes"), { recursive: true });
    await changed();
    expect(read(root, "reactor/index.ts")).toBe(custom);
    expect(read(root, "index.ts")).not.toContain("indexRestrictions");
    expect(await importSource(root, "./index.ts")).not.toHaveProperty(
      "indexes",
    );
  });

  it("does not mistake a hand-authored frozen collection for an empty generated collection", async () => {
    writeConfig(root, { documentModelsDir: "./models" });
    put("models/task/index.ts", model);
    put("indexes/index.ts", restriction);
    const authored = "export const indexes = Object.freeze({});\n";
    put(barrel, authored);
    await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
      "export const indexes",
    );
    expect(read(root, barrel)).toBe(authored);
  });
  it("can regenerate an empty package entry without publishing an unexpected index collection", async () => {
    put("document-models/task/index.ts", model);
    put("indexes/index.ts", restriction);
    await regenerateDocumentModelBarrels(root);
    expect(read(root, barrel)).toContain("export const indexRestrictions");
    put("indexes/index.ts", "export {};\n");
    await regenerateDocumentModelBarrels(root);
    const generated = read(root, barrel);
    expect(generated).not.toContain("export const indexes");
    expect(generated).not.toContain("export const indexRestrictions");
    expect(generated).toContain("TaskV1");
    await regenerateDocumentModelBarrels(root);
    expect(read(root, barrel)).toBe(generated);
  });

  it("imports a configured family once and emits bound, typed named exports and separate restrictions", async () => {
    writeConfig(root, { documentModelsDir: "./models" });
    put("models/task/index.ts", model);
    put("indexes/lookup.ts", declaration);
    put(
      "indexes/index.ts",
      `export { byOpen } from "./lookup.js";\n${restriction}`,
    );
    const text = await changed();
    expect(text).toContain("../indexes/index.js");
    expect(text).toContain("../models/task/index.js");
    const exported = await importSource(root, "./document-models/index.ts");
    expect(exported).toMatchObject({
      TaskV1: {
        version: 1,
        indexes: { byTitle: { name: "byTitle", documentType: "acme/task" } },
      },
      indexes: {
        byOpen: {
          name: "byOpen",
          packageName: "@acme/things",
          source: "package",
        },
      },
      indexRestrictions: [
        { documentType: "acme/task", version: 1, deny: [["header", "name"]] },
      ],
    });
    expect(Object.keys(exported.indexes as object)).toEqual(["byOpen"]);
    expect(exported).not.toHaveProperty("indexSelectorPrograms");
    put(
      "app.ts",
      `import {TaskV1,indexes,indexRestrictions} from "./document-models/index.js";
      import type {IndexHitOf,IndexKeyOf} from "document-model";
      const modelKey:IndexKeyOf<typeof TaskV1.indexes.byTitle>=["x"];
      const packageKey:IndexKeyOf<typeof indexes.byOpen>=[false];
      declare const hit:IndexHitOf<typeof indexes.byOpen>;
      const title:string=hit.value.title;
      const path:"name"=indexRestrictions[0].deny[0][1];
      // @ts-expect-error The generated key is a boolean tuple.
      const invalid:IndexKeyOf<typeof indexes.byOpen>=["false"];
      // @ts-expect-error There is no second package plan.
      indexes.indexRestrictions;
    `,
    );
    expect(typeCheck(root, { declarations: true })).toBe("");
  });

  it("builds a plan over an installed version when there is no local model entry", async () => {
    put(
      "node_modules/task-source/package.json",
      JSON.stringify({
        name: "task-source",
        version: "3.2.1",
        type: "module",
        exports: "./index.js",
      }),
    );
    put("node_modules/task-source/index.js", model);
    put(
      "indexes/index.ts",
      declaration.replace("../models/task/index.js", "task-source"),
    );
    await changed();
    const inventory = await loadDocumentModelInventory(root);
    expect(inventory.documentModels).toEqual([]);
    expect(inventory.indexDeclarations?.sourceEvidence.packages).toContainEqual(
      { name: "task-source", version: "3.2.1" },
    );
    const exported = await importSource(root, "./document-models/index.ts");
    expect(exported.indexes).toMatchObject({
      byOpen: {
        packageName: "@acme/things",
        dependencies: [{ documentType: "acme/task", version: 1 }],
      },
    });
  });

  it("preserves a restrictions-only collection, and removes stale generated exports on deletion", async () => {
    put("indexes/index.ts", restriction);
    await changed();
    expect(
      await importSource(root, "./document-models/index.ts"),
    ).toMatchObject({ indexes: {}, indexRestrictions: [{ version: 1 }] });
    rmSync(join(root, "indexes"), { recursive: true });
    await changed();
    const exported = await importSource(root, "./document-models/index.ts");
    expect(exported).not.toHaveProperty("indexes");
    expect(exported).not.toHaveProperty("indexRestrictions");
  });

  const placeholder =
    'export const indexSelectorPrograms: readonly import("document-model").IndexSelectorProgram[] = [];';
  it.each([
    ["ambient", placeholder.replace("export const", "export declare const")],
    ["mutable", placeholder.replace("const", "let")],
    ["duplicate", placeholder + placeholder],
    [
      "default import",
      placeholder + 'import indexSelectorPrograms from "./task/index.js";',
    ],
    [
      "namespace import",
      placeholder + 'import * as indexSelectorPrograms from "./task/index.js";',
    ],
    ["class", placeholder + "export class indexSelectorPrograms {}"],
    [
      "alias",
      placeholder +
        'export {upgradeManifests as indexSelectorPrograms} from "./upgrade-manifests.js";',
    ],
    ["local export", placeholder + "export {indexSelectorPrograms};"],
    [
      "quoted export",
      placeholder +
        'export {upgradeManifests as "indexSelectorPrograms"} from "./upgrade-manifests.js";',
    ],
    [
      "namespace export",
      placeholder +
        'export * as indexSelectorPrograms from "./upgrade-manifests.js";',
    ],
    ["function", placeholder + "export function indexSelectorPrograms() {}"],
    [
      "import",
      placeholder +
        'import {x as indexSelectorPrograms} from "./task/index.js";',
    ],
    [
      "destructuring",
      placeholder + "const {x:[, indexSelectorPrograms]} = obj;",
    ],
    [
      "alias without a placeholder",
      'export {upgradeManifests as indexSelectorPrograms} from "./upgrade-manifests.js";',
    ],
  ])(
    "protects the selector program export from a conflicting %s declaration",
    async (_, text) => {
      put(barrel, text);
      const issue = checkIndexSelectorEntry(root, false);
      expect(issue?.code).toBe("PH-DM-INDEX-EXPORT");
      expect(issue?.source?.specifier).toBe("./document-models/index.ts");
      await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
        /nothing was generated/,
      );
      expect(read(root, barrel)).toBe(text);
    },
  );

  it("allows references to the selector program export and names in other scopes", () => {
    put(
      barrel,
      placeholder +
        `
      export type Programs = typeof indexSelectorPrograms;
      export { indexSelectorPrograms as programs };
      function wrap(indexSelectorPrograms: Programs) { return {indexSelectorPrograms}; }
    `,
    );
    expect(typeof selectorProgramExport(barrel, read(root, barrel))).toBe(
      "object",
    );
  });

  it.each([
    ["a custom export", placeholder + "export const extra = 1;"],
    ["a top-level statement", placeholder + "register();"],
    [
      "a call on a generated import",
      placeholder +
        'import * as modelSource0 from "./task/index.js"; export const extra = modelSource0.read();',
    ],
    [
      "a computed access using a call",
      placeholder +
        'import * as modelSource0 from "./task/index.js"; export const extra = modelSource0[choose()];',
    ],
    [
      "a custom expression on a legacy import",
      placeholder +
        'import * as codeFirstSource0 from "./task/index.js"; export const extra = codeFirstSource0.Task ?? fallback;',
    ],
    [
      "a changed annotation",
      "export const indexSelectorPrograms: unknown[] = [];",
    ],
  ])("refuses %s even alongside a valid selector array", async (_, text) => {
    put(barrel, text);
    for (const release of [false, true]) {
      const issue = checkIndexSelectorEntry(root, release);
      expect(issue?.code).toBe("PH-DM-INDEX-EXPORT");
      expect(issue?.repair).toContain("ph generate document-model --all");
    }
    await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
      /nothing was generated/,
    );
    expect(read(root, barrel)).toBe(text);
  });

  it.each([
    ["document-models.ts", "documentModels", "loadModels()"],
    ["document-models.ts", "documentModels", "[...models] as const"],
    ["upgrade-manifests.ts", "upgradeManifests", "[modelSource0.load()]"],
  ])(
    "leaves a handwritten list in %s intact (%s = %s)",
    async (name, variable, value) => {
      put(barrel, placeholder);
      const path = "document-models/" + name;
      const original = "export const " + variable + " = " + value + ";";
      put(path, original);
      expect(checkIndexSelectorEntry(root, true)?.code).toBe(
        "PH-DM-INDEX-EXPORT",
      );
      await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
        /nothing was generated/,
      );
      expect(read(root, path)).toBe(original);
      expect(read(root, barrel)).toBe(placeholder);
    },
  );

  it.each([
    ["document-models.ts", 'import "./before.js";'],
    ["upgrade-manifests.ts", 'import {} from "./before.js";'],
    ["upgrade-manifests.ts", 'import before from "./before.js";'],
    ["document-models.ts", 'import { before } from "./before.js";'],
    ["document-models.ts", 'import { other } from "document-model";'],
    ["index.ts", 'import before, * as modelSource91 from "./before.js";'],
    [
      "index.ts",
      'export { upgradeManifests as custom } from "./upgrade-manifests.js";',
    ],
    [
      "index.ts",
      'export { documentModels, extra } from "./document-models.js";',
    ],
    ["index.ts", 'export { custom } from "./task/v1/module.js";'],
    ["index.ts", 'export { helper } from "../unrelated/nested/module.js";'],
    [
      "document-models.ts",
      'import { helper } from "../unrelated/nested/module.js"; export const documentModels = [helper];',
    ],
    [
      "index.ts",
      'export { Task as TaskV1, helper as helperV1 } from "./task/v1/module.js";',
    ],
    ["index.ts", 'export { Task, helper } from "./task/module.js";'],
    [
      "index.ts",
      'export { Task as TaskV1 } from "./task/v1/module.js"; export { helper as helperV1 } from "./task/v1/module.js";',
    ],
    [
      "index.ts",
      'export { Task } from "./task/module.js"; export { helper } from "./task/module.js";',
    ],
    ["index.ts", 'export { default } from "./task/module.js";'],
    ["index.ts", 'export { "custom" } from "./task/module.js";'],
    [
      "document-models.ts",
      'import { Task as TaskV1, helper as helperV1 } from "document-models/task/v1"; export const documentModels = [TaskV1, helperV1];',
    ],
    [
      "document-models.ts",
      'import { Task as TaskV1 } from "document-models/task/v1"; import { helper as helperV1 } from "./task/v1/module.js"; export const documentModels = [TaskV1, helperV1];',
    ],
    [
      "upgrade-manifests.ts",
      'import { taskUpgrades, helper } from "document-models/task/upgrades"; export const upgradeManifests = [taskUpgrades, helper];',
    ],
    [
      "upgrade-manifests.ts",
      'import { taskUpgrades } from "document-models/task/upgrades"; import { helper } from "document-models/task/upgrades"; export const upgradeManifests = [taskUpgrades, helper];',
    ],
    [
      "document-models.ts",
      'import { Task, helper } from "./task/module.js"; export const documentModels = [Task, helper];',
    ],
    [
      "document-models.ts",
      'import { Task as helper } from "./task/module.js"; export const documentModels = [helper];',
    ],
    [
      "document-models.ts",
      'import { Task } from "./task/module.js"; export const documentModels = [];',
    ],
    [
      "document-models.ts",
      'import { Task, More } from "document-models\\\\task\\\\v1"; export const documentModels = [Task, More];',
    ],
    [
      "index.ts",
      'import * as modelSource0 from "./task/index.js"; export const extra = modelSource0.Task;',
    ],
    [
      "index.ts",
      'import * as modelSource0 from "./task/index.js"; const TaskV1 = modelSource0.Task;',
    ],
    [
      "index.ts",
      'import * as modelSource0 from "./task/index.js"; export let TaskV1 = modelSource0.Task;',
    ],
    [
      "document-models.ts",
      'import { extra } from "./helper.js"; export const documentModels = [extra];',
    ],
    [
      "document-models.ts",
      'import { Task as UserTask } from "./task/v1/index.js"; export const documentModels = [UserTask];',
    ],
    [
      "upgrade-manifests.ts",
      'import { extra } from "./helper.js"; export const upgradeManifests = [extra];',
    ],
    ["document-models.ts", "export const documentModels = [custom];"],
    [
      "document-models.ts",
      'import type { DocumentModelModule } from "document-model"; export const documentModels = [DocumentModelModule];',
    ],
    ["upgrade-manifests.ts", "export const upgradeManifests = [custom];"],
    ["document-models.ts", "export const documentModels = ["],
    ["index.ts", 'import * as modelSource91 from "./before.js";'],
    ["index.ts", "export const CustomV1 = modelSource91.extra;"],
    ["index.ts", 'export { Task as TaskV2 } from "./task/v1/module.js";'],
  ])("keeps an unrecognized aggregate in %s (%s)", async (name, text) => {
    const path = "document-models/" + name;
    const original = path === barrel ? placeholder + text : text;
    put(barrel, placeholder);
    put(path, original);
    for (const release of [false, true]) {
      expect(checkIndexSelectorEntry(root, release)?.code).toBe(
        "PH-DM-INDEX-EXPORT",
      );
    }
    await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
      /nothing was generated/,
    );
    expect(read(root, path)).toBe(original);
  });

  it.each([
    ["index.ts", 'export { helper } from "./shared/module.js";'],
    [
      "document-models.ts",
      'import { helper } from "./shared/module.js"; export const documentModels = [helper];',
    ],
    ["index.ts", 'export { helper as helperV1 } from "./shared/v1/module.js";'],
    [
      "document-models.ts",
      'import { helper as helperV1 } from "document-models/shared/v1"; export const documentModels = [helperV1];',
    ],
    [
      "upgrade-manifests.ts",
      'import { helper } from "document-models/shared/upgrades"; export const upgradeManifests = [helper];',
    ],
  ])("preserves a live non-model module in %s (%s)", async (file, text) => {
    put("document-models/task/index.ts", model);
    for (const module of [
      "module",
      "v1/module",
      "v1/index",
      "upgrades/index",
    ]) {
      put(
        "document-models/shared/" + module + ".ts",
        "export const helper = 1;",
      );
    }
    put(barrel, placeholder);
    const path = "document-models/" + file;
    const original = (path === barrel ? placeholder : "") + text;
    put(path, original);
    expect(checkIndexSelectorEntry(root, true)?.code).toBe(
      "PH-DM-INDEX-EXPORT",
    );
    await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
      /helper/,
    );
    expect(read(root, path)).toBe(original);
  });

  it.each([
    [
      "v1.ts",
      "document-models.ts",
      'import { helper as helperV1 } from "document-models/shared/v1"; export const documentModels = [helperV1];',
    ],
    [
      "upgrades.js",
      "upgrade-manifests.ts",
      'import { helper } from "document-models/shared/upgrades"; export const upgradeManifests = [helper];',
    ],
  ])(
    "recognizes the file %s behind an extensionless import",
    async (target, file, text) => {
      put(barrel, placeholder);
      put("document-models/shared/" + target, "export const helper = 1;");
      const path = "document-models/" + file;
      put(path, text);
      expect(checkIndexSelectorEntry(root, true)?.code).toBe(
        "PH-DM-INDEX-EXPORT",
      );
      await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
        /helper/,
      );
      expect(read(root, path)).toBe(text);
    },
  );

  it.each([
    ["index.ts", "Ledger as LedgerV1", "helper as helperV1"],
    ["document-models.ts", "Ledger", "helper"],
    ["upgrade-manifests.ts", "ledgerUpgradeManifest", "v2"],
  ])(
    "checks the actual schema-first export in %s",
    async (file, name, other) => {
      await writeLegacyModel(root, "ledger");
      put(
        "document-models/ledger/v1/module.ts",
        read(root, "document-models/ledger/v1/module.ts") +
          "\nexport const helper = 1;",
      );
      put(barrel, placeholder + read(root, barrel));
      expect(checkIndexSelectorEntry(root, true)).toBeUndefined();
      const path = "document-models/" + file;
      const original = read(root, path);
      const edited = original.replaceAll(name, other);
      expect(edited).not.toBe(original);
      put(path, edited);
      expect(checkIndexSelectorEntry(root, true)?.code).toBe(
        "PH-DM-INDEX-EXPORT",
      );
      await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(other);
      expect(read(root, path)).toBe(edited);
      put(path, original);
      await changed();
    },
  );

  it.each([
    ["v1/module.ts", "Ledger", "RenamedLedger", "document-models.ts"],
    [
      "upgrades/upgrade-manifest.ts",
      "ledgerUpgradeManifest",
      "newUpgradeManifest",
      "upgrade-manifests.ts",
    ],
  ])(
    "updates a renamed generated declaration in %s",
    async (path, name, next, list) => {
      await writeLegacyModel(root, "ledger");
      const target = "document-models/ledger/" + path;
      put(
        target,
        read(root, target).replace(
          "export const " + name,
          "export const " + next,
        ),
      );
      if (list === "upgrade-manifests.ts") {
        const entry = "document-models/ledger/upgrades/index.ts";
        put(entry, read(root, entry).replaceAll(name, next));
      }
      await changed();
      const members = read(root, "document-models/" + list);
      expect(members).toContain(next);
      const entry = list === "document-models.ts" ? next + "V1" : next;
      expect(members.split(entry)).toHaveLength(3);

      // A later rename can start from a name unrelated to the folder.
      put(target, read(root, target).replaceAll(next, name));
      if (list === "upgrade-manifests.ts") {
        const index = "document-models/ledger/upgrades/index.ts";
        put(index, read(root, index).replaceAll(next, name));
      }
      await changed();
      expect(read(root, "document-models/" + list)).not.toContain(next);
    },
  );

  it.each([
    ["v1/module.ts", "Ledger", "Replacement"],
    ["upgrades/upgrade-manifest.ts", "ledgerUpgradeManifest", "newManifest"],
  ])(
    "protects an existing helper with the former generated name in %s",
    async (path, name, next) => {
      await writeLegacyModel(root, "ledger");
      const target = "document-models/ledger/" + path;
      put(
        target,
        read(root, target).replace(
          "export const " + name,
          "export const " + next,
        ) +
          "\nexport const " +
          name +
          " = 1;",
      );
      const original = read(root, barrel);
      await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(name);
      expect(read(root, barrel)).toBe(original);
    },
  );

  it.each(["v1", "v2"])(
    "drops stale imports from a deleted version with leftover files in %s",
    async (version) => {
      await writeLegacyModel(root, "ledger");
      const directory = "document-models/ledger/" + version;
      rmSync(join(root, directory), { recursive: true });
      mkdirSync(join(root, directory));
      if (version === "v2")
        put(directory + "/notes.test.ts", "export const fixture = 1;");
      const text = await changed();
      expect(text).not.toContain("./ledger/" + version + "/module.js");
      expect(read(root, "document-models/document-models.ts")).not.toContain(
        "LedgerV" + version.slice(1),
      );
    },
  );

  it("drops a renamed schema-first version after its module is removed", async () => {
    await writeLegacyModel(root, "ledger");
    const version = "document-models/ledger/v1";
    const source = version + "/module.ts";
    put(
      source,
      read(root, source).replace(
        "export const Ledger",
        "export const Register",
      ),
    );
    expect(await changed()).toContain("RegisterV1");

    rmSync(join(root, version), { recursive: true });
    put(version + "/archive.test.ts", "export const version = 1;");
    expect(await changed()).not.toContain("RegisterV1");
    expect(read(root, "document-models/document-models.ts")).not.toContain(
      "RegisterV1",
    );
  });

  it.each([
    ["document-models", "./plain.js", "Ledger"],
    ["document-models", "./missing.js", "helper"],
    ["models/work", "helpers-pkg", "helper"],
    ["models/work", "./bridge.js", "helper"],
  ])(
    "keeps the %s link to a possible JavaScript export through %s",
    async (directory, via, name) => {
      writeConfig(root, { documentModelsDir: "./" + directory });
      await writeLegacyModel(root, "ledger");
      const version = directory + "/ledger/v1/";
      put(version + "plain.js", `export const ${name} = 1;`);
      put(version + "bridge.ts", 'export * from "./plain.js";');
      const module = version + "module.ts";
      put(
        module,
        read(root, module).replace(
          "export const Ledger",
          "export const Register",
        ) + `\nexport * from "${via}";\n`,
      );
      const edited = read(root, barrel).replace(
        "Ledger as LedgerV1",
        `${name} as ${name}V1`,
      );
      expect(edited).toContain(`${name} as ${name}V1`);
      put(barrel, edited);
      await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(name);
      expect(read(root, barrel)).toBe(edited);
    },
  );

  it("protects a manifest re-exported through a JavaScript module", async () => {
    await writeLegacyModel(root, "ledger");
    const folder = "document-models/ledger/upgrades/";
    const manifest = folder + "upgrade-manifest.ts";
    put(folder + "plain.js", "export const extra = 1;");
    put(manifest, read(root, manifest) + '\nexport * from "./plain.js";');
    const file = "document-models/upgrade-manifests.ts";
    const edited = read(root, file).replaceAll(
      "ledgerUpgradeManifest",
      "extra",
    );
    expect(edited).toContain("extra");
    put(file, edited);
    await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow("extra");
    expect(read(root, file)).toBe(edited);
  });

  it("keeps a schema-first model when its configured root spells the same path differently", async () => {
    writeConfig(root, { documentModelsDir: "./models/work" });
    await writeLegacyModel(root, "ledger");
    if (!existsSync(join(root, "MODELS")))
      symlinkSync(join(root, "models"), join(root, "MODELS"), "junction");
    writeConfig(root, { documentModelsDir: "./MODELS/work" });
    const module = "models/work/ledger/v1/module.ts";
    put(
      module,
      read(root, module).replace(
        "export const Ledger",
        "export const Register",
      ),
    );
    expect(await changed()).toContain("Register as RegisterV1");
    expect(read(root, "document-models/document-models.ts")).toContain(
      "Register",
    );
    expect(read(root, "document-models/upgrade-manifests.ts")).toContain(
      "ledgerUpgradeManifest",
    );
  });

  it.each(["", "export "])(
    "selects the model when a %sPartial helper mentions its type",
    async (prefix) => {
      await writeLegacyModel(root, "ledger");
      const module = "document-models/ledger/v1/module.ts";
      put(
        module,
        prefix +
          "const options: Partial<DocumentModelModule<LedgerPHState>> = {};\n" +
          read(root, module),
      );
      const manifest = "document-models/ledger/upgrades/upgrade-manifest.ts";
      put(
        manifest,
        prefix +
          "const settings: Partial<UpgradeManifest> = {};\n" +
          read(root, manifest),
      );
      expect(await changed()).toContain("Ledger as LedgerV1");
      expect(read(root, "document-models/upgrade-manifests.ts")).toContain(
        "ledgerUpgradeManifest",
      );
    },
  );

  it.each([
    [".ts", ".js"],
    [".tsx", ".js"],
    [".mts", ".mjs"],
  ])(
    "can finish a rename through a statically known %s star export",
    async (extension, via) => {
      await writeLegacyModel(root, "ledger");
      const module = "document-models/ledger/v1/module.ts";
      if (extension === ".tsx") {
        put("base.json", read(root, "tsconfig.json"));
        put(
          "tsconfig.json",
          '{"extends":"./base.json","compilerOptions":{"jsx":"preserve"}}',
        );
      }
      put(
        "document-models/ledger/v1/extra" + extension,
        "export const helper = 1;",
      );
      put(
        module,
        read(root, module).replace(
          "export const Ledger",
          "export const Register",
        ) + `\nexport * from "./extra${via}";`,
      );
      expect(await changed()).toContain("Register as RegisterV1");
    },
  );

  it.each([
    ["v1/module.ts", "Ledger", "document-models.ts"],
    [
      "upgrades/upgrade-manifest.ts",
      "ledgerUpgradeManifest",
      "upgrade-manifests.ts",
    ],
  ])(
    "waits for a value export before publishing a second rename in %s",
    async (path, name, list) => {
      await writeLegacyModel(root, "ledger");
      const file = "document-models/ledger/" + path;
      const first = read(root, file).replace(
        "export const " + name,
        "export const Register",
      );
      const manifest = "document-models/ledger/upgrades/index.ts";
      put(file, first);
      if (list === "upgrade-manifests.ts")
        put(manifest, read(root, manifest).replaceAll(name, "Register"));
      await changed();
      const members = "document-models/" + list;
      const original = read(root, members);
      expect(original).toContain("Register");
      const partial = first.replace("export const Register", "const Journal");
      for (const suffix of [
        "",
        "\nexport type { Journal };",
        "\nexport { Journal as Other };",
      ]) {
        put(file, partial + suffix);
        await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
          /Register|Journal/,
        );
        expect(read(root, members)).toBe(original);
      }
      put(file, partial + "\nexport { Journal };");
      if (list === "upgrade-manifests.ts")
        put(manifest, read(root, manifest).replaceAll("Register", "Journal"));
      await changed();
      expect(read(root, members)).toContain("Journal");
    },
  );

  it("leaves the previous exports intact while a model rename is incomplete", async () => {
    await writeLegacyModel(root, "ledger");
    const source = "document-models/ledger/v1/module.ts";
    const original = read(root, barrel);
    put(
      source,
      read(root, source).replace(
        "export const Ledger",
        "export const Register",
      ) + "\nexport {",
    );
    await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
      /Ledger/,
    );
    expect(read(root, barrel)).toBe(original);
  });

  it.each([
    ["document-models", "task", "Task", "./task/module.js"],
    ["models/work", "task", "Task", "../models/work/task/module.js"],
    ["models/work", "v1", "V1", "../models/work/v1/module.js"],
    ["document-models", "upgrades", "Upgrades", "./upgrades/module.js"],
  ])(
    "updates a 5.x module link after a hand conversion in %s/%s",
    async (directory, folder, old, from) => {
      writeConfig(root, { documentModelsDir: "./" + directory });
      put(directory + "/" + folder + "/index.ts", model);
      put(barrel, placeholder + `export { ${old} } from "${from}";`);
      const list = "document-models/document-models.ts";
      put(
        list,
        `import { ${old} } from "${from}"; export const documentModels = [${old}];`,
      );
      expect(await changed()).toContain("TaskV1");
      expect(read(root, barrel)).not.toContain(from);
      expect(read(root, list)).not.toContain(from);
    },
  );

  it("keeps a live 5.x module even when its name matches a converted model", async () => {
    put("document-models/task/index.ts", model);
    put("document-models/task/module.ts", "export const Task = 1;");
    const contents = placeholder + 'export { Task } from "./task/module.js";';
    put(barrel, contents);
    await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow("Task");
    expect(read(root, barrel)).toBe(contents);
  });

  it("matches the filesystem's case semantics on generated imports", async () => {
    await writeLegacyModel(root, "ledger");
    for (const file of [
      barrel,
      "document-models/document-models.ts",
      "document-models/upgrade-manifests.ts",
    ]) {
      put(file, read(root, file).replaceAll("/ledger/", "/LedGer/"));
    }
    expect(await changed()).toContain("./ledger/v1/module.js");
  });

  it("replaces the Windows aliases in both generated lists after a model is renamed", async () => {
    put("document-models/task/index.ts", model);
    put(
      barrel,
      placeholder +
        'export { Ledger as LedgerV1 } from "./ledger/v1/module.js";',
    );
    put(
      "document-models/document-models.ts",
      'import { Ledger as LedgerV1 } from "document-models\\\\ledger\\\\v1";\r\nexport const documentModels = [LedgerV1];',
    );
    put(
      "document-models/upgrade-manifests.ts",
      'import { ledgerUpgrades } from "document-models\\\\ledger\\\\upgrades";\r\nexport const upgradeManifests = [ledgerUpgrades];',
    );
    expect(checkIndexSelectorEntry(root, true)).toBeUndefined();
    expect(await changed()).toContain("TaskV1");
    for (const name of [
      "index.ts",
      "document-models.ts",
      "upgrade-manifests.ts",
    ])
      expect(read(root, "document-models/" + name)).not.toMatch(/ledger/i);
  });

  it("removes stale unversioned model entries together after the model is gone", async () => {
    put("document-models/task/index.ts", model);
    put(
      barrel,
      placeholder + 'export { TestDoc } from "./test-doc/module.js";',
    );
    put(
      "document-models/document-models.ts",
      'import { TestDoc } from "./test-doc/module.js"; export const documentModels = [TestDoc];',
    );
    expect(checkIndexSelectorEntry(root, true)).toBeUndefined();
    expect(await changed()).toContain("TaskV1");
    expect(read(root, barrel)).not.toContain("TestDoc");
    expect(read(root, "document-models/document-models.ts")).not.toContain(
      "TestDoc",
    );
  });

  it("accepts the previous generated module aliases and both list entries", async () => {
    const ref = 'import * as codeFirstSource0 from "./task/index.js";\n';
    put(
      barrel,
      placeholder +
        ref +
        'export { documentModels } from "./document-models.js";\n' +
        'export { upgradeManifests } from "./upgrade-manifests.js";\n' +
        "export const TaskV1 = codeFirstSource0.Task;",
    );
    put(
      "document-models/document-models.ts",
      ref +
        'import { Note as NoteV1 } from "document-models/note/v1";\n' +
        "export const documentModels = [NoteV1, codeFirstSource0.Task] as const;",
    );
    put(
      "document-models/upgrade-manifests.ts",
      ref +
        'import { noteUpgradeManifest } from "../models/note/upgrades/index.js";\n' +
        "export const upgradeManifests = [noteUpgradeManifest, codeFirstSource0.upgrades];",
    );
    expect(checkIndexSelectorEntry(root, true)).toBeUndefined();
    await changed();
  });

  it.for(["index.ts", "document-models.ts", "upgrade-manifests.ts"])(
    "protects a linked generated %s before touching the selector entries",
    async (name, { skip }) => {
      put(barrel, placeholder);
      const path = "document-models/" + name;
      const original = read(root, path);
      put("previous.ts", original);
      rmSync(join(root, path));
      linkProjectFile(join(root, "previous.ts"), join(root, path), skip);
      expect(checkIndexSelectorEntry(root, true)?.code).toBe(
        "PH-DM-INDEX-EXPORT",
      );
      await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(
        "document-models/" + name + " is a symbolic link",
      );
      expect(read(root, "previous.ts")).toBe(original);
      expect(read(root, barrel)).toBe(placeholder);
    },
  );

  it("emits the typed selector program placeholder only for a real selector", async () => {
    put(
      "document-models/task/index.ts",
      model.replace(
        "byTitle:index(doc.state.global.title)",
        `byFlag:index.compute({key:[ph.Boolean({required:true})],inputs:{open:doc.state.global.open},revision:1,select:({open})=>[open]})`,
      ),
    );
    await changed();
    const exported = await importSource(root, "./document-models/index.ts");
    expect(exported.indexSelectorPrograms).toEqual([]);
    expect(checkIndexSelectorEntry(root, true)).toBeUndefined();
    expect(typeCheck(root, { declarations: true })).toBe("");
  });

  it.each([
    ["orphan", `export const other=true;`, "PH-DM-INDEX-EXPORT"],
    [
      "wrong name",
      `export {byOpen as other} from "./lookup.js";`,
      "PH-DM-INDEX-EXPORT",
    ],
    [
      "cycle",
      `export {byOpen} from "./lookup.js"; import "../document-models/index.js";`,
      "PH-DM-INDEX-CYCLE",
    ],
  ])(
    "refuses %s declarations before writing the generated entry",
    async (_, entry, code) => {
      writeConfig(root, { documentModelsDir: "./models" });
      put("models/task/index.ts", model);
      put("indexes/lookup.ts", declaration);
      put("indexes/index.ts", entry);
      const before = readFileSync(join(root, barrel));
      await expect(regenerateDocumentModelBarrels(root)).rejects.toThrow(code);
      expect(readFileSync(join(root, barrel))).toEqual(before);
    },
  );
});
