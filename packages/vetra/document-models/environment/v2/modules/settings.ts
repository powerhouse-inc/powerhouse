/**
 * What the app is started with: plain settings, the names of its secrets and
 * the secrets delivered as files. A secret's value never comes through here.
 */
import { ph } from "document-model";
import { checkSettingName, isFileKey, isMountPath } from "../../patterns.js";
import {
  environmentModel,
  MAX_FILES,
  MAX_SECRETS,
  MAX_SETTINGS,
  MAX_VALUE_LENGTH,
} from "../definition.js";

export const environmentSettings = environmentModel.module("settings", {
  operations: ({ global }) => ({
    setSetting: global({
      input: ph.input({
        fields: {
          name: ph.String({ required: true }),
          value: ph.String({ required: true }),
        },
      }),
      errors: {
        InvalidName: { code: "INVALID_NAME" },
        InvalidValue: { code: "INVALID_VALUE" },
        TooMany: { code: "TOO_MANY" },
      },
      reduce(state, input, { errors }) {
        const problem = checkSettingName(input.name);
        if (problem !== null) throw new errors.InvalidName(problem);
        if (state.secrets.includes(input.name))
          throw new errors.InvalidName(
            `${input.name} is a secret; remove the secret first.`,
          );
        if (input.value.length > MAX_VALUE_LENGTH)
          throw new errors.InvalidValue(
            `A value has at most ${MAX_VALUE_LENGTH} characters.`,
          );
        if (input.value.includes("\u0000"))
          throw new errors.InvalidValue("A value cannot hold a NUL character.");
        const setting = state.settings.find((s) => s.name === input.name);
        if (setting !== undefined) {
          setting.value = input.value;
          return;
        }
        if (state.settings.length >= MAX_SETTINGS)
          throw new errors.TooMany(
            `An environment has at most ${MAX_SETTINGS} settings.`,
          );
        state.settings.push({ name: input.name, value: input.value });
      },
    }),

    removeSetting: global({
      input: ph.input({ fields: { name: ph.String({ required: true }) } }),
      errors: { UnknownSetting: { code: "UNKNOWN_SETTING" } },
      reduce(state, input, { errors }) {
        if (!state.settings.some((s) => s.name === input.name))
          throw new errors.UnknownSetting(`There is no setting ${input.name}.`);
        state.settings = state.settings.filter((s) => s.name !== input.name);
      },
    }),

    declareSecret: global({
      input: ph.input({ fields: { name: ph.String({ required: true }) } }),
      errors: {
        InvalidName: { code: "INVALID_NAME" },
        TooMany: { code: "TOO_MANY" },
      },
      reduce(state, input, { errors }) {
        const problem = checkSettingName(input.name);
        if (problem !== null) throw new errors.InvalidName(problem);
        if (state.settings.some((s) => s.name === input.name))
          throw new errors.InvalidName(
            `${input.name} is a setting; remove the setting first.`,
          );
        if (state.secrets.includes(input.name)) return;
        if (state.secrets.length >= MAX_SECRETS)
          throw new errors.TooMany(
            `An environment has at most ${MAX_SECRETS} secrets.`,
          );
        state.secrets.push(input.name);
      },
    }),

    removeSecret: global({
      input: ph.input({ fields: { name: ph.String({ required: true }) } }),
      errors: { UnknownSecret: { code: "UNKNOWN_SECRET" } },
      reduce(state, input, { errors }) {
        if (!state.secrets.includes(input.name))
          throw new errors.UnknownSecret(`There is no secret ${input.name}.`);
        state.secrets = state.secrets.filter((s) => s !== input.name);
      },
    }),

    declareFile: global({
      input: ph.input({
        fields: {
          key: ph.String({ required: true }),
          mountPath: ph.String({ required: true }),
        },
      }),
      errors: {
        InvalidFile: { code: "INVALID_FILE" },
        TooMany: { code: "TOO_MANY" },
      },
      reduce(state, input, { errors }) {
        if (!isFileKey(input.key))
          throw new errors.InvalidFile(
            `The key ${JSON.stringify(input.key)} must be letters, digits, dots, dashes and underscores.`,
          );
        if (!isMountPath(input.mountPath))
          throw new errors.InvalidFile(
            `The path ${JSON.stringify(input.mountPath)} must be absolute, plain, and not under /data.`,
          );
        if (
          state.files.some(
            (f) => f.mountPath === input.mountPath && f.key !== input.key,
          )
        )
          throw new errors.InvalidFile(
            `Another file is already mounted at ${input.mountPath}.`,
          );
        const file = state.files.find((f) => f.key === input.key);
        if (file !== undefined) {
          file.mountPath = input.mountPath;
          return;
        }
        if (state.files.length >= MAX_FILES)
          throw new errors.TooMany(
            `An environment has at most ${MAX_FILES} files.`,
          );
        state.files.push({ key: input.key, mountPath: input.mountPath });
      },
    }),

    removeFile: global({
      input: ph.input({ fields: { key: ph.String({ required: true }) } }),
      errors: { UnknownFile: { code: "UNKNOWN_FILE" } },
      reduce(state, input, { errors }) {
        if (!state.files.some((f) => f.key === input.key))
          throw new errors.UnknownFile(`There is no file ${input.key}.`);
        state.files = state.files.filter((f) => f.key !== input.key);
      },
    }),

    setSettingsRevision: global({
      input: ph.input({ fields: { revision: ph.String({ required: true }) } }),
      errors: { InvalidRevision: { code: "INVALID_REVISION" } },
      reduce(state, input, { errors }) {
        if (!/^[0-9a-f]{1,64}$/.test(input.revision))
          throw new errors.InvalidRevision(
            `${JSON.stringify(input.revision)} is not a settings revision.`,
          );
        state.settingsRevision = input.revision;
      },
    }),
  }),
});
