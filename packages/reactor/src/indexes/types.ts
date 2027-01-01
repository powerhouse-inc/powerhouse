import type { IndexProviderDisclosure } from "./providers/types.js";
import type { AuthSubject } from "@powerhousedao/shared/document-model";
import type {
  IndexDependency,
  IndexReadSignature,
  IndexError,
  IndexHandle,
  IndexHit,
  IndexHitOf,
  IndexId,
  IndexKeyField,
  IndexKind,
  IndexLimits,
  IndexOptions,
} from "document-model";
import type { ConsistencyToken } from "../shared/types.js";

export type IndexQueryOptions<H extends IndexHandle> = IndexOptions<H> & {
  readonly consistencyToken?: ConsistencyToken;
};
export type IndexQueryArgs<H extends IndexHandle> =
  Record<never, never> extends IndexQueryOptions<H>
    ? [options?: IndexQueryOptions<H>]
    : [options: IndexQueryOptions<H>];

export interface IndexPage<Hit extends IndexHit = IndexHit> {
  readonly results: readonly Hit[];
  readonly coverage: "eventual" | "complete";
  readonly partial: boolean;
  readonly nextCursor?: string;
  readonly next?: () => Promise<IndexPage<Hit>>;
  readonly ranking?: {
    readonly guarantee: "exact" | "bounded";
    readonly fusion: "rrf-v1";
    readonly depths: readonly number[];
  };
}
export interface IndexReleaseEvidence {
  /** Recheck only the captured decisions. This can run more than once. */
  readonly confirm: (signal: AbortSignal) => Promise<boolean>;
  /** A synchronous, read-only guard over live revisions and expiry. */
  readonly current?: () => boolean;
}
export interface IndexReadAccess {
  readonly subject: AuthSubject;
  readonly binding: string;
  /** Changes when external session or field decisions change during a read. */
  authorizationRevision?(): string | number;
  /** Retain a check of stored permissions until a composed response is ready. */
  observeRelease?(
    confirm: IndexReleaseEvidence["confirm"],
    current?: IndexReleaseEvidence["current"],
  ): void;
  admit(handle: IndexHandle, id: IndexId): boolean | Promise<boolean>;
  /** The trusted host can request this document's complete inheritance graph during the decision. */
  authorize(
    documentId: string,
    branch: string,
    dependency: IndexDependency,
    ancestors: () => Promise<readonly string[]>,
  ): boolean | Promise<boolean>;
  audience(name: string): boolean | Promise<boolean>;
}
export type IndexSignature = IndexReadSignature;
export interface IndexCapabilities {
  readonly defaults: {
    readonly consistency: "complete" | "eventual";
    readonly failOnProjectionError: boolean;
    readonly branch: "main";
    readonly limit: number;
  };
  readonly modes: {
    readonly consistency: readonly ("complete" | "eventual")[];
    readonly snapshot: boolean;
    readonly subscribe: boolean;
    readonly kinds: readonly IndexKind[];
    readonly isolatedSelectors: boolean;
    /** Zero-based vector channel positions that accept text on this route. */
    readonly textEmbeddings?: readonly number[];
  };
  readonly limits: IndexLimits;
}
export interface IndexCatalogEntry extends IndexCapabilities {
  readonly id: IndexId;
  readonly signature: IndexSignature;
  readonly externalProcessing: readonly string[];
  readonly disclosures?: readonly IndexProviderDisclosure[];
}
export interface IndexCatalog {
  readonly kind: "powerhouse.index-catalog";
  readonly formatVersion: 1;
  readonly entries: readonly IndexCatalogEntry[];
}
export type IndexFailureProbe =
  | {
      readonly code: "PH-DM-INDEX-IDENTITY" | "PH-DM-INDEX-INPUT";
      readonly repair: "correctInput";
    }
  | {
      readonly code: "PH-DM-INDEX-SELECTOR" | "PH-DM-INDEX-EXPRESSION";
      readonly repair: "reviewProjection";
    }
  | { readonly code: "PH-DM-INDEX-LIMIT"; readonly repair: "checkLimits" };
export interface IndexExplanation extends IndexCapabilities {
  readonly kind: "powerhouse.index-explanation";
  readonly formatVersion: 1;
  readonly binding: "matched";
  readonly order: readonly IndexKeyField[];
  readonly steps: readonly string[];
  readonly failure?: IndexFailureProbe | null;
}
export interface IndexProbe {
  readonly documentId: string;
  readonly arm?: number;
}
export interface IndexSubscriptionHandlers {
  invalidate(): void;
  error(error: IndexError): void;
}
export interface IndexSubscription<Hit extends IndexHit> {
  readonly page: IndexPage<Hit>;
  unsubscribe(this: void): void;
}
export interface IModelIndexClient {
  queryIndex<H extends IndexHandle>(
    handle: H,
    ...args: IndexQueryArgs<NoInfer<H>>
  ): Promise<IndexPage<IndexHitOf<H>>>;
  inspectIndexes(): Promise<IndexCatalog>;
  explainIndex<H extends IndexHandle>(
    handle: H,
    options: IndexQueryOptions<NoInfer<H>>,
    probe?: IndexProbe,
  ): Promise<IndexExplanation>;
  subscribeIndex<H extends IndexHandle>(
    handle: H,
    options: IndexQueryOptions<NoInfer<H>>,
    handlers: IndexSubscriptionHandlers,
  ): Promise<IndexSubscription<IndexHitOf<H>>>;
}
export function supportsModelIndexes<T>(
  client: T,
): client is T & IModelIndexClient {
  return Boolean(
    client &&
    typeof client === "object" &&
    "queryIndex" in client &&
    typeof client.queryIndex === "function" &&
    "inspectIndexes" in client &&
    typeof client.inspectIndexes === "function" &&
    "explainIndex" in client &&
    typeof client.explainIndex === "function" &&
    "subscribeIndex" in client &&
    typeof client.subscribeIndex === "function",
  );
}
