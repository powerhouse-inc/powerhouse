import {
  createIndexSelectorExecutor,
  sealIndexPlan,
  validateIndexSelectorProgram,
  type IndexSelectorProgram,
} from "document-model";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import {
  compileIndexSelectors,
  type CompileIndexSelectorsInput,
} from "../../src/codegen/index-selectors/index.js";
import { SourceGraph } from "../../src/codegen/index-selectors/source.js";

let dir: string;
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "ph-selectors-"));
  write("package.json", '{"type":"module"}');
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

function write(file: string, source: string) {
  const path = join(dir, file);
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, source);
  return path;
}
const model = { documentType: "billing/invoice", version: 1 };

function version(indexes: string, prefix = "") {
  return (
    prefix +
    "\nexport const invoiceV1 = invoiceModel.version({ modules: [], indexes: ({doc, index}) => ({" +
    indexes +
    "}) });"
  );
}
function selector(select: string, revision = "1") {
  return (
    "byRisk: index.compute({key:[RiskLevel], inputs:{ score: doc.state.global.riskScore }, revision:" +
    revision +
    ",select:" +
    select +
    "})"
  );
}
function compile(
  source: string,
  options: Partial<CompileIndexSelectorsInput> = {},
) {
  const entry = write("index.ts", source);
  return compileIndexSelectors({ ...model, entry, ...options });
}
function one(
  source: string,
  options: Partial<CompileIndexSelectorsInput> = {},
) {
  const result = compile(source, options);
  expect(result.diagnostics).toEqual([]);
  expect(result.programs).toHaveLength(1);
  return result.programs[0];
}

async function run(
  program: IndexSelectorProgram,
  input: Record<string, unknown>,
) {
  const handle = sealIndexPlan({
    ...model,
    source: "model",
    formatVersion: 1,
    name: program.id[2],
    kind: "ordered",
    mode: "document",
    scope: "global",
    dependencies: [],
    include: {},
    key: [
      {
        type: "String",
        codec: "text-v1",
        nullable: false,
        direction: "asc",
        nulls: "skip",
      },
    ],
  });
  const installed = validateIndexSelectorProgram(
    JSON.parse(JSON.stringify(program)),
    program.artifactDigest,
  );
  return createIndexSelectorExecutor([installed])({
    handle,
    input,
    selector: {
      id: program.id,
      programDigest: program.programDigest,
      runtime: 1,
      decoder: 1,
      revision: program.revision,
      inputs: Object.fromEntries(
        Object.keys(input).map((key) => [key, ["state", "global", key]]),
      ),
      signature: { bindings: [], types: {} },
    },
  });
}

it("closes imported helpers, renamed re-exports and transitive constants without loading any module", async () => {
  write(
    "threshold.ts",
    'throw new Error("never run this module"); export const cutoff = 80 as const;',
  );
  write(
    "helper.ts",
    [
      'import {cutoff as limit} from "./threshold.js";',
      'export function classify(n: number): "HIGHER"|"LOW" { return n > limit ? "HIGHER" : "LOW"; }',
    ].join("\n"),
  );
  write("barrel.ts", 'export {classify as category} from "./helper.js";');
  const prefix = [
    'import {category as classify} from "./barrel.js";',
    'throw new Error("entry must not execute");',
    'const RiskLevel = ph.enum("RiskLevel",{ values:["HIGHER",{ name:"LOW" }] });',
    "const selectorRevision=1;",
  ].join("\n");
  const declaration = (revision: string) =>
    version(
      selector(
        "({score: n}: { score: number }) => [classify(n)] as const",
        revision,
      ),
      prefix,
    );
  const first = one(declaration("selectorRevision"));
  expect(first.id).toEqual(["billing/invoice", 1, "byRisk", "select"]);
  await expect(run(first, { score: 80 })).resolves.toEqual(["LOW"]);
  await expect(run(first, { score: 81 })).resolves.toEqual(["HIGHER"]);
  write("threshold.ts", "export const cutoff=90;");
  const collision = compile(declaration("1"), { history: [first] });
  expect(collision.programs).toEqual([]);
  expect(collision.diagnostics).toMatchObject([
    {
      code: "PH-DM-INDEX-REVISION",
      path: ["version", "indexes", "byRisk", "revision"],
    },
  ]);
  const revised = one(declaration("2"), { history: [first] });
  expect(revised.programDigest).not.toBe(first.programDigest);
  await expect(run(revised, { score: 81 })).resolves.toEqual(["LOW"]);
  await expect(run(first, { score: 81 })).resolves.toEqual(["HIGHER"]);
});

it("captures one immutable source snapshot and leaves packaging and type-only edits out of semantic identity", () => {
  const source = version(
    selector('({score: value}: Input)=>[value>80?"HIGHER":"LOW"] as const'),
    'import type {Input} from "./types.js";',
  );
  write("types.ts", "export type Input = { score:number };");
  const entry = write("index.ts", source);
  const graph = new SourceGraph(entry);
  const first = compileIndexSelectors({ ...model, entry }, graph).programs[0];
  write("index.ts", source.replace(">80", ">90"));
  expect(compileIndexSelectors({ ...model, entry }, graph).programs).toEqual([
    first,
  ]);
  expect(
    compileIndexSelectors({ ...model, entry }).programs[0].programDigest,
  ).not.toBe(first.programDigest);
  const moved = write(
    "other/model.js",
    version(
      selector(
        '({score: renamed}) => [ /*different*/ renamed > 80 ? "HIGHER" : "LOW" ]',
      ),
    ),
  );
  expect(compileIndexSelectors({ ...model, entry: moved }).programs).toEqual([
    first,
  ]);
});

it.each([
  ["root", '{"compilerOptions":{"paths":', "tsconfig.json"],
  ["base", '{"extends":"./base.json"}', "base.json"],
])(
  "requires valid %s config before tracing selector imports",
  (_, config, file) => {
    const entry = write("index.ts", 'import "lib";');
    write("base.json", '{"compilerOptions":{"paths":');
    write("tsconfig.json", config);
    expect(() => new SourceGraph(entry)).toThrow("Cannot parse " + file);
  },
);

it("rejects a circular selector config and permits a config without included files", () => {
  const entry = write("index.ts", 'import "lib";');
  write("tsconfig.json", '{"extends":"./base.json"}');
  write("base.json", '{"extends":"./tsconfig.json"}');
  expect(() => new SourceGraph(entry)).toThrow(/tsconfig\.json.*TS18000/);
  write(
    "base.json",
    '{"include":[],"compilerOptions":{"paths":{"lib":["./lib"]}}}',
  );
  write("lib.ts", "export {};");
  expect(() => new SourceGraph(entry)).not.toThrow();
});

it("distinguishes the parent tsconfig from an inherited file", () => {
  write("tsconfig.json", '{"compilerOptions":');
  write("nested/package.json", '{"type":"module"}');
  const entry = write("nested/index.ts", "export {};");
  expect(() => new SourceGraph(entry)).toThrow(
    "Cannot parse the parent tsconfig.json at ../tsconfig.json (TS1109, line 1).",
  );

  write("nested/tsconfig.json", '{"extends":"../tsconfig.json"}');
  expect(() => new SourceGraph(entry)).toThrow(
    "Cannot parse ../tsconfig.json (TS1109, line 1).",
  );
});

it("names missing config targets without exposing absolute directories", () => {
  const entry = write("index.ts", "export {};");
  const name = "cfg (old)/base+dev";
  for (const spec of ["./" + name, join(dir, name)]) {
    write("tsconfig.json", JSON.stringify({ extends: spec }));
    const load = () => new SourceGraph(entry);
    expect(load).toThrow(
      JSON.stringify(spec.startsWith("./") ? spec : "base+dev"),
    );
    expect(load).not.toThrow(dir);
  }
});

it("names the invalid selector path and resolves it after a repair", () => {
  const entry = write("index.ts", 'import "lib";');
  write("tsconfig.json", '{"compilerOptions":{"paths":{"lib":false}}}');
  expect(() => new SourceGraph(entry)).toThrow(
    /tsconfig\.json.*paths\["lib"\]/,
  );
  write("tsconfig.json", '{"compilerOptions":{"paths":{"lib":["./lib"]}}}');
  write("lib.ts", "export const n = 1;");
  expect(() => new SourceGraph(entry)).not.toThrow();
});

it("follows inherited path aliases to the actual implementation behind a typed package export", async () => {
  write("tsconfig.json", '{"extends":"./base.json"}');
  write(
    "base.json",
    '{"compilerOptions":{"paths":{"@rules/*":["./rules/*"]}}}',
  );
  write("rules/check.ts", 'export {classify} from "test-threshold";');
  write(
    "node_modules/test-threshold/package.json",
    JSON.stringify({
      name: "test-threshold",
      type: "module",
      exports: { ".": { types: "./index.d.ts", default: "./index.js" } },
    }),
  );
  write(
    "node_modules/test-threshold/index.d.ts",
    "export declare function classify(value:number): string;",
  );
  const implementation = "node_modules/test-threshold/index.js";
  write(
    implementation,
    'throw new Error("never execute"); export function classify(n){return n>80?"HIGHER":"LOW"}',
  );
  const source = version(
    selector("({score})=>[classify(score)]"),
    'import {classify} from "@rules/check";',
  );
  const program = one(source);
  await expect(run(program, { score: 81 })).resolves.toEqual(["HIGHER"]);
  write(implementation, "export function classify(){ return Date.now(); }");
  expect(compile(source).diagnostics).toMatchObject([
    {
      code: "PH-DM-INDEX-SELECTOR",
      source: { specifier: "./" + implementation },
      received: "Date",
    },
  ]);
});

it("checks only the requested version of a family with aliased declarations, namespace helpers and direct lookups", async () => {
  write(
    "rules.js",
    'export const cutoff = 80; export function level(score){return score > cutoff ? "HIGHER" : "LOW";}',
  );
  write(
    "v1/definition.ts",
    'export const model=defineDocumentModel({id:"billing/invoice",version:1});',
  );
  write(
    "v1/index.ts",
    [
      'import {model as invoice} from "./definition.js";',
      'import * as helper from "../rules.js";',
      "const select = ({score})=>[helper.level(score)];",
      "const indexes = ({index: ix, doc})=>{",
      "  const selected = ix.compute({inputs:{score:doc.state.global.score},key:[RiskLevel],revision:1,select});",
      '  return {other:ix(doc.header.id), byRisk:selected.order(["asc"])};',
      "};",
      "export const v1 = invoice.version({indexes,modules:[]});",
    ].join("\n"),
  );
  write(
    "v2.ts",
    version(
      selector("()=>[Date.now()]"),
      'const invoiceModel=defineDocumentModel({id:"billing/invoice",version:2});',
    ),
  );
  const source =
    'export {v1} from "./v1/index.js"; export {invoiceV1 as v2} from "./v2.js";';
  const program = one(source);
  await expect(run(program, { score: 81 })).resolves.toEqual(["HIGHER"]);
  expect(compile(source, { version: 2 }).diagnostics).toMatchObject([
    { code: "PH-DM-INDEX-SELECTOR", source: { specifier: "./v2.ts" } },
  ]);
  expect(compile(source, { documentType: "other/type" })).toEqual({
    programs: [],
    diagnostics: [],
  });
});

it("preserves lexical scopes, value order and data-only optional access", async () => {
  const source = version(
    [
      "byRisk: index.compute({",
      "key:[text,text,text,text,text,text,text], revision:1, inputs:{data:doc.state.global.data},",
      "select({data}) {",
      " const {items, prefix} = data;",
      " const total = items.reduce((sum,item) => sum + item.quantity, 0);",
      " const visible = items.filter(x=>x.quantity>0);",
      " const names = visible.map(({title}, i)=>prefix + title + i);",
      " const first = items.find(x => x.quantity>0)?.title ?? 'none';",
      " return [Object.keys(data).join(','), names.join('/'), String(total), first,",
      " String(items.some(x=>x.quantity===0)), String(items.every(x=>Number.isInteger(x.quantity))),",
      " String(Object.hasOwn(data,'note'))];",
      "}})",
    ].join("\n"),
  );
  const program = one(source);
  const data = {
    prefix: "_",
    items: [
      { quantity: 0, title: "skip" },
      { quantity: 2, title: "x" },
      { quantity: 1, title: "z" },
    ],
  };
  await expect(run(program, { data })).resolves.toEqual([
    "items,prefix",
    "_x0/_z1",
    "3",
    "x",
    "true",
    "true",
    "false",
  ]);
  await expect(
    run(program, { data: { items: [], note: null, prefix: "" } }),
  ).resolves.toEqual([
    "items,note,prefix",
    "",
    "0",
    "none",
    "false",
    "true",
    "true",
  ]);
});

it("preserves constructed property order, captured constants, late branches and operand order in the digest", async () => {
  const build = (properties: string) =>
    one(
      version(
        selector("({score})=>[Object.keys({" + properties + "}).join(',')]"),
      ),
    );
  const forward = build("b:1,a:2");
  const reverse = build("a:2,b:1");
  expect(forward.programDigest).not.toBe(reverse.programDigest);
  await expect(run(forward, { score: 1 })).resolves.toEqual(["b,a"]);
  await expect(run(reverse, { score: 1 })).resolves.toEqual(["a,b"]);
  const body = (expr: string) =>
    one(version(selector("({score}) => [true ? score : " + expr + "]")))
      .programDigest;
  expect(body("score+1")).not.toBe(body("1+score"));
  expect(body("score+1")).not.toBe(body("score+2"));
});

it("reports the forbidden capture in a transitive helper and its declaration, without any usable partial set", () => {
  write("helper.js", "export const compute = () => process.env.KEY;");
  const source = version(
    selector("()=>[compute()]") +
      ",ok:index.compute({inputs:{n:doc.header.name},key:[text],revision:1,select:({n})=>[n]})",
    'import {compute} from "./helper.js";',
  );
  const { programs, diagnostics } = compile(source);
  expect(programs).toEqual([]);
  expect(diagnostics).toMatchObject([
    {
      code: "PH-DM-INDEX-SELECTOR",
      severity: "error",
      phase: "definition",
      path: ["version", "indexes", "byRisk", "select"],
      source: { specifier: "./helper.js" },
      received: "process",
      related: [{ source: { specifier: "./index.ts" } }],
    },
  ]);
});

it.each([
  ["clock", "()=>[Date.now()]"],
  ["random", "()=>[Math.random()]"],
  ["secret", "()=>[process.env.KEY]"],
  ["indirect global", "()=>[globalThis.location.href]"],
  ["import", "()=>[import('./other.js')]"],
  ["I/O", "()=>[fetch('/example')]"],
  ["mutable capture", "()=>[changing]"],
  ["mutable record", "()=>[shared.value]"],
  ["recursion", "({score})=>[recur(score)]"],
  ["unbound helper", "({score})=>[unknown(score)]"],
  ["mutation", "input=>{ input.score++; return [input.score] }"],
  ["generator", "function* () { yield [1]; }"],
  ["async return", "async () => [1]"],
  ["promise", "()=>Promise.resolve([1])"],
  ["dynamic code", "()=>[eval('1')]"],
  ["source reflection", "()=>[recur.toString()]"],
  ["implicit ambient value", "()=>[this]"],
  ["locale conversion", "({score})=>[score.toLocaleString()]"],
  ["unreachable branch", "({score})=>[false ? process.env.KEY : score]"],
  ["nontermination", "()=>{ while (true) {} }"],
  ["wrong tuple arity", "()=>[1,2]"],
  ["record in scalar key", "()=>[{}]"],
  ["array in scalar key", "()=>[[]]"],
  ["undefined key", "()=>[undefined]"],
  ["wrong return shape", "()=>({key:[1],value:{}})"],
  ["missing return", "()=>{}"],
  ["unknown fields", "()=>[{ get title(){return 'title'} }]"],
])("rejects %s without evaluating authored code", (_name, select) => {
  const source = version(
    selector(select),
    "let changing=1; const shared={value:1}; function recur(n:number){return recur(n+1);}",
  );
  const result = compile(source);
  expect(result.programs).toEqual([]);
  expect(result.diagnostics).toMatchObject([
    {
      code: "PH-DM-INDEX-SELECTOR",
      path: ["version", "indexes", "byRisk", "select"],
    },
  ]);
});

it("lowers private enum members to typed selector literals and checks both results", async () => {
  const level = 'enum Level { Low = "LOW", High = "HIGHER" }';
  const key = 'const RiskLevel=ph.enum("Risk",{values:["LOW","HIGHER"]});';
  const classify = '({score})=>[score>80 ? Level.High : Level["Low"]]';
  const plan = one(version(selector(classify), level + key));
  await expect(run(plan, { score: 80 })).resolves.toEqual(["LOW"]);
  await expect(run(plan, { score: 81 })).resolves.toEqual(["HIGHER"]);
  const invalid = compile(
    version(selector(classify), level.replace('"HIGHER"', '"HIGH"') + key),
  );
  expect(invalid.diagnostics[0]?.message).toContain("enum");
  for (const prelude of [
    "export " + level,
    level + ';(Level as any).Low="HIGHER";',
    "declare " + level,
  ]) {
    const blocked = compile(version(selector(classify), prelude + key));
    expect(blocked.programs).toEqual([]);
    expect(blocked.diagnostics[0]?.repair).toContain("Object.freeze");
  }
});

it("checks private enum members in an imported selector helper in their own module", async () => {
  write(
    "rule.ts",
    'const enum Tier { High="HIGHER", Low="LOW" } export const tier = (value:number) => value>80 ? Tier.High : Tier.Low;',
  );
  const plan = one(
    version(
      selector("({score})=>[tier(score)]"),
      'import {tier} from "./rule.js";',
    ),
  );
  await expect(run(plan, { score: 81 })).resolves.toEqual(["HIGHER"]);
});

it("checks the entire declared enum domain through fixed tuple spreads", () => {
  const prefix =
    'const a=["LOW"] as const; const b=[...a,{name:"HIGHER"}] as const; const RiskLevel=ph.enum("Risk",{values:[...b]});';
  const valid = compile(
    version(selector('({score})=>[score>1?"HIGHER":"LOW"]'), prefix),
  );
  expect(valid.diagnostics).toEqual([]);
  const invalid = compile(
    version(selector('()=>[false?"HIGH":"LOW"]'), prefix),
  );
  expect(invalid.diagnostics[0]?.message).toContain("enum");
});

it("rejects invalid enum literals even on untaken branches, mutable revisions and malformed files", () => {
  const prefix = 'const RiskLevel=ph.enum("Risk",{values:["LOW","HIGHER"]});';
  const bad = compile(version(selector('()=>[false?"HIGH":"LOW"]'), prefix));
  expect(bad.diagnostics[0].message).toContain("enum");
  for (const revision of ["0", "1.2", "-1", "Date.now()", "changing"]) {
    const result = compile(
      version(selector("()=>[1]", revision), "let changing=2;"),
    );
    expect(result.diagnostics).toMatchObject([
      {
        code: "PH-DM-INDEX-REVISION",
        path: ["version", "indexes", "byRisk", "revision"],
      },
    ]);
  }
  expect(compile("export const broken = ;").diagnostics).toHaveLength(1);
  expect(
    compile("", { entry: join(dir, "absent.ts") }).diagnostics,
  ).toMatchObject([{ code: "PH-DM-INDEX-SOURCE" }]);
});

it("bounds static helper expansion and serialized artifacts", () => {
  const source = version(
    selector("({score})=>[" + "score,".repeat(4096) + "score]"),
  );
  expect(compile(source).diagnostics).toMatchObject([
    { code: "PH-DM-INDEX-LIMIT" },
  ]);
  const tooLarge = version(selector("()=>['" + "a".repeat(256 * 1024) + "']"));
  expect(compile(tooLarge).diagnostics).toMatchObject([
    { code: "PH-DM-INDEX-LIMIT" },
  ]);
});

it("tracks destructured and aliased compute methods through immutable declaration helpers", async () => {
  const declaration = [
    "export const version = model.version({modules: [], indexes({doc, index: build}) {",
    "const {compute: calculate} = build;",
    "const make = build.compute;",
    "const source = {key:[numberField], inputs:{score:doc.state.global.riskScore},revision:1};",
    "const direct = make({...source,select:({score})=>[score * 2]});",
    "return {direct, alias:calculate({...source,select:({score})=>[score * 3]})};",
    "}});",
  ].join("\n");
  const { programs, diagnostics } = compile(declaration);
  expect(diagnostics).toEqual([]);
  expect(programs.map((p) => p.id[2])).toEqual(["alias", "direct"]);
  await expect(run(programs[0], { score: 4 })).resolves.toEqual([12]);
  await expect(run(programs[1], { score: 4 })).resolves.toEqual([8]);
});

it("preserves frozen capture identity across imported helpers and local function aliases", async () => {
  write(
    "rules.ts",
    [
      "export const labels=Object.freeze(['LOW','HIGHER']);",
      "export const stamp=Object.freeze({value:80});",
      "export function classify(n:number) {return labels[n>stamp.value ? 1 : 0];}",
      "export function same(value:unknown) {return value===stamp;}",
    ].join("\n"),
  );
  const program = one(
    version(
      selector(
        "({score})=>{const level=classify; return [same(stamp) ? level(score) : 'wrong'];}",
      ),
      'import {classify,stamp,same} from "./rules.js";',
    ),
  );
  await expect(run(program, { score: 80 })).resolves.toEqual(["LOW"]);
  await expect(run(program, { score: 81 })).resolves.toEqual(["HIGHER"]);
});

it("rejects mutable selector options even when overwritten through an imported alias", () => {
  write(
    "options.ts",
    'export const options={key:[text],reads:["header"],select:()=>["A"],revision:1};',
  );
  for (const mutation of [
    "const current=options; current.select=other;",
    "Object.defineProperty(options,'select',{value:other});",
    "const other=options; Reflect.set(other,'select',replacement);",
  ]) {
    const result = compile(
      version(
        "byRisk:index.compute(options)",
        'import {options} from "./options.js";' + mutation,
      ),
    );
    expect(result.programs).toEqual([]);
    expect(result.diagnostics).toHaveLength(1);
  }
});

it("does not scan type-only modules or dynamic imports as selector definitions", () => {
  write(
    "other.ts",
    version(selector("()=>[Date.now()]"), "export type State = number;"),
  );
  const base = version(selector("({score})=>[score]"));
  const first = one(base);
  const result = compile('import type {State} from "./other.js";\n' + base);
  expect(result).toEqual({ programs: [first], diagnostics: [] });
  expect(compile('const load=()=>import("./other.js");\n' + base)).toEqual(
    result,
  );
});

it("rejects type-only and reassigned captures, including transitive aliases", () => {
  write("helper.ts", "export function classify(n:number) { return n; }");
  write("facade.ts", 'export type {classify} from "./helper.js"');
  for (const prefix of [
    'import type {classify} from "./helper.js";',
    'import {classify} from "./facade.js";',
    "function classify(n) { return n; } classify = other;",
  ]) {
    const result = compile(
      version(selector("({score})=>[classify(score)]"), prefix),
    );
    expect(result.programs).toEqual([]);
    expect(result.diagnostics).toMatchObject([
      { code: "PH-DM-INDEX-SELECTOR" },
    ]);
  }
});

it("rejects indeterminate or overwritten selector declarations instead of emitting an empty registry", () => {
  for (const source of [
    version(
      selector("({score})=>[score]").replace(
        "index.compute",
        "index[process.env.KIND]",
      ),
    ),
    version(
      "byRisk: index.compute(options)",
      'const options={key:[text],reads:["header"],select:()=>["A"],revision:1}; options.select=other;',
    ),
    version(
      "byRisk: index.compute(options)",
      'let options={key:[text],reads:["header"],select:()=>["A"],revision:1};',
    ),
    version(
      "byRisk: index.compute(options)",
      'const options={key:[text],reads:["header"],select:()=>["A"],revision:1}; Object.assign(options,{select:other});',
    ),
    version(
      "byRisk: condition ? index.compute(options) : index(doc.header.id)",
    ),
  ]) {
    const result = compile(source);
    expect(result.programs).toEqual([]);
    expect(result.diagnostics).toHaveLength(1);
  }
});

it("preserves nested collection bindings and checks both flatMap return forms", async () => {
  const source = version(
    [
      "lines:index.computeMany({key:[text],id:[text,text],inputs:{orders:doc.state.global.orders},revision:1,",
      "select:({orders})=>orders.flatMap(({id,lines})=>",
      "lines.length ? lines.map(({id:item,sku})=>({id:[id,item],key:[sku]})) : {id:[id,'empty'],key:['none']})})",
    ].join("\n"),
  );
  const program = one(source);
  await expect(
    run(program, {
      orders: [
        {
          id: "first",
          lines: [
            { id: "A", sku: "sku-1" },
            { id: "B", sku: "sku-2" },
          ],
        },
        { id: "second", lines: [] },
      ],
    }),
  ).resolves.toEqual([
    { id: ["first", "A"], key: ["sku-1"] },
    { id: ["first", "B"], key: ["sku-2"] },
    { id: ["second", "empty"], key: ["none"] },
  ]);
  for (const id of ["null", "'abc'", "['only-one']", "['first',null]"]) {
    const result = compile(source.replace("[id,item]", id));
    expect(result.programs).toEqual([]);
    expect(result.diagnostics).toMatchObject([
      { code: "PH-DM-INDEX-SELECTOR" },
    ]);
  }
});

it("identifies malformed input and output declarations at their source fields", () => {
  const inputs = "inputs:{score:doc.state.global.score}";
  const options =
    "key:[numberField]," + inputs + ",revision:1,select:({score})=>[score]";
  for (const [before, after, field] of [
    [inputs, "inputs:{}", "inputs"],
    [inputs, "reads:['header','header']", "reads"],
    [inputs, "reads:['history']", "reads"],
    ["[numberField]", "[]", "key"],
  ]) {
    const result = compile(
      version("byRisk:index.compute({" + options.replace(before, after) + "})"),
    );
    expect(result).toMatchObject({
      programs: [],
      diagnostics: [
        {
          path: ["version", "indexes", "byRisk", field],
          source: { specifier: "./index.ts", exportPath: ["invoiceV1"] },
        },
      ],
    });
  }
});
