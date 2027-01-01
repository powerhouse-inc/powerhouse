import type { AuthSubject } from "@powerhousedao/shared/document-model";
import { indexDigest, IndexQueryError } from "document-model";
import type { Kysely, Transaction } from "kysely";
import type { Database } from "../core/types.js";
import { flushIndexStorage } from "./durability.js";
import { indexOwners, indexReferences } from "./peers.js";
import type { JobWriteReadyEvent } from "../events/types.js";
import type { Job } from "../queue/types.js";
import type { ConsistencyToken, JobInfo } from "../shared/types.js";
import type { Database as StorageDatabase } from "../storage/kysely/types.js";
import { recordRecoveryWrite } from "./recovery/writes.js";
import {
  assertWriter,
  guardLocalEpoch,
  localWriter,
  getIndexAdmission,
  isIndexStoreCurrent,
} from "./recovery/fence.js";
import {
  capturedOccurrences,
  mappedOccurrences,
  principal,
  recordedOccurrences,
  samePrincipal,
  unavailable,
  writer,
  type IndexBarrierDelegate,
  type IndexBarrierOccurrence,
  type IndexBarrierOrigin,
  type Receipt,
} from "./barrier-evidence.js";

export type {
  IndexBarrierDelegate,
  IndexBarrierDelegation,
  IndexBarrierMapping,
  IndexBarrierOccurrence,
  IndexBarrierOrigin,
} from "./barrier-evidence.js";

export interface IndexBarrierPolicy {
  readonly tenant: string;
  readonly route?: string;
  readonly lifetimeMs?: number;
  readonly delegate?: IndexBarrierDelegate;
}

interface Authority {
  readonly database: Kysely<Database>;
  readonly recoveryWriter?: string;
  readonly origin: IndexBarrierOrigin;
  readonly identity: string;
  readonly route: string;
  readonly lifetimeMs: number;
  readonly delegate?: IndexBarrierDelegate;
  nextSweep: number;
}
export interface IndexBarrierGrant {
  readonly reference: string;
  readonly origin: string;
  readonly route: string;
  readonly subject: AuthSubject;
  readonly expiresAt: number;
}
interface Resolution {
  readonly occurrences: readonly IndexBarrierOccurrence[];
  readonly expiresAt: number;
}
type Member = string | readonly [reference: string, principal: string];
interface Issue {
  readonly subject: AuthSubject;
  readonly kind: Receipt["kind"];
  readonly jobId?: string;
  readonly members?: readonly Member[];
  readonly occurrences: readonly IndexBarrierOccurrence[];
  readonly expiresAt?: number;
}

const authorities = new WeakMap<object, Authority>();
const instances = new Map<string, WeakRef<Authority>>();
const attached = new WeakMap<JobWriteReadyEvent, IndexBarrierGrant>();
const grants = new Map<string, IndexBarrierGrant>();
export const defaultIndexBarrierLifetimeMs = 24 * 60 * 60 * 1000;

const databases = indexOwners("barrier-databases", {
  resolve: resolveLocalBarrier,
  combine: combineLocalBarriers,
  revoke: revokeLocalBarrier,
});

const barrierIssuer = indexReferences({
  owns: (reference: string) => grants.has(reference),
  expiry: (reference: string) => validGrant(reference)?.expiresAt,
  filter: filterLocalBarrier,
  merge: mergeLocalBarriers,
});

export function indexBarrierExpiry(reference: string) {
  return barrierIssuer(reference).expiry(reference);
}

function grantKey({ origin, route }: IndexBarrierGrant) {
  return JSON.stringify([origin, route]);
}
function owner(grant: IndexBarrierGrant) {
  const instance = instances.get(grantKey(grant))?.deref();
  if (
    instance &&
    authorities.get(instance.database) === instance &&
    isIndexStoreCurrent(instance.database)
  )
    return instance;
}
function validGrant(reference: string) {
  const grant = grants.get(reference);
  if (!grant) return;
  if (grant.expiresAt <= Date.now() || !owner(grant)) {
    grants.delete(reference);
    return;
  }
  return grant;
}

export async function installIndexBarriers(
  database: Kysely<Database>,
  policy: IndexBarrierPolicy,
  participant?: string,
): Promise<void> {
  const {
    tenant,
    delegate,
    route = tenant,
    lifetimeMs = defaultIndexBarrierLifetimeMs,
  } = policy;
  if (!tenant || !route || !Number.isSafeInteger(lifetimeMs) || lifetimeMs <= 0)
    throw new TypeError("Invalid index barrier configuration.");
  const admission = getIndexAdmission(database);
  if (admission && (!admission.isCurrent() || admission.tenant !== tenant))
    unavailable();
  const recoveryWriter = participant || admission?.writer || undefined;
  await assertWriter(database, tenant, recoveryWriter);
  await database
    .insertInto("IndexBarrierOrigin")
    .values({ tenant })
    .onConflict((conflict) => conflict.column("tenant").doNothing())
    .execute();
  const row = await database
    .selectFrom("IndexBarrierOrigin")
    .selectAll()
    .where("tenant", "=", tenant)
    .executeTakeFirstOrThrow();
  const origin: IndexBarrierOrigin = Object.freeze([
    tenant,
    row.store,
    row.incarnation,
    row.logIncarnation,
  ]);
  const identity = indexDigest(origin);
  const authority = {
    database,
    recoveryWriter,
    origin,
    identity,
    delegate,
    route,
    lifetimeMs,
    nextSweep: 0,
  };
  authorities.set(database, authority);
  databases.register(database);
  instances.set(JSON.stringify([identity, route]), new WeakRef(authority));
}

export async function guardIndexWrite(
  database: Kysely<StorageDatabase>,
  transaction: Transaction<StorageDatabase>,
) {
  const authority = authorities.get(database);
  if (!authority && !localWriter(database)) return;
  if (!isIndexStoreCurrent(database)) unavailable();
  if (authority?.recoveryWriter)
    await assertWriter(
      transaction as unknown as Kysely<Database>,
      authority.origin[0],
      authority.recoveryWriter,
    );
  if (localWriter(database)) await guardLocalEpoch(database, transaction);
  if (!isIndexStoreCurrent(database)) unavailable();
}

async function sweep(database: Kysely<Database>, authority: Authority) {
  const now = Date.now();
  if (authority.nextSweep > now) return;
  authority.nextSweep = now + 60_000;
  for (const [reference, grant] of grants)
    if (grant.expiresAt <= now) grants.delete(reference);
  for (const [id, pointer] of instances)
    if (!pointer.deref()) instances.delete(id);
  await database
    .deleteFrom("IndexBarrier")
    .where("expiresAt", "<=", new Date(now))
    .execute();
}

function digest(
  row: Omit<Receipt, "evidence">,
  occurrences: readonly IndexBarrierOccurrence[],
) {
  return indexDigest([
    row.reference,
    row.origin,
    row.principal,
    row.route,
    row.kind,
    row.jobId,
    row.expiresAt.getTime(),
    row.members,
    row.kind === "composite"
      ? occurrences.map((item) => item.mappedFrom ?? item)
      : occurrences,
  ]);
}

async function issue(
  database: Kysely<Database>,
  authority: Authority,
  input: Issue,
): Promise<IndexBarrierGrant> {
  await verifyOrigin(database, authority);
  await sweep(database, authority);
  const { occurrences, subject, kind } = input;
  const expiresAt = Math.min(
    Date.now() + authority.lifetimeMs,
    input.expiresAt ?? Infinity,
  );
  const reference = crypto.randomUUID();
  const row = {
    reference,
    confirmed:
      !authority.recoveryWriter || kind !== "job" || !occurrences.length,
    tenant: authority.origin[0],
    origin: authority.identity,
    principal: principal(subject),
    kind,
    route: authority.route,
    expiresAt: new Date(expiresAt),
    jobId: input.jobId ?? null,
    count: occurrences.length,
    members: JSON.stringify(input.members ?? []),
  };
  await database
    .insertInto("IndexBarrier")
    .values({ ...row, evidence: digest(row, occurrences) })
    .execute();
  if (kind === "job") {
    const positions = occurrences.map(
      ({ documentId, ordinal, relationship }, position) => ({
        reference,
        position,
        ordinal,
        documentId,
        targetId: relationship?.targetId ?? null,
      }),
    );
    for (let i = 0; i < positions.length; i += 1000) {
      await database
        .insertInto("IndexBarrierPosition")
        .values(positions.slice(i, i + 1000))
        .execute();
    }
  } else {
    // Job proofs commit with their write. Standalone and composite proofs
    // have no enclosing write whose completion would flush them.
    await flushIndexStorage(authority.database);
  }
  return {
    reference,
    origin: authority.identity,
    route: authority.route,
    subject: { address: subject.address, key: subject.key },
    expiresAt,
  };
}

export type CaptureIndexBarrier = (
  job: Job,
  event: JobWriteReadyEvent,
) => Promise<void>;
export function indexBarrierCapture(
  database: Kysely<StorageDatabase>,
  trx: Transaction<StorageDatabase>,
): CaptureIndexBarrier | undefined {
  const authority = authorities.get(database);
  if (!authority) return;
  const transaction = trx as unknown as Kysely<Database>;
  return async (job, event) => {
    const subject = writer(job);
    if (!subject && !authority.recoveryWriter) return;
    const occurrences = await capturedOccurrences(
      transaction,
      authority.origin,
      event.operations,
    );
    if (authority.recoveryWriter) {
      await recordRecoveryWrite(
        authority.database,
        transaction,
        authority.origin,
        authority.recoveryWriter,
        event,
        occurrences,
      );
    }
    if (!subject) return;
    const grant = await issue(transaction, authority, {
      subject,
      kind: "job",
      jobId: job.id,
      occurrences,
    });
    attached.set(event, grant);
  };
}

export function capturedGrant(event: JobWriteReadyEvent) {
  return attached.get(event);
}

export function attachWorkerGrant(
  event: JobWriteReadyEvent,
  grant: IndexBarrierGrant,
) {
  if (owner(grant)) attached.set(event, grant);
}

function publish(grant: IndexBarrierGrant): string {
  grants.set(grant.reference, grant);
  return grant.reference;
}

export function jobIndexBarrier(event: JobWriteReadyEvent): string | undefined {
  const grant = attached.get(event);
  return grant && publish(grant);
}

export async function unchangedIndexBarrier(
  database: Kysely<Database>,
  subject: AuthSubject,
): Promise<string | undefined> {
  const authority = authorities.get(database);
  if (!authority || (!subject.address && !subject.key)) return;
  return publish(
    await issue(database, authority, {
      subject,
      kind: "unchanged",
      occurrences: [],
    }),
  );
}

export function filterIndexBarrier(
  token: ConsistencyToken,
  subject: AuthSubject,
): ConsistencyToken {
  if (token.indexBarrier === undefined) return token;
  return barrierIssuer(token.indexBarrier).filter(token, subject);
}

function filterLocalBarrier(
  token: ConsistencyToken,
  subject: AuthSubject,
): ConsistencyToken {
  const { indexBarrier, ...publicToken } = token;
  const grant = indexBarrier && validGrant(indexBarrier);
  if (grant && samePrincipal(grant.subject, subject)) return token;
  return publicToken;
}

export function filterIndexJob(job: JobInfo, subject: AuthSubject): JobInfo {
  if (job.consistencyToken.indexBarrier === undefined) return job;
  const consistencyToken = filterIndexBarrier(job.consistencyToken, subject);
  return consistencyToken === job.consistencyToken
    ? job
    : { ...job, consistencyToken };
}

async function resolve(
  database: Kysely<Database>,
  authority: Authority,
  reference: string,
  subject: AuthSubject,
  ancestors: readonly string[] = [],
  localPrincipal?: string,
): Promise<Resolution> {
  if (!reference || ancestors.includes(reference) || ancestors.length > 64)
    unavailable();
  const receipt = await database
    .selectFrom("IndexBarrier")
    .selectAll()
    .where("reference", "=", reference)
    .where("tenant", "=", authority.origin[0])
    .executeTakeFirst();
  if (!receipt) {
    if (localPrincipal || !authority.delegate) unavailable();
    const evidence = await authority.delegate.resolve(
      reference,
      subject,
      authority.route,
    );
    if (
      evidence.reference !== reference ||
      !Number.isSafeInteger(evidence.expiresAt) ||
      evidence.expiresAt <= Date.now() ||
      principal(evidence.subject) !== principal(subject) ||
      evidence.route !== authority.route ||
      evidence.sourceDigest !==
        indexDigest(evidence.mappings.map((mapping) => mapping.source))
    )
      unavailable();
    const occurrences = await mappedOccurrences(
      database,
      authority.origin,
      evidence.mappings,
    );
    return { occurrences, expiresAt: evidence.expiresAt };
  }
  const expiresAt = receipt.expiresAt.getTime();
  if (
    !receipt.confirmed ||
    receipt.principal !== (localPrincipal ?? principal(subject)) ||
    receipt.route !== authority.route ||
    receipt.origin !== authority.identity ||
    !Number.isFinite(expiresAt) ||
    expiresAt <= Date.now()
  )
    unavailable();
  let occurrences: IndexBarrierOccurrence[] = [];
  if (receipt.kind === "composite") {
    const members: unknown = JSON.parse(receipt.members);
    if (!Array.isArray(members) || !members.length) unavailable();
    for (const member of members) {
      const [child, issuer] = memberParts(member);
      const part = await resolve(
        database,
        authority,
        child,
        subject,
        [...ancestors, reference],
        issuer,
      );
      if (part.expiresAt < expiresAt) unavailable();
      occurrences.push(...part.occurrences);
    }
  } else if (receipt.kind === "job") {
    occurrences = await recordedOccurrences(
      database,
      authority.origin,
      receipt,
    );
  }
  if (
    occurrences.length !== receipt.count ||
    digest(receipt, occurrences) !== receipt.evidence
  )
    unavailable();
  return { occurrences, expiresAt };
}

async function verifyOrigin(database: Kysely<Database>, authority: Authority) {
  const [tenant, store, incarnation, logIncarnation] = authority.origin;
  if (!isIndexStoreCurrent(authority.database)) unavailable();
  if (authority.recoveryWriter)
    await assertWriter(database, tenant, authority.recoveryWriter);
  const current = await database
    .selectFrom("IndexBarrierOrigin")
    .select("store")
    .where("tenant", "=", tenant)
    .where("store", "=", store)
    .where("incarnation", "=", incarnation)
    .where("logIncarnation", "=", logIncarnation)
    .executeTakeFirst();
  if (!current || !isIndexStoreCurrent(authority.database)) unavailable();
}

async function authorityFor(database: Kysely<Database>) {
  const authority = authorities.get(database);
  if (!authority) unavailable();
  await verifyOrigin(database, authority);
  return authority;
}

export const resolveIndexBarrier: typeof resolveLocalBarrier = (...args) =>
  databases.for(args[0]).resolve(...args);

async function resolveLocalBarrier(
  database: Kysely<Database>,
  token: ConsistencyToken,
  subject: AuthSubject,
): Promise<readonly IndexBarrierOccurrence[]> {
  if (token.indexBarrier === undefined)
    throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
  try {
    const authority = await authorityFor(database);
    const result = await resolve(
      database,
      authority,
      token.indexBarrier,
      subject,
    );
    if (result.expiresAt <= Date.now()) unavailable();
    if (!isIndexStoreCurrent(database)) unavailable();
    return result.occurrences;
  } catch {
    return unavailable();
  }
}

export const combineIndexBarriers: typeof combineLocalBarriers = (...args) =>
  databases.for(args[0]).combine(...args);

async function combineLocalBarriers(
  database: Kysely<Database>,
  tokens: readonly ConsistencyToken[],
  subject: AuthSubject,
): Promise<string> {
  if (
    !tokens.length ||
    tokens.some((token) => token.indexBarrier === undefined)
  )
    throw new IndexQueryError("INDEX_CAPABILITY_MISSING");
  const members = [
    ...new Set(tokens.map((token) => token.indexBarrier!)),
  ].sort();
  return combineMembers(database, members, subject);
}

function memberParts(member: unknown): [string, string?] {
  if (typeof member === "string") return [member];
  if (
    !Array.isArray(member) ||
    member.length !== 2 ||
    typeof member[0] !== "string" ||
    typeof member[1] !== "string" ||
    !member[1]
  )
    unavailable();
  return [member[0], member[1]];
}

export async function combineSignedDeleteBarriers(
  database: Kysely<Database>,
  subject: AuthSubject,
  signed: string,
  host: AuthSubject,
  derived: readonly string[],
): Promise<string> {
  if (!derived.length) return combineMembers(database, [signed], subject);
  const issuer = principal(host);
  const members: Member[] = [signed];
  for (const reference of [...new Set(derived)].sort())
    members.push([reference, issuer]);
  return combineMembers(database, members, subject);
}

async function combineMembers(
  database: Kysely<Database>,
  members: readonly Member[],
  subject: AuthSubject,
): Promise<string> {
  const authority = await authorityFor(database);
  const occurrences: IndexBarrierOccurrence[] = [];
  let expiresAt = Infinity;
  for (const member of members) {
    const [reference, issuer] = memberParts(member);
    const part = await resolve(
      database,
      authority,
      reference,
      subject,
      [],
      issuer,
    );
    occurrences.push(...part.occurrences);
    expiresAt = Math.min(expiresAt, part.expiresAt);
  }
  if (expiresAt <= Date.now()) unavailable();
  if (members.length === 1 && typeof members[0] === "string") return members[0];
  const grant = await issue(database, authority, {
    kind: "composite",
    members,
    subject,
    occurrences,
    expiresAt,
  });
  return publish(grant);
}

export async function mergeIndexBarriers(
  tokens: readonly ConsistencyToken[],
): Promise<string | undefined> {
  const first = tokens.find(
    (token) => token.indexBarrier !== undefined,
  )?.indexBarrier;
  if (first === undefined) return;
  return barrierIssuer(first).merge(tokens, first);
}

async function mergeLocalBarriers(
  tokens: readonly ConsistencyToken[],
  first: string,
): Promise<string> {
  const grant = validGrant(first);
  const authority = grant && owner(grant);
  if (!grant || !authority) unavailable();
  return combineIndexBarriers(authority.database, tokens, grant.subject);
}

export const revokeIndexBarrier: typeof revokeLocalBarrier = (...args) =>
  databases.for(args[0]).revoke(...args);

async function revokeLocalBarrier(
  database: Kysely<Database>,
  reference: string,
): Promise<void> {
  const authority = await authorityFor(database);
  await database
    .deleteFrom("IndexBarrier")
    .where("tenant", "=", authority.origin[0])
    .where("reference", "=", reference)
    .execute();
  grants.delete(reference);
  await flushIndexStorage(authority.database);
}
