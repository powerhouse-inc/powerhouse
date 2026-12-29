// Type cases for an operation's input. Every @ts-expect-error line is a
// must-fail case: if it compiles, the directive itself is reported (TS2578).
import {
  type InputDescriptor,
  type ModelOperationToken,
  ph,
} from "document-model";
import { Inputs, Item, model } from "./consumer.js";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
declare function same<_Check extends true>(): void;

type InputOfCreator<T extends (...args: never[]) => { input: unknown }> =
  ReturnType<T>["input"];
same<
  Equal<
    InputOfCreator<typeof Inputs.actions.plain>,
    InputOfCreator<typeof Inputs.actions.wrapped>
  >
>();

Inputs.actions.plain({ id: "1" });
Inputs.actions.plain({ id: "1", count: 2, tags: ["a"] });
Inputs.actions.empty();
// @ts-expect-error id is required
Inputs.actions.plain({});
// @ts-expect-error count is a number
Inputs.actions.plain({ id: "1", count: "2" });

type Global = Parameters<
  Parameters<typeof model.module>[1]["operations"]
>[0]["global"];
const named = <const T extends InputDescriptor>(
  global: Global,
  input: T,
): ModelOperationToken<T, "global"> => global({ input, reduce() {} });

model.module("cases", {
  operations: ({ global }) => ({
    helper: named(global, ph.input({ fields: { id: ph.OID() } })),
    reused: global({
      input: Item.fields,
      reduce(_state, input) {
        same<Equal<typeof input.id, string>>();
        // @ts-expect-error not a field of the input
        void input.other;
      },
    }),
    // @ts-expect-error null is not an input
    nullInput: global({ input: null, reduce() {} }),
    // @ts-expect-error a type is not an object of fields
    type: global({ input: Item, reduce() {} }),
    // @ts-expect-error fields is an option of ph.input
    options: global({ input: { fields: { id: ph.OID() } }, reduce() {} }),
    // @ts-expect-error description is an option of ph.input
    described: global({ input: { description: "d" }, reduce() {} }),
    // @ts-expect-error a field cannot declare its own fields
    nested: global({ input: { item: { id: ph.OID() } }, reduce() {} }),
    // @ts-expect-error a scalar has to be called
    uncalled: global({ input: { id: ph.OID }, reduce() {} }),
  }),
});
