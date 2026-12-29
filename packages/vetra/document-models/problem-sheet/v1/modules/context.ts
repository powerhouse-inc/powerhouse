import {
  ClearContextInput,
  problemSheetModel,
  SetContextInput,
} from "../definition.js";

export const problemSheetContext = problemSheetModel.module("context", {
  description: "Set and clear the freeform context narrative.",
  operations: (scopes) => ({
    setContext: scopes.global({
      description: "Set the freeform context narrative.",
      input: SetContextInput,
      reduce(state, input) {
        state.context = input.context;
      },
    }),
    clearContext: scopes.global({
      description: "Clear the context narrative.",
      input: ClearContextInput,
      reduce(state) {
        state.context = null;
      },
    }),
  }),
});
