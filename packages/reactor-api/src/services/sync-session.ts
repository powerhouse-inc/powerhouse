import type { JwtHandler } from "@powerhousedao/reactor";
import {
  appKeyPath,
  readAppKeyFile,
} from "@powerhousedao/shared/clis/app-identity";
import {
  writeCredentialRecord,
  type CredentialLike,
} from "@powerhousedao/shared/clis/credential-records";
import {
  warnNotOwnerOnly,
  writeOwnerOnlyFile,
} from "@powerhousedao/shared/clis/owner-only";
import {
  approvedSessionCredential,
  credentialEndsWithin,
  SESSION_RENEW_DAYS,
  sessionWithdrawn,
} from "@powerhousedao/shared/clis/sessions";
import { DEFAULT_RENOWN_URL } from "@powerhousedao/shared/constants";
import { hostSessionAuthority } from "@powerhousedao/shared/host-tokens";
import {
  consoleApprovalUrl,
  pollConsoleCredential,
} from "@renown/sdk/identity";
import {
  MemoryKeyStorage,
  RenownCryptoBuilder,
  type IRenownCrypto,
  type JwkKeyPair,
  type PowerhouseVerifiableCredential,
} from "@renown/sdk/node";
import type { ILogger } from "document-model";
import { randomUUID } from "node:crypto";
import fs from "node:fs";
import path from "node:path";

type Env = Readonly<Record<string, string | undefined>>;

/**
 * Who signs a switchboard's outgoing sync (`sync.session`): `data-folder`,
 * the app's founding key (`<project>/.ph/app.key.json`) under a credential
 * a person signed at Renown's console, kept in the data folder.
 */
export type SyncSessionMode = "data-folder";

/**
 * The label the person's credential for the app key signs. The sync keeps no
 * credential with another label (`credentialSubject.app`).
 */
export const SYNC_SESSION_LABEL = "sync";
/** The days a sync approval asks for when the caller names none. */
export const SYNC_SESSION_DAYS = 30;
/** The most days Renown's console signs a credential for. */
export const SYNC_SESSION_MAX_DAYS = 365;
/**
 * {@link SyncSessionState.renewal} after a renewal Renown's console could not
 * make: while a wallet holds a live credential for the key, the console hands
 * that one back and signs no second one (a renown.id change).
 */
export const CONSOLE_CANNOT_RENEW_YET = "console-cannot-renew-yet";

/** How long a bearer of the sync session lives. */
const BEARER_SECONDS = 60;
/** How long a started approval waits for the person before it is dropped. */
const PENDING_MS = 30 * 60 * 1000;

/**
 * `no-app-identity`: the project has no founding key (a project made before
 * `ph init` minted one; `ph identity app` gives it one); `none`: no approved
 * credential and none asked for; `pending`: an approval waits at Renown's
 * console; `approved`: the app key signs for the person; `expired`: the
 * credential ended; `withdrawn`: this data folder withdrew it; `error`: an
 * approval landed, but this host could not keep its credential.
 */
export type SyncSessionStatus =
  | "no-app-identity"
  | "none"
  | "pending"
  | "approved"
  | "expired"
  | "withdrawn"
  | "error";

/** The sync session, as `syncSessionStatus` reports it. */
export type SyncSessionState = {
  status: SyncSessionStatus;
  /** The label the credential signs ({@link SYNC_SESSION_LABEL}). */
  label: string;
  /** The app's DID: the founding key's, the credential's subject. */
  appDid: string | null;
  /** The wallet that approved it. */
  address: string | null;
  /** When the issued credential ends: its own date, not the days asked. */
  expirationDate: string | null;
  /** Renown's console page, while an approval waits there. */
  approvalUrl: string | null;
  /** The console session the page reports to, while an approval waits. */
  code: string | null;
  /** The install (`host[:port]`) the waiting approval names. */
  host: string | null;
  /**
   * Why the console's answer was not kept: a credential with another label
   * (the approval stays `pending`), one this data folder withdrew
   * (`withdrawn`), or a failure to keep it (`error`).
   */
  reason: string | null;
  /**
   * {@link CONSOLE_CANNOT_RENEW_YET}: a renewal was asked and the console
   * returned the credential held, which still ends at `expirationDate`.
   */
  renewal: string | null;
};

/** A switchboard's sync session: its bearers, and the approval behind them. */
export interface SyncSessionHandle {
  /** Bearers of the app key for the person; undefined (anonymous) without. */
  readonly jwtHandler: JwtHandler;
  /**
   * Starts the approval of the app key for the person at Renown's console,
   * naming the install at `host` (any URL on it), unless a credential signs
   * and has more than a week left. Asked again for the same install and days
   * while an approval waits, it returns that one (the same link and code).
   */
  startApproval(o: { host: string; expiresInDays?: number }): SyncSessionState;
  /**
   * The sync session. A waiting approval is asked at Renown once, and the
   * credential the console returns is kept here when it is the sync's.
   */
  status(): Promise<SyncSessionState>;
}

/** A sync session request this host refuses, with why. */
export class SyncSessionRequestError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SyncSessionRequestError";
  }
}

const CREDENTIAL_FORMAT = "ph-app-credential";

/** What the data folder keeps of the app key's sync credential. */
export type SyncCredentialFile = {
  format: typeof CREDENTIAL_FORMAT;
  version: 1;
  label: string;
  /** The app's DID, which the credential names as its subject. */
  did: string;
  credential: CredentialLike;
};

/** Where the data folder keeps the app key's sync credential. */
export function syncCredentialFile(dataDir: string): string {
  return path.join(
    path.resolve(dataDir),
    ".ph",
    "app-credentials",
    `${SYNC_SESSION_LABEL}.json`,
  );
}

/**
 * The app key's sync credential in `dataDir`; undefined when none, unreadable,
 * or labelled other than {@link SYNC_SESSION_LABEL}.
 */
export function readSyncCredential(
  dataDir: string,
): SyncCredentialFile | undefined {
  try {
    const value = JSON.parse(
      fs.readFileSync(syncCredentialFile(dataDir), "utf8"),
    ) as Partial<SyncCredentialFile> | null;
    // Read from disk: any part of the credential may be missing.
    const credential = value?.credential as
      | { credentialSubject?: { app?: unknown } }
      | null
      | undefined;
    if (
      value?.format !== CREDENTIAL_FORMAT ||
      typeof value.did !== "string" ||
      typeof credential !== "object" ||
      credential?.credentialSubject?.app !== SYNC_SESSION_LABEL
    ) {
      return undefined;
    }
    return value as SyncCredentialFile;
  } catch {
    return undefined;
  }
}

/**
 * Keeps `credential`, which a wallet signed for the app key `did`, in
 * `dataDir`, readable by the user alone.
 */
export function writeSyncCredential(
  dataDir: string,
  did: string,
  credential: CredentialLike,
): void {
  const file = syncCredentialFile(dataDir);
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const kept: SyncCredentialFile = {
    format: CREDENTIAL_FORMAT,
    version: 1,
    label: SYNC_SESSION_LABEL,
    did,
    credential,
  };
  if (!writeOwnerOnlyFile(file, `${JSON.stringify(kept, null, 2)}\n`)) {
    warnNotOwnerOnly(file);
  }
}

/**
 * Why `credential`, which Renown's console returned for the app key `did`, is
 * not the sync's; undefined when it is. The console returns the newest live
 * credential the wallet holds for the key, whatever its label.
 */
function notTheSyncCredential(
  credential: CredentialLike,
  did: string,
): string | undefined {
  const subject = credential.credentialSubject as
    | Partial<CredentialLike["credentialSubject"]>
    | undefined;
  if (subject?.app !== SYNC_SESSION_LABEL) {
    return `The console returned a credential labelled ${JSON.stringify(subject?.app ?? "")}; the sync needs one labelled "${SYNC_SESSION_LABEL}". The console hands back a credential the wallet holds for the app key until it ends or is withdrawn at Renown, and a console older than renown.id 2.1.0 labels every one "renown-app".`;
  }
  if (subject.id !== did) {
    return `The console returned a credential for ${String(subject.id)}; the sync needs one for the app key ${did}.`;
  }
  return undefined;
}

type Pending = {
  sessionId: string;
  did: string;
  url: string;
  /** The install's authority (`host[:port]`), as the state names it. */
  host: string;
  /** The install's origin, as the console page names it. */
  origin: string;
  days: number;
  /** Asked while a credential signs: a renewal. */
  renewing: boolean;
  startedAt: number;
  /** Why what the console returned was not kept; the approval still waits. */
  reason?: string;
};

/** An approval that landed and was not kept, and why. */
type Refusal = { status: "withdrawn" | "error"; reason: string };

type Signer = {
  crypto: IRenownCrypto;
  credential: CredentialLike;
};

/**
 * The sync session of a project: the app's founding key at
 * `<projectDir>/.ph/app.key.json` signs, under the credential a person signs
 * for it at `renownUrl`'s console ("sync": the app acting for that person),
 * kept with its record in the data folder `dataDir`. Bearers name the peer's
 * authority. Without a founding key, an approved credential, or with one that
 * ended or this folder withdrew, the sync goes anonymous, and that is logged
 * once at info. The switchboard's own key is never presented.
 */
export function createDataFolderSyncSession(o: {
  /** The project whose founding key signs. */
  projectDir: string;
  /** The data folder the credential and its record are kept in. */
  dataDir: string;
  /** The Renown whose console approves it; the default Renown if unset. */
  renownUrl?: string;
  env?: Env;
  logger?: ILogger;
}): SyncSessionHandle {
  const renownUrl = o.renownUrl ?? DEFAULT_RENOWN_URL;
  const env = o.env ?? process.env;
  const keyFile = appKeyPath(o.projectDir);
  let pending: Pending | undefined;
  let built: { did: string; crypto: IRenownCrypto } | undefined;
  let waitingFor: string | undefined;
  /** The last approval that landed and was not kept; until one is asked again. */
  let refused: Refusal | undefined;
  /** The credential a renewal brought back unchanged, by id. */
  let unrenewed: string | undefined;

  const pendingNow = (): Pending | undefined => {
    if (pending && Date.now() - pending.startedAt > PENDING_MS) {
      pending = undefined;
    }
    return pending;
  };

  /** Whether `credential`, for the app key `did`, signs here. */
  const signs = (did: string, credential: CredentialLike): boolean => {
    const session = { did, credential };
    return (
      approvedSessionCredential(session, { dataDir: o.dataDir, env }) !==
        undefined && !sessionWithdrawn({ dataDir: o.dataDir, session })
    );
  };

  /** `state` with the credential held for the app key `did`. */
  function heldState(state: SyncSessionState, did: string): SyncSessionState {
    const asked = pendingNow();
    const credential = readSyncCredential(o.dataDir)?.credential;
    if (!credential || credential.credentialSubject.id !== did) {
      return state;
    }
    const signed = {
      address: credential.issuer.ethereumAddress,
      expirationDate: credential.expirationDate ?? null,
    };
    const session = { did, credential };
    if (!approvedSessionCredential(session, { dataDir: o.dataDir, env })) {
      // Ended, or the store's pseudonym signed it: no wallet approved it.
      if (!credentialEndsWithin(credential, 0) || asked) return state;
      return { ...state, ...signed, status: "expired" };
    }
    if (sessionWithdrawn({ dataDir: o.dataDir, session })) {
      return asked ? state : { ...state, ...signed, status: "withdrawn" };
    }
    // A waiting approval renews a credential that still signs.
    return {
      ...state,
      ...signed,
      status: "approved",
      renewal: credential.id === unrenewed ? CONSOLE_CANNOT_RENEW_YET : null,
    };
  }

  function read(): SyncSessionState {
    const key = readAppKeyFile(keyFile);
    const asked = pendingNow();
    const state: SyncSessionState = {
      status: asked ? "pending" : "none",
      label: SYNC_SESSION_LABEL,
      appDid: key?.did ?? null,
      address: null,
      expirationDate: null,
      approvalUrl: asked?.url ?? null,
      code: asked?.sessionId ?? null,
      host: asked?.host ?? null,
      reason: asked?.reason ?? null,
      renewal: null,
    };
    if (!key) {
      return {
        ...state,
        status: "no-app-identity",
        approvalUrl: null,
        code: null,
        host: null,
        reason: null,
      };
    }
    const current = heldState(state, key.did);
    if (asked || !refused) return current;
    // A credential still signing keeps signing; else the refusal is the state.
    return current.status === "approved"
      ? { ...current, reason: refused.reason }
      : { ...current, status: refused.status, reason: refused.reason };
  }

  /**
   * Keeps `credential`, which the console returned for `asked`: its record
   * first (the store's own door takes it, `ph credentials withdraw` stops it,
   * and a withdrawal here refuses it), then the file the sync signs with. A
   * credential that is not the sync's leaves the approval waiting; one the
   * record refuses leaves nothing kept. Either way the state says why.
   */
  function keep(asked: Pending, credential: CredentialLike): void {
    if (readAppKeyFile(keyFile)?.did !== asked.did) {
      // The founding key changed while the person approved the old one.
      pending = undefined;
      return;
    }
    const wrong = notTheSyncCredential(credential, asked.did);
    if (wrong) {
      if (asked.reason !== wrong) {
        asked.reason = wrong;
        o.logger?.warn(
          "Renown's console returned a credential the sync does not keep: @reason",
          wrong,
        );
      }
      return;
    }
    pending = undefined;
    const held = readSyncCredential(o.dataDir)?.credential;
    if (held?.id === credential.id && signs(asked.did, held)) {
      // Nothing new: the console handed back the credential held.
      if (asked.renewing && unrenewed !== held.id) {
        unrenewed = held.id;
        o.logger?.warn(
          "Renown's console returned the sync credential this host holds, which ends @end: it cannot renew one yet. Approve again once it has ended.",
          held.expirationDate ?? "never",
        );
      }
      return;
    }
    try {
      writeCredentialRecord({
        dataDir: o.dataDir,
        credential,
        source: "cli",
        writtenBy: SYNC_SESSION_LABEL,
        renownUrl,
      });
      writeSyncCredential(o.dataDir, asked.did, credential);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      refused =
        error instanceof Error && error.name === "CredentialWithdrawnError"
          ? {
              status: "withdrawn",
              reason: `${message} The console returned a credential issued before that (${credential.issuanceDate}): it signs here again only once Renown signs a newer one, after this one ends (${credential.expirationDate ?? "no end date"}) or is withdrawn at Renown.`,
            }
          : {
              status: "error",
              reason: `The person approved the app key, but this host could not keep the credential: ${message}`,
            };
      o.logger?.warn(
        "The credential Renown's console returned for the app key was not kept: @reason",
        refused.reason,
      );
      return;
    }
    refused = undefined;
    unrenewed = undefined;
  }

  /** The app key and its approved credential, or why the sync goes anonymous. */
  async function signer(): Promise<Signer | string> {
    const key = readAppKeyFile(keyFile);
    if (!key) {
      return `the project has no app identity (${keyFile}); \`ph identity app\` gives it one`;
    }
    const credential = readSyncCredential(o.dataDir)?.credential;
    const session = credential && { did: key.did, credential };
    if (
      !session ||
      !approvedSessionCredential(session, { dataDir: o.dataDir, env })
    ) {
      return "no credential a wallet approved for the app key has not ended";
    }
    if (sessionWithdrawn({ dataDir: o.dataDir, session })) {
      return "this data folder withdrew the app key's credential";
    }
    if (built?.did !== key.did) {
      const crypto = await new RenownCryptoBuilder()
        .withKeyPairStorage(new MemoryKeyStorage(key.keyPair as JwkKeyPair))
        .build();
      if (crypto.did !== key.did) {
        return `the key in ${keyFile} does not match its did`;
      }
      built = { did: key.did, crypto };
    }
    return { crypto: built.crypto, credential: session.credential };
  }

  const jwtHandler: JwtHandler = async (url) => {
    const authority = hostSessionAuthority(url);
    if (!authority) return undefined;
    let reason: string;
    try {
      const found = await signer();
      if (typeof found !== "string") {
        waitingFor = undefined;
        return await found.crypto.getBearerToken(
          found.credential.issuer.ethereumAddress,
          {
            expiresIn: BEARER_SECONDS,
            aud: authority,
            credential:
              found.credential as unknown as PowerhouseVerifiableCredential,
          },
        );
      }
      reason = found;
    } catch (error) {
      reason = error instanceof Error ? error.message : String(error);
    }
    if (waitingFor !== reason) {
      waitingFor = reason;
      o.logger?.info(
        "Outgoing sync waits for a person to approve the app key at Renown (syncSessionApproval); it goes anonymous until then: @reason",
        reason,
      );
    }
    return undefined;
  };

  return {
    jwtHandler,

    startApproval({ host, expiresInDays }) {
      const key = readAppKeyFile(keyFile);
      if (!key) return read();
      const authority = hostSessionAuthority(host);
      if (!authority) {
        throw new SyncSessionRequestError(
          `"${host}" is no http(s) URL of a host to sync with.`,
        );
      }
      const days = expiresInDays ?? SYNC_SESSION_DAYS;
      if (!Number.isInteger(days) || days < 1 || days > SYNC_SESSION_MAX_DAYS) {
        throw new SyncSessionRequestError(
          `${String(days)} days: a sync approval runs a whole number of days from 1 to ${SYNC_SESSION_MAX_DAYS}.`,
        );
      }
      const current = read();
      if (
        current.status === "approved" &&
        !credentialEndsWithin(
          readSyncCredential(o.dataDir)?.credential,
          SESSION_RENEW_DAYS,
        )
      ) {
        return current;
      }
      const origin = new URL(host).origin;
      const waiting = pendingNow();
      if (
        waiting?.did === key.did &&
        waiting.origin === origin &&
        waiting.days === days
      ) {
        // Asked again (a reload, a second tab): the link already given.
        return current;
      }
      refused = undefined;
      const sessionId = randomUUID();
      pending = {
        sessionId,
        did: key.did,
        url: consoleApprovalUrl({
          sessionId,
          did: key.did,
          label: SYNC_SESSION_LABEL,
          renownUrl,
          host: origin,
          expiresInDays: days,
        }),
        host: authority,
        origin,
        days,
        renewing: current.status === "approved",
        startedAt: Date.now(),
      };
      return read();
    },

    async status() {
      const asked = pendingNow();
      if (asked) {
        let landed: CredentialLike | undefined;
        try {
          const result = await pollConsoleCredential({
            sessionId: asked.sessionId,
            sessionDid: asked.did,
            renownUrl,
            timeoutMs: 0,
          });
          if (result.status === "ready") {
            landed = result.credential as unknown as CredentialLike;
          }
        } catch (error) {
          o.logger?.warn(
            "The approval of the app key could not be read at Renown: @error",
            error instanceof Error ? error.message : String(error),
          );
        }
        // A poll that ran beside this one may have kept it already.
        if (landed && pending === asked) keep(asked, landed);
      }
      return read();
    },
  };
}
