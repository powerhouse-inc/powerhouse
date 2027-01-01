import { describe, expect, it } from "vitest";
import {
  checkChoiceCapture,
  declaration,
  indexedTask,
  inspectIndexSources,
} from "./indexed-task.js";

function checkNames(
  setup: string,
  name: string,
  extras: Record<string, string> = {},
) {
  const { [declaration]: body, ...files } = indexedTask(
    `({doc,index})=>({[${name}]:index(doc.state.global.title)})`,
    extras,
  );
  return inspectIndexSources({
    ...files,
    [declaration.replace(/\.js$/, ".ts")]: setup + "\n" + body,
  });
}

describe("constant keys used to write captured index inputs", () => {
  it.each([
    "function edit(k){ROW.choice=replace} edit(KEY);",
    "function edit(k=KEY){ROW.choice=replace}edit(undefined);",
    "function edit(k=KEY){ROW.choice=replace}edit(void 0);",
    "function edit(k=KEY){ROW.choice=replace}edit(...[]);",
    "function edit(k=KEY){ROW.choice=replace}edit(...[,]);",
    "function edit({k=KEY}={}){ROW.choice=replace}edit();",
    "function edit({k}={k:KEY}){ROW.choice=replace}edit();",
    "function edit({k=KEY}){ROW.choice=replace}edit({k:void 0});",
    "function edit(k){ROW.choice=replace}edit.call(null,KEY);",
    "function edit(k){ROW.choice=replace}edit.apply(null,[KEY]);",
    "function edit(k){ROW.choice=replace}Reflect.apply(edit,null,[KEY]);",
    "function edit(k){ROW.choice=replace}edit.bind(null,KEY)();",
    "[KEY].forEach(k=>{ROW.choice=replace});",
    "[one].reduce(k=>{ROW.choice=replace},KEY);",
    "[KEY].reduce((_,k)=>{ROW.choice=replace},one);",
    "const edit=k=>{ROW.choice=replace};[one].reduceRight(edit,KEY);",
    "function edit(_,k){ROW.choice=replace}[KEY].reduceRight(edit,one);",
    "for(const [k] of [[KEY]])ROW.choice=replace;",
    "for(const {k} of [{k:KEY}])ROW.choice=replace;",
    "for(const k of new Set([KEY]))ROW.choice=replace;",
    "for(const k of Object.values({selection:KEY}))ROW.choice=replace;",
    "const k=(one,KEY);ROW.choice=replace;",
    "const k=undefined??KEY;ROW.choice=replace;",
    "const k=[one,KEY][1];ROW.choice=replace;",
    "const k=''+KEY;ROW.choice=replace;",
    "const k=String(KEY);ROW.choice=replace;",
  ])("selects the caller's actual key in %s", (body) => {
    for (const [container, row] of [
      ["{one:box,two:{}}", "r[k]"],
      ["new Map([[one,box],[two,{}]])", "r.get(k)"],
    ]) {
      const check = (key: string) =>
        checkChoiceCapture(
          "const one='one',two='two',r=" +
            container +
            ";" +
            body.replaceAll("KEY", key).replace("ROW", row),
        );
      expect(check("one"), row).toContain("PH-DM-INDEX-REFERENCE");
      expect(check("two"), row).toEqual([]);
    }
  });

  it.each([
    "const w=Object.fromEntries(new Map([[one,box],[two,{}]])); w[KEY]",
    "const w=new Map([[one,box],[two,{}]].map(([key,value])=>[key,value])); w.get(KEY)",
    "const w=new Map([[one,box],[two,{}]].map(entry=>entry)); w.get(KEY)",
    "const w=Object.fromEntries([[one,box],[two,{}]].map(([key,value])=>[key,value])); w[KEY]",
  ])("preserves keys across an unchanged pair copy in %s", (body) => {
    const check = (key: string) =>
      checkChoiceCapture(
        "const one='one',two='two';" +
          body.replace("KEY", key) +
          ".choice=replace;",
      );
    expect(check("one")).toContain("PH-DM-INDEX-REFERENCE");
    expect(check("two")).toEqual([]);
  });

  it.each([
    "function edit(k=two){w[k].choice=replace}edit(two);edit(one);",
    "function edit(k=two){w[k].choice=replace}const a=[one];edit.apply(null,a);",
    "function edit({k=two}){w[k].choice=replace}edit({__proto__:{k:one}});",
    "function edit(k=two){w[k].choice=replace}const a=[one];edit(...a);",
    "function edit(k=two){w[k].choice=replace}function call(undefined){edit(undefined)} call(one);",
    "function edit(k=two){w[k].choice=replace}const next=edit.bind(null,one);edit(two);next();",
    "const edit=k=>{w[k].choice=replace};export const later=edit;edit(two);",
    "function edit(k){w[k].choice=replace}edit(two);[one].forEach(edit);",
    "function edit(k){w[k].choice=replace}edit(one);[one].reduce(edit,two);",
    "[two,one].reduce((k,v)=>{w[k].choice=replace;return one},two);",
    "[two,one].reduceRight((_,k)=>{w[k].choice=replace},two);",
    "const a=[two];a.push(one);a.reduce((_,k)=>{w[k].choice=replace},two);",
    "const args=[one];[two].reduce(k=>{w[k].choice=replace},...args);",
    "[...[one]].reduce((_,k)=>{w[k].choice=replace},two);",
    "const key=()=>one;const k=key()??two;w[k].choice=replace;",
    "const String=()=>one;w[String(two)].choice=replace;",
    "const a=[two];a[0]=one;w[a[0]].choice=replace;",
    "const a={value:two};a.value=one;for (const k of Object.values(a))w[k].choice=replace;",
    "for(const [k=one] of [[]])w[k].choice=replace;",
    "const r=new Map([[one,{}],[two,box]].map(([k,v])=>[one,v]));r.get(one).choice=replace;",
    "const a=[[one,{}],[two,{}]].map(x=>x);a[1][1]=box;new Map(a).get(two).choice=replace;",
    "const a=new Map([[two,{}]]);a.set(two,box);Object.fromEntries(a)[two].choice=replace;",
    "Object.fromEntries(new Map([[1,box]]))['1'].choice=replace;",
    "Object.fromEntries(new Map([[{},box]]))['[object Object]'].choice=replace;",
    "Object.fromEntries(new Map([[two,{}],[one,box]]).values().map(v=>[two,v]))[two].choice=replace;",
  ])(
    "does not discard possible writes when keys are uncertain in %s",
    (body) => {
      expect(
        checkChoiceCapture(
          "const one='one',two='two',w={one:box,two:{}};" + body,
        ),
      ).toContain("PH-DM-INDEX-REFERENCE");
    },
  );

  it.each([
    'const Level={High:"higher", Low:"low"} as const; type Level=(typeof Level)[keyof typeof Level];',
    'const Level={High:"higher", Low:"low"} as const; function get(lev:typeof Level){return lev};',
    'enum Level { High="higher", Low="low" }',
    'const enum Level { High="higher", Low="low" }',
    'class Level { static readonly High="higher"; static readonly Low="low"; }',
    'class Level { static High="higher"; static Low="low" }',
  ])("keeps different TypeScript keys distinct for %s", (keys) => {
    for (const use of [
      "const reg=new Map([[Level.High,box],[Level.Low,{}]]); reg.get(key)!.choice=replace;",
      "const reg={[Level.High]:box,[Level.Low]:{}}; reg[key].choice=replace;",
      "const reg=new Map([[Level.High,box],[Level.Low,{}]]); const read=(k:string)=>reg.get(k)!; read(key).choice=replace;",
    ]) {
      const check = (name: string) =>
        checkChoiceCapture(
          keys + "const key=Level." + name + ";" + use,
          "box.choice",
          "ts",
        );
      expect(check("High")).toContain("PH-DM-INDEX-REFERENCE");
      expect(check("Low")).toEqual([]);
    }
  });

  it.each([
    'enum Level { High="higher",Low="low" }; (Level as any).Low="higher";',
    'enum Level { High="higher",Low="low" }; namespace Level { export const Low="higher"; }',
    'enum Level { High="higher",Low="low" }; const alias=Level; alias.Low="higher";',
    'class Level { static High="higher"; static Low="low"; static { this.Low=this.High; } }',
    'class Level { static High="higher"; static Low="low"; static update(){this.Low=this.High} } Level.update();',
    'class Level { static High="higher"; static Low="low" }; class Other extends (Level as any) {static {Object.getPrototypeOf(this).Low="higher";}}',
    'class Level { static High="higher"; static Low="low" }; Level.Low=Level.High;',
    'const Level={High:"higher",Low:"low"}; type Level=(typeof Level)[keyof typeof Level]; Object.assign(Level,{Low:"higher"});',
  ])("rejects mutable TypeScript keys for %s", (keys) => {
    expect(
      checkChoiceCapture(
        keys +
          'const reg=new Map([["higher",box],["low",{}]]); reg.get(Level.Low)!.choice=replace;',
        "box.choice",
        "ts",
      ),
    ).toContain("PH-DM-INDEX-REFERENCE");
  });

  const level = 'enum Level { High="higher", Low="low" };';
  it.each([
    "const isHigh=(l:Level)=>l===Level.High;",
    "function label(l:Level){switch(l){case Level.High:return 1;default:return 2}}",
    "function first(){return Level.High}",
    "const first=()=>Level.High;",
    "function pick(l:Level=Level.High){return l}",
    "function pick({l=Level.High}={}){return l}",
    "class Task { level=Level.High }",
    "const pick=(b:boolean)=>b?Level.High:Level.Low;",
    "const pick=(l?:Level)=>l??Level.High;",
    "let last:Level;last=Level.High;",
    "for(const l of [Level.High,Level.Low])String(l);",
  ])("keeps enum keys distinct beside the read %s", (read) => {
    for (const write of [
      "reg[KEY].choice=replace;",
      "for(const k of [KEY])reg[k].choice=replace;",
    ]) {
      const check = (name: string) =>
        checkChoiceCapture(
          level +
            read +
            "const reg={[Level.High]:box,[Level.Low]:{}};" +
            write.replace("KEY", "Level." + name),
          "box.choice",
          "ts",
        );
      expect(check("High"), write).toContain("PH-DM-INDEX-REFERENCE");
      expect(check("Low"), write).toEqual([]);
    }
  });

  const edits = [
    '(Level as any).Low="higher";',
    '(Level.Low as any)="higher";',
    '[(Level as any).Low]=["higher"];',
    '[Level.Low as any]=["higher"];',
    '({low:Level.Low as any}={low:"higher"});',
    'for((Level.Low as any) of ["higher"]){}',
    "(Level.Low as any)+='er';",
    "(Level.Low as any)??='higher';",
    "delete (Level as any).Low;",
    "const get=()=>Level;(get() as any).Low='higher';",
    "const same=(Level as any)??{};same.Low='higher';",
    "const other=true?Level:{} as any;other.Low='higher';",
    "for(const l of [Level as any])l.Low='higher';",
    "function edit(l:any=Level){l.Low='higher'} edit();",
  ];
  it.each(edits)("rejects enum keys after the write %s", (edit) => {
    expect(
      checkChoiceCapture(
        level +
          edit +
          "const reg={higher:box,low:{}}as any;reg[Level.Low].choice=replace;",
        "box.choice",
        "ts",
      ),
    ).toContain("PH-DM-INDEX-REFERENCE");
    expect(checkNames(level + edit, "Level.Low").diagnostics).toMatchObject([
      { code: "PH-DM-INDEX-REFERENCE" },
    ]);
  });

  it.each([
    ['enum Name { Title="byTitle" }', "Name.Title"],
    ['enum Name { Title="byTitle" }', 'Name["Title"]'],
    ['const enum Name { Title="byTitle" }', "Name.Title"],
    ['enum Name { Title="byTitle" } const name=Name.Title;', "name"],
    ['enum Name { Title="Title" }', "`by${Name.Title}`"],
    [
      'enum Field { Title="title" } const names={title:"byTitle"};',
      "names[Field.Title]",
    ],
    [
      'enum Name { Title="byTitle" } const isTitle=(n:Name)=>n===Name.Title;',
      "Name.Title",
    ],
  ])("reads an index name from %s", (setup, name) => {
    const result = checkNames(setup, name);
    expect(result.diagnostics).toEqual([]);
    expect(result.models[0].names).toEqual(["byTitle"]);
  });

  const levels = "document-models/task/v2/levels.ts";
  it.each([
    ['export enum Name { Title="byTitle" }', "Name.Title", {}],
    ['enum Name { Title="byTitle" } export {Name};', "Name.Title", {}],
    ['enum Name { Title="byTitle" } const all=Name;', "Name.Title", {}],
    ["enum Name { Title }", "Name.Title", {}],
    ['enum Name { Title="by"+"Title" }', "Name.Title", {}],
    ['declare enum Name { Title="byTitle" }', "Name.Title", {}],
    [
      'enum Name { Title="byTitle" } namespace Name { export const x=1 }',
      "Name.Title",
      {},
    ],
    [
      'import {Name} from "./levels.js";',
      "Name.Title",
      { [levels]: 'export enum Name { Title="byTitle" }' },
    ],
    [
      'import {Field} from "./levels.js"; const names={title:"byTitle"};',
      "names[Field.Title]",
      { [levels]: 'export enum Field { Title="title" }' },
    ],
  ])("suggests a constant object in place of %s", (setup, name, extras) => {
    const { diagnostics } = checkNames(setup, name, extras);
    expect(diagnostics).toMatchObject([
      {
        code: "PH-DM-INDEX-REFERENCE",
        repair: expect.stringContaining("as const") as string,
      },
    ]);
  });

  it("accepts the suggested constant object from another module", () => {
    const result = checkNames(
      'import {Name} from "./levels.js";',
      "Name.Title",
      { [levels]: 'export const Name={Title:"byTitle"} as const;' },
    );
    expect(result.diagnostics).toEqual([]);
    expect(result.models[0].names).toEqual(["byTitle"]);
  });

  it.each([
    'export const Level=Object.freeze({High:"higher", Low:"low"} as const);',
    'export const Level=Object.freeze({High:"higher", Low:"low"});',
  ])("recognizes a frozen imported key table for %s", (table) => {
    const check = (name: string) =>
      checkChoiceCapture(
        'import {Level} from "./levels.js"; const reg=new Map([[Level.High,box],[Level.Low,{}]]); reg.get(Level.' +
          name +
          ")!.choice=replace;",
        "box.choice",
        "ts",
        {
          "document-models/task/v2/levels.ts": table,
        },
      );
    expect(check("High")).toContain("PH-DM-INDEX-REFERENCE");
    expect(check("Low")).toEqual([]);
  });

  it.each(["K.Level", 'K["Level"]'])(
    "keeps the frozen members of %s distinct through a barrel",
    (path) => {
      const check = (name: string, table: string) =>
        checkChoiceCapture(
          `import * as K from "./values.js"; const reg=new Map([[${path}.High,box],[${path}.Low,{}]]); reg.get(${path}.${name})!.choice=replace;`,
          "box.choice",
          "ts",
          {
            "document-models/task/v2/values.ts":
              'export { Choices as Level } from "./choices.js";',
            "document-models/task/v2/choices.ts": `export const Choices=${table};`,
          },
        );
      const mutable = '{High:"higher",Low:"low"}';
      const frozen = `Object.freeze(${mutable})`;
      expect(check("High", frozen)).toContain("PH-DM-INDEX-REFERENCE");
      expect(check("Low", mutable)).toContain("PH-DM-INDEX-REFERENCE");
      expect(check("Low", frozen)).toEqual([]);
    },
  );

  it("keeps imported tables with mutable values conservative", () => {
    expect(
      checkChoiceCapture(
        'import {Level} from "./levels.js"; Level.Low=Level.High; const reg=new Map([["higher",box],["low",{}]]); reg.get(Level.Low)!.choice=replace;',
        "box.choice",
        "ts",
        {
          "document-models/task/v2/levels.ts":
            'export const Level={High:"higher",Low:"low"};',
        },
      ),
    ).toContain("PH-DM-INDEX-REFERENCE");
  });

  it.each([
    [
      "a computed override",
      'const n = "a"; const F = { a:"label", [n]:"choice" };',
    ],
    [
      "an unknown override",
      'const n = () => "a"; const F = { a:"label", [n()]:"choice" };',
    ],
    [
      "a spread override",
      'const extra = { a:"choice" }; const F = { a:"label", ...extra };',
    ],
    ["an accessor", 'const F = { a:"label", get a() { return "choice"; } };'],
    [
      "a mutation through an alias",
      'const F = { a:"label" }; const other = F; other.a = "choice";',
    ],
    [
      "a shadowed freeze",
      'const Object = { freeze: () => ({ a:"choice" }) }; const F = Object.freeze({ a:"label" });',
    ],
  ])("rejects a write after %s", (_, table) => {
    expect(checkChoiceCapture(`${table} box[F.a] = replace;`)).toContain(
      "PH-DM-INDEX-REFERENCE",
    );
  });

  it.each([
    [
      "a computed setter key",
      `
      const n = "a";
      function set(o, key) {
        const fields = { a:key, [n]:"choice" };
        o[fields.a] = replace;
      }
      set(box, "label");
    `,
    ],
    [
      "a table-selected receiver",
      `
      const n = "target";
      const fields = { target:"other", [n]:"own" };
      const group = { other:{}, own:box };
      group[fields.target].choice = replace;
    `,
    ],
    [
      "a destructured receiver",
      `
      const n = "target";
      const fields = { target:"other", [n]:"own" };
      const group = { other:{}, own:box };
      const { [fields.target]: current } = group;
      current.choice = replace;
    `,
    ],
    [
      "a computed name on the containing object",
      `
      const n = "a";
      const fields = { a:"other", [n]:"own" };
      const group = { [fields.a]:box };
      group.own.choice = replace;
    `,
    ],
    [
      "an unknown name on the containing object",
      `
      const n = () => "a";
      const fields = { a:"other", [n()]:"own" };
      const group = { own:{}, [fields.a]:box };
      group.own.choice = replace;
    `,
    ],
    [
      "a nested table in a callback",
      `
      const events = { task:{ edit:"edit" } };
      const handlers = new Map();
      handlers.set(events.task.edit, value => { value.choice = replace; });
      handlers.get(events.task.edit)(box);
    `,
    ],
  ])("rejects a write through %s", (_, setup) => {
    expect(checkChoiceCapture(setup)).toContain("PH-DM-INDEX-REFERENCE");
  });

  it.each([
    [
      "a computed override",
      'const n = "a"; const F = { a:"choice", [n]:"label" };',
    ],
    [
      "a final literal",
      'const n = "a"; const F = { [n]:"choice", a:"label" };',
    ],
    [
      "a final literal after an unknown key",
      'const n = () => "a"; const F = { [n()]:"choice", a:"label" };',
    ],
    [
      "a final literal after a spread",
      'const extra = { a:"choice" }; const F = { ...extra, a:"label" };',
    ],
    [
      "a disjoint computed key",
      'const n = "b"; const F = { a:"label", [n]:"choice" };',
    ],
    ["a frozen table", 'const F = Object.freeze({ a:"label" });'],
  ])("allows an unrelated write with %s", (_, table) => {
    expect(checkChoiceCapture(`${table} box[F.a] = replace;`)).toEqual([]);
  });

  it("allows a destructured name from a constant table", () => {
    expect(
      checkChoiceCapture(`
      const fields = { label:"label", choice:"choice" };
      const { label } = fields;
      box[label] = "name";
    `),
    ).toEqual([]);
  });

  it("ignores a computed property overwritten by a final literal", () => {
    expect(
      checkChoiceCapture(`
        const name = () => "own";
        const group = { [name()]:box, own:{} };
        group.own.choice = replace;
      `),
    ).toEqual([]);
  });

  it.each([
    [
      "frozen",
      'const events = Object.freeze({ edit:"edit", read:"read" });',
      "events",
    ],
    [
      "nested",
      'const events = { task:{ edit:"edit", read:"read" } };',
      "events.task",
    ],
    [
      "exported",
      'export const events = { edit:"edit", read:"read" };',
      "events",
    ],
  ])("keeps %s event names distinct", (_, table, names) => {
    expect(
      checkChoiceCapture(`
      ${table}
      const handlers = new Map();
      const on = (event, task) => handlers.set(event, task);
      on(${names}.edit, value => { value.choice = replace; });
      on(${names}.read, value => value.choice);
      handlers.get(${names}.edit)({});
      handlers.get(${names}.read)(box);
    `),
    ).toEqual([]);
  });

  it("does not trust nested values exposed through a shallow freeze", () => {
    expect(
      checkChoiceCapture(`
      const fields = Object.freeze({ task:{ a:"label" } });
      const alias = fields.task;
      alias.a = "choice";
      box[fields.task.a] = replace;
    `),
    ).toContain("PH-DM-INDEX-REFERENCE");
  });

  it("does not trust an exported table inside a deferred callback", () => {
    expect(
      checkChoiceCapture(`
        export const fields = { a:"label" };
        export const change = () => { box[fields.a] = replace; };
        change();
      `),
    ).toContain("PH-DM-INDEX-REFERENCE");
  });
});
