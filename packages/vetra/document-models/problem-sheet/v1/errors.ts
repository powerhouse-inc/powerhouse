/**
 * The operation errors of version 1 of powerhouse/problem-sheet.
 * Each operation lists the errors it throws.
 */
import { ph } from "document-model";

export const CoreJobNotSetError = ph.error("CoreJobNotSetError", {
  code: "CORE_JOB_NOT_SET",
  description: "No core job statement exists to update.",
});

export const DuplicateJobStepIdError = ph.error("DuplicateJobStepIdError", {
  code: "DUPLICATE_JOB_STEP_ID",
  description: "A job step with this id already exists.",
});

export const JobStepNotFoundError = ph.error("JobStepNotFoundError", {
  code: "JOB_STEP_NOT_FOUND",
  description: "No job step with the given id was found.",
});

export const DuplicateRoleIdError = ph.error("DuplicateRoleIdError", {
  code: "DUPLICATE_ROLE_ID",
  description: "A role with this id already exists.",
});

export const RoleNotFoundError = ph.error("RoleNotFoundError", {
  code: "ROLE_NOT_FOUND",
  description: "No role with the given id was found.",
});

export const SpecializedJobNotSetError = ph.error("SpecializedJobNotSetError", {
  code: "SPECIALIZED_JOB_NOT_SET",
  description: "The role has no specialized job to operate on.",
});

export const DuplicateSpecializedJobStepIdError = ph.error(
  "DuplicateSpecializedJobStepIdError",
  {
    code: "DUPLICATE_SPECIALIZED_JOB_STEP_ID",
    description:
      "A step with this id already exists in the role's specialized job.",
  },
);

export const SpecializedJobStepNotFoundError = ph.error(
  "SpecializedJobStepNotFoundError",
  {
    code: "SPECIALIZED_JOB_STEP_NOT_FOUND",
    description:
      "No step with the given id was found in the role's specialized job.",
  },
);

export const DuplicateOutcomeIdError = ph.error("DuplicateOutcomeIdError", {
  code: "DUPLICATE_OUTCOME_ID",
  description: "An outcome with this id already exists.",
});

export const OutcomeNotFoundError = ph.error("OutcomeNotFoundError", {
  code: "OUTCOME_NOT_FOUND",
  description: "No outcome with the given id was found.",
});

export const DuplicateConstraintIdError = ph.error(
  "DuplicateConstraintIdError",
  {
    code: "DUPLICATE_CONSTRAINT_ID",
    description: "A constraint with this id already exists.",
  },
);

export const ConstraintNotFoundError = ph.error("ConstraintNotFoundError", {
  code: "CONSTRAINT_NOT_FOUND",
  description: "No constraint with the given id was found.",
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
