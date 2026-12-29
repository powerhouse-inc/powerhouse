/**
 * The operation errors of version 1 of powerhouse/feature.
 * Each operation lists the errors it throws.
 */
import { ph } from "document-model";

export const DuplicateOutcomeTargetIdError = ph.error(
  "DuplicateOutcomeTargetIdError",
  {
    code: "DUPLICATE_OUTCOME_TARGET_ID",
    description: "An outcome target with this id already exists.",
  },
);

export const OutcomeTargetNotFoundError = ph.error(
  "OutcomeTargetNotFoundError",
  {
    code: "OUTCOME_TARGET_NOT_FOUND",
    description: "No outcome target with the given id was found.",
  },
);

export const DuplicateSegmentRefIdError = ph.error(
  "DuplicateSegmentRefIdError",
  {
    code: "DUPLICATE_SEGMENT_REF_ID",
    description: "A segment reference with this id already exists.",
  },
);

export const SegmentRefNotFoundError = ph.error("SegmentRefNotFoundError", {
  code: "SEGMENT_REF_NOT_FOUND",
  description: "No segment reference with the given id was found.",
});

export const RoleNotSetError = ph.error("RoleNotSetError", {
  code: "ROLE_NOT_SET",
  description: "No role reference is set to refresh.",
});

export const RelatedStepNotSetError = ph.error("RelatedStepNotSetError", {
  code: "RELATED_STEP_NOT_SET",
  description: "No related-step reference is set to refresh.",
});

export const ParentFeatureNotSetError = ph.error("ParentFeatureNotSetError", {
  code: "PARENT_FEATURE_NOT_SET",
  description: "No parent-feature reference is set to refresh.",
});

export const WbsNotSetError = ph.error("WbsNotSetError", {
  code: "WBS_NOT_SET",
  description: "No WBS reference is set to refresh.",
});

export const InvalidStatusTransitionError = ph.error(
  "InvalidStatusTransitionError",
  {
    code: "INVALID_STATUS_TRANSITION",
    description:
      "The requested transition is not allowed from the current status.",
  },
);

export const DuplicateEvidenceIdError = ph.error("DuplicateEvidenceIdError", {
  code: "DUPLICATE_EVIDENCE_ID",
  description: "An evidence entry with this id already exists.",
});

export const EvidenceNotFoundError = ph.error("EvidenceNotFoundError", {
  code: "EVIDENCE_NOT_FOUND",
  description: "No evidence entry with the given id was found.",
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
