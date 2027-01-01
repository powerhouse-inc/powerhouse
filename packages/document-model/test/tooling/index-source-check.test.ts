import { describe, expect, it } from "vitest";
import { loadFixture } from "./project-fixtures.js";
import {
  checkChoiceCapture,
  checkIndexSources,
  inspectIndexSources,
  indexedTask,
  declaration,
} from "./indexed-task.js";

describe("managed index source checks", () => {
  it("leaves unrelated version methods and local restriction variables alone", async () => {
    const files = indexedTask(
      "({doc,index})=>({byTitle:index(doc.state.global.title)})",
      {
        "processors/index.ts": `
        const store = { version(config) { return config; } };
        export const schema = store.version({ indexes: () => ({ byDate: "date" }) });
        export function controls() {
          const indexRestrictions = { disabled: true };
          return indexRestrictions;
        }
      `,
      },
    );
    const { report } = await loadFixture("control", { files });
    expect(report.diagnostics).toEqual([]);
    expect(report.status).toBe("ok");
  });
  it.each([
    [
      "conditional",
      "doc.state.global.open ? doc.header.name : doc.state.global.title",
    ],
    ["logical and", "doc.state.global.open && doc.header.name"],
    [
      "comparison",
      "doc.state.global.open === false ? doc.header.name : doc.state.global.title",
    ],
    ["coercion", "!doc.state.global.open"],
    ["dynamic choice", "builders[process.env.MODE](doc.state.global.open)"],
    ["interpolation", "`${doc.state.global.title}`"],
  ])(
    "rejects a JavaScript %s on a reference in an authored JS file",
    async (_, expression) => {
      const files = indexedTask(
        `({doc,index})=>({byName:index(${expression})})`,
      );
      const { report } = await loadFixture("control", { files });
      expect(report.diagnostics).toContainEqual(
        expect.objectContaining({
          code: "PH-DM-INDEX-REFERENCE",
          source: { specifier: `./${declaration}`, exportPath: ["taskV2"] },
          definition: {
            kind: "document-model",
            key: "example/task",
            version: 2,
          },
        }),
      );
      expect(
        report.diagnostics.find((d) => d.code === "PH-DM-INDEX-REFERENCE")
          ?.repair,
      ).toContain("eb.case()");
    },
  );

  it("checks a re-exported helper and destructured aliases in its body", async () => {
    const files = indexedTask("({doc,index})=>({byName:pick(doc,index)})", {
      "document-models/task/v2/pick.ts": `export const choose=({state:{global:g},header},by)=>by(g.open?header.name:g.title);`,
      "document-models/task/v2/helpers.ts": `export {choose as pick} from "./pick.js";`,
    });
    files[declaration] =
      `import {pick} from "./helpers.js";\n${files[declaration]}`;
    const { report } = await loadFixture("control", { files });
    expect(report.status).toBe("invalid");
    expect(report.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "PH-DM-INDEX-REFERENCE",
        path: ["version", "indexes", "byName", "key", 0],
        related: [
          expect.objectContaining({
            source: {
              specifier: "./document-models/task/v2/pick.ts",
              exportPath: ["choose"],
            },
          }),
        ],
      }),
    );
  });
  it("checks data-dependent expressions even when the included column is named select", async () => {
    const files = indexedTask(`({doc,index})=>({
      byOpen:index(doc.state.global.open).include({select:doc.state.global.open ? doc.header.name : doc.state.global.title})
    })`);
    const { report } = await loadFixture("control", { files });
    expect(report.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "PH-DM-INDEX-REFERENCE",
        path: ["version", "indexes", "byOpen", "include", "select"],
      }),
    );
    expect(
      report.diagnostics.find((d) => d.code === "PH-DM-INDEX-REFERENCE")
        ?.repair,
    ).toContain("eb.case()");
  });

  it.each([
    ["maxPage", "42", "maxPageSize"],
    ["maxPageSize", "-1", "safe integer"],
  ])(
    "locates a bad %s in one of several declared limits",
    async (key, value, repair) => {
      const { report } = await loadFixture("control", {
        files: indexedTask(`({doc,index})=>({
        byName:index(doc.header.name).limits({rows:1}),
        byTitle:index(doc.state.global.title).limits({${key}:${value}})
      })`),
      });
      const issue = report.diagnostics.find(
        (d) => d.code === "PH-DM-INDEX-LIMIT",
      );
      expect(issue).toMatchObject({
        path: ["version", "indexes", "byTitle", "limits", key],
        source: { specifier: `./${declaration}`, exportPath: ["taskV2"] },
        definition: { kind: "document-model", key: "example/task", version: 2 },
      });
      expect(issue?.repair).toContain(repair);
    },
  );

  it("accepts a static helper and nested item paths", async () => {
    const { report } = await loadFixture("control", {
      files: indexedTask(`({doc,index})=>{
      const {global} = doc.state;
      const by = x => index(x);
      return { byTitle:by(global.title), byItem:index.each(global.todos,todo=>({id:todo.id,key:[todo.completed,todo.title]})) };
    }`),
    });
    expect(report.diagnostics).toEqual([]);
    expect(report.status).toBe("ok");
  });

  it.each([
    [
      "a shared binding",
      `let saved; const keep=v=>saved??=v;
       keep(box); keep({}).choice=replace;`,
    ],
    [
      "a shared field",
      `const state={kit:null}; function keep(v){state.kit??=v;return state.kit}
       keep(box); keep({}).choice=replace;`,
    ],
    [
      "a conditional write",
      `let saved; function keep(v){if(v)saved=v;return saved}
       keep(box); keep().choice=replace;`,
    ],
    [
      "a keyed factory",
      `const kits={}; function kit(k,make){return kits[k]??=make()}
       kit("main",()=>box); kit("main",()=>({})).choice=replace;`,
    ],
    [
      "a guarded insertion",
      `const kits={}; function kit(k,make){if(!(k in kits))kits[k]=make();return kits[k]}
       kit("main",()=>box); kit("main",()=>({})).choice=replace;`,
    ],
    [
      "an aliased dictionary",
      `const kits=Object.create(null); const cache=kits;
       const keep=(k,f)=>cache[k]??=f(); const load=(k,f)=>keep(k,f);
       load("main",()=>box); load("main",()=>({})).choice=replace;`,
    ],
    [
      "a class field",
      `class Cache {kits={}; kit(k,make){return this.kits[k]??=make()}}
       const cache=new Cache(); cache.kit("main",()=>box);
       cache.kit("main",()=>({})).choice=replace;`,
    ],
    [
      "an instance property",
      `class Cache {keep(v){return this.saved??=v}}
       const cache=new Cache(); cache.keep(box); cache.keep({}).choice=replace;`,
    ],
    [
      "a dictionary shared by class instances",
      `const shared={};
       class Cache {kits=shared; keep=(k,v)=>{const {kits}=this;return kits[k]??=v}}
       const a=new Cache(), b=new Cache(); a.keep("main",box); b.keep("main",{}).choice=replace;`,
    ],
  ])("rejects a write to a cached enum factory through %s", (_, setup) => {
    expect(checkChoiceCapture(setup)).toEqual(["PH-DM-INDEX-REFERENCE"]);
  });

  it.each([
    ["direct", "new Cache()"],
    ["factory", "make()"],
    ["nested factory", "wrap()"],
  ])("preserves a private field across %s reads", (_, create) => {
    const read = (instance: string, key: string) =>
      checkChoiceCapture(`
      class Cache {
        #kits = {};
        keep(key, make) { return this.#kits[key] ??= make(); }
      }
      const make = () => new Cache();
      const wrap = () => make();
      const a = ${create}, b = ${create};
      a.keep("main", () => box);
      ${instance}.keep("${key}", () => ({})).choice = replace;
    `);
    expect(read("a", "main")).toContain("PH-DM-INDEX-REFERENCE");
    expect(read("a", "other")).toEqual([]);
    expect(read("b", "main")).toEqual([]);
  });

  it.each([
    [
      "an edit",
      "const edit = c => { c.keep(key, () => ({})).choice = replace }; edit(cache);",
    ],
    [
      "a return",
      "const get = c => c.keep(key, () => ({})); get(cache).choice = replace;",
    ],
    [
      "a local alias",
      "const edit = c => { const x = c; x.keep(key, () => ({})).choice = replace }; edit(cache);",
    ],
    [
      "a destructured argument",
      "const edit = ({c}) => { c.keep(key, () => ({})).choice = replace }; edit({c: cache});",
    ],
  ])("follows a private cache through %s", (_, edit) => {
    const read = (cache: string, key: string) =>
      checkChoiceCapture(`
      class Cache {
        #kits = {};
        keep(k, f) { return this.#kits[k] ??= f(); }
      }
      const a = new Cache(), b = new Cache();
      const cache = ${cache}, key = "${key}";
      a.keep("main", () => box);
      ${edit}
    `);
    expect(read("a", "main")).toEqual(["PH-DM-INDEX-REFERENCE"]);
    expect(read("b", "main")).toEqual([]);
    expect(read("a", "other")).toEqual([]);
  });

  it("retains the caller that populated a private cache", () => {
    const read = (cache: string) =>
      checkChoiceCapture(`
      class Cache {
        #kits = new Map();
        keep(k, f) {
          if (!this.#kits.has(k)) this.#kits.set(k, f());
          return this.#kits.get(k);
        }
      }
      const make = () => new Cache();
      const a = make(), b = make();
      const fill = c => c.keep("main", () => box);
      fill(a);
      ${cache}.keep("main", () => ({})).choice = replace;
    `);
    expect(read("a")).toEqual(["PH-DM-INDEX-REFERENCE"]);
    expect(read("b")).toEqual([]);
  });

  it("keeps private fields distinct across base, derived and public properties", () => {
    const read = (method: string) =>
      checkChoiceCapture(`
      class Base {
        #kits = {};
        base(f) { return this.#kits.main ??= f(); }
      }
      class Cache extends Base {
        #kits = {};
        "#kits" = {};
        derived(f) { return this.#kits.main ??= f(); }
        named(f) { return this["#kits"].main ??= f(); }
      }
      const c = new Cache();
      c.base(() => box);
      c.${method}(() => ({})).choice = replace;
    `);
    expect(read("base")).toEqual(["PH-DM-INDEX-REFERENCE"]);
    expect(read("derived")).toEqual([]);
    expect(read("named")).toEqual([]);
  });

  it.each([
    [
      "different keys",
      `const kits={}; function kit(k,make){return kits[k]??=make()}
       kit("main",()=>box); kit("other",()=>({})).choice=replace;`,
    ],
    [
      "different instances",
      `class Cache {kits={}; keep=(k,v)=>{const {kits}=this;return kits[k]??=v}}
       const a=new Cache(), b=new Cache(); a.keep("main",box); b.keep("main",{}).choice=replace;`,
    ],
    [
      "separate caches created by a shared wrapper",
      `class Cache {kits={}; keep(k,create){return this.kits[k]??=create()}}
       const make=()=>new Cache(), wrap=()=>make();
       const a=wrap(), b=wrap(); a.keep("main",()=>box); b.keep("main",()=>({})).choice=replace;`,
    ],
    [
      "different options",
      `const kits={}; function kit({name,make}){return kits[name]??=make()}
       kit({name:"main",make:()=>box}); kit({name:"other",make:()=>({})}).choice=replace;`,
    ],
    [
      "different closures",
      `function cache(){let saved;return v=>saved??=v}
       const a=cache(), b=cache(); a(box); b({}).choice=replace;`,
    ],
    [
      "independent methods",
      `function cache(){const kits={};return {get(k,f){return kits[k]??=f()}}}
       const a=cache(), b=cache(); a.get("a",()=>box); b.get("a",()=>({})).choice=replace;`,
    ],
    [
      "an unconditional overwrite",
      `const state={}; function keep(v){state.kit=v;return state.kit}
       keep(box); keep({}).choice=replace;`,
    ],
    [
      "a fresh binding per call",
      `function keep(v){let saved;return saved??=v}
       keep(box); keep({}).choice=replace;`,
    ],
  ])("keeps cached enum factories separate for %s", (_, setup) => {
    expect(checkChoiceCapture(setup)).toEqual([]);
  });

  it.each([
    [
      "an escaped reader",
      "const s={};const put=v=>{s.kit=v;return ()=>s.kit};const read=put({});put(box);read().choice=replace;",
    ],
    [
      "an escaped keyed reader",
      "const s={};const put=(k,v)=>{s[k]=v;return ()=>s[k]};const read=put('a',{});put('a',box);read().choice=replace;",
    ],
    [
      "a shared variable",
      "let saved;const put=v=>{saved=v;return()=>saved};const read=put({});put(box);read().choice=replace;",
    ],
    [
      "a copied field",
      "const s={};s.kit=box;const copy={...s};copy.kit.choice=replace;",
    ],
    [
      "a spread argument",
      "const s={};s.kit=box;const use=({kit})=>{kit.choice=replace};use({...s});",
    ],
    [
      "an assignment",
      "const s={kit:{}};Object.assign(s,{kit:box});s.kit.choice=replace;",
    ],
    [
      "a constructor assigning its input",
      "class K{constructor(p){Object.assign(this,p)}};const k=new K({kit:box});k.kit.choice=replace;",
    ],
    [
      "a function constructor",
      "function K(p){this.kit=p}new K(box).kit.choice=replace;",
    ],
    [
      "a spread of sources",
      "const args=[{kit:box}];const s={};Object.assign(s,...args);s.kit.choice=replace;",
    ],
    [
      "a copied getter",
      "const s={};Object.assign(s,{get kit(){return box}});s.kit.choice=replace;",
    ],
    [
      "an accessor descriptor",
      'const s={};Object.defineProperty(s,"kit",{get:()=>box});s.kit.choice=replace;',
    ],
    [
      "an accessor in a map of descriptors",
      "const s={};Object.defineProperties(s,{kit:{get(){return box}}});s.kit.choice=replace;",
    ],
    [
      "cloned property descriptors",
      "const s={kit:box};const t=Object.defineProperties({},Object.getOwnPropertyDescriptors(s));t.kit.choice=replace;",
    ],
    [
      "a copied descriptor",
      'const d=Object.getOwnPropertyDescriptor({kit:box},"kit");Object.defineProperty({},"x",d).x.choice=replace;',
    ],
    [
      "a descriptor on a new record",
      "const s=Object.create(null,{kit:{value:box}});s.kit.choice=replace;",
    ],
    [
      "a record prototype",
      "const s=Object.create({kit:box});s.kit.choice=replace;",
    ],
    [
      "a replacement prototype",
      "const s={};Object.setPrototypeOf(s,{kit:box});s.kit.choice=replace;",
    ],
    [
      "an inherited property",
      "function K(){};K.prototype.kit=box;new K().kit.choice=replace;",
    ],
    [
      "an inherited static member",
      "class A{};class B extends A{};A.kit=box;B.kit.choice=replace;",
    ],
    [
      "a copied assignment",
      "const s={}, t={};s.kit=box;Object.assign(t,s);t.kit.choice=replace;",
    ],
    [
      "a descriptor",
      "const s={};Object.defineProperty(s,'kit',{value:box});s.kit.choice=replace;",
    ],
    [
      "multiple descriptors",
      "const s={};Object.defineProperties(s,{kit:{value:box}});s.kit.choice=replace;",
    ],
    [
      "a reflected assignment",
      "const s={};Reflect.set(s,'kit',box);s.kit.choice=replace;",
    ],
    [
      "a destructured member",
      "const s={};({a:s.kit}={a:box});s.kit.choice=replace;",
    ],
    [
      "an array assignment",
      "const s={};[s.a,s.kit]=[{},box];s.kit.choice=replace;",
    ],
    [
      "a nested loop target",
      "const s={};for ([s.kit] of [[box]]){}s.kit.choice=replace;",
    ],
    ["an arrow property", "const f=()=>{};f.kit=box;f.kit.choice=replace;"],
    ["a function property", "function f(){};f.kit=box;f.kit.choice=replace;"],
    [
      "a static initializer",
      "class S{static kit;static{S.kit=box}};S.kit.choice=replace;",
    ],
    [
      "a static receiver",
      "class S{static kit;static{this.kit=box}};S.kit.choice=replace;",
    ],
    [
      "an options write",
      "const set=({to,key})=>{to[key]=replace};set({to:box,key:'choice'});",
    ],
    [
      "mutable options",
      "const set=({to,key})=>{to[key]=replace};const opts={to:box,key:'label'};opts.key='choice';set(opts);",
    ],
  ])("follows the captured factory through %s", (_, setup) => {
    expect(checkChoiceCapture(setup)).toEqual(["PH-DM-INDEX-REFERENCE"]);
  });

  it.each([
    [
      "a second constructed record",
      "class K{constructor(p){Object.assign(this,p)}};new K({kit:box});new K({kit:{}}).kit.choice=replace;",
    ],
    [
      "another copied descriptor",
      "const source={kit:box,meta:{}};const s=Object.create(null,Object.getOwnPropertyDescriptors(source));s.meta.choice=replace;",
    ],
    [
      "a static field masking an inherited field",
      "class A{static kit=box}class B extends A{static kit={}}B.kit.choice=replace;",
    ],
    [
      "a static member sharing an instance name",
      "class K{};K.prototype.kit=box;K.kit={};K.kit.choice=replace;",
    ],
    [
      "a separate closure",
      "const keep=v=>{const s={};s.kit=v;return ()=>s.kit};const read=keep({});keep(box);read().choice=replace;",
    ],
    [
      "a shadowed spread",
      "const s={};s.kit=box;const copy={...s,kit:{}};copy.kit.choice=replace;",
    ],
    [
      "a snapshot",
      "const s={kit:{}};const copy=s.kit;s.kit=box;copy.choice=replace;",
    ],
    ["another slot", "const s={};[s.kit,s.b]=[box,{}];s.b.choice=replace;"],
    [
      "another option",
      "const set=({to,key})=>{to[key]=replace};set({to:box,key:'label'});set({to:{},key:'choice'});",
    ],
    [
      "a forwarded option",
      "const set=({to,key})=>{to[key]=replace};const put=(target,k)=>set({to:target,key:k});put(box,'label');put({},'choice');",
    ],
  ])("keeps a write to %s independent", (_, setup) => {
    expect(checkChoiceCapture(setup)).toEqual([]);
  });

  it.each([
    ["a single assignment", "const s={};s.kit=box;const choice=s.kit.choice;"],
    ["an alias", "const t={};const s=t;s.kit=box;const choice=t.kit.choice;"],
    [
      "a nested sibling",
      "const a={x:{},z:{}};a.x.y=box;a.z.y={};a.z.y.label=1;const choice=a.x.y.choice;",
    ],
  ])("resolves a fixed registry read through %s", (_, setup) => {
    expect(checkChoiceCapture(setup, "choice")).toEqual([]);
  });

  it.each([
    [
      "a conditional initialization",
      "const s={};if(Math.random())s.kit=box;const choice=s.kit.choice;",
    ],
    [
      "a second store",
      "const s={};s.kit=box;s.kit={choice:replace};const choice=s.kit.choice;",
    ],
    [
      "an overwritten receiver",
      "const s={x:{}};s.x.kit=box;s.x={};const choice=s.x.kit.choice;",
    ],
    [
      "a changed source",
      "const s={};s.kit=box;box.choice=replace;const choice=s.kit.choice;",
    ],
    [
      "a changed destination",
      "const s={};s.kit=box;s.kit.choice=replace;const choice=s.kit.choice;",
    ],
    [
      "a logical assignment",
      "const s={};s.kit??=box;const choice=s.kit.choice;",
    ],
    ["a late store", "const s={};const choice=s.kit.choice;s.kit=box;"],
    ["a getter", "const s={get kit(){return box}};const choice=s.kit.choice;"],
  ])("requires a fixed input when a registry has %s", (_, setup) => {
    expect(checkChoiceCapture(setup, "choice")).toContain(
      "PH-DM-INDEX-REFERENCE",
    );
  });

  it.each([
    [
      "an own field",
      "class K{kit={}};K.prototype.kit=box;new K().kit.choice=replace;",
    ],
    [
      "a constructor assignment",
      "class K{constructor(){this.kit={}}}K.prototype.kit=box;new K().kit.choice=replace;",
    ],
    [
      "a function constructor",
      "function K(){this.kit={}}K.prototype.kit=box;new K().kit.choice=replace;",
    ],
    [
      "an explicit override",
      "class A{constructor(){this.kit=box}}class K extends A{constructor(){super();this.kit={}}}new K().kit.choice=replace;",
    ],
    [
      "a derived field",
      "class A{constructor(p){this.kit=p}}class K extends A{kit={}}new K(box).kit.choice=replace;",
    ],
    [
      "an own descriptor",
      "class A{get kit(){return box}}class K extends A{constructor(){super();Object.defineProperty(this,'kit',{value:{}})}}new K().kit.choice=replace;",
    ],
    [
      "separate base initializations",
      "class A{constructor(p){Object.assign(this,p)}}class K extends A{}new K({kit:box});new K({kit:{}}).kit.choice=replace;",
    ],
    [
      "an assigned default",
      "const s=Object.create({kit:box});s.kit={};s.kit.choice=replace;",
    ],
    [
      "an assigned initial property",
      "const s=Object.assign(Object.create({kit:box}),{kit:{}});s.kit.choice=replace;",
    ],
    [
      "a literal initial property",
      "const s=Object.setPrototypeOf({kit:{}},{kit:box});s.kit.choice=replace;",
    ],
    [
      "a later literal prototype",
      "const s={kit:{},__proto__:{kit:box}};s.kit.choice=replace;",
    ],
    [
      "a distinct map iteration",
      "class R{constructor(v){this.v=v}}const [a,b]=[box,{}].map(v=>new R(v));b.v.choice=replace;",
    ],
    [
      "a field defined over a setter",
      "class A{get kit(){return box}set kit(v){}};class B extends A{kit={}};new B().kit.choice=replace;",
    ],
    [
      "an own descriptor over a setter",
      "const r=Object.create({get kit(){return box},set kit(v){}},{kit:{value:{}}});r.kit.choice=replace;",
    ],
    [
      "a literal prototype overwritten by assignment",
      "const r={__proto__:{kit:box}};r.kit={};r.kit.choice=replace;",
    ],
    [
      "another derived instance",
      "class A{constructor(v){this.v=v}};class B extends A{};const x=new B(box),y=new B({});y.v.choice=replace;",
    ],
    [
      "a particular result of map",
      "class A{constructor(v){this.v=v}};const items=[box,{}].map(v=>new A(v));items[1].v.choice=replace;",
    ],
  ])(
    "keeps a write through %s separate from the inherited or other value",
    (_, setup) => {
      expect(checkChoiceCapture(setup)).toEqual([]);
    },
  );

  it.each([
    [
      "an implicit constructor",
      "class A{constructor(p){this.kit=p}}class K extends A{}new K(box).kit.choice=replace;",
    ],
    [
      "an explicit super call",
      "class A{constructor(p){this.kit=p}}class K extends A{constructor(p){super(p)}}new K(box).kit.choice=replace;",
    ],
    [
      "a renamed parameter",
      "class A{constructor(p){this.kit=p}}class B extends A{}class K extends B{constructor(o){super(o.key)}}new K({key:box}).kit.choice=replace;",
    ],
    [
      "a merge in a base class",
      "class A{constructor(p){Object.assign(this,p)}}class K extends A{constructor(p){super(p)}}new K({kit:box}).kit.choice=replace;",
    ],
    [
      "a merge in an implicit constructor",
      "class A{constructor(p){Object.assign(this,p)}}class K extends A{}new K({kit:box}).kit.choice=replace;",
    ],
    [
      "an alternate return",
      "class K{constructor(p){return {kit:p}}}new K(box).kit.choice=replace;",
    ],
    ["a function return", "function K(p){return p}new K(box).choice=replace;"],
    [
      "a reflected allocation",
      "class K{constructor(p){this.kit=p}}Reflect.construct(K,[box]).kit.choice=replace;",
    ],
    [
      "a reflected merge",
      "class K{constructor(p){Object.assign(this,p)}}Reflect.construct(K,[{kit:box}]).kit.choice=replace;",
    ],
    [
      "a prototype setter",
      "const s={};s.__proto__={kit:box};s.kit.choice=replace;",
    ],
    [
      "a descriptor getter",
      "const d=Object.getOwnPropertyDescriptor({get kit(){return box}},'kit');d.get().choice=replace;",
    ],
    [
      "a copied descriptor getter",
      "const d=Object.getOwnPropertyDescriptors({get kit(){return box}});d.kit.get().choice=replace;",
    ],
    [
      "a conditional store",
      "const s=Object.create({kit:box});if(flag)s.kit={};s.kit.choice=replace;",
    ],
    [
      "a late store",
      "const s=Object.create({kit:box});s.kit.choice=replace;s.kit={};",
    ],
    [
      "a deleted field",
      "class K{kit={}}K.prototype.kit=box;const k=new K();delete k.kit;k.kit.choice=replace;",
    ],
    [
      "a removed default",
      "const s=Object.setPrototypeOf({kit:{}},{kit:box});Reflect.deleteProperty(s,'kit');s.kit.choice=replace;",
    ],
    [
      "a matching map iteration",
      "class R{constructor(v){this.v=v}}const [a,b]=[box,{}].map(v=>new R(v));a.v.choice=replace;",
    ],
    [
      "an inherited setter",
      "class A{get kit(){return box}set kit(v){}};class B extends A{constructor(){super();this.kit={}}};new B().kit.choice=replace;",
    ],
    [
      "a class setter",
      "class A{get kit(){return box}set kit(v){} constructor(){this.kit={}}};new A().kit.choice=replace;",
    ],
    [
      "an object setter",
      "const r=Object.create({get kit(){return box},set kit(v){}});r.kit={};r.kit.choice=replace;",
    ],
    [
      "a merge invoking a setter",
      "const r=Object.assign(Object.create({get kit(){return box},set kit(v){}}),{kit:{}});r.kit.choice=replace;",
    ],
    [
      "a reflected setter",
      "const r=Object.create({get kit(){return box},set kit(v){}});Reflect.set(r,'kit',{});r.kit.choice=replace;",
    ],
    [
      "a literal prototype accessor",
      "const r={__proto__:{get kit(){return box},set kit(v){}}};r.kit={};r.kit.choice=replace;",
    ],
    [
      "a descriptor on the prototype",
      "const p={};Object.defineProperty(p,'kit',{set(v){},get:()=>box});const r=Object.create(p);r.kit={};r.kit.choice=replace;",
    ],
    [
      "a descriptor on a constructor prototype",
      "function K(){this.kit={}};Object.defineProperty(K.prototype,'kit',{set(v){},get:()=>box});new K().kit.choice=replace;",
    ],
    [
      "a getter exposed by deleting a field",
      "class A{get kit(){return box}};class B extends A{kit={}};const b=new B;delete b.kit;b.kit.choice=replace;",
    ],
    [
      "a base constructor before a derived field",
      "class A{constructor(p){this.kit=p;this.kit.choice=replace}};class B extends A{kit={}};new B(box);",
    ],
    [
      "a method called before derived fields",
      "class A{constructor(p){this.kit=p;this.update()}update(){this.kit.choice=replace}};class B extends A{kit={}};new B(box);",
    ],
    [
      "a derived constructor before an override",
      "class A{constructor(p){this.kit=p}};class B extends A{constructor(p){super(p);this.kit.choice=replace;this.kit={}}};new B(box);",
    ],
    [
      "a saved initializer",
      "class A{kit=box;constructor(){const x=this.kit;this.kit={};x.choice=replace}};new A;",
    ],
    [
      "forwarded rest arguments",
      "class A{constructor({p}){this.kit=p}};class B extends A{};new B({p:box}).kit.choice=replace;",
    ],
    [
      "an alternate construction prototype",
      "class A{};class B{get kit(){return box}};Reflect.construct(A,[],B).kit.choice=replace;",
    ],
    [
      "an overridden method calling super",
      "class A{constructor(p){this.kit=p}read(){return this.kit}};class B extends A{read(){return super.read()}};new B(box).read().choice=replace;",
    ],
    [
      "a reversed map result",
      "class A{constructor(v){this.v=v}};const items=[box,{}].map(v=>new A(v));items.reverse();items[1].v.choice=replace;",
    ],
    [
      "a mapped input changed by the callback",
      "class A{constructor(v){this.v=v}};const [a,b]=[box,{}].map((v,i,arr)=>{arr[1]=box;return new A(v)});b.v.choice=replace;",
    ],
    [
      "a deleted literal field",
      "const s={__proto__:{kit:box},kit:{}};Reflect.deleteProperty(s,'kit');s.kit.choice=replace;",
    ],
    [
      "a setter declared before its getter",
      "class A{set kit(v){}get kit(){return box}}class B extends A{constructor(){super();this.kit={}}};new B().kit.choice=replace;",
    ],
    [
      "a deleted descriptor on a created object",
      "const s=Object.create({kit:box},{kit:{value:{},configurable:true}});delete s.kit;s.kit.choice=replace;",
    ],
    [
      "two returns of a cached instance",
      "class R{m=new Map;set(v){this.m.set('k',v);return this}}const one=new R;const mk=()=>one;const a=mk().set(box),b=mk();b.m.get('k').choice=replace;",
    ],
    [
      "a map shared by two class instances",
      "const shared=new Map;class R{m=shared;set(v){this.m.set('k',v);return this}}const mk=()=>new R;const a=mk().set(box),b=mk();b.m.get('k').choice=replace;",
    ],
  ])("follows an actual or possible write through %s", (_, setup) => {
    expect(checkChoiceCapture(setup)).toContain("PH-DM-INDEX-REFERENCE");
  });

  it.each([
    [
      "another factory result",
      "class R{m=new Map;add(k,v){this.m.set(k,v)}get(k){return this.m.get(k)}}const create=()=>new R();const a=create(),b=create();a.add('k',box);b.add('k',{});",
      "a.get('k')",
      "b.get('k')",
    ],
    [
      "a constructor storing into a map",
      "class R{m=new Map;constructor(v){this.m.set('k',v)}}const mk=v=>new R(v);const a=mk(box),b=mk({});",
      "a.m.get('k')",
      "b.m.get('k')",
    ],
    [
      "a wrapper returning a fluent method",
      "class R{m=new Map;set(v){this.m.set('k',v);return this}}const mk=()=>new R();const wrap=v=>mk().set(v);const a=wrap(box),b=wrap({});",
      "a.m.get('k')",
      "b.m.get('k')",
    ],
    [
      "a fluent base method",
      "class A{m=new Map;set(v){this.m.set('k',v);return this}}class R extends A{set(v){return super.set(v)}}const mk=()=>new R();const a=mk().set(box),b=mk().set({});",
      "a.m.get('k')",
      "b.m.get('k')",
    ],
    [
      "a field initialized in two constructors",
      "class A{m=new Map;constructor(v){this.m.set('k',v)}}const a=new A(box),b=new A({});",
      "a.m.get('k')",
      "b.m.get('k')",
    ],
    [
      "an inherited getter",
      "class A{constructor(v){this.raw=v}get kit(){return this.raw}}class B extends A{}const a=new B(box),b=new B({});",
      "a.kit",
      "b.kit",
    ],
    [
      "a getter returning an array item",
      "class A{m=[];add(v){this.m.push(v)}get kit(){return this.m[0]}}const a=new A,b=new A;a.add(box);b.add({});",
      "a.kit",
      "b.kit",
    ],
    [
      "a method selected through a parameter",
      "class R{m=new Map();add(v){this.m.set('k',v)}get(){return this.m.get('k')}}const make=()=>new R;const a=make(),b=make();function run(r,v){r.add(v)}run(a,box);run(b,{});",
      "a.get()",
      "b.get()",
    ],
    [
      "a reflected getter",
      "class A{constructor(v){this.raw=v}get kit(){return this.raw}};const a=new A(box),b=new A({});",
      "Reflect.get(a,'kit')",
      "Reflect.get(b,'kit')",
    ],
    [
      "a parameter property",
      "class A{constructor(public v:unknown){}}const a=new A(box),b=new A({});",
      "a.v",
      "b.v",
    ],
    [
      "a mapped class instance",
      "class A{m=new Map;constructor(v){this.m.set('k',v)}}const [a,b]=[box,{}].map(v=>new A(v));",
      "a.m.get('k')",
      "b.m.get('k')",
    ],
  ])("keeps the captured value separate from %s", (_, setup, shared, other) => {
    const writes = (entry: string) =>
      checkChoiceCapture(`${setup}${entry}.choice=replace;`);
    expect(writes(shared)).toContain("PH-DM-INDEX-REFERENCE");
    expect(writes(other)).toEqual([]);
  });

  it.each([
    [
      "a registry of registries",
      "const s={};const t={};s.kit=box;t.reg=s;const choice=t.reg.kit.choice;",
    ],
    [
      "a destructured registry entry",
      "const s={};s.kit=box;const {kit}=s;const choice=kit.choice;",
    ],
    [
      "a helper",
      "const s={};s.kit=box;const get=()=>s.kit.choice;const choice=get();",
    ],
    [
      "a saved field",
      "const s={};s.kit=box;const choice=s.kit.choice;s.kit={};",
    ],
    [
      "nested destructuring",
      "const t={};const s={};s.kit=box;t.reg=s;const {reg:{kit}}=t;const choice=kit.choice;",
    ],
  ])("resolves an initialized field through %s", (_, setup) => {
    expect(checkChoiceCapture(setup, "choice")).toEqual([]);
  });

  it.each([
    [
      "a replaced alias",
      "const s={};s.kit=box;const {kit}=s;kit.choice=replace;const choice=kit.choice;",
    ],
    [
      "a replaced stored value",
      "const s={};const t={};s.kit=box;t.reg=s;t.reg.kit={choice:replace};const choice=t.reg.kit.choice;",
    ],
    [
      "a write from a helper",
      "const s={};s.kit=box;const update=o=>{o.kit={choice:replace}};update(s);const choice=s.kit.choice;",
    ],
    [
      "a later write through a saved object",
      "const s={};s.kit=box;const saved=s.kit;saved.choice=replace;const choice=saved.choice;",
    ],
    [
      "a delayed read through an overwritten record",
      "const t={};const s={};s.kit=box;t.reg=s;const choose=()=>t.reg.kit.choice;s.kit={choice:replace};const choice=choose();",
    ],
  ])("refuses a dynamic registry with %s", (_, setup) => {
    expect(checkChoiceCapture(setup, "choice")).toContain(
      "PH-DM-INDEX-REFERENCE",
    );
  });

  it.each([
    [
      "a helper",
      "const plans={};plans.byTitle=(index,doc)=>index(doc.state.global.title);",
      "byTitle:plans.byTitle(index,doc)",
    ],
    [
      "a name",
      "const names={};names.title='byTitle';",
      "[names.title]:index(doc.state.global.title)",
    ],
    [
      "an enum",
      "const kinds={};kinds.risk=ph.enum('Risk',{values:['higher','low']});",
      "byRisk:index.compute({key:[kinds.risk],inputs:{open:doc.state.global.open},revision:1,select:({open})=>[open?'higher':'low']})",
    ],
  ])("uses a fixed registry field for %s in indexes", (_, setup, plan) => {
    const files = indexedTask(`({doc,index})=>({${plan}})`);
    files[declaration] =
      `import {ph} from "document-model";${setup}${files[declaration]}`;
    expect(checkIndexSources(files)).toEqual([]);
  });

  it("follows the same receiver across a long chain of stores", () => {
    const edits = Array.from(
      { length: 600 },
      (_, i) =>
        `const r${i + 1} = put(r${i}, "label", ${i}); r${i + 1}.note = ${i};`,
    ).join("\n");
    const chain = `
      const put = (r, key, item) => { r[key] = item; return r; };
      const r0 = {};
      ${edits}
      r600.saved = box;
    `;
    expect(checkChoiceCapture(chain + "r0.saved.label = 0;")).toEqual([]);
    expect(checkChoiceCapture(chain + "r0.saved.choice = replace;")).toEqual([
      "PH-DM-INDEX-REFERENCE",
    ]);
  });

  it.each([
    [
      "a returned receiver",
      "const table = {self() {return this;}}; const result = table.self();",
    ],
    [
      "a default parameter",
      "const table = {}; const self = (value = table) => value; const result = self();",
    ],
    [
      "a reassigned parameter",
      "const table = {}; const self = value => { value = table; return value; }; const result = self({});",
    ],
    [
      "multiple returns",
      "const table = {}; function get(a,b) { if (a.use) return a; return b; } const result = get({},table);",
    ],
    [
      "a spread argument",
      "const table = {}; const get = (a,b) => b; const args = [{},table]; const result = get(...args);",
    ],
    [
      "a returned closure",
      "const table = {}; const wrap = r => () => r; const result = wrap(table)();",
    ],
  ])("traces a value stored through %s", (_, setup) => {
    expect(
      checkChoiceCapture(
        `${setup} result.saved = box; table.saved.choice = replace;`,
      ),
    ).toEqual(["PH-DM-INDEX-REFERENCE"]);
  });

  it.each([
    ["a reused local", 'let k; for (k of ["label","size"]) box[k] = 1', []],
    [
      "a declaration",
      'for (const k of ["label","size"] as const) box[k] = 1',
      [],
    ],
    [
      "the captured key",
      'let k; for (k of ["label","choice"]) box[k] = replace',
      ["PH-DM-INDEX-REFERENCE"],
    ],
    [
      "a reassignment",
      'let k; for (k of ["label"]) { k="choice"; box[k] = replace }',
      ["PH-DM-INDEX-REFERENCE"],
    ],
    [
      "a captured binding",
      'let k, edit; for (k of ["label"]) edit=()=>{box[k]=replace}; k="choice"; edit()',
      ["PH-DM-INDEX-REFERENCE"],
    ],
    [
      "an unrelated tuple",
      'let k="choice"; for (const other of ["label"]) box[k]=replace',
      ["PH-DM-INDEX-REFERENCE"],
    ],
    [
      "an unknown value",
      "let k; for (k of [getKey()]) box[k] = replace",
      ["PH-DM-INDEX-REFERENCE"],
    ],
    [
      "a mutable source",
      'let k; const keys=["label"]; keys.push("choice"); for(k of keys) box[k]=replace',
      ["PH-DM-INDEX-REFERENCE"],
    ],
  ])("checks writes through a loop key with %s", (_, setup, expected) => {
    expect(checkChoiceCapture(setup)).toEqual(expected);
  });

  it.each([
    [
      "two local registry tokens",
      "const keys={one:{},two:{}},one=keys.one,two=keys.two,w=new Map;w.set(keys.one,box);w.set(keys.two,{});",
    ],
    [
      "constant references returned from object accessors",
      "const one={},two={},keys={get a(){return one},get b(){return two}},w=new Map;w.set(keys.a,box);w.set(keys.b,{});",
    ],
    [
      "constant references returned from static accessors",
      "const one={},two={};class Keys{static get a(){return one}static get b(){return two}}const w=new WeakMap;w.set(Keys.a,box);w.set(Keys.b,{});",
    ],
    [
      "function tokens in reduced entries",
      "function one(){}function two(){}const w=[[one,box],[two,{}]].reduce((m,[k,v])=>m.set(k,v),new Map());",
    ],
    [
      "function tokens in spread arguments",
      "function one(){}function two(){}const w=new Map;w.set(...[one,box]);w.set(...[two,{}]);",
    ],
    [
      "function tokens stored in objects",
      "function one(){}function two(){}const keys={one,two},w=new Map;w.set(keys.one,box);w.set(keys.two,{});",
    ],
    [
      "two local function declarations",
      "function one(){}function two(){}const w=new Map;w.set(one,box);w.set(two,{});",
    ],
    [
      "two inline argument spreads",
      "const one={},two={},w=new Map;w.set(...[one,box]);w.set(...[two,{}]);",
    ],
    [
      "literal templates in constructor and lookup keys",
      "const key='get',one=`${key}`,two=`${key}-other`,w=new Map([[one,box],[two,{}]]);",
    ],
    [
      "methods stored on the same object",
      "const keys={one(){},two(){}};const {one,two}=keys,w=new Map;w.set(keys.one,box);w.set(keys.two,{});",
    ],
    [
      "arrow and function properties",
      "const keys={one:()=>1,two:function(){}};const {one,two}=keys,w=new WeakMap;w.set(one,box);w.set(two,{});",
    ],
    [
      "an array and a class in a frozen table",
      "const keys=Object.freeze({one:[],two:class{}}),one=keys.one,two=keys.two,w=new WeakMap([[one,box],[two,{}]]);",
    ],
    [
      "symbols with equal descriptions in a table",
      "const keys={one:Symbol('k'),two:Symbol('k')},one=keys.one,two=keys.two,w=new Map([[one,box],[two,{}]]);",
    ],
    [
      "two shorthand fields with local aliases",
      "const first={},two={},keys={one:first,two},one=keys.one,w=new Map;w.set(keys.one,box);w.set(keys.two,{});",
    ],
    [
      "classes also used for construction, metadata and type annotations",
      "class A{} class B{static id=1}new A();B.id;const one=A,two=B,w=new Map;w.set(A,box);w.set(B,{});",
    ],
    [
      "keys named like Map methods",
      "const one='get',two='set',w=new Map;w.set(one,box);w.set(two,{});",
    ],
    [
      "two named tokens in a WeakMap constructor",
      "const keys={one:{label:1},two:{label:1}},one=keys.one,two=keys.two,w=new WeakMap([[keys.one,box],[keys.two,{}]]);",
    ],
    [
      "a nested table of tokens",
      "const keys={local:{first:{},second:{}}};const one=keys.local.first,two=keys.local.second,w=new Map([[one,box],[two,{}]]);",
    ],
    [
      "destructured tokens",
      "const keys={one:{},two:{}};const {one,two}=keys,w=new WeakMap;w.set(one,box);w.set(two,{});",
    ],
    [
      "frozen tokens",
      "const one=Object.freeze({}),two=Object.freeze({}),w=new WeakMap;w.set(one,box);w.set(two,{});",
    ],
    [
      "two symbols with the same description",
      "const one=Symbol('key'),two=Symbol('key'),w=new Map;w.set(one,box);w.set(two,{});",
    ],
    [
      "two class declarations",
      "class First{} class Second{} const one=First,two=Second,w=new Map([[First,box],[Second,{}]]);",
    ],
    [
      "two class expressions",
      "const one=class {},two=class {},w=new WeakMap;w.set(one,box);w.set(two,{});",
    ],
    [
      "a Map with two object keys",
      "const one={},two={},w=new Map;w.set(one,box);w.set(two,{});",
    ],
    [
      "a copied map",
      "const one={},two={},p=new Map([[one,box],[two,{}]]),w=new Map(p);",
    ],
    [
      "an untouched array of stored entries",
      "const one={},two={},p1=[one,box],p2=[two,{}],pairs=[p1,p2],w=new Map(pairs);",
    ],
    [
      "a WeakMap with an alias",
      "const one={},alias=one,two={},w=new WeakMap;w.set(alias,box);w.set(two,{});",
    ],
    [
      "the constructor entries",
      "const one=[],two=[],w=new Map([[one,box],[two,{}]]);",
    ],
    [
      "a chained insertion",
      "const one={},two={},w=new WeakMap().set(one,box).set(two,{});",
    ],
    [
      "a function key",
      "const one=()=>0,two=()=>0,w=new Map([[one,box],[two,{}]]);",
    ],
    [
      "a numeric and a text key",
      "const one=1,two='1',w=new Map;w.set(one,box);w.set(two,{});",
    ],
    [
      "a setter argument",
      "const one={},two={},w=new Map;function put(k,v){w.set(k,v)}put(one,box);put(two,{});",
    ],
    [
      "a reduced entry",
      "const one={},two={}; const w=[[one,box],[two,{}]].reduce((map,[key,value])=>map.set(key,value),new Map());",
    ],
  ])("distinguishes Map identity for %s", (_, setup) => {
    const write = (key: string) =>
      checkChoiceCapture(
        `${setup}const aliasKey=${key}; w.get(aliasKey).choice=replace;`,
      );
    expect(write("one")).toContain("PH-DM-INDEX-REFERENCE");
    expect(write("two")).toEqual([]);
  });

  it.each([
    "const keys={one(){}};w.set(keys.one,box);w.get(keys.one).choice=replace;",
    "const keys={one:()=>1};w.set(keys.one,box);w.get(keys.one).choice=replace;",
    "const x={},keys={get one(){return x}};w.set(keys.one,box);w.get(keys.one).choice=replace;",
    "const x={};class K{static get one(){return x}}w.set(K.one,box);w.get(x).choice=replace;",
    "const x={},keys={get one(){return x},get two(){return x}};w.set(keys.one,box);w.get(keys.two).choice=replace;",
    "const x={},keys={one:x,two:x};w.set(keys.one,box);w.get(keys.two).choice=replace;",
    "const keys={one:Symbol.for('x'),two:Symbol.for('x')};w.set(keys.one,box);w.get(keys.two).choice=replace;",
    "const keys={one(){},two(){}};keys.two=keys.one;w.set(keys.one,box);w.get(keys.two).choice=replace;",
    "const x='get';w.set(x,()=>({}));w.set('value',box);w.get('value').choice=replace;",
    "w.set('set',()=>({}));w.set('get',box);w.get('get').choice=replace;",
    "w.set('get',()=>box);w.get('get')().choice=replace;",
    "const one={},two={},keys={get a(){return one},get b(){return one}};w.set(keys.a,box);w.get(keys.b).choice=replace;",
    "const x={},y={};class K{static get a(){return x}static get b(){return x}}w.set(K.a,box);w.get(K.b).choice=replace;",
    "const x={},y={};class K{static get a(){return x}static get b(){return y}}Object.defineProperty(K,'b',{value:x});w.set(K.a,box);w.get(K.b).choice=replace;",
    "const x={},y={};class K{static get a(){return x}static get b(){return y}static {Object.defineProperty(this,'b',{value:x})}}w.set(K.a,box);w.get(K.b).choice=replace;",
    "const x={},k={get a(){this.b=x;return x},b:{}};w.set(k.a,box);w.get(k.b).choice=replace;",
    "const x={},pair=[x,box];w.set(...pair);w.get(x).choice=replace;",
    "const x={},empty=[];w.set(...empty,x,box);w.get(x).choice=replace;",
    "const x={};w.set(x,...[box]);w.get(x).choice=replace;",
    "const x={};w.set(...[x],box);w.get(x).choice=replace;",
    "function a(){}function b(){}b=a;w.set(a,box);w.get(b).choice=replace;",
    "function a(){}function b(){}[b]=[a];w.set(a,box);w.get(b).choice=replace;",
    "function a(){}function b(){}({b}={b:a});w.set(a,box);w.get(b).choice=replace;",
    "function a(){}function b(){}({x:b}={x:a});w.set(a,box);w.get(b).choice=replace;",
    "function a(){}function b(){}[... [b]]=[a];w.set(a,box);w.get(b).choice=replace;",
    "const a={},b={},p=[b,box];p[0]=a;w.set(...p);w.get(a).choice=replace;",
    "w.set('x',box);const [[key,value]]=w;value.choice=replace;",
    "w.set('x',box);[...w.entries()][0][1].choice=replace;",
  ])("keeps Map entries separate from member lookups in %s", (setup) => {
    for (const language of ["js", "ts"] as const) {
      expect(
        checkChoiceCapture("const w=new Map;" + setup, "box.choice", language),
        language,
      ).toContain("PH-DM-INDEX-REFERENCE");
    }
  });

  it("distinguishes classes referenced in types and in value expressions", () => {
    const setup =
      "class A{} class B{} type Key=A|B;const w=new Map<Key,object>([[A,box],[B,{}]]);";
    expect(
      checkChoiceCapture(
        setup + "w.get(B).choice=replace;",
        "box.choice",
        "ts",
      ),
    ).toEqual([]);
    expect(
      checkChoiceCapture(
        setup + "w.get(A).choice=replace;",
        "box.choice",
        "ts",
      ),
    ).toContain("PH-DM-INDEX-REFERENCE");
  });

  it.each([
    "function edit(k){var k=one;w.get(k).choice=replace}edit(two);",
    "function edit(k){var k=k||one;w.get(k).choice=replace}edit('');",
    "function edit(k){var k=k??one;w.get(k).choice=replace}edit(null);",
    "function edit(k){var k=k||one;w.get(k).choice=replace}edit();",
    "function edit(k){k=one;var k=k||one;w.get(k).choice=replace}edit(two);",
    "function edit(k){for(var k in {target:0}){var k=k||'other';({target:box,other:{}})[k].choice=replace}}edit('other');",
    "function edit(k){var k=k||one;w.get(k).choice=replace}edit(two);edit(0);",
    "function edit(k){if(enabled)var k=one;w.get(k).choice=replace}edit(two);",
    "function edit(k){var {id:k}={id:one};w.get(k).choice=replace}edit(two);",
    "function edit(k){var [k]=[one];w.get(k).choice=replace}edit(two);",
    "function edit(k){for(var k of [one])w.get(k).choice=replace}edit(two);",
    "function edit(k){var k=one;return w.get(k)}edit(two).choice=replace;",
    "function edit(k){var k=one;write(k)}function write(k){w.get(k).choice=replace}edit(two);",
    "function edit(k){var k=box;k.choice=replace}edit({});",
    "function edit(k){var [k]=[box];k.choice=replace}edit({});",
    "function edit(k){var {entry:k=box}={};k.choice=replace}edit({});",
    "function edit(k){for(var k of [box])k.choice=replace}edit({});",
    "function edit(k){var k=w;k.get(one).choice=replace}edit(new Map());",
    "function edit(k){for(var k in {target:0})({target:box,other:{}})[k].choice=replace}edit('other');",
  ])(
    "tracks a var declaration that reassigns an existing binding in %s",
    (edit) => {
      const setup = "const one={},two={},w=new Map([[one,box],[two,{}]]);";
      for (const language of ["ts", "js"] as const) {
        expect(
          checkChoiceCapture(setup + edit, "box.choice", language),
          language,
        ).toContain("PH-DM-INDEX-REFERENCE");
      }
    },
  );

  it.each([
    "var k",
    "var k=k",
    "var k=(k)",
    "var k=k||one",
    "var k=k??one",
    "k=k",
  ])(
    "keeps identity assignment %s and a distinct shadow separate from writes",
    (assignment) => {
      expect(
        checkChoiceCapture(
          "const one={},two={},w=new Map([[one,box],[two,{}]]);" +
            "function edit(k){" +
            assignment +
            ";{let k=one;}w.get(k).choice=replace}edit(two);",
        ),
      ).toEqual([]);
    },
  );

  it.each([
    "const edit=((k:object)=>{w.get(k).choice=replace}) satisfies (key:object)=>void;edit(KEY);",
    "function edit(k){w.get(k).choice=replace}(edit as (key:object)=>void)(KEY);",
    "function edit(k){w.get(k).choice=replace}type Editor=typeof edit;edit!(KEY);",
    "((k:object)=>{w.get(k).choice=replace})(KEY);",
    "(function(k){w.get(k).choice=replace})(KEY);",
    "const edit=k=>{w.get(k).choice=replace};const next=edit;const run=next;run(KEY);",
    "function edit(k){w.get(k).choice=replace}const update=edit;edit(two);update(KEY);",
  ])(
    "tracks a local helper through type syntax and direct calls in %s",
    (body) => {
      const check = (key: string) =>
        checkChoiceCapture(
          "const one={},two={},w=new Map([[one,box],[two,{}]]);" +
            body.replace("KEY", key),
          "box.choice",
          "ts",
        );
      expect(check("one")).toContain("PH-DM-INDEX-REFERENCE");
      expect(check("two")).toEqual([]);
    },
  );

  it.each([
    "function edit(k){w.get(k).choice=replace}",
    "const edit=k=>{w.get(k).choice=replace};",
    "const edit=function(k){w.get(k).choice=replace};",
    "function change(k){w.get(k).choice=replace}function edit(k){change(k)}",
  ])("keeps the collection lookup in the caller of %s", (decl) => {
    const setup =
      "const one={},two={},w=new WeakMap([[one,box],[two,{}]]);" + decl;
    expect(checkChoiceCapture(setup + "edit(two);")).toEqual([]);
    for (const use of [
      "edit(one);",
      "edit(two);edit(one);",
      "edit(two);const alias=edit;alias(one);",
      "edit(two);const alias=edit;const another=alias;another(one);",
      "edit(two);const alias=edit;const options={fn:alias};options.fn(one);",
      "edit(two);const alias=edit;[one].forEach(alias);",
      "edit(two);export const apply=edit;",
      "edit(two);const apply=edit;export {apply};",
      "edit(two);const holder={edit};holder.edit(one);",
      "edit(two);edit.call(null,one);",
      "edit(two);Reflect.apply(edit,null,[one]);",
      "edit(two);[one].forEach(edit);",
      "edit(process.env.KEY ? one : two);",
    ]) {
      expect(checkChoiceCapture(setup + use), use).toContain(
        "PH-DM-INDEX-REFERENCE",
      );
    }
  });

  it.each([
    "const keys={one:{},two:{}};keys.two=keys.one;const w=new Map;w.set(keys.one,box);w.get(keys.two).choice=replace;",
    "const keys={one:{},two:{}};[keys.two]=[keys.one];const w=new Map;w.set(keys.one,box);w.get(keys.two).choice=replace;",
    "const keys={one:{},two:{}};const other=keys;other.two=keys.one;const w=new Map;w.set(keys.one,box);w.get(keys.two).choice=replace;",
    "const keys={local:{one:{},two:{}}};const other=keys.local;other.two=keys.local.one;const w=new Map;w.set(keys.local.one,box);w.get(keys.local.two).choice=replace;",
    "const keys={one:{},two:{}};const {one}=keys;const w=new Map([[one,box]]);w.get(keys.one).choice=replace;",
    "const keys={one:{},two:{}};const w=new Map([[keys.one,box]]);w.get(keys.one).choice=replace;",
    "const keys={one:{id:'x'},two:{id:'y'}};const other=keys.two;other.id='x';const w=new Map([[keys.one.id,box]]);w.get(keys.two.id).choice=replace;",
    "const key={};const w=new Map;w.set(Object.freeze(key),box);w.get(Object.freeze(key)).choice=replace;",
    "const shared={};const Object={freeze:()=>shared};const w=new Map;w.set(Object.freeze({}),box);w.get(Object.freeze({})).choice=replace;",
    "const Symbol=()=>0;const w=new Map;w.set(Symbol(),box);w.get(Symbol()).choice=replace;",
    "const w=new Map;w.set(Symbol.for('k'),box);w.get(Symbol.for('k')).choice=replace;",
    "class First{} class Second{} Second=First;const w=new Map;w.set(First,box);w.get(Second).choice=replace;",
    "class First{} class Second{} [Second]=[First];const w=new Map;w.set(First,box);w.get(Second).choice=replace;",
    "class First{} class Second{} const w=new Map;function useOther(){Second=First}useOther();w.set(First,box);w.get(Second).choice=replace;",
    "class First{} const other=First;const w=new Map;w.set(First,box);w.get(other).choice=replace;",
    "const token=class {};const shared=()=>token;@shared class First{} @shared class Second{} const w=new Map;w.set(First,box);w.get(Second).choice=replace;",
    "const one={},two=one,w=new Map;w.set(one,box);w.get(two).choice=replace;",
    "const one={},two={},w=new Map;w.set(one,box);w.get(process.env.K?one:two).choice=replace;",
    "const one={},two={},w=new Map;w.set(one,box);w.get(one).choice=replace;",
    "const one={},two={},w=new Map;w.set(one,box);function edit(k){ w.get(k).choice=replace } edit(one);",
    "const one={},two={},w=new Map;w.set(String(one),box);w.get(String(two)).choice=replace;",
    "const one={},two={},w={}; w[one]=box;w[two].choice=replace;",
    "const one={},two={}; const w=Object.fromEntries([[one,box]]);w[two].choice=replace;",
    "const one={},two={},w=new Map;w.set(`key-${one}`,box);w.get(`key-${two}`).choice=replace;",
    "const value={};class Key {constructor(){return value}}const w=new Map;w.set(new Key(),box);w.get(new Key()).choice=replace;",
    "const w=new Map;w.set(-0,box);w.get(0).choice=replace;",
    "const a={},b={},pair=[a,box];pair[0]=b;const w=new Map([pair]);w.get(b).choice=replace;",
    "const a={},b={},entries=[[a,box]];entries[0][0]=b;const w=new Map(entries);w.get(b).choice=replace;",
    "const a={},b={},pairs=[[a,{}]];pairs.push([b,box]);const w=new Map(pairs);w.get(b).choice=replace;",
    "const a={},b={},pairs=[[a,{}]];pairs[0]=[b,box];const w=new Map(pairs);w.get(b).choice=replace;",
    "const a={},p=[a,box],w=new Map;w.set(...p);w.get(a).choice=replace;",
    "const a={},p=[box],w=new Map;w.set(a,...p);w.get(a).choice=replace;",
    "const a={},b={},w=new Map([[a,box]]);const other=new Map(w);other.get(a).choice=replace;",
    "const a={},b={},w=new Map;w.set(a,box);const other=new Map(w);other.get(a).choice=replace;",
    "const a={},b={},w=new Map;w.set(a,box);const pair=[b,a];const k=pair.at(1);w.get(k).choice=replace;",
    "const a={},w=new Map;w.set(a,box);w.get(Object.freeze(a)).choice=replace;",
    "const a={},w=new Map;w.set(a,box);for(const key of w.keys())w.get(key).choice=replace;",
  ])("keeps shared, unknown and coerced keys conservative for %s", (setup) => {
    expect(checkChoiceCapture(setup)).toContain("PH-DM-INDEX-REFERENCE");
  });
  it.each([
    "w.get.call(w,key)",
    "w.get.apply(w,[key])",
    "Map.prototype.get.call(w,key)",
    "Reflect.apply(w.get,w,[key])",
    "w.get.bind(w,key)()",
    "const {get}=w;get.call(w,key)",
    "const get=Map.prototype.get.bind(w);get(key)",
    "const other=new Map();other.get.call(w,key)",
    "new Map(Array.from(w,([k,v])=>[k,v])).get(key)",
    "new Map(Array.from(w,pair=>pair)).get(key)",
    "new Map(w[Symbol.iterator]()).get(key)",
  ])("tracks the selected Map entry through %s", (read) => {
    const setup =
      "const left={}, right={}, w=new Map([[left,box],[right,{}]]);";
    const check = (key: string) =>
      checkChoiceCapture(
        setup + "const key=" + key + ";" + read + ".choice=replace;",
      );
    expect(check("left")).toContain("PH-DM-INDEX-REFERENCE");
    expect(check("right")).toEqual([]);
  });

  it.each([
    "w.set.call(w,key,box)",
    "Map.prototype.set.apply(w,[key,box])",
    "Reflect.apply(w.set,w,[key,box])",
    "w.set.bind(w,key)(box)",
    "w.set.bind(w).bind(null,key,box)()",
    "const {set}=w;set.call(w,key,box)",
  ])("retains the receiver and key of %s", (insert) => {
    const setup = "const key={}, other={}, w=new Map([[other,{}]]);";
    expect(
      checkChoiceCapture(setup + insert + ";w.get(key).choice=replace;"),
    ).toContain("PH-DM-INDEX-REFERENCE");
    expect(
      checkChoiceCapture(setup + insert + ";w.get(other).choice=replace;"),
    ).toEqual([]);
  });

  it.each([
    "w[Symbol.iterator]().next().value[1]",
    "w.values().toArray()[0]",
    "w.entries().toArray().at(0)[1]",
    "Array.from(w,([k,v])=>v)[0]",
    "new Map(Array.from(w,([k,v])=>['changed',v])).get('changed')",
    "const args=['x',box];w.set.apply(w,args);w.get('x')",
    "Map.prototype.values.call(w).next().value",
  ])("follows captured values in %s", (read) => {
    expect(
      checkChoiceCapture(
        "const w=new Map([['a',box]]);" + read + ".choice=replace;",
      ),
    ).toContain("PH-DM-INDEX-REFERENCE");
  });

  it.each([
    "const id=x=>x;w.get(id(KEY)).choice=replace;",
    "function id(x){return x}w.get(id(id(KEY))).choice=replace;",
    "const id=([x])=>x;w.get(id([KEY])).choice=replace;",
    "function edit([x]){w.get(x).choice=replace}edit([KEY]);",
    "function edit([,x]){w.get(x).choice=replace}edit([one,KEY]);",
    "function edit({x}){w.get(x).choice=replace}const x=KEY;edit({x});",
    "function edit(x=KEY){w.get(x).choice=replace}edit();",
    "function edit(x=one){w.get(x).choice=replace}edit(KEY);",
    "const edit=x=>{w.get(x).choice=replace};[KEY].forEach(edit);",
    "[KEY].forEach(x=>{w.get(x).choice=replace});",
    "for(const x of [KEY]) w.get(x).choice=replace;",
    "new Map(Object.entries({one:box,two:{}})).get('KEY').choice=replace;",
  ])("separates immutable key arguments for %s", (edit) => {
    const load = (name: string) =>
      checkChoiceCapture(
        "const one={},two={},w=new Map([[one,box],[two,{}]]);" +
          edit.replaceAll("KEY", name),
      );
    expect(load("one")).toContain("PH-DM-INDEX-REFERENCE");
    expect(load("two")).toEqual([]);
  });
  it.each([
    "function id(x){x=one;return x}w.get(id(two)).choice=replace;",
    "function id(x){return x}var id=x=>one;w.get(id(two)).choice=replace;",
    "function id(x,y=(x=one)){return x}w.get(id(two)).choice=replace;",
    "function edit(x=one){w.get(x).choice=replace}edit(...[]);",
    "function edit([x]){w.get(x).choice=replace}edit([...[one],two]);",
    "function edit([x]){w.get(x).choice=replace}const options=[two];options[0]=one;edit(options);",
    "function edit({x}){w.get(x).choice=replace}const x=two;edit({x,...{x:one}});",
    "function edit([x]){w.get(x).choice=replace}edit([one]);edit([two]);",
    "const edit=x=>{w.get(x).choice=replace};[two,one].forEach(edit);",
    "for(const x of [two,one]) w.get(x).choice=replace;",
    "const entries=Object.entries({one:{},two:{}});entries[1][1]=box;new Map(entries).get('two').choice=replace;",
    "const entries=Object.entries({a:{}});const [pair]=entries;pair[1]=box;new Map(entries).get('a').choice=replace;",
    "const entries=Object.entries({a:{}});entries[0]=['a',box];Object.fromEntries(entries).a.choice=replace;",
    "const entries=Object.entries({a:{}});entries.push(['b',box]);new Map(entries).get('b').choice=replace;",
    "const entries=Object.entries({a:{}});for (const e of entries) e[1]=box;Object.fromEntries(entries).a.choice=replace;",
    "const entries=Object.entries({a:{}});entries.forEach(e=>e[1]=box);new Map(entries).get('a').choice=replace;",
    "const a=Object.values({a:{}});a[0]=box;a[0].choice=replace;",
    "const a=Object.fromEntries([]);a.choice=box;a.choice.choice=replace;",
    "const a=Array.from([{}]);a.push(box);a[1].choice=replace;",
    "const a=[0].map(()=>({}));a[0]=box;a[0].choice=replace;",
    "const a=[{}].slice();a[0]=box;a[0].choice=replace;",
    "const a=Array.of({});a[0]=box;a[0].choice=replace;",
    "const a=Object.keys({foo:0});a[0]=box;a[0].choice=replace;",
  ])("keeps nonconstant key arguments conservative for %s", (edit) => {
    expect(
      checkChoiceCapture(
        "const one={},two={},w=new Map([[one,box],[two,{}]]);" + edit,
      ),
    ).toContain("PH-DM-INDEX-REFERENCE");
  });

  it.each([
    "const a=[]; a.push({},value); a.at(-1).choice=replace;",
    "const a=[]; a[1]=value; a.at(-1).choice=replace;",
    "const a=[value,{}]; a.pop(); a.at(-1).choice=replace;",
    "const a=[{},value]; const alias=a; alias.unshift({}); a.at(-1).choice=replace;",
    "const a=[]; a.push(value,{}); const at=Array.prototype.at.bind(a); at(-2).choice=replace;",
    "const a=Object.values({x:0}).slice(); a.push(value); a.at(-1).choice = replace;",
    "const a=[{}].filter(Boolean).map(r=>r); a.push(value); a.at(-1).choice = replace;",
    "const a=[[{}]].flat(); a.push(value); a.at(-1).choice = replace;",
    "const a=[{}].flatMap(x=>[x]); a[0]=value; a.find(()=>true).choice = replace;",
    "const a=Array(1);a.splice(0,1,value);a[0].choice = replace;",
    "const a='a b'.split(' ');a.unshift(value);a[0].choice = replace;",
    "const a=Object.getOwnPropertyNames({a:1});a[0]=value; const [q]=a;q.choice = replace;",
    "const a=Reflect.ownKeys({a:0});a[0]=value; a[0].choice = replace;",
    "const a=new Map([[1,{}]]).values().toArray();a[0]=value;a[0].choice=replace;",
    "const a=JSON.parse('[]');a.push(value); a.at(-1).choice = replace;",
    "const a=structuredClone({});a.x=value; Object.values(a)[0].choice = replace;",
    "const a=Object.groupBy([1],()=>'x');a.x=value;a.x.choice = replace;",
    "const a=Object.fromEntries([]);a.x=value;Object.values(a)[0].choice=replace;",
    "const a=(x=>x.slice())([{}]);a[0]=value;a[0].choice=replace;",
    "const a=Object.entries({a:{}}).map(([k,v])=>[k,v]);a.push(['a', value]); new Map(a).get('a').choice=replace;",
    "const a=Object.entries({a:{}}).filter(Boolean);a.push(['a',value]);Object.fromEntries(a).a.choice=replace;",
    "const a=[];function load(){return a;} load().push(value);a[0].choice=replace;",
    "const a=[];const holder = {read:()=>a}; holder.read().push(value); holder.read()[0].choice=replace;",
    "const a=[];const outside=Object.assign(a,{});outside.push(value);a[0].choice=replace;",
    "const a=[];const outside=a.reverse();outside.push(value);a[0].choice=replace;",
    "function make(x){const a=Array(1);a.push(x);return a}make(box); make(value).at(-1).choice=replace;",
    "function make(){return JSON.parse('[]')}const a=make(),b=make();a.push(box);b.push(value);b[0].choice=replace;",
    "const B=Array;B.call(null,{},value)[1].choice=replace;",
    "class B{} B=Array;B.call(null,{},value)[1].choice=replace;",
    "class B{} B=Array;const factory=B;factory({},value)[1].choice=replace;",
    "let B=Array;B.apply(null,[{},value]).at(1).choice=replace;",
    "const {B}={B:Array};Reflect.apply(B,null,[{},value])[1].choice=replace;",
    "const B=Array.bind(null,{});B(value)[1].choice=replace;",
    "const {B}={B:Array};B.of.call(null,{},value)[1].choice=replace;",
    "const args=[{},value];Array.of.apply(Array,args)[1].choice=replace;",
    "Array.from.bind(Array,[value])()[0].choice=replace;",
    "Array.from.call(Array,[box],()=>value)[0].choice=replace;",
    "Reflect.apply(Array.from,null,[[value], v=>v])[0].choice=replace;",
    "const inputs=[[value]];Array.from.apply(null,inputs)[0].choice=replace;",
    "const inputs=[[{}]];inputs[0][0]=value;Array.from.apply(null,inputs)[0].choice=replace;",
    "const inputs=[[value]];Array.from(...inputs)[0].choice=replace;",
    "const a=[];Array.prototype.push.call(a,value);a[0].choice=replace;",
    "const a=[{}];a.fill.apply(a,[value]);a[0].choice=replace;",
    "const a=[];Reflect.apply(a.unshift,a,[value]);a[0].choice=replace;",
    "const a=[];a.splice.bind(a,0,0)(value);a[0].choice=replace;",
    "const a=[];const args=[value];a.push.apply(a,args);a[0].choice=replace;",
    "const a=[];a.splice(...[0,0,value]);a[0].choice=replace;",
    "const a=[];a.push(value);Array.prototype.at.call(a,0).choice=replace;",
    "const a=[{},value];Reflect.apply(a.at,a,[1]).choice=replace;",
    "const a=[box,value];Array.prototype.at.call(a,1).choice=replace;",
  ])("follows writes to a call result and its aliases in %s", (body) => {
    const check = (value: string) =>
      checkChoiceCapture("(()=>{const value=" + value + ";" + body + "})();");
    expect(check("box")).toContain("PH-DM-INDEX-REFERENCE");
    expect(check("{}")).toEqual([]);
  });

  it.each([
    "function B(){}var B=function(x){this.o=x};new B(value).o.choice=replace;",
    "function B(){}var B=function(x){this.o=x};Reflect.construct(B,[value]).o.choice=replace;",
    "function B(){}var B=function(){return value};new (B.bind(null))().choice=replace;",
    "class B{} B=class{o=value};class C extends B{} new C().o.choice=replace;",
    "class B{} B=Map;class C extends B{constructor(x){super(x)}}new C([[1,value]]).get(1).choice=replace;",
    "function B(){} B=Map;const m=new B;m.set(1,value);m.get(1).choice=replace;",
    "class B{} B=WeakMap;const k={},m=new B;m.set(k,value);m.get(k).choice=replace;",
    "class B{} B=Array;const m=new B;m.push(value);m[0].choice=replace;",
    "class B{} B=Set;const s=new B;s.add(value);s.forEach((_,k)=>k.choice=replace);",
    "class B{} B=Map;new B([[value,1]]).forEach((_,k)=>k.choice=replace);",
    "class B{} B=Map;const m=new B([[1,value]]);Array.from(m.values())[0].choice=replace;",
    "class B{} B=Map;const m=new B([[1,value]]);[...m.entries()][0][1].choice=replace;",
    "let B;B=Map;class C extends B{}new C([[1,value]]).get(1).choice=replace;",
    "let B=class{};B=Map;class C extends B{constructor(x){super([[1,x]])}}new C(value).get(1).choice=replace;",
    "const {B}={B:Map};class C extends B{}new C([[1,value]]).get(1).choice=replace;",
    "class B{}B=class{#o;constructor(x){this.#o=x}get o(){return this.#o}};new B(value).o.choice=replace;",
    "const B=(x=>x)(class{#o;constructor(x){this.#o=x}get o(){return this.#o}});new B(box);new B(value).o.choice=replace;",
    "const {B}={B:class{#o;constructor(x){this.#o=x}get o(){return this.#o}}};new B(value).o.choice=replace;",
    "const make=()=>class{#o;constructor(x){this.#o=x}get o(){return this.#o}};const B=make();new B(value).o.choice=replace;",
    "function B(){}var B=Array;B.of(value)[0].choice=replace;",
    "let B;B=Array;B.from([value])[0].choice=replace;",
    "const {B}={B:Array};B.from([value],x=>x)[0].choice=replace;",
    "const B=(x=>x)(Array);B.of({},value)[1].choice=replace;",
    "class B extends Array{}B.of(value)[0].choice=replace;",
    "class B extends Array{}B.from([value])[0].choice=replace;",
    "const a=Array(value);a[0].choice=replace;",
    "let B;B=Array;B(value)[0].choice=replace;",
    "const a=Array(box,value);a[1].choice=replace;",
    "const {A}={A:Array};const a=A.of(box,...[value]);a[1].choice=replace;",
    "const {A}={A:{of:()=>[value]}};A.of(box)[0].choice=replace;",
    "const B=(x=>x)({from:()=>[value]});B.from([box])[0].choice=replace;",
  ])("follows the possible constructor bindings in %s", (body) => {
    // Keep the function and its var redeclaration in one function scope.
    const check = (input: string) =>
      checkChoiceCapture("(()=>{const value=" + input + ";" + body + "})();");
    expect(check("box")).toContain("PH-DM-INDEX-REFERENCE");
    expect(check("{}")).toEqual([]);
  });

  it.each([
    "function b(){}var b=a;w.get(b)",
    "function b(){}w.get(b);var b=a;w.get(b)",
    "function b(){}var {b}={b:a};w.get(b)",
    "var b=a;function b(){}w.get(b)",
    "function b(){return {}}var b=()=>box;b()",
    "function b(){return {}}var b=()=>box;b.call(null)",
    "function b(){return {}}var b=()=>box;b.apply(null,[])",
    "function b(){return {}}var b=()=>box;Reflect.apply(b,null,[])",
    "function b(){return {}}var b=x=>x;b.bind(null,box)()",
    "function b(){return {}}var b=x=>x;b.apply(null,[box])",
    "function b(){return {}}var b=()=>box;[0].map(b)[0]",
    "function b(){return {}}var b=()=>box;const get=b;get.call(null)",
    "function b(){return {}}var b=()=>box;const methods={b};methods.b()",
    "function b(){return {}}var b=()=>box;[b][0]()",
    "function b(){return {}}var b=()=>box;function invoke(fn){return fn()}invoke(b)",
  ])(
    "follows a var initializer on a hoisted function binding in %s",
    (read) => {
      expect(
        checkChoiceCapture(
          "(()=>{function a(){}const w=new Map([[a,box]]);" +
            read +
            ".choice=replace;})();",
        ),
      ).toContain("PH-DM-INDEX-REFERENCE");
    },
  );

  it.each([
    ["Map", "super(x)", "this.get(key)", "[[a,box],[b,{}]]"],
    ["WeakMap", "super(x)", "this.get(key)", "[[a,box],[b,{}]]"],
    ["Map", "super([[a,x],[b,{}]])", "this.get(key)", "box"],
    ["Map", "super(x)", "super.get(key)", "[[a,box],[b,{}]]"],
    ["Map", "super(x)", "this.get(key)", "new Map([[a,box],[b,{}]])"],
    ["Array", "super(x,{})", "this[index]", "box"],
    ["Array", "super(...x)", "this[index]", "[box,{}]"],
  ])(
    "traces the %s initializer through %s and %s",
    (base, init, read, input) => {
      function check(value: string) {
        const use =
          base === "Array" ? (value === "a" ? "this[0]" : "this[1]") : read;
        return checkChoiceCapture(`
        const a={}, b={}, key=${value};
        class Registry extends ${base} {
          constructor(x) { ${init}; ${use}.choice=replace; }
        }
        new Registry(${input});`);
      }
      expect(check("a")).toContain("PH-DM-INDEX-REFERENCE");
      expect(check("b")).toEqual([]);
    },
  );
  it.each([
    "class R extends Map {constructor(x){super(x)}}new R([[a,box]]).get(a)",
    "class R extends Map {constructor(x){super([[a,x]])}}class T extends R {constructor(){super(box)}}new T().get(a)",
    "class R extends Set {constructor(x){super(x)}}new R([box]).values().next().value",
    "class R extends Array {constructor(x){super(x)}}new R(box).at(0)",
    "class R extends Map {constructor(x){super(x)}}Reflect.construct(R,[[[a,box]]]).get(a)",
    "class R extends Map {constructor(x){super(x)}}const w=new R([]);w.set(a,box);w.get(a)",
  ])("preserves the source of a constructed collection in %s", (read) => {
    expect(
      checkChoiceCapture("const a={};" + read + ".choice=replace;"),
    ).toContain("PH-DM-INDEX-REFERENCE");
  });

  it.each([
    "w.set(...[a,{}],box); w.get(a)",
    "w.set(...[a],...[{}],box); w.get(a)",
    "w.set(...[a,{}],...rest); w.get(a)",
    "w.set.apply(w,[a,{},box]); w.get(a)",
    "const v=new Map([[a,box],[b,{}]]);new Map([...v]).get(b)",
  ])("ignores unused arguments and unrelated copied entries in %s", (read) => {
    expect(
      checkChoiceCapture(
        "const a={},b={},w=new Map, rest=[box];" + read + ".choice=replace;",
      ),
    ).toEqual([]);
  });

  it.each([
    "w.set(...[a],...[box])",
    "w.set(...[],...[a,box])",
    "const v = [];w.set(...v,a,box)",
    "const v = [a];w.set(...v,...[box])",
    "const v=[box];w.set.apply(w,[a,...v])",
    "w.set.bind(w,a).apply(null,[box])",
  ])("traces Map arguments across spread boundaries in %s", (insert) => {
    expect(
      checkChoiceCapture(
        "const a={},w=new Map;" + insert + ";w.get(a).choice=replace;",
      ),
    ).toContain("PH-DM-INDEX-REFERENCE");
  });

  it.each([
    ["a different entry", "k", "other", []],
    ["the captured entry", "k", "main", ["PH-DM-INDEX-REFERENCE"]],
    ["a changed key", '"other"', "other", ["PH-DM-INDEX-REFERENCE"]],
  ])("checks a Map reduced from pairs for %s", (_, key, read, expected) => {
    expect(
      checkChoiceCapture(`
      const kits=[["other",{}],["main",box]].reduce((m,[k,v])=>m.set(${key},v),new Map());
      kits.get("${read}").choice=replace;
    `),
    ).toEqual(expected);
  });

  it.each([
    [
      "a type test on a reference",
      "if(typeof doc.state.global.title === 'string')return {}",
    ],
    [
      "a data dependent guard",
      "if(doc.state.global.title && typeof doc === 'object')return {}",
    ],
    ["a negated document reference", "if(!doc.state.global.title)return {}"],
    [
      "a reference compared with undefined",
      "if(doc.header.name===undefined)return {}",
    ],
    ["a loose null check on a reference", "if(doc.header.name!=null)return {}"],
    [
      "a default selected by a reference",
      "index(doc.header.name??doc.state.global.title)",
    ],
    ["a dynamic nullish fallback", "index(process.env.FIELD??doc.header.name)"],
    [
      "a dynamically supplied key with a default",
      "const by=(k=doc.state.global.title)=>index(k);by(process.env.PH_UNSET_INDEX_KEY)",
    ],
    [
      "a branch on a reference after a fixed tuple selection",
      "const k=[doc.header.name];if(k.length===1 && k[0])return {}",
    ],
    ["a runtime condition", "if(process.env.MODE)return {}"],
    [
      "an unresolved helper argument",
      "const run=(v,fn)=>{if(fn)fn(v)};run({},process.env.HOOK)",
    ],
    [
      "an unresolved argument with a default",
      "const run=(v='fixed')=>{if(v==='fixed')return {}};run(process.env.MODE)",
    ],
    [
      "an unresolved property with a default",
      "const run=({v='fixed'})=>{if(v==='fixed')return {}};run({v:process.env.MODE})",
    ],
    ["unbounded values", "for(const v of Object.values(process.env))void v"],
    [
      "the selected branch of a helper",
      "const f=(x)=>{if(x)return doc.state.global.title ? {} : {}}; f({})",
    ],
  ])("rejects %s in a static helper", async (_, body) => {
    const { report } = await loadFixture("control", {
      files: indexedTask(
        `({doc,index})=>{${body};return {byTitle:index(doc.state.global.title)}}`,
      ),
    });
    expect(report.diagnostics).toContainEqual(
      expect.objectContaining({ code: "PH-DM-INDEX-REFERENCE" }),
    );
  });

  it.each(["f(o)", "f({})"])(
    "rejects a recursive helper without structural descent through %s",
    async (call) => {
      const { report } = await loadFixture("control", {
        files: indexedTask(
          `({doc,index})=>{const f=o=>${call};f({});return {byTitle:index(doc.state.global.title)}}`,
        ),
      });
      expect(report.diagnostics).toContainEqual(
        expect.objectContaining({ code: "PH-DM-INDEX-CYCLE" }),
      );
    },
  );

  it.each([
    ["an omitted argument", "(v='title')", "by()"],
    ["the undefined value", "(v='title')", "by(undefined)"],
    ["an absent property", "({v='title'})", "by({})"],
  ])("resolves a default for %s", async (_, params, invocation) => {
    const { report } = await loadFixture("control", {
      files: indexedTask(`({doc,index})=>{
        const by=${params}=>{ if(v==='title')return index(doc.state.global.title);return index(doc.header.name) };
        return {byTitle:${invocation}};
      }`),
    });
    expect(report.diagnostics).toEqual([]);
    expect(report.status).toBe("ok");
  });

  it.each([
    [
      "a negated flag",
      "const by=(v,flag)=>!flag?index(v):index(doc.header.name);return{byTitle:by(doc.state.global.title)}",
    ],
    [
      "a nullish limit",
      "const by=(v,limit)=>index(v).limits({maxPageSize:limit??10});return {byTitle:by(doc.state.global.title)}",
    ],
    [
      "a null guard",
      "const by=(v,flag)=>flag!=null?index(doc.header.name):index(v);return{byTitle:by(doc.state.global.title,null)}",
    ],
    [
      "a rest tuple length",
      "const by=(...keys)=>keys.length===1?index(keys[0]):index(keys);return{byTitle:by(doc.state.global.title)}",
    ],
    [
      "a static callback",
      "const output={};[doc.state.global.title].forEach(v=>{output.byTitle=index(v)});return output",
    ],
  ])("resolves %s without reading document data", async (_, body) => {
    const { report, project } = await loadFixture("control", {
      files: indexedTask(`({doc,index})=>{${body}}`),
    });
    expect(report.diagnostics).toEqual([]);
    expect(project.indexDeclarations?.plans.map((p) => p.plan.name)).toEqual([
      "byTitle",
    ]);
  });

  it("expands a fixed tuple spread and keeps the resulting index positions", () => {
    const files = indexedTask(`({doc,index}) => {
      const first = ["byTitle","byOpen"];
      const all = ["unused", ...first, "last"];
      return { [all[1]]:index(doc.state.global.title), [all[2]]:index(doc.state.global.open) };
    }`);
    const result = inspectIndexSources(files);
    expect(result.diagnostics).toEqual([]);
    expect(result.models[0].names).toEqual(["byTitle", "byOpen"]);
  });

  it("counts expanded entries including trailing items and empty spreads", () => {
    const check = (last: string) =>
      inspectIndexSources(
        indexedTask(`({doc,index}) => {
          const names = ${JSON.stringify(Array.from({ length: 256 }, (_, i) => "by" + i))};
          const slots = [...names, ${last}];
          return { [slots[255]]: index(doc.state.global.title) };
        }`),
      );
    const full = check("...[]");
    expect(full.diagnostics).toEqual([]);
    expect(full.models[0].names).toEqual(["by255"]);
    expect(check('"extra"').diagnostics).toContainEqual(
      expect.objectContaining({ code: "PH-DM-INDEX-REFERENCE" }),
    );
  });

  it("checks enum tuple spreads without accepting mutable or dynamic sources", () => {
    const check = (declaration: string) =>
      checkChoiceCapture(
        declaration,
        "((name) => ph.enum(name, {values:[...levels]}))",
      );
    expect(check('const levels=["higher","low"];')).toEqual([]);
    for (const source of [
      'const levels=["higher","low"]; levels.reverse();',
      "const levels=getLevels();",
      'const levels={0:"higher", 1:"low", length:2};',
    ])
      expect(check(source)).toContain("PH-DM-INDEX-REFERENCE");
  });

  it("follows fixed tuple iteration and refuses dynamic names and spreads", async () => {
    const { report, project } = await loadFixture("control", {
      files: indexedTask(`({doc,index})=>{
      const aliases=[["byOpen",doc.state.global.open],["byTitle",doc.state.global.title]];
      const plans={};
      for(const [name,field] of aliases)plans[name]=index(field);
      return plans;
    }`),
    });
    expect(report.diagnostics).toEqual([]);
    expect(project.indexDeclarations?.plans.map((p) => p.plan.name)).toEqual([
      "byOpen",
      "byTitle",
    ]);
    for (const callback of [
      "({doc,index})=>({[process.env.KEY??'byTitle']:index(doc.state.global.title)})",
      "({doc,index})=>({...JSON.parse('{}'),byTitle:index(doc.state.global.title)})",
      "({doc,index})=>({byTitle:index(getters[process.env.KEY??'title'](doc))})",
    ]) {
      const files = indexedTask(callback);
      files[declaration] =
        "const getters={title:doc=>doc.state.global.title};\n" +
        files[declaration];
      const invalid = await loadFixture("control", { files });
      expect(
        invalid.report.diagnostics
          .filter((d) => d.severity === "error")
          .map((d) => d.code),
      ).toEqual(["PH-DM-INDEX-REFERENCE"]);
    }
  });

  it.each([
    ["a shared method", "...options"],
    ["an unresolved spread", "...load()"],
    ["a possible override", "query:fixed, ...load()"],
  ])("checks the effective query through %s", async (_, options) => {
    const { report } = await loadFixture("control", {
      files: indexedTask("()=>({})", {
        "indexes/index.ts": `import {defineIndex,ph} from "document-model";
          import {TaskV2} from "../document-models/task/index.js";
          const fixed=({db})=>db.selectFrom("task").select("task.title");
          const options={query({db,params}) {
            const rows=db.selectFrom("task");
            return params.open ? rows.where("task.open","=",params.open).select("task.title") : rows.select("task.title");
          }};
          function load() { return process.env.MODE ? options : {query:fixed}; }
          throw new Error("do not import an unchecked query");
          export const byTitle=defineIndex({name:"byTitle",sources:{task:TaskV2},
            parameters:{open:ph.Boolean({required:true})},${options},key:["title"]});`,
      }),
    });
    expect(report.diagnostics).toEqual([
      expect.objectContaining({
        code: "PH-DM-INDEX-REFERENCE",
        path: ["indexes", "byTitle", "query"],
      }),
    ]);
  });

  it("checks the last query method in a static spread", async () => {
    const { report } = await loadFixture("control", {
      files: indexedTask("()=>({})", {
        "indexes/index.ts": `import {defineIndex} from "document-model";
          import {TaskV2} from "../document-models/task/index.js";
          const earlier={query:({db})=>db ? null : undefined};
          const method="query";
          const options={[method]({db}) {return db.selectFrom("task").select("task.title");}};
          export const byTitle=defineIndex({name:"byTitle",sources:{task:TaskV2},
            ...earlier,...options,key:["title"]});`,
      }),
    });
    expect(report.diagnostics).toEqual([]);
    expect(report.status).toBe("ok");
  });

  it("rejects JavaScript branches in a package projection before importing its entry", async () => {
    const { report } = await loadFixture("control", {
      files: indexedTask("()=>({})", {
        "indexes/index.ts": `import {defineIndex,from} from "document-model";
        import {TaskV2} from "../document-models/task/index.js";
        throw new Error("do not materialize the invalid projection");
        export const byTitle=defineIndex({name:"byTitle",
          sources:{task:from(TaskV2,({doc})=>({key:doc.state.global.open?doc.header.name:doc.state.global.title}))},
          query:({db})=>db.selectFrom("task").select("task.key"),key:["key"]});`,
      }),
    });
    expect(report.diagnostics.map((d) => d.code)).toEqual([
      "PH-DM-INDEX-REFERENCE",
    ]);
    expect(report.diagnostics[0].definition).toMatchObject({
      kind: "package",
      key: "ph-fixture-control",
    });
  });

  it.each([
    ["a shared projection", "from(TaskV2, choose)"],
    ["a spread version map", "from([TaskV2], { ...versions })"],
  ])("checks %s before loading the authored module", async (_, relation) => {
    const { report } = await loadFixture("control", {
      files: indexedTask("()=>({})", {
        "indexes/relation.ts": `import {from} from "document-model";
          import {TaskV2} from "../document-models/task/index.js";
          const choose = ({doc}) => ({label:doc.state.global.open ? doc.header.name : doc.state.global.title});
          const versions = { 2: choose };
          export const task = ${relation};`,
        "indexes/index.ts": `import {defineIndex} from "document-model";
          import {task} from "./relation.js";
          throw new Error("do not import the invalid projection");
          const sources = {task};
          export const byLabel = defineIndex({name:"byLabel",sources,
            query:({db})=>db.selectFrom("task").select("task.label"),key:["label"]});`,
      }),
    });
    expect(report.diagnostics).toEqual([
      expect.objectContaining({
        code: "PH-DM-INDEX-REFERENCE",
        source: { specifier: "./indexes/relation.ts", exportPath: ["task"] },
        path: ["indexes", "byLabel", "sources", "label"],
      }),
    ]);
  });

  it("accepts a reusable projection with a static source map", async () => {
    const { report } = await loadFixture("control", {
      files: indexedTask("()=>({})", {
        "indexes/relation.ts": `import {from} from "document-model";
          import {TaskV2} from "../document-models/task/index.js";
          const versions = { 2: ({doc}) => ({label: doc.state.global.title}) };
          export const task=from([TaskV2], {...versions});`,
        "indexes/index.ts": `import {defineIndex} from "document-model";
          import {task} from "./relation.js";
          const sources = {task};
          export const byLabel = defineIndex({name:"byLabel",sources,
            query:({db})=>db.selectFrom("task").select("task.label"),key:["label"]});`,
      }),
    });
    expect(report.diagnostics).toEqual([]);
    expect(report.status).toBe("ok");
  });

  it.each([
    ["a default parameter", "(field = choice) => index(field)", "by()"],
    ["a binding default", "({field = choice}) => index(field)", "by({})"],
  ])("checks reference use inside %s", async (_, helper, call) => {
    const choice =
      "doc.state.global.open ? doc.header.name : doc.state.global.title";
    const { report } = await loadFixture("control", {
      files: indexedTask(`({doc,index})=>{
        const by = ${helper.replace("choice", choice)};
        return {byLabel:${call}};
      }`),
    });
    expect(report.diagnostics).toEqual([
      expect.objectContaining({
        code: "PH-DM-INDEX-REFERENCE",
        received: choice,
        path: ["version", "indexes", "byLabel"],
      }),
    ]);
  });

  it("relocates a misspelled field to its exact tuple position", async () => {
    const { report } = await loadFixture("control", {
      files: indexedTask(`({doc,index})=>({
      byItem:index.each(doc.state.global.todos,todo=>({id:todo.id,key:[todo.completed,todo.titel]}))
    })`),
    });
    expect(report.status).toBe("invalid");
    expect(report.diagnostics).toContainEqual(
      expect.objectContaining({
        code: "PH-DM-INDEX-PATH",
        source: { specifier: `./${declaration}`, exportPath: ["taskV2"] },
        path: ["version", "indexes", "byItem", "key", 1],
        received: "titel",
      }),
    );
    const issue = report.diagnostics.find((d) => d.code === "PH-DM-INDEX-PATH");
    expect(issue?.expected).toBe("A scalar field of TaskItem");
    expect(issue?.repair).toBe(
      "Use title. The other fields are completed and id.",
    );
  });

  it.each([
    [
      "PH-DM-INDEX-NAME",
      "byOpen:index(doc.state.global.open), byOpen:index(doc.header.name)",
    ],
    ["PH-DM-INDEX-EXPRESSION", "byOpen:index(eb.val(false).$castTo())"],
    ["PH-DM-INDEX-EXPRESSION", "byOpen:index(eb.val(false).$notNull())"],
  ])("reports %s on a construct erased by JavaScript", async (code, body) => {
    const { report } = await loadFixture("control", {
      files: indexedTask(`({doc,index,eb})=>({${body}})`),
    });
    expect(report.diagnostics.map((d) => d.code)).toContain(code);
  });

  it("does not import an orphan, and follows import aliases without scanning examples", async () => {
    const { report } = await loadFixture("control", {
      files: {
        "indexes/missing.ts": `import {defineIndex as plan} from "document-model"; throw new Error("never run"); export const byName=plan({name:"byName"});`,
        "indexes/demo.test.ts": `import {defineIndex} from "document-model"; const bad=defineIndex({});`,
        "indexes/examples/ignore.js": `import {defineIndex} from "document-model"; const demo=defineIndex({});`,
        "indexes/generated/ignore.js": `import {defineIndex} from "document-model"; const generated=defineIndex({});`,
      },
    });
    expect(report.status).toBe("invalid");
    expect(report.diagnostics).toEqual([
      expect.objectContaining({
        code: "PH-DM-INDEX-EXPORT",
        source: { specifier: "./indexes/missing.ts", exportPath: ["byName"] },
      }),
    ]);
    expect(report.diagnostics[0].repair).toContain("./indexes/index.ts");
  });

  it("reports the shortest dependency cycle before a circular import can obscure it", async () => {
    const { report } = await loadFixture("control", {
      files: {
        "indexes/index.ts": `import {defineIndex as plan} from "document-model";
        export const a=plan({name:"a",sources:{b}});
        export const b=plan({name:"b",sources:{a}});
        export const c=plan({name:"c",sources:{d}});
        export const d=plan({name:"d",sources:{e}});
        export const e=plan({name:"e",sources:{c}});`,
      },
    });
    expect(report.status).toBe("invalid");
    expect(report.diagnostics).toEqual([
      expect.objectContaining({
        code: "PH-DM-INDEX-CYCLE",
      }),
    ]);
    expect(report.diagnostics[0].message).toContain("a → b → a");
  });

  it("finds orphan declarations made through a re-exported factory", async () => {
    const { report } = await loadFixture("control", {
      files: {
        "src/factory.ts": `export {defineIndex as createLookup} from "document-model";`,
        "indexes/extra.js": `import {createLookup as create} from "../src/factory.js";
        throw new Error("never import orphan declarations");
        export const byTitle=create({name:"byTitle"});`,
      },
    });
    expect(report.diagnostics).toEqual([
      expect.objectContaining({
        code: "PH-DM-INDEX-EXPORT",
        source: { specifier: "./indexes/extra.js", exportPath: ["byTitle"] },
      }),
    ]);
  });

  it("follows a named helper that accepts the model's index context", async () => {
    const files = indexedTask(
      "context=>{const {doc,index}=context; return {byOpen:index(doc.state.global.open),byTitle:byTitle(context)}}",
      {
        "document-models/task/v2/by-title.ts": `
          import type { ModelIndexContextOf } from "document-model";
          import type { task } from "../../../src/task-descriptor.js";
          type Context = ModelIndexContextOf<typeof task>;
          export function byTitle({doc,index}:Context) {
            return index(doc.state.global.title);
          }`,
      },
    );
    files[declaration] =
      `import {byTitle} from "./by-title.js";\n${files[declaration]}`;
    const { report } = await loadFixture("control", { files });
    expect(report.diagnostics).toEqual([]);
    expect(report.status).toBe("ok");
  });

  it("reports the changed registry instead of suggesting a package export", async () => {
    const files = indexedTask(
      "({doc,index})=>({byOpen:index(doc.state.global.open),[names.title]:index(doc.state.global.title)})",
      { "src/names.ts": 'export const names={title:"byTitle"};' },
    );
    files[declaration] =
      'import {names} from "../../../src/names.js"; names.title="byOther";\n' +
      files[declaration];
    const { report } = await loadFixture("control", { files });
    expect(report.status).toBe("invalid");
    expect(report.diagnostics.map((issue) => issue.code)).toEqual([
      "PH-DM-INDEX-REFERENCE",
    ]);
    expect(report.diagnostics[0]).toMatchObject({
      definition: { kind: "document-model", key: "example/task", version: 2 },
      path: ["version", "indexes"],
    });
    expect(report.diagnostics[0].message).toContain("Check the write");
  });

  it("directs an untraceable model plan to its authored version", async () => {
    const files = indexedTask(
      "({doc,index})=>({byTitle:index(doc.state.global.title)})",
    );
    files[declaration] = files[declaration].replace(
      "task.version(",
      'task["ver"+"sion"](',
    );
    const { report } = await loadFixture("control", { files });
    expect(report.diagnostics).toEqual([
      expect.objectContaining({
        code: "PH-DM-INDEX-EXPORT",
        definition: { kind: "document-model", key: "example/task", version: 2 },
        path: ["version", "indexes", "byTitle"],
      }),
    ]);
    expect(report.diagnostics[0].repair).toContain("version");
    expect(report.diagnostics[0].repair).not.toContain("./indexes");
  });

  it("rejects a model entry that drops an authored index map", async () => {
    const files = indexedTask(
      "({doc,index})=>({byTitle:index(doc.state.global.title)})",
    );
    const key = "document-models/task/index.ts";
    files[key] = files[key].replace(
      "= materialize(taskV2);",
      "= {...materialize(taskV2),indexes:{}};",
    );
    const { report } = await loadFixture("control", { files });
    expect(report.diagnostics).toEqual([
      expect.objectContaining({
        code: "PH-DM-INDEX-EXPORT",
        source: { specifier: `./${declaration}`, exportPath: ["taskV2"] },
        path: ["version", "indexes", "byTitle"],
      }),
    ]);
  });
});
