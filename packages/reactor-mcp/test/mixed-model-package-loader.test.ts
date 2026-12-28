import { inspectDocumentModelDefinition } from "document-model";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { VitePackageLoader } from "../src/stdio/loader.js";
import { compactDocumentModelSchema } from "../src/tools/index.js";

const mixedPackage = fileURLToPath(
  new URL("./fixtures/mixed-package", import.meta.url),
);

describe("VitePackageLoader", () => {
  it("loads a package that mixes defineDocumentModel and legacy models", async () => {
    const modules = await new VitePackageLoader(
      mixedPackage,
      "./document-models",
    ).load();
    expect(
      compactDocumentModelSchema(modules[0].documentModel.global).actions,
    ).toContainEqual({ type: "CLEAR_ITEMS", scope: "global", input: null });
    expect(
      modules.map((module) => ({
        type: module.documentModel.global.id,
        kind: inspectDocumentModelDefinition(module).kind,
        actions: compactDocumentModelSchema(module.documentModel.global)
          .actions.map((a) => a.type)
          .slice(0, 3),
      })),
    ).toEqual([
      {
        type: "test/sample",
        kind: "stored",
        actions: ["SET_SAMPLE_NAME", "SET_SAMPLE_DESCRIPTION", "ADD_ITEM"],
      },
      {
        type: "test/ledger",
        kind: "structured",
        actions: ["SET_TITLE", "ADD_AMOUNT", "SET_NOTE"],
      },
    ]);
  });
});
