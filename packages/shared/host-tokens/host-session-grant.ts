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
 * may not hold "·" nor a dot like it, and the authority is read after the
 * last separator. The whole label is at most 64 characters, the most
 * Renown's console shows, so the host's name leaves the asked label less. A
 * signer refuses a label that names another host than the one it approves
 * at, and a host refuses a credential whose label does not end in its own
 * authority. So a host that relays another host's grant to the person gets
 * nothing it can use: signed for its own name, the other host refuses the
 * credential; signed for the other's, the signer refuses it.
 */

/** The longest a host session lives, whatever was asked. */
export const HOST_SESSION_MAX_DAYS = 30;

/**
 * The longest label a session's credential carries, a host session's
 * `<label> · <authority>` whole: what Renown's console shows and signs
 * (renown.id `app/src/utils/console-link.ts`, `MAX_SESSION_LABEL_LENGTH`),
 * counted as it counts them, in UTF-16 code units (`String.length`).
 */
export const HOST_SESSION_LABEL_MAX = 64;

/** Between the asked label and the host's authority: ` · ` (U+00B7). */
export const HOST_SESSION_LABEL_SEPARATOR = " · ";

/** What a label must be, said once: the refusals name it. */
export const HOST_SESSION_LABEL_RULES = `at most ${HOST_SESSION_LABEL_MAX} characters, a host's " · <host>" included; no control, format or line-break characters; no spaces around them; no "·" nor a dot like it; not starting with "did:"`;

/**
 * What no label holds, as people read labels (consent screens, the
 * terminal, `ph token list`, an operation's `app.name`): controls (C0, DEL,
 * C1), format characters (zero-width, bidi, the BOM), line and paragraph
 * separators. Renown's console refuses the controls too.
 */
const UNSHOWABLE = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u;
const UNSHOWABLE_ALL = /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu;

/**
 * The separator's "·" (U+00B7) and what reads as it: U+0387 (which NFC
 * makes U+00B7), U+2022, U+2219, U+22C5, U+30FB, U+FF65. Only a host writes
 * the separator, so an asked label holds none of them.
 */
const SEPARATOR_LIKE =
  /[\u{b7}\u{387}\u{2022}\u{2219}\u{22c5}\u{30fb}\u{ff65}]/u;

/** Whether `text` holds a character no label may: a control, format or line-break one. */
export function holdsUnshowable(text: string): boolean {
  return UNSHOWABLE.test(text);
}

/**
 * `text` without its control, format and line-break characters: what a
 * terminal or a page prints of a string another party wrote.
 */
export function showableText(text: string): string {
  return text.replace(UNSHOWABLE_ALL, "");
}

/** `value` as a refusal quotes it: a string's unshowable characters as `\u{…}`. */
function quoted(value: unknown): string {
  if (typeof value !== "string") return String(value);
  return `"${value.replace(UNSHOWABLE_ALL, (char) => `\\u{${char.codePointAt(0)!.toString(16)}}`)}"`;
}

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
    !SEPARATOR_LIKE.test(label) &&
    !UNSHOWABLE.test(label)
  ) {
    return undefined;
  }
  return `the label ${quoted(label)} breaks the label rules (${HOST_SESSION_LABEL_RULES})`;
}

/**
 * How many characters a label asked at the host `authority` may have: the
 * whole `<label> · <authority>` is at most {@link HOST_SESSION_LABEL_MAX}.
 * Below 1, no label fits.
 */
export function hostSessionLabelRoom(authority: string): number {
  return (
    HOST_SESSION_LABEL_MAX -
    HOST_SESSION_LABEL_SEPARATOR.length -
    authority.length
  );
}

/**
 * Why `label` cannot be asked at the host `authority`; undefined when it
 * can: the label rules, and room for the host's name after it.
 */
export function hostSessionAskedLabelProblem(
  label: unknown,
  authority: string,
): string | undefined {
  const rules = hostSessionLabelProblem(label);
  if (rules) return rules;
  const asked = label as string;
  const room = hostSessionLabelRoom(authority);
  if (asked.length <= room) return undefined;
  return room < 1
    ? `the host name ${authority} leaves no room for a label: "<label>${HOST_SESSION_LABEL_SEPARATOR}${authority}" is at most ${HOST_SESSION_LABEL_MAX} characters`
    : `the label ${quoted(asked)} is ${asked.length} characters, and ${authority} leaves room for ${room}: "<label>${HOST_SESSION_LABEL_SEPARATOR}${authority}" is at most ${HOST_SESSION_LABEL_MAX} characters, what Renown's console shows`;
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
    return `the label ${quoted(o.label)} names no host (a host names itself in every grant's label: "<label>${HOST_SESSION_LABEL_SEPARATOR}<host>")`;
  }
  if (parts.authority !== o.authority) {
    return `the label ${quoted(o.label)} names ${parts.authority}, not ${o.authority ?? "the host"}, where it is approved: approving it would let ${o.authority ?? "that host"} sign as you at ${parts.authority}`;
  }
  return hostSessionAskedLabelProblem(parts.label, parts.authority);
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
  return parts
    ? hostSessionAskedLabelProblem(parts.label, parts.authority)
    : hostSessionLabelProblem(o.label);
}
