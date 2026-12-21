import {
  ClearEstimatesInput,
  ClearExpectedEffectInput,
  ClearFeatureNameInput,
  ClearNotesInput,
  ClearPremiseInput,
  ClearReasoningInput,
  ClearSummaryInput,
  ClearTargetReleaseInput,
  featureModel,
  SetConfidenceInput,
  SetEffortInput,
  SetExpectedEffectInput,
  SetFeatureNameInput,
  SetImpactInput,
  SetNotesInput,
  SetPremiseInput,
  SetReasoningInput,
  SetScopeInput,
  SetSummaryInput,
  SetTargetReleaseInput,
} from "../definition.js";

export const featureDefinition = featureModel.module("definition", {
  description:
    "Set the bet fields (name, summary, scope, premise, expected effect, reasoning, notes, target release) and coarse estimates.",
  operations: (scopes) => ({
    setFeatureName: scopes.global({
      description: "Set the feature name.",
      input: SetFeatureNameInput,
      reduce(state, input) {
        state.name = input.name;
      },
    }),
    clearFeatureName: scopes.global({
      description: "Clear the feature name.",
      input: ClearFeatureNameInput,
      reduce(state) {
        state.name = null;
      },
    }),
    setSummary: scopes.global({
      description: "Set the one-line summary.",
      input: SetSummaryInput,
      reduce(state, input) {
        state.summary = input.summary;
      },
    }),
    clearSummary: scopes.global({
      description: "Clear the summary.",
      input: ClearSummaryInput,
      reduce(state) {
        state.summary = null;
      },
    }),
    setScope: scopes.global({
      description: "Set the feature scope.",
      input: SetScopeInput,
      reduce(state, input) {
        state.scope = input.scope;
      },
    }),
    setPremise: scopes.global({
      description: "Set the premise (what the feature does for the customer).",
      input: SetPremiseInput,
      reduce(state, input) {
        state.premise = input.premise;
      },
    }),
    clearPremise: scopes.global({
      description: "Clear the premise.",
      input: ClearPremiseInput,
      reduce(state) {
        state.premise = null;
      },
    }),
    setExpectedEffect: scopes.global({
      description:
        "Set the expected effect (what changes if the feature ships).",
      input: SetExpectedEffectInput,
      reduce(state, input) {
        state.expectedEffect = input.expectedEffect;
      },
    }),
    clearExpectedEffect: scopes.global({
      description: "Clear the expected effect.",
      input: ClearExpectedEffectInput,
      reduce(state) {
        state.expectedEffect = null;
      },
    }),
    setReasoning: scopes.global({
      description: "Set the causal reasoning being tested.",
      input: SetReasoningInput,
      reduce(state, input) {
        state.reasoning = input.reasoning;
      },
    }),
    clearReasoning: scopes.global({
      description: "Clear the reasoning.",
      input: ClearReasoningInput,
      reduce(state) {
        state.reasoning = null;
      },
    }),
    setNotes: scopes.global({
      description: "Set free-form notes.",
      input: SetNotesInput,
      reduce(state, input) {
        state.notes = input.notes;
      },
    }),
    clearNotes: scopes.global({
      description: "Clear the notes.",
      input: ClearNotesInput,
      reduce(state) {
        state.notes = null;
      },
    }),
    setTargetRelease: scopes.global({
      description: "Set the free-form target release tag.",
      input: SetTargetReleaseInput,
      reduce(state, input) {
        state.targetRelease = input.targetRelease;
      },
    }),
    clearTargetRelease: scopes.global({
      description: "Clear the target release tag.",
      input: ClearTargetReleaseInput,
      reduce(state) {
        state.targetRelease = null;
      },
    }),
    setConfidence: scopes.global({
      description: "Set the confidence estimate.",
      input: SetConfidenceInput,
      reduce(state, input) {
        state.confidence = input.confidence;
      },
    }),
    setEffort: scopes.global({
      description: "Set the effort estimate.",
      input: SetEffortInput,
      reduce(state, input) {
        state.effort = input.effort;
      },
    }),
    setImpact: scopes.global({
      description: "Set the impact estimate.",
      input: SetImpactInput,
      reduce(state, input) {
        state.impact = input.impact;
      },
    }),
    clearEstimates: scopes.global({
      description: "Clear the confidence, effort, and impact estimates.",
      input: ClearEstimatesInput,
      reduce(state) {
        state.confidence = null;
        state.effort = null;
        state.impact = null;
      },
    }),
  }),
});
