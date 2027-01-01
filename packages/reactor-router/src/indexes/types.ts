import type {
  IndexCatalog,
  IndexCatalogEntry,
  IndexPartition,
  IndexQueryOptions,
  IndexReadAccess,
} from "@powerhousedao/reactor";
import type { AuthSubject } from "@powerhousedao/shared/document-model";
import type {
  IndexDependency,
  IndexHandle,
  IndexId,
  NormalizedIndexQuery,
} from "document-model";

export type RoutedIndexCaller = IndexReadAccess & {
  readonly tenant: string;
  readonly expiresAt: number;
};

export type RoutedIndexPlan = {
  readonly handle: IndexHandle;
  readonly publication: string;
  readonly owners: readonly string[];
};

export type IndexRouteBinding = {
  readonly formatVersion: 1;
  readonly host: string;
  readonly tenant: string;
  readonly route: string;
  readonly publication: string;
  readonly binding: string;
  readonly subject: AuthSubject;
  readonly expiresAt: number;
  readonly deadline: number;
  readonly operation: "inspect" | "query" | "explain" | "subscribe";
  readonly id: IndexId;
  readonly planDigest: string;
  readonly kind: IndexHandle["kind"];
  readonly sources: readonly IndexDependency[];
  readonly owners: readonly string[];
};

export type IndexDelegation = IndexRouteBinding & {
  readonly owner: string;
  readonly query?: Omit<NormalizedIndexQuery, "cursor">;
};

export interface RoutedIndexReader {
  /** Required for a mutable owner catalog. Compare with its revision at binding. */
  catalogCurrent?(): boolean;
  inspectIndexes(): Promise<IndexCatalog>;
  open(
    handle: IndexHandle,
    options: IndexQueryOptions<IndexHandle>,
  ): Promise<IndexPartition>;
}

export interface RoutedIndexOwner {
  readonly tenant: string;
  /** Required if transfer or provider approval can change during a request. */
  authorizationRevision?(delegation: IndexDelegation): string | number;
  authorizeTransfer(
    delegation: IndexDelegation,
    signal: AbortSignal,
  ): IndexReadAccess | false | Promise<IndexReadAccess | false>;
  providerApproval?(
    delegation: IndexDelegation,
    disclosure: NonNullable<IndexCatalogEntry["disclosures"]>[number],
    signal: AbortSignal,
  ): string | false | Promise<string | false>;
  bind?(
    delegation: IndexDelegation,
    access: IndexReadAccess,
    signal: AbortSignal,
  ): RoutedIndexReader | Promise<RoutedIndexReader>;
}

export type IndexRouteRequest = IndexRouteBinding & {
  readonly query: Omit<NormalizedIndexQuery, "cursor">;
};

export const INDEX_INPUT_WITHDRAWN = Symbol("withdrawn index input");

export interface IndexPlacementCut {
  readonly tenant: string;
  readonly epoch: string;
  readonly owners: readonly string[];
  ownerOf(
    documentId: string,
    branch: string,
    source: IndexDependency,
  ): string | typeof INDEX_INPUT_WITHDRAWN | undefined;
  current(): boolean;
}

export interface IndexPlacementAuthority {
  watch?(notify: (change?: RoutedIndexChange) => void): () => void;
  capture(
    request: IndexRouteRequest,
    signal: AbortSignal,
  ): IndexPlacementCut | Promise<IndexPlacementCut>;
}

export type RoutedBarrierVerdict =
  | { readonly status: "irrelevant" }
  | { readonly status: "required"; readonly proofs: readonly string[] };

export interface RoutedIndexBarriers {
  issue?(
    origin: string,
    proof: string,
    writer: IndexBarrierWriter,
    signal: AbortSignal,
  ): Promise<string | undefined>;
  combine?(
    proofs: readonly string[],
    writer: IndexBarrierWriter,
    signal: AbortSignal,
  ): Promise<string>;
  classify(
    proof: string,
    request: IndexRouteRequest,
    placement: IndexPlacementCut,
    signal: AbortSignal,
  ): Promise<ReadonlyMap<string, RoutedBarrierVerdict>>;
}

export type RoutingIndexOptions = {
  readonly tenant: string;
  readonly host: string;
  readonly route: string;
  readonly plans: readonly RoutedIndexPlan[];
  readonly owners: Readonly<Record<string, RoutedIndexOwner>>;
  readonly placement: IndexPlacementAuthority;
  readonly barriers?: RoutedIndexBarriers;
  /** Host-wide ceilings in addition to each reader's per-plan budget. */
  readonly maxCursors?: number;
  readonly maxCursorBytes?: number;
  caller(): RoutedIndexCaller | undefined;
  /** Include committed purges and resets before acknowledging them to writers. */
  watch?(notify: (change?: RoutedIndexChange) => void): () => void;
};

export type RoutedIndexChange =
  | { readonly kind: "purge"; readonly documentId: string }
  | { readonly kind: "reset" }
  | { readonly kind: "unavailable" };

export type IndexBarrierWriter = Pick<
  IndexRouteBinding,
  "tenant" | "host" | "route" | "binding" | "subject" | "expiresAt"
>;
