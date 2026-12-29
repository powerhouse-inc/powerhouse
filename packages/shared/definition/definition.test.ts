/**
 * The authoring entry used from inside `shared`, by relative path: what a
 * document model that lives in this package writes.
 */
import { describe, expect, expectTypeOf, it } from "vitest";
import {
  defineDocumentModel,
  type GlobalStateOf,
  materialize,
  ph,
} from "./index.js";

const Counter = defineDocumentModel({
  id: "shared/counter",
  name: "Counter",
  description: "",
  extension: "counter",
  version: 1,
  author: { name: "Powerhouse" },
  scopes: {
    global: {
      schema: ph.object("CounterState", {
        fields: { count: ph.Int({ required: true }) },
      }),
      initialValue: { count: 0 },
    },
    local: { schema: null, initialValue: {} },
  },
});

const counting = Counter.module("counting", {
  operations: ({ global }) => ({
    add: global({
      input: ph.input({ fields: { by: ph.Int({ required: true }) } }),
      reduce(state, input) {
        state.count += input.by;
      },
    }),
  }),
});

const counter = materialize(Counter.version({ modules: [counting] }));

describe("the authoring entry, used inside shared", () => {
  it("defines a document model that reduces its own operations", () => {
    expect(counter.documentModel.global.id).toBe("shared/counter");
    expectTypeOf<GlobalStateOf<typeof counter>>().toEqualTypeOf<{
      count: number;
    }>();

    const document = counter.reducer(
      counter.utils.createDocument(),
      counter.actions.add({ by: 3 }),
    );
    expect(document.state.global).toStrictEqual({ count: 3 });
    expect(document.operations.global.map(({ action }) => action.type)).toEqual(
      ["ADD"],
    );
  });
});
