import { sql, type Transaction } from "kysely";
import type { Database } from "../core/types.js";
import type { CertificationSnapshot } from "./certification.js";

type Cut = Transaction<Database>;

export async function omittedPositions(
  trx: Cut,
  row: CertificationSnapshot,
  mode: "retraction" | "noop-chain" | "skip",
) {
  const { documentId, branch, scope } = row;
  const omitted = sql.id("ph_certification_omitted_" + scope);
  const edges = sql.id("ph_certification_edges_" + scope);
  await sql`create temporary table ${omitted} (pos integer primary key) on commit drop`.execute(
    trx,
  );
  const stream = trx
    .selectFrom("Operation")
    .where("documentId", "=", documentId)
    .where("branch", "=", branch)
    .where("scope", "=", scope);
  let before: number | undefined;
  let remaining = 0;
  let retractions = false;
  let noopChain = false;
  let rewind = false;
  for (;;) {
    const page = await stream
      .select([
        "index",
        "skip",
        "deniedReason",
        sql<string>`action->>'type'`.as("type"),
      ])
      .$if(before !== undefined, (q) => q.where("index", "<", before!))
      .orderBy("index", "desc")
      .limit(256)
      .execute();
    if (!page.length) break;
    const dropped: number[] = [];
    for (const op of page) {
      before = op.index;
      if (mode !== "retraction" && op.skip && op.deniedReason != null) return;
      if (mode === "noop-chain" && op.type === "NOOP" && op.skip > 0) {
        noopChain = true;
        remaining++;
        dropped.push(op.index);
      } else if (remaining > 0) {
        if (mode !== "retraction" && op.skip >= remaining) return;
        remaining--;
        dropped.push(op.index);
      } else {
        remaining = op.skip;
        if (op.skip) rewind = true;
        if (mode === "retraction" && op.type === "RETRACT") retractions = true;
      }
      if (noopChain && rewind) return;
    }
    if (dropped.length) {
      await sql`insert into pg_temp.${omitted} select unnest(${dropped}::int[])`.execute(
        trx,
      );
    }
  }
  if (remaining > 0) return;
  if (retractions) {
    const live = stream.select(["index", "action", "deniedReason"]);
    await sql`create temporary table ${edges} on commit drop as
      with live as (
        select "index" as pos, action->>'id' as id,
          action->>'type' as kind,
          case when "deniedReason" is null and jsonb_typeof(action->'input'->'target')='string'
            then action->'input'->>'target' end as target,
          count(*) over(partition by action->>'id') as copies,
          first_value(action->>'type') over(partition by action->>'id' order by "index" desc) as last_kind
        from (${live}) as input
        where not exists(select 1 from pg_temp.${omitted} x where x.pos=input."index")
      )
      select r.pos as source, t.pos as target from live r join live t on r.target=t.id
      where r.kind='RETRACT' and r.copies=1 and r.id<>t.id
        and t.last_kind not in ('SET_NAME','SET_PREFERRED_EDITOR','SET_SLUG','UNDO','REDO')`.execute(
      trx,
    );
    await sql`do $$ declare removed integer; begin loop
      with leaves as (
        delete from pg_temp.${edges} e
        where not exists (select 1 from pg_temp.${edges} p where p.target=e.source)
        returning source,target
      ), masked as (
        insert into pg_temp.${omitted}
        select distinct target from leaves l
        where not exists (select 1 from pg_temp.${omitted} x where x.pos=l.source)
        on conflict do nothing
      )
      select count(*) into removed from leaves;
      exit when removed=0;
    end loop; end $$`.execute(trx);
  }
  return async (start: number, end: number) => {
    const { rows } = await sql<{
      pos: number;
    }>`select pos from pg_temp.${omitted} where pos between ${start} and ${end}`.execute(
      trx,
    );
    return new Set(rows.map((r) => r.pos));
  };
}
