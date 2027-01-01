import type {
  Operation,
  OperationWithContext,
  PHDocument,
} from "@powerhousedao/shared/document-model";
import type { IReadModel } from "../read-models/interfaces.js";
import type {
  ConsistencyToken,
  PagedResults,
  PagingOptions,
} from "../shared/types.js";
import type {
  ChannelErrorSource,
  SyncOperationErrorType,
} from "../sync/types.js";
import type { RemoteCursor, RemoteRecord } from "../sync/types.js";

export type { PagedResults, PagingOptions } from "../shared/types.js";

/**
 * Thrown when an operation with the same identity already exists in the store.
 */
export class DuplicateOperationError extends Error {
  constructor(description: string) {
    super(`Duplicate operation: ${description}`);
    this.name = "DuplicateOperationError";
  }
}

/**
 * Thrown when a concurrent write conflict is detected during an atomic apply.
 */
export class OptimisticLockError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "OptimisticLockError";
  }
}

/**
 * Thrown when the caller-provided revision does not match the current
 * stored revision, indicating a stale read.
 */
export class RevisionMismatchError extends Error {
  constructor(expected: number, actual: number) {
    super(`Revision mismatch: expected ${expected}, got ${actual}`);
    this.name = "RevisionMismatchError";
  }
}

/**
 * A create based on an empty stream that already has operations: the id is
 * taken, and no retry can resolve it. Matched by `name`, all the RPC boundary keeps.
 */
export class DocumentAlreadyExistsError extends Error {
  public readonly documentId: string;

  constructor(documentId: string, scope: string, headRevision: number) {
    super(
      `Document ${documentId} already exists: create requested revision 0 but the "${scope}" stream is at revision ${headRevision}`,
    );
    this.name = "DocumentAlreadyExistsError";
    this.documentId = documentId;
  }

  static override isError(error: unknown): error is DocumentAlreadyExistsError {
    return Error.isError(error) && error.name === "DocumentAlreadyExistsError";
  }
}

/**
 * One read-set stream and the highest operation index observed on it, or -1
 * if it was observed empty.
 */
export type AppendConditionStream = {
  documentId: string;
  scope: string;
  branch: string;
  revision: number;
};

/**
 * A read-set enforced by {@link IOperationStore.apply}: the append fails if
 * any stream has operations past its recorded revision.
 */
export type AppendCondition = {
  streams: AppendConditionStream[];
};

/** Error history keeps messages, not classes, so failures match by prefix. */
export const APPEND_CONDITION_FAILED_PREFIX = "Append condition failed: ";

/**
 * A read-set stream grew before the append committed. A concurrency
 * conflict, not a fault: the caller retries against the new stream heads.
 */
export class AppendConditionFailedError extends Error {
  constructor(readonly condition: AppendCondition) {
    const streams = condition.streams
      .map((s) => `${s.documentId}:${s.scope}:${s.branch}@${s.revision}`)
      .join(", ");
    super(
      `${APPEND_CONDITION_FAILED_PREFIX}a read-set stream advanced [${streams}]`,
    );
    this.name = "AppendConditionFailedError";
  }

  static override isError(error: unknown): error is AppendConditionFailedError {
    return Error.isError(error) && error.name === "AppendConditionFailedError";
  }

  /** True when a recorded error message is an append-condition failure. */
  static isFailureMessage(message: string): boolean {
    return message.startsWith(APPEND_CONDITION_FAILED_PREFIX);
  }
}

/**
 * A write transaction passed to {@link IOperationStore.apply}. Accumulates
 * operations that are committed atomically when the callback returns.
 */
export interface AtomicTxn {
  /** Stages one or more operations to be written as part of this transaction. */
  addOperations(...operations: Operation[]): void;
}

/**
 * Per-scope revision map for a document, used to reconstruct the header
 * revision field and lastModified timestamp.
 */
export type DocumentRevisions = {
  /** Map of scope to operation index for that scope */
  revision: Record<string, number>;

  /** The largest operation timestamp in the document, across every scope. */
  latestTimestamp: string;
};

/**
 * Append-only store for document operations. Operations are partitioned by
 * (documentId, scope, branch) and ordered by a monotonic revision index.
 */
export interface IOperationStore {
  /**
   * Atomically appends operations for a single document/scope/branch.
   * The provided revision must match the current head; otherwise a
   * {@link RevisionMismatchError} is thrown.
   *
   * Returns the stored {@link Operation} rows for the operations that were
   * appended. On an idempotent replay — detected when a
   * {@link RevisionMismatchError} or {@link DuplicateOperationError} occurs and
   * a stored row at the same `(documentId, scope, branch, index)` already has
   * a matching `opId`, `index`, and `skip` — the previously-stored rows are
   * returned instead of throwing. If no matching stored row is found, the
   * original error is propagated unchanged.
   *
   * With an {@link AppendCondition}, the append additionally fails with
   * {@link AppendConditionFailedError} — writing nothing — if any read-set
   * stream has operations past its recorded revision. The written and
   * read-set streams are advisory-locked in sorted key order, so concurrent
   * conditional appends on overlapping streams serialize.
   *
   * @param documentId - The document id
   * @param documentType - The document type identifier
   * @param scope - The operation scope (e.g. "global", "local")
   * @param branch - The branch name
   * @param revision - Expected current revision (optimistic lock)
   * @param fn - Callback that stages operations via {@link AtomicTxn}
   * @param signal - Optional abort signal to cancel the request
   * @param condition - Optional read-set to enforce at write time
   * @returns The stored operations; empty array when no operations were staged
   */
  apply(
    documentId: string,
    documentType: string,
    scope: string,
    branch: string,
    revision: number,
    fn: (txn: AtomicTxn) => void | Promise<void>,
    signal?: AbortSignal,
    condition?: AppendCondition,
  ): Promise<Operation[]>;

  /**
   * Returns operations for a document/scope/branch whose index is greater
   * than the given revision.
   *
   * `paging.cursor` is opaque to callers: treat it only as the value
   * returned in `nextCursor` from a previous page, never construct or
   * interpret it directly. An implementation must never emit a `nextCursor`
   * equal to the start-of-stream sentinel ("0"), since a caller that walks
   * `nextCursor` to exhaustion would read that as "start over" and loop
   * forever. The reference encoding (used by the Kysely and Hypercore
   * stores) is the index to resume from, i.e. the last returned row's index
   * plus one, so a page that happens to end at index 0 still produces a
   * cursor distinguishable from the start sentinel.
   *
   * @param documentId - The document id
   * @param scope - The operation scope
   * @param branch - The branch name
   * @param revision - Return operations after this revision index
   * @param filter - Optional filters (action types, timestamp range)
   * @param paging - Optional paging options for cursor-based pagination
   * @param signal - Optional abort signal to cancel the request
   */
  getSince(
    documentId: string,
    scope: string,
    branch: string,
    revision: number,
    filter?: OperationFilter,
    paging?: PagingOptions,
    signal?: AbortSignal,
  ): Promise<PagedResults<Operation>>;

  /**
   * Returns operations across all documents whose auto-increment store id
   * is greater than the given id. Used by read models and sync to catch up
   * on operations they may have missed.
   *
   * @param id - Return operations with store id greater than this value
   * @param paging - Optional paging options for cursor-based pagination
   * @param signal - Optional abort signal to cancel the request
   */
  getSinceId(
    id: number,
    paging?: PagingOptions,
    signal?: AbortSignal,
  ): Promise<PagedResults<OperationWithContext>>;

  /**
   * Gets operations that may conflict with incoming operations during a load.
   *
   * `paging.cursor` is opaque to callers: treat it only as the value
   * returned in `nextCursor` from a previous page, never construct or
   * interpret it directly. An implementation must never emit a `nextCursor`
   * equal to the start-of-stream sentinel ("0"), since a caller that walks
   * `nextCursor` to exhaustion would read that as "start over" and loop
   * forever. The reference encoding (used by the Kysely and Hypercore
   * stores) is the index to resume from, i.e. the last returned row's index
   * plus one, so a page that happens to end at index 0 still produces a
   * cursor distinguishable from the start sentinel.
   *
   * @param documentId - The document id
   * @param scope - The scope to query
   * @param branch - The branch name
   * @param minTimestamp - Minimum timestamp (inclusive) as ISO string
   * @param paging - Optional paging options for cursor-based pagination
   * @param signal - Optional abort signal to cancel the request
   * @returns Paged results of operations that may conflict
   */
  getConflicting(
    documentId: string,
    scope: string,
    branch: string,
    minTimestamp: string,
    paging?: PagingOptions,
    signal?: AbortSignal,
  ): Promise<PagedResults<Operation>>;

  /**
   * Gets the latest operation index for each scope of a document, along with
   * the latest timestamp across all scopes. This is used to efficiently reconstruct
   * the revision map and lastModified timestamp for document headers.
   *
   * @param documentId - The document id
   * @param branch - The branch name
   * @param signal - Optional abort signal to cancel the request
   * @returns Object containing revision map and latest timestamp
   */
  getRevisions(
    documentId: string,
    branch: string,
    signal?: AbortSignal,
  ): Promise<DocumentRevisions>;

  /** Same result as getRevisions for each distinct id, including empty histories. */
  getRevisionsMany?(
    documentIds: readonly string[],
    branch: string,
    signal?: AbortSignal,
  ): Promise<ReadonlyMap<string, DocumentRevisions>>;

  /**
   * The largest operation timestamp in one stream, or undefined when it is empty.
   * Distinct from {@link DocumentRevisions.latestTimestamp}, which maxes over
   * every scope.
   *
   * Must be a real maximum, not the last-indexed operation's timestamp: a
   * re-evaluation pass re-appends at a fresh index while keeping the original
   * timestamp, so a later timestamp can sit behind the last row.
   */
  getStreamLatestTimestamp(
    documentId: string,
    scope: string,
    branch: string,
    signal?: AbortSignal,
  ): Promise<string | undefined>;

  /**
   * The subset of `opIds` stored anywhere in one stream, retracted rows
   * included.
   */
  findOperationIds(
    documentId: string,
    scope: string,
    branch: string,
    opIds: string[],
    signal?: AbortSignal,
  ): Promise<Set<string>>;

  /**
   * The ids among `actionIds` that some stored action in the stream references
   * (`actionReferences`), rewound rows included. Optional: without it the
   * reactor scans the stream, so an implementation should index the references.
   */
  findReferencing?(
    documentId: string,
    scope: string,
    branch: string,
    actionIds: string[],
    signal?: AbortSignal,
  ): Promise<Set<string>>;

  /** The latest row of each of `opIds` stored in one stream. */
  getOperationsByIds(
    documentId: string,
    scope: string,
    branch: string,
    opIds: string[],
    signal?: AbortSignal,
  ): Promise<Operation[]>;
}

/**
 * Stores periodic document snapshots (keyframes) so that document state
 * can be reconstructed without replaying the full operation history.
 */
export interface IKeyframeStore {
  /**
   * Stores a document snapshot at a specific revision.
   *
   * @param documentId - The document id
   * @param scope - The operation scope
   * @param branch - The branch name
   * @param revision - The operation index this snapshot corresponds to
   * @param document - The full document state to persist
   * @param signal - Optional abort signal to cancel the request
   */
  putKeyframe(
    documentId: string,
    scope: string,
    branch: string,
    revision: number,
    document: PHDocument,
    signal?: AbortSignal,
  ): Promise<void>;

  /**
   * Stores a snapshot and, in the same statement, deletes the stream's oldest
   * keyframes beyond the newest `keep`, counting the one stored. Only rows
   * below `revision` go, so a late write never removes a newer keyframe.
   *
   * @param documentId - The document id
   * @param scope - The operation scope
   * @param branch - The branch name
   * @param revision - The operation index this snapshot corresponds to
   * @param document - The full document state to persist
   * @param keep - Keyframes to keep in this stream, at least 1
   * @param signal - Optional abort signal to cancel the request
   */
  putKeyframeAndPrune(
    documentId: string,
    scope: string,
    branch: string,
    revision: number,
    document: PHDocument,
    keep: number,
    signal?: AbortSignal,
  ): Promise<void>;

  /**
   * Finds the keyframe closest to (but not exceeding) the target revision.
   * Returns undefined if no keyframe exists for this document/scope/branch.
   *
   * @param documentId - The document id
   * @param scope - The operation scope
   * @param branch - The branch name
   * @param targetRevision - The desired revision upper bound
   * @param signal - Optional abort signal to cancel the request
   */
  findNearestKeyframe(
    documentId: string,
    scope: string,
    branch: string,
    targetRevision: number,
    signal?: AbortSignal,
  ): Promise<{ revision: number; document: PHDocument } | undefined>;

  /**
   * Lists all keyframes for a document, optionally filtered by scope and branch.
   *
   * @param documentId - The document id
   * @param scope - Optional scope filter
   * @param branch - Optional branch filter
   * @param signal - Optional abort signal to cancel the request
   */
  listKeyframes(
    documentId: string,
    scope?: string,
    branch?: string,
    signal?: AbortSignal,
  ): Promise<
    Array<{
      scope: string;
      branch: string;
      revision: number;
      document: PHDocument;
    }>
  >;

  /**
   * Deletes keyframes for a document. Optionally scoped to a specific
   * scope and/or branch.
   *
   * @param documentId - The document id
   * @param scope - Optional scope filter; omit to delete across all scopes
   * @param branch - Optional branch filter; omit to delete across all branches
   * @param signal - Optional abort signal to cancel the request
   * @returns The number of keyframes deleted
   */
  deleteKeyframes(
    documentId: string,
    scope?: string,
    branch?: string,
    signal?: AbortSignal,
  ): Promise<number>;
}

/**
 * A document's identity on one branch, as the write side records it.
 */
export type WriteIdentityRecord = {
  documentId: string;
  branch: string;
  /** The slug the document resolves by; null when it has none or is deleted. */
  slug: string | null;
  documentType: string;
  isDeleted: boolean;
  createdAtUtcIso: string;
  updatedAtUtcIso: string;
};

/**
 * The identity an execution writes for a document on one branch. A non-null
 * slug moves to this document from any other document on the branch.
 */
export type WriteIdentityUpsert = {
  documentId: string;
  branch: string;
  slug: string | null;
  documentType: string;
  isDeleted: boolean;
  /** Leaves the slug of an existing row as it is. */
  keepSlug?: boolean;
};

/**
 * The write side's document identity: which document an id or slug names on a
 * branch, and its document type. Written in the execution transaction, so a
 * mutation can resolve its target and run its pre-checks without the document
 * view.
 */
export interface IWriteIdentityStore {
  /** Inserts or replaces the identity of each row's document and branch, in order. */
  upsert(rows: WriteIdentityUpsert[]): Promise<void>;

  /**
   * Resolves an id or slug on a branch, id first. A deleted document matches
   * by id only, with `isDeleted` set. Throws when the identifier is the id of
   * one document and the slug of another; undefined when nothing matches.
   */
  resolve(
    identifier: string,
    branch: string,
  ): Promise<WriteIdentityRecord | undefined>;

  /** The identity of a document on a branch, or undefined when unknown. */
  describe(
    documentId: string,
    branch: string,
  ): Promise<WriteIdentityRecord | undefined>;

  /** Removes the document's identity on every branch. */
  delete(documentId: string): Promise<void>;
}

/**
 * Filters applied when reading document state from {@link IDocumentView}.
 */
export interface ViewFilter {
  /** Branch to read from. Defaults to the main branch when omitted. */
  branch?: string;
  /** Scopes to include. When omitted, all scopes are included. */
  scopes?: string[];
  /** Exclude operations originating from this remote name. */
  excludeSourceRemote?: string;
  /** Bounds find: ordinals and collection joins at or below this only. */
  throughOrdinal?: number;
}

/**
 * Criteria for searching documents in storage-backed read models.
 * All provided fields are combined with AND logic.
 */
export interface SearchFilter {
  /** Filter by document type identifier. */
  documentType?: string;
  /** Filter by parent document id. */
  parentId?: string;
  /** Filter by arbitrary key-value identifiers stored on the document. */
  identifiers?: Record<string, any>;
  /** When true, include soft-deleted documents in results. */
  includeDeleted?: boolean;
}

/**
 * Filter options for querying operations. When multiple filters are provided,
 * they are combined with AND logic.
 */
export interface OperationFilter {
  /** Filter by action types (OR logic within array) */
  actionTypes?: string[];
  /** Filter operations with timestamp >= this value (ISO string) */
  timestampFrom?: string;
  /** Filter operations with timestamp <= this value (ISO string) */
  timestampTo?: string;
  /** Filter operations with index >= this value */
  sinceRevision?: number;
}

/**
 * Which sense of "exists" a caller of {@link IDocumentView.exists} means.
 */
export enum DocumentExistence {
  /**
   * A document that is present and not deleted. This is the question a read
   * asks: a deleted document is not readable, so it does not exist.
   */
  LiveOnly = "LiveOnly",
  /**
   * Whether the id is taken, deleted or not. This is the question a write
   * asks: a deleted document keeps its operation stream, so its id can never
   * be reused, and answering from snapshots alone would say otherwise whenever
   * a snapshot row is missing while the stream is intact.
   */
  IncludingDeleted = "IncludingDeleted",
}

/**
 * Materialised read model that maintains document snapshots. Snapshots are
 * updated by indexing operations (which must include `resultingState`) and
 * queried with optional consistency tokens for read-after-write guarantees.
 */
export interface IDocumentView extends IReadModel {
  /**
   * Initializes the view.
   */
  init(): Promise<void>;

  /**
   * Indexes a list of operations.
   *
   * @param items - Operations with context. Context MUST include ephemeral
   *                `resultingState` for optimization. IDocumentView never rebuilds
   *                documents from operations - it always requires resultingState.
   */
  indexOperations(items: OperationWithContext[]): Promise<void>;

  /**
   * Blocks until the view has processed the coordinates referenced by the
   * provided consistency token.
   *
   * @param token - Consistency token derived from the originating job
   * @param timeoutMs - Optional timeout window in milliseconds
   * @param signal - Optional abort signal to cancel the wait
   */
  waitForConsistency(
    token: ConsistencyToken,
    timeoutMs?: number,
    signal?: AbortSignal,
  ): Promise<void>;

  /**
   * Returns true if and only if the documents exist, in the sense the caller
   * asks for.
   *
   * {@link DocumentExistence.IncludingDeleted} is answered from the operation
   * streams rather than from snapshots, so it stays correct when a snapshot
   * row is missing for a document whose stream is intact.
   *
   * @param documentIds - The list of document ids to check.
   * @param existence - Whether a deleted document counts as existing.
   * @param consistencyToken - Optional token for read-after-write consistency
   * @param signal - Optional abort signal to cancel the request
   */
  exists(
    documentIds: string[],
    existence: DocumentExistence,
    consistencyToken?: ConsistencyToken,
    signal?: AbortSignal,
  ): Promise<boolean[]>;

  /**
   * Returns the document with the given id.
   *
   * @param documentId - The id of the document to get.
   * @param view - Optional filter containing branch and scopes information
   * @param consistencyToken - Optional token for read-after-write consistency
   * @param signal - Optional abort signal to cancel the request
   * @throws {DocumentNotFoundError} If the view does not hold the document
   */
  get<TDocument extends PHDocument>(
    documentId: string,
    view?: ViewFilter,
    consistencyToken?: ConsistencyToken,
    signal?: AbortSignal,
  ): Promise<TDocument>;

  /**
   * Returns the document with the given id as {@link get} does, except that a
   * deleted document reads as its deletion left it, with
   * `state.document.isDeleted` set, on every host: what `get` serves on a host
   * whose deleted documents read `StateAtDeletion`. A read pinned to a write
   * reads through this, so a later delete does not withdraw what the write
   * left readable.
   *
   * @param documentId - The id of the document to get.
   * @param view - Optional filter containing branch and scopes information
   * @param consistencyToken - Optional token for read-after-write consistency
   * @param signal - Optional abort signal to cancel the request
   * @throws {DocumentNotFoundError} If the view holds no row for the document:
   *   never written, or purged
   */
  getIncludingDeleted<TDocument extends PHDocument>(
    documentId: string,
    view?: ViewFilter,
    consistencyToken?: ConsistencyToken,
    signal?: AbortSignal,
  ): Promise<TDocument>;

  /**
   * Returns the documents with the given ids.
   *
   * @param documentIds - The list of document ids to get.
   * @param view - Optional filter containing branch and scopes information
   * @param consistencyToken - Optional token for read-after-write consistency
   * @param signal - Optional abort signal to cancel the request
   */
  getMany<TDocument extends PHDocument>(
    documentIds: string[],
    view?: ViewFilter,
    consistencyToken?: ConsistencyToken,
    signal?: AbortSignal,
  ): Promise<TDocument[]>;

  /**
   * Returns the document with the given identifier (either id or slug).
   * Throws an error if the identifier matches both an id and a slug that refer to different documents.
   *
   * @param identifier - The id or slug of the document to get.
   * @param view - Optional filter containing branch and scopes information
   * @param consistencyToken - Optional token for read-after-write consistency
   * @param signal - Optional abort signal to cancel the request
   * @throws {DocumentNotFoundError} If neither an id nor a slug matches
   * @throws {Error} If identifier matches both an ID and slug referring to different documents
   */
  getByIdOrSlug<TDocument extends PHDocument>(
    identifier: string,
    view?: ViewFilter,
    consistencyToken?: ConsistencyToken,
    signal?: AbortSignal,
  ): Promise<TDocument>;

  /**
   * Finds documents by their document type.
   *
   * @param type - The document type to search for
   * @param view - Optional filter containing branch and scopes information
   * @param paging - Optional paging options for cursor-based pagination
   * @param consistencyToken - Optional token for read-after-write consistency
   * @param signal - Optional abort signal to cancel the request
   */
  findByType(
    type: string,
    view?: ViewFilter,
    paging?: PagingOptions,
    consistencyToken?: ConsistencyToken,
    signal?: AbortSignal,
  ): Promise<PagedResults<PHDocument>>;

  /**
   * Resolves a slug to a document ID.
   *
   * @param slug - The slug to resolve
   * @param view - Optional filter containing branch and scopes information
   * @param consistencyToken - Optional token for read-after-write consistency
   * @param signal - Optional abort signal to cancel the request
   * @returns The document ID or undefined if the slug doesn't exist
   */
  resolveSlug(
    slug: string,
    view?: ViewFilter,
    consistencyToken?: ConsistencyToken,
    signal?: AbortSignal,
  ): Promise<string | undefined>;

  /**
   * Resolves a list of slugs to document IDs.
   *
   * @param slugs - The list of slugs to resolve.
   * @param view - Optional filter containing branch and scopes information
   * @param consistencyToken - Optional token for read-after-write consistency
   * @param signal - Optional abort signal to cancel the request
   * @returns The list of document IDs
   */
  resolveSlugs(
    slugs: string[],
    view?: ViewFilter,
    consistencyToken?: ConsistencyToken,
    signal?: AbortSignal,
  ): Promise<string[]>;

  /**
   * Resolves an identifier (either id or slug) to a document ID.
   * This is a lightweight alternative to getByIdOrSlug that returns just the ID
   * without fetching the full document.
   *
   * @param identifier - The id or slug to resolve
   * @param view - Optional filter containing branch and scopes information
   * @param consistencyToken - Optional token for read-after-write consistency
   * @param signal - Optional abort signal to cancel the request
   * @returns The document ID
   * @throws {DocumentNotFoundError} If neither an id nor a slug matches
   * @throws {Error} If identifier matches both an ID and slug referring to different documents
   */
  resolveIdOrSlug(
    identifier: string,
    view?: ViewFilter,
    consistencyToken?: ConsistencyToken,
    signal?: AbortSignal,
  ): Promise<string>;
}

/**
 * A directed relationship between two documents in the document graph.
 */
export type DocumentRelationship = {
  sourceId: string;
  targetId: string;
  relationshipType: string;
  metadata?: Record<string, unknown>;
  createdAt: Date;
  updatedAt: Date;
};

/**
 * A lightweight directed edge in a {@link IDocumentGraph}.
 */
export type DocumentGraphEdge = {
  from: string;
  to: string;
  type: string;
};

/**
 * A subgraph of the document relationship graph, returned by traversal
 * queries such as {@link IDocumentIndexer.findAncestors}.
 */
export interface IDocumentGraph {
  nodes: string[];
  edges: DocumentGraphEdge[];
}

/**
 * Read model that maintains a directed graph of document relationships.
 * Relationships are created and removed by indexing operations containing
 * ADD_RELATIONSHIP and REMOVE_RELATIONSHIP actions.
 */
export interface IDocumentIndexer extends IReadModel {
  /**
   * Initializes the indexer and catches up on any missed operations.
   */
  init(): Promise<void>;

  /**
   * Indexes a list of operations to update the relationship graph.
   *
   * @param operations - Operations to index. Will process ADD_RELATIONSHIP and
   *                     REMOVE_RELATIONSHIP operations.
   */
  indexOperations(operations: OperationWithContext[]): Promise<void>;

  /**
   * Blocks until the indexer has processed the coordinates referenced by the
   * provided consistency token.
   *
   * @param token - Consistency token derived from the originating job
   * @param timeoutMs - Optional timeout window in milliseconds
   * @param signal - Optional abort signal to cancel the wait
   */
  waitForConsistency(
    token: ConsistencyToken,
    timeoutMs?: number,
    signal?: AbortSignal,
  ): Promise<void>;

  /**
   * Returns outgoing relationships from a document.
   *
   * @param documentId - The source document id
   * @param types - Optional filter by relationship types
   * @param consistencyToken - Optional token for read-after-write consistency
   * @param signal - Optional abort signal to cancel the request
   */
  getOutgoing(
    documentId: string,
    types?: string[],
    paging?: PagingOptions,
    consistencyToken?: ConsistencyToken,
    signal?: AbortSignal,
  ): Promise<PagedResults<DocumentRelationship>>;

  /**
   * Returns incoming relationships to a document.
   *
   * @param documentId - The target document id
   * @param types - Optional filter by relationship types
   * @param consistencyToken - Optional token for read-after-write consistency
   * @param signal - Optional abort signal to cancel the request
   */
  getIncoming(
    documentId: string,
    types?: string[],
    paging?: PagingOptions,
    consistencyToken?: ConsistencyToken,
    signal?: AbortSignal,
  ): Promise<PagedResults<DocumentRelationship>>;

  /**
   * Checks if a relationship exists between two documents.
   *
   * @param sourceId - The source document id
   * @param targetId - The target document id
   * @param types - Optional filter by relationship types
   * @param consistencyToken - Optional token for read-after-write consistency
   * @param signal - Optional abort signal to cancel the request
   */
  hasRelationship(
    sourceId: string,
    targetId: string,
    types?: string[],
    consistencyToken?: ConsistencyToken,
    signal?: AbortSignal,
  ): Promise<boolean>;

  /**
   * Returns all undirected relationships between two documents.
   *
   * @param a - The ID of the first document
   * @param b - The ID of the second document
   * @param types - Optional filter by relationship types
   * @param consistencyToken - Optional token for read-after-write consistency
   * @param signal - Optional abort signal to cancel the request
   */
  getUndirectedRelationships(
    a: string,
    b: string,
    types?: string[],
    paging?: PagingOptions,
    consistencyToken?: ConsistencyToken,
    signal?: AbortSignal,
  ): Promise<PagedResults<DocumentRelationship>>;

  /**
   * Returns all directed relationships between two documents.
   *
   * @param sourceId - The source document id
   * @param targetId - The target document id
   * @param types - Optional filter by relationship types
   * @param consistencyToken - Optional token for read-after-write consistency
   * @param signal - Optional abort signal to cancel the request
   */
  getDirectedRelationships(
    sourceId: string,
    targetId: string,
    types?: string[],
    paging?: PagingOptions,
    consistencyToken?: ConsistencyToken,
    signal?: AbortSignal,
  ): Promise<PagedResults<DocumentRelationship>>;

  /**
   * Finds a path from source to target following directed edges.
   *
   * @param sourceId - The source document id
   * @param targetId - The target document id
   * @param types - Optional filter by relationship types
   * @param consistencyToken - Optional token for read-after-write consistency
   * @param signal - Optional abort signal to cancel the request
   * @returns Array of document ids representing the path, or null if no path exists
   */
  findPath(
    sourceId: string,
    targetId: string,
    types?: string[],
    consistencyToken?: ConsistencyToken,
    signal?: AbortSignal,
  ): Promise<string[] | null>;

  /**
   * Returns all ancestors of a document in the relationship graph.
   *
   * @param documentId - The document id
   * @param types - Optional filter by relationship types
   * @param consistencyToken - Optional token for read-after-write consistency
   * @param signal - Optional abort signal to cancel the request
   */
  findAncestors(
    documentId: string,
    types?: string[],
    consistencyToken?: ConsistencyToken,
    signal?: AbortSignal,
  ): Promise<IDocumentGraph>;

  /**
   * Returns children of the given parents that have no parents outside
   * the given set. Used by cascade delete to find documents that would
   * be orphaned if all the given parents were deleted.
   *
   * @param parentIds - The set of parent document ids (the deletion set)
   * @param types - Optional filter by relationship types
   * @param signal - Optional abort signal to cancel the request
   */
  getOrphanedChildren(
    parentIds: string[],
    types?: string[],
    signal?: AbortSignal,
  ): Promise<string[]>;

  /**
   * Returns all relationship types currently in the system.
   *
   * @param consistencyToken - Optional token for read-after-write consistency
   * @param signal - Optional abort signal to cancel the request
   */
  getRelationshipTypes(
    consistencyToken?: ConsistencyToken,
    signal?: AbortSignal,
  ): Promise<string[]>;
}

/** A hold as stored; the peer's supported set is read from its manifest. */
export type SyncHoldRecord = {
  remoteName: string;
  documentId: string;
  branch: string;
  protocol: string;
  version: number;
  heldAtUtcMs: number;
};

/** Documents held back from a remote until its peer can run them. */
export interface ISyncHoldStorage {
  list(filter?: {
    remoteName?: string;
    documentId?: string;
  }): Promise<SyncHoldRecord[]>;
  /** Throws DocumentPurgedError for a purged id, except for its marker's hold. */
  upsert(hold: SyncHoldRecord): Promise<void>;
  remove(remoteName: string, documentId: string, branch: string): Promise<void>;
  removeRemote(remoteName: string): Promise<void>;
}

/** A purge marker received from a remote, kept until its outcome. */
export type ReceivedMarkerRecord = {
  remoteName: string;
  /** The marker operation's id. */
  markerId: string;
  documentId: string;
  branch: string;
  operation: OperationWithContext;
  receivedAtUtcMs: number;
};

/** Received markers that survive a restart, so the inbox ack stays below them. */
export interface ISyncReceivedMarkerStorage {
  list(remoteName: string): Promise<ReceivedMarkerRecord[]>;
  upsert(record: ReceivedMarkerRecord): Promise<void>;
  remove(remoteName: string, markerId: string): Promise<void>;
  removeRemote(remoteName: string): Promise<void>;
}

/** A remote's refusal of a purge marker; no message, which may name a signer. */
export type PurgeRefusalRecord = {
  remoteName: string;
  documentId: string;
  branch: string;
  refusedAtUtcMs: number;
};

/** Marker refusals, kept after the remote goes so the erasure can report them. */
export interface ISyncPurgeRefusalStorage {
  list(documentId: string): Promise<PurgeRefusalRecord[]>;
  /** One statement; the first time per remote, document and branch is kept. */
  record(refusals: readonly PurgeRefusalRecord[]): Promise<void>;
}

/**
 * Persistent storage for sync remote configurations. Each remote represents
 * a connection to an external system that operations can be synced with.
 */
export interface ISyncRemoteStorage {
  /**
   * Lists all remotes.
   *
   * @param signal - Optional abort signal to cancel the request
   * @returns The remotes
   */
  list(signal?: AbortSignal): Promise<RemoteRecord[]>;

  /**
   * Gets a remote by name.
   *
   * @param name - The name of the remote
   * @param signal - Optional abort signal to cancel the request
   * @returns The remote
   */
  get(name: string, signal?: AbortSignal): Promise<RemoteRecord>;

  /**
   * Upserts a remote.
   *
   * @param remote - The remote to upsert
   * @param signal - Optional abort signal to cancel the request
   * @returns The remote
   */
  upsert(remote: RemoteRecord, signal?: AbortSignal): Promise<void>;

  /**
   * Removes a remote by name.
   *
   * @param name - The name of the remote
   * @param signal - Optional abort signal to cancel the request
   * @returns The remote
   */
  remove(name: string, signal?: AbortSignal): Promise<void>;
}

/**
 * Persistent storage for sync cursors that track inbox/outbox progress
 * per remote. Cursors allow sync to resume from where it left off.
 */
export interface ISyncCursorStorage {
  /**
   * Lists all cursors for a remote.
   *
   * @param remoteName - The name of the remote
   * @param signal - Optional abort signal to cancel the request
   * @returns The cursors
   */
  list(remoteName: string, signal?: AbortSignal): Promise<RemoteCursor[]>;

  /**
   * Gets a cursor for a remote.
   *
   * @param remoteName - The name of the remote
   * @param cursorType - The type of cursor ("inbox" or "outbox")
   * @param signal - Optional abort signal to cancel the request
   * @returns The cursor
   */
  get(
    remoteName: string,
    cursorType: "inbox" | "outbox",
    signal?: AbortSignal,
  ): Promise<RemoteCursor>;

  /**
   * Upserts a cursor.
   *
   * @param cursor - The cursor to upsert
   * @param signal - Optional abort signal to cancel the request
   * @returns The cursor
   */
  upsert(cursor: RemoteCursor, signal?: AbortSignal): Promise<void>;

  /**
   * Removes a cursor for a remote.
   *
   * @param remoteName - The name of the remote
   * @param signal - Optional abort signal to cancel the request
   * @returns The cursor
   */
  remove(remoteName: string, signal?: AbortSignal): Promise<void>;
}

/**
 * Serializable snapshot of a permanently failed SyncOperation.
 */
export type DeadLetterRecord = {
  id: string;
  jobId: string;
  jobDependencies: string[];
  remoteName: string;
  documentId: string;
  scopes: string[];
  branch: string;
  operations: OperationWithContext[];
  errorSource: ChannelErrorSource;
  errorMessage: string;
  /** Why it failed, in the closed set sync classifies failures into. */
  errorType: SyncOperationErrorType;
};

/**
 * Persists dead-lettered sync operations so they survive reactor restarts.
 */
export interface ISyncDeadLetterStorage {
  /**
   * Lists dead letters for a remote, ordered by ordinal DESC (newest first).
   *
   * @param remoteName - The name of the remote
   * @param paging - Optional paging options (cursor + limit)
   * @param signal - Optional abort signal to cancel the request
   * @returns Paged dead letter records
   */
  list(
    remoteName: string,
    paging?: PagingOptions,
    signal?: AbortSignal,
  ): Promise<PagedResults<DeadLetterRecord>>;

  /**
   * Adds a dead letter. A duplicate id keeps its row but takes the new
   * error source, message and type. Throws
   * DocumentPurgedError, persisting nothing, when the document is purged.
   *
   * @param deadLetter - The dead letter record to persist
   * @param signal - Optional abort signal to cancel the request
   */
  add(deadLetter: DeadLetterRecord, signal?: AbortSignal): Promise<void>;

  /**
   * Removes a single dead letter by id.
   *
   * @param id - The dead letter id
   * @param signal - Optional abort signal to cancel the request
   */
  remove(id: string, signal?: AbortSignal): Promise<void>;

  /**
   * Removes all dead letters for a remote.
   *
   * @param remoteName - The name of the remote
   * @param signal - Optional abort signal to cancel the request
   */
  removeByRemote(remoteName: string, signal?: AbortSignal): Promise<void>;

  /**
   * Returns distinct document IDs that have any dead letter record across all remotes.
   * Used to populate the quarantine set on startup.
   *
   * @param signal - Optional abort signal to cancel the request
   * @param exceptIds - Dead letter ids to leave out of the judgement
   */
  listQuarantinedDocumentIds(
    signal?: AbortSignal,
    exceptIds?: readonly string[],
  ): Promise<string[]>;
}
