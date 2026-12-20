/**
 * The operation errors of version 1 of powerhouse/audience-sheet.
 * Each operation lists the errors it throws.
 */
import { ph } from "document-model";

export const DuplicateSegmentIdError = ph.error("DuplicateSegmentIdError", {
  code: "DUPLICATE_SEGMENT_ID",
  description: "A segment with this id already exists.",
});

export const SegmentNotFoundError = ph.error("SegmentNotFoundError", {
  code: "SEGMENT_NOT_FOUND",
  description: "No segment with the given id was found.",
});

export const DuplicateSegmentRoleIdError = ph.error(
  "DuplicateSegmentRoleIdError",
  {
    code: "DUPLICATE_SEGMENT_ROLE_ID",
    description: "A role reference with this id already exists in the segment.",
  },
);

export const SegmentRoleNotFoundError = ph.error("SegmentRoleNotFoundError", {
  code: "SEGMENT_ROLE_NOT_FOUND",
  description: "No role reference with the given id was found in the segment.",
});

export const DuplicateOutcomePriorityIdError = ph.error(
  "DuplicateOutcomePriorityIdError",
  {
    code: "DUPLICATE_OUTCOME_PRIORITY_ID",
    description:
      "An outcome priority with this id already exists in the segment.",
  },
);

export const OutcomePriorityNotFoundError = ph.error(
  "OutcomePriorityNotFoundError",
  {
    code: "OUTCOME_PRIORITY_NOT_FOUND",
    description:
      "No outcome priority with the given id was found in the segment.",
  },
);

export const DuplicateEvidenceIdError = ph.error("DuplicateEvidenceIdError", {
  code: "DUPLICATE_EVIDENCE_ID",
  description: "An evidence entry with this id already exists in the segment.",
});

export const EvidenceNotFoundError = ph.error("EvidenceNotFoundError", {
  code: "EVIDENCE_NOT_FOUND",
  description: "No evidence entry with the given id was found in the segment.",
});

export const DuplicateSuggestionIdError = ph.error(
  "DuplicateSuggestionIdError",
  {
    code: "DUPLICATE_SUGGESTION_ID",
    description: "A suggestion with this id already exists.",
  },
);

export const SuggestionNotFoundError = ph.error("SuggestionNotFoundError", {
  code: "SUGGESTION_NOT_FOUND",
  description: "No suggestion with the given id was found.",
});

export const SuggestionAlreadyResolvedError = ph.error(
  "SuggestionAlreadyResolvedError",
  {
    code: "SUGGESTION_ALREADY_RESOLVED",
    description: "The suggestion has already been resolved.",
  },
);
