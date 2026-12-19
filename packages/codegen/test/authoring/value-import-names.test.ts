import { Project } from "ts-morph";
import { describe, expect, it } from "vitest";
import { valueImportNames } from "../../src/codegen/subgraph-migration/source-imports.js";

const values = (text: string, path = "/file.ts") =>
  valueImportNames(
    new Project({ useInMemoryFileSystem: true }).createSourceFile(path, text),
  );

describe("valueImportNames", () => {
  it("counts a class's extends clause, an instantiation expression and a decorator as values", () => {
    expect(
      values(
        'import { Base, make, tracked } from "./m.js";\n' +
          "export class A extends Base {}\n" +
          "export const f = make<string>;\n" +
          "export class D {\n  @tracked declare id: string;\n}\n",
      ),
    ).toEqual(new Set(["Base", "make", "tracked"]));
  });

  it("treats classes in declaration files as ambient", () => {
    expect(
      values(
        'import { Base } from "./m.js"; export class A extends Base {}',
        "/file.d.ts",
      ),
    ).toEqual(new Set());
  });

  it("counts types, implements clauses, declare declarations and JSDoc tags as types", () => {
    expect(
      values(
        'import { Shape, Base, Global, Ns, Marks, Other } from "./m.js";\n' +
          "export type S = Shape;\n" +
          "export class A implements Shape {}\n" +
          "declare class B extends Base {}\n" +
          "declare global {\n  class G extends Global {}\n}\n" +
          "declare namespace N {\n  class C extends Ns {}\n}\n" +
          "/** @extends {Marks} */\nexport class M {}\n" +
          "export type O = typeof Other;\n",
      ),
    ).toEqual(new Set());
  });
});
