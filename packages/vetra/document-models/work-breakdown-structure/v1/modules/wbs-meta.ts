import {
  ClearFeatureInput,
  ClearWbsDescriptionInput,
  ClearWbsNameInput,
  SetFeatureInput,
  SetWbsDescriptionInput,
  SetWbsNameInput,
  UpdateFeatureSnippetInput,
  workBreakdownStructureModel,
} from "../definition.js";
import { FeatureNotSetError } from "../errors.js";

export const workBreakdownStructureWbsMeta = workBreakdownStructureModel.module(
  "wbs_meta",
  {
    description: "Set the WBS name, description, and cached Feature reference.",
    operations: (scopes) => ({
      setWbsName: scopes.global({
        description: "Set the WBS name.",
        input: SetWbsNameInput,
        reduce(state, input) {
          state.name = input.name;
        },
      }),
      clearWbsName: scopes.global({
        description: "Clear the WBS name.",
        input: ClearWbsNameInput,
        reduce(state) {
          state.name = null;
        },
      }),
      setWbsDescription: scopes.global({
        description: "Set the WBS description.",
        input: SetWbsDescriptionInput,
        reduce(state, input) {
          state.description = input.description;
        },
      }),
      clearWbsDescription: scopes.global({
        description: "Clear the WBS description.",
        input: ClearWbsDescriptionInput,
        reduce(state) {
          state.description = null;
        },
      }),
      setFeature: scopes.global({
        description: "Set the cached Feature reference this WBS breaks down.",
        input: SetFeatureInput,
        reduce(state, input) {
          state.feature = {
            documentId: input.documentId,
            name: input.name ?? null,
            status: input.status ?? null,
          };
        },
      }),
      updateFeatureSnippet: scopes.global({
        description: "Refresh the cached Feature name/status.",
        input: UpdateFeatureSnippetInput,
        errors: [FeatureNotSetError],
        reduce(state, input) {
          if (!state.feature) {
            throw new FeatureNotSetError("No Feature reference is set.");
          }
          if (input.name) state.feature.name = input.name;
          if (input.status) state.feature.status = input.status;
        },
      }),
      clearFeature: scopes.global({
        description: "Clear the Feature reference.",
        input: ClearFeatureInput,
        reduce(state) {
          state.feature = null;
        },
      }),
    }),
  },
);
