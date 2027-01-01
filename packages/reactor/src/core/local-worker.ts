import { IndexQueryError } from "document-model";
import type { Kysely } from "kysely";
import type { Database } from "./types.js";

/** Only a one-way stop signal and the durable partition coordinates cross the worker boundary. */
export interface IndexLocalWriter {
  readonly owner: string;
  readonly epoch: string;
  readonly stopped: Int32Array;
}

const participants = new WeakMap<object, IndexLocalWriter>();

export function getLocalWorker(database: object): IndexLocalWriter | undefined {
  return participants.get(database);
}

export async function attachLocalWorker(
  db: Kysely<Database>,
  writer?: IndexLocalWriter,
) {
  const partition = await db
    .selectFrom("IndexLocalPartition")
    .selectAll()
    .executeTakeFirst();
  if (!writer) {
    if (partition) throw new IndexQueryError("INDEX_UNAVAILABLE");
    return;
  }
  if (
    !partition ||
    partition.retired ||
    partition.owner !== writer.owner ||
    String(partition.epoch) !== writer.epoch ||
    typeof SharedArrayBuffer === "undefined" ||
    !(writer.stopped instanceof Int32Array) ||
    !(writer.stopped.buffer instanceof SharedArrayBuffer) ||
    writer.stopped.length !== 1 ||
    Atomics.load(writer.stopped, 0) !== 0
  )
    throw new IndexQueryError("INDEX_UNAVAILABLE");
  participants.set(db, Object.freeze({ ...writer }));
}
