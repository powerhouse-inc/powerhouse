import {
  credentialRecordFile,
  credentialRecordId,
  credentialRecordsDir,
  credentialWithdrawalFile,
  listCredentialRecords,
  noteCredentialRecordChecked,
  noteCredentialRecordUsed,
  parsePkhIssuer,
  readCredentialRecord,
  readCredentialRecordCheck,
  readCredentialWithdrawal,
  withdrawCredentialRecords,
  writeCredentialWithdrawal,
  type CredentialRecord,
} from "@powerhousedao/shared/clis/credential-records";
import { sameRenown } from "@powerhousedao/shared/clis/identity";
import {
  warnNotOwnerOnly,
  writeOwnerOnlyFile,
} from "@powerhousedao/shared/clis/owner-only";
import {
  DEFAULT_RENOWN_URL,
  LEGACY_RENOWN_URL,
} from "@powerhousedao/shared/constants";
import fs from "node:fs";
import path from "node:path";
import {
  checkDelegationCredential,
  checkRecordedCredential,
  verifyDelegationProof,
  type DelegationCredentialCheck,
  type RecordedCredentialStatus,
} from "./credential.js";
import {
  discoverSwitchboard,
  resolveSwitchboardEndpoint,
} from "./discovery.js";
import type { SwitchboardRequestFn, SwitchboardSource } from "./switchboard.js";
import type { PowerhouseVerifiableCredential } from "./types.js";

/**
 * The credential check every host runs (D8): the signature, locally; then the
 * credential's record in the store's data folder (present: valid; removed:
 * withdrawn at once); then Renown (registered: valid until withdrawn there);
 * else refused. With Renown unreachable a known credential keeps its last
 * answer, and an unseen one is accepted on its signature unless
 * `refuseUnseenOffline`; Renown is asked again for that credential after a
 * minute, not at every check. A credential past its date is refused on every
 * path.
 *
 * A host accepts on the evidence it holds and never waits for evidence at
 * the door: a record answers at once, for as long as it is there. What
 * reaches the records from Renown is the refresh (`refresh`), which a host
 * runs in the background: it asks the Renown that holds each recorded
 * credential whether it still does, and withdraws here (the tombstone a
 * withdrawal writes, `by: "renown"`) the credential Renown's read model
 * lists, by its id, as revoked. Nothing else is evidence about a record: not
 * the rows of the key's other credentials, not a read model that does not
 * list it (a lag, a rebuild), not a Renown that does not answer.
 */

/** What a bearer claims: an address, on a chain, delegating to a session key. */
export type CredentialClaim = {
  address: string;
  chainId: number;
  networkId: string;
  sessionDid: string;
};

export type CredentialRefusal =
  | "bad-credential"
  | "expired"
  | "withdrawn-here"
  | "withdrawn-at-renown"
  | "not-registered"
  | "unverifiable";

export type CredentialVerdict =
  | {
      ok: true;
      via: "record" | "renown" | "last-answer" | "signature";
      label: string;
      credentialId: string;
      expiresAt: string;
    }
  | { ok: false; reason: CredentialRefusal };

export interface CredentialVerifierOptions {
  /** The store's data folder: records are in `<dataDir>/.ph/credentials`. */
  dataDir: string;
  /** Renown base URL. Unset: the REST API at the default Renown. */
  renownUrl?: string;
  /** Renown's switchboard GraphQL endpoint; wins over discovery. */
  switchboardUrl?: string;
  /**
   * Renown in this process: a host serving the renown read model. Awaited per
   * ask, so it may be bound after boot; undefined asks Renown by its URL.
   */
  inProcessRenown?: () => Promise<SwitchboardRequestFn | undefined>;
  /** Renown unreachable: refuse a credential this host has no answer for. */
  refuseUnseenOffline?: boolean;
  /** How long Renown's "registered" holds before it is asked again. 60 s; 0 asks each time. */
  answerTtlMs?: number;
  /** How long Renown has to answer. 3 s. */
  timeoutMs?: number;
  /** Watch the records folder, so a removed record closes open sockets. Default true. */
  watch?: boolean;
  now?: () => number;
  /** Notified of what a check could not do (a record file it cannot write). */
  onError?: (error: unknown) => void;
  /** Told what the refresh passed over (a record replaced while it was asked about). */
  onDebug?: (message: string) => void;
}

export interface CredentialCheckOptions {
  /**
   * Renown signed the credential (its console): a record here does not end
   * the check. Renown is asked too, at most once per answer TTL; withdrawn
   * there (not served in two answers at least a minute apart), the record is
   * withdrawn here (its tombstone) and the credential refused; until the
   * second answer it holds. Renown unreachable (asked again after a minute),
   * or never having held such a credential, leaves the record's answer.
   */
  atRenown?: boolean;
}

export interface CredentialRefreshOptions {
  /** At most this many records are asked about in one pass. 25. */
  limit?: number;
  /** A record asked about within this long is not asked again. 60 s. */
  intervalMs?: number;
}

/** What one pass of the refresh did. */
export interface CredentialRefreshOutcome {
  /** Records asked about. */
  asked: number;
  /** Records a Renown's read model still holds: their check time is noted. */
  held: number;
  /** Records withdrawn here, a Renown's read model listing their credential as revoked. */
  withdrawn: {
    id: string;
    address: string;
    label: string;
    renownUrl: string;
  }[];
  /** Records no Renown asked holds: nothing to withdraw, nothing noted. */
  absent: number;
  /** Records with no answer: a Renown unreachable, without a read model, or in error. */
  unanswered: number;
}

export interface CredentialVerifier {
  check(
    claim: CredentialClaim,
    carried?: PowerhouseVerifiableCredential,
    options?: CredentialCheckOptions,
  ): Promise<CredentialVerdict>;
  /**
   * One pass of the background refresh of the records: the live records a
   * Renown holds or may hold, asked about longest ago (never first), at most
   * `limit`, each at the Renown its record names, or, for a record naming
   * none, at the host's own Renown and the legacy one. A record no Renown can
   * hold is never asked about: a pseudonym's (`renownHeld: false`), a page's
   * or the desktop's (`source` `browser`, `desktop`), an enrolled one (only a
   * key the caller holds can enrol, so a pseudonym's) and a host session's
   * naming no Renown (a pseudonym approved it, or its door asks Renown
   * itself). Only a switchboard read model's word about the record's own
   * credential, by its id, counts (one query a Renown): listed and not
   * revoked notes the record's check (`<id>.checked`); listed as revoked
   * withdraws the record here, as a withdrawal does (the record read again
   * first: one replaced meanwhile is left alone), and the door refuses the
   * credential from the next request (`withdrawn-at-renown`); not listed
   * ("absent", whatever the key's other credentials' rows say) from one
   * Renown leaves the next to answer, and absent from every one is noted with
   * the count of such passes in a row, after which a record naming no Renown
   * is asked again only after ten intervals, doubling each time, a day at
   * most, until a Renown holds it (a record naming its Renown keeps the
   * interval); no answer, a Renown without a read model (REST only) or an
   * error leaves the record as it is, to be asked again next time, and that
   * Renown is not asked again in this pass. The record's own expiry is the
   * door's to refuse: only records whose expiry is ahead are asked. Never a
   * gate: no request waits on it. A pass already running is joined, not
   * doubled.
   */
  refresh(
    options?: CredentialRefreshOptions,
  ): Promise<CredentialRefreshOutcome>;
  /** Called with the claim of each record found removed; returns an unsubscribe. */
  onWithdrawn(listener: (claim: CredentialClaim) => void): () => void;
  /** Drops Renown's answers for `address` (narrowed when given); returns how many. */
  forget(address: string, chainId?: number, sessionDid?: string): number;
  /**
   * A record about to be removed to make room (an eviction), which is no
   * withdrawal: forgotten here first, so its removal leaves no tombstone and
   * its credential is checked as one with no record.
   */
  forgetRecord(binding: {
    address: string;
    chainId: number;
    sessionDid: string;
  }): void;
  close(): void;
}

const DEFAULT_ANSWER_TTL_MS = 60_000;
/**
 * How long "Renown cannot be reached" holds for a credential, with a record
 * here or without one: an outage costs a request the timeout once a minute
 * per credential, not every time.
 */
const UNREACHABLE_TTL_MS = 60_000;
/**
 * A credential Renown signed is withdrawn here only once Renown has not
 * served it in two answers this far apart: one empty answer (a lagging read
 * model, a proxy's) is not a withdrawal for good.
 */
const NOT_SERVED_CONFIRM_MS = 60_000;
const DEFAULT_TIMEOUT_MS = 3_000;
const ISSUANCE_SKEW_MS = 5 * 60_000;
const REDISCOVER_MS = 60_000;
// Renown's answers held in memory; the oldest goes first. A flood of fresh
// credentials during an outage can push live ones out, which then pay the
// timeout once more: bounded, and accepted (reactor-api ARCHITECTURE.md).
const MAX_ANSWERS = 10_000;
// A record replaced by remove-then-rename (Windows, a reader holding it open).
const REAPPEAR_MS = 50;
// How often a record's last use is written to `<id>.used`.
const USED_NOTE_MS = 60 * 60_000;
// How often a record that changes while it is checked is read again.
const MAX_REREADS = 2;
// The refresh: records asked about per pass (Renown is one service for every
// host: a pass is small), and how long one answer holds.
const DEFAULT_REFRESH_LIMIT = 25;
const DEFAULT_REFRESH_INTERVAL_MS = 60_000;
// A record naming no Renown that no Renown asked holds is asked again after
// this many intervals, doubling with each such answer, a day at most.
const ABSENT_BACKOFF_INTERVALS = 10;
const ABSENT_BACKOFF_MAX_MS = 24 * 3_600_000;

/** Renown's answers kept across restarts, in the shape hosts kept them before. */
const ANSWERS_FILE = ".credentials.json";

type Check = "ok" | "bad-credential" | "expired";

/** Binding, dates and EIP-712 proof of `credential` against the claim. */
export async function checkCredentialFor(
  credential: PowerhouseVerifiableCredential,
  claim: CredentialClaim,
  now: number = Date.now(),
): Promise<Check> {
  const issuer = parsePkhIssuer(credential.issuer?.id ?? "");
  const address = claim.address.toLowerCase();
  if (
    !issuer ||
    issuer.address !== address ||
    issuer.chainId !== claim.chainId ||
    issuer.networkId !== claim.networkId ||
    credential.issuer.ethereumAddress?.toLowerCase() !== address ||
    credential.credentialSubject?.id !== claim.sessionDid
  ) {
    return "bad-credential";
  }
  const issued = Date.parse(credential.issuanceDate);
  const expires = Date.parse(credential.expirationDate ?? "");
  if (Number.isNaN(issued) || Number.isNaN(expires)) return "bad-credential";
  if (issued > now + ISSUANCE_SKEW_MS) return "bad-credential";
  let signed = false;
  try {
    signed = await verifyDelegationProof(credential, claim.chainId);
  } catch {
    // A proof without its fields is no signature.
  }
  if (!signed) return "bad-credential";
  return expires <= now ? "expired" : "ok";
}

type SeenRecord = {
  /** mtime and size: a rewrite is read again. */
  stamp: string;
  claim: CredentialClaim;
  check: Check;
  label: string;
  credentialId: string;
  expiresAt: string;
  /** When this process last noted the record used (`<id>.used`). */
  usedAt?: number;
};

type Answer =
  | {
      status: "registered";
      credential: PowerhouseVerifiableCredential;
      at: number;
    }
  | { status: "refused"; reason: CredentialRefusal; at: number };

function keyOf(address: string, chainId: number, sessionDid: string): string {
  return `${address.toLowerCase()}|${chainId}|${sessionDid}`;
}

function stampOf(file: string): string | undefined {
  const stat = fs.statSync(file, { throwIfNoEntry: false });
  return stat ? `${stat.mtimeMs}:${stat.size}` : undefined;
}

const delay = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

export function createCredentialVerifier(
  options: CredentialVerifierOptions,
): CredentialVerifier {
  const { dataDir } = options;
  const now = options.now ?? Date.now;
  const ttl = options.answerTtlMs ?? DEFAULT_ANSWER_TTL_MS;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const recordsDir = credentialRecordsDir(dataDir);
  const answersFile = path.join(dataDir, ".ph", ANSWERS_FILE);

  const seen = new Map<string, SeenRecord>();
  const answers = new Map<string, Answer>();
  const asking = new Map<string, Promise<DelegationCredentialCheck>>();
  const listeners = new Set<(claim: CredentialClaim) => void>();
  let watcher: fs.FSWatcher | undefined;
  let watchFailed = options.watch === false;
  let endpoint: { url: string | undefined; at: number } | undefined;

  const report = (error: unknown) => {
    try {
      options.onError?.(error);
    } catch {
      // A reporter's failure is not the check's.
    }
  };

  // --- Renown's answers kept on disk -------------------------------------

  const readAnswers = (): Record<string, PowerhouseVerifiableCredential> => {
    try {
      const value = JSON.parse(fs.readFileSync(answersFile, "utf8")) as unknown;
      return value && typeof value === "object"
        ? (value as Record<string, PowerhouseVerifiableCredential>)
        : {};
    } catch {
      return {};
    }
  };

  // Read before each write and merged: the desktop also writes this file.
  const keepAnswer = (
    key: string,
    credential: PowerhouseVerifiableCredential | undefined,
  ) => {
    const entries = readAnswers();
    if (credential ? entries[key]?.id === credential.id : !(key in entries)) {
      return;
    }
    if (credential) entries[key] = credential;
    else delete entries[key];
    try {
      fs.mkdirSync(path.dirname(answersFile), { recursive: true });
      if (!writeOwnerOnlyFile(answersFile, JSON.stringify(entries, null, 2))) {
        warnNotOwnerOnly(answersFile);
      }
    } catch (error) {
      report(error);
    }
  };

  // --- records ---------------------------------------------------------

  const notify = (claim: CredentialClaim) => {
    for (const listener of listeners) {
      try {
        listener(claim);
      } catch {
        // One listener's failure must not keep the rest from hearing.
      }
    }
  };

  // A record this host verified is gone: a withdrawal, kept as a tombstone.
  const withdrawnByHand = (id: string, record: SeenRecord) => {
    seen.delete(id);
    // Its notes go with it.
    for (const note of ["used", "checked"]) {
      fs.rmSync(path.join(recordsDir, `${id}.${note}`), { force: true });
    }
    if (record.check === "ok") {
      try {
        writeCredentialWithdrawal({
          dataDir,
          binding: record.claim,
          by: "host",
          label: record.label,
          credentialId: record.credentialId,
          expiresAt: record.expiresAt,
        });
      } catch (error) {
        report(error);
      }
    }
    notify(record.claim);
  };

  const startWatching = () => {
    if (watcher || watchFailed) return;
    try {
      watcher = fs.watch(recordsDir, (_event, name) => {
        const id = /^([0-9a-f]{32})\.json$/.exec(String(name ?? ""))?.[1];
        const record = id ? seen.get(id) : undefined;
        if (!id || !record) return;
        void (async () => {
          const file = credentialRecordFile(dataDir, id);
          if (stampOf(file)) return;
          await delay(REAPPEAR_MS);
          if (!stampOf(file) && seen.get(id) === record) {
            withdrawnByHand(id, record);
          }
        })();
      });
      watcher.on("error", () => {
        watcher?.close();
        watcher = undefined;
        watchFailed = true;
      });
      watcher.unref();
    } catch {
      watchFailed = true;
    }
  };

  const readRecord = (file: string): CredentialRecord | undefined => {
    try {
      const value = JSON.parse(fs.readFileSync(file, "utf8")) as
        | CredentialRecord
        | undefined;
      return value?.format === "ph-credential-record" && value.credential
        ? value
        : undefined;
    } catch {
      return undefined;
    }
  };

  /** What a record read says, now. */
  const verdictOf = (record: SeenRecord): CredentialVerdict => {
    if (record.check !== "ok") return { ok: false, reason: record.check };
    if (Date.parse(record.expiresAt) <= now()) {
      return { ok: false, reason: "expired" };
    }
    return {
      ok: true,
      via: "record",
      label: record.label,
      credentialId: record.credentialId,
      expiresAt: record.expiresAt,
    };
  };

  /**
   * The record's verdict; undefined when there is no record or tombstone.
   * `reread` counts the times the record changed while it was being checked.
   */
  const fromRecord = async (
    claim: CredentialClaim,
    reread = 0,
  ): Promise<CredentialVerdict | undefined> => {
    const id = credentialRecordId(claim);
    const file = credentialRecordFile(dataDir, id);
    let stamp = stampOf(file);
    const known = seen.get(id);
    if (!stamp && known) {
      await delay(REAPPEAR_MS);
      stamp = stampOf(file);
      if (!stamp) {
        if (seen.get(id) === known) withdrawnByHand(id, known);
        return withdrawnVerdict(id);
      }
    }
    if (stamp) {
      let record = seen.get(id);
      if (!record || record.stamp !== stamp) {
        const read = readRecord(file);
        const credential = read?.credential as
          | PowerhouseVerifiableCredential
          | undefined;
        record = {
          stamp,
          claim,
          check: credential
            ? await checkCredentialFor(credential, claim, now())
            : "bad-credential",
          label: credential?.credentialSubject?.app ?? "",
          credentialId: credential?.id ?? "",
          expiresAt: credential?.expirationDate ?? "",
        };
        if (record.check === "bad-credential") {
          report(new Error(`Credential record ${file} does not verify`));
        }
        // Changed or removed while its proof was checked (an eviction, say,
        // which forgot it before this read was kept): kept now, a removal
        // would later read as a withdrawal by hand. Read again instead.
        if (stampOf(file) !== stamp) {
          if (reread < MAX_REREADS) return fromRecord(claim, reread + 1);
          // Changing all the time: this answer, for this request only.
          return verdictOf(record);
        }
        seen.set(id, record);
        startWatching();
      }
      const verdict = verdictOf(record);
      if (!verdict.ok) return verdict;
      // Its last use, for an address that must make room (at most hourly).
      if (
        record.usedAt === undefined ||
        now() - record.usedAt >= USED_NOTE_MS
      ) {
        record.usedAt = now();
        try {
          noteCredentialRecordUsed({
            dataDir,
            id,
            at: new Date(record.usedAt),
          });
        } catch (error) {
          report(error);
        }
      }
      return verdict;
    }
    if (fs.existsSync(credentialWithdrawalFile(dataDir, id))) {
      return withdrawnVerdict(id);
    }
    return undefined;
  };

  /** Withdrawn, as its tombstone says who did: Renown's word, or a hand here. */
  const withdrawnVerdict = (id: string): CredentialVerdict => ({
    ok: false,
    reason:
      readCredentialWithdrawal({ dataDir, id })?.by === "renown"
        ? "withdrawn-at-renown"
        : "withdrawn-here",
  });

  // --- Renown ----------------------------------------------------------

  const switchboardEndpoint = async (): Promise<string | undefined> => {
    if (options.switchboardUrl) return options.switchboardUrl;
    if (!options.renownUrl) return undefined;
    if (endpoint && (endpoint.url || now() - endpoint.at < REDISCOVER_MS)) {
      return endpoint.url;
    }
    const url = await resolveSwitchboardEndpoint({
      baseUrl: options.renownUrl,
      timeoutMs,
    });
    endpoint = { url, at: now() };
    return url;
  };

  // No expiration date is passed: over REST "absent" then covers a credential
  // never registered, which is the common answer (a pseudonym's).
  const askRenown = async (
    claim: CredentialClaim,
    expirationDate?: string,
  ): Promise<DelegationCredentialCheck> => {
    const base = {
      address: claim.address,
      chainId: claim.chainId,
      appDid: claim.sessionDid,
      timeoutMs,
      ...(expirationDate ? { expirationDate } : {}),
    };
    const local = await options.inProcessRenown?.();
    if (local) {
      return checkDelegationCredential({ ...base, switchboardRequest: local });
    }
    const url = await switchboardEndpoint();
    return checkDelegationCredential(
      url
        ? { ...base, switchboardUrl: url }
        : {
            ...base,
            ...(options.renownUrl ? { baseUrl: options.renownUrl } : {}),
          },
    );
  };

  const ask = (
    key: string,
    claim: CredentialClaim,
    expirationDate?: string,
  ) => {
    let pending = asking.get(key);
    if (!pending) {
      pending = askRenown(claim, expirationDate).finally(() =>
        asking.delete(key),
      );
      asking.set(key, pending);
    }
    return pending;
  };

  const accepted = (
    via: "renown" | "last-answer" | "signature",
    credential: PowerhouseVerifiableCredential,
  ): CredentialVerdict => ({
    ok: true,
    via,
    label: credential.credentialSubject.app,
    credentialId: credential.id,
    expiresAt: credential.expirationDate ?? "",
  });

  // At most MAX_ANSWERS entries; the oldest goes first.
  const keepBounded = <V>(map: Map<string, V>, key: string, value: V) => {
    map.delete(key);
    if (map.size >= MAX_ANSWERS) {
      const oldest = map.keys().next().value;
      if (oldest !== undefined) map.delete(oldest);
    }
    map.set(key, value);
  };

  const remember = (key: string, answer: Answer) =>
    keepBounded(answers, key, answer);

  const lastAnswer = async (
    key: string,
    claim: CredentialClaim,
  ): Promise<CredentialVerdict | undefined> => {
    const answer = answers.get(key);
    if (answer?.status === "refused")
      return { ok: false, reason: answer.reason };
    const credential =
      answer?.status === "registered" ? answer.credential : readAnswers()[key];
    if (!credential) return undefined;
    const check = await checkCredentialFor(credential, claim, now());
    if (check !== "ok") return { ok: false, reason: check };
    return accepted("last-answer", credential);
  };

  // Since when Renown could not be reached for a credential with no record:
  // apart from `answers`, so an outage keeps the last answer it had.
  const unreachable = new Map<string, number>();

  const fromRenown = async (
    claim: CredentialClaim,
    carried: PowerhouseVerifiableCredential | undefined,
  ): Promise<CredentialVerdict> => {
    const key = keyOf(claim.address, claim.chainId, claim.sessionDid);
    const answer = answers.get(key);
    // An in-process Renown costs a query, not a round trip: asked every time.
    const inProcess = (await options.inProcessRenown?.()) !== undefined;
    if (
      !inProcess &&
      answer?.status === "registered" &&
      ttl > 0 &&
      now() - answer.at < ttl &&
      Date.parse(answer.credential.expirationDate ?? "") > now()
    ) {
      return accepted("renown", answer.credential);
    }
    const missedAt = unreachable.get(key);
    const stillUnreachable =
      !inProcess &&
      missedAt !== undefined &&
      now() - missedAt < UNREACHABLE_TTL_MS;
    const check: DelegationCredentialCheck = stillUnreachable
      ? { status: "unknown" }
      : await ask(key, claim);
    const at = now();
    if (check.status !== "unknown") unreachable.delete(key);
    else if (!stillUnreachable) keepBounded(unreachable, key, at);
    const refuse = (reason: CredentialRefusal): CredentialVerdict => {
      remember(key, { status: "refused", reason, at });
      return { ok: false, reason };
    };
    switch (check.status) {
      case "active": {
        const credential = check.credential!;
        if (Date.parse(credential.expirationDate ?? "") <= at) {
          return refuse("expired");
        }
        remember(key, { status: "registered", credential, at });
        keepAnswer(key, credential);
        return accepted("renown", credential);
      }
      case "revoked":
        keepAnswer(key, undefined);
        return refuse("withdrawn-at-renown");
      case "expired":
        keepAnswer(key, undefined);
        return refuse("expired");
      case "absent":
        return refuse("not-registered");
      case "unknown": {
        const last = await lastAnswer(key, claim);
        if (last) return last;
        if (carried && !options.refuseUnseenOffline) {
          return accepted("signature", carried);
        }
        return { ok: false, reason: "unverifiable" };
      }
    }
  };

  // Renown's word on a credential that has a record here: served, not
  // reachable, or not served (since `missedAt`, the first such answer). Kept
  // for the answer TTL, "not reachable" for a minute. Apart from `answers`,
  // which speak for credentials with no record.
  type Word = {
    at: number;
    heard: "served" | "unreachable" | "not-served";
    missedAt?: number;
  };
  const words = new Map<string, Word>();

  const keepWord = (key: string, word: Word) => keepBounded(words, key, word);

  // Renown signed this credential, so it held it: asked with the credential's
  // date, a credential Renown no longer serves reads as withdrawn (over REST
  // too, which serves active ones only), unless that date has passed. Only a
  // second such answer, a minute or more after the first, withdraws it: the
  // credential keeps working in between.
  const withdrawnAtRenown = async (
    claim: CredentialClaim,
    expirationDate: string,
  ) => {
    const key = keyOf(claim.address, claim.chainId, claim.sessionDid);
    const inProcess = (await options.inProcessRenown?.()) !== undefined;
    const held = words.get(key);
    const holds = held?.heard === "unreachable" ? UNREACHABLE_TTL_MS : ttl;
    if (!inProcess && held && holds > 0 && now() - held.at < holds) {
      return false;
    }
    const check = await ask(`signed|${key}`, claim, expirationDate);
    const at = now();
    // A miss heard before an outage still counts toward the second one.
    const missedAt = held?.missedAt;
    switch (check.status) {
      case "revoked": {
        const first = missedAt ?? at;
        if (at - first >= NOT_SERVED_CONFIRM_MS) {
          words.delete(key);
          return true;
        }
        keepWord(key, { at, heard: "not-served", missedAt: first });
        return false;
      }
      case "unknown":
        // Unreachable: the record's answer stands; Renown is asked again in a minute.
        keepWord(key, {
          at,
          heard: "unreachable",
          ...(missedAt !== undefined ? { missedAt } : {}),
        });
        return false;
      default:
        keepWord(key, { at, heard: "served" });
        return false;
    }
  };

  // --- the refresh of records ------------------------------------------

  // When each record was last asked about here, and how many passes in a row
  // no Renown held it, seeded from its `.checked` note the first time: the
  // longest ago goes first, so a record whose Renown did not answer waits its
  // turn behind the rest.
  type Asked = { at: number; absent: number };
  const lastAsked = new Map<string, Asked>();
  // Where each Renown's read model is, by its URL; undefined is REST only.
  const readModels = new Map<string, { source?: string; at: number }>();
  let refreshing: Promise<CredentialRefreshOutcome> | undefined;

  const ownRenownUrl = options.renownUrl ?? DEFAULT_RENOWN_URL;

  /**
   * The read model of the Renown at `url`: the host's own in process or as
   * configured; else the switchboard its discovery names, remembered.
   * `undefined` when it has none (REST only, which is no evidence); `null`
   * when it did not answer at all.
   */
  const readModelAt = async (
    url: string,
  ): Promise<SwitchboardSource | undefined | null> => {
    if (sameRenown(url, ownRenownUrl)) {
      const local = await options.inProcessRenown?.();
      if (local) return local;
      if (options.switchboardUrl) return options.switchboardUrl;
    }
    const held = readModels.get(url);
    if (held && (held.source || now() - held.at < REDISCOVER_MS)) {
      return held.source;
    }
    const found = await discoverSwitchboard({ baseUrl: url, timeoutMs });
    if (!found.answered) return null;
    keepBounded(readModels, url, {
      ...(found.endpoint ? { source: found.endpoint } : {}),
      at: now(),
    });
    return found.endpoint;
  };

  const lastAskedOf = (id: string): Asked => {
    const asked = lastAsked.get(id);
    if (asked) return asked;
    const noted = readCredentialRecordCheck({ dataDir, id });
    const at = Date.parse(noted?.at ?? "");
    // Never (at 0): remembered as such, so the note is not looked for every pass.
    const seeded: Asked = Number.isNaN(at)
      ? { at: 0, absent: 0 }
      : { at, absent: noted?.absent ?? 0 };
    lastAsked.set(id, seeded);
    return seeded;
  };

  /**
   * Whether no Renown can hold the record's credential, so none is asked: a
   * pseudonym's (so marked), a page's or the desktop's own, an enrolled one
   * (enrolment is signed by a key the caller holds: a pseudonym's), or a
   * host session's that names no Renown (approved by a pseudonym, or its door
   * asks Renown itself). A `cli` record naming no Renown may be a login's
   * from before its Renown was recorded: that one is asked.
   */
  const neverAtRenown = (record: CredentialRecord): boolean =>
    !record.renownUrl &&
    (record.renownHeld === false || record.source !== "cli");

  /** How long after its last ask a record is asked again. */
  const waitOf = (record: CredentialRecord, asked: Asked, interval: number) =>
    record.renownUrl || asked.absent === 0
      ? interval
      : Math.min(
          interval * ABSENT_BACKOFF_INTERVALS * 2 ** (asked.absent - 1),
          ABSENT_BACKOFF_MAX_MS,
        );

  const claimOf = (record: CredentialRecord): CredentialClaim => ({
    address: record.address,
    chainId: record.chainId,
    networkId: parsePkhIssuer(record.credential.issuer.id)?.networkId ?? "",
    sessionDid: record.sessionDid,
  });

  /**
   * Renown's read model lists the record's credential as revoked: so it is
   * here, from now on. The record is read again first: the answer is about
   * the credential asked about, and a record replaced since the pass listed
   * it (a new login for the same key) holds another, which it says nothing
   * of. `replaced` leaves that record alone (asked about in its own turn);
   * `unwritten`, the tombstone could not be written.
   */
  const withdrawnByRenown = (
    record: CredentialRecord,
  ): "withdrawn" | "replaced" | "unwritten" => {
    const current = readCredentialRecord({ dataDir, id: record.id });
    if (current?.credential.id !== record.credential.id) {
      options.onDebug?.(
        `Credential record ${record.id.slice(0, 8)} of ${record.address} was ${
          current ? "replaced" : "removed"
        } while Renown was asked about credential ${record.credential.id}: left as it is`,
      );
      return "replaced";
    }
    try {
      withdrawCredentialRecords({ dataDir, ids: [record.id], by: "renown" });
    } catch (error) {
      report(error);
      return "unwritten";
    }
    seen.delete(record.id);
    lastAsked.delete(record.id);
    notify(claimOf(record));
    return "withdrawn";
  };

  const refreshOnce = async (
    o: CredentialRefreshOptions,
  ): Promise<CredentialRefreshOutcome> => {
    const limit = o.limit ?? DEFAULT_REFRESH_LIMIT;
    const interval = o.intervalMs ?? DEFAULT_REFRESH_INTERVAL_MS;
    const outcome: CredentialRefreshOutcome = {
      asked: 0,
      held: 0,
      withdrawn: [],
      absent: 0,
      unanswered: 0,
    };
    const at = now();
    const records = listCredentialRecords({ dataDir });
    const ids = new Set(records.map((record) => record.id));
    for (const id of lastAsked.keys()) {
      if (!ids.has(id)) lastAsked.delete(id);
    }
    const due = records
      .filter(
        (record) =>
          Date.parse(record.credential.expirationDate ?? "") > at &&
          !neverAtRenown(record),
      )
      .map((record) => ({ record, asked: lastAskedOf(record.id) }))
      .filter(
        ({ record, asked }) =>
          asked.at === 0 || at - asked.at >= waitOf(record, asked, interval),
      )
      .sort((a, b) => a.asked.at - b.asked.at)
      .slice(0, limit);
    // A Renown that gave no answer is not asked again in this pass.
    const down = new Set<string>();
    for (const { record, asked } of due) {
      if (!fs.existsSync(credentialRecordFile(dataDir, record.id))) continue;
      keepBounded(lastAsked, record.id, { at: now(), absent: asked.absent });
      outcome.asked++;
      const renowns = record.renownUrl
        ? [record.renownUrl]
        : [ownRenownUrl, LEGACY_RENOWN_URL].filter(
            (url, index, all) =>
              all.findIndex((other) => sameRenown(other, url)) === index,
          );
      let heard: "held" | "withdrawn" | "absent" | "replaced" | "none" = "none";
      // Whether a Renown asked gave no answer: "absent" is then only part of
      // one, and the pass has none for the record.
      let unanswered = false;
      for (const renownUrl of renowns) {
        if (down.has(renownUrl)) {
          unanswered = true;
          continue;
        }
        let status: RecordedCredentialStatus;
        try {
          const source = await readModelAt(renownUrl);
          if (source === null) {
            down.add(renownUrl);
            unanswered = true;
            continue;
          }
          // REST only: what it does not serve is no evidence of a withdrawal.
          if (source === undefined) continue;
          // The record's own credential, by its id: one query.
          status = await checkRecordedCredential({
            credentialId: record.credential.id,
            address: record.address,
            chainId: record.chainId,
            appDid: record.sessionDid,
            source,
            timeoutMs,
          });
        } catch (error) {
          report(error);
          status = "unknown";
        }
        if (status === "unknown") {
          down.add(renownUrl);
          unanswered = true;
          continue;
        }
        if (status === "active") {
          heard = "held";
          break;
        }
        if (status === "revoked") {
          const withdrawn = withdrawnByRenown(record);
          if (withdrawn === "unwritten") continue;
          if (withdrawn === "replaced") {
            heard = "replaced";
            break;
          }
          heard = "withdrawn";
          outcome.withdrawn.push({
            id: record.id,
            address: record.address,
            label: record.label,
            renownUrl,
          });
          break;
        }
        // Absent: this Renown does not list it; another may.
        heard = "absent";
      }
      // Absent from the Renowns that answered while one did not: no answer
      // for the record this pass, so no note and no step of the back-off.
      if (heard === "absent" && unanswered) heard = "none";
      // Renown's answer, noted: held resets the count of passes no Renown
      // held it, absent everywhere raises it, which paces the next ask.
      const note = (absent: number) => {
        lastAsked.set(record.id, { at: now(), absent });
        try {
          noteCredentialRecordChecked({
            dataDir,
            id: record.id,
            at: new Date(now()),
            ...(absent > 0 ? { absent } : {}),
          });
        } catch (error) {
          report(error);
        }
      };
      switch (heard) {
        case "held":
          outcome.held++;
          note(0);
          break;
        case "withdrawn":
          break;
        case "absent":
          outcome.absent++;
          note(asked.absent + 1);
          break;
        case "replaced":
          // The answer was about a credential the record no longer holds:
          // the record there now is asked about in its own turn, first.
          lastAsked.delete(record.id);
          break;
        case "none":
          outcome.unanswered++;
          break;
      }
    }
    return outcome;
  };

  return {
    async check(claim, carried, o = {}) {
      if (carried) {
        const check = await checkCredentialFor(carried, claim, now());
        if (check !== "ok") return { ok: false, reason: check };
      }
      const recorded = await fromRecord(claim);
      if (!recorded) return fromRenown(claim, carried);
      if (
        !recorded.ok ||
        !o.atRenown ||
        !(await withdrawnAtRenown(claim, recorded.expiresAt))
      ) {
        return recorded;
      }
      // Withdrawn at Renown: so it is here, from now on and after a restart.
      const id = credentialRecordId(claim);
      try {
        withdrawCredentialRecords({ dataDir, ids: [id], by: "renown" });
      } catch (error) {
        report(error);
      }
      seen.delete(id);
      notify(claim);
      return { ok: false, reason: "withdrawn-at-renown" };
    },

    refresh(o = {}) {
      refreshing ??= refreshOnce(o).finally(() => {
        refreshing = undefined;
      });
      return refreshing;
    },

    onWithdrawn(listener) {
      listeners.add(listener);
      return () => {
        listeners.delete(listener);
      };
    },

    forget(address, chainId, sessionDid) {
      const lower = address.toLowerCase();
      const matches = (key: string) => {
        const [a, c, d] = key.split("|");
        return (
          a === lower &&
          (chainId === undefined || c === String(chainId)) &&
          (sessionDid === undefined || d === sessionDid)
        );
      };
      let dropped = 0;
      for (const key of answers.keys()) {
        if (matches(key)) {
          answers.delete(key);
          dropped++;
        }
      }
      // Asked again at the next check, outage or not.
      for (const key of unreachable.keys()) {
        if (matches(key)) unreachable.delete(key);
      }
      return dropped;
    },

    forgetRecord(binding) {
      seen.delete(credentialRecordId(binding));
    },

    close() {
      watcher?.close();
      watcher = undefined;
      watchFailed = true;
    },
  };
}
