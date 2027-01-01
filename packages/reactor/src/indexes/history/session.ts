import {
  canonicalIndexJson,
  childLogger,
  IndexQueryError,
  type HistoryCut,
  type IndexDependency,
} from "document-model";
import type { Kysely, Transaction } from "kysely";
import {
  createKyselyWatermarkProbe,
  SettledWatermark,
} from "../../catch-up/settled-watermark.js";
import type { Database } from "../../core/types.js";
import type { Database as StorageDatabase } from "../../storage/kysely/types.js";
import type { IndexVisibility } from "../access.js";
import type { IndexBarrierOrigin } from "../barrier-evidence.js";
import { activeExtensionOwner } from "../extension-replacement.js";
import { integer, named, unavailable } from "./policy.js";
import type {
  HistorySource,
  IndexHistoryPolicy,
  IndexHistorySnapshot,
} from "./types.js";

const watermarks = new WeakMap<Kysely<Database>, SettledWatermark>();

export interface HistorySession {
  readonly owns: (documentId: string, dependency: IndexDependency) => boolean;
  readonly db: Kysely<Database>;
  readonly visibility: IndexVisibility;
  readonly generation: string;
  readonly policy: IndexHistoryPolicy;
  readonly origin: IndexBarrierOrigin;
  readonly cut: HistoryCut;
  readonly snapshot: IndexHistorySnapshot;
  readonly signal: AbortSignal;
}

async function localOrigin(
  db: Kysely<Database>,
  tenant: string,
): Promise<IndexBarrierOrigin> {
  const row = await db
    .selectFrom("IndexBarrierOrigin")
    .selectAll()
    .where("tenant", "=", tenant)
    .executeTakeFirst();
  if (
    !row ||
    ![row.tenant, row.store, row.incarnation, row.logIncarnation].every(named)
  )
    unavailable();
  return [row.tenant, row.store, row.incarnation, row.logIncarnation];
}

async function settled(db: Kysely<Database>, signal: AbortSignal) {
  let watermark = watermarks.get(db);
  if (!watermark) {
    watermark = new SettledWatermark(
      createKyselyWatermarkProbe(db as unknown as Kysely<StorageDatabase>),
      childLogger(["reactor", "index-history"]),
    );
    watermarks.set(db, watermark);
  }
  return watermark.refresh(signal);
}

export async function openSession(
  visibility: IndexVisibility,
  generation: string,
  policy: IndexHistoryPolicy,
  owns: HistorySession["owns"],
): Promise<HistorySession> {
  const { plan, subject, signal, query, context } = visibility;
  const { cut, containers, branch } = query;
  if (!cut) unavailable();
  if (
    cut.kind === "streams" &&
    cut.streams.some((item) => item.branch !== branch)
  )
    throw new IndexQueryError("INDEX_INVALID_QUERY");
  const db = context.store.database;
  const origin = await localOrigin(db, context.store.policy.tenant);
  const settledThrough = await settled(db, signal);
  const snapshot = await policy.resolveCut({
    handle: plan.handle,
    subject,
    cut,
    branch,
    containers,
    origin,
    settledThrough,
    signal,
  });
  if (
    !snapshot ||
    !named(snapshot.id) ||
    !named(snapshot.policyCut) ||
    !integer(snapshot.through) ||
    snapshot.through > settledThrough ||
    typeof snapshot.revalidate !== "function" ||
    canonicalIndexJson(snapshot.origin) !== canonicalIndexJson(origin)
  )
    unavailable();
  return {
    db,
    visibility,
    generation,
    policy,
    origin,
    cut,
    snapshot,
    signal,
    owns,
  };
}

export async function checkSession(session: HistorySession) {
  const { db, signal, snapshot, origin } = session;
  if ((await snapshot.revalidate(signal)) !== true) unavailable();
  signal.throwIfAborted();
  const current = await localOrigin(db, origin[0]);
  if (canonicalIndexJson(current) !== canonicalIndexJson(origin)) unavailable();
  const owner = await activeExtensionOwner(
    db,
    session.visibility.plan,
    session.generation,
  ).executeTakeFirst();
  if (!owner) unavailable();
  signal.throwIfAborted();
}

export function throughFor(
  session: HistorySession,
  source: HistorySource,
  documentId: string,
): number | undefined {
  if (session.cut.kind === "snapshot") return;
  const match = session.cut.streams.find(
    (item) =>
      item.source === source.alias &&
      item.documentId === documentId &&
      item.scope === source.binding.scope &&
      item.branch === session.visibility.query.branch,
  );
  if (!match) unavailable();
  return match.through;
}

export async function assertOwner(
  trx: Transaction<Database>,
  session: HistorySession,
) {
  session.signal.throwIfAborted();
  const generation = await activeExtensionOwner(
    trx,
    session.visibility.plan,
    session.generation,
  )
    .forShare()
    .executeTakeFirst();
  if (!generation) unavailable();
  const [tenant, store, incarnation, logIncarnation] = session.origin;
  const current = await trx
    .selectFrom("IndexBarrierOrigin")
    .select("tenant")
    .where("tenant", "=", tenant)
    .where("store", "=", store)
    .where("incarnation", "=", incarnation)
    .where("logIncarnation", "=", logIncarnation)
    .forShare()
    .executeTakeFirst();
  if (!current) unavailable();
}

export async function visible(
  session: HistorySession,
  source: HistorySource,
  dep: IndexDependency,
  documentId: string,
): Promise<boolean> {
  const { visibility, signal } = session;
  signal.throwIfAborted();
  if (!session.owns(documentId, dep)) return false;
  if (
    source.binding.kind === "operations" &&
    source.binding.membership === "atEvent"
  ) {
    return visibility.permitsDocument(documentId, dep);
  }
  return visibility.permits(documentId, dep);
}
