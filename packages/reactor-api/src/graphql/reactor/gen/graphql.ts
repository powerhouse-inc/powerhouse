import type {
  GraphQLResolveInfo,
  GraphQLScalarType,
  GraphQLScalarTypeConfig,
} from "graphql";
import type { Context } from "../../types.js";
import * as z from "zod";
import type { DocumentNode } from "graphql";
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
export type Omit<T, K extends keyof T> = Pick<T, Exclude<keyof T, K>>;
export type RequireFields<T, K extends keyof T> = Omit<T, K> & {
  [P in K]-?: NonNullable<T[P]>;
};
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

export type WithIndex<TObject> = TObject & Record<string, any>;
export type ResolversObject<TObject> = WithIndex<TObject>;

export type ResolverTypeWrapper<T> = Promise<T> | T;

export type ResolverWithResolve<TResult, TParent, TContext, TArgs> = {
  resolve: ResolverFn<TResult, TParent, TContext, TArgs>;
};
export type Resolver<
  TResult,
  TParent = Record<PropertyKey, never>,
  TContext = Record<PropertyKey, never>,
  TArgs = Record<PropertyKey, never>,
> =
  | ResolverFn<TResult, TParent, TContext, TArgs>
  | ResolverWithResolve<TResult, TParent, TContext, TArgs>;

export type ResolverFn<TResult, TParent, TContext, TArgs> = (
  parent: TParent,
  args: TArgs,
  context: TContext,
  info: GraphQLResolveInfo,
) => Promise<TResult> | TResult;

export type SubscriptionSubscribeFn<TResult, TParent, TContext, TArgs> = (
  parent: TParent,
  args: TArgs,
  context: TContext,
  info: GraphQLResolveInfo,
) => AsyncIterable<TResult> | Promise<AsyncIterable<TResult>>;

export type SubscriptionResolveFn<TResult, TParent, TContext, TArgs> = (
  parent: TParent,
  args: TArgs,
  context: TContext,
  info: GraphQLResolveInfo,
) => TResult | Promise<TResult>;

export interface SubscriptionSubscriberObject<
  TResult,
  TKey extends string,
  TParent,
  TContext,
  TArgs,
> {
  subscribe: SubscriptionSubscribeFn<
    { [key in TKey]: TResult },
    TParent,
    TContext,
    TArgs
  >;
  resolve?: SubscriptionResolveFn<
    TResult,
    { [key in TKey]: TResult },
    TContext,
    TArgs
  >;
}

export interface SubscriptionResolverObject<TResult, TParent, TContext, TArgs> {
  subscribe: SubscriptionSubscribeFn<any, TParent, TContext, TArgs>;
  resolve: SubscriptionResolveFn<TResult, any, TContext, TArgs>;
}

export type SubscriptionObject<
  TResult,
  TKey extends string,
  TParent,
  TContext,
  TArgs,
> =
  | SubscriptionSubscriberObject<TResult, TKey, TParent, TContext, TArgs>
  | SubscriptionResolverObject<TResult, TParent, TContext, TArgs>;

export type SubscriptionResolver<
  TResult,
  TKey extends string,
  TParent = Record<PropertyKey, never>,
  TContext = Record<PropertyKey, never>,
  TArgs = Record<PropertyKey, never>,
> =
  | ((
      ...args: any[]
    ) => SubscriptionObject<TResult, TKey, TParent, TContext, TArgs>)
  | SubscriptionObject<TResult, TKey, TParent, TContext, TArgs>;

export type TypeResolveFn<
  TTypes,
  TParent = Record<PropertyKey, never>,
  TContext = Record<PropertyKey, never>,
> = (
  parent: TParent,
  context: TContext,
  info: GraphQLResolveInfo,
) => Maybe<TTypes> | Promise<Maybe<TTypes>>;

export type IsTypeOfResolverFn<
  T = Record<PropertyKey, never>,
  TContext = Record<PropertyKey, never>,
> = (
  obj: T,
  context: TContext,
  info: GraphQLResolveInfo,
) => boolean | Promise<boolean>;

export type NextResolverFn<T> = () => Promise<T>;

export type DirectiveResolverFn<
  TResult = Record<PropertyKey, never>,
  TParent = Record<PropertyKey, never>,
  TContext = Record<PropertyKey, never>,
  TArgs = Record<PropertyKey, never>,
> = (
  next: NextResolverFn<TResult>,
  parent: TParent,
  args: TArgs,
  context: TContext,
  info: GraphQLResolveInfo,
) => TResult | Promise<TResult>;

/** Mapping of union types */
export type ResolversUnionTypes<_RefType extends Record<string, unknown>> =
  ResolversObject<{
    DriveNode: DriveFileNode | DriveFolderNode;
  }>;

/** Mapping between all available schema types and the resolvers types */
export type ResolversTypes = ResolversObject<{
  Action: ResolverTypeWrapper<Action>;
  ActionCandidateInput: ActionCandidateInput;
  ActionContext: ResolverTypeWrapper<ActionContext>;
  ActionContextInput: ActionContextInput;
  ActionEvaluation: ResolverTypeWrapper<ActionEvaluation>;
  ActionEvaluations: ResolverTypeWrapper<ActionEvaluations>;
  ActionInput: ActionInput;
  AuthDecision: AuthDecision;
  BatchExecutionResult: ResolverTypeWrapper<BatchExecutionResult>;
  BatchJobResult: ResolverTypeWrapper<BatchJobResult>;
  Boolean: ResolverTypeWrapper<Scalars["Boolean"]["output"]>;
  ChannelMeta: ResolverTypeWrapper<ChannelMeta>;
  ChannelMetaInput: ChannelMetaInput;
  ConsistencyCoordinate: ResolverTypeWrapper<ConsistencyCoordinate>;
  ConsistencyCoordinateInput: ConsistencyCoordinateInput;
  ConsistencyToken: ResolverTypeWrapper<ConsistencyToken>;
  ConsistencyTokenInput: ConsistencyTokenInput;
  CreateDefaults: ResolverTypeWrapper<CreateDefaults>;
  DateTime: ResolverTypeWrapper<Scalars["DateTime"]["output"]>;
  DeadLetterInfo: ResolverTypeWrapper<DeadLetterInfo>;
  DocumentChangeContext: ResolverTypeWrapper<DocumentChangeContext>;
  DocumentChangeEvent: ResolverTypeWrapper<DocumentChangeEvent>;
  DocumentChangeType: DocumentChangeType;
  DocumentModelGlobalState: ResolverTypeWrapper<DocumentModelGlobalState>;
  DocumentModelResultPage: ResolverTypeWrapper<DocumentModelResultPage>;
  DocumentOperationsFilterInput: DocumentOperationsFilterInput;
  DocumentRelationship: ResolverTypeWrapper<DocumentRelationship>;
  DocumentRelationshipResultPage: ResolverTypeWrapper<DocumentRelationshipResultPage>;
  DocumentWithChildren: ResolverTypeWrapper<DocumentWithChildren>;
  DriveFileNode: ResolverTypeWrapper<DriveFileNode>;
  DriveFolderNode: ResolverTypeWrapper<DriveFolderNode>;
  DriveNode: ResolverTypeWrapper<
    ResolversUnionTypes<ResolversTypes>["DriveNode"]
  >;
  DriveNodeKind: DriveNodeKind;
  DriveNodePage: ResolverTypeWrapper<
    Omit<DriveNodePage, "results"> & {
      results: ReadonlyArray<ResolversTypes["DriveNode"]>;
    }
  >;
  ExecutionJobInput: ExecutionJobInput;
  ID: ResolverTypeWrapper<Scalars["ID"]["output"]>;
  Int: ResolverTypeWrapper<Scalars["Int"]["output"]>;
  JSONObject: ResolverTypeWrapper<Scalars["JSONObject"]["output"]>;
  JobBatchMeta: ResolverTypeWrapper<JobBatchMeta>;
  JobChangeEvent: ResolverTypeWrapper<JobChangeEvent>;
  JobInfo: ResolverTypeWrapper<JobInfo>;
  MoveRelationshipResult: ResolverTypeWrapper<MoveRelationshipResult>;
  Mutation: ResolverTypeWrapper<Record<PropertyKey, never>>;
  OperationContext: ResolverTypeWrapper<OperationContext>;
  OperationContextInput: OperationContextInput;
  OperationInput: OperationInput;
  OperationWithContext: ResolverTypeWrapper<OperationWithContext>;
  OperationWithContextInput: OperationWithContextInput;
  OperationsFilterInput: OperationsFilterInput;
  PHDocument: ResolverTypeWrapper<PhDocument>;
  PHDocumentResultPage: ResolverTypeWrapper<PhDocumentResultPage>;
  PagingInput: PagingInput;
  PeerAgreement: ResolverTypeWrapper<PeerAgreement>;
  PeerAgreementLimit: ResolverTypeWrapper<PeerAgreementLimit>;
  PeerAgreementMember: ResolverTypeWrapper<PeerAgreementMember>;
  PollSyncEnvelopesResult: ResolverTypeWrapper<PollSyncEnvelopesResult>;
  PropagationMode: PropagationMode;
  Query: ResolverTypeWrapper<Record<PropertyKey, never>>;
  ReactorCreateReceipt: ResolverTypeWrapper<ReactorCreateReceipt>;
  ReactorIndexId: ReactorIndexId;
  ReactorIndexPage: ResolverTypeWrapper<ReactorIndexPage>;
  ReactorIndexProbe: ReactorIndexProbe;
  ReactorIndexRequest: ReactorIndexRequest;
  ReactorIndexUpdate: ResolverTypeWrapper<ReactorIndexUpdate>;
  ReactorOperation: ResolverTypeWrapper<ReactorOperation>;
  ReactorOperationResultPage: ResolverTypeWrapper<ReactorOperationResultPage>;
  ReactorSigner: ResolverTypeWrapper<ReactorSigner>;
  ReactorSignerApp: ResolverTypeWrapper<ReactorSignerApp>;
  ReactorSignerAppInput: ReactorSignerAppInput;
  ReactorSignerInput: ReactorSignerInput;
  ReactorSignerUser: ResolverTypeWrapper<ReactorSignerUser>;
  ReactorSignerUserInput: ReactorSignerUserInput;
  ReactorWriteBarrier: ResolverTypeWrapper<ReactorWriteBarrier>;
  Remote: ResolverTypeWrapper<Remote>;
  RemoteCursor: ResolverTypeWrapper<RemoteCursor>;
  RemoteCursorInput: RemoteCursorInput;
  RemoteFilterInput: RemoteFilterInput;
  Revision: ResolverTypeWrapper<Revision>;
  SearchFilterInput: SearchFilterInput;
  String: ResolverTypeWrapper<Scalars["String"]["output"]>;
  Subscription: ResolverTypeWrapper<Record<PropertyKey, never>>;
  SyncEnvelope: ResolverTypeWrapper<SyncEnvelope>;
  SyncEnvelopeInput: SyncEnvelopeInput;
  SyncEnvelopeType: SyncEnvelopeType;
  SyncHold: ResolverTypeWrapper<SyncHold>;
  SyncHoldReason: ResolverTypeWrapper<SyncHoldReason>;
  SyncRefusalInput: SyncRefusalInput;
  SyncSession: ResolverTypeWrapper<SyncSession>;
  TouchChannelInput: TouchChannelInput;
  TouchChannelResult: ResolverTypeWrapper<TouchChannelResult>;
  UndoRedoTargets: ResolverTypeWrapper<UndoRedoTargets>;
  ViewFilterInput: ViewFilterInput;
}>;

/** Mapping between all available schema types and the resolvers parents */
export type ResolversParentTypes = ResolversObject<{
  Action: Action;
  ActionCandidateInput: ActionCandidateInput;
  ActionContext: ActionContext;
  ActionContextInput: ActionContextInput;
  ActionEvaluation: ActionEvaluation;
  ActionEvaluations: ActionEvaluations;
  ActionInput: ActionInput;
  BatchExecutionResult: BatchExecutionResult;
  BatchJobResult: BatchJobResult;
  Boolean: Scalars["Boolean"]["output"];
  ChannelMeta: ChannelMeta;
  ChannelMetaInput: ChannelMetaInput;
  ConsistencyCoordinate: ConsistencyCoordinate;
  ConsistencyCoordinateInput: ConsistencyCoordinateInput;
  ConsistencyToken: ConsistencyToken;
  ConsistencyTokenInput: ConsistencyTokenInput;
  CreateDefaults: CreateDefaults;
  DateTime: Scalars["DateTime"]["output"];
  DeadLetterInfo: DeadLetterInfo;
  DocumentChangeContext: DocumentChangeContext;
  DocumentChangeEvent: DocumentChangeEvent;
  DocumentModelGlobalState: DocumentModelGlobalState;
  DocumentModelResultPage: DocumentModelResultPage;
  DocumentOperationsFilterInput: DocumentOperationsFilterInput;
  DocumentRelationship: DocumentRelationship;
  DocumentRelationshipResultPage: DocumentRelationshipResultPage;
  DocumentWithChildren: DocumentWithChildren;
  DriveFileNode: DriveFileNode;
  DriveFolderNode: DriveFolderNode;
  DriveNode: ResolversUnionTypes<ResolversParentTypes>["DriveNode"];
  DriveNodePage: Omit<DriveNodePage, "results"> & {
    results: ReadonlyArray<ResolversParentTypes["DriveNode"]>;
  };
  ExecutionJobInput: ExecutionJobInput;
  ID: Scalars["ID"]["output"];
  Int: Scalars["Int"]["output"];
  JSONObject: Scalars["JSONObject"]["output"];
  JobBatchMeta: JobBatchMeta;
  JobChangeEvent: JobChangeEvent;
  JobInfo: JobInfo;
  MoveRelationshipResult: MoveRelationshipResult;
  Mutation: Record<PropertyKey, never>;
  OperationContext: OperationContext;
  OperationContextInput: OperationContextInput;
  OperationInput: OperationInput;
  OperationWithContext: OperationWithContext;
  OperationWithContextInput: OperationWithContextInput;
  OperationsFilterInput: OperationsFilterInput;
  PHDocument: PhDocument;
  PHDocumentResultPage: PhDocumentResultPage;
  PagingInput: PagingInput;
  PeerAgreement: PeerAgreement;
  PeerAgreementLimit: PeerAgreementLimit;
  PeerAgreementMember: PeerAgreementMember;
  PollSyncEnvelopesResult: PollSyncEnvelopesResult;
  Query: Record<PropertyKey, never>;
  ReactorCreateReceipt: ReactorCreateReceipt;
  ReactorIndexId: ReactorIndexId;
  ReactorIndexPage: ReactorIndexPage;
  ReactorIndexProbe: ReactorIndexProbe;
  ReactorIndexRequest: ReactorIndexRequest;
  ReactorIndexUpdate: ReactorIndexUpdate;
  ReactorOperation: ReactorOperation;
  ReactorOperationResultPage: ReactorOperationResultPage;
  ReactorSigner: ReactorSigner;
  ReactorSignerApp: ReactorSignerApp;
  ReactorSignerAppInput: ReactorSignerAppInput;
  ReactorSignerInput: ReactorSignerInput;
  ReactorSignerUser: ReactorSignerUser;
  ReactorSignerUserInput: ReactorSignerUserInput;
  ReactorWriteBarrier: ReactorWriteBarrier;
  Remote: Remote;
  RemoteCursor: RemoteCursor;
  RemoteCursorInput: RemoteCursorInput;
  RemoteFilterInput: RemoteFilterInput;
  Revision: Revision;
  SearchFilterInput: SearchFilterInput;
  String: Scalars["String"]["output"];
  Subscription: Record<PropertyKey, never>;
  SyncEnvelope: SyncEnvelope;
  SyncEnvelopeInput: SyncEnvelopeInput;
  SyncHold: SyncHold;
  SyncHoldReason: SyncHoldReason;
  SyncRefusalInput: SyncRefusalInput;
  SyncSession: SyncSession;
  TouchChannelInput: TouchChannelInput;
  TouchChannelResult: TouchChannelResult;
  UndoRedoTargets: UndoRedoTargets;
  ViewFilterInput: ViewFilterInput;
}>;

export type ActionResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["Action"] =
    ResolversParentTypes["Action"],
> = ResolversObject<{
  context?: Resolver<
    Maybe<ResolversTypes["ActionContext"]>,
    ParentType,
    ContextType
  >;
  id?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  input?: Resolver<ResolversTypes["JSONObject"], ParentType, ContextType>;
  scope?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  timestampUtcMs?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  type?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
}>;

export type ActionContextResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["ActionContext"] =
    ResolversParentTypes["ActionContext"],
> = ResolversObject<{
  signer?: Resolver<
    Maybe<ResolversTypes["ReactorSigner"]>,
    ParentType,
    ContextType
  >;
}>;

export type ActionEvaluationResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["ActionEvaluation"] =
    ResolversParentTypes["ActionEvaluation"],
> = ResolversObject<{
  decision?: Resolver<ResolversTypes["AuthDecision"], ParentType, ContextType>;
  reason?: Resolver<Maybe<ResolversTypes["String"]>, ParentType, ContextType>;
}>;

export type ActionEvaluationsResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["ActionEvaluations"] =
    ResolversParentTypes["ActionEvaluations"],
> = ResolversObject<{
  allAllowed?: Resolver<ResolversTypes["Boolean"], ParentType, ContextType>;
  allDenied?: Resolver<ResolversTypes["Boolean"], ParentType, ContextType>;
  anyAllowed?: Resolver<ResolversTypes["Boolean"], ParentType, ContextType>;
  anyDenied?: Resolver<ResolversTypes["Boolean"], ParentType, ContextType>;
  evaluations?: Resolver<
    ReadonlyArray<ResolversTypes["ActionEvaluation"]>,
    ParentType,
    ContextType
  >;
}>;

export type BatchExecutionResultResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["BatchExecutionResult"] =
    ResolversParentTypes["BatchExecutionResult"],
> = ResolversObject<{
  jobs?: Resolver<
    ReadonlyArray<ResolversTypes["BatchJobResult"]>,
    ParentType,
    ContextType
  >;
}>;

export type BatchJobResultResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["BatchJobResult"] =
    ResolversParentTypes["BatchJobResult"],
> = ResolversObject<{
  job?: Resolver<ResolversTypes["JobInfo"], ParentType, ContextType>;
  key?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
}>;

export type ChannelMetaResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["ChannelMeta"] =
    ResolversParentTypes["ChannelMeta"],
> = ResolversObject<{
  id?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
}>;

export type ConsistencyCoordinateResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["ConsistencyCoordinate"] =
    ResolversParentTypes["ConsistencyCoordinate"],
> = ResolversObject<{
  branch?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  documentId?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  operationIndex?: Resolver<ResolversTypes["Int"], ParentType, ContextType>;
  scope?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
}>;

export type ConsistencyTokenResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["ConsistencyToken"] =
    ResolversParentTypes["ConsistencyToken"],
> = ResolversObject<{
  coordinates?: Resolver<
    ReadonlyArray<ResolversTypes["ConsistencyCoordinate"]>,
    ParentType,
    ContextType
  >;
  createdAtUtcIso?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  indexBarrier?: Resolver<
    Maybe<ResolversTypes["String"]>,
    ParentType,
    ContextType
  >;
  version?: Resolver<ResolversTypes["Int"], ParentType, ContextType>;
}>;

export type CreateDefaultsResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["CreateDefaults"] =
    ResolversParentTypes["CreateDefaults"],
> = ResolversObject<{
  protocolVersions?: Resolver<
    ResolversTypes["JSONObject"],
    ParentType,
    ContextType
  >;
  signaturePolicy?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
}>;

export interface DateTimeScalarConfig extends GraphQLScalarTypeConfig<
  ResolversTypes["DateTime"],
  any
> {
  name: "DateTime";
}

export type DeadLetterInfoResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["DeadLetterInfo"] =
    ResolversParentTypes["DeadLetterInfo"],
> = ResolversObject<{
  branch?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  documentId?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  error?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  errorType?: Resolver<
    Maybe<ResolversTypes["String"]>,
    ParentType,
    ContextType
  >;
  jobId?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  operationCount?: Resolver<ResolversTypes["Int"], ParentType, ContextType>;
  scopes?: Resolver<
    ReadonlyArray<ResolversTypes["String"]>,
    ParentType,
    ContextType
  >;
}>;

export type DocumentChangeContextResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["DocumentChangeContext"] =
    ResolversParentTypes["DocumentChangeContext"],
> = ResolversObject<{
  childId?: Resolver<Maybe<ResolversTypes["String"]>, ParentType, ContextType>;
  parentId?: Resolver<Maybe<ResolversTypes["String"]>, ParentType, ContextType>;
}>;

export type DocumentChangeEventResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["DocumentChangeEvent"] =
    ResolversParentTypes["DocumentChangeEvent"],
> = ResolversObject<{
  context?: Resolver<
    Maybe<ResolversTypes["DocumentChangeContext"]>,
    ParentType,
    ContextType
  >;
  documents?: Resolver<
    ReadonlyArray<ResolversTypes["PHDocument"]>,
    ParentType,
    ContextType
  >;
  type?: Resolver<
    ResolversTypes["DocumentChangeType"],
    ParentType,
    ContextType
  >;
}>;

export type DocumentModelGlobalStateResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["DocumentModelGlobalState"] =
    ResolversParentTypes["DocumentModelGlobalState"],
> = ResolversObject<{
  id?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  name?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  namespace?: Resolver<
    Maybe<ResolversTypes["String"]>,
    ParentType,
    ContextType
  >;
  specification?: Resolver<
    ResolversTypes["JSONObject"],
    ParentType,
    ContextType
  >;
  version?: Resolver<Maybe<ResolversTypes["String"]>, ParentType, ContextType>;
}>;

export type DocumentModelResultPageResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["DocumentModelResultPage"] =
    ResolversParentTypes["DocumentModelResultPage"],
> = ResolversObject<{
  cursor?: Resolver<Maybe<ResolversTypes["String"]>, ParentType, ContextType>;
  hasNextPage?: Resolver<ResolversTypes["Boolean"], ParentType, ContextType>;
  hasPreviousPage?: Resolver<
    ResolversTypes["Boolean"],
    ParentType,
    ContextType
  >;
  items?: Resolver<
    ReadonlyArray<ResolversTypes["DocumentModelGlobalState"]>,
    ParentType,
    ContextType
  >;
}>;

export type DocumentRelationshipResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["DocumentRelationship"] =
    ResolversParentTypes["DocumentRelationship"],
> = ResolversObject<{
  createdAt?: Resolver<ResolversTypes["DateTime"], ParentType, ContextType>;
  metadata?: Resolver<
    Maybe<ResolversTypes["JSONObject"]>,
    ParentType,
    ContextType
  >;
  relationshipType?: Resolver<
    ResolversTypes["String"],
    ParentType,
    ContextType
  >;
  sourceId?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  targetId?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  updatedAt?: Resolver<ResolversTypes["DateTime"], ParentType, ContextType>;
}>;

export type DocumentRelationshipResultPageResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["DocumentRelationshipResultPage"] =
    ResolversParentTypes["DocumentRelationshipResultPage"],
> = ResolversObject<{
  cursor?: Resolver<Maybe<ResolversTypes["String"]>, ParentType, ContextType>;
  hasNextPage?: Resolver<ResolversTypes["Boolean"], ParentType, ContextType>;
  hasPreviousPage?: Resolver<
    ResolversTypes["Boolean"],
    ParentType,
    ContextType
  >;
  items?: Resolver<
    ReadonlyArray<ResolversTypes["DocumentRelationship"]>,
    ParentType,
    ContextType
  >;
}>;

export type DocumentWithChildrenResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["DocumentWithChildren"] =
    ResolversParentTypes["DocumentWithChildren"],
> = ResolversObject<{
  childIds?: Resolver<
    ReadonlyArray<ResolversTypes["String"]>,
    ParentType,
    ContextType
  >;
  document?: Resolver<ResolversTypes["PHDocument"], ParentType, ContextType>;
}>;

export type DriveFileNodeResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["DriveFileNode"] =
    ResolversParentTypes["DriveFileNode"],
> = ResolversObject<{
  documentType?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  driveId?: Resolver<ResolversTypes["ID"], ParentType, ContextType>;
  id?: Resolver<ResolversTypes["ID"], ParentType, ContextType>;
  name?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  parentFolder?: Resolver<Maybe<ResolversTypes["ID"]>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type DriveFolderNodeResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["DriveFolderNode"] =
    ResolversParentTypes["DriveFolderNode"],
> = ResolversObject<{
  driveId?: Resolver<ResolversTypes["ID"], ParentType, ContextType>;
  id?: Resolver<ResolversTypes["ID"], ParentType, ContextType>;
  name?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  parentFolder?: Resolver<Maybe<ResolversTypes["ID"]>, ParentType, ContextType>;
  __isTypeOf?: IsTypeOfResolverFn<ParentType, ContextType>;
}>;

export type DriveNodeResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["DriveNode"] =
    ResolversParentTypes["DriveNode"],
> = ResolversObject<{
  __resolveType: TypeResolveFn<
    "DriveFileNode" | "DriveFolderNode",
    ParentType,
    ContextType
  >;
}>;

export type DriveNodePageResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["DriveNodePage"] =
    ResolversParentTypes["DriveNodePage"],
> = ResolversObject<{
  hasMore?: Resolver<ResolversTypes["Boolean"], ParentType, ContextType>;
  nextCursor?: Resolver<
    Maybe<ResolversTypes["String"]>,
    ParentType,
    ContextType
  >;
  results?: Resolver<
    ReadonlyArray<ResolversTypes["DriveNode"]>,
    ParentType,
    ContextType
  >;
}>;

export interface JsonObjectScalarConfig extends GraphQLScalarTypeConfig<
  ResolversTypes["JSONObject"],
  any
> {
  name: "JSONObject";
}

export type JobBatchMetaResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["JobBatchMeta"] =
    ResolversParentTypes["JobBatchMeta"],
> = ResolversObject<{
  batchId?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  batchJobIds?: Resolver<
    ReadonlyArray<ResolversTypes["String"]>,
    ParentType,
    ContextType
  >;
}>;

export type JobChangeEventResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["JobChangeEvent"] =
    ResolversParentTypes["JobChangeEvent"],
> = ResolversObject<{
  error?: Resolver<Maybe<ResolversTypes["String"]>, ParentType, ContextType>;
  jobId?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  result?: Resolver<
    Maybe<ResolversTypes["JSONObject"]>,
    ParentType,
    ContextType
  >;
  status?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
}>;

export type JobInfoResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["JobInfo"] =
    ResolversParentTypes["JobInfo"],
> = ResolversObject<{
  completedAt?: Resolver<
    Maybe<ResolversTypes["DateTime"]>,
    ParentType,
    ContextType
  >;
  consistencyToken?: Resolver<
    ResolversTypes["ConsistencyToken"],
    ParentType,
    ContextType
  >;
  createdAt?: Resolver<ResolversTypes["DateTime"], ParentType, ContextType>;
  documentId?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  error?: Resolver<Maybe<ResolversTypes["String"]>, ParentType, ContextType>;
  errorName?: Resolver<
    Maybe<ResolversTypes["String"]>,
    ParentType,
    ContextType
  >;
  id?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  meta?: Resolver<ResolversTypes["JobBatchMeta"], ParentType, ContextType>;
  result?: Resolver<
    Maybe<ResolversTypes["JSONObject"]>,
    ParentType,
    ContextType
  >;
  status?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
}>;

export type MoveRelationshipResultResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["MoveRelationshipResult"] =
    ResolversParentTypes["MoveRelationshipResult"],
> = ResolversObject<{
  source?: Resolver<ResolversTypes["PHDocument"], ParentType, ContextType>;
  target?: Resolver<ResolversTypes["PHDocument"], ParentType, ContextType>;
}>;

export type MutationResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["Mutation"] =
    ResolversParentTypes["Mutation"],
> = ResolversObject<{
  addRelationship?: Resolver<
    ResolversTypes["PHDocument"],
    ParentType,
    ContextType,
    RequireFields<MutationAddRelationshipArgs, "relationshipType">
  >;
  addRemoteDrive?: Resolver<
    ResolversTypes["Remote"],
    ParentType,
    ContextType,
    RequireFields<MutationAddRemoteDriveArgs, "url">
  >;
  combineIndexBarriers?: Resolver<
    ResolversTypes["ReactorWriteBarrier"],
    ParentType,
    ContextType,
    RequireFields<
      MutationCombineIndexBarriersArgs,
      "formatVersion" | "references"
    >
  >;
  createDocument?: Resolver<
    ResolversTypes["PHDocument"],
    ParentType,
    ContextType,
    RequireFields<MutationCreateDocumentArgs, "document">
  >;
  createDocumentWithBarrier?: Resolver<
    ResolversTypes["ReactorCreateReceipt"],
    ParentType,
    ContextType,
    RequireFields<MutationCreateDocumentWithBarrierArgs, "document">
  >;
  createEmptyDocument?: Resolver<
    ResolversTypes["PHDocument"],
    ParentType,
    ContextType,
    RequireFields<MutationCreateEmptyDocumentArgs, "documentType">
  >;
  deleteDocument?: Resolver<
    ResolversTypes["Boolean"],
    ParentType,
    ContextType,
    Partial<MutationDeleteDocumentArgs>
  >;
  deleteDocumentWithBarrier?: Resolver<
    ResolversTypes["ReactorWriteBarrier"],
    ParentType,
    ContextType,
    RequireFields<MutationDeleteDocumentWithBarrierArgs, "idOrSlug">
  >;
  deleteDocuments?: Resolver<
    ResolversTypes["Boolean"],
    ParentType,
    ContextType,
    Partial<MutationDeleteDocumentsArgs>
  >;
  execute?: Resolver<
    ResolversTypes["PHDocument"],
    ParentType,
    ContextType,
    RequireFields<MutationExecuteArgs, "actions">
  >;
  executeAsync?: Resolver<
    ResolversTypes["JobInfo"],
    ParentType,
    ContextType,
    RequireFields<MutationExecuteAsyncArgs, "actions">
  >;
  executeBatch?: Resolver<
    ResolversTypes["BatchExecutionResult"],
    ParentType,
    ContextType,
    RequireFields<MutationExecuteBatchArgs, "jobs">
  >;
  moveRelationship?: Resolver<
    ResolversTypes["MoveRelationshipResult"],
    ParentType,
    ContextType,
    RequireFields<MutationMoveRelationshipArgs, "relationshipType">
  >;
  mutateDocument?: Resolver<
    ResolversTypes["PHDocument"],
    ParentType,
    ContextType,
    RequireFields<MutationMutateDocumentArgs, "actions" | "documentIdentifier">
  >;
  mutateDocumentAsync?: Resolver<
    ResolversTypes["String"],
    ParentType,
    ContextType,
    RequireFields<
      MutationMutateDocumentAsyncArgs,
      "actions" | "documentIdentifier"
    >
  >;
  publishDrive?: Resolver<
    ResolversTypes["Remote"],
    ParentType,
    ContextType,
    RequireFields<MutationPublishDriveArgs, "url">
  >;
  pushSyncEnvelopes?: Resolver<
    ResolversTypes["Boolean"],
    ParentType,
    ContextType,
    RequireFields<MutationPushSyncEnvelopesArgs, "envelopes">
  >;
  removeRelationship?: Resolver<
    ResolversTypes["PHDocument"],
    ParentType,
    ContextType,
    RequireFields<MutationRemoveRelationshipArgs, "relationshipType">
  >;
  removeRemoteDrive?: Resolver<
    ResolversTypes["Boolean"],
    ParentType,
    ContextType,
    RequireFields<MutationRemoveRemoteDriveArgs, "name">
  >;
  renameDocument?: Resolver<
    ResolversTypes["PHDocument"],
    ParentType,
    ContextType,
    RequireFields<MutationRenameDocumentArgs, "name">
  >;
  setPreferredEditor?: Resolver<
    ResolversTypes["PHDocument"],
    ParentType,
    ContextType,
    Partial<MutationSetPreferredEditorArgs>
  >;
  syncSessionApproval?: Resolver<
    ResolversTypes["SyncSession"],
    ParentType,
    ContextType,
    RequireFields<MutationSyncSessionApprovalArgs, "host">
  >;
  touchChannel?: Resolver<
    ResolversTypes["TouchChannelResult"],
    ParentType,
    ContextType,
    RequireFields<MutationTouchChannelArgs, "input">
  >;
  updateRelationship?: Resolver<
    ResolversTypes["PHDocument"],
    ParentType,
    ContextType,
    RequireFields<MutationUpdateRelationshipArgs, "relationshipType">
  >;
}>;

export type OperationContextResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["OperationContext"] =
    ResolversParentTypes["OperationContext"],
> = ResolversObject<{
  branch?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  documentId?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  documentType?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  ordinal?: Resolver<ResolversTypes["Int"], ParentType, ContextType>;
  scope?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
}>;

export type OperationWithContextResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["OperationWithContext"] =
    ResolversParentTypes["OperationWithContext"],
> = ResolversObject<{
  context?: Resolver<
    ResolversTypes["OperationContext"],
    ParentType,
    ContextType
  >;
  operation?: Resolver<
    ResolversTypes["ReactorOperation"],
    ParentType,
    ContextType
  >;
}>;

export type PhDocumentResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["PHDocument"] =
    ResolversParentTypes["PHDocument"],
> = ResolversObject<{
  createdAtUtcIso?: Resolver<
    ResolversTypes["DateTime"],
    ParentType,
    ContextType
  >;
  documentType?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  id?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  lastModifiedAtUtcIso?: Resolver<
    ResolversTypes["DateTime"],
    ParentType,
    ContextType
  >;
  meta?: Resolver<Maybe<ResolversTypes["JSONObject"]>, ParentType, ContextType>;
  name?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  operations?: Resolver<
    Maybe<ResolversTypes["ReactorOperationResultPage"]>,
    ParentType,
    ContextType,
    Partial<PhDocumentOperationsArgs>
  >;
  preferredEditor?: Resolver<
    Maybe<ResolversTypes["String"]>,
    ParentType,
    ContextType
  >;
  protocolVersions?: Resolver<
    Maybe<ResolversTypes["JSONObject"]>,
    ParentType,
    ContextType
  >;
  revisionsList?: Resolver<
    ReadonlyArray<ResolversTypes["Revision"]>,
    ParentType,
    ContextType
  >;
  slug?: Resolver<Maybe<ResolversTypes["String"]>, ParentType, ContextType>;
  state?: Resolver<ResolversTypes["JSONObject"], ParentType, ContextType>;
}>;

export type PhDocumentResultPageResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["PHDocumentResultPage"] =
    ResolversParentTypes["PHDocumentResultPage"],
> = ResolversObject<{
  cursor?: Resolver<Maybe<ResolversTypes["String"]>, ParentType, ContextType>;
  hasNextPage?: Resolver<ResolversTypes["Boolean"], ParentType, ContextType>;
  hasPreviousPage?: Resolver<
    ResolversTypes["Boolean"],
    ParentType,
    ContextType
  >;
  items?: Resolver<
    ReadonlyArray<ResolversTypes["PHDocument"]>,
    ParentType,
    ContextType
  >;
}>;

export type PeerAgreementResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["PeerAgreement"] =
    ResolversParentTypes["PeerAgreement"],
> = ResolversObject<{
  collectionId?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  limitedBy?: Resolver<
    ReadonlyArray<ResolversTypes["PeerAgreementLimit"]>,
    ParentType,
    ContextType
  >;
  local?: Resolver<ResolversTypes["JSONObject"], ParentType, ContextType>;
  members?: Resolver<
    ReadonlyArray<ResolversTypes["PeerAgreementMember"]>,
    ParentType,
    ContextType
  >;
}>;

export type PeerAgreementLimitResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["PeerAgreementLimit"] =
    ResolversParentTypes["PeerAgreementLimit"],
> = ResolversObject<{
  protocol?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  remoteNames?: Resolver<
    ReadonlyArray<ResolversTypes["String"]>,
    ParentType,
    ContextType
  >;
}>;

export type PeerAgreementMemberResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["PeerAgreementMember"] =
    ResolversParentTypes["PeerAgreementMember"],
> = ResolversObject<{
  announced?: Resolver<ResolversTypes["Boolean"], ParentType, ContextType>;
  features?: Resolver<ResolversTypes["JSONObject"], ParentType, ContextType>;
  protocols?: Resolver<ResolversTypes["JSONObject"], ParentType, ContextType>;
  remoteName?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
}>;

export type PollSyncEnvelopesResultResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["PollSyncEnvelopesResult"] =
    ResolversParentTypes["PollSyncEnvelopesResult"],
> = ResolversObject<{
  ackOrdinal?: Resolver<ResolversTypes["Int"], ParentType, ContextType>;
  deadLetters?: Resolver<
    ReadonlyArray<ResolversTypes["DeadLetterInfo"]>,
    ParentType,
    ContextType
  >;
  envelopes?: Resolver<
    ReadonlyArray<ResolversTypes["SyncEnvelope"]>,
    ParentType,
    ContextType
  >;
  hasMore?: Resolver<ResolversTypes["Boolean"], ParentType, ContextType>;
  manifestRevision?: Resolver<
    Maybe<ResolversTypes["String"]>,
    ParentType,
    ContextType
  >;
  peerManifestRevision?: Resolver<
    Maybe<ResolversTypes["String"]>,
    ParentType,
    ContextType
  >;
}>;

export type QueryResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["Query"] =
    ResolversParentTypes["Query"],
> = ResolversObject<{
  createDefaults?: Resolver<
    ResolversTypes["CreateDefaults"],
    ParentType,
    ContextType,
    Partial<QueryCreateDefaultsArgs>
  >;
  document?: Resolver<
    Maybe<ResolversTypes["DocumentWithChildren"]>,
    ParentType,
    ContextType,
    Partial<QueryDocumentArgs>
  >;
  documentIncomingRelationshipEdges?: Resolver<
    ResolversTypes["DocumentRelationshipResultPage"],
    ParentType,
    ContextType,
    Partial<QueryDocumentIncomingRelationshipEdgesArgs>
  >;
  documentIncomingRelationships?: Resolver<
    ResolversTypes["PHDocumentResultPage"],
    ParentType,
    ContextType,
    RequireFields<QueryDocumentIncomingRelationshipsArgs, "relationshipType">
  >;
  documentModels?: Resolver<
    ResolversTypes["DocumentModelResultPage"],
    ParentType,
    ContextType,
    Partial<QueryDocumentModelsArgs>
  >;
  documentOperations?: Resolver<
    ResolversTypes["ReactorOperationResultPage"],
    ParentType,
    ContextType,
    RequireFields<QueryDocumentOperationsArgs, "filter">
  >;
  documentOutgoingRelationshipEdges?: Resolver<
    ResolversTypes["DocumentRelationshipResultPage"],
    ParentType,
    ContextType,
    Partial<QueryDocumentOutgoingRelationshipEdgesArgs>
  >;
  documentOutgoingRelationships?: Resolver<
    ResolversTypes["PHDocumentResultPage"],
    ParentType,
    ContextType,
    RequireFields<QueryDocumentOutgoingRelationshipsArgs, "relationshipType">
  >;
  documentServed?: Resolver<
    ResolversTypes["Boolean"],
    ParentType,
    ContextType,
    RequireFields<QueryDocumentServedArgs, "idOrSlug">
  >;
  driveDescendants?: Resolver<
    ReadonlyArray<ResolversTypes["DriveNode"]>,
    ParentType,
    ContextType,
    RequireFields<QueryDriveDescendantsArgs, "driveId" | "root">
  >;
  driveNode?: Resolver<
    Maybe<ResolversTypes["DriveNode"]>,
    ParentType,
    ContextType,
    RequireFields<QueryDriveNodeArgs, "driveId" | "id">
  >;
  driveNodes?: Resolver<
    ResolversTypes["DriveNodePage"],
    ParentType,
    ContextType,
    RequireFields<QueryDriveNodesArgs, "driveId">
  >;
  evaluateActions?: Resolver<
    ResolversTypes["ActionEvaluations"],
    ParentType,
    ContextType,
    RequireFields<QueryEvaluateActionsArgs, "candidates">
  >;
  explainIndex?: Resolver<
    ResolversTypes["JSONObject"],
    ParentType,
    ContextType,
    RequireFields<QueryExplainIndexArgs, "request">
  >;
  findDocuments?: Resolver<
    ResolversTypes["PHDocumentResultPage"],
    ParentType,
    ContextType,
    Partial<QueryFindDocumentsArgs>
  >;
  inspectIndexes?: Resolver<
    ResolversTypes["JSONObject"],
    ParentType,
    ContextType,
    RequireFields<QueryInspectIndexesArgs, "formatVersion">
  >;
  jobStatus?: Resolver<
    Maybe<ResolversTypes["JobInfo"]>,
    ParentType,
    ContextType,
    RequireFields<QueryJobStatusArgs, "jobId">
  >;
  peerAgreement?: Resolver<
    ResolversTypes["PeerAgreement"],
    ParentType,
    ContextType,
    RequireFields<QueryPeerAgreementArgs, "collectionId">
  >;
  pollSyncEnvelopes?: Resolver<
    ResolversTypes["PollSyncEnvelopesResult"],
    ParentType,
    ContextType,
    RequireFields<
      QueryPollSyncEnvelopesArgs,
      "channelId" | "outboxAck" | "outboxLatest"
    >
  >;
  queryIndex?: Resolver<
    ResolversTypes["ReactorIndexPage"],
    ParentType,
    ContextType,
    RequireFields<QueryQueryIndexArgs, "request">
  >;
  remotes?: Resolver<
    ReadonlyArray<ResolversTypes["Remote"]>,
    ParentType,
    ContextType
  >;
  syncHolds?: Resolver<
    ReadonlyArray<ResolversTypes["SyncHold"]>,
    ParentType,
    ContextType,
    Partial<QuerySyncHoldsArgs>
  >;
  syncSessionStatus?: Resolver<
    ResolversTypes["SyncSession"],
    ParentType,
    ContextType
  >;
  undoRedoTargets?: Resolver<
    ResolversTypes["UndoRedoTargets"],
    ParentType,
    ContextType,
    RequireFields<QueryUndoRedoTargetsArgs, "documentIdOrSlug">
  >;
}>;

export type ReactorCreateReceiptResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["ReactorCreateReceipt"] =
    ResolversParentTypes["ReactorCreateReceipt"],
> = ResolversObject<{
  document?: Resolver<ResolversTypes["PHDocument"], ParentType, ContextType>;
  indexBarrier?: Resolver<
    Maybe<ResolversTypes["String"]>,
    ParentType,
    ContextType
  >;
}>;

export type ReactorIndexPageResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["ReactorIndexPage"] =
    ResolversParentTypes["ReactorIndexPage"],
> = ResolversObject<{
  coverage?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  nextCursor?: Resolver<
    Maybe<ResolversTypes["String"]>,
    ParentType,
    ContextType
  >;
  partial?: Resolver<ResolversTypes["Boolean"], ParentType, ContextType>;
  ranking?: Resolver<
    Maybe<ResolversTypes["JSONObject"]>,
    ParentType,
    ContextType
  >;
  results?: Resolver<
    ReadonlyArray<ResolversTypes["JSONObject"]>,
    ParentType,
    ContextType
  >;
}>;

export type ReactorIndexUpdateResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["ReactorIndexUpdate"] =
    ResolversParentTypes["ReactorIndexUpdate"],
> = ResolversObject<{
  invalidated?: Resolver<ResolversTypes["Boolean"], ParentType, ContextType>;
  page?: Resolver<
    Maybe<ResolversTypes["ReactorIndexPage"]>,
    ParentType,
    ContextType
  >;
}>;

export type ReactorOperationResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["ReactorOperation"] =
    ResolversParentTypes["ReactorOperation"],
> = ResolversObject<{
  action?: Resolver<ResolversTypes["Action"], ParentType, ContextType>;
  deniedReason?: Resolver<
    Maybe<ResolversTypes["String"]>,
    ParentType,
    ContextType
  >;
  error?: Resolver<Maybe<ResolversTypes["String"]>, ParentType, ContextType>;
  hash?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  id?: Resolver<Maybe<ResolversTypes["String"]>, ParentType, ContextType>;
  index?: Resolver<ResolversTypes["Int"], ParentType, ContextType>;
  skip?: Resolver<ResolversTypes["Int"], ParentType, ContextType>;
  timestampUtcMs?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
}>;

export type ReactorOperationResultPageResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["ReactorOperationResultPage"] =
    ResolversParentTypes["ReactorOperationResultPage"],
> = ResolversObject<{
  cursor?: Resolver<Maybe<ResolversTypes["String"]>, ParentType, ContextType>;
  hasNextPage?: Resolver<ResolversTypes["Boolean"], ParentType, ContextType>;
  hasPreviousPage?: Resolver<
    ResolversTypes["Boolean"],
    ParentType,
    ContextType
  >;
  items?: Resolver<
    ReadonlyArray<ResolversTypes["ReactorOperation"]>,
    ParentType,
    ContextType
  >;
}>;

export type ReactorSignerResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["ReactorSigner"] =
    ResolversParentTypes["ReactorSigner"],
> = ResolversObject<{
  app?: Resolver<
    Maybe<ResolversTypes["ReactorSignerApp"]>,
    ParentType,
    ContextType
  >;
  signatures?: Resolver<
    ReadonlyArray<ResolversTypes["String"]>,
    ParentType,
    ContextType
  >;
  user?: Resolver<
    Maybe<ResolversTypes["ReactorSignerUser"]>,
    ParentType,
    ContextType
  >;
}>;

export type ReactorSignerAppResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["ReactorSignerApp"] =
    ResolversParentTypes["ReactorSignerApp"],
> = ResolversObject<{
  key?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  name?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
}>;

export type ReactorSignerUserResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["ReactorSignerUser"] =
    ResolversParentTypes["ReactorSignerUser"],
> = ResolversObject<{
  address?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  chainId?: Resolver<ResolversTypes["Int"], ParentType, ContextType>;
  networkId?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
}>;

export type ReactorWriteBarrierResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["ReactorWriteBarrier"] =
    ResolversParentTypes["ReactorWriteBarrier"],
> = ResolversObject<{
  indexBarrier?: Resolver<
    Maybe<ResolversTypes["String"]>,
    ParentType,
    ContextType
  >;
}>;

export type RemoteResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["Remote"] =
    ResolversParentTypes["Remote"],
> = ResolversObject<{
  collectionId?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  deadLetters?: Resolver<ResolversTypes["Int"], ParentType, ContextType>;
  error?: Resolver<Maybe<ResolversTypes["String"]>, ParentType, ContextType>;
  lastSyncedAtUtcMs?: Resolver<
    Maybe<ResolversTypes["String"]>,
    ParentType,
    ContextType
  >;
  name?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  peerSeenAtUtcMs?: Resolver<
    Maybe<ResolversTypes["String"]>,
    ParentType,
    ContextType
  >;
  state?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  url?: Resolver<Maybe<ResolversTypes["String"]>, ParentType, ContextType>;
}>;

export type RemoteCursorResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["RemoteCursor"] =
    ResolversParentTypes["RemoteCursor"],
> = ResolversObject<{
  cursorOrdinal?: Resolver<ResolversTypes["Int"], ParentType, ContextType>;
  lastSyncedAtUtcMs?: Resolver<
    Maybe<ResolversTypes["String"]>,
    ParentType,
    ContextType
  >;
  remoteName?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
}>;

export type RevisionResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["Revision"] =
    ResolversParentTypes["Revision"],
> = ResolversObject<{
  revision?: Resolver<ResolversTypes["Int"], ParentType, ContextType>;
  scope?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
}>;

export type SubscriptionResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["Subscription"] =
    ResolversParentTypes["Subscription"],
> = ResolversObject<{
  documentChanges?: SubscriptionResolver<
    ResolversTypes["DocumentChangeEvent"],
    "documentChanges",
    ParentType,
    ContextType,
    Partial<SubscriptionDocumentChangesArgs>
  >;
  jobChanges?: SubscriptionResolver<
    ResolversTypes["JobChangeEvent"],
    "jobChanges",
    ParentType,
    ContextType,
    RequireFields<SubscriptionJobChangesArgs, "jobId">
  >;
  subscribeIndex?: SubscriptionResolver<
    ResolversTypes["ReactorIndexUpdate"],
    "subscribeIndex",
    ParentType,
    ContextType,
    RequireFields<SubscriptionSubscribeIndexArgs, "request">
  >;
}>;

export type SyncEnvelopeResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["SyncEnvelope"] =
    ResolversParentTypes["SyncEnvelope"],
> = ResolversObject<{
  channelMeta?: Resolver<
    ResolversTypes["ChannelMeta"],
    ParentType,
    ContextType
  >;
  cursor?: Resolver<
    Maybe<ResolversTypes["RemoteCursor"]>,
    ParentType,
    ContextType
  >;
  dependsOn?: Resolver<
    Maybe<ReadonlyArray<ResolversTypes["String"]>>,
    ParentType,
    ContextType
  >;
  key?: Resolver<Maybe<ResolversTypes["String"]>, ParentType, ContextType>;
  operations?: Resolver<
    Maybe<ReadonlyArray<ResolversTypes["OperationWithContext"]>>,
    ParentType,
    ContextType
  >;
  type?: Resolver<ResolversTypes["SyncEnvelopeType"], ParentType, ContextType>;
}>;

export type SyncHoldResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["SyncHold"] =
    ResolversParentTypes["SyncHold"],
> = ResolversObject<{
  branch?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  documentId?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  heldAtUtcMs?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  reason?: Resolver<ResolversTypes["SyncHoldReason"], ParentType, ContextType>;
  remoteName?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
}>;

export type SyncHoldReasonResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["SyncHoldReason"] =
    ResolversParentTypes["SyncHoldReason"],
> = ResolversObject<{
  peerSupports?: Resolver<
    ReadonlyArray<ResolversTypes["Int"]>,
    ParentType,
    ContextType
  >;
  protocol?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  version?: Resolver<ResolversTypes["Int"], ParentType, ContextType>;
}>;

export type SyncSessionResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["SyncSession"] =
    ResolversParentTypes["SyncSession"],
> = ResolversObject<{
  address?: Resolver<Maybe<ResolversTypes["String"]>, ParentType, ContextType>;
  appDid?: Resolver<Maybe<ResolversTypes["String"]>, ParentType, ContextType>;
  approvalUrl?: Resolver<
    Maybe<ResolversTypes["String"]>,
    ParentType,
    ContextType
  >;
  code?: Resolver<Maybe<ResolversTypes["String"]>, ParentType, ContextType>;
  expirationDate?: Resolver<
    Maybe<ResolversTypes["String"]>,
    ParentType,
    ContextType
  >;
  host?: Resolver<Maybe<ResolversTypes["String"]>, ParentType, ContextType>;
  label?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
  reason?: Resolver<Maybe<ResolversTypes["String"]>, ParentType, ContextType>;
  renewal?: Resolver<Maybe<ResolversTypes["String"]>, ParentType, ContextType>;
  status?: Resolver<ResolversTypes["String"], ParentType, ContextType>;
}>;

export type TouchChannelResultResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["TouchChannelResult"] =
    ResolversParentTypes["TouchChannelResult"],
> = ResolversObject<{
  ackOrdinal?: Resolver<ResolversTypes["Int"], ParentType, ContextType>;
  manifest?: Resolver<
    Maybe<ResolversTypes["JSONObject"]>,
    ParentType,
    ContextType
  >;
  success?: Resolver<ResolversTypes["Boolean"], ParentType, ContextType>;
}>;

export type UndoRedoTargetsResolvers<
  ContextType = Context,
  ParentType extends ResolversParentTypes["UndoRedoTargets"] =
    ResolversParentTypes["UndoRedoTargets"],
> = ResolversObject<{
  redoTarget?: Resolver<
    Maybe<ResolversTypes["String"]>,
    ParentType,
    ContextType
  >;
  undoTarget?: Resolver<
    Maybe<ResolversTypes["String"]>,
    ParentType,
    ContextType
  >;
}>;

export type Resolvers<ContextType = Context> = ResolversObject<{
  Action?: ActionResolvers<ContextType>;
  ActionContext?: ActionContextResolvers<ContextType>;
  ActionEvaluation?: ActionEvaluationResolvers<ContextType>;
  ActionEvaluations?: ActionEvaluationsResolvers<ContextType>;
  BatchExecutionResult?: BatchExecutionResultResolvers<ContextType>;
  BatchJobResult?: BatchJobResultResolvers<ContextType>;
  ChannelMeta?: ChannelMetaResolvers<ContextType>;
  ConsistencyCoordinate?: ConsistencyCoordinateResolvers<ContextType>;
  ConsistencyToken?: ConsistencyTokenResolvers<ContextType>;
  CreateDefaults?: CreateDefaultsResolvers<ContextType>;
  DateTime?: GraphQLScalarType;
  DeadLetterInfo?: DeadLetterInfoResolvers<ContextType>;
  DocumentChangeContext?: DocumentChangeContextResolvers<ContextType>;
  DocumentChangeEvent?: DocumentChangeEventResolvers<ContextType>;
  DocumentModelGlobalState?: DocumentModelGlobalStateResolvers<ContextType>;
  DocumentModelResultPage?: DocumentModelResultPageResolvers<ContextType>;
  DocumentRelationship?: DocumentRelationshipResolvers<ContextType>;
  DocumentRelationshipResultPage?: DocumentRelationshipResultPageResolvers<ContextType>;
  DocumentWithChildren?: DocumentWithChildrenResolvers<ContextType>;
  DriveFileNode?: DriveFileNodeResolvers<ContextType>;
  DriveFolderNode?: DriveFolderNodeResolvers<ContextType>;
  DriveNode?: DriveNodeResolvers<ContextType>;
  DriveNodePage?: DriveNodePageResolvers<ContextType>;
  JSONObject?: GraphQLScalarType;
  JobBatchMeta?: JobBatchMetaResolvers<ContextType>;
  JobChangeEvent?: JobChangeEventResolvers<ContextType>;
  JobInfo?: JobInfoResolvers<ContextType>;
  MoveRelationshipResult?: MoveRelationshipResultResolvers<ContextType>;
  Mutation?: MutationResolvers<ContextType>;
  OperationContext?: OperationContextResolvers<ContextType>;
  OperationWithContext?: OperationWithContextResolvers<ContextType>;
  PHDocument?: PhDocumentResolvers<ContextType>;
  PHDocumentResultPage?: PhDocumentResultPageResolvers<ContextType>;
  PeerAgreement?: PeerAgreementResolvers<ContextType>;
  PeerAgreementLimit?: PeerAgreementLimitResolvers<ContextType>;
  PeerAgreementMember?: PeerAgreementMemberResolvers<ContextType>;
  PollSyncEnvelopesResult?: PollSyncEnvelopesResultResolvers<ContextType>;
  Query?: QueryResolvers<ContextType>;
  ReactorCreateReceipt?: ReactorCreateReceiptResolvers<ContextType>;
  ReactorIndexPage?: ReactorIndexPageResolvers<ContextType>;
  ReactorIndexUpdate?: ReactorIndexUpdateResolvers<ContextType>;
  ReactorOperation?: ReactorOperationResolvers<ContextType>;
  ReactorOperationResultPage?: ReactorOperationResultPageResolvers<ContextType>;
  ReactorSigner?: ReactorSignerResolvers<ContextType>;
  ReactorSignerApp?: ReactorSignerAppResolvers<ContextType>;
  ReactorSignerUser?: ReactorSignerUserResolvers<ContextType>;
  ReactorWriteBarrier?: ReactorWriteBarrierResolvers<ContextType>;
  Remote?: RemoteResolvers<ContextType>;
  RemoteCursor?: RemoteCursorResolvers<ContextType>;
  Revision?: RevisionResolvers<ContextType>;
  Subscription?: SubscriptionResolvers<ContextType>;
  SyncEnvelope?: SyncEnvelopeResolvers<ContextType>;
  SyncHold?: SyncHoldResolvers<ContextType>;
  SyncHoldReason?: SyncHoldReasonResolvers<ContextType>;
  SyncSession?: SyncSessionResolvers<ContextType>;
  TouchChannelResult?: TouchChannelResultResolvers<ContextType>;
  UndoRedoTargets?: UndoRedoTargetsResolvers<ContextType>;
}>;

type Properties<T> = Required<{
  [K in keyof T]: z.ZodType<T[K]>;
}>;

type definedNonNullAny = {};

export const isDefinedNonNullAny = (v: any): v is definedNonNullAny =>
  v !== undefined && v !== null;

export const definedNonNullAnySchema = z
  .any()
  .refine((v) => isDefinedNonNullAny(v));

export const AuthDecisionSchema = z.enum(AuthDecision);

export const DocumentChangeTypeSchema = z.enum(DocumentChangeType);

export const DriveNodeKindSchema = z.enum(DriveNodeKind);

export const PropagationModeSchema = z.enum(PropagationMode);

export const SyncEnvelopeTypeSchema = z.enum(SyncEnvelopeType);

export function ActionCandidateInputSchema(): z.ZodObject<
  Properties<ActionCandidateInput>
> {
  return z.object({
    input: z.custom<NonNullable<unknown>>((v) => v != null).nullish(),
    scope: z.string(),
    type: z.string(),
  });
}

export function ActionContextInputSchema(): z.ZodObject<
  Properties<ActionContextInput>
> {
  return z.object({
    nonce: z.string().nullish(),
    prevOpHash: z.string().nullish(),
    prevOpIndex: z.number().nullish(),
    signer: z.lazy(() => ReactorSignerInputSchema().nullish()),
  });
}

export function ActionInputSchema(): z.ZodObject<Properties<ActionInput>> {
  return z.object({
    context: z.lazy(() => ActionContextInputSchema().nullish()),
    id: z.string(),
    input: z.custom<NonNullable<unknown>>((v) => v != null),
    scope: z.string(),
    timestampUtcMs: z.string(),
    type: z.string(),
  });
}

export function ChannelMetaInputSchema(): z.ZodObject<
  Properties<ChannelMetaInput>
> {
  return z.object({
    id: z.string(),
  });
}

export function ConsistencyCoordinateInputSchema(): z.ZodObject<
  Properties<ConsistencyCoordinateInput>
> {
  return z.object({
    branch: z.string(),
    documentId: z.string(),
    operationIndex: z.number(),
    scope: z.string(),
  });
}

export function ConsistencyTokenInputSchema(): z.ZodObject<
  Properties<ConsistencyTokenInput>
> {
  return z.object({
    coordinates: z.array(z.lazy(() => ConsistencyCoordinateInputSchema())),
    createdAtUtcIso: z.string(),
    version: z.number(),
  });
}

export function DocumentOperationsFilterInputSchema(): z.ZodObject<
  Properties<DocumentOperationsFilterInput>
> {
  return z.object({
    actionTypes: z.array(z.string()).nullish(),
    branch: z.string().nullish(),
    scopes: z.array(z.string()).nullish(),
    sinceRevision: z.number().nullish(),
    timestampFrom: z.string().nullish(),
    timestampTo: z.string().nullish(),
  });
}

export function ExecutionJobInputSchema(): z.ZodObject<
  Properties<ExecutionJobInput>
> {
  return z.object({
    actions: z.array(z.lazy(() => ActionInputSchema())),
    branch: z.string().nullish(),
    dependsOn: z.array(z.string()),
    documentIdOrSlug: z.string(),
    key: z.string(),
    scope: z.string(),
  });
}

export function OperationContextInputSchema(): z.ZodObject<
  Properties<OperationContextInput>
> {
  return z.object({
    branch: z.string(),
    documentId: z.string(),
    documentType: z.string(),
    ordinal: z.number(),
    scope: z.string(),
  });
}

export function OperationInputSchema(): z.ZodObject<
  Properties<OperationInput>
> {
  return z.object({
    action: z.lazy(() => ActionInputSchema()),
    deniedReason: z.string().nullish(),
    error: z.string().nullish(),
    hash: z.string(),
    id: z.string().nullish(),
    index: z.number(),
    skip: z.number(),
    timestampUtcMs: z.string(),
  });
}

export function OperationWithContextInputSchema(): z.ZodObject<
  Properties<OperationWithContextInput>
> {
  return z.object({
    context: z.lazy(() => OperationContextInputSchema()),
    operation: z.lazy(() => OperationInputSchema()),
  });
}

export function OperationsFilterInputSchema(): z.ZodObject<
  Properties<OperationsFilterInput>
> {
  return z.object({
    actionTypes: z.array(z.string()).nullish(),
    branch: z.string().nullish(),
    documentId: z.string().nullish(),
    documentIdOrSlug: z.string().nullish(),
    scopes: z.array(z.string()).nullish(),
    sinceRevision: z.number().nullish(),
    timestampFrom: z.string().nullish(),
    timestampTo: z.string().nullish(),
  });
}

export function PagingInputSchema(): z.ZodObject<Properties<PagingInput>> {
  return z.object({
    cursor: z.string().nullish(),
    limit: z.number().nullish(),
    offset: z.number().nullish(),
  });
}

export function ReactorIndexIdSchema(): z.ZodObject<
  Properties<ReactorIndexId>
> {
  return z.object({
    documentType: z.string().nullish(),
    name: z.string(),
    packageName: z.string().nullish(),
    version: z.number().nullish(),
  });
}

export function ReactorIndexProbeSchema(): z.ZodObject<
  Properties<ReactorIndexProbe>
> {
  return z.object({
    arm: z.number().nullish(),
    documentId: z.string(),
  });
}

export function ReactorIndexRequestSchema(): z.ZodObject<
  Properties<ReactorIndexRequest>
> {
  return z.object({
    consistencyToken: z.string().nullish(),
    formatVersion: z.number(),
    id: z.lazy(() => ReactorIndexIdSchema()),
    kind: z.string(),
    options: z.custom<NonNullable<unknown>>((v) => v != null),
    planDigest: z.string(),
  });
}

export function ReactorSignerAppInputSchema(): z.ZodObject<
  Properties<ReactorSignerAppInput>
> {
  return z.object({
    key: z.string(),
    name: z.string(),
  });
}

export function ReactorSignerInputSchema(): z.ZodObject<
  Properties<ReactorSignerInput>
> {
  return z.object({
    app: z.lazy(() => ReactorSignerAppInputSchema().nullish()),
    signatures: z.array(z.string()),
    user: z.lazy(() => ReactorSignerUserInputSchema().nullish()),
  });
}

export function ReactorSignerUserInputSchema(): z.ZodObject<
  Properties<ReactorSignerUserInput>
> {
  return z.object({
    address: z.string(),
    chainId: z.number(),
    networkId: z.string(),
  });
}

export function RemoteCursorInputSchema(): z.ZodObject<
  Properties<RemoteCursorInput>
> {
  return z.object({
    cursorOrdinal: z.number(),
    lastSyncedAtUtcMs: z.string().nullish(),
    remoteName: z.string(),
  });
}

export function RemoteFilterInputSchema(): z.ZodObject<
  Properties<RemoteFilterInput>
> {
  return z.object({
    branch: z.string(),
    documentId: z.array(z.string()),
    scope: z.array(z.string()),
  });
}

export function SearchFilterInputSchema(): z.ZodObject<
  Properties<SearchFilterInput>
> {
  return z.object({
    identifiers: z.array(z.string()).nullish(),
    parentId: z.string().nullish(),
    type: z.string().nullish(),
  });
}

export function SyncEnvelopeInputSchema(): z.ZodObject<
  Properties<SyncEnvelopeInput>
> {
  return z.object({
    channelMeta: z.lazy(() => ChannelMetaInputSchema()),
    cursor: z.lazy(() => RemoteCursorInputSchema().nullish()),
    dependsOn: z.array(z.string()).nullish(),
    key: z.string().nullish(),
    operations: z
      .array(z.lazy(() => OperationWithContextInputSchema()))
      .nullish(),
    type: SyncEnvelopeTypeSchema,
  });
}

export function SyncRefusalInputSchema(): z.ZodObject<
  Properties<SyncRefusalInput>
> {
  return z.object({
    branch: z.string(),
    documentId: z.string(),
    kind: z.string().nullish(),
  });
}

export function TouchChannelInputSchema(): z.ZodObject<
  Properties<TouchChannelInput>
> {
  return z.object({
    collectionId: z.string(),
    filter: z.lazy(() => RemoteFilterInputSchema()),
    id: z.string(),
    manifest: z.custom<NonNullable<unknown>>((v) => v != null).nullish(),
    name: z.string(),
    sinceTimestampUtcMs: z.string(),
  });
}

export function ViewFilterInputSchema(): z.ZodObject<
  Properties<ViewFilterInput>
> {
  return z.object({
    branch: z.string().nullish(),
    scopes: z.array(z.string()).nullish(),
  });
}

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
export type Requester<C = {}> = <R, V>(
  doc: DocumentNode,
  vars?: V,
  options?: C,
) => Promise<R> | AsyncIterable<R>;
export function getSdk<C>(requester: Requester<C>) {
  return {
    GetDocumentModels(
      variables?: GetDocumentModelsQueryVariables,
      options?: C,
    ): Promise<GetDocumentModelsQuery> {
      return requester<GetDocumentModelsQuery, GetDocumentModelsQueryVariables>(
        GetDocumentModelsDocument,
        variables,
        options,
      ) as Promise<GetDocumentModelsQuery>;
    },
    GetDocument(
      variables: GetDocumentQueryVariables,
      options?: C,
    ): Promise<GetDocumentQuery> {
      return requester<GetDocumentQuery, GetDocumentQueryVariables>(
        GetDocumentDocument,
        variables,
        options,
      ) as Promise<GetDocumentQuery>;
    },
    GetDocumentWithOperations(
      variables: GetDocumentWithOperationsQueryVariables,
      options?: C,
    ): Promise<GetDocumentWithOperationsQuery> {
      return requester<
        GetDocumentWithOperationsQuery,
        GetDocumentWithOperationsQueryVariables
      >(
        GetDocumentWithOperationsDocument,
        variables,
        options,
      ) as Promise<GetDocumentWithOperationsQuery>;
    },
    GetDocumentOutgoingRelationships(
      variables: GetDocumentOutgoingRelationshipsQueryVariables,
      options?: C,
    ): Promise<GetDocumentOutgoingRelationshipsQuery> {
      return requester<
        GetDocumentOutgoingRelationshipsQuery,
        GetDocumentOutgoingRelationshipsQueryVariables
      >(
        GetDocumentOutgoingRelationshipsDocument,
        variables,
        options,
      ) as Promise<GetDocumentOutgoingRelationshipsQuery>;
    },
    GetDocumentIncomingRelationships(
      variables: GetDocumentIncomingRelationshipsQueryVariables,
      options?: C,
    ): Promise<GetDocumentIncomingRelationshipsQuery> {
      return requester<
        GetDocumentIncomingRelationshipsQuery,
        GetDocumentIncomingRelationshipsQueryVariables
      >(
        GetDocumentIncomingRelationshipsDocument,
        variables,
        options,
      ) as Promise<GetDocumentIncomingRelationshipsQuery>;
    },
    GetDocumentOutgoingRelationshipEdges(
      variables: GetDocumentOutgoingRelationshipEdgesQueryVariables,
      options?: C,
    ): Promise<GetDocumentOutgoingRelationshipEdgesQuery> {
      return requester<
        GetDocumentOutgoingRelationshipEdgesQuery,
        GetDocumentOutgoingRelationshipEdgesQueryVariables
      >(
        GetDocumentOutgoingRelationshipEdgesDocument,
        variables,
        options,
      ) as Promise<GetDocumentOutgoingRelationshipEdgesQuery>;
    },
    GetDocumentIncomingRelationshipEdges(
      variables: GetDocumentIncomingRelationshipEdgesQueryVariables,
      options?: C,
    ): Promise<GetDocumentIncomingRelationshipEdgesQuery> {
      return requester<
        GetDocumentIncomingRelationshipEdgesQuery,
        GetDocumentIncomingRelationshipEdgesQueryVariables
      >(
        GetDocumentIncomingRelationshipEdgesDocument,
        variables,
        options,
      ) as Promise<GetDocumentIncomingRelationshipEdgesQuery>;
    },
    FindDocuments(
      variables?: FindDocumentsQueryVariables,
      options?: C,
    ): Promise<FindDocumentsQuery> {
      return requester<FindDocumentsQuery, FindDocumentsQueryVariables>(
        FindDocumentsDocument,
        variables,
        options,
      ) as Promise<FindDocumentsQuery>;
    },
    GetDocumentOperations(
      variables: GetDocumentOperationsQueryVariables,
      options?: C,
    ): Promise<GetDocumentOperationsQuery> {
      return requester<
        GetDocumentOperationsQuery,
        GetDocumentOperationsQueryVariables
      >(
        GetDocumentOperationsDocument,
        variables,
        options,
      ) as Promise<GetDocumentOperationsQuery>;
    },
    GetJobStatus(
      variables: GetJobStatusQueryVariables,
      options?: C,
    ): Promise<GetJobStatusQuery> {
      return requester<GetJobStatusQuery, GetJobStatusQueryVariables>(
        GetJobStatusDocument,
        variables,
        options,
      ) as Promise<GetJobStatusQuery>;
    },
    GetConsistencyTokenFields(
      variables?: GetConsistencyTokenFieldsQueryVariables,
      options?: C,
    ): Promise<GetConsistencyTokenFieldsQuery> {
      return requester<
        GetConsistencyTokenFieldsQuery,
        GetConsistencyTokenFieldsQueryVariables
      >(
        GetConsistencyTokenFieldsDocument,
        variables,
        options,
      ) as Promise<GetConsistencyTokenFieldsQuery>;
    },
    GetJobStatusWithBarrier(
      variables: GetJobStatusWithBarrierQueryVariables,
      options?: C,
    ): Promise<GetJobStatusWithBarrierQuery> {
      return requester<
        GetJobStatusWithBarrierQuery,
        GetJobStatusWithBarrierQueryVariables
      >(
        GetJobStatusWithBarrierDocument,
        variables,
        options,
      ) as Promise<GetJobStatusWithBarrierQuery>;
    },
    InspectIndexes(
      variables: InspectIndexesQueryVariables,
      options?: C,
    ): Promise<InspectIndexesQuery> {
      return requester<InspectIndexesQuery, InspectIndexesQueryVariables>(
        InspectIndexesDocument,
        variables,
        options,
      ) as Promise<InspectIndexesQuery>;
    },
    ExplainIndex(
      variables: ExplainIndexQueryVariables,
      options?: C,
    ): Promise<ExplainIndexQuery> {
      return requester<ExplainIndexQuery, ExplainIndexQueryVariables>(
        ExplainIndexDocument,
        variables,
        options,
      ) as Promise<ExplainIndexQuery>;
    },
    QueryIndex(
      variables: QueryIndexQueryVariables,
      options?: C,
    ): Promise<QueryIndexQuery> {
      return requester<QueryIndexQuery, QueryIndexQueryVariables>(
        QueryIndexDocument,
        variables,
        options,
      ) as Promise<QueryIndexQuery>;
    },
    SubscribeIndex(
      variables: SubscribeIndexSubscriptionVariables,
      options?: C,
    ): AsyncIterable<SubscribeIndexSubscription> {
      return requester<
        SubscribeIndexSubscription,
        SubscribeIndexSubscriptionVariables
      >(
        SubscribeIndexDocument,
        variables,
        options,
      ) as AsyncIterable<SubscribeIndexSubscription>;
    },
    GetDocumentServed(
      variables: GetDocumentServedQueryVariables,
      options?: C,
    ): Promise<GetDocumentServedQuery> {
      return requester<GetDocumentServedQuery, GetDocumentServedQueryVariables>(
        GetDocumentServedDocument,
        variables,
        options,
      ) as Promise<GetDocumentServedQuery>;
    },
    GetCreateDefaults(
      variables?: GetCreateDefaultsQueryVariables,
      options?: C,
    ): Promise<GetCreateDefaultsQuery> {
      return requester<GetCreateDefaultsQuery, GetCreateDefaultsQueryVariables>(
        GetCreateDefaultsDocument,
        variables,
        options,
      ) as Promise<GetCreateDefaultsQuery>;
    },
    GetCreateProtocolVersions(
      variables: GetCreateProtocolVersionsQueryVariables,
      options?: C,
    ): Promise<GetCreateProtocolVersionsQuery> {
      return requester<
        GetCreateProtocolVersionsQuery,
        GetCreateProtocolVersionsQueryVariables
      >(
        GetCreateProtocolVersionsDocument,
        variables,
        options,
      ) as Promise<GetCreateProtocolVersionsQuery>;
    },
    GetUndoRedoTargets(
      variables: GetUndoRedoTargetsQueryVariables,
      options?: C,
    ): Promise<GetUndoRedoTargetsQuery> {
      return requester<
        GetUndoRedoTargetsQuery,
        GetUndoRedoTargetsQueryVariables
      >(
        GetUndoRedoTargetsDocument,
        variables,
        options,
      ) as Promise<GetUndoRedoTargetsQuery>;
    },
    GetDriveNodes(
      variables: GetDriveNodesQueryVariables,
      options?: C,
    ): Promise<GetDriveNodesQuery> {
      return requester<GetDriveNodesQuery, GetDriveNodesQueryVariables>(
        GetDriveNodesDocument,
        variables,
        options,
      ) as Promise<GetDriveNodesQuery>;
    },
    GetDriveNode(
      variables: GetDriveNodeQueryVariables,
      options?: C,
    ): Promise<GetDriveNodeQuery> {
      return requester<GetDriveNodeQuery, GetDriveNodeQueryVariables>(
        GetDriveNodeDocument,
        variables,
        options,
      ) as Promise<GetDriveNodeQuery>;
    },
    GetDriveDescendants(
      variables: GetDriveDescendantsQueryVariables,
      options?: C,
    ): Promise<GetDriveDescendantsQuery> {
      return requester<
        GetDriveDescendantsQuery,
        GetDriveDescendantsQueryVariables
      >(
        GetDriveDescendantsDocument,
        variables,
        options,
      ) as Promise<GetDriveDescendantsQuery>;
    },
    EvaluateActions(
      variables: EvaluateActionsQueryVariables,
      options?: C,
    ): Promise<EvaluateActionsQuery> {
      return requester<EvaluateActionsQuery, EvaluateActionsQueryVariables>(
        EvaluateActionsDocument,
        variables,
        options,
      ) as Promise<EvaluateActionsQuery>;
    },
    CreateDocumentWithBarrier(
      variables: CreateDocumentWithBarrierMutationVariables,
      options?: C,
    ): Promise<CreateDocumentWithBarrierMutation> {
      return requester<
        CreateDocumentWithBarrierMutation,
        CreateDocumentWithBarrierMutationVariables
      >(
        CreateDocumentWithBarrierDocument,
        variables,
        options,
      ) as Promise<CreateDocumentWithBarrierMutation>;
    },
    DeleteDocumentWithBarrier(
      variables: DeleteDocumentWithBarrierMutationVariables,
      options?: C,
    ): Promise<DeleteDocumentWithBarrierMutation> {
      return requester<
        DeleteDocumentWithBarrierMutation,
        DeleteDocumentWithBarrierMutationVariables
      >(
        DeleteDocumentWithBarrierDocument,
        variables,
        options,
      ) as Promise<DeleteDocumentWithBarrierMutation>;
    },
    CombineIndexBarriers(
      variables: CombineIndexBarriersMutationVariables,
      options?: C,
    ): Promise<CombineIndexBarriersMutation> {
      return requester<
        CombineIndexBarriersMutation,
        CombineIndexBarriersMutationVariables
      >(
        CombineIndexBarriersDocument,
        variables,
        options,
      ) as Promise<CombineIndexBarriersMutation>;
    },
    CreateDocument(
      variables: CreateDocumentMutationVariables,
      options?: C,
    ): Promise<CreateDocumentMutation> {
      return requester<CreateDocumentMutation, CreateDocumentMutationVariables>(
        CreateDocumentDocument,
        variables,
        options,
      ) as Promise<CreateDocumentMutation>;
    },
    CreateEmptyDocument(
      variables: CreateEmptyDocumentMutationVariables,
      options?: C,
    ): Promise<CreateEmptyDocumentMutation> {
      return requester<
        CreateEmptyDocumentMutation,
        CreateEmptyDocumentMutationVariables
      >(
        CreateEmptyDocumentDocument,
        variables,
        options,
      ) as Promise<CreateEmptyDocumentMutation>;
    },
    MutateDocument(
      variables: MutateDocumentMutationVariables,
      options?: C,
    ): Promise<MutateDocumentMutation> {
      return requester<MutateDocumentMutation, MutateDocumentMutationVariables>(
        MutateDocumentDocument,
        variables,
        options,
      ) as Promise<MutateDocumentMutation>;
    },
    MutateDocumentAsync(
      variables: MutateDocumentAsyncMutationVariables,
      options?: C,
    ): Promise<MutateDocumentAsyncMutation> {
      return requester<
        MutateDocumentAsyncMutation,
        MutateDocumentAsyncMutationVariables
      >(
        MutateDocumentAsyncDocument,
        variables,
        options,
      ) as Promise<MutateDocumentAsyncMutation>;
    },
    ExecuteBatch(
      variables: ExecuteBatchMutationVariables,
      options?: C,
    ): Promise<ExecuteBatchMutation> {
      return requester<ExecuteBatchMutation, ExecuteBatchMutationVariables>(
        ExecuteBatchDocument,
        variables,
        options,
      ) as Promise<ExecuteBatchMutation>;
    },
    MutateDocumentAsyncWithBarrier(
      variables: MutateDocumentAsyncWithBarrierMutationVariables,
      options?: C,
    ): Promise<MutateDocumentAsyncWithBarrierMutation> {
      return requester<
        MutateDocumentAsyncWithBarrierMutation,
        MutateDocumentAsyncWithBarrierMutationVariables
      >(
        MutateDocumentAsyncWithBarrierDocument,
        variables,
        options,
      ) as Promise<MutateDocumentAsyncWithBarrierMutation>;
    },
    ExecuteBatchWithBarrier(
      variables: ExecuteBatchWithBarrierMutationVariables,
      options?: C,
    ): Promise<ExecuteBatchWithBarrierMutation> {
      return requester<
        ExecuteBatchWithBarrierMutation,
        ExecuteBatchWithBarrierMutationVariables
      >(
        ExecuteBatchWithBarrierDocument,
        variables,
        options,
      ) as Promise<ExecuteBatchWithBarrierMutation>;
    },
    RenameDocument(
      variables: RenameDocumentMutationVariables,
      options?: C,
    ): Promise<RenameDocumentMutation> {
      return requester<RenameDocumentMutation, RenameDocumentMutationVariables>(
        RenameDocumentDocument,
        variables,
        options,
      ) as Promise<RenameDocumentMutation>;
    },
    SetPreferredEditor(
      variables: SetPreferredEditorMutationVariables,
      options?: C,
    ): Promise<SetPreferredEditorMutation> {
      return requester<
        SetPreferredEditorMutation,
        SetPreferredEditorMutationVariables
      >(
        SetPreferredEditorDocument,
        variables,
        options,
      ) as Promise<SetPreferredEditorMutation>;
    },
    AddRelationship(
      variables: AddRelationshipMutationVariables,
      options?: C,
    ): Promise<AddRelationshipMutation> {
      return requester<
        AddRelationshipMutation,
        AddRelationshipMutationVariables
      >(
        AddRelationshipDocument,
        variables,
        options,
      ) as Promise<AddRelationshipMutation>;
    },
    UpdateRelationship(
      variables: UpdateRelationshipMutationVariables,
      options?: C,
    ): Promise<UpdateRelationshipMutation> {
      return requester<
        UpdateRelationshipMutation,
        UpdateRelationshipMutationVariables
      >(
        UpdateRelationshipDocument,
        variables,
        options,
      ) as Promise<UpdateRelationshipMutation>;
    },
    RemoveRelationship(
      variables: RemoveRelationshipMutationVariables,
      options?: C,
    ): Promise<RemoveRelationshipMutation> {
      return requester<
        RemoveRelationshipMutation,
        RemoveRelationshipMutationVariables
      >(
        RemoveRelationshipDocument,
        variables,
        options,
      ) as Promise<RemoveRelationshipMutation>;
    },
    MoveRelationship(
      variables: MoveRelationshipMutationVariables,
      options?: C,
    ): Promise<MoveRelationshipMutation> {
      return requester<
        MoveRelationshipMutation,
        MoveRelationshipMutationVariables
      >(
        MoveRelationshipDocument,
        variables,
        options,
      ) as Promise<MoveRelationshipMutation>;
    },
    DeleteDocument(
      variables: DeleteDocumentMutationVariables,
      options?: C,
    ): Promise<DeleteDocumentMutation> {
      return requester<DeleteDocumentMutation, DeleteDocumentMutationVariables>(
        DeleteDocumentDocument,
        variables,
        options,
      ) as Promise<DeleteDocumentMutation>;
    },
    DeleteDocumentSigned(
      variables: DeleteDocumentSignedMutationVariables,
      options?: C,
    ): Promise<DeleteDocumentSignedMutation> {
      return requester<
        DeleteDocumentSignedMutation,
        DeleteDocumentSignedMutationVariables
      >(
        DeleteDocumentSignedDocument,
        variables,
        options,
      ) as Promise<DeleteDocumentSignedMutation>;
    },
    DeleteDocuments(
      variables: DeleteDocumentsMutationVariables,
      options?: C,
    ): Promise<DeleteDocumentsMutation> {
      return requester<
        DeleteDocumentsMutation,
        DeleteDocumentsMutationVariables
      >(
        DeleteDocumentsDocument,
        variables,
        options,
      ) as Promise<DeleteDocumentsMutation>;
    },
    DocumentChanges(
      variables?: DocumentChangesSubscriptionVariables,
      options?: C,
    ): AsyncIterable<DocumentChangesSubscription> {
      return requester<
        DocumentChangesSubscription,
        DocumentChangesSubscriptionVariables
      >(
        DocumentChangesDocument,
        variables,
        options,
      ) as AsyncIterable<DocumentChangesSubscription>;
    },
    JobChanges(
      variables: JobChangesSubscriptionVariables,
      options?: C,
    ): AsyncIterable<JobChangesSubscription> {
      return requester<JobChangesSubscription, JobChangesSubscriptionVariables>(
        JobChangesDocument,
        variables,
        options,
      ) as AsyncIterable<JobChangesSubscription>;
    },
    PollSyncEnvelopes(
      variables: PollSyncEnvelopesQueryVariables,
      options?: C,
    ): Promise<PollSyncEnvelopesQuery> {
      return requester<PollSyncEnvelopesQuery, PollSyncEnvelopesQueryVariables>(
        PollSyncEnvelopesDocument,
        variables,
        options,
      ) as Promise<PollSyncEnvelopesQuery>;
    },
    TouchChannel(
      variables: TouchChannelMutationVariables,
      options?: C,
    ): Promise<TouchChannelMutation> {
      return requester<TouchChannelMutation, TouchChannelMutationVariables>(
        TouchChannelDocument,
        variables,
        options,
      ) as Promise<TouchChannelMutation>;
    },
    PushSyncEnvelopes(
      variables: PushSyncEnvelopesMutationVariables,
      options?: C,
    ): Promise<PushSyncEnvelopesMutation> {
      return requester<
        PushSyncEnvelopesMutation,
        PushSyncEnvelopesMutationVariables
      >(
        PushSyncEnvelopesDocument,
        variables,
        options,
      ) as Promise<PushSyncEnvelopesMutation>;
    },
  };
}
export type Sdk = ReturnType<typeof getSdk>;
