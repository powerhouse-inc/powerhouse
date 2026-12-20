import { ph } from "document-model";
import {
  workflowModel,
  SetTriggerPropertySettingInput,
  SetTriggerConfigPropertySettingInput,
} from "../definition.js";
import {
  ConfigTriggerNotSetError,
  ConnectionTriggerNotSetError,
  InvalidTriggerBlockError,
  InvalidTriggerPieceVersionError,
  SetTriggerConfigNotObjectError,
  TriggerConfigNotObjectError,
  TriggerNotSetError,
  VersionTriggerNotSetError,
} from "../errors.js";
import {
  invalidBlock,
  isConfigObject,
  toPropertySettings,
} from "../helpers.js";

export const workflowTrigger = workflowModel.module("trigger", {
  description: "Binding of the workflow's single trigger.",
  operations: ({ global }) => ({
    setTrigger: global({
      description:
        "Sets or replaces the trigger binding. Omitted propertySettings and lastTest carry over when the id, piece, version and trigger name are unchanged.",
      input: {
        id: ph.OID({ required: true }),
        pieceName: ph.String({ required: true }),
        pieceVersion: ph.String({ required: true }),
        triggerName: ph.String({ required: true }),
        connectionId: ph.PHID(),
        reactorConnectionId: ph.PHID(),
        config: ph.Unknown({ required: true }),
        propertySettings: ph.list(
          ph.ref(SetTriggerPropertySettingInput, { required: true }),
        ),
      },
      errors: [InvalidTriggerBlockError, TriggerConfigNotObjectError],
      reduce(state, input, { action }) {
        const invalid = invalidBlock("trigger", {
          pieceName: input.pieceName,
          pieceVersion: input.pieceVersion,
          name: input.triggerName,
        });
        if (invalid) throw new InvalidTriggerBlockError(invalid);
        if (!isConfigObject(input.config)) {
          throw new TriggerConfigNotObjectError(
            "The trigger config must be an object",
          );
        }
        // Same binding: omitted settings and last test carry over.
        const current = state.trigger;
        const previous =
          current &&
          current.id === input.id &&
          current.pieceName === input.pieceName &&
          current.pieceVersion === input.pieceVersion &&
          current.triggerName === input.triggerName
            ? current
            : null;
        state.trigger = {
          id: input.id,
          pieceName: input.pieceName,
          pieceVersion: input.pieceVersion,
          triggerName: input.triggerName,
          connectionId: input.connectionId || null,
          reactorConnectionId: input.reactorConnectionId || null,
          config: input.config,
          propertySettings:
            input.propertySettings === undefined
              ? (previous?.propertySettings ?? null)
              : input.propertySettings
                ? toPropertySettings(input.propertySettings)
                : null,
          lastTest: previous?.lastTest ?? null,
          updatedAt: action.timestampUtcMs,
        };
        state.version += 1;
      },
    }),
    clearTrigger: global({
      description: "Removes the trigger binding.",
      input: { _: ph.Boolean() },
      errors: [TriggerNotSetError],
      reduce(state) {
        if (!state.trigger) {
          throw new TriggerNotSetError("Workflow has no trigger to clear");
        }
        const triggerId = state.trigger.id;
        state.trigger = null;
        state.edges = state.edges.filter((edge) => edge.from !== triggerId);
        state.version += 1;
      },
    }),
    setTriggerConfig: global({
      description:
        "Replaces the trigger's block configuration, and optionally its property settings. The binding and connections stay as they are.",
      input: {
        config: ph.Unknown({ required: true }),
        propertySettings: ph.list(
          ph.ref(SetTriggerConfigPropertySettingInput, { required: true }),
        ),
      },
      errors: [ConfigTriggerNotSetError, SetTriggerConfigNotObjectError],
      reduce(state, input, { action }) {
        const trigger = state.trigger;
        if (!trigger) {
          throw new ConfigTriggerNotSetError(
            "Workflow has no trigger to configure",
          );
        }
        if (!isConfigObject(input.config)) {
          throw new SetTriggerConfigNotObjectError(
            "The trigger config must be an object",
          );
        }
        if (JSON.stringify(trigger.config) !== JSON.stringify(input.config)) {
          trigger.updatedAt = action.timestampUtcMs;
        }
        trigger.config = input.config;
        // Undefined leaves the settings unchanged; null clears them.
        if (input.propertySettings !== undefined) {
          trigger.propertySettings = input.propertySettings
            ? toPropertySettings(input.propertySettings)
            : null;
        }
        state.version += 1;
      },
    }),
    setTriggerConnection: global({
      description:
        "Sets the trigger's connections. Null clears one; an omitted one stays as it is.",
      input: { connectionId: ph.PHID(), reactorConnectionId: ph.PHID() },
      errors: [ConnectionTriggerNotSetError],
      reduce(state, input, { action }) {
        const trigger = state.trigger;
        if (!trigger) {
          throw new ConnectionTriggerNotSetError(
            "Workflow has no trigger to connect",
          );
        }
        // null clears a connection; undefined leaves it unchanged.
        if (input.connectionId !== undefined)
          trigger.connectionId = input.connectionId || null;
        if (input.reactorConnectionId !== undefined)
          trigger.reactorConnectionId = input.reactorConnectionId || null;
        trigger.updatedAt = action.timestampUtcMs;
        state.version += 1;
      },
    }),
    setTriggerPieceVersion: global({
      description:
        "Moves the trigger to another version of its piece, keeping its config, connections and property settings.",
      input: { pieceVersion: ph.String({ required: true }) },
      errors: [VersionTriggerNotSetError, InvalidTriggerPieceVersionError],
      reduce(state, input, { action }) {
        const trigger = state.trigger;
        if (!trigger) {
          throw new VersionTriggerNotSetError(
            "Workflow has no trigger to update",
          );
        }
        const invalid = invalidBlock("trigger", {
          pieceName: trigger.pieceName,
          pieceVersion: input.pieceVersion,
          name: trigger.triggerName,
        });
        if (invalid) throw new InvalidTriggerPieceVersionError(invalid);
        if (trigger.pieceVersion === input.pieceVersion) return;
        trigger.pieceVersion = input.pieceVersion;
        // A test of the old version says nothing about the new one.
        trigger.lastTest = null;
        trigger.updatedAt = action.timestampUtcMs;
        state.version += 1;
      },
    }),
  }),
});
