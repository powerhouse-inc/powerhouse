import {
  AddEvidenceInput,
  featureModel,
  RemoveEvidenceInput,
  UpdateEvidenceInput,
} from "../definition.js";
import { DuplicateEvidenceIdError, EvidenceNotFoundError } from "../errors.js";

import { insertItem } from "../reorder.js";

export const featureEvidence = featureModel.module("evidence", {
  description: "Manage source-tagged evidence supporting the bet.",
  operations: (scopes) => ({
    addEvidence: scopes.global({
      description: "Add a piece of source-tagged evidence.",
      input: AddEvidenceInput,
      errors: [DuplicateEvidenceIdError],
      reduce(state, input) {
        if (state.evidence.some((e) => e.id === input.id)) {
          throw new DuplicateEvidenceIdError(
            `Evidence ${input.id} already exists.`,
          );
        }
        insertItem(
          state.evidence,
          {
            id: input.id,
            source: input.source,
            content: input.content,
            recordedAt: input.recordedAt ?? null,
          },
          input.insertBefore ?? null,
        );
      },
    }),
    updateEvidence: scopes.global({
      description: "Update a piece of evidence.",
      input: UpdateEvidenceInput,
      errors: [EvidenceNotFoundError],
      reduce(state, input) {
        const evidence = state.evidence.find((e) => e.id === input.id);
        if (!evidence) {
          throw new EvidenceNotFoundError(`Evidence ${input.id} not found.`);
        }
        if (input.source) evidence.source = input.source;
        if (input.content) evidence.content = input.content;
        if (input.recordedAt) evidence.recordedAt = input.recordedAt;
      },
    }),
    removeEvidence: scopes.global({
      description: "Remove a piece of evidence.",
      input: RemoveEvidenceInput,
      reduce(state, input) {
        const index = state.evidence.findIndex((e) => e.id === input.id);
        if (index === -1) {
          throw new EvidenceNotFoundError(`Evidence ${input.id} not found.`);
        }
        state.evidence.splice(index, 1);
      },
    }),
  }),
});
