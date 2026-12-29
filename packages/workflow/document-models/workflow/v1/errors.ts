/**
 * The operation errors of version 1 of powerhouse/workflow.
 * Each operation lists the errors it throws.
 */
import { ph } from "document-model";

export const WorkflowNotPublishedError = ph.error("WorkflowNotPublishedError", {
  code: "WORKFLOW_NOT_PUBLISHED",
  description:
    "ENABLED needs a published snapshot; publish the workflow first.",
});

export const InvalidTriggerBlockError = ph.error("InvalidTriggerBlockError", {
  code: "INVALID_TRIGGER_BLOCK",
  description:
    "The trigger names no piece or trigger, or its piece version is not an exact semver.",
});

export const TriggerConfigNotObjectError = ph.error(
  "TriggerConfigNotObjectError",
  {
    code: "TRIGGER_CONFIG_NOT_OBJECT",
    description: "The trigger's config is not a JSON object.",
  },
);

export const TriggerNotSetError = ph.error("TriggerNotSetError", {
  code: "TRIGGER_NOT_SET",
  description: "The workflow has no trigger binding to clear.",
});

export const ConfigTriggerNotSetError = ph.error("ConfigTriggerNotSetError", {
  code: "CONFIG_TRIGGER_NOT_SET",
  description: "The workflow has no trigger to configure.",
});

export const SetTriggerConfigNotObjectError = ph.error(
  "SetTriggerConfigNotObjectError",
  {
    code: "SET_TRIGGER_CONFIG_NOT_OBJECT",
    description: "The trigger's config is not a JSON object.",
  },
);

export const ConnectionTriggerNotSetError = ph.error(
  "ConnectionTriggerNotSetError",
  {
    code: "CONNECTION_TRIGGER_NOT_SET",
    description: "The workflow has no trigger to connect.",
  },
);

export const VersionTriggerNotSetError = ph.error("VersionTriggerNotSetError", {
  code: "VERSION_TRIGGER_NOT_SET",
  description: "The workflow has no trigger to update.",
});

export const InvalidTriggerPieceVersionError = ph.error(
  "InvalidTriggerPieceVersionError",
  {
    code: "INVALID_TRIGGER_PIECE_VERSION",
    description: "The piece version is not an exact semver.",
  },
);

export const DuplicateStepIdError = ph.error("DuplicateStepIdError", {
  code: "DUPLICATE_STEP_ID",
  description: "A step with the given id already exists.",
});

export const DuplicateStepKeyError = ph.error("DuplicateStepKeyError", {
  code: "DUPLICATE_STEP_KEY",
  description: "A step with the given key already exists.",
});

export const InvalidStepBlockError = ph.error("InvalidStepBlockError", {
  code: "INVALID_STEP_BLOCK",
  description:
    "The step names no piece or action, or its piece version is not an exact semver.",
});

export const StepConfigNotObjectError = ph.error("StepConfigNotObjectError", {
  code: "STEP_CONFIG_NOT_OBJECT",
  description: "The new step's config is not a JSON object.",
});

export const StepNotFoundError = ph.error("StepNotFoundError", {
  code: "STEP_NOT_FOUND",
  description: "No step exists with the given id.",
});

export const StepKeyConflictError = ph.error("StepKeyConflictError", {
  code: "STEP_KEY_CONFLICT",
  description: "Another step already uses the given key.",
});

export const InvalidUpdateBlockError = ph.error("InvalidUpdateBlockError", {
  code: "INVALID_UPDATE_BLOCK",
  description:
    "The update leaves the step with no piece or action, or with a piece version that is not an exact semver.",
});

export const UpdateConfigNotObjectError = ph.error(
  "UpdateConfigNotObjectError",
  {
    code: "UPDATE_CONFIG_NOT_OBJECT",
    description: "The step's new config is not a JSON object.",
  },
);

export const RemoveStepNotFoundError = ph.error("RemoveStepNotFoundError", {
  code: "REMOVE_STEP_NOT_FOUND",
  description: "No step exists with the given id.",
});

export const ConfigStepNotFoundError = ph.error("ConfigStepNotFoundError", {
  code: "CONFIG_STEP_NOT_FOUND",
  description: "No step exists with the given id.",
});

export const SetConfigNotObjectError = ph.error("SetConfigNotObjectError", {
  code: "SET_CONFIG_NOT_OBJECT",
  description: "The step's config is not a JSON object.",
});

export const DuplicateEdgeIdError = ph.error("DuplicateEdgeIdError", {
  code: "DUPLICATE_EDGE_ID",
  description: "An edge with the given id already exists.",
});

export const EdgeSourceNotFoundError = ph.error("EdgeSourceNotFoundError", {
  code: "EDGE_SOURCE_NOT_FOUND",
  description: "The edge source references no existing step or trigger.",
});

export const EdgeTargetNotFoundError = ph.error("EdgeTargetNotFoundError", {
  code: "EDGE_TARGET_NOT_FOUND",
  description: "The edge target references no existing step.",
});

export const EdgeCycleError = ph.error("EdgeCycleError", {
  code: "EDGE_CYCLE",
  description: "The edge would create a cycle in the workflow graph.",
});

export const EdgeNotFoundError = ph.error("EdgeNotFoundError", {
  code: "EDGE_NOT_FOUND",
  description: "No edge exists with the given id.",
});

export const SecretVariableValueError = ph.error("SecretVariableValueError", {
  code: "SECRET_VARIABLE_VALUE",
  description:
    "A SECRET variable's value must be a secret reference string or null.",
});

export const DuplicateVariableKeyError = ph.error("DuplicateVariableKeyError", {
  code: "DUPLICATE_VARIABLE_KEY",
  description: "Another variable already uses the given key.",
});

export const VariableNotFoundError = ph.error("VariableNotFoundError", {
  code: "VARIABLE_NOT_FOUND",
  description: "No variable exists with the given id.",
});

export const LastTestTargetNotFoundError = ph.error(
  "LastTestTargetNotFoundError",
  {
    code: "LAST_TEST_TARGET_NOT_FOUND",
    description: "No step or trigger exists with the given id.",
  },
);

export const NothingPublishedError = ph.error("NothingPublishedError", {
  code: "NOTHING_PUBLISHED",
  description: "The workflow has never been published.",
});
