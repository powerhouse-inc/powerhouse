import {
  AddOutcomeTargetInput,
  featureModel,
  RemoveOutcomeTargetInput,
  ReorderOutcomeTargetsInput,
  UpdateOutcomeTargetInput,
  UpdateOutcomeTargetSnippetInput,
} from "../definition.js";
import {
  DuplicateOutcomeTargetIdError,
  OutcomeTargetNotFoundError,
} from "../errors.js";

import { insertItem, reorderById } from "../reorder.js";

export const featureTargets = featureModel.module("targets", {
  description:
    "Manage outcome targets with cached Problem-Sheet outcome snippets.",
  operations: (scopes) => ({
    addOutcomeTarget: scopes.global({
      description:
        "Add an outcome target with a cached Problem-Sheet outcome snippet.",
      input: AddOutcomeTargetInput,
      errors: [DuplicateOutcomeTargetIdError],
      reduce(state, input) {
        if (state.targets.some((t) => t.id === input.id)) {
          throw new DuplicateOutcomeTargetIdError(
            `Outcome target ${input.id} already exists.`,
          );
        }
        insertItem(
          state.targets,
          {
            id: input.id,
            outcome: {
              documentId: input.outcomeDocumentId,
              objectId: input.outcomeObjectId,
              statement: input.outcomeStatement ?? null,
              scope: input.outcomeScope ?? null,
            },
            expectedImportanceChange: input.expectedImportanceChange ?? null,
            expectedSatisfactionChange:
              input.expectedSatisfactionChange ?? null,
            notes: input.notes ?? null,
          },
          input.insertBefore ?? null,
        );
      },
    }),
    updateOutcomeTarget: scopes.global({
      description: "Update an outcome target's projected deltas or notes.",
      input: UpdateOutcomeTargetInput,
      errors: [OutcomeTargetNotFoundError],
      reduce(state, input) {
        const target = state.targets.find((t) => t.id === input.id);
        if (!target) {
          throw new OutcomeTargetNotFoundError(
            `Outcome target ${input.id} not found.`,
          );
        }
        if (
          input.expectedImportanceChange !== undefined &&
          input.expectedImportanceChange !== null
        ) {
          target.expectedImportanceChange = input.expectedImportanceChange;
        }
        if (
          input.expectedSatisfactionChange !== undefined &&
          input.expectedSatisfactionChange !== null
        ) {
          target.expectedSatisfactionChange = input.expectedSatisfactionChange;
        }
        if (input.notes) target.notes = input.notes;
      },
    }),
    updateOutcomeTargetSnippet: scopes.global({
      description:
        "Refresh the cached outcome statement/scope of an outcome target.",
      input: UpdateOutcomeTargetSnippetInput,
      reduce(state, input) {
        const target = state.targets.find((t) => t.id === input.id);
        if (!target) {
          throw new OutcomeTargetNotFoundError(
            `Outcome target ${input.id} not found.`,
          );
        }
        if (input.statement) target.outcome.statement = input.statement;
        if (input.scope) target.outcome.scope = input.scope;
      },
    }),
    removeOutcomeTarget: scopes.global({
      description: "Remove an outcome target.",
      input: RemoveOutcomeTargetInput,
      reduce(state, input) {
        const index = state.targets.findIndex((t) => t.id === input.id);
        if (index === -1) {
          throw new OutcomeTargetNotFoundError(
            `Outcome target ${input.id} not found.`,
          );
        }
        state.targets.splice(index, 1);
      },
    }),
    reorderOutcomeTargets: scopes.global({
      description:
        "Reorder outcome targets by moving the given ids before an anchor (or to the end when null).",
      input: ReorderOutcomeTargetsInput,
      reduce(state, input) {
        for (const id of input.ids) {
          if (!state.targets.some((t) => t.id === id)) {
            throw new OutcomeTargetNotFoundError(
              `Outcome target ${id} not found.`,
            );
          }
        }
        reorderById(state.targets, input.ids, input.insertBefore ?? null);
      },
    }),
  }),
});
