import { useState } from "react";
import {
  EnvironmentV2,
  isTag,
  isVersion,
  previewNameProblem,
  type EnvironmentState,
} from "../../../document-models/environment/index.js";
import { nameProblem } from "../../../document-models/environment/v2/modules/lifecycle.js";
import { buttonClass, Field, inputClass, Problem, Section } from "./fields.js";
import type { Dispatch } from "./types.js";

const { actions } = EnvironmentV2;

const SIZES = ["SMALL", "MEDIUM", "LARGE"] as const;
const ACCESSES = ["PRIVATE", "PROTECTED", "PUBLIC"] as const;
const FOLLOWS = ["VERSION", "TAG"] as const;

/** What the environment follows, how big it is, who gets in, and whether it runs. */
export function ControlForms({
  state,
  dispatch,
}: {
  state: EnvironmentState;
  dispatch: Dispatch;
}) {
  const [kind, setKind] = useState<(typeof FOLLOWS)[number]>(
    state.follow.kind === "VERSION" ? "VERSION" : "TAG",
  );
  const [value, setValue] = useState(state.follow.value);
  const valid = kind === "VERSION" ? isVersion(value) : isTag(value);

  return (
    <Section title="Controls">
      <Field id="follow-kind" label="Follow">
        <select
          id="follow-kind"
          className={inputClass}
          value={kind}
          onChange={(e) => setKind(e.target.value as (typeof FOLLOWS)[number])}
        >
          {FOLLOWS.map((k) => (
            <option key={k} value={k}>
              {k}
            </option>
          ))}
        </select>
      </Field>
      <Field id="follow-value" label="Follow value">
        <input
          id="follow-value"
          className={inputClass}
          value={value}
          onChange={(e) => setValue(e.target.value)}
        />
      </Field>
      <Problem
        text={
          valid
            ? null
            : kind === "VERSION"
              ? "A version looks like 1.2.3."
              : "A tag is a name such as latest."
        }
      />
      <button
        type="button"
        className={buttonClass}
        disabled={!valid}
        onClick={() => dispatch(actions.setFollow({ kind, value }))}
      >
        Set follow
      </button>
      {state.rollout.followPaused && (
        <button
          type="button"
          className={buttonClass}
          onClick={() => dispatch(actions.resumeFollowing({}))}
        >
          Resume following
        </button>
      )}
      <Field id="size" label="Size">
        <select
          id="size"
          className={inputClass}
          value={state.size}
          onChange={(e) =>
            dispatch(
              actions.setSize({
                size: e.target.value as (typeof SIZES)[number],
              }),
            )
          }
        >
          {SIZES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </Field>
      <Field id="access" label="Access">
        <select
          id="access"
          className={inputClass}
          value={state.access}
          onChange={(e) =>
            dispatch(
              actions.setAccess({
                access: e.target.value as (typeof ACCESSES)[number],
              }),
            )
          }
        >
          {ACCESSES.map((a) => (
            <option key={a} value={a}>
              {a}
            </option>
          ))}
        </select>
      </Field>
      <div className="flex gap-2">
        <button
          type="button"
          className={buttonClass}
          onClick={() =>
            dispatch(actions.setStopped({ stopped: !state.stopped }))
          }
        >
          {state.stopped ? "Start" : "Stop"}
        </button>
        <button
          type="button"
          className={buttonClass}
          disabled={state.removing}
          onClick={() => dispatch(actions.markRemoving({}))}
        >
          Remove environment
        </button>
      </div>
    </Section>
  );
}

/** A new name and subdomain, offered only until Labs admits the environment. */
export function AddressForm({
  state,
  dispatch,
}: {
  state: EnvironmentState;
  dispatch: Dispatch;
}) {
  const [name, setName] = useState(state.name);
  const [subdomain, setSubdomain] = useState(state.subdomain);
  const problem =
    nameProblem(name, subdomain) ?? previewNameProblem(name, subdomain);
  return (
    <Section title="Address">
      <Field id="address-name" label="Name">
        <input
          id="address-name"
          className={inputClass}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <Field id="address-subdomain" label="Subdomain">
        <input
          id="address-subdomain"
          className={inputClass}
          value={subdomain}
          onChange={(e) => setSubdomain(e.target.value)}
        />
      </Field>
      <Problem text={problem} />
      <button
        type="button"
        className={buttonClass}
        disabled={problem !== null}
        onClick={() => dispatch(actions.setAddress({ name, subdomain }))}
      >
        Change address
      </button>
    </Section>
  );
}
