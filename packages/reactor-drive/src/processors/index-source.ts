import { sql, type Kysely, type Transaction } from "kysely";

export async function registerIndexSource<DB>(
  db: Kysely<DB>,
  reactorSchema: string,
  driveSchema: string,
  onAttach?: (trx: Transaction<DB>) => Promise<void>,
): Promise<void> {
  const { rows } = await sql<{ available: boolean }>`select exists(
    select 1 from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid=p.pronamespace
    where n.nspname=${reactorSchema} and p.proname='capture_index_drive_nodes' and p.pronargs=0
  ) as available`.execute(db);
  if (!rows[0]?.available) return;
  const source = sql.id(reactorSchema, "IndexCandidateDrive");
  const routes = sql.id(reactorSchema, "IndexCandidateRoute");
  const nodes = sql.id(driveSchema, "DriveNode");
  await db.transaction().execute(async (trx) => {
    await sql`lock table ${nodes} in share row exclusive mode`.execute(trx);
    const attached = await sql<{
      id: number;
    }>`insert into ${source} as owner (id,"schemaName") values (1,${driveSchema})
      on conflict (id) do update set "schemaName"=excluded."schemaName" where owner."schemaName" is null returning id`.execute(
      trx,
    );
    const registration = await sql<{
      schemaName: string;
    }>`select "schemaName" from ${source} where id=1 for update`.execute(trx);
    if (registration.rows[0]?.schemaName !== driveSchema)
      throw new Error("A different drive schema owns the index source");
    const triggers = await sql<{
      name: string;
    }>`select t.tgname as name from pg_catalog.pg_trigger t
      join pg_catalog.pg_class c on c.oid=t.tgrelid
      join pg_catalog.pg_namespace n on n.oid=c.relnamespace
      join pg_catalog.pg_proc p on p.oid=t.tgfoid
      join pg_catalog.pg_namespace f on f.oid=p.pronamespace
      where n.nspname=${driveSchema} and c.relname='DriveNode' and f.nspname=${reactorSchema}
        and p.proname='capture_index_drive_nodes' and t.tgenabled in ('O','A')`.execute(
      trx,
    );
    const known = new Set(triggers.rows.map((row) => row.name));
    let changed = attached.rows.length > 0;
    if (changed) await onAttach?.(trx);
    for (const operation of ["insert", "update", "delete"]) {
      const name = "index_drive_nodes_" + operation;
      if (known.has(name)) continue;
      const transition =
        operation === "delete"
          ? sql`old table as changed`
          : operation === "update"
            ? sql`new table as changed old table as previous`
            : sql`new table as changed`;
      await sql`create trigger ${sql.id(name)} after ${sql.raw(operation)} on ${nodes}
        referencing ${transition} for each statement
        execute function ${sql.id(reactorSchema, "capture_index_drive_nodes")}()`.execute(
        trx,
      );
      changed = true;
    }
    if (changed)
      await sql`update ${routes} set "scanAfter"=null where kind='drive-folder'`.execute(
        trx,
      );
  });
}
