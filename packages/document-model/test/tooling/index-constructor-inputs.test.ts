import { describe, expect, it } from "vitest";
import { checkChoiceCapture } from "./indexed-task.js";

const base = "class A { constructor(p) { this.kit = p } }";

describe("constructor inputs in index captures", () => {
  it.each([
    [
      "a mixin with an implicit constructor",
      `const mix = Base => class extends Base {};
       class K extends mix(A) {}
       const a = new K(box, {}), b = new K({}, box);`,
    ],
    [
      "a mixin forwarding its rest arguments",
      `const mix = Base => class extends Base {
         constructor(...args) { super(...args) }
       };
       class K extends mix(A) {}
       const a = new K(box, {}), b = new K({}, box);`,
    ],
    [
      "the same mixin applied to two bases",
      `class B { constructor(p) { this.kit = {} } }
       const mix = Base => class extends Base {};
       class First extends mix(A) {}
       class Second extends mix(B) {}
       const a = new First(box), b = new Second(box);`,
    ],
    [
      "a factory binding captured by super",
      `function mix(Base, input) {
         return class extends Base { constructor() { super(input) } };
       }
       const First = mix(A, box), Second = mix(A, {});
       const a = new First(), b = new Second();`,
    ],
    [
      "a nested mixin with an explicit super argument",
      `const mix = Base => class extends Base {};
       class K extends mix(mix(A)) {
         constructor(first, second) { super(second) }
       }
       const a = new K({}, box), b = new K(box, {});`,
    ],
    [
      "a subclass received as a helper parameter",
      `class K extends A {}
       const make = (C, p) => new C(p);
       const a = make(K, box), b = make(K, {});`,
    ],
    [
      "a subclass with a destructured super argument",
      `class K extends A { constructor({ value }) { super(value) } }
       const make = (C, p) => new C({ value: p });
       const a = make(K, box), b = make(K, {});`,
    ],
    [
      "a subclass selected by a loop",
      `class K extends A {}
       let a, b;
       for (const C of [K]) { a = new C(box); b = new C({}); }`,
    ],
    [
      "a subclass selected from a record",
      `class K extends A {}
       const kinds = { k: K };
       const a = new kinds.k(box), b = new kinds.k({});`,
    ],
    [
      "a subclass returned by a getter",
      `class K extends A {}
       const kinds = { get k() { return K } };
       const a = new kinds.k(box), b = new kinds.k({});`,
    ],
    [
      "a constructor returned by a getter with a captured argument",
      `class B { constructor() { this.kit = {} } }
         const kinds = C => ({ get k() { return C } });
         const a = new (kinds(A).k)(box), b = new (kinds(B).k)(box);`,
    ],
    [
      "a getter passed through a helper",
      `class K extends A {}
       const kinds = { get k() { return K } };
       const make = (C, p) => new C(p);
       const a = make(kinds.k, box), b = make(kinds.k, {});`,
    ],
    [
      "different subclasses at the same allocation",
      `class First extends A {}
       class Second extends A { kit = {} }
       const make = (C, p) => new C(p);
       const a = make(First, box), b = make(Second, box);`,
    ],
    [
      "a mixin inside a helper with a caller-supplied base",
      `const mix = ({Base}) => class extends Base {};
       const make = (Base, p) => {
         class K extends mix({ Base }) {}
         return new K(p);
       };
       const a = make(A, box), b = make(A, {});`,
    ],
    [
      "a base class received as a helper parameter",
      `const make = (C, p) => new C(p);
       const a = make(A, box), b = make(A, {});`,
    ],
    [
      "a subclass forwarded to Reflect.construct",
      `class K extends A {}
       const make = (C, p) => Reflect.construct(C, [p]);
       const a = make(K, box), b = make(K, {});`,
    ],
    [
      "a bound subclass",
      `class K extends A {}
       const First = K.bind(null, box), Second = K.bind(null, {});
       const a = new First(), b = new Second();`,
    ],
  ])("keeps the two receivers distinct for %s", (_, setup) => {
    const check = (receiver: string) =>
      checkChoiceCapture(
        `${base}\n${setup}\n${receiver}.kit.choice = replace;`,
      );
    expect(check("a")).toEqual(["PH-DM-INDEX-REFERENCE"]);
    expect(check("b")).toEqual([]);
  });

  it("keeps a possible write after the mixin reorders its rest arguments", () => {
    // Once the rest array is mutated, any of its original elements can
    // reach the first parameter. We conservatively follow all of them.
    expect(
      checkChoiceCapture(`${base}
        const mix = Base => class extends Base {
          constructor(...args) { args.reverse(); super(...args) }
        };
        class K extends mix(A) {}
        new K({}, box).kit.choice = replace;`),
    ).toEqual(["PH-DM-INDEX-REFERENCE"]);
  });

  it.each([
    ["a field", "saved = this.kit; kit = {}"],
    [
      "destructuring",
      "constructor(){super(); const {kit} = this; this.saved = kit; this.kit = {}}",
    ],
    [
      "a getter",
      "get old(){return this.kit} constructor(){super(); this.saved = this.old; this.kit = {}}",
    ],
    [
      "a method chain",
      "constructor(){super(); this.register(); this.kit = {}} register(){this.save()} save(){this.saved = this.kit}",
    ],
    [
      "a helper",
      "constructor(){super(); const get = o => o.kit; this.saved = get(this); this.kit = {}}",
    ],
    [
      "an inline callback",
      "constructor(){super(); [1].forEach(() => {this.saved = this.kit}); this.kit = {}}",
    ],
    [
      "a nested copy",
      "constructor(){super(); this.kit = {old:this.kit}; this.saved = this.kit.old}",
    ],
  ])("retains a reference saved through %s before an override", (_, setup) => {
    const check = (base: string) =>
      checkChoiceCapture(`
      class A { ${base} }
      class B extends A { ${setup} }
      new B().saved.choice = replace;
    `);
    expect(check("kit = box")).toEqual(["PH-DM-INDEX-REFERENCE"]);
    expect(check("constructor(){ this.kit = box }")).toEqual([
      "PH-DM-INDEX-REFERENCE",
    ]);
    expect(check("kit = {}")).toEqual([]);
  });

  it.each([
    ["a preceding field", "kit = {}; saved = this.kit"],
    [
      "a local variable",
      "constructor(){super(); const c = {}; this.kit = c; this.saved = this.kit}",
    ],
    [
      "both branches",
      "constructor(x){super(); if(x){this.kit = {}}else this.kit = {}; this.saved = this.kit}",
    ],
  ])("uses the replacement saved after %s", (_, setup) => {
    expect(
      checkChoiceCapture(`
      class A { kit = box }
      class B extends A { ${setup} }
      new B().saved.choice = replace;
    `),
    ).toEqual([]);
  });

  it("keeps the inherited reference when a return can skip the assignment", () => {
    expect(
      checkChoiceCapture(`
      class A { kit = box }
      class B extends A { constructor(stop){super(); if(stop) return; this.kit = {}} }
      new B(true).kit.choice = replace;
    `),
    ).toEqual(["PH-DM-INDEX-REFERENCE"]);
  });

  it.each([
    "a.kit = box",
    "Reflect.set(a, 'kit', box)",
    "Object.assign(a, {kit:box})",
    "({kit:a.kit} = {kit:box})",
    "(target => {target.kit = box})(a)",
  ])("uses the setter body and actual receiver for %s", (assign) => {
    const check = (value: string, target: string) =>
      checkChoiceCapture(`
      class Registry {
        stored = {};
        set kit(input){this.stored = ${value}}
        get kit(){return this.stored}
      }
      const a = new Registry(), b = new Registry();
      ${assign};
      ${target}.choice = replace;
    `);
    expect(check("input", "a.stored")).toEqual(["PH-DM-INDEX-REFERENCE"]);
    expect(check("input", "b.stored")).toEqual([]);
    expect(check("input.other ?? {}", "a.kit")).toEqual([]);
  });

  it("traces an object accessor pair in either declaration order", () => {
    expect(
      checkChoiceCapture(`
      const registry = {
        stored: {},
        get kit(){return this.stored},
        set kit(input){this.stored = input},
      };
      registry.kit = box;
      registry.kit.choice = replace;
    `),
    ).toEqual(["PH-DM-INDEX-REFERENCE"]);
  });

  it.each([
    "input.kit.choice = replace",
    "input.read().choice = replace",
    "input.edit()",
    "queueMicrotask(input.edit.bind(input))",
  ])("preserves TypeScript parameter properties through %s", (action) => {
    const check = (receiver: string) =>
      checkChoiceCapture(
        `
        type Slot = { choice?: unknown };
        interface Kit { readonly kit: Slot; read(): Slot; edit(): void }
        class Base {
          constructor(protected readonly item: Slot) {}
          get kit() {return this.item}
        }
        class Registry extends Base implements Kit {
          get kit() {return super.kit}
          read() {return this.item}
          edit() {this.item.choice = replace}
        }
        const create = (value: Slot): Kit => new Registry(value);
        const a = create(box), b = create({});
        const use = (input: Kit) => { ${action}; };
        use(${receiver});
      `,
        "box.choice",
        "ts",
      );
    expect(check("a")).toEqual(["PH-DM-INDEX-REFERENCE"]);
    expect(check("b")).toEqual([]);
  });

  it("separates new maps created inside a shared constructor", () => {
    const check = (target: string) =>
      checkChoiceCapture(`
      class Registry {
        constructor(){this.entries = new Map()}
        add(k,v){this.entries.set(k,v)}
        get(k){return this.entries.get(k)}
      }
      const create = () => new Registry();
      const a = create(), b = create();
      a.add("main", box); b.add("main", {});
      ${target}.get("main").choice = replace;
    `);
    expect(check("a")).toEqual(["PH-DM-INDEX-REFERENCE"]);
    expect(check("b")).toEqual([]);
  });

  it.each([
    "a[key]",
    "Reflect.get(a, key)",
    "Object.values(a)[0]",
    "Object.entries(a)[0][1]",
  ])("includes instance fields selected by %s", (reference) => {
    const check = (source: string) =>
      checkChoiceCapture(`
      class C {
        field = ${source};
        #privateField = box;
      }
      const a = new C();
      const key = Math.random() <= 1 ? "field" : "other";
      ${reference}.choice = replace;
    `);
    expect(check("box")).toEqual(["PH-DM-INDEX-REFERENCE"]);
    expect(check("{}")).toEqual([]);
  });

  it("does not include inherited accessors in an enumeration", () => {
    expect(
      checkChoiceCapture(`
      class Registry { get field(){return box} }
      const item = Object.values(new Registry())[0] ?? {};
      item.choice = replace;
    `),
    ).toEqual([]);
  });

  it("does not discard an earlier reference when a field is deleted", () => {
    expect(
      checkChoiceCapture(`
      class Registry { field = box }
      const a = new Registry();
      const saved = a.field;
      delete a.field;
      saved.choice = replace;
    `),
    ).toEqual(["PH-DM-INDEX-REFERENCE"]);
  });

  it("rechecks a method called on both sides of a constructor assignment", () => {
    expect(
      checkChoiceCapture(`
      class Registry {
        field = {};
        constructor() { this.edit(); this.field = box; this.edit() }
        edit() { this.field.choice = replace }
      }
      new Registry();
    `),
    ).toEqual(["PH-DM-INDEX-REFERENCE"]);
  });

  it.each([
    "const source = Object.create({ set field(v){this.slot = v} })",
    "const source = {}; Object.defineProperty(source,'field',{set(v){this.slot = v}})",
    "const source = {}; Object.defineProperties(source,{field:{set(v){this.slot = v}}})",
    "class R { set field(v){this.slot = v} } const source = new R()",
  ])(
    "starts setter lookup at the target and writes to the receiver in %s",
    (setup) => {
      const write = (target: string) =>
        checkChoiceCapture(`
      ${setup};
      source.slot = {};
      const other = {slot:{}};
      Reflect.set(source,"field",box,other);
      ${target}.slot.choice = replace;
    `);
      expect(write("other")).toEqual(["PH-DM-INDEX-REFERENCE"]);
      expect(write("source")).toEqual([]);
    },
  );

  it("accounts for a setter replaced by an own data property", () => {
    expect(
      checkChoiceCapture(`
      class R { set field(v){} get field(){return {}} }
      const item = new R();
      Object.defineProperty(item, "field", {value:{}, writable:true});
      item.field = box;
      item.field.choice = replace;
    `),
    ).toEqual(["PH-DM-INDEX-REFERENCE"]);
  });

  it("does not assume that assigning to a descriptor stores the argument", () => {
    expect(
      checkChoiceCapture(`
      const item = {};
      Object.defineProperty(item,"field",{get(){return {}},set(v){}});
      item.field = box;
      item.field.choice = replace;
    `),
    ).toEqual([]);
  });
});
