import {
  brandSheetModel,
  ClearConceptInput,
  ClearMaximInput,
  ClearProductNameInput,
  SetConceptInput,
  SetMaximInput,
  SetProductNameInput,
} from "../definition.js";

export const brandSheetIdentity = brandSheetModel.module("identity", {
  description: "Set and clear the product name, maxim, and concept.",
  operations: (scopes) => ({
    setProductName: scopes.global({
      description: "Set the product name.",
      input: SetProductNameInput,
      reduce(state, input) {
        state.name = input.name;
      },
    }),
    clearProductName: scopes.global({
      description: "Clear the product name.",
      input: ClearProductNameInput,
      reduce(state) {
        state.name = null;
      },
    }),
    setMaxim: scopes.global({
      description: "Set the positioning maxim.",
      input: SetMaximInput,
      reduce(state, input) {
        state.maxim = input.maxim;
      },
    }),
    clearMaxim: scopes.global({
      description: "Clear the positioning maxim.",
      input: ClearMaximInput,
      reduce(state) {
        state.maxim = null;
      },
    }),
    setConcept: scopes.global({
      description: "Set the concept narrative.",
      input: SetConceptInput,
      reduce(state, input) {
        state.concept = input.concept;
      },
    }),
    clearConcept: scopes.global({
      description: "Clear the concept narrative.",
      input: ClearConceptInput,
      reduce(state) {
        state.concept = null;
      },
    }),
  }),
});
