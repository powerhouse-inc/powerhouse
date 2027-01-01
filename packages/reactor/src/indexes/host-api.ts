import type { IDocumentView } from "../storage/interfaces.js";
import { attachIndexClient as attachReader } from "./reader-api.js";
import { modelIndexStore } from "./read-model.js";
import {
  combineIndexBarriers,
  combineSignedDeleteBarriers,
  unchangedIndexBarrier,
} from "./barrier.js";
import { createIndexAdmin as createOperator } from "./admin.js";
import { retireLocalIndexStore as retireStore } from "./local-retirement.js";
import { indexOwners } from "./peers.js";

function writeBarriers(view: IDocumentView) {
  const store = modelIndexStore(view);
  if (!store) return;
  return {
    combine: combineIndexBarriers.bind(undefined, store.database),
    combineSignedDelete: combineSignedDeleteBarriers.bind(
      undefined,
      store.database,
    ),
    unchanged: unchangedIndexBarrier.bind(undefined, store.database),
  };
}

// A view and its database stay with the module that opened them, even if
// another installation constructs a client, administers or retires the host.
export const indexHosts = indexOwners("hosts", {
  attachReader,
  writeBarriers,
  createOperator,
  retireStore,
});

export const attachIndexClient: typeof attachReader = (read, parts) =>
  indexHosts.for(parts.documentView).attachReader(read, parts);

export function indexWriteBarriers(view: IDocumentView) {
  return indexHosts.for(view).writeBarriers(view);
}

export const createIndexAdmin: typeof createOperator = (view, operator) =>
  indexHosts.for(view).createOperator(view, operator);

export const retireLocalIndexStore: typeof retireStore = (host, handlers) =>
  indexHosts.for(host.database).retireStore(host, handlers);
