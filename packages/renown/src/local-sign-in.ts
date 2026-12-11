import {
  credentialBindingOf,
  credentialRecordId,
  readCredentialRecord,
  readCredentialWithdrawal,
  writeCredentialRecord,
  type CredentialLike,
} from "@powerhousedao/shared/clis/credential-records";
import {
  IDENTITY_PASSWORD_ENV,
  PasswordRequiredError,
  pseudonymLabel,
  readActiveIdentity,
  WrongPasswordError,
} from "@powerhousedao/shared/clis/identity";
import {
  LOCAL_SIGN_IN_LABEL,
  LOCAL_SIGN_IN_RENEW_DAYS,
  type LocalSignInIssued,
  type LocalSignInIssuer,
  type LocalSignInRefusal,
  type LocalSignInSession,
} from "@powerhousedao/shared/clis/local-sign-in";
import {
  approvedSessionCredential,
  credentialEndsWithin,
  ensureSessionFile,
  readSessionFile,
  SESSION_LIFETIME_DAYS,
  sessionCredentialFor,
  sessionFilePath,
  sessionWithdrawn,
  writeSessionFile,
} from "@powerhousedao/shared/clis/sessions";
import { hostSessionGrantProblem } from "@powerhousedao/shared/host-tokens";
import { carriedCredentialOf } from "./carried-credential.js";
import { verifyCredentialSignature } from "./credential.js";
import { resolveActiveIdentity, type ActiveIdentity } from "./identity.js";
import type { PowerhouseVerifiableCredential } from "./types.js";
import { verifyAuthBearerToken } from "./utils.js";

/**
 * The issuing side of sign-in by link (F3d), for the process that serves
 * Connect on this computer: credentials signed by the person's pseudonym for
 * a page's session key, and for the data-folder sessions the host declares
 * (the Studio agent), with their records in the store's data folder; and,
 * for a page signed in here, for a switchboard's host session key the page
 * asked for (F3e part 2, `__ph/approve`). The key is unlocked once, with the
 * password the page sends, and kept in this process's memory only.
 */

type Env = Readonly<Record<string, string | undefined>>;

/** Declared sessions are renewed this long before their end: ahead of their
 * own renewal, which a locked key cannot make. */
const SESSION_RENEW_AHEAD_DAYS = 14;

const DAY_MS = 86_400_000;
const SESSION_DID = /^did:key:z[1-9A-HJ-NP-Za-km-z]{20,}$/;
/** The record kind of a page's credential: only such a record signs a page in. */
const PAGE_RECORD_SOURCE = "browser";

function refuse(
  status: LocalSignInRefusal["status"],
  reason: LocalSignInRefusal["reason"],
  label?: string,
): LocalSignInRefusal {
  return { ok: false, status, reason, ...(label ? { label } : {}) };
}

const isRefusal = (value: unknown): value is LocalSignInRefusal =>
  typeof value === "object" &&
  value !== null &&
  (value as { ok?: unknown }).ok === false;

export function createLocalSignInIssuer(o: {
  /** The store's data folder: its pseudonym, sessions and records. */
  dataDir: string;
  /** Data-folder sessions this host issues for (labels). */
  sessions?: readonly string[];
  env?: Env;
  now?: () => number;
  /** The host's Renown: the login there is the one that acts. */
  renownUrl?: string;
  /** The project whose `auth.renown.url` selects the login. */
  projectDir?: string;
}): LocalSignInIssuer {
  const env = o.env ?? process.env;
  const select = {
    ...(o.renownUrl ? { renownUrl: o.renownUrl } : {}),
    ...(o.projectDir ? { projectDir: o.projectDir } : {}),
  };
  const now = o.now ?? Date.now;
  const declared = new Set(o.sessions ?? []);
  let unlocked: ActiveIdentity | undefined;
  // One unlock at a time: scrypt is costly, and two would race the cache.
  let queue: Promise<unknown> = Promise.resolve();
  const serial = <T>(task: () => Promise<T>): Promise<T> => {
    const run = queue.then(task, task);
    queue = run.catch(() => undefined);
    return run;
  };

  /** Runs `use` as the unlocked pseudonym, unlocking it with `password`. */
  async function asPseudonym<T>(
    password: string | undefined,
    use: (identity: ActiveIdentity) => Promise<T>,
  ): Promise<T | LocalSignInRefusal> {
    const info = readActiveIdentity({ dataDir: o.dataDir, env, ...select });
    if (info?.kind === "renown") {
      unlocked = undefined;
      return refuse(409, "renown-login", info.label);
    }
    if (unlocked && info && unlocked.address !== info.address) {
      unlocked = undefined;
    }
    let identity = unlocked;
    if (!identity) {
      if (
        info?.encrypted &&
        password === undefined &&
        env[IDENTITY_PASSWORD_ENV] === undefined
      ) {
        return refuse(423, "password-required");
      }
      // Nobody logged in and no pseudonym yet: it is made now (D2).
      const resolved = await resolveActiveIdentity({
        dataDir: o.dataDir,
        interactive: false,
        create: true,
        env,
        ...select,
        ...(password === undefined ? {} : { password }),
      });
      if (!resolved || resolved.kind !== "pseudonym") {
        return refuse(409, "renown-login", resolved?.label);
      }
      identity = resolved;
    }
    try {
      const result = await use(identity);
      unlocked = identity;
      return result;
    } catch (error) {
      if (error instanceof WrongPasswordError) {
        return refuse(401, "wrong-password");
      }
      if (error instanceof PasswordRequiredError) {
        return refuse(423, "password-required");
      }
      throw error;
    }
  }

  /** The declared session `label`'s credential, issued when it needs one. */
  async function issueSession(
    identity: ActiveIdentity,
    label: string,
  ): Promise<LocalSignInSession | undefined> {
    const file = sessionFilePath({
      place: "data-folder",
      label,
      address: "",
      dataDir: o.dataDir,
      env,
    });
    const session = ensureSessionFile(file, label);
    // A wallet approved it: it signs as that wallet, not the pseudonym.
    if (approvedSessionCredential(session, { dataDir: o.dataDir, env })) {
      return undefined;
    }
    const held = sessionCredentialFor(session, identity.address, now());
    if (held && sessionWithdrawn({ dataDir: o.dataDir, session })) {
      return { label, withdrawn: true };
    }
    if (held && !credentialEndsWithin(held, SESSION_RENEW_AHEAD_DAYS, now())) {
      return {
        label,
        ...(held.expirationDate ? { expiresAt: held.expirationDate } : {}),
      };
    }
    const credential = await identity.issueSessionCredential!(session.did, {
      label,
      expiresInDays: SESSION_LIFETIME_DAYS,
    });
    writeSessionFile(file, {
      ...(readSessionFile(file) ?? session),
      credential: credential as CredentialLike,
    });
    writeCredentialRecord({
      dataDir: o.dataDir,
      credential: credential as CredentialLike,
      source: "cli",
      writtenBy: label,
    });
    return { label, expiresAt: credential.expirationDate! };
  }

  async function declaredSessions(
    identity: ActiveIdentity,
    labels: Iterable<string>,
  ): Promise<LocalSignInSession[]> {
    const issued: LocalSignInSession[] = [];
    for (const label of labels) {
      const session = await issueSession(identity, label);
      if (session) issued.push(session);
    }
    return issued;
  }

  /** A credential for the page's `sessionDid`, recorded in the store. */
  async function issuePage(
    identity: ActiveIdentity,
    sessionDid: string,
  ): Promise<LocalSignInIssued> {
    const credential = await identity.issueSessionCredential!(sessionDid, {
      label: LOCAL_SIGN_IN_LABEL,
      expiresInDays: SESSION_LIFETIME_DAYS,
    });
    writeCredentialRecord({
      dataDir: o.dataDir,
      credential: credential as CredentialLike,
      source: PAGE_RECORD_SOURCE,
      writtenBy: "connect sign-in",
    });
    // Unlocked with a password: the sessions that cannot ask for one get
    // theirs now. A plain key leaves them to issue their own.
    const sessions = identity.encrypted
      ? await declaredSessions(identity, declared)
      : [];
    const expiresAt = credential.expirationDate!;
    return {
      ok: true,
      credential,
      identity: {
        kind: "pseudonym",
        address: identity.address,
        label: pseudonymLabel(identity.address),
      },
      expiresAt,
      renewFrom: new Date(
        Date.parse(expiresAt) - LOCAL_SIGN_IN_RENEW_DAYS * DAY_MS,
      ).toISOString(),
      sessions,
    };
  }

  /**
   * The page session a bearer is of, when its credential was issued here.
   * With `audiences` (the endpoint's names), it must name one of them (F3g).
   */
  async function pageOf(
    bearer: string,
    audiences?: readonly string[],
  ): Promise<{ sessionDid: string } | LocalSignInRefusal> {
    let reason: LocalSignInRefusal["reason"] = "bad-bearer";
    const verified = await verifyAuthBearerToken(bearer, {
      ...(audiences ? { audiences } : {}),
      onRefused: (why) => {
        reason = why;
      },
    }).catch(() => false as const);
    if (!verified) return refuse(401, reason);
    // The bearer's signer: the page's session key.
    const { issuer } = verified as { issuer?: unknown };
    if (typeof issuer !== "string") return refuse(401, "bad-bearer");
    const sessionDid = issuer;
    const carried: PowerhouseVerifiableCredential | undefined =
      carriedCredentialOf(verified);
    const binding = carried && credentialBindingOf(carried as CredentialLike);
    const info = readActiveIdentity({ dataDir: o.dataDir, env, ...select });
    if (info?.kind === "renown") return refuse(409, "renown-login", info.label);
    if (
      !carried ||
      !binding ||
      binding.sessionDid !== sessionDid ||
      carried.credentialSubject.app !== LOCAL_SIGN_IN_LABEL ||
      !info ||
      binding.address !== info.address.toLowerCase() ||
      !(await verifyCredentialSignature(carried).catch(() => false))
    ) {
      return refuse(401, "not-issued-here");
    }
    const id = credentialRecordId(binding);
    const record = readCredentialRecord({ dataDir: o.dataDir, id });
    if (!record) {
      return readCredentialWithdrawal({ dataDir: o.dataDir, id })
        ? refuse(401, "withdrawn")
        : refuse(401, "not-issued-here");
    }
    // A page's credential is recorded as the page's (`source: "browser"`,
    // by issuePage); any other kind with the label "connect" is none: a
    // host session labelled so on the local switchboard, whose record lands
    // in this data folder, does not pass as a page.
    if (record.source !== PAGE_RECORD_SOURCE) {
      return refuse(401, "not-issued-here");
    }
    if (credentialEndsWithin(carried as CredentialLike, 0, now())) {
      return refuse(401, "expired");
    }
    return { sessionDid };
  }

  return {
    signIn: ({ sessionDid, password }) =>
      serial(async () => {
        if (!SESSION_DID.test(sessionDid)) return refuse(400, "bad-session");
        return asPseudonym(password, (identity) =>
          issuePage(identity, sessionDid),
        );
      }),

    renew: ({ bearer, password, audiences }) =>
      serial(async () => {
        const page = await pageOf(bearer, audiences);
        if (isRefusal(page)) return page;
        return asPseudonym(password, (identity) =>
          issuePage(identity, page.sessionDid),
        );
      }),

    unlock: ({ bearer, password, sessions, audiences }) =>
      serial(async () => {
        if (sessions.some((label) => !declared.has(label))) {
          return refuse(403, "undeclared-session");
        }
        const page = await pageOf(bearer, audiences);
        if (isRefusal(page)) return page;
        const result = await asPseudonym(password, async (identity) => ({
          ok: true as const,
          sessions: await declaredSessions(identity, sessions),
        }));
        return result;
      }),

    renewSessions: () =>
      serial(async () => {
        const identity = unlocked;
        // A plain key: the sessions renew their own. Locked: nothing to do.
        if (!identity?.encrypted || declared.size === 0) return [];
        const info = readActiveIdentity({ dataDir: o.dataDir, env, ...select });
        if (info?.kind !== "pseudonym" || info.address !== identity.address) {
          return [];
        }
        return declaredSessions(identity, declared);
      }),

    // F3e part 2: a switchboard's host session key, for a page signed in
    // here. Nothing is recorded in this store: the switchboard records the
    // credential when it approves its grant. The bearer is checked first,
    // and the grant read from the switchboard, outside the queue: a
    // switchboard's answer holds no sign-in, renewal or unlock. Only the
    // signing waits its turn.
    hostSessionCredential: async ({ bearer, password, audiences, grant }) => {
      const page = await pageOf(bearer, audiences);
      if (isRefusal(page)) return page;
      const read = await grant();
      if (!read.ok) return read;
      if (!SESSION_DID.test(read.sessionDid)) {
        return refuse(400, "bad-session");
      }
      // The signer decides what it signs, whatever the switchboard said.
      const problem = hostSessionGrantProblem(read);
      if (problem) {
        return {
          ok: false as const,
          status: 409 as const,
          reason: "bad-grant" as const,
          error: `This computer signs no such grant: ${problem}.`,
        };
      }
      return serial(() =>
        asPseudonym(password, async (identity) => ({
          ok: true as const,
          credential: await identity.issueSessionCredential!(read.sessionDid, {
            label: read.label,
            expiresInDays: read.days,
          }),
        })),
      );
    },
  };
}
