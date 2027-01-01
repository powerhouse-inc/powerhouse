import { lockIndexSources } from "./writer.js";
import { hasIndexCandidates, IndexQueryError } from "document-model";
import { sql, type Kysely, type Transaction } from "kysely";
import type { Database } from "../core/types.js";
import {
  acquirePurgeLocks,
  findPurged,
} from "../storage/kysely/document-purges.js";
import { indexSchema } from "../storage/migrations/index-schema.js";
import type { InstalledIndex } from "./catalog.js";
import {
  settleHistoryReplacement,
  type IndexHistoryPolicy,
} from "./history/index.js";
import {
  settleProviderReplacement,
  type IndexProviderHost,
} from "./providers/index.js";
import {
  compareCandidateBatch,
  hasCandidateWork,
  requeueCandidateFeed,
  verifyCandidateInputs,
  type CandidateFeed,
} from "./materialized/index.js";
import { evaluateInput, requiredScopes } from "./projection.js";
import type { IndexComparison, IndexGeneration, IndexInput } from "./schema.js";

const pageSize = 128;
type Shadow = IndexGeneration & { replaces: string };

async function predecessorPage(
  db: Kysely<Database>,
  row: Shadow,
  feed: boolean,
) {
  const cursor = feed ? "feedsAfter" : "predecessorAfter";
  const columns = ["id", "alias", "documentId", "branch"] as const;
  const after = row[cursor] ?? "";
  const page = feed
    ? await db
        .selectFrom("IndexCandidateInput")
        .where("source", "is", null)
        .select(columns)
        .where("generation", "=", row.replaces)
        .where("id", ">", after)
        .orderBy("id")
        .limit(pageSize)
        .execute()
    : await db
        .selectFrom("IndexInput")
        .select(columns)
        .where("generation", "=", row.replaces)
        .where("id", ">", after)
        .orderBy("id")
        .limit(pageSize)
        .execute();
  await db.transaction().execute(async (trx) => {
    const ids = page.map((item) => item.documentId);
    await acquirePurgeLocks(trx, ids, "shared");
    await lockIndexSources(trx, ids);
    const purged = await findPurged(trx, ids);
    const current = await trx
      .selectFrom("IndexCatalog")
      .selectAll()
      .where("generation", "=", row.generation)
      .where("status", "=", "building")
      .forUpdate()
      .executeTakeFirst();
    if (
      !current ||
      current[cursor] !== row[cursor] ||
      current.replaces !== row.replaces
    )
      return;
    const items = page
      .filter((item) => !purged.has(item.documentId))
      .map(({ alias, documentId, branch }) => ({
        generation: row.generation,
        alias,
        documentId,
        branch,
      }));
    if (items.length)
      await trx
        .insertInto("IndexComparison")
        .values(items)
        .onConflict((oc) =>
          oc
            .columns(["generation", "alias", "documentId", "branch"])
            .doNothing(),
        )
        .execute();
    await trx
      .updateTable("IndexCatalog")
      .set({ [cursor]: page.length < pageSize ? "" : page.at(-1)!.id })
      .where("generation", "=", row.generation)
      .execute();
  });
}

type Decision = "equal" | "waiting" | "verify";
type Difference = IndexComparison & { decision: Decision };

async function differences(db: Kysely<Database>, row: Shadow) {
  const schema = indexSchema(db);
  return sql<Difference>`with queue as materialized (
    (select * from ${schema}."IndexComparison"
      where generation=${row.generation} and status='pending'
      order by "queuedAt",revision limit ${pageSize})
    union all
    (select * from ${schema}."IndexComparison"
      where generation=${row.generation} and status='waiting' and "queuedAt"<=statement_timestamp()
      order by "queuedAt",revision limit ${pageSize})
    order by "queuedAt",revision limit ${pageSize}
  )
  select q.*, case
    when a.id is null and b.id is null then 'equal'
    when a.id is null or b.id is null then 'verify'
    when a.outcome='pending' and b.outcome='pending' then 'equal'
    when b.outcome='pending' then 'waiting'
    when (a.outcome,a.failure,a."documentType",a.version) is distinct from
         (b.outcome,b.failure,b."documentType",b.version) then 'verify'
    when exists(
      select 1 from ${schema}."IndexEntry" e where e.input in (a.id,b.id)
      group by e.entry,e."sortKey",e.branch,
        (e.generation=case when e.input=a.id then a.generation else b.generation end and e.branch=q.branch)
      having count(*) filter(where e.input=a.id) <> count(*) filter(where e.input=b.id)
        or not bool_and(e.generation=case when e.input=a.id then a.generation else b.generation end and e.branch=q.branch)
    ) then 'verify'
    when (a.outcome='published') <> exists(select 1 from ${schema}."IndexEntry" where input=a.id) then 'verify'
    else 'equal' end as decision
  from queue q
  left join ${schema}."IndexInput" a on a.generation=${row.replaces}
    and a.alias=q.alias and a."documentId"=q."documentId" and a.branch=q.branch
  left join ${schema}."IndexInput" b on b.generation=q.generation
    and b.alias=q.alias and b."documentId"=q."documentId" and b.branch=q.branch`.execute(
    db,
  );
}

type Evaluation = Awaited<ReturnType<typeof evaluateInput>>;
export function matchesReceipt(
  input: IndexInput,
  entries: readonly {
    generation: string;
    branch: string;
    entry: string;
    sortKey: Uint8Array;
  }[],
  receipt: Evaluation,
) {
  if (
    input.outcome !== receipt.outcome ||
    input.failure !== (receipt.cause ?? null) ||
    input.documentType !== (receipt.dependency?.documentType ?? null) ||
    input.version !== (receipt.dependency?.version ?? null)
  )
    return false;
  const expected = receipt.entries ?? [];
  if (expected.length !== entries.length) return false;
  return entries.every(({ generation, branch, entry, sortKey }, i) => {
    const value = expected[i];
    return (
      generation === input.generation &&
      branch === input.branch &&
      entry === value.entry &&
      value.sortKey.length === sortKey.length &&
      sortKey.every((byte, k) => value.sortKey[k] === byte)
    );
  });
}

interface Repair {
  readonly item: Difference;
  readonly generations: readonly string[];
  readonly feed?: CandidateFeed;
}

async function verify(
  db: Kysely<Database>,
  plan: InstalledIndex,
  row: Shadow,
  item: Difference,
): Promise<Repair & { receipt?: Evaluation }> {
  const { alias, documentId, branch } = item;
  const generations = [row.replaces, row.generation];
  const inputs = await db
    .selectFrom("IndexInput")
    .selectAll()
    .where("generation", "in", generations)
    .where("alias", "=", alias)
    .where("documentId", "=", documentId)
    .where("branch", "=", branch)
    .execute();
  if (!inputs.length) return { item, generations: [] };
  const scopes = [
    ...new Set([
      "header",
      "document",
      ...plan.handle.dependencies.flatMap(requiredScopes),
    ]),
  ];
  const snapshots = await db
    .selectFrom("DocumentSnapshot")
    .select([
      "scope",
      "documentType",
      "branch",
      "documentId",
      "content",
      "metadata",
      "isDeleted",
    ])
    .where("documentId", "=", documentId)
    .where("branch", "=", branch)
    .where("scope", "in", scopes)
    .execute();
  const receipt = await evaluateInput(plan, inputs[0], snapshots);
  const repair: string[] = [];
  for (const generation of generations) {
    const input = inputs.find((i) => i.generation === generation);
    if (!input) {
      repair.push(generation);
      continue;
    }
    if (input.outcome === "pending") continue;
    const entries = await db
      .selectFrom("IndexEntry")
      .select(["generation", "branch", "entry", "sortKey"])
      .where("input", "=", input.id)
      .orderBy("position")
      .execute();
    if (!matchesReceipt(input, entries, receipt)) repair.push(generation);
  }
  return { item, generations: repair, receipt };
}

function identity({ generation, alias, documentId, branch }: IndexComparison) {
  return { generation, alias, documentId, branch };
}

async function requeue(
  trx: Transaction<Database>,
  row: Shadow,
  { item, generations, feed }: Repair,
) {
  const key = identity(item);
  await trx
    .selectFrom(feed ? "IndexCandidateInput" : "IndexInput")
    .select("id")
    .where("generation", "in", [row.generation, row.replaces])
    .where("alias", "=", item.alias)
    .where("documentId", "=", item.documentId)
    .where("branch", "=", item.branch)
    .orderBy("generation")
    .forUpdate()
    .execute();
  const debt = await trx
    .selectFrom("IndexComparison")
    .select(["attempts"])
    .where((eb) => eb.and(key))
    .where("revision", "=", item.revision)
    .forUpdate()
    .executeTakeFirst();
  if (!debt) return;
  if (!generations.length || debt.attempts >= 2) {
    await trx
      .updateTable("IndexComparison")
      .set({ status: "different" })
      .where((eb) => eb.and(key))
      .execute();
    return;
  }
  await trx
    .updateTable("IndexComparison")
    .set({ attempts: debt.attempts + 1 })
    .where((eb) => eb.and(key))
    .execute();
  if (feed) return requeueCandidateFeed(trx, item, feed, generations);
  for (const generation of generations.toSorted()) {
    await trx
      .insertInto("IndexInput")
      .values({ ...key, generation })
      .onConflict((oc) =>
        oc
          .columns(["generation", "alias", "documentId", "branch"])
          .doUpdateSet({
            outcome: "pending",
            failure: null,
            turn: sql<string>`case when "IndexInput".outcome='pending' then "IndexInput".turn else excluded.turn end`,
            queuedAt: sql<Date>`case when "IndexInput".outcome='pending' then "IndexInput"."queuedAt" else excluded."queuedAt" end`,
            revision: sql<string>`gen_random_uuid()::text`,
            workRef: sql<string>`gen_random_uuid()::text`,
          }),
      )
      .execute();
  }
}

async function settle(
  db: Kysely<Database>,
  row: Shadow,
  ids: string[],
  equal: string[],
  waiting: string[],
  repairs: Repair[],
  current: () => boolean,
) {
  await db.transaction().execute(async (trx) => {
    await acquirePurgeLocks(trx, ids, "shared");
    await lockIndexSources(trx, ids);
    const purged = await findPurged(trx, ids);
    const states = await trx
      .selectFrom("IndexCatalog")
      .select(["generation", "status", "replaces"])
      .where("generation", "in", [row.replaces, row.generation])
      .orderBy("generation")
      .forShare()
      .execute();
    if (
      !current() ||
      !states.some(
        (s) => s.generation === row.replaces && s.status === "active",
      ) ||
      !states.some(
        (s) =>
          s.generation === row.generation &&
          s.status === "building" &&
          s.replaces === row.replaces,
      )
    )
      return;
    for (const repair of repairs) {
      if (!purged.has(repair.item.documentId)) await requeue(trx, row, repair);
    }
    if (equal.length)
      await trx
        .deleteFrom("IndexComparison")
        .where("generation", "=", row.generation)
        .where("revision", "in", equal)
        .execute();
    if (waiting.length)
      await trx
        .updateTable("IndexComparison")
        .set({
          status: "waiting",
          queuedAt: sql<Date>`clock_timestamp()+interval '1 second'`,
        })
        .where("generation", "=", row.generation)
        .where("revision", "in", waiting)
        .execute();
    if (!current()) throw new IndexQueryError("INDEX_UNAVAILABLE");
  });
}

export async function compareGenerationBatch(
  db: Kysely<Database>,
  plan: InstalledIndex,
  catalog: IndexGeneration,
  current: () => boolean,
  providers?: IndexProviderHost,
  history?: IndexHistoryPolicy,
) {
  if (!catalog.replaces || !current()) return false;
  const row = { ...catalog, replaces: catalog.replaces };
  if (row.predecessorAfter !== "") {
    await predecessorPage(db, row, false);
    return true;
  }
  if (row.feedsAfter !== "") {
    await predecessorPage(db, row, true);
    return true;
  }
  const priorHistory = await settleHistoryReplacement(
    db,
    plan,
    row.replaces,
    row.generation,
    history,
  );
  const delivery = await settleProviderReplacement(
    db,
    plan,
    row.replaces,
    row.generation,
    providers,
  );
  const progress = priorHistory === "progress" || delivery === "progress";
  const candidates = hasIndexCandidates(plan.handle);
  if (
    candidates &&
    ((await hasCandidateWork(db, plan.handle, row.generation)) ||
      (await hasCandidateWork(db, plan.handle, row.replaces)))
  )
    return progress;
  const { rows } = await differences(db, row);
  if (!rows.length) return progress;
  const equal: string[] = [],
    waiting: string[] = [],
    repairs: Repair[] = [];
  const decisions = candidates
    ? await compareCandidateBatch(db, row.replaces, row.generation, rows)
    : [];
  for (const [index, item] of rows.entries()) {
    if (!current()) return false;
    const candidate = decisions[index];
    if (item.decision === "waiting") {
      waiting.push(item.revision);
      continue;
    }
    if (item.decision === "verify" || candidate === "different") {
      const repair = await verify(db, plan, row, item);
      if (repair.generations.length) {
        repairs.push(repair);
        continue;
      }
      if (candidate === "different") {
        const checked = await verifyCandidateInputs(
          db,
          plan,
          [row.replaces, row.generation],
          item,
          repair.receipt,
        );
        if (checked.generations.length) {
          repairs.push({
            item,
            generations: checked.generations,
            feed: checked.kind === "model" ? undefined : checked.kind,
          });
          continue;
        }
        if (checked.waiting) {
          waiting.push(item.revision);
          continue;
        }
      }
    }
    if (candidate === "pending") {
      waiting.push(item.revision);
      continue;
    }
    equal.push(item.revision);
  }
  await settle(
    db,
    row,
    rows.map((item) => item.documentId),
    equal,
    waiting,
    repairs,
    current,
  );
  return (
    progress ||
    equal.length > 0 ||
    repairs.length > 0 ||
    rows.length === pageSize
  );
}
