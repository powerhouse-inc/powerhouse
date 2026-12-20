import { ph } from "document-model";
import { connectionModel } from "../definition.js";
import {
  InvalidReactorConfigError,
  InvalidReactorConfigRemovalError,
  InvalidReactorConfigValueError,
  ReactorSecretRefError,
  SecretRefNotFoundError,
} from "../errors.js";
import { parseReactorConnectionConfig } from "../reactor-connection.js";

export const connectionConfig = connectionModel.module("config", {
  description: "Non-secret configuration and secret handles.",
  operations: ({ global }) => ({
    setConfig: global({
      description: "Replaces the non-secret configuration.",
      input: { config: ph.Unknown({ required: true }) },
      errors: [InvalidReactorConfigError],
      reduce(state, input) {
        if (state.authType !== "REACTOR") {
          state.config = input.config;
          return;
        }
        const parsed = parseReactorConnectionConfig(input.config);
        if (!parsed.ok) throw new InvalidReactorConfigError(parsed.error);
        state.config = parsed.config;
      },
    }),
    setConfigValue: global({
      description:
        "Sets one non-secret config field, leaving the others as they are.",
      input: {
        name: ph.String({ required: true }),
        value: ph.Unknown({ required: true }),
      },
      errors: [InvalidReactorConfigValueError],
      reduce(state, input) {
        const { name, value } = input;
        const config = { ...configRecord(state.config) };
        if (value === undefined) delete config[name];
        else config[name] = value;
        if (state.authType !== "REACTOR") {
          state.config = config;
          return;
        }
        const parsed = parseReactorConnectionConfig(config);
        if (!parsed.ok) throw new InvalidReactorConfigValueError(parsed.error);
        state.config = parsed.config;
      },
    }),
    removeConfigValue: global({
      description:
        "Removes one non-secret config field. Removing an absent field changes nothing.",
      input: { name: ph.String({ required: true }) },
      errors: [InvalidReactorConfigRemovalError],
      reduce(state, input) {
        const current = configRecord(state.config);
        if (!(input.name in current)) return;
        const { [input.name]: _removed, ...config } = current;
        if (state.authType !== "REACTOR") {
          state.config = config;
          return;
        }
        const parsed = parseReactorConnectionConfig(config);
        if (!parsed.ok)
          throw new InvalidReactorConfigRemovalError(parsed.error);
        state.config = parsed.config;
      },
    }),
    setSecretRef: global({
      description:
        "Creates or updates a secret handle, keyed by its auth property name.",
      input: {
        id: ph.OID({ required: true }),
        name: ph.String({ required: true }),
        ref: ph.String({ required: true }),
      },
      errors: [ReactorSecretRefError],
      reduce(state, input) {
        if (state.authType === "REACTOR") {
          throw new ReactorSecretRefError(
            "A reactor connection holds no secrets",
          );
        }
        const existing = state.secretRefs.find(
          (secretRef) => secretRef.name === input.name,
        );
        if (existing) {
          existing.ref = input.ref;
        } else {
          state.secretRefs.push({
            id: input.id,
            name: input.name,
            ref: input.ref,
          });
        }
      },
    }),
    removeSecretRef: global({
      description: "Removes a secret handle.",
      input: { id: ph.OID({ required: true }) },
      errors: [SecretRefNotFoundError],
      reduce(state, input) {
        const index = state.secretRefs.findIndex(
          (secretRef) => secretRef.id === input.id,
        );
        if (index === -1) {
          throw new SecretRefNotFoundError("Secret ref not found");
        }
        state.secretRefs.splice(index, 1);
      },
    }),
  }),
});

// A config that is not an object holds no fields to keep.
function configRecord(config: unknown): Record<string, unknown> {
  return config !== null && typeof config === "object" && !Array.isArray(config)
    ? (config as Record<string, unknown>)
    : {};
}
