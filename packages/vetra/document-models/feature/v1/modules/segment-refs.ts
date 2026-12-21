import {
  AddSegmentRefInput,
  featureModel,
  RemoveSegmentRefInput,
  ReorderSegmentRefsInput,
  UpdateSegmentRefSnippetInput,
} from "../definition.js";
import {
  DuplicateSegmentRefIdError,
  SegmentRefNotFoundError,
} from "../errors.js";

import { insertItem, reorderById } from "../reorder.js";

export const featureSegmentRefs = featureModel.module("segment_refs", {
  description:
    "Manage cached references to Audience-Sheet segments served by this feature.",
  operations: (scopes) => ({
    addSegmentRef: scopes.global({
      description:
        "Add a cached reference to an Audience-Sheet segment served by this feature.",
      input: AddSegmentRefInput,
      errors: [DuplicateSegmentRefIdError],
      reduce(state, input) {
        if (state.segments.some((s) => s.id === input.id)) {
          throw new DuplicateSegmentRefIdError(
            `Segment reference ${input.id} already exists.`,
          );
        }
        insertItem(
          state.segments,
          {
            id: input.id,
            documentId: input.documentId,
            objectId: input.objectId,
            name: input.name ?? null,
            description: input.description ?? null,
          },
          input.insertBefore ?? null,
        );
      },
    }),
    updateSegmentRefSnippet: scopes.global({
      description:
        "Refresh the cached name/description of a segment reference.",
      input: UpdateSegmentRefSnippetInput,
      errors: [SegmentRefNotFoundError],
      reduce(state, input) {
        const ref = state.segments.find((s) => s.id === input.id);
        if (!ref) {
          throw new SegmentRefNotFoundError(
            `Segment reference ${input.id} not found.`,
          );
        }
        if (input.name) ref.name = input.name;
        if (input.description) ref.description = input.description;
      },
    }),
    removeSegmentRef: scopes.global({
      description: "Remove a segment reference.",
      input: RemoveSegmentRefInput,
      reduce(state, input) {
        const index = state.segments.findIndex((s) => s.id === input.id);
        if (index === -1) {
          throw new SegmentRefNotFoundError(
            `Segment reference ${input.id} not found.`,
          );
        }
        state.segments.splice(index, 1);
      },
    }),
    reorderSegmentRefs: scopes.global({
      description: "Reorder segment references.",
      input: ReorderSegmentRefsInput,
      reduce(state, input) {
        for (const id of input.ids) {
          if (!state.segments.some((s) => s.id === id)) {
            throw new SegmentRefNotFoundError(
              `Segment reference ${id} not found.`,
            );
          }
        }
        reorderById(state.segments, input.ids, input.insertBefore ?? null);
      },
    }),
  }),
});
