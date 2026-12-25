import { hashDocumentStateForScope } from "@powerhousedao/shared/document-model";
import { describe, expect, it } from "vitest";
import {
  defineDocumentModel,
  inspectDocumentModelDefinition,
  materialize,
  ph,
  projectDocumentModelGraphQL,
} from "@powerhousedao/shared/definition";
import { diagnosticsOf } from "../helpers/diagnostics.js";

const defineDrive = <const TId extends string>(id: TId) =>
  defineDocumentModel({
    id,
    name: "Drive",
    description: "",
    extension: "drive",
    version: 1,
    author: { name: "Powerhouse" },
    scopes: {
      global: {
        schema: ph.object("DriveState", { fields: { name: ph.String() } }),
        initialValue: { name: null },
      },
    },
  });

const drive = defineDrive("powerhouse/reactor-drive");
const AddFolder = ph.input({ fields: { name: ph.String({ required: true }) } });
const folders = drive.module("folders", {
  operations: ({ global, document }) => ({
    setDriveName: global({
      input: { name: ph.String({ required: true }) },
      reduce(state, input) {
        state.name = input.name;
      },
    }),
    addFolder: document({ input: AddFolder, description: "Adds a folder." }),
  }),
});
const Drive = materialize(drive.version({ modules: [folders] }));

describe("a document operation", () => {
  it("is recorded in the document scope and changes no state", () => {
    const named = Drive.reducer(
      Drive.utils.createDocument(),
      Drive.actions.setDriveName({ name: "Work" }),
    );
    const added = Drive.reducer(
      named,
      Drive.actions.addFolder({ name: "Reports" }),
    );
    expect(added.state).toStrictEqual(named.state);
    for (const scope of ["global", "local"]) {
      expect(hashDocumentStateForScope(added, scope)).toBe(
        hashDocumentStateForScope(named, scope),
      );
    }
    const recorded = added.operations.document.at(-1);
    expect(recorded?.error).toBeUndefined();
    expect(recorded?.action).toMatchObject({
      type: "ADD_FOLDER",
      scope: "document",
      input: { name: "Reports" },
    });
  });

  it("checks its input in the creator, not in the reducer", () => {
    expect(() => Drive.actions.addFolder({} as never)).toThrow();
    const document = Drive.reducer(Drive.utils.createDocument(), {
      ...Drive.actions.addFolder({ name: "Reports" }),
      input: { id: "1", title: "An older shape" },
    });
    const recorded = document.operations.document.at(-1);
    expect(recorded?.error).toBeUndefined();
    expect(recorded?.action.input).toStrictEqual({
      id: "1",
      title: "An older shape",
    });
  });

  it("carries its scope to the stored model, the definition and its readers", () => {
    const operation = { scope: "document", description: "Adds a folder." };
    const { specifications } = Drive.documentModel.global;
    expect(specifications[0].modules[0].operations[1]).toMatchObject(operation);
    const [specification] = Drive.definition.specifications;
    expect(specification.modules[0].operations[1]).toMatchObject(operation);
    expect(Drive.definition.formatVersion).toBe(1);
    expect(inspectDocumentModelDefinition(Drive).kind).toBe("structured");
    expect(
      projectDocumentModelGraphQL(Drive.definition, specification).modules[0]
        .operations[1].scope,
    ).toBe("document");
  });

  it("cannot declare a reducer", () => {
    const [diagnostic] = diagnosticsOf(() =>
      drive.module("reduced", {
        operations: ({ document }) => ({
          addFolder: document({ input: AddFolder, reduce() {} } as never),
        }),
      }),
    );
    expect(diagnostic).toMatchObject({
      code: "PH-DM-DECLARATION-INVALID",
      message:
        "A document operation is only recorded, so it can't declare a reducer.",
    });
  });
});

describe("another model that declares a document operation", () => {
  it("is refused with the rule", () => {
    const todo = defineDrive("test/todo") as unknown as typeof drive;
    const [diagnostic] = diagnosticsOf(() =>
      todo.module("folders", {
        operations: ({ document }) => ({
          addFolder: document({ input: AddFolder }),
        }),
      }),
    );
    expect(diagnostic).toMatchObject({
      code: "PH-DM-SCOPE-UNSUPPORTED",
      message:
        'Operation "addFolder" is a document operation, and only powerhouse/reactor-drive may declare one.',
      expected: "global or local",
      received: "document",
    });
    expect(diagnostic.repair).toContain("can read its document scope");
  });
});
