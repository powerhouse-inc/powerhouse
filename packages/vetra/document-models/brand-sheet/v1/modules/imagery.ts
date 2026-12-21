import {
  AddImageryReferenceInput,
  brandSheetModel,
  ClearImageryDirectionInput,
  RemoveImageryReferenceInput,
  ReorderImageryReferencesInput,
  SetImageryDirectionInput,
  SetImageryGuidanceInput,
} from "../definition.js";
import {
  DuplicateImageReferenceIdError,
  ImageReferenceNotFoundError,
} from "../errors.js";

import { insertItem, reorderById } from "../reorder.js";
import type { ModelState } from "document-model";
import type * as declared from "../definition.js";

type BrandSheetGlobalState = ModelState<
  typeof declared.BrandSheetState,
  null
>["global"];
type Imagery = NonNullable<BrandSheetGlobalState["imagery"]>;

function getOrCreateImagery(state: BrandSheetGlobalState): Imagery {
  if (!state.imagery) {
    state.imagery = { direction: null, include: [], avoid: [], references: [] };
  }
  return state.imagery;
}

export const brandSheetImagery = brandSheetModel.module("imagery", {
  description:
    "Define imagery direction, include/avoid guidance, and reference images.",
  operations: (scopes) => ({
    setImageryDirection: scopes.global({
      description:
        "Set the imagery direction (creates the imagery block if absent).",
      input: SetImageryDirectionInput,
      reduce(state, input) {
        getOrCreateImagery(state).direction = input.direction;
      },
    }),
    clearImageryDirection: scopes.global({
      description: "Clear the imagery direction.",
      input: ClearImageryDirectionInput,
      reduce(state) {
        if (state.imagery) state.imagery.direction = null;
      },
    }),
    setImageryGuidance: scopes.global({
      description:
        "Set the imagery include/avoid guidance lists (creates the imagery block if absent).",
      input: SetImageryGuidanceInput,
      reduce(state, input) {
        const imagery = getOrCreateImagery(state);
        imagery.include = input.include;
        imagery.avoid = input.avoid;
      },
    }),
    addImageryReference: scopes.global({
      description:
        "Add a reference image (inline base64 and/or URL), creating the imagery block if absent.",
      input: AddImageryReferenceInput,
      errors: [DuplicateImageReferenceIdError],
      reduce(state, input) {
        const imagery = getOrCreateImagery(state);
        if (imagery.references.some((r) => r.id === input.id)) {
          throw new DuplicateImageReferenceIdError(
            `Image reference ${input.id} already exists.`,
          );
        }
        insertItem(
          imagery.references,
          {
            id: input.id,
            data: input.data ?? null,
            mediaType: input.mediaType ?? null,
            filename: input.filename ?? null,
            url: input.url ?? null,
          },
          input.insertBefore ?? null,
        );
      },
    }),
    removeImageryReference: scopes.global({
      description: "Remove a reference image.",
      input: RemoveImageryReferenceInput,
      errors: [ImageReferenceNotFoundError],
      reduce(state, input) {
        const references = state.imagery?.references ?? [];
        const index = references.findIndex((r) => r.id === input.id);
        if (index === -1) {
          throw new ImageReferenceNotFoundError(
            `Image reference ${input.id} not found.`,
          );
        }
        references.splice(index, 1);
      },
    }),
    reorderImageryReferences: scopes.global({
      description:
        "Reorder reference images by moving the given ids before an anchor (or to the end when null).",
      input: ReorderImageryReferencesInput,
      reduce(state, input) {
        const references = state.imagery?.references ?? [];
        for (const id of input.ids) {
          if (!references.some((r) => r.id === id)) {
            throw new ImageReferenceNotFoundError(
              `Image reference ${id} not found.`,
            );
          }
        }
        reorderById(references, input.ids, input.insertBefore ?? null);
      },
    }),
  }),
});
