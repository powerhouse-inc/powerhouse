import {
  AddConstraintInput,
  problemSheetModel,
  RemoveConstraintInput,
  ReorderConstraintsInput,
  UpdateConstraintInput,
} from "../definition.js";
import {
  ConstraintNotFoundError,
  DuplicateConstraintIdError,
} from "../errors.js";

import { insertItem, reorderById } from "../reorder.js";

export const problemSheetConstraints = problemSheetModel.module("constraints", {
  description: "Manage environmental constraints on the job.",
  operations: (scopes) => ({
    addConstraint: scopes.global({
      description: "Add a constraint, optionally before another constraint.",
      input: AddConstraintInput,
      errors: [DuplicateConstraintIdError],
      reduce(state, input) {
        if (state.constraints.some((c) => c.id === input.id)) {
          throw new DuplicateConstraintIdError(
            `Constraint ${input.id} already exists.`,
          );
        }
        insertItem(
          state.constraints,
          {
            id: input.id,
            description: input.description,
            severity: input.severity,
            notes: input.notes ?? null,
          },
          input.insertBefore ?? null,
        );
      },
    }),
    updateConstraint: scopes.global({
      description: "Update a constraint's fields.",
      input: UpdateConstraintInput,
      errors: [ConstraintNotFoundError],
      reduce(state, input) {
        const constraint = state.constraints.find((c) => c.id === input.id);
        if (!constraint) {
          throw new ConstraintNotFoundError(
            `Constraint ${input.id} not found.`,
          );
        }
        if (input.description) {
          constraint.description = input.description;
        }
        if (input.severity) constraint.severity = input.severity;
        if (input.notes) constraint.notes = input.notes;
      },
    }),
    removeConstraint: scopes.global({
      description: "Remove a constraint.",
      input: RemoveConstraintInput,
      reduce(state, input) {
        const index = state.constraints.findIndex((c) => c.id === input.id);
        if (index === -1) {
          throw new ConstraintNotFoundError(
            `Constraint ${input.id} not found.`,
          );
        }
        state.constraints.splice(index, 1);
      },
    }),
    reorderConstraints: scopes.global({
      description:
        "Reorder constraints by moving the given ids before an anchor (or to the end when null).",
      input: ReorderConstraintsInput,
      reduce(state, input) {
        for (const id of input.ids) {
          if (!state.constraints.some((c) => c.id === id)) {
            throw new ConstraintNotFoundError(`Constraint ${id} not found.`);
          }
        }
        reorderById(state.constraints, input.ids, input.insertBefore ?? null);
      },
    }),
  }),
});
