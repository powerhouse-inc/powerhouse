import type { DocumentDrivePHState } from "@powerhousedao/shared/document-drive";
import { driveDocumentModelModule } from "@powerhousedao/shared/document-drive";
import type {
  Action,
  DocumentModelModule,
} from "@powerhousedao/shared/document-model";
import {
  DOCUMENT_SCOPE_ACTION_TYPES,
  isDocumentAction,
} from "@powerhousedao/shared/document-model";
import { camelCase } from "change-case";
import { describe, expect, expectTypeOf, it } from "vitest";
import {
  type ActionOf,
  defineDocumentModel,
  type DocumentOf,
  type GlobalStateOf,
  type LocalStateOf,
  materialize,
  ph,
} from "@powerhousedao/shared/definition";
import { Invoice } from "../fixtures/invoice.js";
import {
  capturedDeclaredInputs,
  capturedSchemaFirstInputs,
  declaredParity,
  type ParityPHState,
  schemaFirstParity,
} from "../fixtures/parity-model.js";
import { diagnosticsOf } from "../helpers/diagnostics.js";

function withoutMetadata(action: Record<string, unknown>) {
  const { id: _id, timestampUtcMs: _timestamp, ...rest } = action;
  return rest;
}

describe("a materialized module", () => {
  it("satisfies DocumentModelModule without a cast", () => {
    const consume = (module: DocumentModelModule<ParityPHState>) =>
      module.utils.fileExtension;
    expect(consume(declaredParity)).toBe("parity");
    expect(consume(schemaFirstParity)).toBe("parity");
    expect(declaredParity.version).toBe(1);
    expect(Object.isFrozen(declaredParity)).toBe(false);
  });

  it("is exactly as assignable as a generated module", () => {
    const generated: DocumentModelModule<DocumentDrivePHState> =
      driveDocumentModelModule;
    const compiled: DocumentModelModule<ParityPHState> = declaredParity;
    expect(generated.utils.fileExtension.length).toBeGreaterThan(0);
    expect(compiled.utils.fileExtension).toBe("parity");
    expectTypeOf<
      typeof driveDocumentModelModule
    >().not.toMatchTypeOf<DocumentModelModule>();
    expectTypeOf<
      typeof declaredParity
    >().not.toMatchTypeOf<DocumentModelModule>();
  });

  it("matches the schema-first actions map key for key", () => {
    expect(Object.keys(declaredParity.actions)).toStrictEqual(
      Object.keys(schemaFirstParity.actions),
    );
  });

  it("refuses an operation whose action type the document runtime reduces itself", () => {
    const baseReduced = ["SET_NAME", "SET_PREFERRED_EDITOR", "UNDO", "REDO"];
    expect(
      baseReduced.filter((type) => !isDocumentAction({ type } as Action)),
    ).toStrictEqual([]);
    const platformTypes = [
      ...baseReduced,
      "RETRACT",
      ...DOCUMENT_SCOPE_ACTION_TYPES,
    ];
    const model = defineDocumentModel({
      id: "test/platform",
      name: "Platform",
      description: "",
      extension: "p",
      version: 1,
      author: { name: "Powerhouse" },
      scopes: {
        global: {
          schema: ph.object("PlatformState", {
            fields: { title: ph.String({ required: true }) },
          }),
          initialValue: { title: "" },
        },
        local: { schema: null, initialValue: {} },
      },
    });
    const module = model.module("base", {
      operations: ({ global }) =>
        Object.fromEntries(
          platformTypes.map((type) => [
            camelCase(type),
            global({ input: ph.input({ fields: {} }), reduce() {} }),
          ]),
        ),
    });

    expect(
      diagnosticsOf(() => materialize(model.version({ modules: [module] })))
        .map(({ code, received }) => [code, received])
        .sort(),
    ).toStrictEqual(
      platformTypes.map((type) => ["PH-DM-DUPLICATE-ACTION", type]).sort(),
    );
  });

  it("keeps the later-spread collision behavior of the actions map", () => {
    const model = defineDocumentModel({
      id: "test/collision",
      name: "Collision",
      description: "",
      extension: "c",
      version: 1,
      author: { name: "Powerhouse" },
      scopes: {
        global: {
          schema: ph.object("CollisionState", {
            fields: { title: ph.String({ required: true }) },
          }),
          initialValue: { title: "" },
        },
        local: { schema: null, initialValue: {} },
      },
    });
    const module = model.module("base", {
      operations: ({ global }) => ({
        noop: global({
          input: ph.input({ fields: {} }),
          reduce(state) {
            state.title = "";
          },
        }),
      }),
    });
    const materialized = materialize(model.version({ modules: [module] }));
    expect(materialized.actions.noop().type).toBe("NOOP");
    expect(materialized.actions.noop().input).toStrictEqual({});
  });

  it("produces the same action as the schema-first creator", () => {
    const input = { id: "a", title: "t", completed: false };
    expect(
      withoutMetadata(declaredParity.actions.addTodo(input)),
    ).toStrictEqual(withoutMetadata(schemaFirstParity.actions.addTodo(input)));
    expect(withoutMetadata(declaredParity.actions.clear())).toStrictEqual(
      withoutMetadata(schemaFirstParity.actions.clear()),
    );
    expect(withoutMetadata(declaredParity.actions.clear({}))).toStrictEqual(
      withoutMetadata(schemaFirstParity.actions.clear({})),
    );
  });

  it("rejects invalid creator input the way the schema-first creator does", () => {
    const invalid = { id: 1, title: "t", completed: false } as never;
    expect(() => declaredParity.actions.addTodo(invalid)).toThrow();
    expect(() => schemaFirstParity.actions.addTodo(invalid)).toThrow();
  });

  it("keeps unknown keys in the creator's shallow clone and hands the reducer the raw input", () => {
    capturedDeclaredInputs.length = 0;
    capturedSchemaFirstInputs.length = 0;
    const input = {
      id: "a",
      title: "t",
      completed: false,
      unknown: "kept",
    } as never;
    const declaredAction = declaredParity.actions.addTodo(input);
    const schemaFirstAction = schemaFirstParity.actions.addTodo(input);
    expect(declaredAction.input).toStrictEqual(schemaFirstAction.input);
    expect((declaredAction.input as Record<string, unknown>).unknown).toBe(
      "kept",
    );
    expect(declaredAction.input).not.toBe(input);
    declaredParity.reducer(
      declaredParity.utils.createDocument(),
      declaredAction,
    );
    schemaFirstParity.reducer(
      schemaFirstParity.utils.createDocument(),
      schemaFirstAction,
    );
    expect(capturedDeclaredInputs[0]).toBe(declaredAction.input);
    expect(capturedSchemaFirstInputs[0]).toBe(schemaFirstAction.input);
  });

  it("routes state by the declared scope even when the persisted scope differs", () => {
    const misrouted = {
      ...declaredParity.actions.setNote({ note: "hello" }),
      scope: "global" as const,
    };
    const declaredDocument = declaredParity.reducer(
      declaredParity.utils.createDocument(),
      misrouted,
    );
    const schemaFirstDocument = schemaFirstParity.reducer(
      schemaFirstParity.utils.createDocument(),
      { ...misrouted },
    );
    expect(declaredDocument.state.global).toStrictEqual({
      title: "",
      todos: [],
    });
    expect(declaredDocument.state.local).toStrictEqual({ note: "hello" });
    expect(schemaFirstDocument.state.global).toStrictEqual({
      title: "",
      todos: [],
    });
    expect(schemaFirstDocument.state.local).toStrictEqual({ note: "hello" });
  });

  it("treats an unknown action type as a no-op", () => {
    const document = declaredParity.utils.createDocument();
    const unknown = {
      ...declaredParity.actions.clear(),
      type: "NOT_A_MODEL_ACTION",
    };
    const declared = declaredParity.reducer(document, unknown);
    const schemaFirst = schemaFirstParity.reducer(
      schemaFirstParity.utils.createDocument(),
      { ...unknown },
    );
    expect(declared.state.global).toStrictEqual(schemaFirst.state.global);
    expect(declared.operations.global.at(-1)?.error).toBeUndefined();
  });

  it("records the thrown message and rolls state back, like the schema-first module", () => {
    const declared = declaredParity.reducer(
      declaredParity.utils.createDocument(),
      declaredParity.actions.setNote({ note: "boom" }),
    );
    const schemaFirst = schemaFirstParity.reducer(
      schemaFirstParity.utils.createDocument(),
      schemaFirstParity.actions.setNote({ note: "boom" }),
    );
    expect(declared.operations.local.at(-1)?.error).toBe("note rejected");
    expect(schemaFirst.operations.local.at(-1)?.error).toBe("note rejected");
    expect(declared.state.local).toStrictEqual(schemaFirst.state.local);
    expect(declared.state.local.note).toBeNull();
  });

  it("rejects invalid input again in the reducer, for a raw action", () => {
    const document = declaredParity.utils.createDocument();
    const raw = {
      ...declaredParity.actions.clear(),
      type: "ADD_TODO",
      input: { id: 1 },
    };
    const declared = declaredParity.reducer(document, raw);
    const schemaFirst = schemaFirstParity.reducer(
      schemaFirstParity.utils.createDocument(),
      { ...raw },
    );
    expect(declared.operations.global.at(-1)?.error).toBe(
      schemaFirst.operations.global.at(-1)?.error,
    );
    expect(declared.state.global.todos).toStrictEqual([]);
  });

  it("matches the schema-first state and document guards", () => {
    const valid = declaredParity.utils.createDocument();
    const malformed: readonly unknown[] = [
      undefined,
      null,
      {},
      { global: {} },
      { ...valid.state, global: { title: "", todos: [{ id: 1 }] } },
      { ...valid.state, global: { title: 4, todos: [] } },
      { ...valid.state, global: { title: "", todos: {} } },
      valid.state,
      { ...valid.state, local: undefined },
      { ...valid.state, extra: true },
    ];
    for (const candidate of malformed) {
      expect(
        declaredParity.utils.isStateOfType(candidate),
        JSON.stringify(candidate),
      ).toBe(schemaFirstParity.utils.isStateOfType(candidate));
    }
    const documents: readonly unknown[] = [
      valid,
      { ...valid, header: { ...valid.header, documentType: "other" } },
      { ...valid, state: {} },
      { ...valid, initialState: {} },
      { header: valid.header },
      {},
    ];
    for (const candidate of documents) {
      expect(
        declaredParity.utils.isDocumentOfType(candidate),
        JSON.stringify(candidate),
      ).toBe(schemaFirstParity.utils.isDocumentOfType(candidate));
    }
  });

  it("matches the schema-first assertion variants", () => {
    const valid = declaredParity.utils.createDocument();
    expect(() =>
      declaredParity.utils.assertIsStateOfType(valid.state),
    ).not.toThrow();
    expect(() => declaredParity.utils.assertIsStateOfType({})).toThrow();
    expect(() =>
      declaredParity.utils.assertIsDocumentOfType(valid),
    ).not.toThrow();
    expect(() => declaredParity.utils.assertIsDocumentOfType({})).toThrow();
  });

  it("accepts an absent nullable state key, as the schema-first model does", () => {
    const withoutTitle = {
      ...declaredParity.utils.createDocument().state,
      global: { todos: [] },
    };
    expect([
      schemaFirstParity.utils.isStateOfType(withoutTitle),
      declaredParity.utils.isStateOfType(withoutTitle),
    ]).toStrictEqual([true, true]);
  });

  it("creates state and documents with the schema-first base fields", () => {
    const declared = declaredParity.utils.createState();
    const schemaFirst = schemaFirstParity.utils.createState();
    expect(declared).toStrictEqual(schemaFirst);
    expect(declared.document.version).toBe(1);
    const overridden = declaredParity.utils.createState({
      global: { title: "given" } as never,
      document: { version: 7 } as never,
    });
    expect(overridden.global).toStrictEqual({ title: "given", todos: [] });
    expect(
      schemaFirstParity.utils.createState({
        global: { title: "given" } as never,
        document: { version: 7 } as never,
      }),
    ).toStrictEqual(overridden);
    expect(overridden.document.version).toBe(7);
    expect(overridden.local).toStrictEqual({ note: null });
    const document = declaredParity.utils.createDocument();
    expect(document.header.documentType).toBe("test/parity");
    expect(document.state.global).toStrictEqual({ title: "", todos: [] });
  });

  it("stores the specification the schema-first module stores, except where a task mandates otherwise", () => {
    const declared = declaredParity.documentModel.global.specifications[0];
    const schemaFirst =
      schemaFirstParity.documentModel.global.specifications[0];
    expect(declared.version).toBe(schemaFirst.version);
    expect(declared.changeLog).toStrictEqual(schemaFirst.changeLog);
    expect(declared.state.global.initialValue).toBe(
      schemaFirst.state.global.initialValue,
    );
    expect(declared.state.local.initialValue).toBe(
      schemaFirst.state.local.initialValue,
    );
    expect(declared.state.global.examples).toStrictEqual([]);
    expect(declared.modules.map((module) => module.name)).toStrictEqual(
      schemaFirst.modules.map((module) => module.name),
    );
    expect(declared.modules[0].operations).toHaveLength(
      schemaFirst.modules[0].operations.length,
    );

    expect(declared.state.global.schema).toBe(
      `${schemaFirst.state.global.schema}\n`,
    );
    expect(declared.state.local.schema).toBe(
      `${schemaFirst.state.local.schema}\n`,
    );
    for (const [index, operation] of declared.modules[0].operations.entries()) {
      const equivalent = schemaFirst.modules[0].operations[index];
      expect(operation.name).toBe(equivalent.name);
      expect(operation.schema).toBe(`${equivalent.schema ?? ""}\n`);
      expect(operation.scope).toBe(equivalent.scope);
      expect(operation.errors).toStrictEqual(equivalent.errors);
      expect(operation.examples).toStrictEqual(equivalent.examples);
    }

    const divergences = declared.modules.flatMap((module, moduleIndex) => {
      const equivalent = schemaFirst.modules[moduleIndex];
      return [
        {
          field: "module.description",
          declared: module.description,
          schemaFirst: equivalent.description,
        },
        ...module.operations.map((operation, operationIndex) => ({
          field: "operation.template",
          declared: operation.template,
          schemaFirst: equivalent.operations[operationIndex].template,
        })),
      ];
    });
    expect(divergences).toStrictEqual([
      {
        field: "module.description",
        declared: null,
        schemaFirst: "",
      },
      { field: "operation.template", declared: null, schemaFirst: "" },
      { field: "operation.template", declared: null, schemaFirst: "" },
      { field: "operation.template", declared: null, schemaFirst: "" },
      { field: "operation.template", declared: null, schemaFirst: "" },
    ]);
  });

  it("throws one error for duplicate derived action types", () => {
    const model = defineDocumentModel({
      id: "test/duplicate",
      name: "Duplicate",
      description: "",
      extension: "d",
      version: 1,
      author: { name: "Powerhouse" },
      scopes: {
        global: {
          schema: ph.object("DuplicateState", {
            fields: { title: ph.String({ required: true }) },
          }),
          initialValue: { title: "" },
        },
        local: { schema: null, initialValue: {} },
      },
    });
    const first = model.module("first", {
      operations: ({ global }) => ({
        setTitle: global({
          input: ph.input({ fields: { title: ph.String({ required: true }) } }),
          reduce() {},
        }),
      }),
    });
    const second = model.module("second", {
      operations: ({ global }) => ({
        setTitle: global({
          input: ph.input({ fields: { title: ph.String({ required: true }) } }),
          reduce() {},
        }),
      }),
    });
    const diagnostics = diagnosticsOf(() =>
      model.version({ modules: [first, second] }),
    );
    expect(
      diagnostics.filter(
        (diagnostic) => diagnostic.code === "PH-DM-DUPLICATE-ACTION",
      ),
    ).toHaveLength(1);
  });

  it("exports the four type helpers with literal narrowing", () => {
    expectTypeOf<GlobalStateOf<typeof Invoice>>().not.toBeNever();
    expectTypeOf<GlobalStateOf<typeof Invoice>>().toHaveProperty("lineItems");
    expectTypeOf<GlobalStateOf<typeof Invoice>["status"]>().toEqualTypeOf<
      "DRAFT" | "ISSUED" | "PAID" | "VOID"
    >();
    expectTypeOf<LocalStateOf<typeof Invoice>>().not.toBeNever();
    expectTypeOf<LocalStateOf<typeof Invoice>>().toHaveProperty("draftNote");
    expectTypeOf<DocumentOf<typeof Invoice>>().not.toBeNever();
    expectTypeOf<DocumentOf<typeof Invoice>>().toHaveProperty("header");
    expectTypeOf<DocumentOf<typeof Invoice>>().toHaveProperty("state");
    expectTypeOf<ActionOf<typeof Invoice>>().not.toBeNever();
    expectTypeOf<ActionOf<typeof Invoice>>().toHaveProperty("type");
    expectTypeOf(Invoice.actions.addLineItem).parameter(0).toMatchTypeOf<{
      id: string;
      description: string;
      quantity: number;
      unitPrice: number;
    }>();
    expectTypeOf(Invoice.actions.issue).returns.toHaveProperty("scope");
    const issued = Invoice.actions.issue({ issuedAt: "2026-01-01T00:00:00Z" });
    expectTypeOf(issued.scope).toEqualTypeOf<"global">();
    const noted = Invoice.actions.setDraftNote({ note: "hi" });
    expectTypeOf(noted.scope).toEqualTypeOf<"local">();
  });

  it("refuses a value that is not a definition token", () => {
    expect(
      diagnosticsOf(() =>
        materialize({
          kind: "powerhouse.document-model-version",
          version: 1,
          documentType: "test/forged",
        }),
      ).map(({ code, path, received }) => ({ code, path, received })),
    ).toStrictEqual([
      {
        code: "PH-DM-DECLARATION-INVALID",
        path: [],
        received: "object",
      },
    ]);
  });

  it("refuses a candidate without reading its members", () => {
    const candidate = {
      get kind(): string {
        throw new Error("kind was read");
      },
    };
    expect(
      diagnosticsOf(() => materialize(candidate as never)).map(
        ({ code, received }) => ({ code, received }),
      ),
    ).toStrictEqual([
      { code: "PH-DM-DECLARATION-INVALID", received: "object" },
    ]);
  });
});
