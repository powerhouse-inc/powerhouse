import {
  AddSuggestionInput,
  audienceSheetModel,
  RemoveSuggestionInput,
  ResolveSuggestionInput,
  SetReadyForFeedbackInput,
} from "../definition.js";
import {
  DuplicateSuggestionIdError,
  SuggestionAlreadyResolvedError,
  SuggestionNotFoundError,
} from "../errors.js";

export const audienceSheetAgentFeedback = audienceSheetModel.module(
  "agent_feedback",
  {
    description: "Builder readiness signal and the agent suggestion workflow.",
    operations: (scopes) => ({
      setReadyForFeedback: scopes.global({
        description: "Set whether the document is open to agent feedback.",
        input: SetReadyForFeedbackInput,
        reduce(state, input) {
          state.agentFeedback.readyForFeedback = input.ready;
        },
      }),
      addSuggestion: scopes.global({
        description: "Add an agent suggestion.",
        input: AddSuggestionInput,
        errors: [DuplicateSuggestionIdError],
        reduce(state, input) {
          if (state.agentFeedback.suggestions.some((s) => s.id === input.id)) {
            throw new DuplicateSuggestionIdError(
              `Suggestion ${input.id} already exists.`,
            );
          }
          state.agentFeedback.suggestions.push({
            id: input.id,
            createdAt: input.createdAt,
            agent: input.agent,
            content: input.content,
            resolution: null,
          });
        },
      }),
      resolveSuggestion: scopes.global({
        description:
          "Resolve a suggestion (accept or dismiss), optionally with a comment.",
        input: ResolveSuggestionInput,
        errors: [SuggestionNotFoundError, SuggestionAlreadyResolvedError],
        reduce(state, input) {
          const suggestion = state.agentFeedback.suggestions.find(
            (s) => s.id === input.id,
          );
          if (!suggestion) {
            throw new SuggestionNotFoundError(
              `Suggestion ${input.id} not found.`,
            );
          }
          if (suggestion.resolution) {
            throw new SuggestionAlreadyResolvedError(
              `Suggestion ${input.id} is already resolved.`,
            );
          }
          suggestion.resolution = {
            resolvedAt: input.resolvedAt,
            decision: input.decision,
            comment: input.comment ?? null,
            changeApplied: input.changeApplied,
          };
        },
      }),
      removeSuggestion: scopes.global({
        description: "Remove a suggestion.",
        input: RemoveSuggestionInput,
        reduce(state, input) {
          const index = state.agentFeedback.suggestions.findIndex(
            (s) => s.id === input.id,
          );
          if (index === -1) {
            throw new SuggestionNotFoundError(
              `Suggestion ${input.id} not found.`,
            );
          }
          state.agentFeedback.suggestions.splice(index, 1);
        },
      }),
    }),
  },
);
