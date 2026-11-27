/**
 * What a host session's grant may be (F3e part 2), as a host makes it and as
 * every signer of its credential checks it before signing: the host's own
 * approve, the server that serves Connect on this computer (`__ph/approve`),
 * `ph token approve` and a browser's pseudonym. The signer decides what it
 * signs: a grant whose lifetime or label breaks these rules is refused,
 * whatever the switchboard says of it. No imports: it runs in a browser too.
 *
 * A credential names its host: when a host makes a grant it appends its own
 * authority (`host[:port]` of its issuer) to the label the client asked
 * for, `<label> · <authority>`, e.g. `billing script · sb.example.com`. The
 * authority part is always the host's, never the client's: an asked label
 * may not hold "·", and the authority is read after the last separator. A
 * signer refuses a label that names another host than the one it approves
 * at, and a host refuses a credential whose label does not end in its own
 * authority. So a host that relays another host's grant to the person gets
 * nothing it can use: signed for its own name, the other host refuses the
 * credential; signed for the other's, the signer refuses it.
 */

/** The longest a host session lives, whatever was asked. */
export const HOST_SESSION_MAX_DAYS = 30;

/** The longest label a person or a client may ask a session to carry. */
export const HOST_SESSION_LABEL_MAX = 64;

/** Between the asked label and the host's authority: ` · ` (U+00B7). */
export const HOST_SESSION_LABEL_SEPARATOR = " · ";

/** What a label must be, said once: the refusals name it. */
export const HOST_SESSION_LABEL_RULES = `at most ${HOST_SESSION_LABEL_MAX} printable characters, no spaces around them, no "·", not starting with "did:"`;

/** `host[:port]`, lower case: a DNS name, an IPv4 address or a bracketed IPv6 one. */
const AUTHORITY = /^(?:[a-z0-9.-]+|\[[0-9a-f:.]+\])(?::\d{1,5})?$/;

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
 * is no label: Renown's console reads a label that is one as none. "·" is
 * the host's: it sets its authority off.
 */
export function hostSessionLabelProblem(label: unknown): string | undefined {
  if (
    typeof label === "string" &&
    label !== "" &&
    label.trim() === label &&
    label.length <= HOST_SESSION_LABEL_MAX &&
    !label.startsWith("did:") &&
    !label.includes("·") &&
    // eslint-disable-next-line no-control-regex
    !/[\u0000-\u001f\u007f]/.test(label)
  ) {
    return undefined;
  }
  return `the label ${JSON.stringify(label)} breaks the label rules (${HOST_SESSION_LABEL_RULES})`;
}

/**
 * The authority a host names itself by in its grants' labels: `host[:port]`
 * of its issuer (or of the URL a signer approves at), lower case, without
 * the scheme's default port or a trailing dot. Undefined for no http(s) URL.
 */
export function hostSessionAuthority(url: string): string | undefined {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return undefined;
  }
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    return undefined;
  }
  const authority = parsed.host.toLowerCase().replace(/\.(?=(:\d+)?$)/, "");
  return AUTHORITY.test(authority) ? authority : undefined;
}

/** The label a host gives a grant: the asked label, then its own authority. */
export function hostSessionLabel(label: string, authority: string): string {
  return `${label}${HOST_SESSION_LABEL_SEPARATOR}${authority}`;
}

/**
 * A grant's label taken apart: the asked label, and the authority of the
 * host that made the grant (after the last separator). Undefined for a
 * label that names no host.
 */
export function hostSessionLabelParts(
  label: string,
): { label: string; authority: string } | undefined {
  const at = label.lastIndexOf(HOST_SESSION_LABEL_SEPARATOR);
  if (at <= 0) return undefined;
  const authority = label.slice(at + HOST_SESSION_LABEL_SEPARATOR.length);
  return AUTHORITY.test(authority)
    ? { label: label.slice(0, at), authority }
    : undefined;
}

/**
 * Why a signer refuses to sign a host session's credential for a grant
 * described with `label` and `days`, approved at the host whose authority
 * is `authority` (the URL the signer read the grant from); undefined when it
 * signs.
 */
export function hostSessionGrantProblem(o: {
  label: unknown;
  days: unknown;
  authority: string | undefined;
}): string | undefined {
  const days = hostSessionDaysProblem(o.days);
  if (days) return days;
  if (typeof o.label !== "string") return hostSessionLabelProblem(o.label);
  const parts = hostSessionLabelParts(o.label);
  if (!parts) {
    return `the label ${JSON.stringify(o.label)} names no host (a host names itself in every grant's label: "<label>${HOST_SESSION_LABEL_SEPARATOR}<host>")`;
  }
  if (parts.authority !== o.authority) {
    return `the label ${JSON.stringify(o.label)} names ${parts.authority}, not ${o.authority ?? "the host"}, where it is approved: approving it would let ${o.authority ?? "that host"} sign as you at ${parts.authority}`;
  }
  return hostSessionLabelProblem(parts.label);
}

/**
 * Why a key refuses to sign a credential with `label` and `days`, whoever
 * asked: days outside 1 to 30, or a label that is neither a plain one (a
 * page's `connect`) nor a host session's `<label> · <authority>` within the
 * rules. Which host a session's label names is its caller's to check
 * ({@link hostSessionGrantProblem}).
 */
export function signedCredentialProblem(o: {
  label: unknown;
  days: unknown;
}): string | undefined {
  const days = hostSessionDaysProblem(o.days);
  if (days) return days;
  if (typeof o.label !== "string") return hostSessionLabelProblem(o.label);
  const parts = hostSessionLabelParts(o.label);
  return hostSessionLabelProblem(parts ? parts.label : o.label);
}
