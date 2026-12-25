// Type cases for operations. Every @ts-expect-error line is a must-fail case:
// if it compiles, the directive itself is reported (TS2578).
import {
  defineDocumentModel,
  materialize,
  type ModelOperationToken,
  ph,
} from "document-model";
import { Drive, drive, Tasks, tasks } from "./consumer.js";

type Equal<A, B> =
  (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
    ? true
    : false;
declare function same<_Check extends true>(): void;

// An operation without `input`.
Tasks.actions.clear();
Tasks.actions.clear(undefined);
same<Equal<ReturnType<typeof Tasks.actions.clear>["type"], "CLEAR">>();
same<Equal<ReturnType<typeof Tasks.actions.clear>["scope"], "global">>();
// @ts-expect-error the operation takes no input
Tasks.actions.clear({});
declare const button: {
  onClick: ((event: { readonly currentTarget: object }) => void) | undefined;
};
// @ts-expect-error the event would be recorded as the input
button.onClick = Tasks.actions.clear;

// An operation with an empty `input`.
Tasks.actions.reset();
Tasks.actions.reset({});
// @ts-expect-error the operation's input has no fields
Tasks.actions.reset({ title: "a" });

tasks.module("refused", {
  operations: ({ global }) => ({
    // @ts-expect-error a misspelled option
    misspelled: global({ inpt: { id: ph.OID() }, reduce() {} }),
    // @ts-expect-error an operation of the state declares its reducer
    unreduced: global({}),
    misnamed: global({
      input: { id: ph.OID() },
      // @ts-expect-error the error names this option, not the valid input
      reducer() {},
    }),
  }),
});

// `reduce` gets the exact action, and `null` for an empty state field.
tasks.module("exact", {
  operations: ({ global, local }) => ({
    setTitle: global({
      input: { title: ph.String() },
      reduce(state, input, { action }) {
        same<Equal<typeof action.type, "SET_TITLE">>();
        same<Equal<typeof action.scope, "global">>();
        same<Equal<typeof action.input, typeof input>>();
        same<Equal<typeof state.tags, (string | null)[] | null>>();
        // @ts-expect-error an optional input can be undefined, a state field can't
        state.title = input.title;
      },
    }),
    setNote: local({
      reduce(state, _input, { action }) {
        same<Equal<typeof action.scope, "local">>();
        same<Equal<typeof state.note, string | null>>();
      },
    }),
  }),
});

// An initial value holds `null`, never `undefined`.
defineDocumentModel({
  id: "consumer/initial",
  name: "Initial",
  description: "",
  extension: "initial",
  version: 1,
  author: { name: "Consumer" },
  scopes: {
    global: {
      schema: ph.object("InitialState", { fields: { title: ph.String() } }),
      // @ts-expect-error undefined is not a stored value
      initialValue: { title: undefined },
    },
  },
});

// Operations built outside the map keep compiling.
const outside = tasks.module("outside", {
  operations: ({ global }) => {
    const inVariable = global({
      input: { title: ph.String({ required: true }) },
      reduce(state, input) {
        state.title = input.title;
      },
    });
    const annotated: ModelOperationToken<{}, "global"> = global({
      input: {},
      reduce() {},
    });
    return { inVariable, annotated };
  },
});
const Outside = materialize(tasks.version({ modules: [outside] }));
Outside.actions.inVariable({ title: "a" });
// @ts-expect-error an input is required
Outside.actions.inVariable();
Outside.actions.annotated();

// An exported helper keeps its types in the consumer's declaration files.
Tasks.actions.finish({ title: "a" });
// @ts-expect-error title is required
Tasks.actions.finish({});

// An operation that only some builds declare.
declare const debug: boolean;
const conditional = tasks.module("conditional", {
  operations: ({ global }) => ({
    ...(debug
      ? {
          dump: global({
            input: { title: ph.String({ required: true }) },
            reduce() {},
          }),
        }
      : {}),
  }),
});
const Conditional = materialize(tasks.version({ modules: [conditional] }));
Conditional.actions.dump?.({ title: "a" });

const varying = tasks.module("varying", {
  operations: ({ global }) => ({
    // An operation whose input depends on the build takes either input.
    either: debug
      ? global({
          input: { title: ph.String({ required: true }) },
          reduce() {},
        })
      : global({
          input: { name: ph.String({ required: true }) },
          reduce() {},
        }),
    // Chosen inside the operation, the inputs' fields are not known.
    chosen: global({
      input: debug
        ? { title: ph.String({ required: true }) }
        : { count: ph.Int({ required: true }) },
      reduce() {},
    }),
    // Or takes an input in one build and none in the other.
    optional: debug
      ? global({
          input: { title: ph.String({ required: true }) },
          reduce() {},
        })
      : global({ reduce() {} }),
  }),
});
const Varying = materialize(tasks.version({ modules: [varying] }));
Varying.actions.either({ title: "a" });
Varying.actions.either({ name: "a" });
Varying.actions.chosen({ title: "a" });
// @ts-expect-error an input is required
Varying.actions.chosen();
Varying.actions.optional({ title: "a" });
Varying.actions.optional();

// A type named around an operation doesn't choose its input.
tasks.module("checked", {
  operations: ({ global }) =>
    ({
      wipe: global({
        reduce(_state, input) {
          // @ts-expect-error the operation declares no input
          void input.title;
        },
      }),
    }) satisfies Record<string, ModelOperationToken>,
});

// An input from untyped code is still an input.
declare const untyped: any;
const loose = tasks.module("loose", {
  operations: ({ global }) => ({
    rename: global({
      // oxlint-disable-next-line typescript/no-unsafe-assignment -- the case under test
      input: untyped,
      reduce(_state, input) {
        same<Equal<typeof input, unknown>>();
      },
    }),
  }),
});
const Loose = materialize(tasks.version({ modules: [loose] }));
Loose.actions.rename({ title: "a" });

// Only a platform model that records its actions gets `document`.
Drive.actions.addFolder({ name: "Reports" });
same<Equal<ReturnType<typeof Drive.actions.addFolder>["scope"], "document">>();
drive.module("more", {
  operations: ({ document }) => ({
    // @ts-expect-error a recorded operation has no reducer
    reduced: document({ input: {}, reduce() {} }),
    noInput: document({}),
    // @ts-expect-error a misspelled option
    misspelled: document({ inpt: { id: ph.OID() } }),
  }),
});
tasks.module("records", {
  operations: (builders) => {
    // @ts-expect-error consumer/tasks has no document operations
    void builders.document;
    return {};
  },
});
