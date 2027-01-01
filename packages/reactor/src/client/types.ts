import type { IModelIndexClient } from "../indexes/types.js";
import type {
  UndoRedoAvailability,
  UndoRedoTargets,
} from "@powerhousedao/shared/document-model";
import type {
  DocumentDriveDocument,
  DriveInput,
  FolderNode,
  Node,
} from "@powerhousedao/shared/document-drive";
import type {
  Action,
  ActionSigner,
  AuthSubject,
  CreateProtocolVersionsOptions,
  DocumentModelModule,
  Operation,
  PeerCapability,
  PeerCapabilityFlags,
  NewDocumentHeaderOptions,
  PHDocument,
  ProtocolSupport,
  ProtocolVersions,
  SignaturePolicy,
} from "@powerhousedao/shared/document-model";
import type { IPeerAgreement } from "../sync/peer-agreement.js";

/** What creation selects protocol versions from. */
export type ProtocolSelection = {
  capabilities: readonly PeerCapability[];
  flags: PeerCapabilityFlags;
  /** Absent without sync: no members, so the local preference. */
  agreement?: () => IPeerAgreement;
  collectionsOf: (documentIds: string[]) => Promise<Record<string, string[]>>;
  /** Loads a model the registry lacks, as the CREATE gate does; create writes only. */
  loadModel?: (documentType: string) => Promise<void>;
  /** What the reactor runs; undo resolves a stored base-reducer number as the reactor does. */
  protocolSupport?: ProtocolSupport;
};

import type {
  BatchExecutionRequest,
  BatchExecutionResult,
  BatchLoadRequest,
  BatchLoadResult,
} from "../core/types.js";
import type { Evaluation } from "../decision/types.js";
import type {
  ConsistencyToken,
  JobInfo,
  PagedResults,
  PagingOptions,
  PropagationMode,
  SearchFilter,
  ViewFilter,
} from "../shared/types.js";
import type {
  DocumentRelationship,
  OperationFilter,
} from "../storage/interfaces.js";

/**
 * Describes the types of document changes that can occur.
 */
export enum DocumentChangeType {
  Created = "created",
  Deleted = "deleted",
  Updated = "updated",
  ParentAdded = "parent_added",
  ParentRemoved = "parent_removed",
  ChildAdded = "child_added",
  ChildRemoved = "child_removed",
}

/**
 * Represents a change event for documents.
 */
export type DocumentChangeEvent = {
  type: DocumentChangeType;
  documents: PHDocument[];
  context?: {
    parentId?: string;
    childId?: string;
    /** On a Deleted event: a purge marker applied the deletion. */
    purged?: true;
  };
};

/**
 * Options for creating an empty document.
 */
export type CreateDocumentOptions = {
  /** Optional "id" or "slug" of parent document */
  parentIdentifier?: string;
  /** Optional version of the document model to use (defaults to latest) */
  documentModelVersion?: number;
  /** Merged over the model's defaults; `signature: 2` makes it v2-required. */
  protocolVersions?: { [protocol: string]: number };
  /** Overrides the client's creation default for this document. */
  signaturePolicy?: SignaturePolicy;
};

/** What `newDocument` builds the header and state from. */
export type NewDocumentOptions = CreateDocumentOptions &
  NewDocumentHeaderOptions;

/** Retries taken when an upgrade conflicts with concurrent edits. */
export const DEFAULT_UPGRADE_CONFLICT_RETRIES = 3;

/**
 * Options for upgrading a document.
 */
export type UpgradeDocumentOptions = {
  /**
   * How many times to retry with a fresh read when the executor rejects the
   * upgrade because the document changed after it was read. Defaults to
   * {@link DEFAULT_UPGRADE_CONFLICT_RETRIES}.
   */
  maxConflictRetries?: number;
};

export type { UndoRedoAvailability };

/** Where and what a new document is created, to select its protocolVersions. */
export type { CreateProtocolVersionsOptions } from "@powerhousedao/shared/document-model";

export type CopyNodeOptions = {
  /** Merged over each source's versions, e.g. `{ "base-reducer": 3 }` to copy to v3. */
  protocolVersions?: ProtocolVersions;
};

/** Drive reads: a drive's nodes. Grouped under `read.drives`. */
export interface IDriveReadClient {
  /**
   * Returns a single node from the drive's `state.global.nodes` array.
   */
  getNode(
    driveIdentifier: string,
    nodeId: string,
    signal?: AbortSignal,
  ): Promise<Node>;

  /**
   * Returns nodes in the drive, optionally filtered by parent folder:
   * - omit `parentFolder` (or pass `undefined`) to list every node in the drive.
   * - pass `null` to list only root-level nodes.
   * - pass a folder id to list only the direct children of that folder.
   */
  listNodes(
    driveIdentifier: string,
    parentFolder?: string | null,
    paging?: PagingOptions,
    signal?: AbortSignal,
  ): Promise<PagedResults<Node>>;
}

/** A write handle that also names the drive node the write made or changed. */
export interface NodeWriteHandle extends WriteHandle {
  readonly nodeId: string;
}

/**
 * Drive writes, grouped under `write.drives`. Each resolves once its last step
 * is accepted; a step a later step depends on (a file's document before the
 * drive names it, a document rename before the node rename) has completed by
 * then. A step that had to complete and FAILED throws the job's own error, by
 * name.
 */
export interface IDriveWriteClient {
  /** Creates a drive; the handle's document is the drive. */
  create(input: DriveInput, signal?: AbortSignal): Promise<WriteHandle>;

  /**
   * Adds a document to a drive: the document batch (create, upgrade,
   * relationship), completed, then the drive's ADD_FILE. The handle's document
   * is the new file; its stages span both batches.
   */
  addFile(
    driveIdentifier: string,
    document: PHDocument,
    parentFolder?: string,
    signal?: AbortSignal,
  ): Promise<WriteHandle>;

  /** Adds a folder node; `nodeId` is the new folder's id. */
  addFolder(
    driveIdentifier: string,
    name: string,
    parentFolder?: string,
    signal?: AbortSignal,
  ): Promise<NodeWriteHandle>;

  /**
   * Removes a node. Folder nodes cascade: descendant file documents are
   * deleted first (each completed), then the folder node. The handle is the
   * last step; its document is the drive.
   */
  removeNode(
    driveIdentifier: string,
    nodeId: string,
    signal?: AbortSignal,
  ): Promise<WriteHandle>;

  /**
   * Renames the node's document (completed and checked), then the drive's
   * node entry. The handle's document is the drive.
   */
  renameNode(
    driveIdentifier: string,
    nodeId: string,
    name: string,
    signal?: AbortSignal,
  ): Promise<NodeWriteHandle>;

  /** The handle's document is the node's document. */
  setPreferredEditorOnNode(
    nodeId: string,
    preferredEditor: string | null,
    signal?: AbortSignal,
  ): Promise<WriteHandle>;

  /** The handle's document is the drive. */
  moveNode(
    driveIdentifier: string,
    srcNodeId: string,
    targetParentFolderId: string | undefined,
    signal?: AbortSignal,
  ): Promise<WriteHandle>;

  /**
   * Copies a node and its subtree: each file is duplicated (completed), then
   * the drive's nodes are copied. The handle's document is the drive. A copy
   * keeps its source's protocolVersions unless `options` overrides them.
   */
  copyNode(
    driveIdentifier: string,
    srcNodeId: string,
    targetParentFolderId: string | undefined,
    signal?: AbortSignal,
    options?: CopyNodeOptions,
  ): Promise<WriteHandle>;
}

/**
 * Drive-aware operations grouped under `client.drives`.
 *
 * These methods orchestrate the multi-action, multi-document choreography
 * required to keep a drive's `state.global.nodes` array consistent with the
 * relationship index and the underlying documents. Use the flat
 * `IReactorClient` primitives (`get`, `execute`, `find`) for everything that
 * is not drive-aware.
 */
export interface IDriveClient {
  /**
   * Creates a new drive document and waits for completion.
   */
  create(
    input: DriveInput,
    signal?: AbortSignal,
  ): Promise<DocumentDriveDocument>;

  /**
   * Adds a document to a drive as a single batched operation.
   *
   * Issues CREATE_DOCUMENT, UPGRADE_DOCUMENT, ADD_RELATIONSHIP on the new
   * document and ADD_FILE on the drive in a single dependent batch.
   */
  addFile<TDocument extends PHDocument = PHDocument>(
    driveIdentifier: string,
    document: PHDocument,
    parentFolder?: string,
    signal?: AbortSignal,
  ): Promise<TDocument>;

  /**
   * Adds a folder node to a drive.
   */
  addFolder(
    driveIdentifier: string,
    name: string,
    parentFolder?: string,
    signal?: AbortSignal,
  ): Promise<FolderNode>;

  /**
   * Removes a node from a drive. Folder nodes cascade: descendant file
   * documents are deleted first, then the folder node entry itself.
   */
  removeNode(
    driveIdentifier: string,
    nodeId: string,
    signal?: AbortSignal,
  ): Promise<void>;

  /**
   * Renames a node. Updates both the underlying document header and the
   * drive's node entry.
   */
  renameNode(
    driveIdentifier: string,
    nodeId: string,
    name: string,
    signal?: AbortSignal,
  ): Promise<Node>;

  /**
   * Updates the preferred editor recorded in the document header meta for
   * a node. Pass `null` to clear it.
   */
  setPreferredEditorOnNode(
    nodeId: string,
    preferredEditor: string | null,
    signal?: AbortSignal,
  ): Promise<PHDocument>;

  /**
   * Moves a node to a different parent folder within the same drive.
   * Pass `undefined` to move the node to the drive root.
   */
  moveNode(
    driveIdentifier: string,
    srcNodeId: string,
    targetParentFolderId: string | undefined,
    signal?: AbortSignal,
  ): Promise<DocumentDriveDocument>;

  /**
   * Copies a node (and its subtree, if it is a folder) within a drive.
   * Each copied file gets a new id and a duplicated document, which keeps its
   * source's protocolVersions unless `options.protocolVersions` overrides them.
   */
  copyNode(
    driveIdentifier: string,
    srcNodeId: string,
    targetParentFolderId: string | undefined,
    signal?: AbortSignal,
    options?: CopyNodeOptions,
  ): Promise<DocumentDriveDocument>;

  /**
   * Returns a single node from the drive's `state.global.nodes` array.
   */
  getNode(
    driveIdentifier: string,
    nodeId: string,
    signal?: AbortSignal,
  ): Promise<Node>;

  /**
   * Returns nodes in the drive, optionally filtered by parent folder:
   * - omit `parentFolder` (or pass `undefined`) to list every node in the drive.
   * - pass `null` to list only root-level nodes.
   * - pass a folder id to list only the direct children of that folder.
   *
   * Returns a paged result so callers can stream through drives with very
   * large node counts without materialising the whole list in memory.
   */
  listNodes(
    driveIdentifier: string,
    parentFolder?: string | null,
    paging?: PagingOptions,
    signal?: AbortSignal,
  ): Promise<PagedResults<Node>>;
}

/**
 * One operation an authorization preflight predicts a verdict for. The input is
 * what a conditional grant reads, so a candidate standing for a filled-in form
 * carries that form's input.
 */
export type ActionCandidate = {
  scope: string;
  type: string;
  input?: unknown;
};

/**
 * The predicted verdicts for a set of candidates, in the order they were given,
 * with the aggregates a UI branches on.
 *
 * The aggregates are redundant -- a verdict is binary, so `allDenied` is
 * `!anyAllowed` and `anyDenied` is `!allAllowed` -- and all four are returned
 * so that a caller reads the one its question is phrased in rather than
 * negating another. Over no candidates every aggregate is false: nothing is
 * allowed and nothing is denied.
 */
export type ActionEvaluations = {
  evaluations: Evaluation[];
  allAllowed: boolean;
  anyAllowed: boolean;
  allDenied: boolean;
  anyDenied: boolean;
};

/**
 * What a write hands back at a stage: the job as it stood, the token naming
 * every operation it committed, and the document it targeted.
 *
 * A reducer error is not a failure: the operation is stored with its error,
 * the job reaches READ_READY, and `job.result` says which actions erred.
 */
export type WriteReceipt = {
  /** The job's state when the stage settled; status, error, result summary. */
  job: JobInfo;
  /** One coordinate per committed operation; pass it to a read to bound it. */
  token: ConsistencyToken;
  /** The canonical target; for a create, the id the document carries. */
  documentId: string;
  branch: string;
};

/**
 * What a write hands back once its job is accepted: validated, signed and
 * enqueued. Nothing waits for the commit unless the caller awaits a stage.
 *
 * Stage promises are created on first access, so a caller that stops at the
 * handle (fire and forget) never owns an unhandled rejection. Stage waits are
 * bounded by the signal the write was called with.
 */
export interface WriteHandle {
  readonly jobId: string;
  /** The canonical target; for a create, the id the document carries. */
  readonly documentId: string;
  readonly branch: string;
  /**
   * The operations are in the log (job WRITE_READY). Rejects with
   * `JobFailedError` when the job FAILED.
   */
  readonly written: Promise<WriteReceipt>;
  /**
   * Every pre-ready read model holds the write (job READ_READY). Rejects with
   * `JobFailedError` when the job FAILED.
   */
  readonly readable: Promise<WriteReceipt>;
  /**
   * `readable`, then the targeted document read with the receipt's token and
   * gated as the writer, or as `view.subject` when given.
   */
  document<TDocument extends PHDocument = PHDocument>(
    view?: ViewFilter,
    signal?: AbortSignal,
  ): Promise<TDocument>;
}

/**
 * What `executeBatch` hands back once every job is accepted: a handle per
 * plan key and stages over the whole batch. A batch stage waits for every
 * job, then rejects with a `BatchJobFailedError` naming the first failed job
 * in plan order and carrying every job's state.
 */
export interface BatchWriteHandle {
  /** The accepted jobs, keyed by plan key. */
  readonly jobs: Record<string, JobInfo>;
  readonly handles: Record<string, WriteHandle>;
  readonly written: Promise<Record<string, WriteReceipt>>;
  readonly readable: Promise<Record<string, WriteReceipt>>;
}

/**
 * A relationship move is a remove followed by an add. The remove has settled
 * (READ_READY) by the time the move resolves, because the add must not run on
 * top of a remove that failed; the add has only been accepted.
 */
export type MoveRelationshipHandles = {
  /** The remove from the old parent; its document is that parent. */
  removed: WriteHandle;
  /** The add to the new parent; its document is that parent. */
  added: WriteHandle;
};

/** A document's write-side identity, as a mutation resolves its target. */
export type WriteTargetDescription = {
  documentId: string;
  documentType: string;
  slug: string;
  branch: string;
  /** The operation count per scope at the time of the lookup. */
  revision: Record<string, number>;
};

/**
 * The write half of the reactor client: everything that enqueues. Every write
 * resolves when its job is accepted and returns a {@link WriteHandle}; the
 * `*Async` variants of the facade are this half's plain form, so it has none.
 */
export interface IReactorWriteClient {
  /** Bind the caller's constituent write receipts to one managed read barrier. */
  combineWriteTokens?(
    tokens: readonly ConsistencyToken[],
    signal?: AbortSignal,
  ): Promise<ConsistencyToken>;

  /** Drive writes. See {@link IDriveWriteClient}. */
  readonly drives: IDriveWriteClient;

  /** True when the id is taken; a soft-deleted document's id is still taken. */
  isDocumentIdTaken(documentId: string, signal?: AbortSignal): Promise<boolean>;

  /**
   * Resolves a document reference the way a mutation does and describes the
   * document it names. A write-side read: it answers for what the write path
   * sees, which may be ahead of the read models.
   *
   * @param identifier - Document id or slug
   * @param branch - Optional branch, defaults to "main"
   * @param signal - Optional abort signal to cancel the request
   */
  describe(
    identifier: string,
    branch?: string,
    signal?: AbortSignal,
  ): Promise<WriteTargetDescription>;

  /**
   * Predicts whether the subject would be admitted to execute each candidate.
   * A write-side read by design; see {@link IReactorClient.evaluateActions}.
   */
  evaluateActions(
    documentIdentifier: string,
    branch: string,
    candidates: ActionCandidate[],
    subject?: AuthSubject,
    signal?: AbortSignal,
  ): Promise<ActionEvaluations>;

  /**
   * Submits a document's creation: a `create` job and, with a parent, a
   * relationship job on the parent. The handle's job is the create; its stages
   * wait for both, and its document is the new one.
   */
  create(
    document: PHDocument,
    parentIdentifier?: string,
    signal?: AbortSignal,
  ): Promise<WriteHandle>;

  /** {@link create} for the document {@link IReactorReadClient.newDocument} builds. */
  createEmpty(
    documentModelType: string,
    options?: NewDocumentOptions,
    signal?: AbortSignal,
  ): Promise<WriteHandle>;

  /**
   * Upgrades a document to a newer document model version. The upgrade is
   * retried against concurrent edits, which needs each attempt's outcome, so
   * this resolves once the upgrade has settled: the handle's stages are
   * already satisfied. A document already at the target version gets a
   * handle with no job (`jobId` empty).
   *
   * @throws DowngradeNotSupportedError if toVersion is less than the document's current version
   */
  upgradeDocument(
    documentIdentifier: string,
    toVersion?: number,
    options?: UpgradeDocumentOptions,
    signal?: AbortSignal,
  ): Promise<WriteHandle>;

  /** Signs and submits actions on one document. */
  execute(
    documentIdentifier: string,
    branch: string,
    actions: Action[],
    signal?: AbortSignal,
  ): Promise<WriteHandle>;

  /** Signs and submits dependent jobs; see {@link BatchWriteHandle}. */
  executeBatch(
    request: BatchExecutionRequest,
    signal?: AbortSignal,
  ): Promise<BatchWriteHandle>;

  /**
   * Submits the undo of a scope's last applied operation; see
   * {@link IReactorClient.undo}. The target is resolved before submit.
   */
  undo(
    documentIdentifier: string,
    scope?: string,
    branch?: string,
    signal?: AbortSignal,
  ): Promise<WriteHandle>;

  /** Submits the redo of a scope's last undo; see {@link IReactorClient.redo}. */
  redo(
    documentIdentifier: string,
    scope?: string,
    branch?: string,
    signal?: AbortSignal,
  ): Promise<WriteHandle>;

  /**
   * The rows {@link undo} and {@link redo} would retract now. A write-side
   * read: it reads the operation log; see {@link IReactorClient.undoRedoTargets}.
   */
  undoRedoTargets(
    documentIdentifier: string,
    scope?: string,
    view?: ViewFilter,
    signal?: AbortSignal,
  ): Promise<UndoRedoTargets>;

  /**
   * Whether {@link undo} and {@link redo} would find a target now. A
   * write-side read; see {@link IReactorClient.undoRedoAvailability}.
   */
  undoRedoAvailability(
    documentIdentifier: string,
    scope?: string,
    branch?: string,
    signal?: AbortSignal,
  ): Promise<UndoRedoAvailability>;

  rename(
    documentIdentifier: string,
    name: string,
    branch?: string,
    signal?: AbortSignal,
  ): Promise<WriteHandle>;

  setPreferredEditor(
    documentIdentifier: string,
    preferredEditor: string | null,
    branch?: string,
    signal?: AbortSignal,
  ): Promise<WriteHandle>;

  /** The handle's document is the source. */
  addRelationship(
    sourceIdentifier: string,
    targetIdentifier: string,
    relationshipType: string,
    metadata?: Record<string, unknown>,
    branch?: string,
    signal?: AbortSignal,
  ): Promise<WriteHandle>;

  /**
   * The handle's document is the source.
   *
   * @throws RelationshipNotFoundError, before submitting, when the edge does not exist
   */
  updateRelationship(
    sourceIdentifier: string,
    targetIdentifier: string,
    relationshipType: string,
    metadata: Record<string, unknown> | null,
    branch?: string,
    signal?: AbortSignal,
  ): Promise<WriteHandle>;

  /** The handle's document is the source. */
  removeRelationship(
    sourceIdentifier: string,
    targetIdentifier: string,
    relationshipType: string,
    branch?: string,
    signal?: AbortSignal,
  ): Promise<WriteHandle>;

  /** See {@link MoveRelationshipHandles}. */
  moveRelationship(
    sourceParentIdentifier: string,
    targetParentIdentifier: string,
    targetIdentifier: string,
    relationshipType: string,
    branch?: string,
    signal?: AbortSignal,
  ): Promise<MoveRelationshipHandles>;

  /**
   * Submits a document's deletion as one batch: the delete, its incoming
   * relationship removals and, with CASCADE, every orphaned descendant. The
   * handle's job is the root's delete; its stages wait for the whole batch.
   */
  deleteDocument(
    identifier: string,
    propagate?: PropagationMode,
    signal?: AbortSignal,
  ): Promise<WriteHandle>;

  /** {@link deleteDocument} for each identifier, one handle each. */
  deleteDocuments(
    identifiers: string[],
    propagate?: PropagationMode,
    signal?: AbortSignal,
  ): Promise<WriteHandle[]>;

  /**
   * Loads batches of pre-existing operations (sync) and waits for every job,
   * as the facade always has. Load jobs carry no client-side actions to hand
   * back, so this keeps its job-map result.
   */
  loadBatch(
    request: BatchLoadRequest,
    signal?: AbortSignal,
  ): Promise<BatchLoadResult>;
}

/** One document a signed delete removes, as its {@link DeleteAuthorizer} is asked. */
export type DeleteAuthorizerRequest = {
  /** The document to delete. */
  documentId: string;
  /** The document the signed DELETE_DOCUMENT names: `documentId` itself, or the root of its CASCADE. */
  rootId: string;
  /** Whom the signed DELETE_DOCUMENT names, and its signatures. */
  signer: ActionSigner;
};

/**
 * Whether the signer of a delete may delete one document it removes; throws
 * to refuse the whole delete. Asked for the document the delete names and
 * for each document its CASCADE removes, before anything is written.
 */
export type DeleteAuthorizer = (
  request: DeleteAuthorizerRequest,
  signal?: AbortSignal,
) => Promise<void>;

/** A delete a caller signed, for the host to complete. */
export type SignedDeleteIntent = {
  /** The caller's own signed DELETE_DOCUMENT of the document, on "main". */
  action: Action;
  /** CASCADE also deletes the orphaned descendants. */
  propagate?: PropagationMode;
  mayDelete?: DeleteAuthorizer;
};

/**
 * A write half that completes a delete its caller signed: a host's own
 * in-process client. The caller signs one DELETE_DOCUMENT; the consequences
 * (the relationships into the deleted documents, a document drive's node of
 * the document, and with CASCADE the orphaned descendants' deletes) are this
 * client's own work, signed by its signer under ids derived from the signed
 * action's id, so completing the same signed delete again writes nothing new.
 */
export interface ISignedDeleteWriteClient {
  /**
   * Refuses with `InvalidSignedDeleteError` before writing anything when the
   * action is not a signed DELETE_DOCUMENT of a document named by its id
   * whose v2 signature verifies. The handle's job is the signed delete's;
   * its stages wait for the whole delete.
   */
  deleteSigned(
    intent: SignedDeleteIntent,
    signal?: AbortSignal,
  ): Promise<WriteHandle>;
}

/** Whether `write` completes a delete its caller signed. */
export function completesSignedDeletes(
  write: unknown,
): write is ISignedDeleteWriteClient {
  return (
    typeof (write as Partial<ISignedDeleteWriteClient> | null)?.deleteSigned ===
    "function"
  );
}

/**
 * The read half of the reactor client: everything that answers from read
 * models and never enqueues a job.
 *
 * Reads that accept a `consistencyToken` wait until the read models they read
 * from hold every coordinate the token names, so a token from a write receipt
 * bounds a read-after-write on any instance serving the same store. The token
 * is the last parameter so that callers written before it existed keep their
 * positional arguments.
 */
export interface IReactorReadClient extends Partial<IModelIndexClient> {
  /** Drive reads. See {@link IDriveReadClient}. */
  readonly drives: IDriveReadClient;

  /**
   * Retrieves a list of document model modules.
   *
   * @param namespace - Optional namespace like "powerhouse" or "sky", defaults to ""
   * @param paging - Optional pagination options
   * @param signal - Optional abort signal to cancel the request
   * @returns List of document model modules
   */
  getDocumentModelModules(
    namespace?: string,
    paging?: PagingOptions,
    signal?: AbortSignal,
  ): Promise<PagedResults<DocumentModelModule>>;

  /**
   * Retrieves a specific document model module by document type.
   *
   * @param documentType - The document type identifier
   * @returns The document model module
   */
  getDocumentModelModule(
    documentType: string,
  ): Promise<DocumentModelModule<any>>;

  /**
   * Retrieves the document model module matching the version a document is
   * stamped with. Use this instead of {@link getDocumentModelModule}
   * whenever a specific document is in hand: the latest-wins lookup feeds
   * not-yet-upgraded documents the wrong reducer, diverging from replay.
   *
   * @param document - The document whose stamped version selects the module
   * @returns The document model module registered for that version
   * @throws UnsupportedDocumentModelVersionError if no module is registered for the stamped version
   */
  getDocumentModelModuleForDocument(
    document: PHDocument,
  ): Promise<DocumentModelModule<any>>;

  /**
   * Retrieves a specific document by identifier (either id or slug).
   *
   * @param identifier - Required, this is the document id or slug
   * @param view - Optional filter containing branch and scopes information
   * @param signal - Optional abort signal to cancel the request
   * @param consistencyToken - Optional token the read waits for
   * @returns The up-to-date PHDocument with scopes and list of child document ids
   */
  get<TDocument extends PHDocument>(
    identifier: string,
    view?: ViewFilter,
    signal?: AbortSignal,
    consistencyToken?: ConsistencyToken,
  ): Promise<TDocument>;

  /**
   * Retrieves documents by id, in the order given, each gated as {@link get}
   * gates one. Throws if any id names no document.
   *
   * @param documentIds - Document ids (not slugs)
   * @param view - Optional filter containing branch and scopes information
   * @param signal - Optional abort signal to cancel the request
   * @param consistencyToken - Optional token the read waits for
   * @returns The documents, in the order of `documentIds`
   */
  getMany<TDocument extends PHDocument>(
    documentIds: string[],
    view?: ViewFilter,
    signal?: AbortSignal,
    consistencyToken?: ConsistencyToken,
  ): Promise<TDocument[]>;

  /**
   * Resolves an identifier (either an id or a slug) to the canonical document
   * id, using the same lookup as the read/operation data paths. Resolves
   * against the "main" branch. Throws if the identifier cannot be resolved or
   * is ambiguous.
   *
   * @param identifier - Required, this is the document id or slug
   * @param signal - Optional abort signal to cancel the request
   * @param consistencyToken - Optional token the lookup waits for
   * @returns The canonical document id
   */
  resolveIdOrSlug(
    identifier: string,
    view?: ViewFilter,
    signal?: AbortSignal,
    consistencyToken?: ConsistencyToken,
  ): Promise<string>;

  /**
   * Retrieves operations for a document.
   *
   * A token that names the document pins the read to it, as a write's receipt
   * does for the document it wrote: the identifier is read as that canonical
   * id, and a delete after the write does not withdraw the operations. They
   * are gated on the document as the view holds it, deleted or not, so the
   * write's response cannot fail on a later write such as a processor
   * deleting the document in reaction.
   *
   * @param documentIdentifier - Required, this is either a document "id" field or a "slug"
   * @param view - Optional filter containing branch and scopes information
   * @param filter - Optional filter for actionTypes, timestamps, and revision
   * @param paging - Optional pagination options
   * @param signal - Optional abort signal to cancel the request
   * @param consistencyToken - Optional token the read waits for, and pinned to
   *   the document when the token names it
   * @returns Paginated list of operations
   */
  getOperations(
    documentIdentifier: string,
    view?: ViewFilter,
    filter?: OperationFilter,
    paging?: PagingOptions,
    signal?: AbortSignal,
    consistencyToken?: ConsistencyToken,
  ): Promise<PagedResults<Operation>>;

  /**
   * Retrieves outgoing relationships of a given type from a source document.
   *
   * @param sourceIdentifier - Required, this is either a document "id" field or a "slug"
   * @param relationshipType - The relationship type to filter by
   * @param view - Optional filter containing branch and scopes information
   * @param paging - Optional pagination options
   * @param signal - Optional abort signal to cancel the request
   * @param consistencyToken - Optional token the read waits for
   * @returns The target documents and paging cursor
   */
  getOutgoingRelationships(
    sourceIdentifier: string,
    relationshipType: string,
    view?: ViewFilter,
    paging?: PagingOptions,
    signal?: AbortSignal,
    consistencyToken?: ConsistencyToken,
  ): Promise<PagedResults<PHDocument>>;

  /**
   * Retrieves incoming relationships of a given type to a target document.
   *
   * @param targetIdentifier - Required, this is either a document "id" field or a "slug"
   * @param relationshipType - The relationship type to filter by
   * @param view - Optional filter containing branch and scopes information
   * @param paging - Optional pagination options
   * @param signal - Optional abort signal to cancel the request
   * @param consistencyToken - Optional token the read waits for
   * @returns The source documents and paging cursor
   */
  getIncomingRelationships(
    targetIdentifier: string,
    relationshipType: string,
    view?: ViewFilter,
    paging?: PagingOptions,
    signal?: AbortSignal,
    consistencyToken?: ConsistencyToken,
  ): Promise<PagedResults<PHDocument>>;

  /**
   * Retrieves the outgoing relationship edges of a source document.
   *
   * Unlike {@link IReactorReadClient.getOutgoingRelationships}, which returns
   * the documents at the far end, this returns the edges themselves, carrying
   * the metadata and timestamps recorded against each relationship.
   *
   * @param sourceIdentifier - Required, this is either a document "id" field or a "slug"
   * @param relationshipType - Optional relationship type to filter by
   * @param view - Optional filter containing branch and scopes information
   * @param paging - Optional pagination options
   * @param signal - Optional abort signal to cancel the request
   * @param consistencyToken - Optional token the read waits for
   * @returns The matching relationship edges and paging cursor
   */
  getOutgoingRelationshipEdges(
    sourceIdentifier: string,
    relationshipType?: string,
    view?: ViewFilter,
    paging?: PagingOptions,
    signal?: AbortSignal,
    consistencyToken?: ConsistencyToken,
  ): Promise<PagedResults<DocumentRelationship>>;

  /**
   * Retrieves the incoming relationship edges of a target document.
   *
   * Unlike {@link IReactorReadClient.getIncomingRelationships}, which returns
   * the documents at the far end, this returns the edges themselves, carrying
   * the metadata and timestamps recorded against each relationship.
   *
   * @param targetIdentifier - Required, this is either a document "id" field or a "slug"
   * @param relationshipType - Optional relationship type to filter by
   * @param view - Optional filter containing branch and scopes information
   * @param paging - Optional pagination options
   * @param signal - Optional abort signal to cancel the request
   * @param consistencyToken - Optional token the read waits for
   * @returns The matching relationship edges and paging cursor
   */
  getIncomingRelationshipEdges(
    targetIdentifier: string,
    relationshipType?: string,
    view?: ViewFilter,
    paging?: PagingOptions,
    signal?: AbortSignal,
    consistencyToken?: ConsistencyToken,
  ): Promise<PagedResults<DocumentRelationship>>;

  /**
   * Filters documents by criteria and returns a list of them. A document the
   * view's subject may read no domain scope of is withheld, not served as its
   * header and always-readable scopes.
   *
   * @param search - Search filter options (type, parentId, identifiers)
   * @param view - Optional filter containing branch and scopes information
   * @param paging - Optional pagination options
   * @param signal - Optional abort signal to cancel the request
   * @param consistencyToken - Optional token the read waits for
   * @returns List of documents matching criteria and pagination cursor
   */
  find(
    search: SearchFilter,
    view?: ViewFilter,
    paging?: PagingOptions,
    signal?: AbortSignal,
    consistencyToken?: ConsistencyToken,
  ): Promise<PagedResults<PHDocument>>;

  /** Whether {@link find} would serve the document; false when it is absent. */
  isServed(
    identifier: string,
    view?: ViewFilter,
    signal?: AbortSignal,
  ): Promise<boolean>;

  /**
   * The signature policy this client gives the documents it creates when the
   * caller does not choose one. It never changes an existing document.
   */
  getCreateSignaturePolicy(): Promise<SignaturePolicy>;

  /**
   * protocolVersions for a new document of `documentType` under
   * `parentIdentifier`, before the signature policy. base-reducer is the
   * local preference, except 2 for a `documentType` that is not registered or
   * has a registered reducer not built by `createReducer`. A remote client
   * also caps it at what its host selects. Every other
   * negotiated protocol is what this reactor and the direct peers of the
   * parent's collections agree on, or the local preference without a parent.
   */
  getCreateProtocolVersions(
    options: CreateProtocolVersionsOptions,
    signal?: AbortSignal,
  ): Promise<ProtocolVersions>;

  /**
   * A new, uncreated document of `documentType`, headed with the protocol
   * versions {@link getCreateProtocolVersions} selects for it and its parent,
   * and this client's create signature policy unless `options` choose
   * others. The one place a client chooses a new document's versions; pass
   * the result to {@link create}, which takes its header as given.
   *
   * @param documentType - Type of document to build
   * @param options - Parent, model version, protocol versions, policy, initial state, name
   * @param signal - Optional abort signal to cancel the request
   */
  newDocument<TDocument extends PHDocument = PHDocument>(
    documentType: string,
    options?: NewDocumentOptions,
    signal?: AbortSignal,
  ): Promise<TDocument>;

  /**
   * Retrieves the status of a job
   *
   * @param jobId - The job id
   * @param signal - Optional abort signal to cancel the request
   * @returns The job status
   */
  getJobStatus(jobId: string, signal?: AbortSignal): Promise<JobInfo>;

  /**
   * Waits for a job to reach READ_READY or FAILED. Resolves with the job in
   * either case; a FAILED job is not a rejection here.
   *
   * @param jobId - The job id or job object
   * @param signal - Optional abort signal to cancel the request
   * @returns The result of the job
   */
  waitForJob(jobId: string | JobInfo, signal?: AbortSignal): Promise<JobInfo>;

  /**
   * Subscribes to changes for documents matching specified filters, gated as
   * `find` is: an event naming a document the view's subject may read no domain
   * scope of is withheld.
   *
   * @param search - Search filter options (type, parentId, identifiers)
   * @param callback - Function called when documents change with the change event details
   * @param view - Optional filter containing branch and scopes information
   * @returns A function that unsubscribes from the changes
   */
  subscribe(
    search: SearchFilter,
    callback: (event: DocumentChangeEvent) => void,
    view?: ViewFilter,
  ): () => void;
}

/**
 * The ReactorClient interface that wraps lower-level APIs to provide
 * a simpler interface for document operations.
 *
 * It is the facade over the read and write halves: every read is the read
 * half's, and `read` exposes that half directly.
 *
 * Features:
 * - Wraps Jobs with Promises for easier async handling
 * - Manages signing of submitted Action objects
 * - Provides quality-of-life functions for common tasks
 * - Wraps subscription interface with ViewFilters
 */
export interface IReactorClient extends IReactorReadClient {
  /** The read half this facade answers its reads from. */
  readonly read: IReactorReadClient;

  /** The write half this facade submits its writes through. */
  readonly write: IReactorWriteClient;

  /**
   * Drive-aware operations. See {@link IDriveClient}.
   */
  readonly drives: IDriveClient;

  /** True when the id is taken; a soft-deleted document's id is still taken. */
  isDocumentIdTaken(documentId: string, signal?: AbortSignal): Promise<boolean>;

  /**
   * Predicts whether the subject would be admitted to execute each of a set of
   * candidate operations, without submitting any of them. A UI asks this to
   * disable a control rather than offer an action that fails on submit.
   *
   * The answer is a prediction, not a promise. Three caveats hold:
   *
   * - Real admission compiles an append condition over everything it read and
   *   the store enforces it at write time. A preflight reads no future, so a
   *   policy change landing between this answer and the submit changes the
   *   verdict. The submit path stays the only authority.
   * - The verdict is evaluated at the stream heads. It is therefore correct for
   *   a candidate that will be stamped at or after every timestamp the
   *   evaluation read, which is the normal case for a control the user is about
   *   to click. A backdated submission is out of contract: the reactor decides
   *   that one by position, against the policy as it stood there.
   * - A candidate whose input decides the verdict needs that input supplied.
   *   With `authConditions` on, a conditional grant reads `action.input`, so
   *   omitting the input predicts the denial an empty input would earn rather
   *   than the verdict the filled-in form will get.
   *
   * Document-scope candidates are decided against the policy of the document
   * their input names, not the one passed here: delete and upgrade name it in
   * `input.documentId`, and the relationship actions in `input.sourceId`. This
   * follows the executor's own gate, which decides against the document
   * guarding the write. `CREATE_DOCUMENT` follows the gate's exemption: it runs
   * before its document exists, so the executor never decides it against a
   * policy and the preflight predicts allow.
   *
   * @param documentIdentifier - Document "id" or "slug" the candidates target
   * @param branch - Branch to evaluate against
   * @param candidates - Operations to predict a verdict for, each with the scope it would execute in
   * @param subject - Optional subject to decide for, defaulting to the client's own signer. A plain subject rather than a ViewFilter: the evaluation reads no view, so a filter's branch or scopes would be silently ignored here
   * @param signal - Optional abort signal to cancel the request
   * @returns One evaluation per candidate, in the order given, with the aggregates over them
   * @throws AuthEnforcementDisabledError if the reactor's authEnforcement flag is off, in which case it holds no decision model and the legacy host-table permission system cannot answer for one
   */
  evaluateActions(
    documentIdentifier: string,
    branch: string,
    candidates: ActionCandidate[],
    subject?: AuthSubject,
    signal?: AbortSignal,
  ): Promise<ActionEvaluations>;

  /**
   * Creates a document and waits for completion. The document keeps the
   * signature policy, id and protocol versions its header carries: the
   * creator chose them, and the reactor only refuses what it cannot run. Build
   * the header with {@link newDocument}; a header from
   * `module.utils.createDocument()` is created at base-reducer 2.
   *
   * @param document - Document with optional id, slug, parent, model type, and initial state
   * @param parentIdentifier - Optional "id" or "slug" of parent document
   * @param signal - Optional abort signal to cancel the request
   * @returns The created document
   *
   * @deprecated Use write.create(...), then handle.document() or read.get(receipt.documentId, view, signal, receipt.token).
   */
  create<TDocument extends PHDocument = PHDocument>(
    document: PHDocument,
    parentIdentifier?: string,
    signal?: AbortSignal,
  ): Promise<TDocument>;

  /**
   * Submits what {@link create} submits and returns without waiting. The
   * batch holds a `create` job and, with a parent, a `parent` job that
   * depends on it; a failed `create` still releases `parent`.
   *
   * @param document - Document with optional id, slug, parent, model type, and initial state
   * @param parentIdentifier - Optional "id" or "slug" of parent document
   * @param signal - Optional abort signal to cancel the request
   * @returns The submitted jobs, keyed `create` and `parent`
   */
  createAsync(
    document: PHDocument,
    parentIdentifier?: string,
    signal?: AbortSignal,
  ): Promise<BatchExecutionResult>;

  /**
   * Creates the document {@link newDocument} builds and waits for completion.
   *
   * @param documentModelType - Type of document to create
   * @param options - Optional creation options; see {@link newDocument}
   * @param signal - Optional abort signal to cancel the request
   *
   * @deprecated Use write.createEmpty(...), then handle.document() or read.get(receipt.documentId, view, signal, receipt.token).
   */
  createEmpty<TDocument extends PHDocument>(
    documentModelType: string,
    options?: NewDocumentOptions,
    signal?: AbortSignal,
  ): Promise<TDocument>;

  /**
   * Submits what {@link createEmpty} submits and returns without waiting;
   * see {@link createAsync}. The new document's id is `jobs.create.documentId`.
   *
   * @param documentModelType - Type of document to create
   * @param options - Optional creation options (parentIdentifier, documentModelVersion)
   * @param signal - Optional abort signal to cancel the request
   * @returns The submitted jobs, keyed `create` and `parent`
   */
  createEmptyAsync(
    documentModelType: string,
    options?: NewDocumentOptions,
    signal?: AbortSignal,
  ): Promise<BatchExecutionResult>;

  /**
   * Upgrades a document to a newer document model version by dispatching an
   * UPGRADE_DOCUMENT action. When toVersion is omitted, upgrades to the
   * latest registered module version for the document's type. Returns the
   * document unchanged when it is already at the target version.
   *
   * The action carries a snapshot of the document's version and per-scope
   * revisions, which the executor validates before persisting. When an edit
   * lands between the read and the upgrade executing, the upgrade is
   * rejected and retried with a fresh read up to
   * {@link UpgradeDocumentOptions.maxConflictRetries} times before the
   * conflict is surfaced.
   *
   * @param documentIdentifier - Target document id or slug
   * @param toVersion - Optional target document model version; defaults to latest
   * @param options - Optional upgrade options (maxConflictRetries)
   * @param signal - Optional abort signal to cancel the request
   * @returns The upgraded document
   * @throws DowngradeNotSupportedError if toVersion is less than the document's current version
   *
   * @deprecated Use write.upgradeDocument(...), then handle.document().
   */
  upgradeDocument<TDocument extends PHDocument = PHDocument>(
    documentIdentifier: string,
    toVersion?: number,
    options?: UpgradeDocumentOptions,
    signal?: AbortSignal,
  ): Promise<TDocument>;

  /**
   * Creates an empty document in a drive as a single batched operation.
   * This is more efficient than createEmpty + addFile as it batches all
   * actions into dependent jobs and waits for them to complete together.
   *
   * @deprecated Use write.drives.addFile(...), then handle.document(). This
   * method will be removed in a future release.
   * @param driveId - The drive document id or slug
   * @param document - The document to create
   * @param parentFolder - Optional folder id within the drive
   * @param signal - Optional abort signal to cancel the request
   * @returns The created document
   */
  createDocumentInDrive<TDocument extends PHDocument>(
    driveId: string,
    document: PHDocument,
    parentFolder?: string,
    signal?: AbortSignal,
  ): Promise<TDocument>;

  /**
   * Applies a list of actions to a document and waits for completion
   *
   * The document handed back is a read like any other, so it goes through the
   * read gate. `subject` names who that read is for, the same way
   * {@link ViewFilter.subject} does on `get` and `find`; a host that shares one
   * client across many callers has no meaningful signer to fall back to, and
   * without it the gate would strip the domain scopes of a policied document
   * and resolve with a husk whose `state.global` is absent — reading as a
   * rejected write when the write in fact succeeded.
   *
   * On base-reducer 3 an UNDO or REDO among `actions` is refused with
   * `SubmittedUndoRefusedError`; use {@link undo} and {@link redo}, which
   * submit a RETRACT of the resolved target.
   *
   * On base-reducer 3 the actions run in canonical order (timestamp, then
   * action id), not array order. `generateActionId` ids keep one process's
   * creation order; other ids tied in a millisecond run in id order.
   *
   * @param documentIdentifier - Target document id or slug
   * @param branch - Branch to apply actions to
   * @param actions - List of actions to apply
   * @param signal - Optional abort signal to cancel the request
   * @param subject - Optional read subject for the returned document; defaults
   *   to the client's signer
   * @returns The updated document
   *
   * @deprecated Use write.execute(...), then handle.document(view) or read.get(receipt.documentId, view, signal, receipt.token).
   */
  execute<TDocument extends PHDocument>(
    documentIdentifier: string,
    branch: string,
    actions: Action[],
    signal?: AbortSignal,
    subject?: AuthSubject,
  ): Promise<TDocument>;

  /**
   * Submits a list of actions to a document
   *
   * @param documentIdentifier - Target document id or slug
   * @param branch - Branch to apply actions to
   * @param actions - List of actions to apply
   * @param signal - Optional abort signal to cancel the request
   * @returns The job
   */
  executeAsync(
    documentIdentifier: string,
    branch: string,
    actions: Action[],
    signal?: AbortSignal,
  ): Promise<JobInfo>;

  /**
   * Applies multiple mutation jobs in dependency order and waits for all to
   * complete. Actions on each job are signed by the client signer before
   * dispatch. Waits for every job, then throws a `BatchJobFailedError` naming
   * the first failed job in plan order and carrying every job's final state:
   * the others, dependents included, may still have committed.
   *
   * @param request - Batch mutation request with per-job actions and dependsOn keys
   * @param signal - Optional abort signal to cancel the request
   * @returns The completed batch result (job ids keyed by plan key)
   *
   * @deprecated Use write.executeBatch(...) and await batch.readable.
   */
  executeBatch(
    request: BatchExecutionRequest,
    signal?: AbortSignal,
  ): Promise<BatchExecutionResult>;

  /**
   * Renames a document and waits for completion
   *
   * @param documentIdentifier - Target document id or slug
   * @param name - The new name of the document
   * @param branch - Optional branch to rename the document, defaults to "main"
   * @param signal - Optional abort signal to cancel the request
   * @returns The updated document.
   *
   * @deprecated Use write.rename(...); read back with handle.document() only if the document is needed.
   */
  rename(
    documentIdentifier: string,
    name: string,
    branch?: string,
    signal?: AbortSignal,
  ): Promise<PHDocument>;

  /**
   * Updates the preferred editor in the document header meta and waits for completion.
   *
   * @param documentIdentifier - Target document id or slug
   * @param preferredEditor - The new preferred editor, or `null` to clear it
   * @param branch - Optional branch, defaults to "main"
   * @param signal - Optional abort signal to cancel the request
   * @returns The updated document.
   *
   * @deprecated Use write.setPreferredEditor(...); read back with handle.document() only if the document is needed.
   */
  setPreferredEditor(
    documentIdentifier: string,
    preferredEditor: string | null,
    branch?: string,
    signal?: AbortSignal,
  ): Promise<PHDocument>;

  /**
   * Undoes the last applied operation of a scope and waits for completion.
   *
   * On base-reducer 3 the client resolves the target with
   * {@link undoRedoTargets} and submits a RETRACT of it signed by its own
   * signer; on 1 and 2 it submits UNDO. The RETRACT names the row this call
   * saw as latest, so an edit that lands in between is not undone. When the
   * target is retracted or gone by the time the RETRACT runs, the job fails
   * with `RetractionRefusedError` (rejected as a `JobFailedError` carrying
   * it, as `execute` rejects) and nothing is re-resolved or retried.
   *
   * @param documentIdentifier - Target document id or slug
   * @param scope - Optional scope, defaults to "global"
   * @param branch - Optional branch, defaults to "main"
   * @param signal - Optional abort signal to cancel the request
   * @returns The updated document
   * @throws Error when there is nothing to undo, or the write fails
   */
  undo<TDocument extends PHDocument = PHDocument>(
    documentIdentifier: string,
    scope?: string,
    branch?: string,
    signal?: AbortSignal,
  ): Promise<TDocument>;

  /**
   * Redoes the last undo of a scope and waits for completion.
   *
   * On base-reducer 3 the client resolves the last live retraction with
   * {@link undoRedoTargets} and submits a RETRACT of it signed by its own
   * signer, under {@link undo}'s race rules; on 1 and 2 it submits REDO.
   * Applied content after the undo leaves nothing to redo.
   *
   * @param documentIdentifier - Target document id or slug
   * @param scope - Optional scope, defaults to "global"
   * @param branch - Optional branch, defaults to "main"
   * @param signal - Optional abort signal to cancel the request
   * @returns The updated document
   * @throws Error when there is nothing to redo, or the write fails
   */
  redo<TDocument extends PHDocument = PHDocument>(
    documentIdentifier: string,
    scope?: string,
    branch?: string,
    signal?: AbortSignal,
  ): Promise<TDocument>;

  /**
   * The rows a base-reducer 3 {@link undo} and {@link redo} of `scope` would
   * retract now, resolved by the reactor. A scope the subject may not read
   * has none, nor does a scope the retraction rule does not derive. Below 3
   * there are none: UNDO and REDO name no target.
   *
   * @param documentIdentifier - Target document id or slug
   * @param scope - Optional scope, defaults to "global"
   * @param view - Optional branch and subject
   * @param signal - Optional abort signal to cancel the request
   */
  undoRedoTargets(
    documentIdentifier: string,
    scope?: string,
    view?: ViewFilter,
    signal?: AbortSignal,
  ): Promise<UndoRedoTargets>;

  /**
   * Whether {@link undo} and {@link redo} would find a target in a scope now.
   *
   * Exact on base-reducer 3. On 1 and 2, `canUndo` is whether the scope holds
   * any operation and `canRedo` is false, since reads serve no clipboard. A
   * scope the subject may not read has neither.
   *
   * @param documentIdentifier - Target document id or slug
   * @param scope - Optional scope, defaults to "global"
   * @param branch - Optional branch, defaults to "main"
   * @param signal - Optional abort signal to cancel the request
   */
  undoRedoAvailability(
    documentIdentifier: string,
    scope?: string,
    branch?: string,
    signal?: AbortSignal,
  ): Promise<UndoRedoAvailability>;

  /**
   * Adds a relationship between two documents and waits for completion.
   *
   * Adding a relationship that already exists is a no-op, metadata included.
   * Use {@link IReactorClient.updateRelationship} to change an existing edge.
   *
   * @param sourceIdentifier - Source document id or slug
   * @param targetIdentifier - Target document id or slug
   * @param relationshipType - Relationship type identifier
   * @param metadata - Optional metadata to attach to the relationship
   * @param branch - Optional branch to add the relationship to, defaults to "main"
   * @param signal - Optional abort signal to cancel the request
   * @returns The updated source document
   *
   * @deprecated Use write.addRelationship(...), then handle.document() for the source.
   */
  addRelationship(
    sourceIdentifier: string,
    targetIdentifier: string,
    relationshipType: string,
    metadata?: Record<string, unknown>,
    branch?: string,
    signal?: AbortSignal,
  ): Promise<PHDocument>;

  /**
   * Replaces the metadata of an existing relationship and waits for completion.
   * The relationship's createdAt is preserved.
   *
   * @param sourceIdentifier - Source document id or slug
   * @param targetIdentifier - Target document id or slug
   * @param relationshipType - Relationship type identifier
   * @param metadata - The metadata to store; null clears it
   * @param branch - Optional branch holding the relationship, defaults to "main"
   * @param signal - Optional abort signal to cancel the request
   * @returns The updated source document
   *
   * @deprecated Use write.updateRelationship(...), then handle.document() for the source.
   */
  updateRelationship(
    sourceIdentifier: string,
    targetIdentifier: string,
    relationshipType: string,
    metadata: Record<string, unknown> | null,
    branch?: string,
    signal?: AbortSignal,
  ): Promise<PHDocument>;

  /**
   * Removes a relationship between two documents and waits for completion.
   *
   * @param sourceIdentifier - Source document id or slug
   * @param targetIdentifier - Target document id or slug
   * @param relationshipType - Relationship type identifier
   * @param branch - Optional branch to remove the relationship from, defaults to "main"
   * @param signal - Optional abort signal to cancel the request
   * @returns The updated source document
   *
   * @deprecated Use write.removeRelationship(...), then handle.document() for the source.
   */
  removeRelationship(
    sourceIdentifier: string,
    targetIdentifier: string,
    relationshipType: string,
    branch?: string,
    signal?: AbortSignal,
  ): Promise<PHDocument>;

  /**
   * Moves a relationship from one source document to another and waits for completion.
   *
   * @param sourceParentIdentifier - Source parent document id or slug
   * @param targetParentIdentifier - Target parent document id or slug
   * @param targetIdentifier - The target document id or slug
   * @param relationshipType - Relationship type identifier
   * @param branch - Optional branch to apply the move to, defaults to "main"
   * @param signal - Optional abort signal to cancel the request
   * @returns The updated source and target documents
   *
   * @deprecated Use write.moveRelationship(...), then removed.document() and added.document().
   */
  moveRelationship(
    sourceParentIdentifier: string,
    targetParentIdentifier: string,
    targetIdentifier: string,
    relationshipType: string,
    branch?: string,
    signal?: AbortSignal,
  ): Promise<{
    source: PHDocument;
    target: PHDocument;
  }>;

  /**
   * Deletes a document and waits for completion
   *
   * @param identifier - Document identifier (id or slug)
   * @param propagate - Optional mode for handling children, CASCADE deletes child documents
   * @param signal - Optional abort signal to cancel the request
   * @returns a promise, resolving on deletion confirmation
   *
   * @deprecated Use write.deleteDocument(...) and await handle.readable.
   */
  deleteDocument(
    identifier: string,
    propagate?: PropagationMode,
    signal?: AbortSignal,
  ): Promise<void>;

  /**
   * Deletes documents and waits for completion
   *
   * @param identifiers - Document identifiers (ids or slugs)
   * @param propagate - Optional mode for handling children, CASCADE deletes child documents
   * @param signal - Optional abort signal to cancel the request
   * @returns a promise, resolving on deletion confirmation
   *
   * @deprecated Use write.deleteDocuments(...) and await each handle's readable.
   */
  deleteDocuments(
    identifiers: string[],
    propagate?: PropagationMode,
    signal?: AbortSignal,
  ): Promise<void>;

  /**
   * Loads multiple batches of pre-existing operations across documents with dependency management.
   * Waits for all jobs to complete.
   *
   * @param request - Batch load request containing jobs with dependencies
   * @param signal - Optional abort signal to cancel the request
   * @returns Map of job keys to completed job information
   *
   * @deprecated Use write.loadBatch(...).
   */
  loadBatch(
    request: BatchLoadRequest,
    signal?: AbortSignal,
  ): Promise<BatchLoadResult>;
}
