import {
  hasIndexCandidates,
  indexDigest,
  IndexQueryError,
} from "document-model";
import { sql, type Kysely, type Transaction } from "kysely";
import type { Database } from "../../core/types.js";
import { findPurged } from "../../storage/kysely/document-purges.js";
import type { InstalledIndex } from "../catalog.js";
import { feedLimits } from "./feeds.js";
import {
  prepareIndexCandidates,
  type CandidateReceipt,
  type PreparedInput,
  type PreparedMember,
} from "./prepare.js";
import { projectFeed } from "./project-feed.js";
import type { CandidateFeed, CandidateRow } from "./schema.js";

interface Identity {
  readonly alias: string;
  readonly documentId: string;
  readonly branch: string;
}

function membership(
  watch: boolean,
  { binding, member, probe, revision }: PreparedMember,
) {
  return JSON.stringify([watch, binding, member, probe, revision]);
}

async function validMembers(
  db: Kysely<Database>,
  row: CandidateRow,
  expected: PreparedInput,
  purged: ReadonlySet<string>,
) {
  const fence = await db
    .selectFrom("IndexCandidateFence")
    .selectAll()
    .where("input", "=", row.id)
    .executeTakeFirst();
  if (
    expected.uncertain !== !!fence ||
    (fence &&
      (fence.generation !== row.generation ||
        fence.branch !== row.branch ||
        fence.revision !== expected.revision))
  )
    return false;
  const probes = new Map(expected.probes.map((probe) => [probe.id, probe]));
  const needed: string[] = [];
  for (const group of [expected.targets, expected.watches]) {
    for (const member of group) {
      const target = probes.get(member.probe)?.targetId;
      if (target != null && purged.has(target)) continue;
      needed.push(membership(group === expected.watches, member));
    }
  }
  const entries = db
    .selectFrom("IndexCandidateWatch")
    .select([
      "input",
      "binding",
      "member",
      "probe",
      "revision",
      "position",
      sql<boolean | null>`positive`.as("positive"),
      sql<string | null>`observed`.as("observed"),
    ])
    .where("input", "=", row.id)
    .unionAll(
      db
        .selectFrom("IndexCandidateTarget")
        .select([
          "input",
          "binding",
          "member",
          "probe",
          "revision",
          "position",
          sql<null>`null::boolean`.as("positive"),
          sql<null>`null::bigint`.as("observed"),
        ])
        .where("input", "=", row.id),
    )
    .as("m");
  const actual = await db
    .selectFrom(entries)
    .innerJoin("IndexCandidateProbe as p", "p.id", "m.probe")
    .selectAll("m")
    .select([
      "p.lookup",
      "p.targetId",
      "p.targetAlias",
      "p.purging",
      "p.branch",
      "p.generation",
      "p.binding as probeBinding",
      "p.revision as latest",
    ])
    .select((eb) =>
      eb
        .exists(
          eb
            .selectFrom("IndexCandidateTarget as t")
            .select("t.input")
            .whereRef("t.probe", "=", "m.probe"),
        )
        .as("matched"),
    )
    .execute();
  const found: string[] = [];
  for (const item of actual) {
    const watch = item.positive !== null;
    if (
      item.generation !== row.generation ||
      item.branch !== row.branch ||
      item.purging ||
      item.probeBinding !== item.binding ||
      (watch &&
        (item.observed !== item.latest || item.matched !== item.positive))
    )
      return false;
    if (expected.uncertain && watch) continue;
    const key = probes.get(item.probe);
    if (
      !key ||
      key.lookup !== item.lookup ||
      key.targetId !== item.targetId ||
      key.targetAlias !== item.targetAlias
    )
      return false;
    found.push(membership(watch, item));
  }
  found.sort();
  return (
    needed.length === found.length &&
    needed.sort().every((value, i) => value === found[i])
  );
}

export async function verifyCandidateInputs(
  db: Kysely<Database>,
  plan: InstalledIndex,
  generations: readonly [string, string],
  item: Identity,
  receipt?: CandidateReceipt,
) {
  const { handle } = plan;
  if (!hasIndexCandidates(handle))
    throw new IndexQueryError("INDEX_UNAVAILABLE");
  const { alias, documentId, branch } = item;
  const source = Object.hasOwn(handle.sources, alias)
    ? handle.sources[alias].at(0)
    : undefined;
  if (!source) throw new IndexQueryError("INDEX_UNAVAILABLE");
  const kind =
    source.kind === "operations" ||
    source.kind === "external" ||
    source.kind === "drive-folder"
      ? source.kind
      : "model";
  const { cap, bytes } = feedLimits(plan);
  const inspect = async (tx: Kysely<Database>) => {
    const key = { alias, documentId, branch };
    const inputs = await tx
      .selectFrom("IndexCandidateInput")
      .selectAll()
      .where("generation", "in", generations)
      .where((eb) => eb.and(key))
      .execute();
    const sources =
      kind === "model"
        ? await tx
            .selectFrom("IndexInput")
            .select(["id", "generation", "revision", "outcome"])
            .where("generation", "in", generations)
            .where((eb) => eb.and(key))
            .execute()
        : [];
    const broken: string[] = [];
    const receipts = new Set<string>();
    for (const generation of generations) {
      const origin = sources.find((input) => input.generation === generation);
      if (origin?.outcome === "pending") continue;
      const row = inputs.find((input) => input.generation === generation);
      if (
        !row ||
        row.pending ||
        row.kind !== kind ||
        (kind === "model" &&
          (!origin ||
            row.source !== origin.id ||
            row.revision !== origin.revision ||
            row.receipt !== null))
      ) {
        broken.push(generation);
        continue;
      }
      const projection =
        kind === "model"
          ? receipt
          : await projectFeed(tx, handle, row, cap, bytes);
      if (!projection) throw new IndexQueryError("INDEX_UNAVAILABLE");
      const revision = origin
        ? origin.revision
        : indexDigest([kind, projection]);
      if (!origin) {
        receipts.add(revision);
        if (row.receipt !== revision) {
          broken.push(generation);
          continue;
        }
      }
      const prepared = await prepareIndexCandidates(
        handle,
        [{ ...row, revision }],
        new Map([[row.id, projection]]),
        tx,
      );
      const purged = await findPurged(tx, prepared.targetIds);
      if (!(await validMembers(tx, row, prepared.inputs.get(row.id)!, purged)))
        broken.push(generation);
    }
    return { kind, generations: broken, waiting: receipts.size > 1 } as const;
  };
  if (db.isTransaction) return inspect(db);
  return db.transaction().setIsolationLevel("repeatable read").execute(inspect);
}

export async function requeueCandidateFeed(
  trx: Transaction<Database>,
  item: Identity,
  kind: CandidateFeed,
  generations: readonly string[],
) {
  const { alias, documentId, branch } = item;
  await trx
    .insertInto("IndexCandidateInput")
    .values(
      generations
        .toSorted()
        .map((generation) => ({ generation, alias, documentId, branch, kind })),
    )
    .onConflict((oc) =>
      oc
        .columns(["generation", "alias", "documentId", "branch"])
        .doUpdateSet({
          kind,
          pending: true,
          receipt: null,
          turn: sql<string>`case when "IndexCandidateInput".pending then "IndexCandidateInput".turn else excluded.turn end`,
          queuedAt: sql<Date>`case when "IndexCandidateInput".pending then "IndexCandidateInput"."queuedAt" else excluded."queuedAt" end`,
          revision: sql<string>`gen_random_uuid()::text`,
        })
        .where("IndexCandidateInput.source", "is", null),
    )
    .execute();
}
