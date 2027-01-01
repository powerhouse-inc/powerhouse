import {
  existsSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { ts } from "ts-morph";
import { afterEach, beforeEach, expect, it } from "vitest";
import { SourceGraph } from "../../src/codegen/index-selectors/source.js";
import {
  bindModelIndexSelectors,
  bindSelectorGraphs,
} from "../../src/codegen/index-selectors/bind.js";

let root: string;
beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ph-selector-bind-"));
  writeFileSync(join(root, "package.json"), '{"type":"module"}');
});
afterEach(() => rmSync(root, { recursive: true, force: true }));

function save(name: string, text: string) {
  const path = join(root, name);
  writeFileSync(path, text);
  return path;
}
const input = { documentType: "billing/invoice", version: 1 };
it("binds inline, shorthand and method selectors through a re-exported family entry", () => {
  const helpers = save(
    "helpers.ts",
    `
    export const threshold=80;
    export const select=({score})=>[score>threshold?"HIGHER":"LOW"];
    export const options = {key:[ph.String()], revision:1, reads:["header"], select({header}) { return [header.name]; }};
  `,
  );
  const model = save(
    "version.ts",
    `
    import {select,options} from "./helpers.js";
    const __phMarkSelector=0;
    export const helper=invoice.version({modules:[],indexes:({index,doc})=>({
      byRisk:index.compute({key:[ph.String()],inputs:{score:doc.state.global.score},revision:1,select}),
      byName:index.compute(options).limits({rows:1}).order(["asc"]),
      byScore:index.compute({key:[ph.Int()],revision:1,reads:["state.global"],select:({state})=>[state.global.score]}),
    })});
  `,
  );
  const entry = save("index.ts", 'export {helper} from "./version.js";');
  const original = readFileSync(model, "utf8");
  const result = bindModelIndexSelectors({ ...input, entry });
  expect(result.diagnostics).toEqual([]);
  expect(result.programs.map((program) => program.id[2])).toEqual([
    "byName",
    "byRisk",
    "byScore",
  ]);
  expect(Object.keys(result.source)).toEqual([helpers, model]);
  expect(result.source[helpers]).toContain(
    "select: __phMarkSelector(function(",
  );
  expect(result.source[model]).toContain("select: __phMarkSelector_(select, ");
  expect(result.source[model]).toContain(
    "index.compute(options).limits({rows:1})",
  );
  for (const program of result.programs) {
    expect(Object.values(result.source).join("")).toContain(
      program.programDigest,
    );
  }
  for (const [fileName, source] of Object.entries(result.source)) {
    const result = ts.transpileModule(source, {
      fileName,
      reportDiagnostics: true,
      compilerOptions: {
        target: ts.ScriptTarget.ESNext,
        module: ts.ModuleKind.ESNext,
      },
    });
    expect(result.diagnostics).toEqual([]);
  }
  expect(readFileSync(model, "utf8")).toBe(original);
  expect(
    bindModelIndexSelectors([
      { ...input, entry },
      { ...input, entry },
    ]),
  ).toEqual(result);
});
it("does not stamp any selectors after a failed compilation or a changed imported helper", () => {
  const helper = save("helpers.js", "export const threshold=80;");
  const entry = save(
    "index.js",
    `
    import { threshold } from "./helpers.js";
    export const v=invoice.version({modules:[],indexes:({index,doc})=>({
      byRisk:index.compute({key:[ph.String()],inputs:{score:doc.state.global.score},revision:1,select:({score})=>[score>threshold?"HIGHER":"LOW"]}),
    })});
  `,
  );
  const initial = bindModelIndexSelectors({ ...input, entry });
  expect(initial.programs).toHaveLength(1);
  writeFileSync(helper, "export const threshold=81;");
  const changed = bindModelIndexSelectors({
    ...input,
    entry,
    history: initial.programs,
  });
  expect(changed.diagnostics[0].code).toBe("PH-DM-INDEX-REVISION");
  expect(changed.programs).toEqual([]);
  expect(changed.source).toEqual({});
  writeFileSync(helper, "export const threshold=Date.now();");
  const dynamic = bindModelIndexSelectors({ ...input, entry });
  expect(dynamic.diagnostics[0].code).toBe("PH-DM-INDEX-SELECTOR");
  expect(dynamic.source).toEqual({});
});
it("combines independent selectors from multiple versions of the same authored file", () => {
  const financial = (version: number) => `
    const m${version}=defineDocumentModel({id:"billing/invoice",version:${version}});
    export const v${version}=m${version}.version({modules:[],indexes:({index})=>({
      byScore:index.compute({key:[ph.Int()],revision:1,reads:["state.global"],select:({state})=>[state.global.score+${version}]}),
    })});
  `;
  const entry = save("versions.ts", financial(1) + financial(2));
  const result = bindModelIndexSelectors([
    { ...input, entry },
    { ...input, entry, version: 2 },
  ]);
  expect(result.diagnostics).toEqual([]);
  expect(result.programs.map((program) => program.id[1])).toEqual([1, 2]);
  expect(
    result.source[entry].match(/import \{ markModelIndexSelector /g),
  ).toHaveLength(1);
  expect(result.source[entry].match(/__phMarkSelector\(/g)).toHaveLength(2);
});

const plansWithNames = `
  import {ph} from "document-model";
  import {names} from "./plans.js";
  const Risk = ph.enum("Risk", {values:["higher","low"]});
  export const v = model.version({modules:[],indexes:({doc,index})=>({
    [names.title]:index(doc.state.global.title),
    [names.risk]:index.compute({key:[Risk], inputs:{score:doc.state.global.score},
      revision:1, select:({score})=>[score>80?"higher":"low"]}),
  })});
`;

it.each([
  ["an imported object", 'export const names={title:"byTitle",risk:"byRisk"};'],
  [
    "assigned fields",
    'export const names={};names.title="byTitle";names.risk="byRisk";',
  ],
  [
    "a pure helper",
    'const register=(title,risk)=>({title,risk});export const names=register("byTitle","byRisk");',
  ],
])(
  "binds a computed enum selector and a field lookup named through %s",
  (_, table) => {
    save("names.ts", table);
    save("plans.ts", 'export { names } from "./names.js";');
    const entry = save("version.ts", plansWithNames);
    const result = bindModelIndexSelectors({ ...input, entry });
    expect(result.diagnostics).toEqual([]);
    expect(result.programs.map((p) => p.id)).toEqual([
      ["billing/invoice", 1, "byRisk", "select"],
    ]);
    expect(result.source[entry]).toContain("select:__phMarkSelector(");
    expect(result.source[entry]).toContain("[names.title]:index(");
    expect(readFileSync(entry, "utf8")).toEqual(plansWithNames);
  },
);

it.each([
  ["a changed key", 'const alias=names;alias.title="newName";'],
  ["a dynamic key", "names.risk=process.env.NAME;"],
  [
    "a write in a helper",
    'function mutate(ref){ref.risk="other"} mutate(names);',
  ],
])("refuses %s before stamping any selector", (_, edit) => {
  save(
    "plans.ts",
    'export const names={title:"byTitle",risk:"byRisk"};' + edit,
  );
  const entry = save("version.ts", plansWithNames);
  const result = bindModelIndexSelectors({ ...input, entry });
  expect(result.diagnostics[0].code).toBe("PH-DM-INDEX-REFERENCE");
  expect(result.programs).toEqual([]);
  expect(result.source).toEqual({});
});

it("checks duplicate computed names before JavaScript overwrites a lookup", () => {
  save("plans.ts", 'export const names={title:"duplicate",risk:"duplicate"};');
  const entry = save("version.ts", plansWithNames);
  const result = bindModelIndexSelectors({ ...input, entry });
  expect(result.diagnostics[0].code).toBe("PH-DM-INDEX-NAME");
  expect(result.source).toEqual({});
});

it("keeps the compiler's file identity when import spellings differ in case", () => {
  save("Plans.ts", 'export const names={title:"byTitle",risk:"byRisk"};');
  const shared = existsSync(join(root, "plans.ts"));
  if (!shared) {
    save("plans.ts", 'export const names={title:"byTitle",risk:"otherRisk"};');
  }
  const entry = save("version.ts", 'import "./Plans.js";' + plansWithNames);
  const result = bindModelIndexSelectors({ ...input, entry });
  expect(result.diagnostics).toEqual([]);
  expect(result.programs.map((p) => p.id[2])).toEqual([
    shared ? "byRisk" : "otherRisk",
  ]);
  expect(result.source[entry]).toContain(result.programs[0].programDigest);
});

it("uses the same captured registry for lookup, compilation and source stamping", () => {
  const entry = save("version.ts", plansWithNames);
  save("plans.ts", 'export const names={title:"byTitle",risk:"byRisk"};');
  const graph = new SourceGraph(entry);
  save(
    "plans.ts",
    'export const names={title:"byTitle",risk:"byChangedRisk"};',
  );
  const result = bindSelectorGraphs(
    { ...input, entry },
    new Map([[entry, graph]]),
  );
  expect(result.diagnostics).toEqual([]);
  expect(result.programs[0].id[2]).toBe("byRisk");
  expect(result.source[entry]).toContain(result.programs[0].programDigest);
  const fresh = bindModelIndexSelectors({ ...input, entry });
  expect(fresh.programs[0].id[2]).toBe("byChangedRisk");
});

it.each([
  ["a spread", "({...more(ctx), ...titles(ctx)})"],
  [
    "a static branch",
    "{ if (true) return {...titles(ctx),...more(ctx)}; return {}; }",
  ],
  [
    "a record created from entries",
    "Object.fromEntries([[names.title,ctx.index(ctx.doc.header.id)],[names.risk,computed(ctx)]])",
  ],
  [
    "a forwarded plan",
    "({byTitle:ctx.index(ctx.doc.header.id), byRisk:pass(computed(ctx))})",
  ],
])("finds the correct source of a chained selector in %s", (_, declaration) => {
  save("plans.ts", 'export const names={title:"byTitle",risk:"byRisk"};');
  const helper = save(
    "helpers.ts",
    `
  import {ph} from "document-model";
  import {names} from "./plans.js";
  export const titles = ({index,doc})=>({[names.title]:index(doc.header.id)});
  export const computed = ({index})=>index.compute({key:[ph.String()], reads:["header"], revision:1, select:({header})=>[header.name]}).order(["asc"]);
  export const more = (ctx)=>({[names.risk]:computed(ctx)});
  export const pass = (plan)=>plan;
  `,
  );
  const entry = save(
    "version.ts",
    `
  import {names} from "./plans.js";
  import {titles,more,computed,pass} from "./helpers.js";
  export const v = model.version({modules:[],indexes: (ctx)=>${declaration} });
  `,
  );
  const result = bindModelIndexSelectors({ ...input, entry });
  expect(result.diagnostics).toEqual([]);
  expect(result.programs.map((p) => p.id[2])).toEqual(["byRisk"]);
  expect(result.source[helper]).toContain(result.programs[0].programDigest);
});

it.each([
  [
    "an indexed method",
    'const method="compute"; const build=index[method];',
    "build",
  ],
  ["a renamed binding", "const {compute:selectBy}=index;", "selectBy"],
  ["a passed builder", "", "create"],
])(
  "carries the kind of %s across helper boundaries",
  (_, definition, builder) => {
    const entry = save(
      "version.ts",
      `
  import {ph} from "document-model";
  const key="byScore";
  export const modelVersion = model.version({modules:[], indexes({doc,index}){
    ${definition}
    const buildSelector = (create) => ${builder}({
       key:[ph.Int()], inputs:{score:doc.state.global.score},
       revision:1, select:({score})=>[score]
    });
    return {[key]: buildSelector(index.compute)};
  }});
  `,
    );
    const result = bindModelIndexSelectors({ ...input, entry });
    expect(result.diagnostics).toEqual([]);
    expect(result.programs.map((p) => p.id[2])).toEqual(["byScore"]);
    expect(result.source[entry]).toContain(result.programs[0].programDigest);
  },
);

it("keeps computeMany row identity checks when forwarding a computed method", () => {
  const version = `
  import {ph} from "document-model";
  const method="computeMany";
  const rows=(build,doc)=>build({
    key:[ph.String()], id:[ph.String()], inputs:{items:doc.state.global.items},
    revision:1, select:({items})=>items.map(({id,name})=>({id:[id],key:[name]}))
  });
  export const modelVersion = model.version({modules:[], indexes({doc,index}){
    return {byName:rows(index[method],doc)};
  }});
  `;
  const entry = save("version.ts", version);
  const result = bindModelIndexSelectors({ ...input, entry });
  expect(result.diagnostics).toEqual([]);
  expect(result.programs.map((p) => p.id[2])).toEqual(["byName"]);
  save("version.ts", version.replace("id:[ph.String()],", ""));
  const invalid = bindModelIndexSelectors({ ...input, entry });
  expect(invalid.diagnostics[0].path).toEqual([
    "version",
    "indexes",
    "byName",
    "id",
  ]);
  expect(invalid.programs).toEqual([]);
  expect(invalid.source).toEqual({});
});

it("keeps the declaration and related write in a binding diagnostic", () => {
  save(
    "plans.ts",
    'export const names={title:"byTitle",risk:"byRisk"};\nconst alias=names;\nalias.title="other";',
  );
  const entry = save("version.ts", plansWithNames);
  const result = bindModelIndexSelectors({ ...input, entry });
  expect(result.diagnostics[0]).toMatchObject({
    code: "PH-DM-INDEX-REFERENCE",
    definition: { kind: "document-model", key: "billing/invoice", version: 1 },
    source: { specifier: "./version.ts" },
  });
  const related = result.diagnostics[0].related?.find(
    (issue) => issue.source?.specifier === "./plans.ts",
  );
  expect(related?.message).toContain("line 3, column 1");
});

const forwarding = (helper: string, body: string, setup = "") => `
  import {ph} from "document-model";
  const Risk = ph.enum("Risk", {values:["HIGHER","LOW"]});
  ${setup}
  const flag = ${helper};
  export const v = model.version({modules:[],indexes:({doc,index})=>(${body})});
`;
const over = (limit: number, high = "HIGHER") =>
  `({amount})=>[amount>${limit}?"${high}":"LOW"]`;
const amount = "{amount:doc.state.global.amount}";
const positional =
  "(index,key,inputs,select)=>index.compute({key:[key],inputs,revision:1,select})";
const whole = "(index,options)=>index.compute(options)";
const options = (select: string) =>
  `{key:[Risk],inputs:${amount},revision:1,select:${select}}`;

it.each<[string, string, (select: string) => string]>([
  [
    "positional arguments",
    positional,
    (select) => `flag(index,Risk,${amount},${select})`,
  ],
  ["an options record", whole, (select) => `flag(index,${options(select)})`],
  [
    "a spread options record",
    "(index,options)=>index.compute({...options,key:[Risk]})",
    (select) => `flag(index,{inputs:${amount},revision:1,select:${select}})`,
  ],
  [
    "a destructured record",
    "({index,key,inputs,pick})=>index.compute({key:[key],inputs,revision:1,select:pick})",
    (select) => `flag({index,key:Risk,inputs:${amount},pick:${select}})`,
  ],
  [
    "fields of a parameter",
    "(index,opts)=>index.compute({key:opts.key,inputs:opts.inputs,select:opts.select,revision:opts.revision})",
    (select) => `flag(index,${options(select)})`,
  ],
  [
    "a named record with a renamed binding",
    "(index,inputs,{pick:select})=>index.compute({key:[Risk],inputs,revision:1,select})",
    (select) =>
      `(() => {const choices={pick:${select}};return flag(index,${amount},choices)})()`,
  ],
  [
    "a nested helper",
    "(index,inputs,select)=>inner(select,index,inputs)",
    (select) => `flag(index,${amount},${select})`,
  ],
  [
    "a local alias",
    "(index,inputs,select)=>{const chosen=select;const options={key:[Risk],inputs,revision:1,select:chosen};return index.compute(options)}",
    (select) => `flag(index,${amount},${select})`,
  ],
])("stamps each caller's selector through %s", (_, helper, call) => {
  const setup =
    "const inner=(select,build,inputs)=>build.compute({key:[Risk],inputs,revision:1,select});";
  const body = (high?: string) =>
    `{byHigh:${call(over(80))}.order(["asc"]),byLow:${call(over(10, high))}}`;
  const entry = save("version.ts", forwarding(helper, body(), setup));
  const result = bindModelIndexSelectors({ ...input, entry });
  expect(result.diagnostics).toEqual([]);
  const [high, low] = result.programs;
  expect([high.id[2], low.id[2]]).toEqual(["byHigh", "byLow"]);
  expect(high.programDigest).not.toBe(low.programDigest);
  for (const [limit, program] of [
    [80, high],
    [10, low],
  ] as const)
    expect(result.source[entry]).toContain(
      `__phMarkSelector(${over(limit)}, "${program.programDigest}")`,
    );
  expect(result.source[entry].match(/__phMarkSelector\(/g)).toHaveLength(2);
  // The result domain comes from the key passed to this same call.
  save("version.ts", forwarding(helper, body("TYPO"), setup));
  const invalid = bindModelIndexSelectors({ ...input, entry });
  expect(invalid.diagnostics).toMatchObject([
    {
      path: ["version", "indexes", "byLow", "select"],
      message: expect.stringContaining("outside the enum domain") as string,
    },
  ]);
  expect(invalid.source).toEqual({});
});

it("stamps only the selector argument, including an imported name and a shorthand field", () => {
  const helpers = save(
    "helpers.ts",
    `export const pick=${over(80)};
     export const flag=({index,key,inputs,pick:select},other)=>index.compute({key:[key],inputs,revision:1,select});`,
  );
  const entry = save(
    "version.ts",
    `import {ph} from "document-model"; import {flag,pick} from "./helpers.js";
     const Risk = ph.enum("Risk", {values:["HIGHER","LOW"]}); const other=${over(1)};
     export const v=model.version({modules:[],indexes:({doc,index})=>({
       byRisk:flag({index,key:Risk,inputs:${amount},pick},other)})});`,
  );
  const result = bindModelIndexSelectors({ ...input, entry });
  expect(result.diagnostics).toEqual([]);
  expect(result.source[helpers]).toBeUndefined();
  expect(result.source[entry]).toContain(
    `pick: __phMarkSelector(pick, "${result.programs[0].programDigest}")},other)`,
  );
});

it("can select from an unchanged options record without capturing it in the selector body", () => {
  const setup = `const choices = {pick:${over(80)}};`;
  const body = `{byRisk:index.compute(${options("choices.pick")})}`;
  const entry = save("version.ts", forwarding(whole, body, setup));
  const result = bindModelIndexSelectors({ ...input, entry });
  expect(result.diagnostics).toEqual([]);
  expect(result.source[entry]).toContain(
    `pick:__phMarkSelector(${over(80)}, "${result.programs[0].programDigest}")`,
  );
});

it.each([
  ["whole", "index.compute(opts)"],
  ["spread", "index.compute({...opts})"],
  ["field", "index.compute({...rest,select:opts.select})"],
  ["helper", "flag(index,opts)"],
  ["forwarded field", "read(index,opts)"],
  ["binding", "pick(index,opts)"],
])(
  "rejects a write through a function argument before using %s options",
  (_, plan) => {
    const entry = save(
      "version.ts",
      forwarding(
        whole,
        `{byRisk:${plan}}`,
        `
    const rest={key:[Risk],reads:["header"],revision:1};
    const opts={key:[Risk],reads:["header"],revision:1,select:({header})=>["HIGHER"]};
    function edit(o) { o.select = ({header})=>["LOW"] }
    edit(opts);
    const read=(index,o)=>index.compute({...rest,select:o.select});
    const pick=(index,{select})=>index.compute({...rest,select});
  `,
      ),
    );
    const result = bindModelIndexSelectors({ ...input, entry });
    expect(result.programs).toEqual([]);
    expect(result.source).toEqual({});
    expect(result.diagnostics[0]).toMatchObject({
      code: "PH-DM-INDEX-REFERENCE",
    });
    expect(result.diagnostics[0].message).toMatch(/write|modified/i);
    expect(result.diagnostics[0].message).toMatch(/line \d+, column \d+/);
  },
);

it.each(["opts", "alias"])(
  "points to the dynamic write through %s instead of reporting a selector capture",
  (target) => {
    const entry = save(
      "version.ts",
      forwarding(
        whole,
        "{byRisk:flag(index,opts)}",
        `const opts=${options(over(80))};
const alias=opts;
${target}[process.env.FIELD ?? "select"]=${over(10)};`,
      ),
    );
    const result = bindModelIndexSelectors({ ...input, entry });
    expect(result.programs).toEqual([]);
    expect(result.source).toEqual({});
    expect(result.diagnostics[0].message).toMatch(/write.*line 6, column 1/i);
    expect(result.diagnostics[0].source?.specifier).toBe("./version.ts");
    expect(result.diagnostics[0].repair).toMatch(/immutable/);
  },
);

it("uses a parameter default only for an omitted argument", () => {
  const entry = save(
    "version.ts",
    forwarding(
      `(index,inputs,select=${over(80)})=>index.compute({key:[Risk],inputs,revision:1,select})`,
      `{a:flag(index,${amount}),b:flag(index,${amount},undefined),c:flag(index,${amount},${over(10)})}`,
    ),
  );
  const result = bindModelIndexSelectors({ ...input, entry });
  expect(result.diagnostics).toEqual([]);
  const [a, b, c] = result.programs.map((program) => program.programDigest);
  expect(b).toBe(a);
  expect(c).not.toBe(a);
  for (const digest of [a, c])
    expect(result.source[entry].split(digest)).toHaveLength(2);
});

it.each([
  [
    "a closure run by another call of its helper",
    "(index,inputs,select,prior)=>prior?prior():()=>index.compute({key:[Risk],inputs,revision:1,select})",
    `{byRisk:flag(index,${amount},${over(10)},flag(index,${amount},${over(80)}))}`,
  ],
  [
    "a mapped callback",
    "(index,inputs,selects)=>selects.map((select)=>index.compute({key:[Risk],inputs,revision:1,select}))[0]",
    `{byRisk:flag(index,${amount},[${over(80)}])}`,
  ],
  [
    "a spread argument",
    positional,
    `{byRisk:flag(...[index,Risk,${amount},${over(80)}])}`,
  ],
  [
    "a rest parameter",
    "(index,inputs,...rest)=>{const [select]=rest;return index.compute({key:[Risk],inputs,revision:1,select})}",
    `{byRisk:flag(index,${amount},${over(80)})}`,
  ],
  [
    "a recursive helper",
    "(node,index,inputs,select)=>node.leaf?index.compute({key:[Risk],inputs,revision:1,select}):flag(node.child,index,inputs,select)",
    `{byRisk:flag({leaf:false,child:{leaf:true}},index,${amount},${over(80)})}`,
  ],
])("explains how to avoid %s", (_, helper, body) => {
  const entry = save("version.ts", forwarding(helper, body));
  const result = bindModelIndexSelectors({ ...input, entry });
  expect(result.diagnostics[0].repair).toContain(
    "the synchronous selector and its options directly in compute",
  );
  expect(result.programs).toEqual([]);
  expect(result.source).toEqual({});
});

it.each([
  [
    "a closure that calls its own helper",
    "(index,inputs,select,next,done)=>done?index.compute({key:[Risk],inputs,revision:1,select}):()=>flag(index,inputs,next,select,true)",
    `{byRisk:flag(index,${amount},${over(10)},${over(80)})()}`,
    "",
  ],
  [
    "a captured helper parameter",
    "(index,inputs,limit)=>index.compute({key:[Risk],inputs,revision:1,select:({amount})=>[amount>limit?'HIGHER':'LOW']})",
    `{byRisk:flag(index,${amount},80)}`,
    "",
  ],
  [
    "an unknown forwarded option",
    whole,
    `{byRisk:flag(index,{...${options(over(80))},extra:1})}`,
    "",
  ],
  [
    "an async selector",
    positional,
    `{byRisk:flag(index,Risk,${amount},async ${over(80)})}`,
    "",
  ],
  [
    "a selector chosen at runtime",
    positional,
    `{byRisk:flag(index,Risk,${amount},process.env.X?${over(80)}:${over(10)})}`,
    "",
  ],
  [
    "a reassigned parameter",
    `(index,inputs,select)=>{select=${over(1)};return index.compute({key:[Risk],inputs,revision:1,select})}`,
    `{byRisk:flag(index,${amount},${over(80)})}`,
    "",
  ],
  [
    "a mutable selector",
    positional,
    `{byRisk:flag(index,Risk,${amount},pick)}`,
    `let pick=${over(80)};pick=${over(1)};`,
  ],
  [
    "options changed through an alias",
    whole,
    "{byRisk:flag(index,shared)}",
    `const shared={key:[Risk],reads:["header"],revision:1,select:({header})=>["LOW"]};const alias=shared;alias.select=${over(1)};`,
  ],
  [
    "a changed selector read through a destructured parameter",
    "(index,inputs,{pick})=>index.compute({key:[Risk],inputs,revision:1,select:pick})",
    `{byRisk:flag(index,${amount},choices)}`,
    `const choices={pick:${over(80)}};const alias=choices;alias.pick=${over(10)};`,
  ],
  [
    "a changed selector read from a parameter field",
    "(index,inputs,opts)=>index.compute({key:[Risk],inputs,revision:1,select:opts.pick})",
    `{byRisk:flag(index,${amount},choices)}`,
    `const choices={pick:${over(80)}};choices.pick=${over(10)};`,
  ],
  [
    "a dynamic field on a helper parameter",
    "(index,inputs,opts)=>index.compute({key:[Risk],inputs,revision:1,select:opts[process.env.KEY]})",
    `{byRisk:flag(index,${amount},{first:${over(80)},second:${over(10)}})}`,
    "",
  ],
  [
    "options changed inside the helper",
    `(index,options)=>{options.select=${over(1)};return index.compute(options)}`,
    `{byRisk:flag(index,${options(over(80))})}`,
    "",
  ],
])("refuses %s", (_, helper, body, setup) => {
  const entry = save("version.ts", forwarding(helper, body, setup));
  const result = bindModelIndexSelectors({ ...input, entry });
  expect(result.diagnostics[0].code).toMatch(/^PH-DM-INDEX-/);
  expect(result.programs).toEqual([]);
  expect(result.source).toEqual({});
});

it.each(["undefined", "false", "index.compute({})", "[]"])(
  "refuses an invalid declaration record %s",
  (value) => {
    const entry = save(
      "version.ts",
      "export const v=model.version({modules:[],indexes:({index})=>" +
        value +
        "});",
    );
    const result = bindModelIndexSelectors({ ...input, entry });
    expect(result.diagnostics[0].code).toBe("PH-DM-INDEX-REFERENCE");
    expect(result.programs).toEqual([]);
    expect(result.source).toEqual({});
  },
);
