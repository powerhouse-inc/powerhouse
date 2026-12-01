import { describe, expect, it } from "vitest";
import { storedSpecification } from "../../src/codegen/document-model-migration/stored-specification.js";

const MODEL = {
  id: "acme/notes",
  name: "Notes",
  "quoted-key": -1.5,
  specifications: [{ version: 1, state: { local: { schema: "" } } }],
  flags: [true, false, null],
};

const generated = (literal: string) =>
  `import type { DocumentModelGlobalState } from "document-model";\n\nexport const documentModel: DocumentModelGlobalState = ${literal};\n`;

const read = (files: Record<string, string>) =>
  storedSpecification(
    new Map(Object.entries(files)),
    "document-models",
    "notes",
  );

describe("storedSpecification", () => {
  it("reads <name>.json when it exists", () => {
    expect(
      read({
        "document-models/notes/notes.json": "{}",
        "document-models/notes/v1/gen/document-model.ts": generated("{}"),
      }),
    ).toEqual({
      kind: "stored",
      path: "document-models/notes/notes.json",
      text: "{}",
    });
  });

  it("rebuilds it from the latest version's generated documentModel", () => {
    const result = read({
      "document-models/notes/v2/gen/document-model.ts": generated("{ id: 2 }"),
      "document-models/notes/v10/gen/document-model.ts": generated(
        `{ id: "acme/notes", name: 'Notes', "quoted-key": -1.5, specifications: [{ version: 1, state: { local: { schema: \`\` } } }], flags: [true, false, null] } as DocumentModelGlobalState`,
      ),
      "document-models/other/v11/gen/document-model.ts":
        generated("{ id: 11 }"),
    });
    expect(result).toEqual({
      kind: "generated",
      path: "document-models/notes/v10/gen/document-model.ts",
      text: JSON.stringify(MODEL),
    });
  });

  it.each([
    ["no documentModel export", "export const other = {};\n"],
    ["a computed value", generated("{ id: `acme/${'notes'}` }")],
    ["a spread", generated("{ ...base }")],
  ])("refuses a generated file with %s", (_case, text) => {
    expect(
      read({ "document-models/notes/v1/gen/document-model.ts": text }),
    ).toEqual({
      kind: "unreadable",
      path: "document-models/notes/v1/gen/document-model.ts",
    });
  });

  it("finds nothing without <name>.json or versioned generated code", () => {
    expect(
      read({ "document-models/notes/gen/document-model.ts": generated("{}") }),
    ).toEqual({ kind: "missing", path: "document-models/notes/notes.json" });
  });
});
