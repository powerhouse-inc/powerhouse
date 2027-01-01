import { createHash } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { warnNotOwnerOnly, writeOwnerOnlyFile } from "./owner-only.js";

/**
 * The credentials a host accepts by its own decision, in the store's data
 * folder: one file per binding (an address delegating to a session key),
 * `<dataDir>/.ph/credentials/<id>.json`. Present means valid; removing it
 * withdraws the credential at once. A withdrawal leaves a tombstone in
 * `withdrawn/`, so it holds after a restart and while Renown cannot be asked.
 * Beside a record, `<id>.used` notes when a host last accepted it, so a full
 * address can make room by its least recently used record (an eviction,
 * which leaves no tombstone).
 *
 * A record holds a public proof, not a secret: whoever can write the folder
 * can only enrol a credential signed by a key they hold. Verifying it is the
 * host's (`@renown/sdk/node` `createCredentialVerifier`); this module only
 * reads and writes the files, with node builtins.
 */

/** The credential's form is renown's `PowerhouseVerifiableCredential`. */
export type CredentialLike = {
  id: string;
  issuer: { id: string; ethereumAddress: string };
  credentialSubject: { id: string; app: string };
  issuanceDate: string;
  /** A host refuses a credential without one; the type allows renown's. */
  expirationDate?: string;
  proof: unknown;
};

/** Who wrote a record; `host-session` is a host's own, for a session a caller delegated to it. */
export type CredentialRecordSource =
  | "cli"
  | "browser"
  | "enrolled"
  | "desktop"
  | "host-session";

/** An address, on a chain, delegating to a session key. */
export type CredentialBinding = {
  address: string;
  chainId: number;
  sessionDid: string;
};

export type CredentialRecord<C extends CredentialLike = CredentialLike> = {
  format: "ph-credential-record";
  version: 1;
  id: string;
  address: string;
  chainId: number;
  sessionDid: string;
  label: string;
  source: CredentialRecordSource;
  createdAt: string;
  writtenBy?: string;
  /**
   * The Renown that holds the credential, when the writer knew it (a login
   * that records its Renown, a host session Renown's console approved): the
   * host's background refresh asks that Renown whether it is still held. A
   * record without one (a pseudonym's, a login from before 6.4.0-next.7) is
   * asked at the host's own Renown and the legacy one.
   */
  renownUrl?: string;
  /**
   * `false`: no Renown holds the credential, the pseudonym signed it itself,
   * so the refresh never asks a Renown about it. Absent: not known (a login
   * from before 6.4.0-next.7, a record written before this field), or
   * `renownUrl` says which Renown holds it.
   */
  renownHeld?: boolean;
  credential: C;
};

/**
 * Who withdrew: the command, the host (a record removed by hand), a signed
 * request, or Renown (the host found it withdrawn there).
 */
export type CredentialWithdrawer = "command" | "host" | "request" | "renown";

export type CredentialWithdrawal = {
  format: "ph-credential-withdrawal";
  version: 1;
  id: string;
  address: string;
  chainId: number;
  sessionDid: string;
  label?: string;
  credentialId?: string;
  /** The withdrawn credential's own expiry: the tombstone may go after it. */
  expiresAt?: string;
  withdrawnAt: string;
  by: CredentialWithdrawer;
  /**
   * The withdrawn credential itself, where the withdrawer kept it (`ph
   * migrate`'s for a login from before 6.4): the operations it vouched for
   * stay checkable against it.
   */
  credential?: CredentialLike;
};

export class CredentialWithdrawnError extends Error {
  constructor(id: string, withdrawnAt: string) {
    super(
      `Credential record ${id.slice(0, 8)} was withdrawn on ${withdrawnAt}: issue a new credential to enrol it again.`,
    );
    this.name = "CredentialWithdrawnError";
  }
}

const RECORD_FORMAT = "ph-credential-record";
const WITHDRAWAL_FORMAT = "ph-credential-withdrawal";

/** `<dataDir>/.ph/credentials`. */
export function credentialRecordsDir(dataDir: string): string {
  return path.join(dataDir, ".ph", "credentials");
}

/**
 * Follow the JSON files held by a host session or credential verifier.
 * Native events can be lost during startup or a directory replacement.
 * Check one directory stamp per second, listing names only after a change.
 * A missing name is a hint. The owner must recheck the record before acting.
 */
export function watchRecordFiles(
  dir: string,
  records: ReadonlyMap<string, unknown>,
  recheck: (id: string) => void,
): () => void {
  let stopped = false;
  let checked: string | undefined;
  const reconcile = setInterval(() => {
    if (!records.size) return;
    try {
      const stat = fs.statSync(dir, { bigint: true, throwIfNoEntry: false });
      const stamp = stat
        ? `${stat.dev}:${stat.ino}:${stat.mtimeNs}:${stat.ctimeNs}`
        : undefined;
      if (stamp && checked === stamp) return;
      const names = new Set(stat ? fs.readdirSync(dir) : []);
      for (const id of records.keys()) {
        if (stopped) return;
        if (!names.has(`${id}.json`)) recheck(id);
      }
      checked = stamp;
    } catch {
      // An unreadable directory is not evidence that a record is gone.
      checked = undefined;
    }
  }, 1000);
  reconcile.unref();

  let watcher: fs.FSWatcher | undefined;
  try {
    const active = fs.watch(dir, (_event, name) => {
      if (stopped || watcher !== active) return;
      const id = /^([0-9a-f]{32})\.json$/.exec(String(name ?? ""))?.[1];
      if (!id || !records.has(id)) return;
      try {
        recheck(id);
      } catch {
        checked = undefined;
      }
    });
    watcher = active;
    active.on("error", () => {
      active.close();
      watcher = undefined;
    });
    active.unref();
  } catch {
    // The directory check continues on filesystems without native events.
  }
  return () => {
    stopped = true;
    clearInterval(reconcile);
    watcher?.close();
    watcher = undefined;
  };
}

function withdrawalsDir(dataDir: string): string {
  return path.join(credentialRecordsDir(dataDir), "withdrawn");
}

/** 32 hex of the sha256 of `address|chainId|sessionDid`, address lower-cased. */
export function credentialRecordId(binding: CredentialBinding): string {
  return createHash("sha256")
    .update(
      `${binding.address.toLowerCase()}|${binding.chainId}|${binding.sessionDid}`,
    )
    .digest("hex")
    .slice(0, 32);
}

export function credentialRecordFile(dataDir: string, id: string): string {
  return path.join(credentialRecordsDir(dataDir), `${id}.json`);
}

export function credentialWithdrawalFile(dataDir: string, id: string): string {
  return path.join(withdrawalsDir(dataDir), `${id}.json`);
}

/** `did:pkh:<networkId>:<chainId>:<address>`, or undefined. */
export function parsePkhIssuer(
  issuerId: string,
): { networkId: string; chainId: number; address: string } | undefined {
  const parts = issuerId.split(":");
  if (parts.length !== 5 || parts[0] !== "did" || parts[1] !== "pkh") {
    return undefined;
  }
  const chainId = Number(parts[3]);
  if (!Number.isInteger(chainId) || !parts[4]?.startsWith("0x")) {
    return undefined;
  }
  return { networkId: parts[2], chainId, address: parts[4].toLowerCase() };
}

/** The binding a credential names, or undefined for a malformed (or no) issuer. */
export function credentialBindingOf(
  credential: CredentialLike,
): CredentialBinding | undefined {
  const issuerId = (credential.issuer as CredentialLike["issuer"] | undefined)
    ?.id;
  if (typeof issuerId !== "string") return undefined;
  const issuer = parsePkhIssuer(issuerId);
  if (!issuer || !credential.credentialSubject?.id) return undefined;
  return {
    address: issuer.address,
    chainId: issuer.chainId,
    sessionDid: credential.credentialSubject.id,
  };
}

function readJson(file: string): unknown {
  let text: string;
  try {
    text = fs.readFileSync(file, "utf8");
  } catch {
    return undefined;
  }
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function isRecord(value: unknown): value is CredentialRecord {
  const v = value as Partial<CredentialRecord> | undefined;
  return (
    v?.format === RECORD_FORMAT &&
    typeof v.id === "string" &&
    typeof v.address === "string" &&
    typeof v.chainId === "number" &&
    typeof v.sessionDid === "string" &&
    typeof v.credential === "object" &&
    v.credential !== null
  );
}

function isWithdrawal(value: unknown): value is CredentialWithdrawal {
  const v = value as Partial<CredentialWithdrawal> | undefined;
  return (
    v?.format === WITHDRAWAL_FORMAT &&
    typeof v.id === "string" &&
    typeof v.withdrawnAt === "string"
  );
}

/** The record by id; undefined when absent or not a record. */
export function readCredentialRecord(o: {
  dataDir: string;
  id: string;
}): CredentialRecord | undefined {
  const value = readJson(credentialRecordFile(o.dataDir, o.id));
  return isRecord(value) ? value : undefined;
}

export function readCredentialWithdrawal(o: {
  dataDir: string;
  id: string;
}): CredentialWithdrawal | undefined {
  const value = readJson(credentialWithdrawalFile(o.dataDir, o.id));
  return isWithdrawal(value) ? value : undefined;
}

function ensureDir(dir: string): void {
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
}

function writePrivate(file: string, value: unknown): boolean {
  ensureDir(path.dirname(file));
  const restricted = writeOwnerOnlyFile(
    file,
    `${JSON.stringify(value, null, 2)}\n`,
  );
  if (!restricted) warnNotOwnerOnly(file);
  return restricted;
}

/**
 * Writes the record of `credential`'s binding, replacing one there. Refuses a
 * credential issued before that binding's withdrawal; a newer one lifts it.
 */
export function writeCredentialRecord(o: {
  dataDir: string;
  credential: CredentialLike;
  source: CredentialRecordSource;
  writtenBy?: string;
  /** The Renown that holds the credential; see {@link CredentialRecord.renownUrl}. */
  renownUrl?: string;
  /** `false`: no Renown holds it; see {@link CredentialRecord.renownHeld}. */
  renownHeld?: boolean;
  now?: Date;
}): { id: string; file: string; restricted: boolean } {
  const binding = credentialBindingOf(o.credential);
  if (!binding) {
    throw new Error(
      `Credential ${o.credential.id} names no did:pkh issuer and session key`,
    );
  }
  const id = credentialRecordId(binding);
  const withdrawal = readCredentialWithdrawal({ dataDir: o.dataDir, id });
  if (
    withdrawal &&
    !(
      Date.parse(o.credential.issuanceDate) > Date.parse(withdrawal.withdrawnAt)
    )
  ) {
    throw new CredentialWithdrawnError(id, withdrawal.withdrawnAt);
  }
  const record: CredentialRecord = {
    format: RECORD_FORMAT,
    version: 1,
    id,
    address: binding.address,
    chainId: binding.chainId,
    sessionDid: binding.sessionDid,
    label: o.credential.credentialSubject.app,
    source: o.source,
    createdAt: (o.now ?? new Date()).toISOString(),
    ...(o.writtenBy ? { writtenBy: o.writtenBy } : {}),
    ...(o.renownUrl ? { renownUrl: o.renownUrl } : {}),
    ...(o.renownHeld === false && !o.renownUrl ? { renownHeld: false } : {}),
    credential: o.credential,
  };
  const file = credentialRecordFile(o.dataDir, id);
  const restricted = writePrivate(file, record);
  // A new credential's record starts unchecked: the note was the old one's.
  fs.rmSync(credentialRecordCheckedFile(o.dataDir, id), { force: true });
  if (withdrawal) {
    fs.rmSync(credentialWithdrawalFile(o.dataDir, id), { force: true });
  }
  return { id, file, restricted };
}

/**
 * Records a withdrawal of `binding`, keeping an earlier one. Written before
 * the record goes, so a binding is never left with neither.
 */
export function writeCredentialWithdrawal(o: {
  dataDir: string;
  binding: CredentialBinding;
  by: CredentialWithdrawer;
  label?: string;
  credentialId?: string;
  expiresAt?: string;
  /** Kept in the tombstone: see {@link CredentialWithdrawal.credential}. */
  credential?: CredentialLike;
  now?: Date;
}): CredentialWithdrawal {
  const id = credentialRecordId(o.binding);
  const earlier = readCredentialWithdrawal({ dataDir: o.dataDir, id });
  if (earlier) return earlier;
  const withdrawal: CredentialWithdrawal = {
    format: WITHDRAWAL_FORMAT,
    version: 1,
    id,
    address: o.binding.address.toLowerCase(),
    chainId: o.binding.chainId,
    sessionDid: o.binding.sessionDid,
    ...(o.label !== undefined ? { label: o.label } : {}),
    ...(o.credentialId !== undefined ? { credentialId: o.credentialId } : {}),
    ...(o.expiresAt !== undefined ? { expiresAt: o.expiresAt } : {}),
    withdrawnAt: (o.now ?? new Date()).toISOString(),
    by: o.by,
    ...(o.credential !== undefined ? { credential: o.credential } : {}),
  };
  writePrivate(credentialWithdrawalFile(o.dataDir, id), withdrawal);
  return withdrawal;
}

/** Withdraws the records `ids` names: tombstone first, then the record. */
export function withdrawCredentialRecords(o: {
  dataDir: string;
  ids: readonly string[];
  by: CredentialWithdrawer;
  now?: Date;
}): CredentialWithdrawal[] {
  const withdrawn: CredentialWithdrawal[] = [];
  for (const id of o.ids) {
    const record = readCredentialRecord({ dataDir: o.dataDir, id });
    if (!record) continue;
    withdrawn.push(
      writeCredentialWithdrawal({
        dataDir: o.dataDir,
        binding: record,
        by: o.by,
        label: record.label,
        credentialId: record.credential.id,
        expiresAt: record.credential.expirationDate,
        ...(o.now ? { now: o.now } : {}),
      }),
    );
    removeRecord(o.dataDir, id);
  }
  return withdrawn;
}

// ------------------------------------------------------------- last use

const RECORD_ID = /^[0-9a-f]{32}$/;

/**
 * `<id>.used` beside a record: when a host last accepted a credential by its
 * record. A file of its own, so noting a use never rewrites the record (on
 * Windows a rewrite can leave a moment with no record, which reads as a
 * withdrawal).
 */
export function credentialRecordUsedFile(dataDir: string, id: string): string {
  if (!RECORD_ID.test(id)) throw new Error(`"${id}" is no record id.`);
  return path.join(credentialRecordsDir(dataDir), `${id}.used`);
}

/** When the record was last used; undefined when never noted (or unreadable). */
export function readCredentialRecordLastUsed(o: {
  dataDir: string;
  id: string;
}): string | undefined {
  if (!RECORD_ID.test(o.id)) return undefined;
  let text: string;
  try {
    text = fs
      .readFileSync(credentialRecordUsedFile(o.dataDir, o.id), "utf8")
      .trim();
  } catch {
    return undefined;
  }
  return Number.isFinite(Date.parse(text)) ? text : undefined;
}

/** Notes a use of the record at `at`. */
export function noteCredentialRecordUsed(o: {
  dataDir: string;
  id: string;
  at: Date;
}): void {
  fs.writeFileSync(
    credentialRecordUsedFile(o.dataDir, o.id),
    o.at.toISOString(),
  );
}

// ------------------------------------------------------------ last check

/**
 * `<id>.checked` beside a record: when a host's background refresh last had
 * Renown's answer about the credential, and what it was: held (the time
 * alone), or `absent` at every Renown asked, with how many passes in a row
 * said so (`<time> absent <n>`), which paces the next ask. A file of its own,
 * as `<id>.used` is, so the note never rewrites the record.
 */
export function credentialRecordCheckedFile(
  dataDir: string,
  id: string,
): string {
  if (!RECORD_ID.test(id)) throw new Error(`"${id}" is no record id.`);
  return path.join(credentialRecordsDir(dataDir), `${id}.checked`);
}

/** The last check noted: when, and how many passes in a row no Renown held it (0: held). */
export type CredentialRecordCheck = { at: string; absent: number };

/** The record's last check; undefined when never noted (or unreadable). */
export function readCredentialRecordCheck(o: {
  dataDir: string;
  id: string;
}): CredentialRecordCheck | undefined {
  if (!RECORD_ID.test(o.id)) return undefined;
  let text: string;
  try {
    text = fs
      .readFileSync(credentialRecordCheckedFile(o.dataDir, o.id), "utf8")
      .trim();
  } catch {
    return undefined;
  }
  const [at, word, count] = text.split(/\s+/);
  if (!at || !Number.isFinite(Date.parse(at))) return undefined;
  const absent = word === "absent" ? Number(count ?? "1") : 0;
  return {
    at,
    absent: Number.isInteger(absent) && absent > 0 ? absent : 0,
  };
}

/** When the record was last checked; undefined when never. */
export function readCredentialRecordLastChecked(o: {
  dataDir: string;
  id: string;
}): string | undefined {
  return readCredentialRecordCheck(o)?.at;
}

/**
 * Notes Renown's answer about the record at `at`: held (no `absent`), or
 * absent at every Renown asked for the `absent`-th pass in a row.
 */
export function noteCredentialRecordChecked(o: {
  dataDir: string;
  id: string;
  at: Date;
  absent?: number;
}): void {
  fs.writeFileSync(
    credentialRecordCheckedFile(o.dataDir, o.id),
    o.absent && o.absent > 0
      ? `${o.at.toISOString()} absent ${o.absent}`
      : o.at.toISOString(),
  );
}

/** A record's file, its last-use note and its last-check note. */
function removeRecord(dataDir: string, id: string): void {
  fs.rmSync(credentialRecordFile(dataDir, id), { force: true });
  for (const note of ["used", "checked"]) {
    fs.rmSync(path.join(credentialRecordsDir(dataDir), `${id}.${note}`), {
      force: true,
    });
  }
}

/**
 * Keeps at most `keep` records of `address` (`except`, the one just written,
 * among them and never removed): the others go in order, the expired first,
 * then the least recently used (by `<id>.used`, else by when written). No
 * tombstone: an evicted credential is not withdrawn, and may be enrolled
 * again. `beforeRemove` hears of each before its file goes. Returns them.
 */
export function evictCredentialRecords(o: {
  dataDir: string;
  address: string;
  keep: number;
  except?: string;
  now?: Date;
  beforeRemove?: (record: CredentialRecord) => void;
}): CredentialRecord[] {
  const address = o.address.toLowerCase();
  const own = listCredentialRecords(o).filter(
    (record) => record.address === address,
  );
  const excess = own.length - o.keep;
  if (excess <= 0) return [];
  const now = (o.now ?? new Date()).getTime();
  const expired = (record: CredentialRecord) => {
    const at = Date.parse(record.credential.expirationDate ?? "");
    return !Number.isNaN(at) && at <= now;
  };
  const lastUse = (record: CredentialRecord) =>
    readCredentialRecordLastUsed({ dataDir: o.dataDir, id: record.id }) ??
    record.createdAt;
  const evicted = own
    .filter((record) => record.id !== o.except)
    .map((record) => ({
      record,
      expired: expired(record),
      at: lastUse(record),
    }))
    .sort(
      (a, b) =>
        Number(b.expired) - Number(a.expired) || a.at.localeCompare(b.at),
    )
    .slice(0, excess)
    .map(({ record }) => record);
  for (const record of evicted) {
    o.beforeRemove?.(record);
    removeRecord(o.dataDir, record.id);
  }
  return evicted;
}

function jsonFiles(dir: string): string[] {
  let names: string[];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return [];
  }
  return names.filter((name) => /^[0-9a-f]{32}\.json$/.test(name));
}

/** Every record, oldest first; drafts and other files are skipped. */
export function listCredentialRecords(o: {
  dataDir: string;
}): CredentialRecord[] {
  const dir = credentialRecordsDir(o.dataDir);
  return jsonFiles(dir)
    .map((name) => readJson(path.join(dir, name)))
    .filter(isRecord)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt));
}

/** Every tombstone, oldest first. */
export function listCredentialWithdrawals(o: {
  dataDir: string;
}): CredentialWithdrawal[] {
  const dir = withdrawalsDir(o.dataDir);
  return jsonFiles(dir)
    .map((name) => readJson(path.join(dir, name)))
    .filter(isWithdrawal)
    .sort((a, b) => a.withdrawnAt.localeCompare(b.withdrawnAt));
}

/**
 * Removes expired records, and tombstones whose credential has expired (an
 * expired credential is refused anyway). Returns the ids removed.
 */
export function pruneCredentialRecords(o: { dataDir: string; now?: Date }): {
  records: string[];
  withdrawals: string[];
} {
  const now = (o.now ?? new Date()).getTime();
  const expired = (date: string | undefined) => {
    const at = date === undefined ? Number.NaN : Date.parse(date);
    return !Number.isNaN(at) && at <= now;
  };
  const records = listCredentialRecords(o)
    .filter((record) => expired(record.credential.expirationDate))
    .map((record) => record.id);
  for (const id of records) removeRecord(o.dataDir, id);
  const withdrawals = listCredentialWithdrawals(o)
    .filter((withdrawal) => expired(withdrawal.expiresAt))
    .map((withdrawal) => withdrawal.id);
  for (const id of withdrawals) {
    fs.rmSync(credentialWithdrawalFile(o.dataDir, id), { force: true });
  }
  return { records, withdrawals };
}
