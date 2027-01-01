import { sql, type Transaction } from "kysely";
import type { Database } from "../core/types.js";

interface Claim {
  readonly id: string;
  readonly revision: string;
  readonly turn: string;
}

export async function settleClaims<T extends Claim>(
  trx: Transaction<Database>,
  table: "IndexInput" | "IndexCandidateInput",
  batch: readonly T[],
  lockedPending: readonly Claim[],
  attempted?: string,
) {
  const current = new Map(lockedPending.map((row) => [row.id, row]));
  const accepted: T[] = [];
  const superseded: string[] = [];
  for (const input of batch) {
    const row = current.get(input.id);
    if (!row) continue;
    if (row.revision === input.revision) accepted.push(input);
    else if (row.turn === input.turn) superseded.push(input.id);
  }
  if (superseded.length) {
    const turn = sql<string>`default`;
    if (table === "IndexInput") {
      await trx
        .updateTable(table)
        .set({
          turn,
          deferrals: sql<number>`case when id=${attempted ?? null} then 0 else least(deferrals+1, 32767) end`,
        })
        .where("id", "in", superseded)
        .execute();
    } else {
      await trx
        .updateTable(table)
        .set({ turn })
        .where("id", "in", superseded)
        .execute();
    }
  }
  return { accepted, rotated: superseded.length };
}
