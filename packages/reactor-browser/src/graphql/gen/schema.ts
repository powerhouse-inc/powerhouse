import type { GraphQLClient, RequestOptions } from "graphql-request";
import { gql } from "graphql-tag";
export type Maybe<T> = T | null | undefined;
export type InputMaybe<T> = T | null | undefined;
export type Exact<T extends { [key: string]: unknown }> = {
  [K in keyof T]: T[K];
};
export type MakeOptional<T, K extends keyof T> = Omit<T, K> & {
  [SubKey in K]?: Maybe<T[SubKey]>;
};
export type MakeMaybe<T, K extends keyof T> = Omit<T, K> & {
  [SubKey in K]: Maybe<T[SubKey]>;
};
export type MakeEmpty<
  T extends { [key: string]: unknown },
  K extends keyof T,
> = { [_ in K]?: never };
export type Incremental<T> =
  | T
  | {
      [P in keyof T]?: P extends " $fragmentName" | "__typename" ? T[P] : never;
    };
type GraphQLClientRequestHeaders = RequestOptions["requestHeaders"];
/** All built-in and custom scalars, mapped to their actual values */
export type Scalars = {
  ID: { input: string; output: string };
  String: { input: string; output: string };
  Boolean: { input: boolean; output: boolean };
  Int: { input: number; output: number };
  Float: { input: number; output: number };
  DateTime: { input: string | Date; output: string | Date };
  JSONObject: { input: NonNullable<unknown>; output: NonNullable<unknown> };
};

export type Action = {
  readonly context?: Maybe<ActionContext>;
  readonly id: Scalars["String"]["output"];
  readonly input: Scalars["JSONObject"]["output"];
  readonly scope: Scalars["String"]["output"];
  readonly timestampUtcMs: Scalars["String"]["output"];
  readonly type: Scalars["String"]["output"];
};

/**
 * One operation an authorization preflight predicts a verdict for.
 *
 * `input` is what a conditional grant reads, so a candidate standing for a
 * filled-in form carries that form's input. Omitting it predicts the verdict an
 * empty input earns, not the verdict the filled-in form will get.
 */
export type ActionCandidateInput = {
  readonly input?: InputMaybe<Scalars["JSONObject"]["input"]>;
  readonly scope: Scalars["String"]["input"];
  readonly type: Scalars["String"]["input"];
};

export type ActionContext = {
  readonly signer?: Maybe<ReactorSigner>;
};

/**
 * An action's context, as a caller submits it.
 *
 * Declares every field `ActionContext` carries, because an input object rejects a
 * field it does not declare: an action stamped with the head it applies to - which
 * is what a signing client sends - is refused outright if these are missing, and
 * that refusal is a whole-request one, not a per-field one.
 *
 * `prevOpHash` and `prevOpIndex` are the scope head the action was composed
 * against. They are recorded rather than enforced; a signature is verified from
 * the params carried in its own tuple, which do not include them.
 */
export type ActionContextInput = {
  /** Covers replay of an operation that would otherwise be a no-op. */
  readonly nonce?: InputMaybe<Scalars["String"]["input"]>;
  /** The hash of the state the action applies to. */
  readonly prevOpHash?: InputMaybe<Scalars["String"]["input"]>;
  /** The index of the last operation in the scope the action applies to. */
  readonly prevOpIndex?: InputMaybe<Scalars["Int"]["input"]>;
  readonly signer?: InputMaybe<ReactorSignerInput>;
};

/**
 * One candidate's predicted verdict. `reason` carries the refusal a DENY is
 * recorded with, and is null on an ALLOW.
 */
export type ActionEvaluation = {
  readonly decision: AuthDecision;
  readonly reason?: Maybe<Scalars["String"]["output"]>;
};

/**
 * The predicted verdicts for a set of candidates, in the order they were given,
 * with the aggregates a caller branches on.
 *
 * The aggregates are redundant -- a verdict is binary -- and all four are returned
 * so a caller reads the one its question is phrased in rather than negating
 * another. Over no candidates every aggregate is false: nothing is allowed and
 * nothing is denied.
 */
export type ActionEvaluations = {
  readonly allAllowed: Scalars["Boolean"]["output"];
  readonly allDenied: Scalars["Boolean"]["output"];
  readonly anyAllowed: Scalars["Boolean"]["output"];
  readonly anyDenied: Scalars["Boolean"]["output"];
  readonly evaluations: ReadonlyArray<ActionEvaluation>;
};

export type ActionInput = {
  readonly context?: InputMaybe<ActionContextInput>;
  readonly id: Scalars["String"]["input"];
  readonly input: Scalars["JSONObject"]["input"];
  readonly scope: Scalars["String"]["input"];
  readonly timestampUtcMs: Scalars["String"]["input"];
  readonly type: Scalars["String"]["input"];
};

export enum AuthDecision {
  Allow = "ALLOW",
  Deny = "DENY",
}

/**
 * The outcome of a batch mutation, one entry per job the request named. The wire
 * shape of `BatchExecutionResult` (`{ jobs }`), keyed on each entry by the plan
 * key rather than by position so the client can rebuild the record. The batch is
 * not atomic: each job commits on its own and a failed job releases its
 * dependents, so each entry's status says what happened to that job, and
 * re-submitting re-applies the jobs that succeeded.
 */
export type BatchExecutionResult = {
  readonly jobs: ReadonlyArray<BatchJobResult>;
};

/**
 * One job's outcome within a batch, pairing the plan key the caller gave with the
 * job that applied it. Mirrors one entry of the `Record<string, JobInfo>` that
 * `IReactor.executeBatch` returns (packages/reactor/src/core/types.ts).
 */
export type BatchJobResult = {
  readonly job: JobInfo;
  readonly key: Scalars["String"]["output"];
};

export type ChannelMeta = {
  readonly id: Scalars["String"]["output"];
};

export type ChannelMetaInput = {
  readonly id: Scalars["String"]["input"];
};

export type ConsistencyCoordinate = {
  readonly branch: Scalars["String"]["output"];
  readonly documentId: Scalars["String"]["output"];
  readonly operationIndex: Scalars["Int"]["output"];
  readonly scope: Scalars["String"]["output"];
};

/** A consistency token's coordinate, as ConsistencyCoordinate reports it. */
export type ConsistencyCoordinateInput = {
  readonly branch: Scalars["String"]["input"];
  readonly documentId: Scalars["String"]["input"];
  readonly operationIndex: Scalars["Int"]["input"];
  readonly scope: Scalars["String"]["input"];
};

/**
 * The write positions a job reached, for read-after-write. Only meaningful once
 * the job has completed.
 */
export type ConsistencyToken = {
  readonly coordinates: ReadonlyArray<ConsistencyCoordinate>;
  readonly createdAtUtcIso: Scalars["String"]["output"];
  /** An opaque proof for managed reads by the writer. */
  readonly indexBarrier?: Maybe<Scalars["String"]["output"]>;
  readonly version: Scalars["Int"]["output"];
};

/**
 * A consistency token, as JobInfo.consistencyToken reports it. A read given one
 * waits until the read models it reads from hold every coordinate it names.
 */
export type ConsistencyTokenInput = {
  readonly coordinates: ReadonlyArray<ConsistencyCoordinateInput>;
  readonly createdAtUtcIso: Scalars["String"]["input"];
  readonly version: Scalars["Int"]["input"];
};

export type CreateDefaults = {
  readonly protocolVersions: Scalars["JSONObject"]["output"];
  readonly signaturePolicy: Scalars["String"]["output"];
};

export type DeadLetterInfo = {
  readonly branch: Scalars["String"]["output"];
  readonly documentId: Scalars["String"]["output"];
  readonly error: Scalars["String"]["output"];
  /**
   * How the origin classified the failure. A peer needs this to mirror the origin's
   * quarantine decision; without it a held auth operation would freeze the document
   * on the peer side while the origin kept syncing.
   */
  readonly errorType?: Maybe<Scalars["String"]["output"]>;
  readonly jobId: Scalars["String"]["output"];
  readonly operationCount: Scalars["Int"]["output"];
  readonly scopes: ReadonlyArray<Scalars["String"]["output"]>;
};

export type DocumentChangeContext = {
  readonly childId?: Maybe<Scalars["String"]["output"]>;
  readonly parentId?: Maybe<Scalars["String"]["output"]>;
};

export type DocumentChangeEvent = {
  readonly context?: Maybe<DocumentChangeContext>;
  readonly documents: ReadonlyArray<PhDocument>;
  readonly type: DocumentChangeType;
};

export enum DocumentChangeType {
  ChildAdded = "CHILD_ADDED",
  ChildRemoved = "CHILD_REMOVED",
  Created = "CREATED",
  Deleted = "DELETED",
  ParentAdded = "PARENT_ADDED",
  ParentRemoved = "PARENT_REMOVED",
  Updated = "UPDATED",
}

export type DocumentModelGlobalState = {
  readonly id: Scalars["String"]["output"];
  readonly name: Scalars["String"]["output"];
  readonly namespace?: Maybe<Scalars["String"]["output"]>;
  readonly specification: Scalars["JSONObject"]["output"];
  readonly version?: Maybe<Scalars["String"]["output"]>;
};

export type DocumentModelResultPage = {
  readonly cursor?: Maybe<Scalars["String"]["output"]>;
  readonly hasNextPage: Scalars["Boolean"]["output"];
  readonly hasPreviousPage: Scalars["Boolean"]["output"];
  readonly items: ReadonlyArray<DocumentModelGlobalState>;
};

export type DocumentOperationsFilterInput = {
  readonly actionTypes?: InputMaybe<ReadonlyArray<Scalars["String"]["input"]>>;
  readonly branch?: InputMaybe<Scalars["String"]["input"]>;
  readonly scopes?: InputMaybe<ReadonlyArray<Scalars["String"]["input"]>>;
  readonly sinceRevision?: InputMaybe<Scalars["Int"]["input"]>;
  readonly timestampFrom?: InputMaybe<Scalars["String"]["input"]>;
  readonly timestampTo?: InputMaybe<Scalars["String"]["input"]>;
};

export type DocumentRelationship = {
  readonly createdAt: Scalars["DateTime"]["output"];
  readonly metadata?: Maybe<Scalars["JSONObject"]["output"]>;
  readonly relationshipType: Scalars["String"]["output"];
  readonly sourceId: Scalars["String"]["output"];
  readonly targetId: Scalars["String"]["output"];
  readonly updatedAt: Scalars["DateTime"]["output"];
};

export type DocumentRelationshipResultPage = {
  readonly cursor?: Maybe<Scalars["String"]["output"]>;
  readonly hasNextPage: Scalars["Boolean"]["output"];
  readonly hasPreviousPage: Scalars["Boolean"]["output"];
  readonly items: ReadonlyArray<DocumentRelationship>;
};

export type DocumentWithChildren = {
  readonly childIds: ReadonlyArray<Scalars["String"]["output"]>;
  readonly document: PhDocument;
};

export type DriveFileNode = {
  readonly documentType: Scalars["String"]["output"];
  readonly driveId: Scalars["ID"]["output"];
  readonly id: Scalars["ID"]["output"];
  readonly name: Scalars["String"]["output"];
  readonly parentFolder?: Maybe<Scalars["ID"]["output"]>;
};

export type DriveFolderNode = {
  readonly driveId: Scalars["ID"]["output"];
  readonly id: Scalars["ID"]["output"];
  readonly name: Scalars["String"]["output"];
  readonly parentFolder?: Maybe<Scalars["ID"]["output"]>;
};

export type DriveNode = DriveFileNode | DriveFolderNode;

export enum DriveNodeKind {
  File = "FILE",
  Folder = "FOLDER",
}

export type DriveNodePage = {
  readonly hasMore: Scalars["Boolean"]["output"];
  readonly nextCursor?: Maybe<Scalars["String"]["output"]>;
  readonly results: ReadonlyArray<DriveNode>;
};

/**
 * One mutation job of a batch, mirroring the reactor's `ExecutionJobPlan`
 * (packages/reactor/src/core/types.ts). The batch runs its jobs in dependency
 * order only, not atomically: each job commits on its own with no batch rollback,
 * and a failed job still releases its dependents.
 *
 * `documentIdOrSlug` is the document the job's actions apply to -- an id that does
 * not yet exist when the job's actions create it. `actions` are coerced against
 * `ActionInput` and passed through exactly as `execute` does, so a client-signed
 * action keeps its signature. `scope` is the single scope every action in the job
 * shares, and `dependsOn` names the plan keys this job is ordered after. `branch`
 * defaults to `main`.
 */
export type ExecutionJobInput = {
  readonly actions: ReadonlyArray<ActionInput>;
  readonly branch?: InputMaybe<Scalars["String"]["input"]>;
  readonly dependsOn: ReadonlyArray<Scalars["String"]["input"]>;
  readonly documentIdOrSlug: Scalars["String"]["input"];
  readonly key: Scalars["String"]["input"];
  readonly scope: Scalars["String"]["input"];
};

/** The batch a job was submitted in. */
export type JobBatchMeta = {
  readonly batchId: Scalars["String"]["output"];
  readonly batchJobIds: ReadonlyArray<Scalars["String"]["output"]>;
};

export type JobChangeEvent = {
  readonly error?: Maybe<Scalars["String"]["output"]>;
  readonly jobId: Scalars["String"]["output"];
  /**
   * What the job produced, once it has produced anything. Nullable for the same
   * reason as `JobInfo.result`: a job that has not written yet has produced
   * nothing, and an empty object would claim otherwise.
   */
  readonly result?: Maybe<Scalars["JSONObject"]["output"]>;
  readonly status: Scalars["String"]["output"];
};

export type JobInfo = {
  readonly completedAt?: Maybe<Scalars["DateTime"]["output"]>;
  readonly consistencyToken: ConsistencyToken;
  readonly createdAt: Scalars["DateTime"]["output"];
  /**
   * The document the job operates on. Empty for a job this server does not know,
   * which then comes back FAILED with "Job not found".
   */
  readonly documentId: Scalars["String"]["output"];
  readonly error?: Maybe<Scalars["String"]["output"]>;
  /** The error's class name, such as `DocumentAlreadyExistsError`, when it failed. */
  readonly errorName?: Maybe<Scalars["String"]["output"]>;
  readonly id: Scalars["String"]["output"];
  readonly meta: JobBatchMeta;
  /**
   * What the job produced, once it has produced anything. Null until then, which
   * is the state every job is in when it is handed back from a submission.
   */
  readonly result?: Maybe<Scalars["JSONObject"]["output"]>;
  readonly status: Scalars["String"]["output"];
};

export type MoveRelationshipResult = {
  readonly source: PhDocument;
  readonly target: PhDocument;
};

export type Mutation = {
  readonly addRelationship: PhDocument;
  readonly addRemoteDrive: Remote;
  readonly combineIndexBarriers: ReactorWriteBarrier;
  readonly createDocument: PhDocument;
  readonly createDocumentWithBarrier: ReactorCreateReceipt;
  readonly createEmptyDocument: PhDocument;
  readonly deleteDocument: Scalars["Boolean"]["output"];
  readonly deleteDocumentWithBarrier: ReactorWriteBarrier;
  readonly deleteDocuments: Scalars["Boolean"]["output"];
  /**
   * Applies actions to a document and waits for the result.
   *
   * Each action is coerced against `ActionInput`, so one missing a field the wire
   * declares is refused before any work starts. The id in particular: it is hashed
   * into the operation id and replay dedupes by it, so an action without one is
   * stored under an operation id shared by every id-less operation on the same
   * document, scope and branch.
   *
   * Named for `IReactorClient.execute`, which this is the wire form of. `branch`
   * defaults to `main`.
   */
  readonly execute: PhDocument;
  /**
   * Submits actions to a document and returns the job that will apply them.
   *
   * Coerced exactly as `execute` is, so a malformed action is refused here rather
   * than surfacing later as a failed job. Returns the job rather than only its id,
   * so a caller has the status and the creation time it would otherwise have to
   * ask for; `result` is null until the job produces one.
   */
  readonly executeAsync: JobInfo;
  /**
   * Applies multiple mutation jobs in dependency order and waits for all of them,
   * the wire form of `IReactorClient.executeBatch`. Each job's actions are coerced
   * against `ActionInput` exactly as `execute` is, so client-signed actions pass
   * through unchanged, and `dependsOn` orders the jobs. It is synchronous: the jobs
   * are applied and awaited before the result returns, so every returned `JobInfo`
   * is a completed one rather than the pending receipt the in-process reactor hands
   * back. A batch is ordering, not a transaction: each job commits on its own, and
   * a failed job still releases the jobs that depend on it, so any job, before or
   * after a failure, may have committed. A failed job is therefore returned as a
   * FAILED entry with its `error` and `errorName`, beside the final state of every
   * other job, rather than failing the mutation. The mutation itself fails only
   * when no job state can be reported.
   *
   * A job carrying `CREATE_DOCUMENT` must be the batch's only job, with the create
   * as its first action naming the job's document. Its other actions may only be
   * an `UPGRADE_DOCUMENT` of the new document and `ADD_RELATIONSHIP`s targeting
   * it. It is authorized like `createDocument`: write on every source of those
   * relationships, or the right to create when there is none.
   */
  readonly executeBatch: BatchExecutionResult;
  readonly moveRelationship: MoveRelationshipResult;
  /** @deprecated Use execute. Actions here are untyped, so a malformed one is refused by a hand-written check rather than by the schema, and `view.scopes` is accepted but ignored. */
  readonly mutateDocument: PhDocument;
  /** @deprecated Use executeAsync, which is typed and returns the job rather than only its id. */
  readonly mutateDocumentAsync: Scalars["String"]["output"];
  readonly publishDrive: Remote;
  readonly pushSyncEnvelopes: Scalars["Boolean"]["output"];
  readonly removeRelationship: PhDocument;
  readonly removeRemoteDrive: Scalars["Boolean"]["output"];
  readonly renameDocument: PhDocument;
  readonly setPreferredEditor: PhDocument;
  readonly syncSessionApproval: SyncSession;
  readonly touchChannel: TouchChannelResult;
  readonly updateRelationship: PhDocument;
};

export type MutationAddRelationshipArgs = {
  branch?: InputMaybe<Scalars["String"]["input"]>;
  metadata?: InputMaybe<Scalars["JSONObject"]["input"]>;
  relationshipType: Scalars["String"]["input"];
  sourceIdOrSlug?: InputMaybe<Scalars["String"]["input"]>;
  sourceIdentifier?: InputMaybe<Scalars["String"]["input"]>;
  targetIdOrSlug?: InputMaybe<Scalars["String"]["input"]>;
  targetIdentifier?: InputMaybe<Scalars["String"]["input"]>;
};

export type MutationAddRemoteDriveArgs = {
  url: Scalars["String"]["input"];
};

export type MutationCombineIndexBarriersArgs = {
  formatVersion: Scalars["Int"]["input"];
  references: ReadonlyArray<Scalars["String"]["input"]>;
};

export type MutationCreateDocumentArgs = {
  document: Scalars["JSONObject"]["input"];
  parentIdOrSlug?: InputMaybe<Scalars["String"]["input"]>;
  parentIdentifier?: InputMaybe<Scalars["String"]["input"]>;
};

export type MutationCreateDocumentWithBarrierArgs = {
  document: Scalars["JSONObject"]["input"];
  parentIdOrSlug?: InputMaybe<Scalars["String"]["input"]>;
};

export type MutationCreateEmptyDocumentArgs = {
  documentType: Scalars["String"]["input"];
  parentIdOrSlug?: InputMaybe<Scalars["String"]["input"]>;
  parentIdentifier?: InputMaybe<Scalars["String"]["input"]>;
};

export type MutationDeleteDocumentArgs = {
  idOrSlug?: InputMaybe<Scalars["String"]["input"]>;
  identifier?: InputMaybe<Scalars["String"]["input"]>;
  propagate?: InputMaybe<PropagationMode>;
  signedDelete?: InputMaybe<ActionInput>;
};

export type MutationDeleteDocumentWithBarrierArgs = {
  idOrSlug: Scalars["String"]["input"];
  propagate?: InputMaybe<PropagationMode>;
  signedDelete?: InputMaybe<ActionInput>;
};

export type MutationDeleteDocumentsArgs = {
  identifiers?: InputMaybe<ReadonlyArray<Scalars["String"]["input"]>>;
  idsOrSlugs?: InputMaybe<ReadonlyArray<Scalars["String"]["input"]>>;
  propagate?: InputMaybe<PropagationMode>;
  signedDeletes?: InputMaybe<ReadonlyArray<ActionInput>>;
};

export type MutationExecuteArgs = {
  actions: ReadonlyArray<ActionInput>;
  branch?: InputMaybe<Scalars["String"]["input"]>;
  documentIdOrSlug?: InputMaybe<Scalars["String"]["input"]>;
  documentIdentifier?: InputMaybe<Scalars["String"]["input"]>;
};

export type MutationExecuteAsyncArgs = {
  actions: ReadonlyArray<ActionInput>;
  branch?: InputMaybe<Scalars["String"]["input"]>;
  documentIdOrSlug?: InputMaybe<Scalars["String"]["input"]>;
  documentIdentifier?: InputMaybe<Scalars["String"]["input"]>;
};

export type MutationExecuteBatchArgs = {
  jobs: ReadonlyArray<ExecutionJobInput>;
};

export type MutationMoveRelationshipArgs = {
  branch?: InputMaybe<Scalars["String"]["input"]>;
  relationshipType: Scalars["String"]["input"];
  sourceParentIdOrSlug?: InputMaybe<Scalars["String"]["input"]>;
  sourceParentIdentifier?: InputMaybe<Scalars["String"]["input"]>;
  targetIdOrSlug?: InputMaybe<Scalars["String"]["input"]>;
  targetIdentifier?: InputMaybe<Scalars["String"]["input"]>;
  targetParentIdOrSlug?: InputMaybe<Scalars["String"]["input"]>;
  targetParentIdentifier?: InputMaybe<Scalars["String"]["input"]>;
};

export type MutationMutateDocumentArgs = {
  actions: ReadonlyArray<Scalars["JSONObject"]["input"]>;
  documentIdentifier: Scalars["String"]["input"];
  view?: InputMaybe<ViewFilterInput>;
};

export type MutationMutateDocumentAsyncArgs = {
  actions: ReadonlyArray<Scalars["JSONObject"]["input"]>;
  documentIdentifier: Scalars["String"]["input"];
  view?: InputMaybe<ViewFilterInput>;
};

export type MutationPublishDriveArgs = {
  url: Scalars["String"]["input"];
};

export type MutationPushSyncEnvelopesArgs = {
  envelopes: ReadonlyArray<SyncEnvelopeInput>;
  peerManifestRevision?: InputMaybe<Scalars["String"]["input"]>;
};

export type MutationRemoveRelationshipArgs = {
  branch?: InputMaybe<Scalars["String"]["input"]>;
  relationshipType: Scalars["String"]["input"];
  sourceIdOrSlug?: InputMaybe<Scalars["String"]["input"]>;
  sourceIdentifier?: InputMaybe<Scalars["String"]["input"]>;
  targetIdOrSlug?: InputMaybe<Scalars["String"]["input"]>;
  targetIdentifier?: InputMaybe<Scalars["String"]["input"]>;
};

export type MutationRemoveRemoteDriveArgs = {
  name: Scalars["String"]["input"];
};

export type MutationRenameDocumentArgs = {
  branch?: InputMaybe<Scalars["String"]["input"]>;
  documentIdOrSlug?: InputMaybe<Scalars["String"]["input"]>;
  documentIdentifier?: InputMaybe<Scalars["String"]["input"]>;
  name: Scalars["String"]["input"];
};

export type MutationSetPreferredEditorArgs = {
  branch?: InputMaybe<Scalars["String"]["input"]>;
  documentIdOrSlug?: InputMaybe<Scalars["String"]["input"]>;
  documentIdentifier?: InputMaybe<Scalars["String"]["input"]>;
  preferredEditor?: InputMaybe<Scalars["String"]["input"]>;
};

export type MutationSyncSessionApprovalArgs = {
  expiresInDays?: InputMaybe<Scalars["Int"]["input"]>;
  host: Scalars["String"]["input"];
};

export type MutationTouchChannelArgs = {
  input: TouchChannelInput;
};

export type MutationUpdateRelationshipArgs = {
  branch?: InputMaybe<Scalars["String"]["input"]>;
  metadata?: InputMaybe<Scalars["JSONObject"]["input"]>;
  relationshipType: Scalars["String"]["input"];
  sourceIdOrSlug?: InputMaybe<Scalars["String"]["input"]>;
  sourceIdentifier?: InputMaybe<Scalars["String"]["input"]>;
  targetIdOrSlug?: InputMaybe<Scalars["String"]["input"]>;
  targetIdentifier?: InputMaybe<Scalars["String"]["input"]>;
};

export type OperationContext = {
  readonly branch: Scalars["String"]["output"];
  readonly documentId: Scalars["String"]["output"];
  readonly documentType: Scalars["String"]["output"];
  readonly ordinal: Scalars["Int"]["output"];
  readonly scope: Scalars["String"]["output"];
};

export type OperationContextInput = {
  readonly branch: Scalars["String"]["input"];
  readonly documentId: Scalars["String"]["input"];
  readonly documentType: Scalars["String"]["input"];
  readonly ordinal: Scalars["Int"]["input"];
  readonly scope: Scalars["String"]["input"];
};

export type OperationInput = {
  readonly action: ActionInput;
  readonly deniedReason?: InputMaybe<Scalars["String"]["input"]>;
  readonly error?: InputMaybe<Scalars["String"]["input"]>;
  readonly hash: Scalars["String"]["input"];
  readonly id?: InputMaybe<Scalars["String"]["input"]>;
  readonly index: Scalars["Int"]["input"];
  readonly skip: Scalars["Int"]["input"];
  readonly timestampUtcMs: Scalars["String"]["input"];
};

export type OperationWithContext = {
  readonly context: OperationContext;
  readonly operation: ReactorOperation;
};

export type OperationWithContextInput = {
  readonly context: OperationContextInput;
  readonly operation: OperationInput;
};

export type OperationsFilterInput = {
  readonly actionTypes?: InputMaybe<ReadonlyArray<Scalars["String"]["input"]>>;
  readonly branch?: InputMaybe<Scalars["String"]["input"]>;
  /** @deprecated Use documentIdOrSlug. */
  readonly documentId?: InputMaybe<Scalars["String"]["input"]>;
  readonly documentIdOrSlug?: InputMaybe<Scalars["String"]["input"]>;
  readonly scopes?: InputMaybe<ReadonlyArray<Scalars["String"]["input"]>>;
  readonly sinceRevision?: InputMaybe<Scalars["Int"]["input"]>;
  readonly timestampFrom?: InputMaybe<Scalars["String"]["input"]>;
  readonly timestampTo?: InputMaybe<Scalars["String"]["input"]>;
};

export type PhDocument = {
  readonly createdAtUtcIso: Scalars["DateTime"]["output"];
  readonly documentType: Scalars["String"]["output"];
  readonly id: Scalars["String"]["output"];
  readonly lastModifiedAtUtcIso: Scalars["DateTime"]["output"];
  readonly meta?: Maybe<Scalars["JSONObject"]["output"]>;
  readonly name: Scalars["String"]["output"];
  readonly operations?: Maybe<ReactorOperationResultPage>;
  readonly preferredEditor?: Maybe<Scalars["String"]["output"]>;
  readonly protocolVersions?: Maybe<Scalars["JSONObject"]["output"]>;
  readonly revisionsList: ReadonlyArray<Revision>;
  readonly slug?: Maybe<Scalars["String"]["output"]>;
  readonly state: Scalars["JSONObject"]["output"];
};

export type PhDocumentOperationsArgs = {
  filter?: InputMaybe<DocumentOperationsFilterInput>;
  paging?: InputMaybe<PagingInput>;
};

export type PhDocumentResultPage = {
  readonly cursor?: Maybe<Scalars["String"]["output"]>;
  readonly hasNextPage: Scalars["Boolean"]["output"];
  readonly hasPreviousPage: Scalars["Boolean"]["output"];
  readonly items: ReadonlyArray<PhDocument>;
};

export type PagingInput = {
  readonly cursor?: InputMaybe<Scalars["String"]["input"]>;
  readonly limit?: InputMaybe<Scalars["Int"]["input"]>;
  readonly offset?: InputMaybe<Scalars["Int"]["input"]>;
};

export type PeerAgreement = {
  readonly collectionId: Scalars["String"]["output"];
  readonly limitedBy: ReadonlyArray<PeerAgreementLimit>;
  readonly local: Scalars["JSONObject"]["output"];
  readonly members: ReadonlyArray<PeerAgreementMember>;
};

export type PeerAgreementLimit = {
  readonly protocol: Scalars["String"]["output"];
  readonly remoteNames: ReadonlyArray<Scalars["String"]["output"]>;
};

export type PeerAgreementMember = {
  readonly announced: Scalars["Boolean"]["output"];
  readonly features: Scalars["JSONObject"]["output"];
  readonly protocols: Scalars["JSONObject"]["output"];
  readonly remoteName: Scalars["String"]["output"];
};

export type PollSyncEnvelopesResult = {
  readonly ackOrdinal: Scalars["Int"]["output"];
  readonly deadLetters: ReadonlyArray<DeadLetterInfo>;
  readonly envelopes: ReadonlyArray<SyncEnvelope>;
  readonly hasMore: Scalars["Boolean"]["output"];
  readonly manifestRevision?: Maybe<Scalars["String"]["output"]>;
  readonly peerManifestRevision?: Maybe<Scalars["String"]["output"]>;
};

export enum PropagationMode {
  Cascade = "CASCADE",
  Orphan = "ORPHAN",
}

export type Query = {
  readonly createDefaults: CreateDefaults;
  readonly document?: Maybe<DocumentWithChildren>;
  readonly documentIncomingRelationshipEdges: DocumentRelationshipResultPage;
  readonly documentIncomingRelationships: PhDocumentResultPage;
  readonly documentModels: DocumentModelResultPage;
  readonly documentOperations: ReactorOperationResultPage;
  readonly documentOutgoingRelationshipEdges: DocumentRelationshipResultPage;
  readonly documentOutgoingRelationships: PhDocumentResultPage;
  readonly documentServed: Scalars["Boolean"]["output"];
  readonly driveDescendants: ReadonlyArray<DriveNode>;
  readonly driveNode?: Maybe<DriveNode>;
  readonly driveNodes: DriveNodePage;
  /**
   * Predicts whether the calling subject would be admitted to execute each of a
   * set of candidate operations, without submitting any of them. A UI asks this to
   * disable a control rather than offer an action that fails on submit.
   *
   * The answer is a prediction, not a promise:
   *
   * - Real admission compiles an append condition over everything it read and the
   *   store enforces it at write time. A preflight reads no future, so a policy
   *   change landing between this answer and the submit changes the verdict. The
   *   submit path stays the only authority.
   * - The verdict is evaluated at the stream heads, so it is correct for a
   *   candidate about to be submitted. A backdated submission is out of contract;
   *   the reactor decides that one by position.
   * - A candidate whose verdict depends on its input has to carry that input, since
   *   a conditional grant reads it.
   *
   * The subject is the authenticated caller and cannot be named in the request:
   * answering for an arbitrary subject would disclose what a policy grants
   * somebody else. It carries both the caller's address and the did:key of the app
   * instance whose token authenticated the request, so a policy naming either
   * matches the same principal the write path presents.
   *
   * Requires the reactor's authEnforcement feature flag. Without it the reactor
   * holds no decision model, so this fails with extensions.code
   * AUTH_EVALUATION_UNSUPPORTED rather than guessing.
   */
  readonly evaluateActions: ActionEvaluations;
  readonly explainIndex: Scalars["JSONObject"]["output"];
  readonly findDocuments: PhDocumentResultPage;
  readonly inspectIndexes: Scalars["JSONObject"]["output"];
  readonly jobStatus?: Maybe<JobInfo>;
  readonly peerAgreement: PeerAgreement;
  /**
   * Polls for sync envelopes from a channel.
   *
   * An operation stored before the API required an action id cannot be
   * represented by this schema, and rather than serving a partial response beside
   * a bare non-null violation, this fails with extensions.code
   * MALFORMED_STORED_OPERATION naming the operation. That code means the failure
   * is worth polling through: the document holding the operation needs repairing,
   * but the channel serves every other document, and a peer that stopped polling
   * would stop receiving those too.
   */
  readonly pollSyncEnvelopes: PollSyncEnvelopesResult;
  readonly queryIndex: ReactorIndexPage;
  readonly remotes: ReadonlyArray<Remote>;
  readonly syncHolds: ReadonlyArray<SyncHold>;
  readonly syncSessionStatus: SyncSession;
  readonly undoRedoTargets: UndoRedoTargets;
};

export type QueryCreateDefaultsArgs = {
  documentType?: InputMaybe<Scalars["String"]["input"]>;
  parentIdOrSlug?: InputMaybe<Scalars["String"]["input"]>;
};

export type QueryDocumentArgs = {
  consistency?: InputMaybe<ConsistencyTokenInput>;
  idOrSlug?: InputMaybe<Scalars["String"]["input"]>;
  identifier?: InputMaybe<Scalars["String"]["input"]>;
  view?: InputMaybe<ViewFilterInput>;
};

export type QueryDocumentIncomingRelationshipEdgesArgs = {
  consistency?: InputMaybe<ConsistencyTokenInput>;
  paging?: InputMaybe<PagingInput>;
  relationshipType?: InputMaybe<Scalars["String"]["input"]>;
  targetIdOrSlug?: InputMaybe<Scalars["String"]["input"]>;
  targetIdentifier?: InputMaybe<Scalars["String"]["input"]>;
  view?: InputMaybe<ViewFilterInput>;
};

export type QueryDocumentIncomingRelationshipsArgs = {
  consistency?: InputMaybe<ConsistencyTokenInput>;
  paging?: InputMaybe<PagingInput>;
  relationshipType: Scalars["String"]["input"];
  targetIdOrSlug?: InputMaybe<Scalars["String"]["input"]>;
  targetIdentifier?: InputMaybe<Scalars["String"]["input"]>;
  view?: InputMaybe<ViewFilterInput>;
};

export type QueryDocumentModelsArgs = {
  namespace?: InputMaybe<Scalars["String"]["input"]>;
  paging?: InputMaybe<PagingInput>;
};

export type QueryDocumentOperationsArgs = {
  filter: OperationsFilterInput;
  paging?: InputMaybe<PagingInput>;
};

export type QueryDocumentOutgoingRelationshipEdgesArgs = {
  consistency?: InputMaybe<ConsistencyTokenInput>;
  paging?: InputMaybe<PagingInput>;
  relationshipType?: InputMaybe<Scalars["String"]["input"]>;
  sourceIdOrSlug?: InputMaybe<Scalars["String"]["input"]>;
  sourceIdentifier?: InputMaybe<Scalars["String"]["input"]>;
  view?: InputMaybe<ViewFilterInput>;
};

export type QueryDocumentOutgoingRelationshipsArgs = {
  consistency?: InputMaybe<ConsistencyTokenInput>;
  paging?: InputMaybe<PagingInput>;
  relationshipType: Scalars["String"]["input"];
  sourceIdOrSlug?: InputMaybe<Scalars["String"]["input"]>;
  sourceIdentifier?: InputMaybe<Scalars["String"]["input"]>;
  view?: InputMaybe<ViewFilterInput>;
};

export type QueryDocumentServedArgs = {
  idOrSlug: Scalars["String"]["input"];
  view?: InputMaybe<ViewFilterInput>;
};

export type QueryDriveDescendantsArgs = {
  driveId: Scalars["ID"]["input"];
  root: Scalars["ID"]["input"];
};

export type QueryDriveNodeArgs = {
  driveId: Scalars["ID"]["input"];
  id: Scalars["ID"]["input"];
};

export type QueryDriveNodesArgs = {
  driveId: Scalars["ID"]["input"];
  kind?: InputMaybe<DriveNodeKind>;
  paging?: InputMaybe<PagingInput>;
  parentFolder?: InputMaybe<Scalars["ID"]["input"]>;
};

export type QueryEvaluateActionsArgs = {
  branch?: InputMaybe<Scalars["String"]["input"]>;
  candidates: ReadonlyArray<ActionCandidateInput>;
  documentIdOrSlug?: InputMaybe<Scalars["String"]["input"]>;
  documentIdentifier?: InputMaybe<Scalars["String"]["input"]>;
};

export type QueryExplainIndexArgs = {
  probe?: InputMaybe<ReactorIndexProbe>;
  request: ReactorIndexRequest;
};

export type QueryFindDocumentsArgs = {
  consistency?: InputMaybe<ConsistencyTokenInput>;
  paging?: InputMaybe<PagingInput>;
  search?: InputMaybe<SearchFilterInput>;
  view?: InputMaybe<ViewFilterInput>;
};

export type QueryInspectIndexesArgs = {
  formatVersion: Scalars["Int"]["input"];
};

export type QueryJobStatusArgs = {
  jobId: Scalars["String"]["input"];
};

export type QueryPeerAgreementArgs = {
  collectionId: Scalars["String"]["input"];
};

export type QueryPollSyncEnvelopesArgs = {
  channelId: Scalars["String"]["input"];
  manifestRevision?: InputMaybe<Scalars["String"]["input"]>;
  outboxAck: Scalars["Int"]["input"];
  outboxLatest: Scalars["Int"]["input"];
  refusals?: InputMaybe<ReadonlyArray<SyncRefusalInput>>;
};

export type QueryQueryIndexArgs = {
  request: ReactorIndexRequest;
};

export type QuerySyncHoldsArgs = {
  documentId?: InputMaybe<Scalars["String"]["input"]>;
  remoteName?: InputMaybe<Scalars["String"]["input"]>;
};

export type QueryUndoRedoTargetsArgs = {
  branch?: InputMaybe<Scalars["String"]["input"]>;
  documentIdOrSlug: Scalars["String"]["input"];
  scope?: InputMaybe<Scalars["String"]["input"]>;
};

export type ReactorCreateReceipt = {
  readonly document: PhDocument;
  readonly indexBarrier?: Maybe<Scalars["String"]["output"]>;
};

/** Exactly one owner: a model version or a package. */
export type ReactorIndexId = {
  readonly documentType?: InputMaybe<Scalars["String"]["input"]>;
  readonly name: Scalars["String"]["input"];
  readonly packageName?: InputMaybe<Scalars["String"]["input"]>;
  readonly version?: InputMaybe<Scalars["Int"]["input"]>;
};

export type ReactorIndexPage = {
  readonly coverage: Scalars["String"]["output"];
  readonly nextCursor?: Maybe<Scalars["String"]["output"]>;
  readonly partial: Scalars["Boolean"]["output"];
  readonly ranking?: Maybe<Scalars["JSONObject"]["output"]>;
  readonly results: ReadonlyArray<Scalars["JSONObject"]["output"]>;
};

export type ReactorIndexProbe = {
  readonly arm?: InputMaybe<Scalars["Int"]["input"]>;
  readonly documentId: Scalars["String"]["input"];
};

/** The host resolves the public ID. Options must match its admitted signature. */
export type ReactorIndexRequest = {
  readonly consistencyToken?: InputMaybe<Scalars["String"]["input"]>;
  readonly formatVersion: Scalars["Int"]["input"];
  readonly id: ReactorIndexId;
  readonly kind: Scalars["String"]["input"];
  readonly options: Scalars["JSONObject"]["input"];
  readonly planDigest: Scalars["String"]["input"];
};

/** An initial authorized page, then at most one data-free invalidation. */
export type ReactorIndexUpdate = {
  readonly invalidated: Scalars["Boolean"]["output"];
  readonly page?: Maybe<ReactorIndexPage>;
};

export type ReactorOperation = {
  readonly action: Action;
  readonly deniedReason?: Maybe<Scalars["String"]["output"]>;
  readonly error?: Maybe<Scalars["String"]["output"]>;
  readonly hash: Scalars["String"]["output"];
  readonly id?: Maybe<Scalars["String"]["output"]>;
  readonly index: Scalars["Int"]["output"];
  readonly skip: Scalars["Int"]["output"];
  readonly timestampUtcMs: Scalars["String"]["output"];
};

export type ReactorOperationResultPage = {
  readonly cursor?: Maybe<Scalars["String"]["output"]>;
  readonly hasNextPage: Scalars["Boolean"]["output"];
  readonly hasPreviousPage: Scalars["Boolean"]["output"];
  readonly items: ReadonlyArray<ReactorOperation>;
};

export type ReactorSigner = {
  readonly app?: Maybe<ReactorSignerApp>;
  readonly signatures: ReadonlyArray<Scalars["String"]["output"]>;
  readonly user?: Maybe<ReactorSignerUser>;
};

export type ReactorSignerApp = {
  readonly key: Scalars["String"]["output"];
  readonly name: Scalars["String"]["output"];
};

export type ReactorSignerAppInput = {
  readonly key: Scalars["String"]["input"];
  readonly name: Scalars["String"]["input"];
};

export type ReactorSignerInput = {
  readonly app?: InputMaybe<ReactorSignerAppInput>;
  readonly signatures: ReadonlyArray<Scalars["String"]["input"]>;
  readonly user?: InputMaybe<ReactorSignerUserInput>;
};

export type ReactorSignerUser = {
  readonly address: Scalars["String"]["output"];
  readonly chainId: Scalars["Int"]["output"];
  readonly networkId: Scalars["String"]["output"];
};

export type ReactorSignerUserInput = {
  readonly address: Scalars["String"]["input"];
  readonly chainId: Scalars["Int"]["input"];
  readonly networkId: Scalars["String"]["input"];
};

export type ReactorWriteBarrier = {
  readonly indexBarrier?: Maybe<Scalars["String"]["output"]>;
};

/** A sync remote of this host: one drive collection synced with one peer. */
export type Remote = {
  readonly collectionId: Scalars["String"]["output"];
  readonly deadLetters: Scalars["Int"]["output"];
  readonly error?: Maybe<Scalars["String"]["output"]>;
  readonly lastSyncedAtUtcMs?: Maybe<Scalars["String"]["output"]>;
  readonly name: Scalars["String"]["output"];
  readonly peerSeenAtUtcMs?: Maybe<Scalars["String"]["output"]>;
  readonly state: Scalars["String"]["output"];
  readonly url?: Maybe<Scalars["String"]["output"]>;
};

export type RemoteCursor = {
  readonly cursorOrdinal: Scalars["Int"]["output"];
  readonly lastSyncedAtUtcMs?: Maybe<Scalars["String"]["output"]>;
  readonly remoteName: Scalars["String"]["output"];
};

export type RemoteCursorInput = {
  readonly cursorOrdinal: Scalars["Int"]["input"];
  readonly lastSyncedAtUtcMs?: InputMaybe<Scalars["String"]["input"]>;
  readonly remoteName: Scalars["String"]["input"];
};

export type RemoteFilterInput = {
  readonly branch: Scalars["String"]["input"];
  readonly documentId: ReadonlyArray<Scalars["String"]["input"]>;
  readonly scope: ReadonlyArray<Scalars["String"]["input"]>;
};

export type Revision = {
  readonly revision: Scalars["Int"]["output"];
  readonly scope: Scalars["String"]["output"];
};

export type SearchFilterInput = {
  /** @deprecated Ignored. Filter by type or parentId. */
  readonly identifiers?: InputMaybe<ReadonlyArray<Scalars["String"]["input"]>>;
  readonly parentId?: InputMaybe<Scalars["String"]["input"]>;
  readonly type?: InputMaybe<Scalars["String"]["input"]>;
};

export type Subscription = {
  readonly documentChanges: DocumentChangeEvent;
  readonly jobChanges: JobChangeEvent;
  readonly subscribeIndex: ReactorIndexUpdate;
};

export type SubscriptionDocumentChangesArgs = {
  search?: InputMaybe<SearchFilterInput>;
  view?: InputMaybe<ViewFilterInput>;
};

export type SubscriptionJobChangesArgs = {
  jobId: Scalars["String"]["input"];
};

export type SubscriptionSubscribeIndexArgs = {
  request: ReactorIndexRequest;
};

export type SyncEnvelope = {
  readonly channelMeta: ChannelMeta;
  readonly cursor?: Maybe<RemoteCursor>;
  readonly dependsOn?: Maybe<ReadonlyArray<Scalars["String"]["output"]>>;
  readonly key?: Maybe<Scalars["String"]["output"]>;
  readonly operations?: Maybe<ReadonlyArray<OperationWithContext>>;
  readonly type: SyncEnvelopeType;
};

export type SyncEnvelopeInput = {
  readonly channelMeta: ChannelMetaInput;
  readonly cursor?: InputMaybe<RemoteCursorInput>;
  readonly dependsOn?: InputMaybe<ReadonlyArray<Scalars["String"]["input"]>>;
  readonly key?: InputMaybe<Scalars["String"]["input"]>;
  readonly operations?: InputMaybe<ReadonlyArray<OperationWithContextInput>>;
  readonly type: SyncEnvelopeType;
};

export enum SyncEnvelopeType {
  Ack = "ACK",
  Operations = "OPERATIONS",
}

export type SyncHold = {
  readonly branch: Scalars["String"]["output"];
  readonly documentId: Scalars["String"]["output"];
  readonly heldAtUtcMs: Scalars["String"]["output"];
  readonly reason: SyncHoldReason;
  readonly remoteName: Scalars["String"]["output"];
};

export type SyncHoldReason = {
  readonly peerSupports: ReadonlyArray<Scalars["Int"]["output"]>;
  readonly protocol: Scalars["String"]["output"];
  readonly version: Scalars["Int"]["output"];
};

export type SyncRefusalInput = {
  readonly branch: Scalars["String"]["input"];
  readonly documentId: Scalars["String"]["input"];
  readonly kind?: InputMaybe<Scalars["String"]["input"]>;
};

export type SyncSession = {
  readonly address?: Maybe<Scalars["String"]["output"]>;
  readonly appDid?: Maybe<Scalars["String"]["output"]>;
  readonly approvalUrl?: Maybe<Scalars["String"]["output"]>;
  readonly code?: Maybe<Scalars["String"]["output"]>;
  readonly expirationDate?: Maybe<Scalars["String"]["output"]>;
  readonly host?: Maybe<Scalars["String"]["output"]>;
  readonly label: Scalars["String"]["output"];
  readonly reason?: Maybe<Scalars["String"]["output"]>;
  readonly renewal?: Maybe<Scalars["String"]["output"]>;
  readonly status: Scalars["String"]["output"];
};

export type TouchChannelInput = {
  readonly collectionId: Scalars["String"]["input"];
  readonly filter: RemoteFilterInput;
  readonly id: Scalars["String"]["input"];
  readonly manifest?: InputMaybe<Scalars["JSONObject"]["input"]>;
  readonly name: Scalars["String"]["input"];
  readonly sinceTimestampUtcMs: Scalars["String"]["input"];
};

export type TouchChannelResult = {
  readonly ackOrdinal: Scalars["Int"]["output"];
  readonly manifest?: Maybe<Scalars["JSONObject"]["output"]>;
  readonly success: Scalars["Boolean"]["output"];
};

export type UndoRedoTargets = {
  readonly redoTarget?: Maybe<Scalars["String"]["output"]>;
  readonly undoTarget?: Maybe<Scalars["String"]["output"]>;
};

export type ViewFilterInput = {
  readonly branch?: InputMaybe<Scalars["String"]["input"]>;
  readonly scopes?: InputMaybe<ReadonlyArray<Scalars["String"]["input"]>>;
};

/** One possible value for a given Enum. Enum values are unique values, not a placeholder for a string or numeric value. However an Enum value is returned in a JSON response as a string. */
export type __EnumValue = {
  readonly name: Scalars["String"]["output"];
  readonly description?: Maybe<Scalars["String"]["output"]>;
  readonly isDeprecated: Scalars["Boolean"]["output"];
  readonly deprecationReason?: Maybe<Scalars["String"]["output"]>;
};

/** Object and Interface types are described by a list of Fields, each of which has a name, potentially a list of arguments, and a return type. */
export type __Field = {
  readonly name: Scalars["String"]["output"];
  readonly description?: Maybe<Scalars["String"]["output"]>;
  readonly args: ReadonlyArray<__InputValue>;
  readonly type: __Type;
  readonly isDeprecated: Scalars["Boolean"]["output"];
  readonly deprecationReason?: Maybe<Scalars["String"]["output"]>;
};

/** Object and Interface types are described by a list of Fields, each of which has a name, potentially a list of arguments, and a return type. */
export type __FieldArgsArgs = {
  includeDeprecated?: InputMaybe<Scalars["Boolean"]["input"]>;
};

/** Arguments provided to Fields or Directives and the input fields of an InputObject are represented as Input Values which describe their type and optionally a default value. */
export type __InputValue = {
  readonly name: Scalars["String"]["output"];
  readonly description?: Maybe<Scalars["String"]["output"]>;
  readonly type: __Type;
  /** A GraphQL-formatted string representing the default value for this input value. */
  readonly defaultValue?: Maybe<Scalars["String"]["output"]>;
  readonly isDeprecated: Scalars["Boolean"]["output"];
  readonly deprecationReason?: Maybe<Scalars["String"]["output"]>;
};

/**
 * The fundamental unit of any GraphQL Schema is the type. There are many kinds of types in GraphQL as represented by the `__TypeKind` enum.
 *
 * Depending on the kind of a type, certain fields describe information about that type. Scalar types provide no information beyond a name, description and optional `specifiedByURL`, while Enum types provide their values. Object and Interface types provide the fields they describe. Abstract types, Union and Interface, provide the Object types possible at runtime. List and NonNull types compose other types.
 */
export type __Type = {
  readonly kind: __TypeKind;
  readonly name?: Maybe<Scalars["String"]["output"]>;
  readonly description?: Maybe<Scalars["String"]["output"]>;
  readonly specifiedByURL?: Maybe<Scalars["String"]["output"]>;
  readonly fields?: Maybe<ReadonlyArray<__Field>>;
  readonly interfaces?: Maybe<ReadonlyArray<__Type>>;
  readonly possibleTypes?: Maybe<ReadonlyArray<__Type>>;
  readonly enumValues?: Maybe<ReadonlyArray<__EnumValue>>;
  readonly inputFields?: Maybe<ReadonlyArray<__InputValue>>;
  readonly ofType?: Maybe<__Type>;
  readonly isOneOf?: Maybe<Scalars["Boolean"]["output"]>;
};

/**
 * The fundamental unit of any GraphQL Schema is the type. There are many kinds of types in GraphQL as represented by the `__TypeKind` enum.
 *
 * Depending on the kind of a type, certain fields describe information about that type. Scalar types provide no information beyond a name, description and optional `specifiedByURL`, while Enum types provide their values. Object and Interface types provide the fields they describe. Abstract types, Union and Interface, provide the Object types possible at runtime. List and NonNull types compose other types.
 */
export type __TypeFieldsArgs = {
  includeDeprecated?: InputMaybe<Scalars["Boolean"]["input"]>;
};

/**
 * The fundamental unit of any GraphQL Schema is the type. There are many kinds of types in GraphQL as represented by the `__TypeKind` enum.
 *
 * Depending on the kind of a type, certain fields describe information about that type. Scalar types provide no information beyond a name, description and optional `specifiedByURL`, while Enum types provide their values. Object and Interface types provide the fields they describe. Abstract types, Union and Interface, provide the Object types possible at runtime. List and NonNull types compose other types.
 */
export type __TypeEnumValuesArgs = {
  includeDeprecated?: InputMaybe<Scalars["Boolean"]["input"]>;
};

/**
 * The fundamental unit of any GraphQL Schema is the type. There are many kinds of types in GraphQL as represented by the `__TypeKind` enum.
 *
 * Depending on the kind of a type, certain fields describe information about that type. Scalar types provide no information beyond a name, description and optional `specifiedByURL`, while Enum types provide their values. Object and Interface types provide the fields they describe. Abstract types, Union and Interface, provide the Object types possible at runtime. List and NonNull types compose other types.
 */
export type __TypeInputFieldsArgs = {
  includeDeprecated?: InputMaybe<Scalars["Boolean"]["input"]>;
};

/** An enum describing what kind of type a given `__Type` is. */
export enum __TypeKind {
  /** Indicates this type is a scalar. */
  Scalar = "SCALAR",
  /** Indicates this type is an object. `fields` and `interfaces` are valid fields. */
  Object = "OBJECT",
  /** Indicates this type is an interface. `fields`, `interfaces`, and `possibleTypes` are valid fields. */
  Interface = "INTERFACE",
  /** Indicates this type is a union. `possibleTypes` is a valid field. */
  Union = "UNION",
  /** Indicates this type is an enum. `enumValues` is a valid field. */
  Enum = "ENUM",
  /** Indicates this type is an input object. `inputFields` is a valid field. */
  InputObject = "INPUT_OBJECT",
  /** Indicates this type is a list. `ofType` is a valid field. */
  List = "LIST",
  /** Indicates this type is a non-null. `ofType` is a valid field. */
  NonNull = "NON_NULL",
}

export type PhDocumentFieldsFragment = {
  readonly id: string;
  readonly slug?: string | null | undefined;
  readonly name: string;
  readonly documentType: string;
  readonly meta?: NonNullable<unknown> | null | undefined;
  readonly protocolVersions?: NonNullable<unknown> | null | undefined;
  readonly state: NonNullable<unknown>;
  readonly createdAtUtcIso: string | Date;
  readonly lastModifiedAtUtcIso: string | Date;
  readonly revisionsList: ReadonlyArray<{
    readonly scope: string;
    readonly revision: number;
  }>;
};

export type DocumentRelationshipFieldsFragment = {
  readonly sourceId: string;
  readonly targetId: string;
  readonly relationshipType: string;
  readonly metadata?: NonNullable<unknown> | null | undefined;
  readonly createdAt: string | Date;
  readonly updatedAt: string | Date;
};

export type GetDocumentModelsQueryVariables = Exact<{
  namespace?: InputMaybe<Scalars["String"]["input"]>;
  paging?: InputMaybe<PagingInput>;
}>;

export type GetDocumentModelsQuery = {
  readonly documentModels: {
    readonly hasNextPage: boolean;
    readonly hasPreviousPage: boolean;
    readonly cursor?: string | null | undefined;
    readonly items: ReadonlyArray<{
      readonly id: string;
      readonly name: string;
      readonly namespace?: string | null | undefined;
      readonly version?: string | null | undefined;
      readonly specification: NonNullable<unknown>;
    }>;
  };
};

export type GetDocumentQueryVariables = Exact<{
  idOrSlug: Scalars["String"]["input"];
  view?: InputMaybe<ViewFilterInput>;
}>;

export type GetDocumentQuery = {
  readonly document?:
    | {
        readonly childIds: ReadonlyArray<string>;
        readonly document: {
          readonly id: string;
          readonly slug?: string | null | undefined;
          readonly name: string;
          readonly documentType: string;
          readonly meta?: NonNullable<unknown> | null | undefined;
          readonly protocolVersions?: NonNullable<unknown> | null | undefined;
          readonly state: NonNullable<unknown>;
          readonly createdAtUtcIso: string | Date;
          readonly lastModifiedAtUtcIso: string | Date;
          readonly revisionsList: ReadonlyArray<{
            readonly scope: string;
            readonly revision: number;
          }>;
        };
      }
    | null
    | undefined;
};

export type GetDocumentWithOperationsQueryVariables = Exact<{
  idOrSlug: Scalars["String"]["input"];
  view?: InputMaybe<ViewFilterInput>;
  operationsFilter?: InputMaybe<DocumentOperationsFilterInput>;
  operationsPaging?: InputMaybe<PagingInput>;
}>;

export type GetDocumentWithOperationsQuery = {
  readonly document?:
    | {
        readonly childIds: ReadonlyArray<string>;
        readonly document: {
          readonly id: string;
          readonly slug?: string | null | undefined;
          readonly name: string;
          readonly documentType: string;
          readonly meta?: NonNullable<unknown> | null | undefined;
          readonly protocolVersions?: NonNullable<unknown> | null | undefined;
          readonly state: NonNullable<unknown>;
          readonly createdAtUtcIso: string | Date;
          readonly lastModifiedAtUtcIso: string | Date;
          readonly operations?:
            | {
                readonly hasNextPage: boolean;
                readonly hasPreviousPage: boolean;
                readonly cursor?: string | null | undefined;
                readonly items: ReadonlyArray<{
                  readonly index: number;
                  readonly timestampUtcMs: string;
                  readonly hash: string;
                  readonly skip: number;
                  readonly error?: string | null | undefined;
                  readonly deniedReason?: string | null | undefined;
                  readonly id?: string | null | undefined;
                  readonly action: {
                    readonly id: string;
                    readonly type: string;
                    readonly timestampUtcMs: string;
                    readonly input: NonNullable<unknown>;
                    readonly scope: string;
                    readonly context?:
                      | {
                          readonly signer?:
                            | {
                                readonly signatures: ReadonlyArray<string>;
                                readonly user?:
                                  | {
                                      readonly address: string;
                                      readonly networkId: string;
                                      readonly chainId: number;
                                    }
                                  | null
                                  | undefined;
                                readonly app?:
                                  | {
                                      readonly name: string;
                                      readonly key: string;
                                    }
                                  | null
                                  | undefined;
                              }
                            | null
                            | undefined;
                        }
                      | null
                      | undefined;
                  };
                }>;
              }
            | null
            | undefined;
          readonly revisionsList: ReadonlyArray<{
            readonly scope: string;
            readonly revision: number;
          }>;
        };
      }
    | null
    | undefined;
};

export type GetDocumentOutgoingRelationshipsQueryVariables = Exact<{
  sourceIdOrSlug: Scalars["String"]["input"];
  relationshipType: Scalars["String"]["input"];
  view?: InputMaybe<ViewFilterInput>;
  paging?: InputMaybe<PagingInput>;
}>;

export type GetDocumentOutgoingRelationshipsQuery = {
  readonly documentOutgoingRelationships: {
    readonly hasNextPage: boolean;
    readonly hasPreviousPage: boolean;
    readonly cursor?: string | null | undefined;
    readonly items: ReadonlyArray<{
      readonly id: string;
      readonly slug?: string | null | undefined;
      readonly name: string;
      readonly documentType: string;
      readonly meta?: NonNullable<unknown> | null | undefined;
      readonly protocolVersions?: NonNullable<unknown> | null | undefined;
      readonly state: NonNullable<unknown>;
      readonly createdAtUtcIso: string | Date;
      readonly lastModifiedAtUtcIso: string | Date;
      readonly revisionsList: ReadonlyArray<{
        readonly scope: string;
        readonly revision: number;
      }>;
    }>;
  };
};

export type GetDocumentIncomingRelationshipsQueryVariables = Exact<{
  targetIdOrSlug: Scalars["String"]["input"];
  relationshipType: Scalars["String"]["input"];
  view?: InputMaybe<ViewFilterInput>;
  paging?: InputMaybe<PagingInput>;
}>;

export type GetDocumentIncomingRelationshipsQuery = {
  readonly documentIncomingRelationships: {
    readonly hasNextPage: boolean;
    readonly hasPreviousPage: boolean;
    readonly cursor?: string | null | undefined;
    readonly items: ReadonlyArray<{
      readonly id: string;
      readonly slug?: string | null | undefined;
      readonly name: string;
      readonly documentType: string;
      readonly meta?: NonNullable<unknown> | null | undefined;
      readonly protocolVersions?: NonNullable<unknown> | null | undefined;
      readonly state: NonNullable<unknown>;
      readonly createdAtUtcIso: string | Date;
      readonly lastModifiedAtUtcIso: string | Date;
      readonly revisionsList: ReadonlyArray<{
        readonly scope: string;
        readonly revision: number;
      }>;
    }>;
  };
};

export type GetDocumentOutgoingRelationshipEdgesQueryVariables = Exact<{
  sourceIdOrSlug: Scalars["String"]["input"];
  relationshipType?: InputMaybe<Scalars["String"]["input"]>;
  view?: InputMaybe<ViewFilterInput>;
  paging?: InputMaybe<PagingInput>;
}>;

export type GetDocumentOutgoingRelationshipEdgesQuery = {
  readonly documentOutgoingRelationshipEdges: {
    readonly hasNextPage: boolean;
    readonly hasPreviousPage: boolean;
    readonly cursor?: string | null | undefined;
    readonly items: ReadonlyArray<{
      readonly sourceId: string;
      readonly targetId: string;
      readonly relationshipType: string;
      readonly metadata?: NonNullable<unknown> | null | undefined;
      readonly createdAt: string | Date;
      readonly updatedAt: string | Date;
    }>;
  };
};

export type GetDocumentIncomingRelationshipEdgesQueryVariables = Exact<{
  targetIdOrSlug: Scalars["String"]["input"];
  relationshipType?: InputMaybe<Scalars["String"]["input"]>;
  view?: InputMaybe<ViewFilterInput>;
  paging?: InputMaybe<PagingInput>;
}>;

export type GetDocumentIncomingRelationshipEdgesQuery = {
  readonly documentIncomingRelationshipEdges: {
    readonly hasNextPage: boolean;
    readonly hasPreviousPage: boolean;
    readonly cursor?: string | null | undefined;
    readonly items: ReadonlyArray<{
      readonly sourceId: string;
      readonly targetId: string;
      readonly relationshipType: string;
      readonly metadata?: NonNullable<unknown> | null | undefined;
      readonly createdAt: string | Date;
      readonly updatedAt: string | Date;
    }>;
  };
};

export type FindDocumentsQueryVariables = Exact<{
  search?: InputMaybe<SearchFilterInput>;
  view?: InputMaybe<ViewFilterInput>;
  paging?: InputMaybe<PagingInput>;
}>;

export type FindDocumentsQuery = {
  readonly findDocuments: {
    readonly hasNextPage: boolean;
    readonly hasPreviousPage: boolean;
    readonly cursor?: string | null | undefined;
    readonly items: ReadonlyArray<{
      readonly id: string;
      readonly slug?: string | null | undefined;
      readonly name: string;
      readonly documentType: string;
      readonly meta?: NonNullable<unknown> | null | undefined;
      readonly protocolVersions?: NonNullable<unknown> | null | undefined;
      readonly state: NonNullable<unknown>;
      readonly createdAtUtcIso: string | Date;
      readonly lastModifiedAtUtcIso: string | Date;
      readonly revisionsList: ReadonlyArray<{
        readonly scope: string;
        readonly revision: number;
      }>;
    }>;
  };
};

export type GetDocumentOperationsQueryVariables = Exact<{
  filter: OperationsFilterInput;
  paging?: InputMaybe<PagingInput>;
}>;

export type GetDocumentOperationsQuery = {
  readonly documentOperations: {
    readonly hasNextPage: boolean;
    readonly hasPreviousPage: boolean;
    readonly cursor?: string | null | undefined;
    readonly items: ReadonlyArray<{
      readonly index: number;
      readonly timestampUtcMs: string;
      readonly hash: string;
      readonly skip: number;
      readonly error?: string | null | undefined;
      readonly deniedReason?: string | null | undefined;
      readonly id?: string | null | undefined;
      readonly action: {
        readonly id: string;
        readonly type: string;
        readonly timestampUtcMs: string;
        readonly input: NonNullable<unknown>;
        readonly scope: string;
        readonly context?:
          | {
              readonly signer?:
                | {
                    readonly signatures: ReadonlyArray<string>;
                    readonly user?:
                      | {
                          readonly address: string;
                          readonly networkId: string;
                          readonly chainId: number;
                        }
                      | null
                      | undefined;
                    readonly app?:
                      | { readonly name: string; readonly key: string }
                      | null
                      | undefined;
                  }
                | null
                | undefined;
            }
          | null
          | undefined;
      };
    }>;
  };
};

export type JobInfoFieldsFragment = {
  readonly id: string;
  readonly documentId: string;
  readonly status: string;
  readonly result?: NonNullable<unknown> | null | undefined;
  readonly error?: string | null | undefined;
  readonly errorName?: string | null | undefined;
  readonly createdAt: string | Date;
  readonly completedAt?: string | Date | null | undefined;
  readonly consistencyToken: {
    readonly version: number;
    readonly createdAtUtcIso: string;
    readonly coordinates: ReadonlyArray<{
      readonly documentId: string;
      readonly scope: string;
      readonly branch: string;
      readonly operationIndex: number;
    }>;
  };
  readonly meta: {
    readonly batchId: string;
    readonly batchJobIds: ReadonlyArray<string>;
  };
};

export type GetJobStatusQueryVariables = Exact<{
  jobId: Scalars["String"]["input"];
}>;

export type GetJobStatusQuery = {
  readonly jobStatus?:
    | {
        readonly id: string;
        readonly documentId: string;
        readonly status: string;
        readonly result?: NonNullable<unknown> | null | undefined;
        readonly error?: string | null | undefined;
        readonly errorName?: string | null | undefined;
        readonly createdAt: string | Date;
        readonly completedAt?: string | Date | null | undefined;
        readonly consistencyToken: {
          readonly version: number;
          readonly createdAtUtcIso: string;
          readonly coordinates: ReadonlyArray<{
            readonly documentId: string;
            readonly scope: string;
            readonly branch: string;
            readonly operationIndex: number;
          }>;
        };
        readonly meta: {
          readonly batchId: string;
          readonly batchJobIds: ReadonlyArray<string>;
        };
      }
    | null
    | undefined;
};

export type GetConsistencyTokenFieldsQueryVariables = Exact<{
  [key: string]: never;
}>;

export type GetConsistencyTokenFieldsQuery = {
  readonly __type?:
    | {
        readonly fields?:
          | ReadonlyArray<{ readonly name: string }>
          | null
          | undefined;
      }
    | null
    | undefined;
  readonly mutations?:
    | {
        readonly fields?:
          | ReadonlyArray<{ readonly name: string }>
          | null
          | undefined;
      }
    | null
    | undefined;
};

export type JobInfoWithBarrierFragment = {
  readonly id: string;
  readonly documentId: string;
  readonly status: string;
  readonly result?: NonNullable<unknown> | null | undefined;
  readonly error?: string | null | undefined;
  readonly errorName?: string | null | undefined;
  readonly createdAt: string | Date;
  readonly completedAt?: string | Date | null | undefined;
  readonly consistencyToken: {
    readonly indexBarrier?: string | null | undefined;
    readonly version: number;
    readonly createdAtUtcIso: string;
    readonly coordinates: ReadonlyArray<{
      readonly documentId: string;
      readonly scope: string;
      readonly branch: string;
      readonly operationIndex: number;
    }>;
  };
  readonly meta: {
    readonly batchId: string;
    readonly batchJobIds: ReadonlyArray<string>;
  };
};

export type GetJobStatusWithBarrierQueryVariables = Exact<{
  jobId: Scalars["String"]["input"];
}>;

export type GetJobStatusWithBarrierQuery = {
  readonly jobStatus?:
    | {
        readonly id: string;
        readonly documentId: string;
        readonly status: string;
        readonly result?: NonNullable<unknown> | null | undefined;
        readonly error?: string | null | undefined;
        readonly errorName?: string | null | undefined;
        readonly createdAt: string | Date;
        readonly completedAt?: string | Date | null | undefined;
        readonly consistencyToken: {
          readonly indexBarrier?: string | null | undefined;
          readonly version: number;
          readonly createdAtUtcIso: string;
          readonly coordinates: ReadonlyArray<{
            readonly documentId: string;
            readonly scope: string;
            readonly branch: string;
            readonly operationIndex: number;
          }>;
        };
        readonly meta: {
          readonly batchId: string;
          readonly batchJobIds: ReadonlyArray<string>;
        };
      }
    | null
    | undefined;
};

export type InspectIndexesQueryVariables = Exact<{
  formatVersion: Scalars["Int"]["input"];
}>;

export type InspectIndexesQuery = {
  readonly inspectIndexes: NonNullable<unknown>;
};

export type ExplainIndexQueryVariables = Exact<{
  request: ReactorIndexRequest;
  probe?: InputMaybe<ReactorIndexProbe>;
}>;

export type ExplainIndexQuery = { readonly explainIndex: NonNullable<unknown> };

export type ReactorIndexPageFieldsFragment = {
  readonly results: ReadonlyArray<NonNullable<unknown>>;
  readonly coverage: string;
  readonly partial: boolean;
  readonly nextCursor?: string | null | undefined;
  readonly ranking?: NonNullable<unknown> | null | undefined;
};

export type QueryIndexQueryVariables = Exact<{
  request: ReactorIndexRequest;
}>;

export type QueryIndexQuery = {
  readonly queryIndex: {
    readonly results: ReadonlyArray<NonNullable<unknown>>;
    readonly coverage: string;
    readonly partial: boolean;
    readonly nextCursor?: string | null | undefined;
    readonly ranking?: NonNullable<unknown> | null | undefined;
  };
};

export type SubscribeIndexSubscriptionVariables = Exact<{
  request: ReactorIndexRequest;
}>;

export type SubscribeIndexSubscription = {
  readonly subscribeIndex: {
    readonly invalidated: boolean;
    readonly page?:
      | {
          readonly results: ReadonlyArray<NonNullable<unknown>>;
          readonly coverage: string;
          readonly partial: boolean;
          readonly nextCursor?: string | null | undefined;
          readonly ranking?: NonNullable<unknown> | null | undefined;
        }
      | null
      | undefined;
  };
};

export type GetDocumentServedQueryVariables = Exact<{
  idOrSlug: Scalars["String"]["input"];
  view?: InputMaybe<ViewFilterInput>;
}>;

export type GetDocumentServedQuery = { readonly documentServed: boolean };

export type GetCreateDefaultsQueryVariables = Exact<{
  parentIdOrSlug?: InputMaybe<Scalars["String"]["input"]>;
}>;

export type GetCreateDefaultsQuery = {
  readonly createDefaults: {
    readonly signaturePolicy: string;
    readonly protocolVersions: NonNullable<unknown>;
  };
};

export type GetCreateProtocolVersionsQueryVariables = Exact<{
  parentIdOrSlug?: InputMaybe<Scalars["String"]["input"]>;
  documentType: Scalars["String"]["input"];
}>;

export type GetCreateProtocolVersionsQuery = {
  readonly createDefaults: { readonly protocolVersions: NonNullable<unknown> };
};

export type GetUndoRedoTargetsQueryVariables = Exact<{
  documentIdOrSlug: Scalars["String"]["input"];
  scope?: InputMaybe<Scalars["String"]["input"]>;
  branch?: InputMaybe<Scalars["String"]["input"]>;
}>;

export type GetUndoRedoTargetsQuery = {
  readonly undoRedoTargets: {
    readonly undoTarget?: string | null | undefined;
    readonly redoTarget?: string | null | undefined;
  };
};

type DriveNodeFields_DriveFileNode_Fragment = {
  readonly id: string;
  readonly driveId: string;
  readonly name: string;
  readonly parentFolder?: string | null | undefined;
  readonly documentType: string;
};

type DriveNodeFields_DriveFolderNode_Fragment = {
  readonly id: string;
  readonly driveId: string;
  readonly name: string;
  readonly parentFolder?: string | null | undefined;
};

export type DriveNodeFieldsFragment =
  | DriveNodeFields_DriveFileNode_Fragment
  | DriveNodeFields_DriveFolderNode_Fragment;

export type GetDriveNodesQueryVariables = Exact<{
  driveId: Scalars["ID"]["input"];
  parentFolder?: InputMaybe<Scalars["ID"]["input"]>;
  paging?: InputMaybe<PagingInput>;
  kind?: InputMaybe<DriveNodeKind>;
}>;

export type GetDriveNodesQuery = {
  readonly driveNodes: {
    readonly nextCursor?: string | null | undefined;
    readonly hasMore: boolean;
    readonly results: ReadonlyArray<
      | {
          readonly id: string;
          readonly driveId: string;
          readonly name: string;
          readonly parentFolder?: string | null | undefined;
          readonly documentType: string;
        }
      | {
          readonly id: string;
          readonly driveId: string;
          readonly name: string;
          readonly parentFolder?: string | null | undefined;
        }
    >;
  };
};

export type GetDriveNodeQueryVariables = Exact<{
  driveId: Scalars["ID"]["input"];
  id: Scalars["ID"]["input"];
}>;

export type GetDriveNodeQuery = {
  readonly driveNode?:
    | {
        readonly id: string;
        readonly driveId: string;
        readonly name: string;
        readonly parentFolder?: string | null | undefined;
        readonly documentType: string;
      }
    | {
        readonly id: string;
        readonly driveId: string;
        readonly name: string;
        readonly parentFolder?: string | null | undefined;
      }
    | null
    | undefined;
};

export type GetDriveDescendantsQueryVariables = Exact<{
  driveId: Scalars["ID"]["input"];
  root: Scalars["ID"]["input"];
}>;

export type GetDriveDescendantsQuery = {
  readonly driveDescendants: ReadonlyArray<
    | {
        readonly id: string;
        readonly driveId: string;
        readonly name: string;
        readonly parentFolder?: string | null | undefined;
        readonly documentType: string;
      }
    | {
        readonly id: string;
        readonly driveId: string;
        readonly name: string;
        readonly parentFolder?: string | null | undefined;
      }
  >;
};

export type EvaluateActionsQueryVariables = Exact<{
  documentIdOrSlug: Scalars["String"]["input"];
  branch?: InputMaybe<Scalars["String"]["input"]>;
  candidates: ReadonlyArray<ActionCandidateInput>;
}>;

export type EvaluateActionsQuery = {
  readonly evaluateActions: {
    readonly allAllowed: boolean;
    readonly anyAllowed: boolean;
    readonly allDenied: boolean;
    readonly anyDenied: boolean;
    readonly evaluations: ReadonlyArray<{
      readonly decision: AuthDecision;
      readonly reason?: string | null | undefined;
    }>;
  };
};

export type CreateDocumentWithBarrierMutationVariables = Exact<{
  document: Scalars["JSONObject"]["input"];
  parentIdOrSlug?: InputMaybe<Scalars["String"]["input"]>;
}>;

export type CreateDocumentWithBarrierMutation = {
  readonly createDocumentWithBarrier: {
    readonly indexBarrier?: string | null | undefined;
    readonly document: {
      readonly id: string;
      readonly slug?: string | null | undefined;
      readonly name: string;
      readonly documentType: string;
      readonly meta?: NonNullable<unknown> | null | undefined;
      readonly protocolVersions?: NonNullable<unknown> | null | undefined;
      readonly state: NonNullable<unknown>;
      readonly createdAtUtcIso: string | Date;
      readonly lastModifiedAtUtcIso: string | Date;
      readonly revisionsList: ReadonlyArray<{
        readonly scope: string;
        readonly revision: number;
      }>;
    };
  };
};

export type DeleteDocumentWithBarrierMutationVariables = Exact<{
  idOrSlug: Scalars["String"]["input"];
  propagate?: InputMaybe<PropagationMode>;
  signedDelete?: InputMaybe<ActionInput>;
}>;

export type DeleteDocumentWithBarrierMutation = {
  readonly deleteDocumentWithBarrier: {
    readonly indexBarrier?: string | null | undefined;
  };
};

export type CombineIndexBarriersMutationVariables = Exact<{
  formatVersion: Scalars["Int"]["input"];
  references: ReadonlyArray<Scalars["String"]["input"]>;
}>;

export type CombineIndexBarriersMutation = {
  readonly combineIndexBarriers: {
    readonly indexBarrier?: string | null | undefined;
  };
};

export type CreateDocumentMutationVariables = Exact<{
  document: Scalars["JSONObject"]["input"];
  parentIdOrSlug?: InputMaybe<Scalars["String"]["input"]>;
}>;

export type CreateDocumentMutation = {
  readonly createDocument: {
    readonly id: string;
    readonly slug?: string | null | undefined;
    readonly name: string;
    readonly documentType: string;
    readonly meta?: NonNullable<unknown> | null | undefined;
    readonly protocolVersions?: NonNullable<unknown> | null | undefined;
    readonly state: NonNullable<unknown>;
    readonly createdAtUtcIso: string | Date;
    readonly lastModifiedAtUtcIso: string | Date;
    readonly revisionsList: ReadonlyArray<{
      readonly scope: string;
      readonly revision: number;
    }>;
  };
};

export type CreateEmptyDocumentMutationVariables = Exact<{
  documentType: Scalars["String"]["input"];
  parentIdOrSlug?: InputMaybe<Scalars["String"]["input"]>;
}>;

export type CreateEmptyDocumentMutation = {
  readonly createEmptyDocument: {
    readonly id: string;
    readonly slug?: string | null | undefined;
    readonly name: string;
    readonly documentType: string;
    readonly meta?: NonNullable<unknown> | null | undefined;
    readonly protocolVersions?: NonNullable<unknown> | null | undefined;
    readonly state: NonNullable<unknown>;
    readonly createdAtUtcIso: string | Date;
    readonly lastModifiedAtUtcIso: string | Date;
    readonly revisionsList: ReadonlyArray<{
      readonly scope: string;
      readonly revision: number;
    }>;
  };
};

export type MutateDocumentMutationVariables = Exact<{
  documentIdOrSlug: Scalars["String"]["input"];
  actions: ReadonlyArray<ActionInput>;
  branch?: InputMaybe<Scalars["String"]["input"]>;
}>;

export type MutateDocumentMutation = {
  readonly mutateDocument: {
    readonly id: string;
    readonly slug?: string | null | undefined;
    readonly name: string;
    readonly documentType: string;
    readonly meta?: NonNullable<unknown> | null | undefined;
    readonly protocolVersions?: NonNullable<unknown> | null | undefined;
    readonly state: NonNullable<unknown>;
    readonly createdAtUtcIso: string | Date;
    readonly lastModifiedAtUtcIso: string | Date;
    readonly revisionsList: ReadonlyArray<{
      readonly scope: string;
      readonly revision: number;
    }>;
  };
};

export type MutateDocumentAsyncMutationVariables = Exact<{
  documentIdOrSlug: Scalars["String"]["input"];
  actions: ReadonlyArray<ActionInput>;
  branch?: InputMaybe<Scalars["String"]["input"]>;
}>;

export type MutateDocumentAsyncMutation = {
  readonly mutateDocumentAsync: {
    readonly id: string;
    readonly documentId: string;
    readonly status: string;
    readonly result?: NonNullable<unknown> | null | undefined;
    readonly error?: string | null | undefined;
    readonly errorName?: string | null | undefined;
    readonly createdAt: string | Date;
    readonly completedAt?: string | Date | null | undefined;
    readonly consistencyToken: {
      readonly version: number;
      readonly createdAtUtcIso: string;
      readonly coordinates: ReadonlyArray<{
        readonly documentId: string;
        readonly scope: string;
        readonly branch: string;
        readonly operationIndex: number;
      }>;
    };
    readonly meta: {
      readonly batchId: string;
      readonly batchJobIds: ReadonlyArray<string>;
    };
  };
};

export type ExecuteBatchMutationVariables = Exact<{
  jobs: ReadonlyArray<ExecutionJobInput>;
}>;

export type ExecuteBatchMutation = {
  readonly executeBatch: {
    readonly jobs: ReadonlyArray<{
      readonly key: string;
      readonly job: {
        readonly id: string;
        readonly documentId: string;
        readonly status: string;
        readonly result?: NonNullable<unknown> | null | undefined;
        readonly error?: string | null | undefined;
        readonly errorName?: string | null | undefined;
        readonly createdAt: string | Date;
        readonly completedAt?: string | Date | null | undefined;
        readonly consistencyToken: {
          readonly version: number;
          readonly createdAtUtcIso: string;
          readonly coordinates: ReadonlyArray<{
            readonly documentId: string;
            readonly scope: string;
            readonly branch: string;
            readonly operationIndex: number;
          }>;
        };
        readonly meta: {
          readonly batchId: string;
          readonly batchJobIds: ReadonlyArray<string>;
        };
      };
    }>;
  };
};

export type MutateDocumentAsyncWithBarrierMutationVariables = Exact<{
  documentIdOrSlug: Scalars["String"]["input"];
  actions: ReadonlyArray<ActionInput>;
  branch?: InputMaybe<Scalars["String"]["input"]>;
}>;

export type MutateDocumentAsyncWithBarrierMutation = {
  readonly mutateDocumentAsync: {
    readonly id: string;
    readonly documentId: string;
    readonly status: string;
    readonly result?: NonNullable<unknown> | null | undefined;
    readonly error?: string | null | undefined;
    readonly errorName?: string | null | undefined;
    readonly createdAt: string | Date;
    readonly completedAt?: string | Date | null | undefined;
    readonly consistencyToken: {
      readonly indexBarrier?: string | null | undefined;
      readonly version: number;
      readonly createdAtUtcIso: string;
      readonly coordinates: ReadonlyArray<{
        readonly documentId: string;
        readonly scope: string;
        readonly branch: string;
        readonly operationIndex: number;
      }>;
    };
    readonly meta: {
      readonly batchId: string;
      readonly batchJobIds: ReadonlyArray<string>;
    };
  };
};

export type ExecuteBatchWithBarrierMutationVariables = Exact<{
  jobs: ReadonlyArray<ExecutionJobInput>;
}>;

export type ExecuteBatchWithBarrierMutation = {
  readonly executeBatch: {
    readonly jobs: ReadonlyArray<{
      readonly key: string;
      readonly job: {
        readonly id: string;
        readonly documentId: string;
        readonly status: string;
        readonly result?: NonNullable<unknown> | null | undefined;
        readonly error?: string | null | undefined;
        readonly errorName?: string | null | undefined;
        readonly createdAt: string | Date;
        readonly completedAt?: string | Date | null | undefined;
        readonly consistencyToken: {
          readonly indexBarrier?: string | null | undefined;
          readonly version: number;
          readonly createdAtUtcIso: string;
          readonly coordinates: ReadonlyArray<{
            readonly documentId: string;
            readonly scope: string;
            readonly branch: string;
            readonly operationIndex: number;
          }>;
        };
        readonly meta: {
          readonly batchId: string;
          readonly batchJobIds: ReadonlyArray<string>;
        };
      };
    }>;
  };
};

export type RenameDocumentMutationVariables = Exact<{
  documentIdOrSlug: Scalars["String"]["input"];
  name: Scalars["String"]["input"];
  branch?: InputMaybe<Scalars["String"]["input"]>;
}>;

export type RenameDocumentMutation = {
  readonly renameDocument: {
    readonly id: string;
    readonly slug?: string | null | undefined;
    readonly name: string;
    readonly documentType: string;
    readonly meta?: NonNullable<unknown> | null | undefined;
    readonly protocolVersions?: NonNullable<unknown> | null | undefined;
    readonly state: NonNullable<unknown>;
    readonly createdAtUtcIso: string | Date;
    readonly lastModifiedAtUtcIso: string | Date;
    readonly revisionsList: ReadonlyArray<{
      readonly scope: string;
      readonly revision: number;
    }>;
  };
};

export type SetPreferredEditorMutationVariables = Exact<{
  documentIdOrSlug: Scalars["String"]["input"];
  preferredEditor?: InputMaybe<Scalars["String"]["input"]>;
  branch?: InputMaybe<Scalars["String"]["input"]>;
}>;

export type SetPreferredEditorMutation = {
  readonly setPreferredEditor: {
    readonly id: string;
    readonly slug?: string | null | undefined;
    readonly name: string;
    readonly documentType: string;
    readonly meta?: NonNullable<unknown> | null | undefined;
    readonly protocolVersions?: NonNullable<unknown> | null | undefined;
    readonly state: NonNullable<unknown>;
    readonly createdAtUtcIso: string | Date;
    readonly lastModifiedAtUtcIso: string | Date;
    readonly revisionsList: ReadonlyArray<{
      readonly scope: string;
      readonly revision: number;
    }>;
  };
};

export type AddRelationshipMutationVariables = Exact<{
  sourceIdOrSlug: Scalars["String"]["input"];
  targetIdOrSlug: Scalars["String"]["input"];
  relationshipType: Scalars["String"]["input"];
  metadata?: InputMaybe<Scalars["JSONObject"]["input"]>;
  branch?: InputMaybe<Scalars["String"]["input"]>;
}>;

export type AddRelationshipMutation = {
  readonly addRelationship: {
    readonly id: string;
    readonly slug?: string | null | undefined;
    readonly name: string;
    readonly documentType: string;
    readonly meta?: NonNullable<unknown> | null | undefined;
    readonly protocolVersions?: NonNullable<unknown> | null | undefined;
    readonly state: NonNullable<unknown>;
    readonly createdAtUtcIso: string | Date;
    readonly lastModifiedAtUtcIso: string | Date;
    readonly revisionsList: ReadonlyArray<{
      readonly scope: string;
      readonly revision: number;
    }>;
  };
};

export type UpdateRelationshipMutationVariables = Exact<{
  sourceIdOrSlug: Scalars["String"]["input"];
  targetIdOrSlug: Scalars["String"]["input"];
  relationshipType: Scalars["String"]["input"];
  metadata?: InputMaybe<Scalars["JSONObject"]["input"]>;
  branch?: InputMaybe<Scalars["String"]["input"]>;
}>;

export type UpdateRelationshipMutation = {
  readonly updateRelationship: {
    readonly id: string;
    readonly slug?: string | null | undefined;
    readonly name: string;
    readonly documentType: string;
    readonly meta?: NonNullable<unknown> | null | undefined;
    readonly protocolVersions?: NonNullable<unknown> | null | undefined;
    readonly state: NonNullable<unknown>;
    readonly createdAtUtcIso: string | Date;
    readonly lastModifiedAtUtcIso: string | Date;
    readonly revisionsList: ReadonlyArray<{
      readonly scope: string;
      readonly revision: number;
    }>;
  };
};

export type RemoveRelationshipMutationVariables = Exact<{
  sourceIdOrSlug: Scalars["String"]["input"];
  targetIdOrSlug: Scalars["String"]["input"];
  relationshipType: Scalars["String"]["input"];
  branch?: InputMaybe<Scalars["String"]["input"]>;
}>;

export type RemoveRelationshipMutation = {
  readonly removeRelationship: {
    readonly id: string;
    readonly slug?: string | null | undefined;
    readonly name: string;
    readonly documentType: string;
    readonly meta?: NonNullable<unknown> | null | undefined;
    readonly protocolVersions?: NonNullable<unknown> | null | undefined;
    readonly state: NonNullable<unknown>;
    readonly createdAtUtcIso: string | Date;
    readonly lastModifiedAtUtcIso: string | Date;
    readonly revisionsList: ReadonlyArray<{
      readonly scope: string;
      readonly revision: number;
    }>;
  };
};

export type MoveRelationshipMutationVariables = Exact<{
  sourceParentIdOrSlug: Scalars["String"]["input"];
  targetParentIdOrSlug: Scalars["String"]["input"];
  targetIdOrSlug: Scalars["String"]["input"];
  relationshipType: Scalars["String"]["input"];
  branch?: InputMaybe<Scalars["String"]["input"]>;
}>;

export type MoveRelationshipMutation = {
  readonly moveRelationship: {
    readonly source: {
      readonly id: string;
      readonly slug?: string | null | undefined;
      readonly name: string;
      readonly documentType: string;
      readonly meta?: NonNullable<unknown> | null | undefined;
      readonly protocolVersions?: NonNullable<unknown> | null | undefined;
      readonly state: NonNullable<unknown>;
      readonly createdAtUtcIso: string | Date;
      readonly lastModifiedAtUtcIso: string | Date;
      readonly revisionsList: ReadonlyArray<{
        readonly scope: string;
        readonly revision: number;
      }>;
    };
    readonly target: {
      readonly id: string;
      readonly slug?: string | null | undefined;
      readonly name: string;
      readonly documentType: string;
      readonly meta?: NonNullable<unknown> | null | undefined;
      readonly protocolVersions?: NonNullable<unknown> | null | undefined;
      readonly state: NonNullable<unknown>;
      readonly createdAtUtcIso: string | Date;
      readonly lastModifiedAtUtcIso: string | Date;
      readonly revisionsList: ReadonlyArray<{
        readonly scope: string;
        readonly revision: number;
      }>;
    };
  };
};

export type DeleteDocumentMutationVariables = Exact<{
  idOrSlug: Scalars["String"]["input"];
  propagate?: InputMaybe<PropagationMode>;
}>;

export type DeleteDocumentMutation = { readonly deleteDocument: boolean };

export type DeleteDocumentSignedMutationVariables = Exact<{
  idOrSlug: Scalars["String"]["input"];
  propagate?: InputMaybe<PropagationMode>;
  signedDelete: ActionInput;
}>;

export type DeleteDocumentSignedMutation = { readonly deleteDocument: boolean };

export type DeleteDocumentsMutationVariables = Exact<{
  idsOrSlugs: ReadonlyArray<Scalars["String"]["input"]>;
  propagate?: InputMaybe<PropagationMode>;
}>;

export type DeleteDocumentsMutation = { readonly deleteDocuments: boolean };

export type DocumentChangesSubscriptionVariables = Exact<{
  search?: InputMaybe<SearchFilterInput>;
  view?: InputMaybe<ViewFilterInput>;
}>;

export type DocumentChangesSubscription = {
  readonly documentChanges: {
    readonly type: DocumentChangeType;
    readonly documents: ReadonlyArray<{
      readonly id: string;
      readonly slug?: string | null | undefined;
      readonly name: string;
      readonly documentType: string;
      readonly meta?: NonNullable<unknown> | null | undefined;
      readonly protocolVersions?: NonNullable<unknown> | null | undefined;
      readonly state: NonNullable<unknown>;
      readonly createdAtUtcIso: string | Date;
      readonly lastModifiedAtUtcIso: string | Date;
      readonly revisionsList: ReadonlyArray<{
        readonly scope: string;
        readonly revision: number;
      }>;
    }>;
    readonly context?:
      | {
          readonly parentId?: string | null | undefined;
          readonly childId?: string | null | undefined;
        }
      | null
      | undefined;
  };
};

export type JobChangesSubscriptionVariables = Exact<{
  jobId: Scalars["String"]["input"];
}>;

export type JobChangesSubscription = {
  readonly jobChanges: {
    readonly jobId: string;
    readonly status: string;
    readonly result?: NonNullable<unknown> | null | undefined;
    readonly error?: string | null | undefined;
  };
};

export type PollSyncEnvelopesQueryVariables = Exact<{
  channelId: Scalars["String"]["input"];
  outboxAck: Scalars["Int"]["input"];
  outboxLatest: Scalars["Int"]["input"];
  manifestRevision?: InputMaybe<Scalars["String"]["input"]>;
  refusals?: InputMaybe<ReadonlyArray<SyncRefusalInput>>;
}>;

export type PollSyncEnvelopesQuery = {
  readonly pollSyncEnvelopes: {
    readonly ackOrdinal: number;
    readonly hasMore: boolean;
    readonly manifestRevision?: string | null | undefined;
    readonly peerManifestRevision?: string | null | undefined;
    readonly envelopes: ReadonlyArray<{
      readonly type: SyncEnvelopeType;
      readonly key?: string | null | undefined;
      readonly dependsOn?: ReadonlyArray<string> | null | undefined;
      readonly channelMeta: { readonly id: string };
      readonly operations?:
        | ReadonlyArray<{
            readonly operation: {
              readonly index: number;
              readonly timestampUtcMs: string;
              readonly hash: string;
              readonly skip: number;
              readonly error?: string | null | undefined;
              readonly deniedReason?: string | null | undefined;
              readonly id?: string | null | undefined;
              readonly action: {
                readonly id: string;
                readonly type: string;
                readonly timestampUtcMs: string;
                readonly input: NonNullable<unknown>;
                readonly scope: string;
                readonly context?:
                  | {
                      readonly signer?:
                        | {
                            readonly signatures: ReadonlyArray<string>;
                            readonly user?:
                              | {
                                  readonly address: string;
                                  readonly networkId: string;
                                  readonly chainId: number;
                                }
                              | null
                              | undefined;
                            readonly app?:
                              | { readonly name: string; readonly key: string }
                              | null
                              | undefined;
                          }
                        | null
                        | undefined;
                    }
                  | null
                  | undefined;
              };
            };
            readonly context: {
              readonly documentId: string;
              readonly documentType: string;
              readonly scope: string;
              readonly branch: string;
            };
          }>
        | null
        | undefined;
      readonly cursor?:
        | {
            readonly remoteName: string;
            readonly cursorOrdinal: number;
            readonly lastSyncedAtUtcMs?: string | null | undefined;
          }
        | null
        | undefined;
    }>;
    readonly deadLetters: ReadonlyArray<{
      readonly documentId: string;
      readonly error: string;
      readonly errorType?: string | null | undefined;
    }>;
  };
};

export type TouchChannelMutationVariables = Exact<{
  input: TouchChannelInput;
}>;

export type TouchChannelMutation = {
  readonly touchChannel: {
    readonly success: boolean;
    readonly ackOrdinal: number;
    readonly manifest?: NonNullable<unknown> | null | undefined;
  };
};

export type PushSyncEnvelopesMutationVariables = Exact<{
  envelopes: ReadonlyArray<SyncEnvelopeInput>;
  peerManifestRevision?: InputMaybe<Scalars["String"]["input"]>;
}>;

export type PushSyncEnvelopesMutation = { readonly pushSyncEnvelopes: boolean };

export const PhDocumentFieldsFragmentDoc = gql`
  fragment PHDocumentFields on PHDocument {
    id
    slug
    name
    documentType
    meta
    protocolVersions
    state
    revisionsList {
      scope
      revision
    }
    createdAtUtcIso
    lastModifiedAtUtcIso
  }
`;
export const DocumentRelationshipFieldsFragmentDoc = gql`
  fragment DocumentRelationshipFields on DocumentRelationship {
    sourceId
    targetId
    relationshipType
    metadata
    createdAt
    updatedAt
  }
`;
export const JobInfoFieldsFragmentDoc = gql`
  fragment JobInfoFields on JobInfo {
    id
    documentId
    status
    result
    error
    errorName
    createdAt
    completedAt
    consistencyToken {
      version
      createdAtUtcIso
      coordinates {
        documentId
        scope
        branch
        operationIndex
      }
    }
    meta {
      batchId
      batchJobIds
    }
  }
`;
export const JobInfoWithBarrierFragmentDoc = gql`
  fragment JobInfoWithBarrier on JobInfo {
    ...JobInfoFields
    consistencyToken {
      indexBarrier
    }
  }
  ${JobInfoFieldsFragmentDoc}
`;
export const ReactorIndexPageFieldsFragmentDoc = gql`
  fragment ReactorIndexPageFields on ReactorIndexPage {
    results
    coverage
    partial
    nextCursor
    ranking
  }
`;
export const DriveNodeFieldsFragmentDoc = gql`
  fragment DriveNodeFields on DriveNode {
    ... on DriveFileNode {
      id
      driveId
      name
      parentFolder
      documentType
    }
    ... on DriveFolderNode {
      id
      driveId
      name
      parentFolder
    }
  }
`;
export const GetDocumentModelsDocument = gql`
  query GetDocumentModels($namespace: String, $paging: PagingInput) {
    documentModels(namespace: $namespace, paging: $paging) {
      items {
        id
        name
        namespace
        version
        specification
      }
      hasNextPage
      hasPreviousPage
      cursor
    }
  }
`;
export const GetDocumentDocument = gql`
  query GetDocument($idOrSlug: String!, $view: ViewFilterInput) {
    document(idOrSlug: $idOrSlug, view: $view) {
      document {
        ...PHDocumentFields
      }
      childIds
    }
  }
  ${PhDocumentFieldsFragmentDoc}
`;
export const GetDocumentWithOperationsDocument = gql`
  query GetDocumentWithOperations(
    $idOrSlug: String!
    $view: ViewFilterInput
    $operationsFilter: DocumentOperationsFilterInput
    $operationsPaging: PagingInput
  ) {
    document(idOrSlug: $idOrSlug, view: $view) {
      document {
        ...PHDocumentFields
        operations(filter: $operationsFilter, paging: $operationsPaging) {
          items {
            index
            timestampUtcMs
            hash
            skip
            error
            deniedReason
            id
            action {
              id
              type
              timestampUtcMs
              input
              scope
              context {
                signer {
                  user {
                    address
                    networkId
                    chainId
                  }
                  app {
                    name
                    key
                  }
                  signatures
                }
              }
            }
          }
          hasNextPage
          hasPreviousPage
          cursor
        }
      }
      childIds
    }
  }
  ${PhDocumentFieldsFragmentDoc}
`;
export const GetDocumentOutgoingRelationshipsDocument = gql`
  query GetDocumentOutgoingRelationships(
    $sourceIdOrSlug: String!
    $relationshipType: String!
    $view: ViewFilterInput
    $paging: PagingInput
  ) {
    documentOutgoingRelationships(
      sourceIdOrSlug: $sourceIdOrSlug
      relationshipType: $relationshipType
      view: $view
      paging: $paging
    ) {
      items {
        ...PHDocumentFields
      }
      hasNextPage
      hasPreviousPage
      cursor
    }
  }
  ${PhDocumentFieldsFragmentDoc}
`;
export const GetDocumentIncomingRelationshipsDocument = gql`
  query GetDocumentIncomingRelationships(
    $targetIdOrSlug: String!
    $relationshipType: String!
    $view: ViewFilterInput
    $paging: PagingInput
  ) {
    documentIncomingRelationships(
      targetIdOrSlug: $targetIdOrSlug
      relationshipType: $relationshipType
      view: $view
      paging: $paging
    ) {
      items {
        ...PHDocumentFields
      }
      hasNextPage
      hasPreviousPage
      cursor
    }
  }
  ${PhDocumentFieldsFragmentDoc}
`;
export const GetDocumentOutgoingRelationshipEdgesDocument = gql`
  query GetDocumentOutgoingRelationshipEdges(
    $sourceIdOrSlug: String!
    $relationshipType: String
    $view: ViewFilterInput
    $paging: PagingInput
  ) {
    documentOutgoingRelationshipEdges(
      sourceIdOrSlug: $sourceIdOrSlug
      relationshipType: $relationshipType
      view: $view
      paging: $paging
    ) {
      items {
        ...DocumentRelationshipFields
      }
      hasNextPage
      hasPreviousPage
      cursor
    }
  }
  ${DocumentRelationshipFieldsFragmentDoc}
`;
export const GetDocumentIncomingRelationshipEdgesDocument = gql`
  query GetDocumentIncomingRelationshipEdges(
    $targetIdOrSlug: String!
    $relationshipType: String
    $view: ViewFilterInput
    $paging: PagingInput
  ) {
    documentIncomingRelationshipEdges(
      targetIdOrSlug: $targetIdOrSlug
      relationshipType: $relationshipType
      view: $view
      paging: $paging
    ) {
      items {
        ...DocumentRelationshipFields
      }
      hasNextPage
      hasPreviousPage
      cursor
    }
  }
  ${DocumentRelationshipFieldsFragmentDoc}
`;
export const FindDocumentsDocument = gql`
  query FindDocuments(
    $search: SearchFilterInput
    $view: ViewFilterInput
    $paging: PagingInput
  ) {
    findDocuments(search: $search, view: $view, paging: $paging) {
      items {
        ...PHDocumentFields
      }
      hasNextPage
      hasPreviousPage
      cursor
    }
  }
  ${PhDocumentFieldsFragmentDoc}
`;
export const GetDocumentOperationsDocument = gql`
  query GetDocumentOperations(
    $filter: OperationsFilterInput!
    $paging: PagingInput
  ) {
    documentOperations(filter: $filter, paging: $paging) {
      items {
        index
        timestampUtcMs
        hash
        skip
        error
        deniedReason
        id
        action {
          id
          type
          timestampUtcMs
          input
          scope
          context {
            signer {
              user {
                address
                networkId
                chainId
              }
              app {
                name
                key
              }
              signatures
            }
          }
        }
      }
      hasNextPage
      hasPreviousPage
      cursor
    }
  }
`;
export const GetJobStatusDocument = gql`
  query GetJobStatus($jobId: String!) {
    jobStatus(jobId: $jobId) {
      ...JobInfoFields
    }
  }
  ${JobInfoFieldsFragmentDoc}
`;
export const GetConsistencyTokenFieldsDocument = gql`
  query GetConsistencyTokenFields {
    __type(name: "ConsistencyToken") {
      fields {
        name
      }
    }
    mutations: __type(name: "Mutation") {
      fields {
        name
      }
    }
  }
`;
export const GetJobStatusWithBarrierDocument = gql`
  query GetJobStatusWithBarrier($jobId: String!) {
    jobStatus(jobId: $jobId) {
      ...JobInfoWithBarrier
    }
  }
  ${JobInfoWithBarrierFragmentDoc}
`;
export const InspectIndexesDocument = gql`
  query InspectIndexes($formatVersion: Int!) {
    inspectIndexes(formatVersion: $formatVersion)
  }
`;
export const ExplainIndexDocument = gql`
  query ExplainIndex(
    $request: ReactorIndexRequest!
    $probe: ReactorIndexProbe
  ) {
    explainIndex(request: $request, probe: $probe)
  }
`;
export const QueryIndexDocument = gql`
  query QueryIndex($request: ReactorIndexRequest!) {
    queryIndex(request: $request) {
      ...ReactorIndexPageFields
    }
  }
  ${ReactorIndexPageFieldsFragmentDoc}
`;
export const SubscribeIndexDocument = gql`
  subscription SubscribeIndex($request: ReactorIndexRequest!) {
    subscribeIndex(request: $request) {
      invalidated
      page {
        ...ReactorIndexPageFields
      }
    }
  }
  ${ReactorIndexPageFieldsFragmentDoc}
`;
export const GetDocumentServedDocument = gql`
  query GetDocumentServed($idOrSlug: String!, $view: ViewFilterInput) {
    documentServed(idOrSlug: $idOrSlug, view: $view)
  }
`;
export const GetCreateDefaultsDocument = gql`
  query GetCreateDefaults($parentIdOrSlug: String) {
    createDefaults(parentIdOrSlug: $parentIdOrSlug) {
      signaturePolicy
      protocolVersions
    }
  }
`;
export const GetCreateProtocolVersionsDocument = gql`
  query GetCreateProtocolVersions(
    $parentIdOrSlug: String
    $documentType: String!
  ) {
    createDefaults(
      parentIdOrSlug: $parentIdOrSlug
      documentType: $documentType
    ) {
      protocolVersions
    }
  }
`;
export const GetUndoRedoTargetsDocument = gql`
  query GetUndoRedoTargets(
    $documentIdOrSlug: String!
    $scope: String
    $branch: String
  ) {
    undoRedoTargets(
      documentIdOrSlug: $documentIdOrSlug
      scope: $scope
      branch: $branch
    ) {
      undoTarget
      redoTarget
    }
  }
`;
export const GetDriveNodesDocument = gql`
  query GetDriveNodes(
    $driveId: ID!
    $parentFolder: ID
    $paging: PagingInput
    $kind: DriveNodeKind
  ) {
    driveNodes(
      driveId: $driveId
      parentFolder: $parentFolder
      paging: $paging
      kind: $kind
    ) {
      results {
        ...DriveNodeFields
      }
      nextCursor
      hasMore
    }
  }
  ${DriveNodeFieldsFragmentDoc}
`;
export const GetDriveNodeDocument = gql`
  query GetDriveNode($driveId: ID!, $id: ID!) {
    driveNode(driveId: $driveId, id: $id) {
      ...DriveNodeFields
    }
  }
  ${DriveNodeFieldsFragmentDoc}
`;
export const GetDriveDescendantsDocument = gql`
  query GetDriveDescendants($driveId: ID!, $root: ID!) {
    driveDescendants(driveId: $driveId, root: $root) {
      ...DriveNodeFields
    }
  }
  ${DriveNodeFieldsFragmentDoc}
`;
export const EvaluateActionsDocument = gql`
  query EvaluateActions(
    $documentIdOrSlug: String!
    $branch: String
    $candidates: [ActionCandidateInput!]!
  ) {
    evaluateActions(
      documentIdOrSlug: $documentIdOrSlug
      branch: $branch
      candidates: $candidates
    ) {
      evaluations {
        decision
        reason
      }
      allAllowed
      anyAllowed
      allDenied
      anyDenied
    }
  }
`;
export const CreateDocumentWithBarrierDocument = gql`
  mutation CreateDocumentWithBarrier(
    $document: JSONObject!
    $parentIdOrSlug: String
  ) {
    createDocumentWithBarrier(
      document: $document
      parentIdOrSlug: $parentIdOrSlug
    ) {
      document {
        ...PHDocumentFields
      }
      indexBarrier
    }
  }
  ${PhDocumentFieldsFragmentDoc}
`;
export const DeleteDocumentWithBarrierDocument = gql`
  mutation DeleteDocumentWithBarrier(
    $idOrSlug: String!
    $propagate: PropagationMode
    $signedDelete: ActionInput
  ) {
    deleteDocumentWithBarrier(
      idOrSlug: $idOrSlug
      propagate: $propagate
      signedDelete: $signedDelete
    ) {
      indexBarrier
    }
  }
`;
export const CombineIndexBarriersDocument = gql`
  mutation CombineIndexBarriers($formatVersion: Int!, $references: [String!]!) {
    combineIndexBarriers(
      formatVersion: $formatVersion
      references: $references
    ) {
      indexBarrier
    }
  }
`;
export const CreateDocumentDocument = gql`
  mutation CreateDocument($document: JSONObject!, $parentIdOrSlug: String) {
    createDocument(document: $document, parentIdOrSlug: $parentIdOrSlug) {
      ...PHDocumentFields
    }
  }
  ${PhDocumentFieldsFragmentDoc}
`;
export const CreateEmptyDocumentDocument = gql`
  mutation CreateEmptyDocument(
    $documentType: String!
    $parentIdOrSlug: String
  ) {
    createEmptyDocument(
      documentType: $documentType
      parentIdOrSlug: $parentIdOrSlug
    ) {
      ...PHDocumentFields
    }
  }
  ${PhDocumentFieldsFragmentDoc}
`;
export const MutateDocumentDocument = gql`
  mutation MutateDocument(
    $documentIdOrSlug: String!
    $actions: [ActionInput!]!
    $branch: String
  ) {
    mutateDocument: execute(
      documentIdOrSlug: $documentIdOrSlug
      actions: $actions
      branch: $branch
    ) {
      ...PHDocumentFields
    }
  }
  ${PhDocumentFieldsFragmentDoc}
`;
export const MutateDocumentAsyncDocument = gql`
  mutation MutateDocumentAsync(
    $documentIdOrSlug: String!
    $actions: [ActionInput!]!
    $branch: String
  ) {
    mutateDocumentAsync: executeAsync(
      documentIdOrSlug: $documentIdOrSlug
      actions: $actions
      branch: $branch
    ) {
      ...JobInfoFields
    }
  }
  ${JobInfoFieldsFragmentDoc}
`;
export const ExecuteBatchDocument = gql`
  mutation ExecuteBatch($jobs: [ExecutionJobInput!]!) {
    executeBatch(jobs: $jobs) {
      jobs {
        key
        job {
          ...JobInfoFields
        }
      }
    }
  }
  ${JobInfoFieldsFragmentDoc}
`;
export const MutateDocumentAsyncWithBarrierDocument = gql`
  mutation MutateDocumentAsyncWithBarrier(
    $documentIdOrSlug: String!
    $actions: [ActionInput!]!
    $branch: String
  ) {
    mutateDocumentAsync: executeAsync(
      documentIdOrSlug: $documentIdOrSlug
      actions: $actions
      branch: $branch
    ) {
      ...JobInfoWithBarrier
    }
  }
  ${JobInfoWithBarrierFragmentDoc}
`;
export const ExecuteBatchWithBarrierDocument = gql`
  mutation ExecuteBatchWithBarrier($jobs: [ExecutionJobInput!]!) {
    executeBatch(jobs: $jobs) {
      jobs {
        key
        job {
          ...JobInfoWithBarrier
        }
      }
    }
  }
  ${JobInfoWithBarrierFragmentDoc}
`;
export const RenameDocumentDocument = gql`
  mutation RenameDocument(
    $documentIdOrSlug: String!
    $name: String!
    $branch: String
  ) {
    renameDocument(
      documentIdOrSlug: $documentIdOrSlug
      name: $name
      branch: $branch
    ) {
      ...PHDocumentFields
    }
  }
  ${PhDocumentFieldsFragmentDoc}
`;
export const SetPreferredEditorDocument = gql`
  mutation SetPreferredEditor(
    $documentIdOrSlug: String!
    $preferredEditor: String
    $branch: String
  ) {
    setPreferredEditor(
      documentIdOrSlug: $documentIdOrSlug
      preferredEditor: $preferredEditor
      branch: $branch
    ) {
      ...PHDocumentFields
    }
  }
  ${PhDocumentFieldsFragmentDoc}
`;
export const AddRelationshipDocument = gql`
  mutation AddRelationship(
    $sourceIdOrSlug: String!
    $targetIdOrSlug: String!
    $relationshipType: String!
    $metadata: JSONObject
    $branch: String
  ) {
    addRelationship(
      sourceIdOrSlug: $sourceIdOrSlug
      targetIdOrSlug: $targetIdOrSlug
      relationshipType: $relationshipType
      metadata: $metadata
      branch: $branch
    ) {
      ...PHDocumentFields
    }
  }
  ${PhDocumentFieldsFragmentDoc}
`;
export const UpdateRelationshipDocument = gql`
  mutation UpdateRelationship(
    $sourceIdOrSlug: String!
    $targetIdOrSlug: String!
    $relationshipType: String!
    $metadata: JSONObject
    $branch: String
  ) {
    updateRelationship(
      sourceIdOrSlug: $sourceIdOrSlug
      targetIdOrSlug: $targetIdOrSlug
      relationshipType: $relationshipType
      metadata: $metadata
      branch: $branch
    ) {
      ...PHDocumentFields
    }
  }
  ${PhDocumentFieldsFragmentDoc}
`;
export const RemoveRelationshipDocument = gql`
  mutation RemoveRelationship(
    $sourceIdOrSlug: String!
    $targetIdOrSlug: String!
    $relationshipType: String!
    $branch: String
  ) {
    removeRelationship(
      sourceIdOrSlug: $sourceIdOrSlug
      targetIdOrSlug: $targetIdOrSlug
      relationshipType: $relationshipType
      branch: $branch
    ) {
      ...PHDocumentFields
    }
  }
  ${PhDocumentFieldsFragmentDoc}
`;
export const MoveRelationshipDocument = gql`
  mutation MoveRelationship(
    $sourceParentIdOrSlug: String!
    $targetParentIdOrSlug: String!
    $targetIdOrSlug: String!
    $relationshipType: String!
    $branch: String
  ) {
    moveRelationship(
      sourceParentIdOrSlug: $sourceParentIdOrSlug
      targetParentIdOrSlug: $targetParentIdOrSlug
      targetIdOrSlug: $targetIdOrSlug
      relationshipType: $relationshipType
      branch: $branch
    ) {
      source {
        ...PHDocumentFields
      }
      target {
        ...PHDocumentFields
      }
    }
  }
  ${PhDocumentFieldsFragmentDoc}
`;
export const DeleteDocumentDocument = gql`
  mutation DeleteDocument($idOrSlug: String!, $propagate: PropagationMode) {
    deleteDocument(idOrSlug: $idOrSlug, propagate: $propagate)
  }
`;
export const DeleteDocumentSignedDocument = gql`
  mutation DeleteDocumentSigned(
    $idOrSlug: String!
    $propagate: PropagationMode
    $signedDelete: ActionInput!
  ) {
    deleteDocument(
      idOrSlug: $idOrSlug
      propagate: $propagate
      signedDelete: $signedDelete
    )
  }
`;
export const DeleteDocumentsDocument = gql`
  mutation DeleteDocuments(
    $idsOrSlugs: [String!]!
    $propagate: PropagationMode
  ) {
    deleteDocuments(idsOrSlugs: $idsOrSlugs, propagate: $propagate)
  }
`;
export const DocumentChangesDocument = gql`
  subscription DocumentChanges(
    $search: SearchFilterInput
    $view: ViewFilterInput
  ) {
    documentChanges(search: $search, view: $view) {
      type
      documents {
        ...PHDocumentFields
      }
      context {
        parentId
        childId
      }
    }
  }
  ${PhDocumentFieldsFragmentDoc}
`;
export const JobChangesDocument = gql`
  subscription JobChanges($jobId: String!) {
    jobChanges(jobId: $jobId) {
      jobId
      status
      result
      error
    }
  }
`;
export const PollSyncEnvelopesDocument = gql`
  query PollSyncEnvelopes(
    $channelId: String!
    $outboxAck: Int!
    $outboxLatest: Int!
    $manifestRevision: String
    $refusals: [SyncRefusalInput!]
  ) {
    pollSyncEnvelopes(
      channelId: $channelId
      outboxAck: $outboxAck
      outboxLatest: $outboxLatest
      manifestRevision: $manifestRevision
      refusals: $refusals
    ) {
      envelopes {
        type
        channelMeta {
          id
        }
        operations {
          operation {
            index
            timestampUtcMs
            hash
            skip
            error
            deniedReason
            id
            action {
              id
              type
              timestampUtcMs
              input
              scope
              context {
                signer {
                  user {
                    address
                    networkId
                    chainId
                  }
                  app {
                    name
                    key
                  }
                  signatures
                }
              }
            }
          }
          context {
            documentId
            documentType
            scope
            branch
          }
        }
        cursor {
          remoteName
          cursorOrdinal
          lastSyncedAtUtcMs
        }
        key
        dependsOn
      }
      ackOrdinal
      deadLetters {
        documentId
        error
        errorType
      }
      hasMore
      manifestRevision
      peerManifestRevision
    }
  }
`;
export const TouchChannelDocument = gql`
  mutation TouchChannel($input: TouchChannelInput!) {
    touchChannel(input: $input) {
      success
      ackOrdinal
      manifest
    }
  }
`;
export const PushSyncEnvelopesDocument = gql`
  mutation PushSyncEnvelopes(
    $envelopes: [SyncEnvelopeInput!]!
    $peerManifestRevision: String
  ) {
    pushSyncEnvelopes(
      envelopes: $envelopes
      peerManifestRevision: $peerManifestRevision
    )
  }
`;

export type SdkFunctionWrapper = <T>(
  action: (requestHeaders?: Record<string, string>) => Promise<T>,
  operationName: string,
  operationType?: string,
  variables?: any,
) => Promise<T>;

const defaultWrapper: SdkFunctionWrapper = (
  action,
  _operationName,
  _operationType,
  _variables,
) => action();

export function getSdk(
  client: GraphQLClient,
  withWrapper: SdkFunctionWrapper = defaultWrapper,
) {
  return {
    GetDocumentModels(
      variables?: GetDocumentModelsQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<GetDocumentModelsQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetDocumentModelsQuery>({
            document: GetDocumentModelsDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "GetDocumentModels",
        "query",
        variables,
      );
    },
    GetDocument(
      variables: GetDocumentQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<GetDocumentQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetDocumentQuery>({
            document: GetDocumentDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "GetDocument",
        "query",
        variables,
      );
    },
    GetDocumentWithOperations(
      variables: GetDocumentWithOperationsQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<GetDocumentWithOperationsQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetDocumentWithOperationsQuery>({
            document: GetDocumentWithOperationsDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "GetDocumentWithOperations",
        "query",
        variables,
      );
    },
    GetDocumentOutgoingRelationships(
      variables: GetDocumentOutgoingRelationshipsQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<GetDocumentOutgoingRelationshipsQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetDocumentOutgoingRelationshipsQuery>({
            document: GetDocumentOutgoingRelationshipsDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "GetDocumentOutgoingRelationships",
        "query",
        variables,
      );
    },
    GetDocumentIncomingRelationships(
      variables: GetDocumentIncomingRelationshipsQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<GetDocumentIncomingRelationshipsQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetDocumentIncomingRelationshipsQuery>({
            document: GetDocumentIncomingRelationshipsDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "GetDocumentIncomingRelationships",
        "query",
        variables,
      );
    },
    GetDocumentOutgoingRelationshipEdges(
      variables: GetDocumentOutgoingRelationshipEdgesQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<GetDocumentOutgoingRelationshipEdgesQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetDocumentOutgoingRelationshipEdgesQuery>({
            document: GetDocumentOutgoingRelationshipEdgesDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "GetDocumentOutgoingRelationshipEdges",
        "query",
        variables,
      );
    },
    GetDocumentIncomingRelationshipEdges(
      variables: GetDocumentIncomingRelationshipEdgesQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<GetDocumentIncomingRelationshipEdgesQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetDocumentIncomingRelationshipEdgesQuery>({
            document: GetDocumentIncomingRelationshipEdgesDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "GetDocumentIncomingRelationshipEdges",
        "query",
        variables,
      );
    },
    FindDocuments(
      variables?: FindDocumentsQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<FindDocumentsQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<FindDocumentsQuery>({
            document: FindDocumentsDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "FindDocuments",
        "query",
        variables,
      );
    },
    GetDocumentOperations(
      variables: GetDocumentOperationsQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<GetDocumentOperationsQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetDocumentOperationsQuery>({
            document: GetDocumentOperationsDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "GetDocumentOperations",
        "query",
        variables,
      );
    },
    GetJobStatus(
      variables: GetJobStatusQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<GetJobStatusQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetJobStatusQuery>({
            document: GetJobStatusDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "GetJobStatus",
        "query",
        variables,
      );
    },
    GetConsistencyTokenFields(
      variables?: GetConsistencyTokenFieldsQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<GetConsistencyTokenFieldsQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetConsistencyTokenFieldsQuery>({
            document: GetConsistencyTokenFieldsDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "GetConsistencyTokenFields",
        "query",
        variables,
      );
    },
    GetJobStatusWithBarrier(
      variables: GetJobStatusWithBarrierQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<GetJobStatusWithBarrierQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetJobStatusWithBarrierQuery>({
            document: GetJobStatusWithBarrierDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "GetJobStatusWithBarrier",
        "query",
        variables,
      );
    },
    InspectIndexes(
      variables: InspectIndexesQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<InspectIndexesQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<InspectIndexesQuery>({
            document: InspectIndexesDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "InspectIndexes",
        "query",
        variables,
      );
    },
    ExplainIndex(
      variables: ExplainIndexQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<ExplainIndexQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<ExplainIndexQuery>({
            document: ExplainIndexDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "ExplainIndex",
        "query",
        variables,
      );
    },
    QueryIndex(
      variables: QueryIndexQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<QueryIndexQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<QueryIndexQuery>({
            document: QueryIndexDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "QueryIndex",
        "query",
        variables,
      );
    },
    SubscribeIndex(
      variables: SubscribeIndexSubscriptionVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<SubscribeIndexSubscription> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<SubscribeIndexSubscription>({
            document: SubscribeIndexDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "SubscribeIndex",
        "subscription",
        variables,
      );
    },
    GetDocumentServed(
      variables: GetDocumentServedQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<GetDocumentServedQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetDocumentServedQuery>({
            document: GetDocumentServedDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "GetDocumentServed",
        "query",
        variables,
      );
    },
    GetCreateDefaults(
      variables?: GetCreateDefaultsQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<GetCreateDefaultsQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetCreateDefaultsQuery>({
            document: GetCreateDefaultsDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "GetCreateDefaults",
        "query",
        variables,
      );
    },
    GetCreateProtocolVersions(
      variables: GetCreateProtocolVersionsQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<GetCreateProtocolVersionsQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetCreateProtocolVersionsQuery>({
            document: GetCreateProtocolVersionsDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "GetCreateProtocolVersions",
        "query",
        variables,
      );
    },
    GetUndoRedoTargets(
      variables: GetUndoRedoTargetsQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<GetUndoRedoTargetsQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetUndoRedoTargetsQuery>({
            document: GetUndoRedoTargetsDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "GetUndoRedoTargets",
        "query",
        variables,
      );
    },
    GetDriveNodes(
      variables: GetDriveNodesQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<GetDriveNodesQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetDriveNodesQuery>({
            document: GetDriveNodesDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "GetDriveNodes",
        "query",
        variables,
      );
    },
    GetDriveNode(
      variables: GetDriveNodeQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<GetDriveNodeQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetDriveNodeQuery>({
            document: GetDriveNodeDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "GetDriveNode",
        "query",
        variables,
      );
    },
    GetDriveDescendants(
      variables: GetDriveDescendantsQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<GetDriveDescendantsQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<GetDriveDescendantsQuery>({
            document: GetDriveDescendantsDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "GetDriveDescendants",
        "query",
        variables,
      );
    },
    EvaluateActions(
      variables: EvaluateActionsQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<EvaluateActionsQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<EvaluateActionsQuery>({
            document: EvaluateActionsDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "EvaluateActions",
        "query",
        variables,
      );
    },
    CreateDocumentWithBarrier(
      variables: CreateDocumentWithBarrierMutationVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<CreateDocumentWithBarrierMutation> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<CreateDocumentWithBarrierMutation>({
            document: CreateDocumentWithBarrierDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "CreateDocumentWithBarrier",
        "mutation",
        variables,
      );
    },
    DeleteDocumentWithBarrier(
      variables: DeleteDocumentWithBarrierMutationVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<DeleteDocumentWithBarrierMutation> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<DeleteDocumentWithBarrierMutation>({
            document: DeleteDocumentWithBarrierDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "DeleteDocumentWithBarrier",
        "mutation",
        variables,
      );
    },
    CombineIndexBarriers(
      variables: CombineIndexBarriersMutationVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<CombineIndexBarriersMutation> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<CombineIndexBarriersMutation>({
            document: CombineIndexBarriersDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "CombineIndexBarriers",
        "mutation",
        variables,
      );
    },
    CreateDocument(
      variables: CreateDocumentMutationVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<CreateDocumentMutation> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<CreateDocumentMutation>({
            document: CreateDocumentDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "CreateDocument",
        "mutation",
        variables,
      );
    },
    CreateEmptyDocument(
      variables: CreateEmptyDocumentMutationVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<CreateEmptyDocumentMutation> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<CreateEmptyDocumentMutation>({
            document: CreateEmptyDocumentDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "CreateEmptyDocument",
        "mutation",
        variables,
      );
    },
    MutateDocument(
      variables: MutateDocumentMutationVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<MutateDocumentMutation> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<MutateDocumentMutation>({
            document: MutateDocumentDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "MutateDocument",
        "mutation",
        variables,
      );
    },
    MutateDocumentAsync(
      variables: MutateDocumentAsyncMutationVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<MutateDocumentAsyncMutation> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<MutateDocumentAsyncMutation>({
            document: MutateDocumentAsyncDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "MutateDocumentAsync",
        "mutation",
        variables,
      );
    },
    ExecuteBatch(
      variables: ExecuteBatchMutationVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<ExecuteBatchMutation> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<ExecuteBatchMutation>({
            document: ExecuteBatchDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "ExecuteBatch",
        "mutation",
        variables,
      );
    },
    MutateDocumentAsyncWithBarrier(
      variables: MutateDocumentAsyncWithBarrierMutationVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<MutateDocumentAsyncWithBarrierMutation> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<MutateDocumentAsyncWithBarrierMutation>({
            document: MutateDocumentAsyncWithBarrierDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "MutateDocumentAsyncWithBarrier",
        "mutation",
        variables,
      );
    },
    ExecuteBatchWithBarrier(
      variables: ExecuteBatchWithBarrierMutationVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<ExecuteBatchWithBarrierMutation> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<ExecuteBatchWithBarrierMutation>({
            document: ExecuteBatchWithBarrierDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "ExecuteBatchWithBarrier",
        "mutation",
        variables,
      );
    },
    RenameDocument(
      variables: RenameDocumentMutationVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<RenameDocumentMutation> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<RenameDocumentMutation>({
            document: RenameDocumentDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "RenameDocument",
        "mutation",
        variables,
      );
    },
    SetPreferredEditor(
      variables: SetPreferredEditorMutationVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<SetPreferredEditorMutation> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<SetPreferredEditorMutation>({
            document: SetPreferredEditorDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "SetPreferredEditor",
        "mutation",
        variables,
      );
    },
    AddRelationship(
      variables: AddRelationshipMutationVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<AddRelationshipMutation> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<AddRelationshipMutation>({
            document: AddRelationshipDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "AddRelationship",
        "mutation",
        variables,
      );
    },
    UpdateRelationship(
      variables: UpdateRelationshipMutationVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<UpdateRelationshipMutation> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<UpdateRelationshipMutation>({
            document: UpdateRelationshipDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "UpdateRelationship",
        "mutation",
        variables,
      );
    },
    RemoveRelationship(
      variables: RemoveRelationshipMutationVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<RemoveRelationshipMutation> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<RemoveRelationshipMutation>({
            document: RemoveRelationshipDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "RemoveRelationship",
        "mutation",
        variables,
      );
    },
    MoveRelationship(
      variables: MoveRelationshipMutationVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<MoveRelationshipMutation> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<MoveRelationshipMutation>({
            document: MoveRelationshipDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "MoveRelationship",
        "mutation",
        variables,
      );
    },
    DeleteDocument(
      variables: DeleteDocumentMutationVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<DeleteDocumentMutation> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<DeleteDocumentMutation>({
            document: DeleteDocumentDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "DeleteDocument",
        "mutation",
        variables,
      );
    },
    DeleteDocumentSigned(
      variables: DeleteDocumentSignedMutationVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<DeleteDocumentSignedMutation> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<DeleteDocumentSignedMutation>({
            document: DeleteDocumentSignedDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "DeleteDocumentSigned",
        "mutation",
        variables,
      );
    },
    DeleteDocuments(
      variables: DeleteDocumentsMutationVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<DeleteDocumentsMutation> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<DeleteDocumentsMutation>({
            document: DeleteDocumentsDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "DeleteDocuments",
        "mutation",
        variables,
      );
    },
    DocumentChanges(
      variables?: DocumentChangesSubscriptionVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<DocumentChangesSubscription> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<DocumentChangesSubscription>({
            document: DocumentChangesDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "DocumentChanges",
        "subscription",
        variables,
      );
    },
    JobChanges(
      variables: JobChangesSubscriptionVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<JobChangesSubscription> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<JobChangesSubscription>({
            document: JobChangesDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "JobChanges",
        "subscription",
        variables,
      );
    },
    PollSyncEnvelopes(
      variables: PollSyncEnvelopesQueryVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<PollSyncEnvelopesQuery> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<PollSyncEnvelopesQuery>({
            document: PollSyncEnvelopesDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "PollSyncEnvelopes",
        "query",
        variables,
      );
    },
    TouchChannel(
      variables: TouchChannelMutationVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<TouchChannelMutation> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<TouchChannelMutation>({
            document: TouchChannelDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "TouchChannel",
        "mutation",
        variables,
      );
    },
    PushSyncEnvelopes(
      variables: PushSyncEnvelopesMutationVariables,
      requestHeaders?: GraphQLClientRequestHeaders,
      signal?: RequestInit["signal"],
    ): Promise<PushSyncEnvelopesMutation> {
      return withWrapper(
        (wrappedRequestHeaders) =>
          client.request<PushSyncEnvelopesMutation>({
            document: PushSyncEnvelopesDocument,
            variables,
            requestHeaders: { ...requestHeaders, ...wrappedRequestHeaders },
            signal,
          }),
        "PushSyncEnvelopes",
        "mutation",
        variables,
      );
    },
  };
}
export type Sdk = ReturnType<typeof getSdk>;
