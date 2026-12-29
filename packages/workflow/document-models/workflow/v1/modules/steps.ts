import { ph } from "document-model";
import {
  workflowModel,
  AddStepRetryPolicyInput,
  AddStepPositionInput,
  AddStepPropertySettingInput,
  UpdateStepRetryPolicyInput,
  UpdateStepPositionInput,
  SetStepConfigPropertySettingInput,
} from "../definition.js";
import {
  ConfigStepNotFoundError,
  DuplicateStepIdError,
  DuplicateStepKeyError,
  InvalidStepBlockError,
  InvalidUpdateBlockError,
  RemoveStepNotFoundError,
  SetConfigNotObjectError,
  StepConfigNotObjectError,
  StepKeyConflictError,
  StepNotFoundError,
  UpdateConfigNotObjectError,
} from "../errors.js";
import {
  invalidBlock,
  isConfigObject,
  toPropertySettings,
} from "../helpers.js";

export const workflowSteps = workflowModel.module("steps", {
  description: "Step instances of blocks in the workflow graph.",
  operations: ({ global }) => ({
    addStep: global({
      description: "Adds a step to the workflow graph.",
      input: {
        id: ph.OID({ required: true }),
        key: ph.String({ required: true }),
        name: ph.String({ required: true }),
        pieceName: ph.String({ required: true }),
        pieceVersion: ph.String({ required: true }),
        actionName: ph.String({ required: true }),
        connectionId: ph.PHID(),
        reactorConnectionId: ph.PHID(),
        config: ph.Unknown({ required: true }),
        retry: ph.ref(AddStepRetryPolicyInput),
        timeoutSeconds: ph.Int(),
        idempotencyKeyExpression: ph.String(),
        position: ph.ref(AddStepPositionInput),
        skip: ph.Boolean(),
        propertySettings: ph.list(
          ph.ref(AddStepPropertySettingInput, { required: true }),
        ),
      },
      errors: [
        DuplicateStepIdError,
        DuplicateStepKeyError,
        InvalidStepBlockError,
        StepConfigNotObjectError,
      ],
      reduce(state, input, { action }) {
        if (state.steps.some((step) => step.id === input.id)) {
          throw new DuplicateStepIdError("A step with this id already exists");
        }
        if (state.steps.some((step) => step.key === input.key)) {
          throw new DuplicateStepKeyError(
            "A step with this key already exists",
          );
        }
        const invalid = invalidBlock("action", {
          pieceName: input.pieceName,
          pieceVersion: input.pieceVersion,
          name: input.actionName,
        });
        if (invalid) throw new InvalidStepBlockError(invalid);
        if (!isConfigObject(input.config)) {
          throw new StepConfigNotObjectError("A step config must be an object");
        }
        state.steps.push({
          id: input.id,
          key: input.key,
          name: input.name,
          pieceName: input.pieceName,
          pieceVersion: input.pieceVersion,
          actionName: input.actionName,
          connectionId: input.connectionId || null,
          reactorConnectionId: input.reactorConnectionId || null,
          config: input.config,
          retry: input.retry ?? null,
          timeoutSeconds: input.timeoutSeconds ?? null,
          idempotencyKeyExpression: input.idempotencyKeyExpression || null,
          position: input.position ?? null,
          propertySettings: input.propertySettings
            ? toPropertySettings(input.propertySettings)
            : null,
          lastTest: null,
          skip: input.skip ?? null,
          updatedAt: action.timestampUtcMs,
        });
        state.version += 1;
      },
    }),
    updateStep: global({
      description: "Updates the provided fields of an existing step.",
      input: {
        id: ph.OID({ required: true }),
        key: ph.String(),
        name: ph.String(),
        pieceName: ph.String(),
        pieceVersion: ph.String(),
        actionName: ph.String(),
        connectionId: ph.PHID(),
        reactorConnectionId: ph.PHID(),
        config: ph.Unknown(),
        retry: ph.ref(UpdateStepRetryPolicyInput),
        timeoutSeconds: ph.Int(),
        idempotencyKeyExpression: ph.String(),
        position: ph.ref(UpdateStepPositionInput),
        skip: ph.Boolean(),
      },
      errors: [
        StepNotFoundError,
        StepKeyConflictError,
        InvalidUpdateBlockError,
        UpdateConfigNotObjectError,
      ],
      reduce(state, input, { action }) {
        const step = state.steps.find((step) => step.id === input.id);
        if (!step) {
          throw new StepNotFoundError("Step not found");
        }
        // Null or undefined leaves a field as it is; the result must still be valid.
        const pieceName = input.pieceName ?? step.pieceName;
        const pieceVersion = input.pieceVersion ?? step.pieceVersion;
        const actionName = input.actionName ?? step.actionName;
        const invalid = invalidBlock("action", {
          pieceName,
          pieceVersion,
          name: actionName,
        });
        if (invalid) throw new InvalidUpdateBlockError(invalid);
        const { config } = input;
        if (
          config !== undefined &&
          config !== null &&
          !isConfigObject(config)
        ) {
          throw new UpdateConfigNotObjectError(
            "A step config must be an object",
          );
        }
        if (input.key) {
          const conflict = state.steps.some(
            (other) => other.key === input.key && other.id !== input.id,
          );
          if (conflict) {
            throw new StepKeyConflictError(
              "Another step already uses this key",
            );
          }
          step.key = input.key;
        }
        if (input.name) step.name = input.name;
        step.pieceName = pieceName;
        step.pieceVersion = pieceVersion;
        step.actionName = actionName;
        // null clears a connection; undefined leaves it unchanged.
        if (input.connectionId !== undefined)
          step.connectionId = input.connectionId || null;
        if (input.reactorConnectionId !== undefined)
          step.reactorConnectionId = input.reactorConnectionId || null;
        if (input.config !== undefined && input.config !== null) {
          step.config = input.config;
        }
        // For the optional runtime fields null clears; undefined leaves as is.
        if (input.retry !== undefined) {
          step.retry = input.retry ?? null;
        }
        if (input.timeoutSeconds !== undefined) {
          step.timeoutSeconds = input.timeoutSeconds ?? null;
        }
        if (input.idempotencyKeyExpression !== undefined) {
          step.idempotencyKeyExpression =
            input.idempotencyKeyExpression || null;
        }
        if (input.position !== undefined) {
          step.position = input.position ?? null;
        }
        if (input.skip !== undefined) {
          step.skip = input.skip ?? null;
        }
        step.updatedAt = action.timestampUtcMs;
        state.version += 1;
      },
    }),
    removeStep: global({
      description: "Removes a step and every edge attached to it.",
      input: { id: ph.OID({ required: true }) },
      errors: [RemoveStepNotFoundError],
      reduce(state, input) {
        const index = state.steps.findIndex((step) => step.id === input.id);
        if (index === -1) {
          throw new RemoveStepNotFoundError("Step not found");
        }
        state.steps.splice(index, 1);
        state.edges = state.edges.filter(
          (edge) => edge.from !== input.id && edge.to !== input.id,
        );
        state.version += 1;
      },
    }),
    setStepConfig: global({
      description:
        "Replaces a step's block configuration, and optionally its property settings.",
      input: {
        id: ph.OID({ required: true }),
        config: ph.Unknown({ required: true }),
        propertySettings: ph.list(
          ph.ref(SetStepConfigPropertySettingInput, { required: true }),
        ),
      },
      errors: [ConfigStepNotFoundError, SetConfigNotObjectError],
      reduce(state, input, { action }) {
        const step = state.steps.find((step) => step.id === input.id);
        if (!step) {
          throw new ConfigStepNotFoundError("Step not found");
        }
        if (!isConfigObject(input.config)) {
          throw new SetConfigNotObjectError("A step config must be an object");
        }
        if (JSON.stringify(step.config) !== JSON.stringify(input.config)) {
          step.updatedAt = action.timestampUtcMs;
        }
        step.config = input.config;
        // Undefined leaves the settings unchanged; null clears them.
        if (input.propertySettings !== undefined) {
          step.propertySettings = input.propertySettings
            ? toPropertySettings(input.propertySettings)
            : null;
        }
        state.version += 1;
      },
    }),
  }),
});
