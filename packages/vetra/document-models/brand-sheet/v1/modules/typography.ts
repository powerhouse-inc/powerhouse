import {
  AddTypefaceInput,
  brandSheetModel,
  RemoveTypefaceInput,
  ReorderTypefacesInput,
  UpdateTypefaceInput,
} from "../definition.js";
import { DuplicateTypefaceIdError, TypefaceNotFoundError } from "../errors.js";

import { insertItem, reorderById } from "../reorder.js";

export const brandSheetTypography = brandSheetModel.module("typography", {
  description: "Manage typefaces keyed by role.",
  operations: (scopes) => ({
    addTypeface: scopes.global({
      description: "Add a typeface, optionally before another.",
      input: AddTypefaceInput,
      errors: [DuplicateTypefaceIdError],
      reduce(state, input) {
        if (state.typography.some((t) => t.id === input.id)) {
          throw new DuplicateTypefaceIdError(
            `Typeface ${input.id} already exists.`,
          );
        }
        insertItem(
          state.typography,
          {
            id: input.id,
            role: input.role,
            family: input.family,
            alternatives: input.alternatives,
            notes: input.notes ?? null,
          },
          input.insertBefore ?? null,
        );
      },
    }),
    updateTypeface: scopes.global({
      description: "Update a typeface's fields.",
      input: UpdateTypefaceInput,
      errors: [TypefaceNotFoundError],
      reduce(state, input) {
        const typeface = state.typography.find((t) => t.id === input.id);
        if (!typeface) {
          throw new TypefaceNotFoundError(`Typeface ${input.id} not found.`);
        }
        if (input.role) typeface.role = input.role;
        if (input.family) typeface.family = input.family;
        if (input.alternatives) {
          typeface.alternatives = input.alternatives;
        }
        if (input.notes) typeface.notes = input.notes;
      },
    }),
    removeTypeface: scopes.global({
      description: "Remove a typeface.",
      input: RemoveTypefaceInput,
      reduce(state, input) {
        const index = state.typography.findIndex((t) => t.id === input.id);
        if (index === -1) {
          throw new TypefaceNotFoundError(`Typeface ${input.id} not found.`);
        }
        state.typography.splice(index, 1);
      },
    }),
    reorderTypefaces: scopes.global({
      description:
        "Reorder typefaces by moving the given ids before an anchor (or to the end when null).",
      input: ReorderTypefacesInput,
      reduce(state, input) {
        for (const id of input.ids) {
          if (!state.typography.some((t) => t.id === id)) {
            throw new TypefaceNotFoundError(`Typeface ${id} not found.`);
          }
        }
        reorderById(state.typography, input.ids, input.insertBefore ?? null);
      },
    }),
  }),
});
