import {
  ClearParentFeatureInput,
  ClearRelatedStepInput,
  ClearRoleInput,
  ClearWbsInput,
  featureModel,
  SetParentFeatureInput,
  SetRelatedStepInput,
  SetRoleInput,
  SetWbsInput,
  UpdateParentFeatureSnippetInput,
  UpdateRelatedStepSnippetInput,
  UpdateRoleSnippetInput,
  UpdateWbsSnippetInput,
} from "../definition.js";
import {
  ParentFeatureNotSetError,
  RelatedStepNotSetError,
  RoleNotSetError,
  WbsNotSetError,
} from "../errors.js";

export const featureReferences = featureModel.module("references", {
  description:
    "Set/clear singular cached references: role, related job step, parent feature, and WBS.",
  operations: (scopes) => ({
    setRole: scopes.global({
      description: "Set the cached Problem-Sheet role reference.",
      input: SetRoleInput,
      reduce(state, input) {
        state.role = {
          documentId: input.documentId,
          objectId: input.objectId,
          name: input.name ?? null,
          kind: input.kind ?? null,
        };
      },
    }),
    updateRoleSnippet: scopes.global({
      description: "Refresh the cached role name/kind.",
      input: UpdateRoleSnippetInput,
      errors: [RoleNotSetError],
      reduce(state, input) {
        if (!state.role) throw new RoleNotSetError("No role reference is set.");
        if (input.name) state.role.name = input.name;
        if (input.kind) state.role.kind = input.kind;
      },
    }),
    clearRole: scopes.global({
      description: "Clear the role reference.",
      input: ClearRoleInput,
      reduce(state) {
        state.role = null;
      },
    }),
    setRelatedStep: scopes.global({
      description: "Set the cached Problem-Sheet job-step reference.",
      input: SetRelatedStepInput,
      reduce(state, input) {
        state.relatedStep = {
          documentId: input.documentId,
          objectId: input.objectId,
          name: input.name ?? null,
          category: input.category ?? null,
        };
      },
    }),
    updateRelatedStepSnippet: scopes.global({
      description: "Refresh the cached job-step name/category.",
      input: UpdateRelatedStepSnippetInput,
      errors: [RelatedStepNotSetError],
      reduce(state, input) {
        if (!state.relatedStep) {
          throw new RelatedStepNotSetError("No related-step reference is set.");
        }
        if (input.name) state.relatedStep.name = input.name;
        if (input.category) state.relatedStep.category = input.category;
      },
    }),
    clearRelatedStep: scopes.global({
      description: "Clear the related-step reference.",
      input: ClearRelatedStepInput,
      reduce(state) {
        state.relatedStep = null;
      },
    }),
    setParentFeature: scopes.global({
      description: "Set the cached parent-feature reference.",
      input: SetParentFeatureInput,
      reduce(state, input) {
        state.parentFeature = {
          documentId: input.documentId,
          name: input.name ?? null,
          status: input.status ?? null,
        };
      },
    }),
    updateParentFeatureSnippet: scopes.global({
      description: "Refresh the cached parent-feature name/status.",
      input: UpdateParentFeatureSnippetInput,
      errors: [ParentFeatureNotSetError],
      reduce(state, input) {
        if (!state.parentFeature) {
          throw new ParentFeatureNotSetError(
            "No parent-feature reference is set.",
          );
        }
        if (input.name) state.parentFeature.name = input.name;
        if (input.status) state.parentFeature.status = input.status;
      },
    }),
    clearParentFeature: scopes.global({
      description: "Clear the parent-feature reference.",
      input: ClearParentFeatureInput,
      reduce(state) {
        state.parentFeature = null;
      },
    }),
    setWbs: scopes.global({
      description: "Set the cached WBS reference.",
      input: SetWbsInput,
      reduce(state, input) {
        state.wbs = {
          documentId: input.documentId,
          name: input.name ?? null,
          status: input.status ?? null,
        };
      },
    }),
    updateWbsSnippet: scopes.global({
      description: "Refresh the cached WBS name/status.",
      input: UpdateWbsSnippetInput,
      errors: [WbsNotSetError],
      reduce(state, input) {
        if (!state.wbs) throw new WbsNotSetError("No WBS reference is set.");
        if (input.name) state.wbs.name = input.name;
        if (input.status) state.wbs.status = input.status;
      },
    }),
    clearWbs: scopes.global({
      description: "Clear the WBS reference.",
      input: ClearWbsInput,
      reduce(state) {
        state.wbs = null;
      },
    }),
  }),
});
