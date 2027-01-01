import { describe, expect, it } from "vitest";
import {
  declaration,
  indexedTask,
  inspectIndexSources,
} from "./indexed-task.js";
import { loadFixture } from "./project-fixtures.js";

function check(body: string, setup = "", modules: Record<string, string> = {}) {
  const files = indexedTask(
    `context=>{const {doc,index}=context;${body}}`,
    modules,
  );
  files[declaration] = setup + "\n" + files[declaration];
  return inspectIndexSources(files);
}

const plans = "document-models/task/v2/plans.ts";
const edit = "document-models/task/v2/edit.ts";
const title = "return {[names.title]:index(doc.state.global.title)}";
const register = "const names={};names.title='byTitle';";
const declarePlan =
  "const plans={};plans.byTitle=(index,doc)=>index(doc.state.global.title);";
const usePlan = "const {byTitle:by}=plans;return {byTitle:by(index,doc)}";

function expectReferenceIssue({ diagnostics }: ReturnType<typeof check>) {
  expect(diagnostics).toContainEqual(
    expect.objectContaining({ code: "PH-DM-INDEX-REFERENCE" }),
  );
}

describe("captured declaration fields", () => {
  it("points to the write through an alias in the helper module", () => {
    const result = check(
      "return {[names.title]:index(doc.state.global.title)}",
      'import {names} from "./plans.js";',
      {
        [plans]:
          "export const names = { title: 'byTitle' };\nconst alias = names;\n  alias.title = process.env.NAME;",
      },
    );
    const issue = result.diagnostics.find(
      (d) => d.code === "PH-DM-INDEX-REFERENCE",
    );
    expect(issue?.message).toContain("modified after initialization");
    expect(issue?.message).toContain(plans + ", line 3, column 3");
    const write = issue?.related?.find(
      (link) => link.source?.specifier === "./" + plans,
    );
    expect(write?.message).toMatch(/write.*line 3, column 3/i);
  });

  it("explains a possible write through a dynamic key and how to separate it", () => {
    const assign = "rows[process.env.GROUP ?? 'other'].title = 'byLabel';";
    const result = check(
      title,
      "const names = {title:'byTitle'};\n" +
        "const rows = {fixed:names, other:{title:'other'}};\n" +
        assign,
    );
    const issue = result.diagnostics.find(
      (d) => d.code === "PH-DM-INDEX-REFERENCE",
    );
    expect(issue?.message).toContain("may be modified");
    expect(issue?.message).toContain("line 3, column 1");
    expect(issue?.repair).toContain("literal key");
    expect(issue?.repair).toContain("separate");
    const separated = check(
      title,
      "const names = {title:'byTitle'};\n" +
        "const rows = {fixed:{title:'fixed'}, other:{title:'other'}};\n" +
        assign,
    );
    expect(separated.diagnostics).toEqual([]);
  });

  it("traces assigned names and descriptors through a re-export", () => {
    const result = check(
      `return {[names.title]:index(doc.state.global.title),
        byRisk:index.compute({key:[kinds.risk],inputs:{open:doc.state.global.open},
        revision:1,select:({open})=>[open?"higher":"low"]})}`,
      'import {names,kinds} from "./edit.js";',
      {
        [plans]: `import {ph} from "document-model"; export ${register}
          export const kinds:any={};kinds.risk=ph.enum("Risk",{values:["higher","low"]});`,
        [edit]: 'export {names,kinds} from "./plans.js";',
      },
    );
    expect(result.diagnostics).toEqual([]);
    expect(result.models[0].names).toEqual(["byTitle", "byRisk"]);
  });

  it("resolves a helper's captures at registration in the importing module", () => {
    const result = check(
      "return build(index,doc)",
      'import {build} from "./plans.js";',
      {
        [plans]: `${register}export const build=(index:any,doc:any)=>{${title}};`,
      },
    );
    expect(result.diagnostics).toEqual([]);
    expect(result.models[0].names).toEqual(["byTitle"]);
  });

  it("preserves structural descent through an immutable alias", () => {
    const result = check(
      `const alias=tree;
       const by=node=>node.leaf?index(doc.state.global.title):by(node.child);
       return {byTitle:by(alias)}`,
      "const tree={leaf:false,child:{leaf:true}};",
    );
    expect(result.diagnostics).toEqual([]);
    expect(result.models[0].names).toEqual(["byTitle"]);
  });

  it.each([
    ["a direct store", declarePlan, usePlan],
    [
      "an alias",
      "const plans={};const alias=plans;alias.byTitle=(i,d)=>i(d.state.global.title);",
      usePlan,
    ],
    [
      "a callback alias",
      declarePlan,
      "const alias=plans;const {byTitle}=alias;return {byTitle:byTitle(index,doc)}",
    ],
    [
      "a nested store",
      `${declarePlan}const all={};all.plans=plans;`,
      "const {plans:{byTitle}}=all;return {byTitle:byTitle(index,doc)}",
    ],
    [
      "a nested literal",
      "const all={plans:{}};all.plans.byTitle=(i,d)=>i(d.state.global.title);",
      "const {plans:{byTitle}}=all;return {byTitle:byTitle(index,doc)}",
    ],
    [
      "a literal sibling",
      "const plans={key:'byTitle'};plans.byTitle=(i,d)=>i(d.state.global.title);",
      "const {byTitle,key}=plans;return {[key]:byTitle(index,doc)}",
    ],
    [
      "a direct helper argument",
      `${declarePlan}const build=({byTitle},i,d)=>byTitle(i,d);`,
      "return {byTitle:build(plans,index,doc)}",
    ],
  ])(
    "destructures a registered helper inside a callback through %s",
    (_, setup, body) => {
      const result = check(body, setup);
      expect(result.diagnostics).toEqual([]);
      expect(result.models[0].names).toEqual(["byTitle"]);
    },
  );

  it("loads the assigned helper from a namespace import", async () => {
    const files = indexedTask(
      "({doc,index})=>{const {byTitle}=helpers.plans;return {byTitle:byTitle(index,doc)}}",
      { [plans]: `export ${declarePlan}` },
    );
    files[declaration] =
      'import * as helpers from "./plans.js";' + files[declaration];
    const { report, project } = await loadFixture("control", { files });
    expect(report.diagnostics).toEqual([]);
    expect(
      project.indexDeclarations?.plans.map(({ plan }) => plan.name),
    ).toEqual(["byTitle"]);
  });

  it("loads the fixed name from a constructor parameter property", async () => {
    const files = indexedTask(`({doc,index})=>{${title}}`, {
      [plans]:
        "class Plan{constructor(public readonly title:string){}}export const names=new Plan('byTitle');",
    });
    files[declaration] =
      'import {names} from "./plans.js";' + files[declaration];
    const { report, project } = await loadFixture("control", { files });
    expect(report.diagnostics).toEqual([]);
    expect(
      project.indexDeclarations?.plans.map(({ plan }) => plan.name),
    ).toEqual(["byTitle"]);
  });

  it.each([
    ["before the call", `${register}export const taskV2=make();`, true],
    [
      "after an earlier call",
      "const names={};make();names.title='byTitle';export const taskV2=make();",
      false,
    ],
  ] as const)("checks the store %s to a direct wrapper", (_, setup, valid) => {
    const files = indexedTask(`({doc,index})=>{${title}}`);
    files[declaration] =
      files[declaration].replace("export const taskV2 =", "const make=()=>") +
      setup;
    const result = inspectIndexSources(files);
    if (valid) {
      expect(result.diagnostics).toEqual([]);
      expect(result.models[0].names).toEqual(["byTitle"]);
    } else expectReferenceIssue(result);
  });

  it.each([
    [
      "a second store via an alias",
      `${declarePlan}const other=plans;other.byTitle=(i,d)=>i(d.header.name);`,
    ],
    [
      "a conditional store",
      "const plans={};if(process.env.ON)plans.byTitle=(i,d)=>i(d.header.name);",
    ],
    [
      "a reference branch in the helper",
      "const plans={};plans.byTitle=(i,d)=>i(d.state.global.open?d.header.name:d.state.global.title);",
    ],
    [
      "a changed capture",
      `const fields={title:"title"}; const plans={};
      plans.byTitle=(i,d)=>i(d.state.global[fields.title]);fields.title=process.env.FIELD;`,
    ],
  ])("rejects destructuring with %s", (_, setup) => {
    expectReferenceIssue(check(usePlan, setup));
  });

  it.each([
    [
      "an alias of a stored literal",
      "const registry={};registry.names={title:'byTitle'};const saved=registry.names;saved.title=process.env.N;",
      `const {names}=registry;${title}`,
    ],
    [
      "a replaced parent",
      "const root={names:{title:'byTitle'}};root.names={title:process.env.N};const registry={names:root.names};",
      "const {names:{title}}=registry;return {[title]:index(doc.state.global.title)}",
    ],
    [
      "a repeated property selection",
      "const registry={};registry.options={};registry.options.on=true;registry.options.other=1;",
      `const {options:{on},options:{other}}=registry;
       if(on && doc.state.global.open)return {};return {byTitle:index(doc.state.global.title)}`,
    ],
    [
      "a dynamic descriptor",
      "const registry={};registry.risk=process.env.RISK;",
      `const {risk}=registry;return {byRisk:index.compute({key:[risk],inputs:{open:doc.state.global.open},
        revision:1,select:({open})=>[open?"higher":"low"]})}`,
    ],
  ])("checks the selected value through %s", (_, setup, body) => {
    expectReferenceIssue(check(body, setup));
  });

  it.each([
    [
      "multiple assignments in another module",
      `export ${register}`,
      'import {names as alias} from "./plans.js";alias.title="other";',
    ],
    ["an import cycle", `import "./index.js";export ${register}`, ""],
    [
      "a write in a later sibling module",
      "export const names={};",
      'import {names} from "./plans.js";names.title="byTitle";',
    ],
  ])("refuses to infer the import order for %s", (_, source, mutation) => {
    const files = indexedTask(`({doc,index})=>{${title}}`, {
      [plans]: source,
      [edit]: mutation,
    });
    files[declaration] =
      'import {names} from "./plans.js";' + files[declaration];
    files["document-models/task/index.ts"] += 'import "./v2/edit.js";';
    expectReferenceIssue(inspectIndexSources(files));
  });

  it.each([
    [
      "a reordered list",
      `import {ph} from "document-model";
       export const kit={choice:ph.enum};export const rows=[kit,{}].map(value=>({value}));`,
      'import {rows} from "./plans.js";rows.reverse();',
      `import {rows,kit} from "./plans.js";import "./edit.js";rows[1].value.choice=replace;`,
    ],
    [
      "an imported subclass",
      "export class Base{constructor(public kit:unknown){}}",
      'import {Base} from "./plans.js";export class Derived extends Base{}',
      `import {Derived} from "./edit.js";const kit={choice:ph.enum};new Derived(kit).kit.choice=replace;`,
    ],
  ])(
    "traces a changed descriptor through %s",
    (_, source, helper, mutation) => {
      const result = check(
        `return {byRisk:index.compute({key:[Risk],inputs:{open:doc.state.global.open},
        revision:1,select:({open})=>[open?"higher":"low"]})}`,
        `import {ph} from "document-model";
       const replace=name=>ph.enum(name,{values:process.env.VALUES});
       ${mutation}
       const Risk=kit.choice("Risk",{values:["higher","low"]});`,
        { [plans]: source, [edit]: helper },
      );
      expectReferenceIssue(result);
    },
  );

  it.each([
    [
      "a changed instance",
      "class Plan{constructor(public title:string){}}export const names=new Plan('byTitle');const alias=names;alias.title='other';",
    ],
    [
      "a rebound constructor",
      "class Plan{constructor(public title:string){}}class Other{title='other'}[Plan]=[Other];export const names=new Plan('byTitle');",
    ],
    [
      "a nonempty constructor",
      "class Plan{constructor(public title:string){this.title=process.env.NAME;}}export const names=new Plan('byTitle');",
    ],
    [
      "a dynamic argument",
      "class Plan{constructor(public title:string){}}export const names=new Plan(process.env.NAME);",
    ],
  ])("refuses a parameter property with %s", (_, source) => {
    const result = check(title, 'import {names} from "./plans.js";', {
      [plans]: source,
    });
    expectReferenceIssue(result);
  });
});

describe("finite index declaration helpers", () => {
  it("permits an undefined ternary spread while refusing a logical expression", () => {
    const spread = (expr: string) =>
      check(
        `const on=false;return {byTitle:index(doc.state.global.title),...(${expr})}`,
      );
    const extra = "{byOpen:index(doc.state.global.open)}";
    expect(spread(`on?${extra}:undefined`).diagnostics).toEqual([]);
    expectReferenceIssue(spread(`on&&${extra}`));
  });
  it("allows an omitted optional spread when a helper falls through", () => {
    const result =
      check(`const extra=on=>{switch(on){case true:return{b:index(doc.header.name)}}};
      return {a:index(doc.state.global.title),...extra(false)}`);
    expect(result.diagnostics).toEqual([]);
  });
  it.each([
    [
      "mapped entries",
      `const fields = { byTitle:doc.state.global.title, byName:doc.header.name };
       return Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, index(field)]));`,
    ],
    [
      "a loop over record keys",
      `const fields = { byTitle:doc.state.global.title, byName:doc.header.name };
       const plans = {};
       for (const name of Object.keys(fields)) plans[name] = index(fields[name]);
       return plans;`,
    ],
    [
      "a rest tuple length comparison",
      `const by = (...fields) => fields.length > 1 ? index(fields) : index(fields[0]);
       return { byTitle:by(doc.state.global.title, doc.header.name), byName:by(doc.header.name) };`,
    ],
    [
      "an optional limits argument",
      `const by = (field, options) => index(field).limits({maxPageSize:options?.size ?? 10});
       return { byTitle:by(doc.state.global.title), byName:by(doc.header.name, {size:5}) };`,
    ],
    [
      "fixed name prefixes and keys",
      `const fields={Title:doc.state.global.title,Name:doc.header.name};
       return Object.fromEntries(Object.keys(fields).map(k=>["by"+k,index(fields[k])]));`,
    ],
    [
      "grouped switch labels and block returns",
      `const by = field => {
         switch (field) {
           case "label":
           case "title": { return index(doc.state.global.title); }
           default: { return index(doc.header.name); }
         }
       };
       return { byTitle:by("label"), byName:by("other") };`,
    ],
    [
      "a default label before a more specific arm",
      `const by = field => {
         switch (field) {
           default:
           case "name": return index(doc.header.name);
           case "title": return index(doc.state.global.title);
         }
       };
       return { byTitle:by("title"), byName:by("other") };`,
    ],
    [
      "a switch on a fixed field name",
      `const by = field => {
         switch (field) {
           case "title": return index(doc.state.global.title);
           default: return index(doc.header.name);
         }
       };
       return { byTitle:by("title"), byName:by("name") };`,
    ],
  ])("resolves %s and loads both plans", async (_, body) => {
    const { report, project } = await loadFixture("control", {
      files: indexedTask(`({doc,index})=>{${body}}`),
    });
    expect(report.diagnostics).toEqual([]);
    expect(
      project.indexDeclarations?.plans.map(({ plan }) => plan.name).sort(),
    ).toEqual(["byName", "byTitle"]);
  });

  it.each([
    [
      "one-based names derived from the tuple index",
      `return Object.fromEntries([doc.state.global.title,doc.header.name].map((field,i)=>['by'+(i+1),index(field)]));`,
      ["by1", "by2"],
    ],
    [
      "integer key order",
      `const fields={10:doc.header.name,2:doc.state.global.title};
       return Object.fromEntries(Object.entries(fields).map(([n,k])=>[\`by\${n}\`,index(k)]));`,
      ["by2", "by10"],
    ],
    [
      "optional values, including zero",
      `const name = o => o?.size ?? "fallback";
       return { [\`by\${name(null)}\`]:index(doc.header.name), [\`by\${name({size:0})}\`]:index(doc.state.global.title) };`,
      ["byfallback", "by0"],
    ],
    [
      "a skipped optional lookup",
      `const plans={byName:index(doc.header.name)};
       const read=o=>o?.[plans.unused="size"];
       read();
       return plans;`,
      ["byName"],
    ],
    [
      "a matching case after default",
      `const title = "title";
       switch (title) {
         default: return doc.header.name ? {} : {};
         case title: return {byTitle:index(doc.state.global.title)};
       }`,
      ["byTitle"],
    ],
    [
      "the boundary of a fixed tuple",
      `const fields=[doc.header.name,doc.state.global.title];
       if (fields.length >= 2 && 2 <= fields.length && fields.length < 3)
         return {byName:index(fields)};
       return doc.header.name ? {} : {};`,
      ["byName"],
    ],
  ] as const)("infers the declared names for %s", (_, body, names) => {
    const { diagnostics, models } = check(body);
    expect(diagnostics).toEqual([]);
    expect(models[0].names).toEqual(names);
  });

  it.each([
    ["enumerating callback bindings", "Object.keys(context)"],
    ["spreading callback bindings", "Object.entries({...context})"],
    [
      "an enumeration past the expansion limit",
      `Object.keys({${Array.from({ length: 257 }, (_, i) => `k${i}:doc.header.name`).join(",")}})`,
    ],
    ["entries of a reference", "Object.entries(doc.state.global)"],
    ["unresolved entries", "Object.entries({a:process.env.FIELD})"],
    ["keys of a reference", "Object.keys(doc.header)"],
    ["unresolved keys", "Object.keys(process.env)"],
    ["an unknown key", "Object.keys({[process.env.NAME]:doc.header.name})"],
    ["an accessor", "Object.entries({get field(){return doc.header.name}})"],
    ["a record instead of a tuple", "Object.fromEntries({a:doc.header.name})"],
    ["an incomplete pair", "Object.fromEntries([['byName']])"],
    [
      "a pair with a missing second element",
      "const pair=['byName'];pair[2]=index(doc.header.name);Object.fromEntries([pair])",
    ],
    [
      "a shadowed Object",
      "const Object = process.env; Object.keys({a:doc.header.name})",
    ],
    ["an unresolved pair", "Object.fromEntries([process.env.PAIR])"],
    [
      "a reference as a name",
      "Object.fromEntries([[doc.header.name,index(doc.state.global.title)]])",
    ],
    [
      "a dynamic name",
      "Object.fromEntries([[process.env.NAME,index(doc.header.name)]])",
    ],
    [
      "an unresolved value",
      "Object.fromEntries([['byName',process.env.TOKEN]])",
    ],
    [
      "a reference from a mapped entry",
      "Object.entries({a:doc.header.name}).map(([n,v])=>[n,v ? index(v) : index(doc.state.global.title)])",
    ],
    [
      "a reference from a key lookup",
      "const f={a:doc.header.name};for(const k of Object.keys(f))if(f[k])return {}",
    ],
    ["a comparison on a reference", "if(doc.header.name > 1)return {}"],
    [
      "a comparison requiring coercion",
      "if([doc.header.name].length > '0')return {}",
    ],
    [
      "a dynamic tuple length guard",
      "const by=(...k)=>k.length > process.env.COUNT ? index(k) : index(k[0]); by(doc.header.name)",
    ],
    [
      "a reference in the selected length branch",
      "const by=(...k)=>k.length > 1 ? (k[1] ? index(k) : index(k[0])) : index(k[0]); by(doc.header.name,doc.state.global.title)",
    ],
    ["an optional reference", "const by=o=>o?.size ?? 10; by(doc.header)"],
    [
      "an unresolved optional receiver",
      "const by=o=>o?.size ?? 10; by(process.env.OPTIONS)",
    ],
    [
      "an inherited optional value",
      "const by=o=>o?.size ?? 10; by({__proto__:{size:process.env.SIZE}})",
    ],
    [
      "an unresolved optional value",
      "const by=o=>o?.size ?? 10; by({size:process.env.SIZE})",
    ],
    [
      "a reference as a switch input",
      "switch(doc.header.name){case 'name':return {}}",
    ],
    [
      "a dynamic switch input",
      "switch(process.env.FIELD){case 'name':return {}}",
    ],
    [
      "a field reference in a concatenated name",
      "return {['by'+doc.header.name]:index(doc.header.name)}",
    ],
    [
      "a dynamic concatenated name",
      "return {['by'+process.env.FIELD]:index(doc.header.name)}",
    ],
    [
      "a reference inside a grouped arm",
      "switch('name'){case 'name':case 'title':{return doc.header.name ? {} : {}}}",
    ],
    [
      "a reference as a case label",
      "switch('name'){case doc.header.name:return {}}",
    ],
    [
      "a dynamic case label after default",
      "switch('name'){default:return {};case process.env.FIELD:return {}}",
    ],
    [
      "a reference in the selected case",
      "switch('name'){case 'name':return doc.header.name ? {} : {}}",
    ],
    [
      "a selected trailing label with no return",
      "const by=k=>{switch(k){default:return index(doc.header.name);case 'a':}};return {a:by('a')}",
    ],
    [
      "a non-finite sum",
      "return {['by'+(1e308+1e308)]:index(doc.header.name)}",
    ],
    [
      "a switch with unsupported control flow",
      "switch('name'){case 'name':break;default:return {}}",
    ],
  ])("rejects %s before loading the module", (_, body) => {
    const { diagnostics } = check(
      `${body}; return {byName:index(doc.header.name)}`,
    );
    expect(diagnostics).toContainEqual(
      expect.objectContaining({ code: "PH-DM-INDEX-REFERENCE" }),
    );
  });

  it.each([
    "return Object.fromEntries(Object.entries({a:doc.header.name,b:doc.state.global.title}).map(([n,v])=>['same',index(v)]))",
    "const plans={};for(const n of Object.keys({a:1,b:2}))plans.same=index(doc.header.name);return plans",
    "switch('name'){case 'name':return {same:index(doc.header.name),same:index(doc.state.global.title)}}",
  ])("reports a duplicate declaration in %s", (body) => {
    expect(check(body).diagnostics).toContainEqual(
      expect.objectContaining({
        code: "PH-DM-INDEX-NAME",
        path: ["version", "indexes", "same"],
      }),
    );
  });
});
