import type {
  AuthSubject,
  OperationOutcome,
} from "@powerhousedao/shared/document-model";

/**
 * The document ID used for system operations (CREATE_DOCUMENT, DELETE_DOCUMENT, etc.)
 * System operations use this special ID along with the "system" scope.
 */
export const SYSTEM_DOCUMENT_ID = "00000000-0000-0000-0000-000000000000";

/**
 * Information about an error including its name, message and stack trace.
 *
 * The name is what survives the crossing out of the executor: a consumer that
 * has to tell a terminal failure from a retryable one, or classify a dead
 * letter, only ever sees this record rather than the thrown error.
 */
export type ErrorInfo = {
  name: string;
  message: string;
  stack: string;
  /** The document the error names, when it carries one. */
  documentId?: string;
  /**
   * The error instance this record was derived from, when the failer had
   * one. Carried in memory so queue.failJob can emit a JOB_FAILED whose
   * error is the typed instance; absent on records built from strings and
   * on anything that crossed a serialization boundary.
   */
  source?: Error;
};

/**
 * Describes the status of a shutdown operation.
 */
export type ShutdownStatus = {
  /**
   * True if and only if the system has been shutdown.
   *
   * This value is meant to be polled to determine if the system has been shutdown.
   *
   * In the case of a browser process, the `kill` method should be able to synchronously set this to true.
   *
   * In the case of a server process, a graceful shutdown period should be allowed for the system to finish its work.
   */
  get isShutdown(): boolean;

  /**
   * A promise that resolves when the shutdown process is complete.
   *
   * For server environments, await this promise to ensure all active jobs finish
   * before exiting the process.
   */
  completed: Promise<void>;
};

/**
 * Enum that determines deletion propagation.
 */
export enum PropagationMode {
  None = "none",
  Cascade = "cascade",
}

/**
 * Enum that describes the type of relationship change.
 */
export enum RelationshipChangeType {
  Added = "added",
  Removed = "removed",
}

/**
 * Batch-specific metadata always present on every job.
 * Single jobs get a unique batchId and batchJobIds of [jobId].
 */
export type BatchMeta = {
  batchId: string;
  batchJobIds: string[];
};

/**
 * Metadata that flows through the job lifecycle.
 * Always includes batch fields; callers may add additional properties.
 */
export type JobMeta = BatchMeta & Record<string, unknown>;

import type { Job } from "../queue/types.js";

/**
 * Marks a load whose operations a sync cursor keeps re-pullable, so its
 * write-ready needs no flush. A symbol, not exported from the package: it
 * cannot be set by an outside caller or survive any serialization boundary.
 */
const CURSOR_PROTECTED = Symbol("cursorProtected");

/** Load meta for the sync manager's inbox, the only owner of the cursor. */
export function cursorProtectedLoadMeta(
  sourceRemote: string,
): Record<string, unknown> {
  return { sourceRemote, [CURSOR_PROTECTED]: true };
}

export function isCursorProtectedLoad(job: Job): boolean {
  const meta = job.meta as { [CURSOR_PROTECTED]?: unknown };
  return job.kind === "load" && meta[CURSOR_PROTECTED] === true;
}

/**
 * What became of one action the caller submitted, at the position the
 * operation carrying it was written to.
 */
export type SubmittedActionResult = {
  actionId: string;
  scope: string;

  /** The index the operation occupies in its scope. */
  index: number;
} & OperationOutcome;

/**
 * The outcome of every action a job was given.
 *
 * A reducer error or a denial does not fail the job: the operation is still
 * written at its index, the rest of the batch still applies, and the job still
 * reaches READ_READY. This is the only place a caller can see that one of its
 * actions was rejected.
 */
export type JobResultSummary = {
  /** One entry per submitted action that produced an operation, in write order. */
  actions: SubmittedActionResult[];

  /** False when any submitted action hit a reducer error or was denied. */
  allApplied: boolean;
};

/**
 * Describes the current state of a job.
 */
export type JobInfo = {
  id: string;

  /** The document this job operates on; empty string when the job is unknown. */
  documentId: string;
  status: JobStatus;
  createdAtUtcIso: string;
  completedAtUtcIso?: string;
  error?: ErrorInfo;
  errorHistory?: ErrorInfo[];

  /**
   * What the job produced for its caller, from the moment its operations are
   * durable. Undefined until then, and on jobs that carry no submitted
   * actions.
   */
  result?: JobResultSummary;

  /**
   * Set once the job has deleted its document. That document then answers to
   * no read, so reading it cannot decide who may see this job.
   */
  deletedDocument?: boolean;

  /**
   * A token for coordinating reads, only valid once a job reaches COMPLETED.
   */
  consistencyToken: ConsistencyToken;

  /**
   * Metadata that flows through the job lifecycle.
   */
  meta: JobMeta;

  /**
   * The full job object, populated on failure for debugging purposes.
   */
  job?: Job;
};

/**
 * Job execution statuses
 */
export enum JobStatus {
  /** Job is queued but not yet started */
  PENDING = "PENDING",
  /** Job is currently being executed */
  RUNNING = "RUNNING",
  /** Operations have been written to the operation store (JOB_WRITE_READY event) */
  WRITE_READY = "WRITE_READY",
  /** Read models have finished indexing operations (JOB_READ_READY event) */
  READ_READY = "READ_READY",
  /** Job failed (may be retried) */
  FAILED = "FAILED",
}

/**
 * Describe the view of a set of documents. That is, what pieces of the
 * documents are populated.
 */
export type ViewFilter = {
  branch?: string;
  scopes?: string[];
  revision?: number;
  /**
   * Read subject for the IReactorClient read gate; defaults to the client's
   * signer. Set per request when serving many principals. Ignored by IReactor.
   */
  subject?: AuthSubject;
};

/**
 * Describes filter options for searching documents.
 *
 * Each parameter is treated as an AND condition.
 */
export type SearchFilter = {
  type?: string;
  parentId?: string;
  ids?: string[];
  slugs?: string[];
};

/**
 * Describes the options for paging.
 */
export type PagingOptions = {
  cursor: string;
  limit: number;
};

/**
 * The paged result.
 */
export type PagedResults<T> = {
  results: T[];
  options: PagingOptions;

  next?: () => Promise<PagedResults<T>>;
  nextCursor?: string;
};

/**
 * A string key in the format `documentId:scope:branch` used to identify a consistency checkpoint.
 */
export type ConsistencyKey = `${string}:${string}:${string}`;

/**
 * Describes a specific point in a document's operation history.
 */
export type ConsistencyCoordinate = {
  documentId: string;
  scope: string;
  branch: string;
  operationIndex: number;
};

/**
 * A token that captures the state of write operations at a point in time.
 * Can be used to ensure read-after-write consistency.
 */
export type ConsistencyToken = {
  version: 1;
  createdAtUtcIso: string;
  coordinates: ConsistencyCoordinate[];
  /** Origin-issued reference for managed index reads, independent of public coordinates. */
  indexBarrier?: string;
};
