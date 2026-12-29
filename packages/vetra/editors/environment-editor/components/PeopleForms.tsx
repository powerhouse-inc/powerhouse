import { useRenownAuth } from "@powerhousedao/reactor-browser";
import { useState } from "react";
import {
  EnvironmentV2,
  isAddress,
  type EnvironmentState,
} from "../../../document-models/environment/index.js";
import type { Dispatch } from "./types.js";
import { buttonClass, Field, inputClass, Problem, Section } from "./fields.js";

const { actions } = EnvironmentV2;

/** Who may enter: the people with their roles, the waiting list, and a form to invite. */
export function PeopleForms({
  state,
  dispatch,
}: {
  state: EnvironmentState;
  dispatch: Dispatch;
}) {
  // The person signed in is who invites; without one, nobody can.
  const signedIn = useRenownAuth().address;
  const [address, setAddress] = useState("");
  const [admin, setAdmin] = useState(false);
  const problem =
    address === "" || isAddress(address.toLowerCase())
      ? null
      : "That is not an address.";

  return (
    <Section title="People">
      <p className="text-sm">Owner: {state.owner}</p>
      <ul className="space-y-2">
        {state.people.map((person) => (
          <li
            key={person.address}
            className="flex items-center justify-between gap-3 text-sm"
          >
            <span>
              {person.address}
              {person.admin ? " (admin)" : ""}
            </span>
            <span className="flex gap-2">
              <button
                type="button"
                className={buttonClass}
                onClick={() =>
                  dispatch(
                    actions.setPersonAdmin({
                      address: person.address,
                      admin: !person.admin,
                    }),
                  )
                }
              >
                {person.admin ? "Make member" : "Make admin"} {person.address}
              </button>
              <button
                type="button"
                className={buttonClass}
                onClick={() =>
                  dispatch(actions.removePerson({ address: person.address }))
                }
              >
                Remove {person.address}
              </button>
            </span>
          </li>
        ))}
      </ul>
      {state.waiting.length > 0 && (
        <div className="space-y-2">
          <h3 className="text-sm font-medium">Waiting at the gate</h3>
          <ul className="space-y-2">
            {state.waiting.map((waiting) => (
              <li
                key={waiting.address}
                className="flex items-center justify-between gap-3 text-sm"
              >
                <span>{waiting.address}</span>
                <span className="flex gap-2">
                  <button
                    type="button"
                    className={buttonClass}
                    disabled={signedIn === undefined}
                    onClick={() =>
                      signedIn !== undefined &&
                      dispatch(
                        actions.invite({
                          address: waiting.address,
                          admin: false,
                          by: signedIn,
                          at: new Date().toISOString(),
                        }),
                      )
                    }
                  >
                    Let in {waiting.address}
                  </button>
                  <button
                    type="button"
                    className={buttonClass}
                    onClick={() =>
                      dispatch(
                        actions.dismissWaiting({ address: waiting.address }),
                      )
                    }
                  >
                    Dismiss {waiting.address}
                  </button>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <Field id="invite-address" label="Invite address">
        <input
          id="invite-address"
          className={inputClass}
          value={address}
          onChange={(e) => setAddress(e.target.value)}
        />
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={admin}
          onChange={(e) => setAdmin(e.target.checked)}
        />
        Admin
      </label>
      <Problem text={problem} />
      <button
        type="button"
        className={buttonClass}
        disabled={address === "" || problem !== null || signedIn === undefined}
        onClick={() => {
          if (signedIn === undefined) return;
          dispatch(
            actions.invite({
              address,
              admin,
              by: signedIn,
              at: new Date().toISOString(),
            }),
          );
          setAddress("");
          setAdmin(false);
        }}
      >
        Invite
      </button>
    </Section>
  );
}
