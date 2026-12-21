import {
  AddColorInput,
  brandSheetModel,
  RemoveColorInput,
  ReorderColorsInput,
  UpdateColorInput,
} from "../definition.js";
import { ColorNotFoundError, DuplicateColorIdError } from "../errors.js";

import { insertItem, reorderById } from "../reorder.js";

export const brandSheetColors = brandSheetModel.module("colors", {
  description: "Manage the color palette keyed by role.",
  operations: (scopes) => ({
    addColor: scopes.global({
      description: "Add a color to the palette, optionally before another.",
      input: AddColorInput,
      errors: [DuplicateColorIdError],
      reduce(state, input) {
        if (state.colors.some((c) => c.id === input.id)) {
          throw new DuplicateColorIdError(`Color ${input.id} already exists.`);
        }
        insertItem(
          state.colors,
          {
            id: input.id,
            role: input.role,
            name: input.name,
            hex: input.hex,
            usage: input.usage,
          },
          input.insertBefore ?? null,
        );
      },
    }),
    updateColor: scopes.global({
      description: "Update a color's fields.",
      input: UpdateColorInput,
      errors: [ColorNotFoundError],
      reduce(state, input) {
        const color = state.colors.find((c) => c.id === input.id);
        if (!color) {
          throw new ColorNotFoundError(`Color ${input.id} not found.`);
        }
        if (input.role) color.role = input.role;
        if (input.name) color.name = input.name;
        if (input.hex) color.hex = input.hex;
        if (input.usage) color.usage = input.usage;
      },
    }),
    removeColor: scopes.global({
      description: "Remove a color from the palette.",
      input: RemoveColorInput,
      reduce(state, input) {
        const index = state.colors.findIndex((c) => c.id === input.id);
        if (index === -1) {
          throw new ColorNotFoundError(`Color ${input.id} not found.`);
        }
        state.colors.splice(index, 1);
      },
    }),
    reorderColors: scopes.global({
      description:
        "Reorder colors by moving the given ids before an anchor (or to the end when null).",
      input: ReorderColorsInput,
      reduce(state, input) {
        for (const id of input.ids) {
          if (!state.colors.some((c) => c.id === id)) {
            throw new ColorNotFoundError(`Color ${id} not found.`);
          }
        }
        reorderById(state.colors, input.ids, input.insertBefore ?? null);
      },
    }),
  }),
});
