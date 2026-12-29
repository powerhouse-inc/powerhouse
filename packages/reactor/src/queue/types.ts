import type { Action, Operation } from "@powerhousedao/shared/document-model";
import type { ErrorInfo, JobMeta } from "../shared/types.js";

/**
 * What a job carries: a mutation applies actions, a load imports synced
 * operations, and a reevaluation re-judges a document's stored operations
 * because a read-set stream elsewhere (a group document) changed. A
 * reevaluation job carries no actions or operations; its work is derived
 * from what is already stored. A purge job erases a deleted document and
 * writes its PURGE_DOCUMENT marker; only DocumentPurgeService enqueues one. A
 * forget job erases a deleted drive and its deleted documents from this reactor
 * alone and writes nothing, so they can arrive again as if for the first time.
 */
export type JobKind = "mutation" | "load" | "reevaluation" | "purge" | "forget";

/** What a purge job carries beyond its document id. */
export type PurgeJobOptions = {
  /** The erasure request that ordered the purge; the marker's requestId. */
  requestId: string;
  /** Lifts the maxPurgeOperations cap for this document. */
  allowLarge: boolean;
};

/**
 * State of a job in the queue
 */
export enum JobQueueState {
  UNKNOWN = -1,
  PREPROCESSING = 0,
  PENDING = 1,
  READY = 2,
  RUNNING = 3,
  RESOLVED = 4,
}

/**
 * How a retry is accounted against the job's retry limit.
 * - `CountAgainstLimit` (default): a fault; the job eventually exhausts its
 *   retries and fails terminally.
 * - `ExemptFromLimit`: not a fault, so the attempt is not charged to the job.
 *   Used for concurrency conflicts, where the retry does new work.
 */
export enum RetryAccounting {
  CountAgainstLimit = "count-against-limit",
  ExemptFromLimit = "exempt-from-limit",
}

/**
 * Interface for a job execution handle
 */
export interface IJobExecutionHandle {
  readonly job: Job;
  readonly state: JobQueueState;

  start(): void;
  complete(): void;
  fail(error: ErrorInfo): void;
  defer(): void;
}

/**
 * Represents a job to be executed by the job executor
 */
export type Job = {
  /** Unique identifier for the job */
  id: string;

  /** Classification of the job so executors can switch behavior */
  kind: JobKind;

  /** The document ID this job operates on */
  documentId: string;

  /** The scope of the operations */
  scope: string;

  /** The branch of the operations */
  branch: string;

  /** The actions to be executed (processed sequentially) */
  actions: Action[];

  /** Pre-existing operations to import (used for load jobs) */
  operations: Operation[];

  /** Timestamp when the job was created */
  createdAt: string;

  /** The hint for the queue to use for ordering the job */
  queueHint: string[];

  /** Number of retry attempts */
  retryCount?: number;

  /** Maximum number of retries allowed */
  maxRetries?: number;

  /** Last error if job failed */
  lastError?: ErrorInfo;

  /** History of all errors from each attempt (ordered) */
  errorHistory: ErrorInfo[];

  /** Metadata that flows through the job lifecycle */
  meta: JobMeta;

  /** Set on a purge job only. */
  purge?: PurgeJobOptions;
};

/**
 * Event types for the queue system
 */
export const QueueEventTypes = {
  JOB_AVAILABLE: 10000,
} as const;

/**
 * Minimal projection of a Job used by IQueue.dequeueNextMatching predicates.
 * Exposes only the routing-relevant fields so routing logic (e.g. hash(documentId) % numWorkers)
 * can live outside the queue without leaking the full Job.
 */
export type JobRoutingMeta = {
  documentId: string;
  scope: string;
  branch: string;
};

/**
 * Event data for job available events
 */
export type JobAvailableEvent = {
  documentId: string;
  scope: string;
  branch: string;
  jobId: string;
};
