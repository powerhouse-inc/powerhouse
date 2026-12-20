import {
  AddOutcomeInput,
  ClearOutcomeMetricInput,
  ClearOutcomeRoleInput,
  ClearOutcomeStepInput,
  problemSheetModel,
  RemoveOutcomeInput,
  ReorderOutcomesInput,
  UpdateOutcomeInput,
} from "../definition.js";
import { DuplicateOutcomeIdError, OutcomeNotFoundError } from "../errors.js";

import { insertItem, reorderById } from "../reorder.js";

export const problemSheetOutcomes = problemSheetModel.module("outcomes", {
  description: "Manage the universal, segment-agnostic outcome list.",
  operations: (scopes) => ({
    addOutcome: scopes.global({
      description: "Add an outcome, optionally before another outcome.",
      input: AddOutcomeInput,
      errors: [DuplicateOutcomeIdError],
      reduce(state, input) {
        if (state.outcomes.some((o) => o.id === input.id)) {
          throw new DuplicateOutcomeIdError(
            `Outcome ${input.id} already exists.`,
          );
        }
        insertItem(
          state.outcomes,
          {
            id: input.id,
            direction: input.direction,
            object: input.object,
            scope: input.scope,
            metric: input.metric ?? null,
            clarifier: input.clarifier ?? null,
            role: input.role ?? null,
            relatedStep: input.relatedStep ?? null,
            notes: input.notes ?? null,
          },
          input.insertBefore ?? null,
        );
      },
    }),
    updateOutcome: scopes.global({
      description: "Update an outcome's fields.",
      input: UpdateOutcomeInput,
      errors: [OutcomeNotFoundError],
      reduce(state, input) {
        const outcome = state.outcomes.find((o) => o.id === input.id);
        if (!outcome) {
          throw new OutcomeNotFoundError(`Outcome ${input.id} not found.`);
        }
        if (input.direction) outcome.direction = input.direction;
        if (input.object) outcome.object = input.object;
        if (input.scope) outcome.scope = input.scope;
        if (input.metric) outcome.metric = input.metric;
        if (input.clarifier) outcome.clarifier = input.clarifier;
        if (input.role) outcome.role = input.role;
        if (input.relatedStep) outcome.relatedStep = input.relatedStep;
        if (input.notes) outcome.notes = input.notes;
      },
    }),
    removeOutcome: scopes.global({
      description: "Remove an outcome.",
      input: RemoveOutcomeInput,
      reduce(state, input) {
        const index = state.outcomes.findIndex((o) => o.id === input.id);
        if (index === -1) {
          throw new OutcomeNotFoundError(`Outcome ${input.id} not found.`);
        }
        state.outcomes.splice(index, 1);
      },
    }),
    reorderOutcomes: scopes.global({
      description:
        "Reorder outcomes by moving the given ids before an anchor (or to the end when null).",
      input: ReorderOutcomesInput,
      reduce(state, input) {
        for (const id of input.ids) {
          if (!state.outcomes.some((o) => o.id === id)) {
            throw new OutcomeNotFoundError(`Outcome ${id} not found.`);
          }
        }
        reorderById(state.outcomes, input.ids, input.insertBefore ?? null);
      },
    }),
    clearOutcomeMetric: scopes.global({
      description: "Clear an outcome's metric.",
      input: ClearOutcomeMetricInput,
      reduce(state, input) {
        const outcome = state.outcomes.find((o) => o.id === input.id);
        if (!outcome) {
          throw new OutcomeNotFoundError(`Outcome ${input.id} not found.`);
        }
        outcome.metric = null;
      },
    }),
    clearOutcomeRole: scopes.global({
      description: "Clear an outcome's role reference.",
      input: ClearOutcomeRoleInput,
      reduce(state, input) {
        const outcome = state.outcomes.find((o) => o.id === input.id);
        if (!outcome) {
          throw new OutcomeNotFoundError(`Outcome ${input.id} not found.`);
        }
        outcome.role = null;
      },
    }),
    clearOutcomeStep: scopes.global({
      description: "Clear an outcome's related-step reference.",
      input: ClearOutcomeStepInput,
      reduce(state, input) {
        const outcome = state.outcomes.find((o) => o.id === input.id);
        if (!outcome) {
          throw new OutcomeNotFoundError(`Outcome ${input.id} not found.`);
        }
        outcome.relatedStep = null;
      },
    }),
  }),
});
