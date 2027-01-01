import type { ReactorClientParts } from "../client/internal/parts.js";
import type { IReactorReadClient } from "../client/types.js";
import type { IModelIndexClient, IndexReadAccess } from "./types.js";
import { indexOwners } from "./peers.js";
import * as local from "./client.js";
import { openIndexPartition as openPartition } from "./partition.js";
import { readIndexCallerJob as readCallerJob } from "./barrier-reader.js";

const clients = indexOwners("readers", {
  getInstalledIndexes: local.getInstalledIndexes,
  combineReadIndexBarriers: local.combineReadIndexBarriers,
  bindModelIndexes(
    read: IReactorReadClient,
    access: IndexReadAccess,
  ): IModelIndexClient {
    return clients.register(local.bindModelIndexes(read, access));
  },
  captureIndexCatalogRevision: local.captureIndexCatalogRevision,
  getIndexReadLimits: local.getIndexReadLimits,
  queryIndexForDelivery: local.queryIndexForDelivery,
  queryIndexForCheck: local.queryIndexForCheck,
  queryIndexForList: local.queryIndexForList,
  subscribeIndexForCheck: local.subscribeIndexForCheck,
  subscribeIndexForDelivery: local.subscribeIndexForDelivery,
  releaseIndexCursor: local.releaseIndexCursor,
  withdrawReaderIndexCursors: local.withdrawReaderIndexCursors,
  resolveIndexReference: local.resolveIndexReference,
  openIndexPartition: openPartition,
  readIndexCallerJob: readCallerJob,
});

export function attachIndexClient(
  read: IReactorReadClient,
  parts: ReactorClientParts,
) {
  if (local.attachIndexClient(read, parts)) clients.register(read);
}

export const getInstalledIndexes: typeof local.getInstalledIndexes = (
  ...args
) => clients.for(args[0]).getInstalledIndexes(...args);
export const combineReadIndexBarriers: typeof local.combineReadIndexBarriers = (
  ...args
) => clients.for(args[0]).combineReadIndexBarriers(...args);
export const bindModelIndexes: typeof local.bindModelIndexes = (...args) =>
  clients.for(args[0]).bindModelIndexes(...args);
export const captureIndexCatalogRevision: typeof local.captureIndexCatalogRevision =
  (...args) => clients.for(args[0]).captureIndexCatalogRevision(...args);
export const getIndexReadLimits: typeof local.getIndexReadLimits = (...args) =>
  clients.for(args[0]).getIndexReadLimits(...args);
export const queryIndexForDelivery: typeof local.queryIndexForDelivery = (
  ...args
) => clients.for(args[0]).queryIndexForDelivery(...args);
export const queryIndexForCheck: typeof local.queryIndexForCheck = (...args) =>
  clients.for(args[0]).queryIndexForCheck(...args);
export const queryIndexForList: typeof local.queryIndexForList = (...args) =>
  clients.for(args[0]).queryIndexForList(...args);
export const subscribeIndexForCheck: typeof local.subscribeIndexForCheck = (
  ...args
) => clients.for(args[0]).subscribeIndexForCheck(...args);
export const subscribeIndexForDelivery: typeof local.subscribeIndexForDelivery =
  (...args) => clients.for(args[0]).subscribeIndexForDelivery(...args);
export const releaseIndexCursor: typeof local.releaseIndexCursor = (...args) =>
  clients.for(args[0]).releaseIndexCursor(...args);
export const withdrawReaderIndexCursors: typeof local.withdrawReaderIndexCursors =
  (...args) => clients.for(args[0]).withdrawReaderIndexCursors(...args);
export const resolveIndexReference: typeof local.resolveIndexReference = (
  ...args
) => clients.for(args[0]).resolveIndexReference(...args);
export const openIndexPartition: typeof openPartition = (...args) =>
  clients.for(args[0]).openIndexPartition(...args);
export const readIndexCallerJob: typeof readCallerJob = (...args) =>
  clients.for(args[0]).readIndexCallerJob(...args);
