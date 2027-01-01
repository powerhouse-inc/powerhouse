import type { IStorageFlusher } from "../storage/storage-flush.js";

// Like admission, ownership follows the module's scoped database. Transactions
// must release their PGlite lease before requesting a filesystem sync.
const flushers = new WeakMap<object, IStorageFlusher>();

export function bindIndexFlusher(database: object, flusher: IStorageFlusher) {
  flushers.set(database, flusher);
}

export async function flushIndexStorage(database: object): Promise<void> {
  await flushers.get(database)?.flush();
}
