import { sql, type Kysely } from "kysely";
import type { Database } from "../../core/types.js";

type Comparison = "equal" | "different" | "pending";

interface Identity {
  readonly alias: string;
  readonly documentId: string;
  readonly branch: string;
}

export async function compareCandidateInputs(
  db: Kysely<Database>,
  firstGeneration: string,
  secondGeneration: string,
  alias: string,
  documentId: string,
  branch: string,
): Promise<Comparison> {
  const [result] = await compareCandidateBatch(
    db,
    firstGeneration,
    secondGeneration,
    [{ alias, documentId, branch }],
  );
  return result;
}

export async function compareCandidateBatch(
  db: Kysely<Database>,
  firstGeneration: string,
  secondGeneration: string,
  inputs: readonly Identity[],
): Promise<readonly Comparison[]> {
  if (!inputs.length) return [];
  const requests = inputs.map(({ alias, documentId, branch }, ordinal) => ({
    alias,
    documentId,
    branch,
    ordinal,
  }));
  const selected = sql<Identity & { ordinal: number }>`requested`.as("q");
  const generations = [firstGeneration, secondGeneration];
  const pending = db
    .selectFrom("IndexCandidateInvalidation as x")
    .select("x.probe")
    .where("x.probe", "=", sql<string>`p.id`);
  const snapshot = db
    .with("candidates", (qb) =>
      qb
        .selectFrom("IndexCandidateInput as i")
        .innerJoin(selected, (join) =>
          join
            .onRef("q.alias", "=", "i.alias")
            .onRef("q.documentId", "=", "i.documentId")
            .onRef("q.branch", "=", "i.branch"),
        )
        .selectAll("i")
        .select("q.ordinal")
        .where("i.generation", "in", generations),
    )
    .with("sources", (qb) =>
      qb
        .selectFrom("IndexInput as s")
        .innerJoin(selected, (join) =>
          join
            .onRef("q.alias", "=", "s.alias")
            .onRef("q.documentId", "=", "s.documentId")
            .onRef("q.branch", "=", "s.branch"),
        )
        .select([
          "s.id",
          "s.outcome",
          "s.revision",
          "s.generation",
          "q.ordinal",
        ])
        .where("s.generation", "in", generations),
    )
    .with("owners", (qb) =>
      qb
        .selectFrom("candidates as i")
        .fullJoin("sources as s", (join) =>
          join
            .onRef("i.source", "=", "s.id")
            .onRef("i.ordinal", "=", "s.ordinal"),
        )
        .leftJoin("IndexCandidateFence as f", "i.id", "f.input")
        .select([
          "i.id",
          "i.kind",
          "i.branch",
          "i.receipt",
          "s.outcome",
          sql<number>`coalesce(i.ordinal,s.ordinal)`.as("ordinal"),
          sql<string>`coalesce(i.generation,s.generation)`.as("generation"),
          sql<string>`coalesce(i.receipt,i.revision)`.as("version"),
          sql<boolean>`f.input is not null`.as("uncertain"),
          sql<boolean>`coalesce(i.pending,false)`.as("waiting"),
          sql<boolean>`i.id is null or
            (i.source is not null and (i.revision is distinct from s.revision or
              i.generation is distinct from s.generation or i.receipt is not null or
              (s.outcome in ('failed','unknown')) is distinct from (f.input is not null)))
            or (i.source is null and i.receipt is null)
            or (f.input is not null and (f.generation<>i.generation or f.branch<>i.branch or
              f.revision<>coalesce(i.receipt,i.revision)))`.as("invalid"),
        ]),
    )
    .selectFrom("owners as o")
    .leftJoinLateral(
      (eb) =>
        eb
          .selectFrom("IndexCandidateWatch as w")
          .whereRef("w.input", "=", "o.id")
          .select([
            "w.input",
            "w.member",
            "w.probe",
            "w.revision",
            "w.binding",
            "w.positive",
            "w.observed",
          ])
          .unionAll(
            eb
              .selectFrom("IndexCandidateTarget as t")
              .whereRef("t.input", "=", "o.id")
              .select([
                "t.input",
                "t.member",
                "t.probe",
                "t.revision",
                "t.binding",
                sql<boolean>`null::boolean`.as("positive"),
                sql<string>`null::bigint`.as("observed"),
              ]),
          )
          .as("m"),
      (join) => join.onTrue(),
    )
    .leftJoin("IndexCandidateProbe as p", "p.id", "m.probe")
    .select([
      "o.ordinal",
      "o.generation",
      "o.kind",
      "o.receipt",
      "o.outcome",
      "o.uncertain",
      "m.member",
      "m.binding",
      "p.lookup",
      "p.targetId",
      "p.targetAlias",
      "m.positive",
      sql<boolean>`o.waiting or p.purging or (m.observed <> p.revision and
        exists (${pending}))`.as("waiting"),
      sql<boolean>`o.invalid or (m.input is not null and (
        (o.uncertain and m.positive is null) or (not o.uncertain and o.version<>m.revision)
        or p.id is null or m.binding<>p.binding or o.generation<>p.generation or o.branch<>p.branch
        or (m.observed is not null and m.observed <> p.revision)))`.as(
        "invalid",
      ),
    ]);
  const { rows } = await sql<{
    comparison: Comparison;
  }>`with requested as (
    select * from jsonb_to_recordset(${JSON.stringify(requests)}::jsonb)
      as r(alias text, "documentId" text, branch text, ordinal integer)
  ), states as (${snapshot}), coverage as (
    select ordinal,
      bool_or(generation=${firstGeneration} and outcome='pending') as pending_first,
      bool_or(generation=${secondGeneration} and outcome='pending') as pending_second,
      bool_or(generation=${secondGeneration} and outcome is not null) as covered_second,
      bool_or(waiting) as waiting,
      bool_or(invalid) as invalid,
      bool_or(waiting and generation=${secondGeneration}) as waiting_second,
      bool_or(invalid and generation=${secondGeneration}) as invalid_second
    from states group by ordinal
  ), differences as (
    select distinct ordinal from states
    group by ordinal,kind,receipt,outcome,uncertain,member,binding,lookup,"targetId","targetAlias",positive
    having count(*) filter (where generation=${firstGeneration})
        <> count(*) filter (where generation=${secondGeneration})
  )
    select case
      when pending_first and pending_second then 'equal'
      when pending_second or (pending_first and not covered_second) then 'pending'
      when (case when pending_first then waiting_second else waiting end) then 'pending'
      when (case when pending_first then invalid_second else invalid end) then 'different'
      when pending_first then 'equal'
      when d.ordinal is not null then 'different'
      else 'equal' end as comparison
    from requested r left join coverage using(ordinal) left join differences d using(ordinal)
    order by r.ordinal`.execute(db);
  return rows.map((row) => row.comparison);
}
