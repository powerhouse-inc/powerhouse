import type { JwtHandler } from "@powerhousedao/reactor";
import type { CredentialLike } from "@powerhousedao/shared/clis/credential-records";
import {
  approvedSessionCredential,
  credentialEndsWithin,
  readSessionFile,
  SESSION_RENEW_DAYS,
  sessionFilePath,
  sessionWithdrawn,
} from "@powerhousedao/shared/clis/sessions";
import { DEFAULT_RENOWN_URL } from "@powerhousedao/shared/constants";
import {
  hostSessionAskedLabelProblem,
  hostSessionAuthority,
  hostSessionLabel,
} from "@powerhousedao/shared/host-tokens";
import {
  openSession,
  pollSessionApproval,
  startSessionApproval,
  type OpenSession,
  type SessionApproval,
} from "@renown/sdk/identity";
import type { ILogger } from "document-model";

type Env = Readonly<Record<string, string | undefined>>;

/**
 * Who signs a switchboard's outgoing sync (`sync.session`): `data-folder`, a
 * session of its own data folder that a person approved at Renown's console.
 */
export type SyncSessionMode = "data-folder";

/** The label a sync session names its peer after: `<label> · <authority>`. */
export const SYNC_SESSION_LABEL = "Switchboard sync";
/** The days a sync session's approval asks for when the caller names none. */
export const SYNC_SESSION_DAYS = 30;
/** The most days Renown's console signs a credential for. */
export const SYNC_SESSION_MAX_DAYS = 365;

/** How long a bearer of the sync session lives. */
const BEARER_SECONDS = 60;
/** How long a started approval waits for the person before it is dropped. */
const PENDING_MS = 30 * 60 * 1000;

/**
 * `none`: no approved session and none asked for; `pending`: an approval
 * waits at Renown's console; `approved`: the session signs; `expired`: its
 * credential ended; `withdrawn`: this data folder withdrew it.
 */
export type SyncSessionStatus =
  | "none"
  | "pending"
  | "approved"
  | "expired"
  | "withdrawn";

/** A peer's sync session, as `syncSessionStatus` reports it. */
export type SyncSessionState = {
  /** The peer's authority (`host[:port]`), which the label ends in. */
  host: string;
  label: string;
  status: SyncSessionStatus;
  /** The session key's did:key, once the key exists. */
  sessionDid: string | null;
  /** The wallet that approved it. */
  address: string | null;
  /** When the issued credential ends: its own date, not the days asked. */
  expirationDate: string | null;
  /** Renown's console page, while an approval waits there. */
  approvalUrl: string | null;
  /** The console session the page reports to, while an approval waits. */
  code: string | null;
};

/** A switchboard's sync session: its bearers, and the approval behind them. */
export interface SyncSessionHandle {
  /** Bearers of the peer's sync session; undefined (anonymous) without one. */
  readonly jwtHandler: JwtHandler;
  /**
   * Starts the approval of the session for the peer at `host` (any URL on
   * it) at Renown's console, unless one signs and has more than a week left.
   */
  startApproval(o: { host: string; expiresInDays?: number }): SyncSessionState;
  /** The session for the peer at `host`; a waiting approval is asked once. */
  status(host: string): Promise<SyncSessionState>;
}

/** A sync session request this host refuses, with why. */
export class SyncSessionRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SyncSessionRequestError";
  }
}

type Pending = { approval: SessionApproval; startedAt: number };

/**
 * The sync session of the data folder `dataDir`: per peer, the session
 * `<label> · <authority>` in `<dataDir>/.ph/sessions/`, a key of its own that
 * a person approves once at `renownUrl`'s console. It signs as that person;
 * the switchboard's own key is never presented. With no approved session (or
 * one this folder withdrew, or one that ended) the sync goes anonymous, and
 * that is logged once per peer at info.
 */
export function createDataFolderSyncSession(o: {
  dataDir: string;
  /** The label before ` · <authority>`; {@link SYNC_SESSION_LABEL} if unset. */
  label?: string;
  /** The Renown whose console approves it; the default Renown if unset. */
  renownUrl?: string;
  env?: Env;
  logger?: ILogger;
}): SyncSessionHandle {
  const prefix = o.label ?? SYNC_SESSION_LABEL;
  const renownUrl = o.renownUrl ?? DEFAULT_RENOWN_URL;
  const env = o.env ?? process.env;
  const pending = new Map<string, Pending>();
  const opened = new Map<string, OpenSession>();
  const waiting = new Set<string>();

  const authorityOf = (host: string): string => {
    const authority = hostSessionAuthority(host);
    if (!authority) {
      throw new SyncSessionRequestError(
        `"${host}" is no http(s) URL of a host to sync with.`,
      );
    }
    return authority;
  };
  const fileOf = (label: string) =>
    sessionFilePath({
      place: "data-folder",
      label,
      address: "",
      dataDir: o.dataDir,
      env,
    });
  const pendingOf = (label: string): Pending | undefined => {
    const entry = pending.get(label);
    if (entry && Date.now() - entry.startedAt > PENDING_MS) {
      pending.delete(label);
      return undefined;
    }
    return entry;
  };

  function read(authority: string, label: string): SyncSessionState {
    const session = readSessionFile(fileOf(label));
    const asked = pendingOf(label);
    const state: SyncSessionState = {
      host: authority,
      label,
      status: asked ? "pending" : "none",
      sessionDid: session?.did ?? null,
      address: null,
      expirationDate: null,
      approvalUrl: asked?.approval.url ?? null,
      code: asked?.approval.sessionId ?? null,
    };
    const credential = session?.credential;
    if (!session || !credential) return state;
    if (credential.credentialSubject.id !== session.did) return state;
    const signed = {
      address: credential.issuer.ethereumAddress,
      expirationDate: credential.expirationDate ?? null,
    };
    if (!approvedSessionCredential(session, { dataDir: o.dataDir, env })) {
      // Ended, or the store's pseudonym signed it: no wallet approved it.
      if (!credentialEndsWithin(credential, 0) || asked) return state;
      return { ...state, ...signed, status: "expired" };
    }
    if (sessionWithdrawn({ dataDir: o.dataDir, session })) {
      return asked ? state : { ...state, ...signed, status: "withdrawn" };
    }
    // A waiting approval renews a session that still signs.
    return { ...state, ...signed, status: "approved" };
  }

  async function open(label: string): Promise<OpenSession> {
    const held = opened.get(label);
    // A held session signs until its credential ends or this folder
    // withdraws it; both are read without opening it again.
    if (
      held &&
      !credentialEndsWithin(held.credential as CredentialLike, 0) &&
      !sessionWithdrawn({
        dataDir: o.dataDir,
        session: { credential: held.credential as CredentialLike },
      })
    ) {
      return held;
    }
    opened.delete(label);
    const session = await openSession({
      dataDir: o.dataDir,
      label,
      place: "data-folder",
      interactive: false,
      pseudonym: false,
      reissueWithdrawn: false,
      target: { dataDir: o.dataDir },
      renownUrl,
      env,
    });
    opened.set(label, session);
    return session;
  }

  const jwtHandler: JwtHandler = async (url) => {
    const authority = hostSessionAuthority(url);
    if (!authority) return undefined;
    const label = hostSessionLabel(prefix, authority);
    try {
      const token = await (
        await open(label)
      ).bearer({ aud: authority, expiresIn: BEARER_SECONDS });
      waiting.delete(label);
      return token;
    } catch (error) {
      opened.delete(label);
      if (!waiting.has(label)) {
        waiting.add(label);
        o.logger?.info(
          "Sync with @host waits for the approval of the session @label at Renown (syncSessionApproval); it goes anonymous until then: @reason",
          authority,
          JSON.stringify(label),
          error instanceof Error ? error.message : String(error),
        );
      }
      return undefined;
    }
  };

  return {
    jwtHandler,

    startApproval({ host, expiresInDays }) {
      const authority = authorityOf(host);
      const problem = hostSessionAskedLabelProblem(prefix, authority);
      if (problem) throw new SyncSessionRequestError(`sync.label: ${problem}`);
      const days = expiresInDays ?? SYNC_SESSION_DAYS;
      if (!Number.isInteger(days) || days < 1 || days > SYNC_SESSION_MAX_DAYS) {
        throw new SyncSessionRequestError(
          `${String(days)} days: a sync session runs a whole number of days from 1 to ${SYNC_SESSION_MAX_DAYS}.`,
        );
      }
      const label = hostSessionLabel(prefix, authority);
      const current = read(authority, label);
      const session = readSessionFile(fileOf(label));
      if (
        current.status === "approved" &&
        !credentialEndsWithin(session?.credential, SESSION_RENEW_DAYS)
      ) {
        return current;
      }
      const approval = startSessionApproval({
        dataDir: o.dataDir,
        label,
        renownUrl,
        host: new URL(host).origin,
        expiresInDays: days,
        env,
      });
      pending.set(label, { approval, startedAt: Date.now() });
      return read(authority, label);
    },

    async status(host) {
      const authority = authorityOf(host);
      const label = hostSessionLabel(prefix, authority);
      const asked = pendingOf(label);
      if (asked) {
        try {
          const result = await pollSessionApproval({
            approval: asked.approval,
            renownUrl,
            timeoutMs: 0,
            target: { dataDir: o.dataDir },
          });
          if (result.status === "ready" && pending.get(label) === asked) {
            pending.delete(label);
            opened.delete(label);
          }
        } catch (error) {
          o.logger?.warn(
            "The approval of the session @label could not be read at Renown: @error",
            JSON.stringify(label),
            error instanceof Error ? error.message : String(error),
          );
        }
      }
      return read(authority, label);
    },
  };
}
