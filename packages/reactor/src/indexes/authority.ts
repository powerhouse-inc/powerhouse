import { getIndexAdmission } from "./recovery/fence.js";
import { IndexQueryError } from "document-model";
import type { AuthSubject } from "@powerhousedao/shared/document-model";
import { sql } from "kysely";
import type { IndexVisibility, ReaderContext } from "./access.js";
import type { AuthorizationEvidence } from "./execution.js";
import { requireEmbeddings } from "./embeddings.js";
import { MAX_EXAMINED_REFERENCERS } from "../decision/read-gate.js";
import { indexSchema } from "../storage/migrations/index-schema.js";

function stamp(value: unknown): string | number {
  if (typeof value === "string" && value.trim()) return value;
  if (typeof value === "number" && Number.isSafeInteger(value) && value >= 0)
    return value;
  throw new IndexQueryError("INDEX_UNAVAILABLE");
}

export function authorityRevision(
  context: ReaderContext,
  subject: AuthSubject,
) {
  const {
    access,
    store: { policy },
  } = context;
  return JSON.stringify([
    policy.authorizationRevision
      ? stamp(policy.authorizationRevision(subject))
      : null,
    access?.authorizationRevision
      ? stamp(access.authorizationRevision())
      : null,
  ]);
}

// A policy check can query the same PGlite connection. Keep callbacks outside
// transactions and check which committed changes overlapped the whole pass.
export async function beginRelease(visibility: IndexVisibility) {
  const { context, subject } = visibility;
  const catalogVersion = context.store.catalogVersion;
  const revision = authorityRevision(context, subject);
  const { snapshot } = await context.store.releaseSnapshot(visibility.signal);
  return { revision, snapshot, catalogVersion };
}

// A pending contribution may settle, change revision or be repaired in an
// admission callback. Match the input seen by the scan, including absence.
function probeChanged(
  visibility: IndexVisibility,
  evidence: AuthorizationEvidence,
) {
  const { probe, generation } = evidence;
  if (!probe) return sql<boolean>`false`;
  const schema = indexSchema(visibility.context.store.database);
  const { target, observed } = probe;
  if (!observed)
    return sql<boolean>`exists(
    select from ${schema}."IndexInput" where generation=${generation}
      and branch=${visibility.query.branch} and "documentId"=${target.documentId}
      and alias=${target.alias} and outcome in ('pending','unknown','failed'))`;
  return sql<boolean>`not exists(
    select from ${schema}."IndexInput" where id=${observed.id}
      and generation=${generation} and revision=${observed.revision}
      and outcome=${observed.outcome} and failure is not distinct from ${observed.failure})`;
}

export async function confirmProbe(
  visibility: IndexVisibility,
  evidence: AuthorizationEvidence,
  signal: AbortSignal,
) {
  signal.throwIfAborted();
  const { changed } = await visibility.context.store.database
    .selectNoFrom(probeChanged(visibility, evidence).as("changed"))
    .executeTakeFirstOrThrow();
  signal.throwIfAborted();
  return !changed;
}

/** Purging a referring policy removes both its reference and its advance rows. */
function groupAudienceChanged(visibility: IndexVisibility) {
  if (!visibility.groupAudiences.length) return sql<boolean>`false`;
  const schema = indexSchema(visibility.context.store.database);
  return sql<boolean>`exists(
    select from jsonb_to_recordset(${JSON.stringify(visibility.groupAudiences)}::jsonb)
      as seen("groupId" text, documents text[])
    where seen.documents is distinct from array(
      select "documentId" from ${schema}.group_references
      where "groupId"=seen."groupId"
      order by "documentId" limit ${MAX_EXAMINED_REFERENCERS}
    )
  )`;
}

export async function finishRelease(
  visibility: IndexVisibility,
  evidence: AuthorizationEvidence,
  start: Awaited<ReturnType<typeof beginRelease>>,
): Promise<"current" | "retry" | "superseded"> {
  const { context, plan, subject, query, signal } = visibility;
  const { store } = context;
  const { database, providers } = store;
  const drives = [
    ...visibility.driveIds(),
    ...(evidence.inheritance?.documents ?? []),
  ];
  const history = [...(evidence.historyDocuments ?? [])];
  const observed = new Set([...history, ...drives]);
  const visible = new Set(observed);
  for (const witness of evidence.witnesses) {
    observed.add(witness.documentId);
    if (witness.allowed === true) visible.add(witness.documentId);
  }
  const ids = [...visible];
  if (plan.handle.scope === "global" && providers)
    await providers.assertAvailable(ids);
  await providers?.admit(plan, query);
  await visibility.requireAdmission();
  if ((await store.serving(plan, signal)).generation !== evidence.generation)
    return "superseded";
  const schema = indexSchema(database);
  const local = getIndexAdmission(database)?.local;
  const dependencies = [
    ...new Set([...visibility.conditional, ...drives, ...history]),
  ];
  const policies = [
    ...new Set(visibility.groupAudiences.flatMap((read) => read.documents)),
  ];
  const readers = [...new Set([...visibility.membershipSources, ...policies])];
  const referencedGroups = policies.length
    ? sql<boolean>`exists(
        select from ${schema}.group_references r
        where r."documentId"=any(${policies}::text[])
          and r."groupId"=advance."documentId"
      )`
    : sql<boolean>`false`;
  const statement = sql<{
    changed: boolean;
    blocked: boolean;
    probeChanged: boolean;
  }>`
    with access_cut as (select ${start.snapshot}::pg_snapshot as snap)
    select exists(
      select 1 from ${schema}."IndexAdvance" advance,access_cut
      where writer>=pg_snapshot_xmin(snap) and not pg_visible_in_snapshot(writer,snap)
        and ((branch='main' and (
            advance."documentId"=any(${readers}::text[]) or ${referencedGroups}))
          or (branch=${query.branch} and (
            ("affectsAccess" and "documentId"=any(${[...observed]}::text[]))
            or "documentId"=any(${dependencies}::text[]))))
    ) or ${groupAudienceChanged(visibility)} or ${visibility.membershipChanges()} or exists(select from ${schema}.document_purges where "documentId"=any(${ids}::text[])) as changed,
      ${local ? sql`not exists(select from ${schema}."IndexLocalPartition" where epoch=${local.epoch}) or` : sql``}
      exists(select from ${schema}."IndexWithdrawal" where authority=${plan.authority ?? plan.binding})
        or exists(select from ${schema}."IndexErasureIntent" where "documentId"=any(${ids}::text[])) as blocked, ${probeChanged(visibility, evidence)} as "probeChanged"`;
  const current = () =>
    start.revision === authorityRevision(context, subject) &&
    store.current(plan) &&
    start.catalogVersion === store.catalogVersion;
  const verify = async (signal: AbortSignal) => {
    signal.throwIfAborted();
    const { rows } = await statement.execute(database);
    signal.throwIfAborted();
    if (rows[0].blocked) throw new IndexQueryError("INDEX_UNAVAILABLE");
    if (rows[0].probeChanged) return "superseded";
    if (rows[0].changed || !current()) return "retry";
    store.requireReady(plan);
    return "current";
  };
  const decision = await verify(signal);
  if (decision !== "current") return decision;
  requireEmbeddings(visibility);
  const generation = evidence.generation;
  const expires = evidence.cut?.expires;
  const valid = () =>
    (expires === undefined || Date.now() < expires) && current();
  context.access?.observeRelease?.(async (releaseSignal) => {
    if ((await store.serving(plan, releaseSignal)).generation !== generation)
      return false;
    return (await verify(releaseSignal)) === "current" && valid();
  }, valid);
  return "current";
}
