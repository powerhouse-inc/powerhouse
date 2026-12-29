import { ph } from "document-model";
import { workflowModel, VariableType } from "../definition.js";
import {
  DuplicateVariableKeyError,
  SecretVariableValueError,
  VariableNotFoundError,
} from "../errors.js";

export const workflowVariables = workflowModel.module("variables", {
  description: "Workflow-level inputs and defaults.",
  operations: ({ global }) => ({
    setVariable: global({
      description:
        "Creates the variable with this id, or updates it (its key included). Keys are unique.",
      input: {
        id: ph.OID({ required: true }),
        key: ph.String({ required: true }),
        value: ph.Unknown(),
        description: ph.String(),
        type: ph.ref(VariableType, {
          description:
            "Undefined leaves an existing variable's type unchanged; null clears it.",
        }),
      },
      errors: [SecretVariableValueError, DuplicateVariableKeyError],
      reduce(state, input) {
        // Upserted by id; the key may change, but no two variables share one.
        const existing = state.variables.find(
          (variable) => variable.id === input.id,
        );
        const taken = state.variables.some(
          (variable) => variable.key === input.key && variable.id !== input.id,
        );
        if (taken) {
          throw new DuplicateVariableKeyError(
            `Another variable already uses the key "${input.key}"`,
          );
        }
        const value = input.value ?? null;
        const type =
          input.type === undefined ? (existing?.type ?? null) : input.type;
        if (type === "SECRET" && value !== null && typeof value !== "string") {
          throw new SecretVariableValueError(
            "A SECRET variable's value must be a secret reference string",
          );
        }
        if (existing) {
          existing.key = input.key;
          existing.value = value;
          existing.type = type;
          // Undefined leaves it unchanged; an explicit null or "" clears it.
          if (input.description !== undefined) {
            existing.description = input.description || null;
          }
        } else {
          state.variables.push({
            id: input.id,
            key: input.key,
            value,
            description: input.description || null,
            type,
          });
        }
        state.version += 1;
      },
    }),
    removeVariable: global({
      description: "Removes a variable.",
      input: { id: ph.OID({ required: true }) },
      errors: [VariableNotFoundError],
      reduce(state, input) {
        const index = state.variables.findIndex(
          (variable) => variable.id === input.id,
        );
        if (index === -1) {
          throw new VariableNotFoundError("Variable not found");
        }
        state.variables.splice(index, 1);
        state.version += 1;
      },
    }),
  }),
});
