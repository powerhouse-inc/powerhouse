import { describe, expect, it } from "vitest";
import {
  type ActionOf,
  defineDocumentModel,
  materialize,
  ph,
} from "../../../src/definition/index.js";
import { diagnosticsOf } from "../helpers/diagnostics.js";

const LimitReached = ph.error("LimitReached", {
  description: "The counter is at its limit.",
  template: "",
});
const Unauthorized = ph.error("Unauthorized");

function context() {
  return defineDocumentModel({
    id: "test/errors",
    name: "Errors",
    description: "",
    extension: "err",
    version: 1,
    author: { name: "Powerhouse" },
    scopes: {
      global: {
        schema: ph.object("ErrorsState", {
          fields: { count: ph.Int({ required: true }) },
        }),
        initialValue: { count: 0 },
      },
    },
  });
}

const by = () => ph.input({ fields: { by: ph.Int({ required: true }) } });

const seen: Record<string, Record<string, unknown>> = {};

const model = context();
const counters = model.module("counters", {
  operations: ({ global }) => ({
    increment: global({
      input: by(),
      errors: [LimitReached, Unauthorized],
      reduce(state, input, { errors }) {
        seen.increment = { ...errors };
        if (input.by > 10) throw new errors.LimitReached();
        if (input.by < 0) {
          throw new errors.Unauthorized("negative steps are not allowed");
        }
        state.count += input.by;
      },
    }),
    decrement: global({
      input: by(),
      errors: [LimitReached.describe("The counter is at zero.")],
      reduce(state, input, { errors }) {
        seen.decrement = { ...errors };
        state.count -= input.by;
      },
    }),
    reset: global({
      input: ph.input({ fields: {} }),
      errors: [Unauthorized],
      reduce(state) {
        state.count = 0;
      },
    }),
  }),
});

const Errors = materialize(model.version({ modules: [counters] }));

function dispatch(action: ActionOf<typeof Errors>) {
  return Errors.reducer(Errors.utils.createDocument(), action);
}

describe("operation errors", () => {
  it("stores one entry with its own id under every operation, in list order", () => {
    const operations =
      Errors.definition.specifications[0]!.modules[0]!.operations;
    expect(operations.map(({ errors }) => errors)).toStrictEqual([
      [
        {
          id: "09053ebe-8890-510d-b01d-757a009587ec",
          key: "LimitReached",
          code: "LIMIT_REACHED",
          name: "LimitReached",
          description: "The counter is at its limit.",
          template: "",
        },
        {
          id: "0b394eef-d3ca-5dd8-a7a8-9f6ccc0dd430",
          key: "Unauthorized",
          code: "UNAUTHORIZED",
          name: "Unauthorized",
          description: null,
          template: null,
        },
      ],
      [
        {
          id: "c35a32c2-8551-5cd4-9344-079bfb1153f5",
          key: "LimitReached",
          code: "LIMIT_REACHED",
          name: "LimitReached",
          description: "The counter is at zero.",
          template: "",
        },
      ],
      [
        {
          id: "c1e7e5f3-aecd-5b5c-bf1e-154cebc42ba8",
          key: "Unauthorized",
          code: "UNAUTHORIZED",
          name: "Unauthorized",
          description: null,
          template: null,
        },
      ],
    ]);
  });

  it("serves null and an empty template distinctly", () => {
    const [increment] =
      Errors.documentModel.global.specifications[0]!.modules[0]!.operations;
    expect(increment!.errors.map(({ template }) => template)).toStrictEqual([
      "",
      null,
    ]);
  });

  it("gives each reducer only the classes its operation lists", () => {
    dispatch(Errors.actions.increment({ by: 1 }));
    dispatch(Errors.actions.decrement({ by: 0 }));
    expect(seen.increment).toStrictEqual({ LimitReached, Unauthorized });
    expect(seen.decrement).toStrictEqual({ LimitReached });
  });

  it.each([
    [
      "the default message",
      11,
      {
        error: "LimitReached",
        errorName: "LimitReached",
        errorCode: "LIMIT_REACHED",
      },
    ],
    [
      "an explicit message",
      -1,
      {
        error: "negative steps are not allowed",
        errorName: "Unauthorized",
        errorCode: "UNAUTHORIZED",
      },
    ],
  ])("records the name, the code and %s", (_label, by, recorded) => {
    const document = dispatch(Errors.actions.increment({ by }));
    expect(document.operations.global.at(-1)).toMatchObject(recorded);
    expect(document.state.global.count).toBe(0);
  });
});

describe("an operation whose errors is not a list", () => {
  type Config = { readonly errors: unknown; readonly template?: unknown };

  function diagnose(operations: Readonly<Record<string, Config>>) {
    return diagnosticsOf(() =>
      context().module("counters", {
        operations: ({ global }) =>
          Object.fromEntries(
            Object.entries(operations).map(([key, config]) => [
              key,
              global({
                input: ph.input({ fields: {} }),
                ...(config as object),
                reduce() {},
              }),
            ]),
          ),
      }),
    );
  }

  it("refuses every record of a module in one diagnostic", () => {
    const diagnostics = diagnose({
      listed: { errors: [LimitReached] },
      first: { errors: { LimitReached: { code: "LIMIT" } } },
      second: { errors: {} },
    });
    expect(diagnostics).toStrictEqual([
      {
        code: "PH-DM-DECLARATION-INVALID",
        severity: "error",
        phase: "definition",
        definition: { kind: "document-model", key: "test/errors", version: 1 },
        path: ["module", "operations", "first", "errors"],
        message:
          'An operation\'s errors must be a list of ph.error classes, and these operations declare a record: "first", "second".',
        expected: "errors: [ItemNotFound]",
        received: "object",
        repair:
          "Run ph migrate --document-models to rewrite them, or declare each error with ph.error and list its class, as in errors: [ItemNotFound].",
      },
    ]);
  });

  it("refuses the records of each module at its own module() call", () => {
    for (const operation of ["first", "second"]) {
      expect(
        diagnose({ [operation]: { errors: { LimitReached: {} } } }).map(
          ({ path }) => path,
        ),
      ).toStrictEqual([["module", "operations", operation, "errors"]]);
    }
  });

  it("reports the other mistakes of the same operation once", () => {
    expect(
      diagnose({
        "not-a-name": { errors: { LimitReached: {} }, template: 1 },
      }).map(({ path }) => path.join(".")),
    ).toStrictEqual([
      "module.operations.not-a-name",
      "module.operations.not-a-name.errors",
      "operations.template",
    ]);
  });

  it.each([
    ["a string", "LimitReached", "string"],
    ["null", null, "null"],
    ["one class", LimitReached, "function"],
    ["one describe() listing", LimitReached.describe("At zero."), "object"],
  ])("asks for a list, not a migration, for %s", (_label, errors, received) => {
    const diagnostics = diagnose({ op: { errors } });
    expect(diagnostics).toMatchObject([
      {
        code: "PH-DM-DECLARATION-INVALID",
        path: ["operations", "errors"],
        message: "An operation's errors must be a list.",
        received,
      },
    ]);
    expect(diagnostics[0]!.repair).not.toContain("ph migrate");
  });
});
