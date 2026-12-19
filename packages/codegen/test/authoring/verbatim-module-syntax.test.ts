import { describe, expect, it } from "vitest";
import { verbatimModuleSyntaxOf } from "../../src/codegen/document-model-migration/context.js";

const setting = (files: Record<string, string>) =>
  verbatimModuleSyntaxOf(
    new Map(Object.entries(files)),
    "document-models/ledger/v2/modules/entries.ts",
  );

describe("verbatimModuleSyntaxOf", () => {
  it("reads the project's tsconfig.json, with comments and trailing commas", () => {
    expect(
      setting({
        "tsconfig.json":
          '{ // ph init\n "compilerOptions": { "verbatimModuleSyntax": true, } }',
      }),
    ).toBe(true);
    expect(setting({ "tsconfig.json": '{ "compilerOptions": {} }' })).toBe(
      false,
    );
    expect(setting({})).toBe(false);
  });

  it("follows relative extends, where a later config overrides an earlier one", () => {
    expect(
      setting({
        "tsconfig.json": '{ "extends": ["./a", "./b.json"] }',
        "a.json": '{ "compilerOptions": { "verbatimModuleSyntax": false } }',
        "b.json": '{ "compilerOptions": { "verbatimModuleSyntax": true } }',
      }),
    ).toBe(true);
    expect(
      setting({
        "tsconfig.json": '{ "extends": ["./a", "./b.json"] }',
        "a.json": '{ "compilerOptions": { "verbatimModuleSyntax": true } }',
        "b.json": '{ "compilerOptions": {} }',
      }),
    ).toBe(true);
  });

  it("reads the config nearest to the model", () => {
    expect(
      setting({
        "tsconfig.json":
          '{ "compilerOptions": { "verbatimModuleSyntax": true } }',
        "document-models/tsconfig.json":
          '{ "extends": "../tsconfig.json", "compilerOptions": { "verbatimModuleSyntax": false } }',
      }),
    ).toBe(false);
  });

  it("does not know when the answer depends on a config it does not follow", () => {
    expect(
      setting({ "tsconfig.json": '{ "extends": "@acme/tsconfig/base.json" }' }),
    ).toBe("unknown");
    expect(setting({ "tsconfig.json": '{ "extends": "../base.json" }' })).toBe(
      "unknown",
    );
    expect(
      setting({
        "tsconfig.json":
          '{ "files": [], "references": [{ "path": "./app" }], "compilerOptions": { "verbatimModuleSyntax": false } }',
      }),
    ).toBe("unknown");
  });

  it("uses the referenced config only for files it includes", () => {
    const root =
      '{ "references": [{ "path": "./app.json" }], "compilerOptions": { "verbatimModuleSyntax": false } }';
    const app = (include: string) =>
      JSON.stringify({
        include: [include],
        compilerOptions: { verbatimModuleSyntax: true },
      });
    expect(
      setting({
        "tsconfig.json": root,
        "app.json": app("document-models/**/*"),
      }),
    ).toBe(true);
    expect(
      setting({ "tsconfig.json": root, "app.json": app("src/**/*") }),
    ).toBe(false);
  });
});
