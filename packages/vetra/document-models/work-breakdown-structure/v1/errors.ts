/**
 * The operation errors of version 1 of powerhouse/work-breakdown-structure.
 * Each operation lists the errors it throws.
 */
import { ph } from "document-model";

export const FeatureNotSetError = ph.error("FeatureNotSetError", {
  code: "FEATURE_NOT_SET",
  description: "No Feature reference is set to refresh.",
});

export const InvalidWbsTransitionError = ph.error("InvalidWbsTransitionError", {
  code: "INVALID_WBS_TRANSITION",
  description:
    "The requested WBS status transition is not allowed from the current status.",
});

export const TasksNotCompleteError = ph.error("TasksNotCompleteError", {
  code: "TASKS_NOT_COMPLETE",
  description:
    "The WBS cannot be completed while tasks remain that are not DONE or DROPPED.",
});

export const DuplicatePackageIdError = ph.error("DuplicatePackageIdError", {
  code: "DUPLICATE_PACKAGE_ID",
  description: "A package with this id already exists.",
});

export const PackageNotFoundError = ph.error("PackageNotFoundError", {
  code: "PACKAGE_NOT_FOUND",
  description: "No package with the given id was found.",
});

export const PackageNestingTooDeepError = ph.error(
  "PackageNestingTooDeepError",
  {
    code: "PACKAGE_NESTING_TOO_DEEP",
    description: "Packages may nest at most one level deep.",
  },
);

export const DuplicateTaskIdError = ph.error("DuplicateTaskIdError", {
  code: "DUPLICATE_TASK_ID",
  description: "A task with this id already exists.",
});

export const TaskNotFoundError = ph.error("TaskNotFoundError", {
  code: "TASK_NOT_FOUND",
  description: "No task with the given id was found.",
});

export const TaskPackageNotFoundError = ph.error("TaskPackageNotFoundError", {
  code: "TASK_PACKAGE_NOT_FOUND",
  description: "No package with the given packageId was found in this WBS.",
});

export const TaskTargetSpecNotSetError = ph.error("TaskTargetSpecNotSetError", {
  code: "TASK_TARGET_SPEC_NOT_SET",
  description: "No target-spec reference is set on the task.",
});

export const TaskParentFeatureNotSetError = ph.error(
  "TaskParentFeatureNotSetError",
  {
    code: "TASK_PARENT_FEATURE_NOT_SET",
    description: "No parent-feature reference is set on the task.",
  },
);

export const TaskPlannedInNotSetError = ph.error("TaskPlannedInNotSetError", {
  code: "TASK_PLANNED_IN_NOT_SET",
  description: "No planner-session reference is set on the task.",
});

export const DuplicateTaskOutcomeRefIdError = ph.error(
  "DuplicateTaskOutcomeRefIdError",
  {
    code: "DUPLICATE_TASK_OUTCOME_REF_ID",
    description:
      "An outcome reference with this id already exists on the task.",
  },
);

export const TaskOutcomeRefNotFoundError = ph.error(
  "TaskOutcomeRefNotFoundError",
  {
    code: "TASK_OUTCOME_REF_NOT_FOUND",
    description:
      "No outcome reference with the given id was found on the task.",
  },
);

export const DuplicateTaskDependencyIdError = ph.error(
  "DuplicateTaskDependencyIdError",
  {
    code: "DUPLICATE_TASK_DEPENDENCY_ID",
    description: "A dependency with this id already exists on the task.",
  },
);

export const DependencyCycleError = ph.error("DependencyCycleError", {
  code: "DEPENDENCY_CYCLE",
  description:
    "Adding this dependency would create a cycle among tasks in this document.",
});

export const TaskDependencyNotFoundError = ph.error(
  "TaskDependencyNotFoundError",
  {
    code: "TASK_DEPENDENCY_NOT_FOUND",
    description: "No dependency with the given id was found on the task.",
  },
);

export const InvalidTaskTransitionError = ph.error(
  "InvalidTaskTransitionError",
  {
    code: "INVALID_TASK_TRANSITION",
    description:
      "The requested task status transition is not allowed from the current status.",
  },
);

export const TaskSessionNotSetError = ph.error("TaskSessionNotSetError", {
  code: "TASK_SESSION_NOT_SET",
  description: "No executing-session reference is set on the task.",
});
