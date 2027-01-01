import type { Database } from "../kysely/types.js";
import {
  SelectQueryNode,
  TableNode,
  sql,
  type Kysely,
  type CompiledQuery,
} from "kysely";
interface SchemaSource {
  selectFrom(table: "Operation"): {
    selectAll(): { compile(): Pick<CompiledQuery, "query"> };
  };
}

export function indexSchema(db: SchemaSource) {
  const { query } = db.selectFrom("Operation").selectAll().compile();
  const table = SelectQueryNode.is(query) ? query.from?.froms[0] : undefined;
  if (!table || !TableNode.is(table)) {
    throw new Error("Cannot resolve the Reactor schema for index migrations");
  }
  return sql.id(table.table.schema?.name ?? "public");
}

export async function hasIndexSource(
  db: Kysely<Database>,
  table: "DocumentSnapshot" | "DocumentRelationship" = "DocumentSnapshot",
) {
  const name =
    indexSchema(db).compile(db).sql + "." + sql.id(table).compile(db).sql;
  const { rows } = await sql<{
    present: boolean;
  }>`select to_regclass(${name}) is not null as present`.execute(db);
  return rows[0].present;
}
