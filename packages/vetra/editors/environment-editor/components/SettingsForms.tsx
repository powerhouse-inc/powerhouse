import { useState } from "react";
import {
  checkSettingName,
  type EnvironmentState,
} from "../../../document-models/environment/index.js";
import { EnvironmentV2 } from "../../../document-models/environment/index.js";
import { useEnvironmentHost } from "../host-slot.js";
import type { Dispatch } from "./types.js";
import { buttonClass, Field, inputClass, Problem, Section } from "./fields.js";

const { actions } = EnvironmentV2;

/** The settings, a form to set one, and each secret's name with the host's value field. */
export function SettingsForms({
  state,
  dispatch,
}: {
  state: EnvironmentState;
  dispatch: Dispatch;
}) {
  const { SecretValueField } = useEnvironmentHost();
  const [name, setName] = useState("");
  const [value, setValue] = useState("");
  const problem = name === "" ? null : checkSettingName(name);

  return (
    <>
      <Section title="Settings">
        <ul className="space-y-2">
          {state.settings.map((setting) => (
            <li
              key={setting.name}
              className="flex items-center justify-between gap-3 text-sm"
            >
              <span>
                <span className="font-medium">{setting.name}</span> ={" "}
                {setting.value}
              </span>
              <button
                type="button"
                className={buttonClass}
                onClick={() =>
                  dispatch(actions.removeSetting({ name: setting.name }))
                }
              >
                Remove setting {setting.name}
              </button>
            </li>
          ))}
        </ul>
        <Field id="setting-name" label="Setting name">
          <input
            id="setting-name"
            className={inputClass}
            value={name}
            onChange={(e) => setName(e.target.value)}
          />
        </Field>
        <Field id="setting-value" label="Setting value">
          <input
            id="setting-value"
            className={inputClass}
            value={value}
            onChange={(e) => setValue(e.target.value)}
          />
        </Field>
        <Problem text={problem} />
        <button
          type="button"
          className={buttonClass}
          disabled={name === "" || problem !== null}
          onClick={() => {
            dispatch(actions.setSetting({ name, value }));
            setName("");
            setValue("");
          }}
        >
          Set setting
        </button>
      </Section>
      <Section title="Secrets">
        {state.secrets.length === 0 ? (
          <p className="text-sm text-muted-foreground">No secrets.</p>
        ) : (
          <ul className="space-y-2">
            {state.secrets.map((secret) => (
              <li key={secret} className="text-sm">
                <span className="font-medium">{secret}</span>
                {SecretValueField ? (
                  <SecretValueField environment={state.name} secret={secret} />
                ) : (
                  <p className="text-muted-foreground">
                    Set its value in Vetra Labs.
                  </p>
                )}
              </li>
            ))}
          </ul>
        )}
      </Section>
    </>
  );
}
