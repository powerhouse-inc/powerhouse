/**
 * What a host session's grant may be (F3e part 2), as a host makes it and as
 * every signer of its credential checks it before signing: the host's own
 * approve, the server that serves Connect on this computer (`__ph/approve`),
 * `ph token approve` and a browser's pseudonym. The signer decides what it
 * signs: a grant whose lifetime or label breaks these rules is refused,
 * whatever the switchboard says of it. No imports: it runs in a browser too.
 */

/** The longest a host session lives, whatever was asked. */
export const HOST_SESSION_MAX_DAYS = 30;

/** The longest label a person or a client may ask a session to carry. */
export const HOST_SESSION_LABEL_MAX = 64;

/** What a label must be, said once: the refusals name it. */
export const HOST_SESSION_LABEL_RULES = `at most ${HOST_SESSION_LABEL_MAX} printable characters, no spaces around them, not starting with "did:"`;

/** Why `days` is no lifetime of a host session; undefined when it is one. */
export function hostSessionDaysProblem(days: unknown): string | undefined {
  return typeof days === "number" &&
    Number.isInteger(days) &&
    days >= 1 &&
    days <= HOST_SESSION_MAX_DAYS
    ? undefined
    : `${String(days)} days: a host session runs a whole number of days from 1 to ${HOST_SESSION_MAX_DAYS}`;
}

/**
 * Why `label` cannot be asked for a session; undefined when it can. A did
 * is no label: Renown's console reads a label that is one as none.
 */
export function hostSessionLabelProblem(label: unknown): string | undefined {
  if (
    typeof label === "string" &&
    label !== "" &&
    label.trim() === label &&
    label.length <= HOST_SESSION_LABEL_MAX &&
    !label.startsWith("did:") &&
    // eslint-disable-next-line no-control-regex
    !/[\u0000-\u001f\u007f]/.test(label)
  ) {
    return undefined;
  }
  return `the label ${JSON.stringify(label)} breaks the label rules (${HOST_SESSION_LABEL_RULES})`;
}

/**
 * Why a signer refuses to sign a host session's credential for a grant
 * described with `label` and `days`; undefined when it signs.
 */
export function hostSessionGrantProblem(o: {
  label: unknown;
  days: unknown;
}): string | undefined {
  return hostSessionDaysProblem(o.days) ?? hostSessionLabelProblem(o.label);
}
