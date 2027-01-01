// Which workflow document a step is running for, available to services that
// sit below the coordinator. Attachment reads are authorized per document, and
// the block executor is shared across concurrent runs, so the scope travels
// with the async context rather than on the executor.
import type { AuthSubject } from "@powerhousedao/shared/document-model";
import type {
  FlowsPort,
  IPieceWorker,
  WaitpointPort,
} from "../pieces/index.js";
import { AsyncLocalStorage } from "node:async_hooks";

export interface ReactorConnectionScope {
  access: "read" | "write";
}
export interface RunScope {
  // null: the snapshot was published by an unsigned operation.
  runUser: { address: string; subject: AuthSubject } | null;
  hostInitiated?: boolean;
  requireReactor: "read" | "write";
  connection: ReactorConnectionScope;
  deadline: number; // epoch ms
  journal: {
    recordDocuments(documentIds: string[]): Promise<void>;
    recordJob(jobId: string, documentIds: string[]): Promise<void>;
  };
}

export type RunUser = NonNullable<RunScope["runUser"]>;

export interface ActiveRun {
  workflowId: string;
  runId?: string | null;
  // The connections the definition this run pinned declared; a step resolves
  // nothing outside this set, and an edit mid-run never widens it.
  connections?: ReadonlySet<string>;
  // The worker child this run's piece steps go to, held for the length of the
  // run. Absent outside a pooled run, where the executor falls back to its own.
  pieceWorker?: IPieceWorker;
  // Journals the documents the reactor port hands this run's steps, before
  // they are handed over; absent where there is no journal to gate.
  recordDocuments?: (documentIds: string[]) => Promise<void>;
  // A single-step test: actions run their test method, falling back to run.
  stepTest?: boolean;
  // Who the run acts as; resolved only when the snapshot binds a reactor
  // connection, and null for an unsigned publish.
  runUser?: RunUser | null;
  hostInitiated?: boolean;
  // Where the run's attachments may come from, for the host's read check.
  attachments?: RunAttachmentOrigins;
  // Absent where the run cannot suspend: no journal, or a single-step test.
  waitpoints?: WaitpointPort;
  // ctx.flows and ctx.server; absent, both throw.
  flows?: FlowsPort;
}

export interface RunAttachmentOrigins {
  // The trigger's document and every document handed to a step.
  documentIds: () => string[];
  // Refs this run's steps wrote.
  written: Set<string>;
}

const storage = new AsyncLocalStorage<ActiveRun>();

let scopesOpened = 0;
let scopesCollected = 0;
const collectedScopes = new FinalizationRegistry<undefined>(() => {
  scopesCollected += 1;
});

export function withRunScope<T>(
  scope: ActiveRun,
  fn: () => Promise<T>,
): Promise<T> {
  scopesOpened += 1;
  collectedScopes.register(scope, undefined);
  return storage.run(scope, fn);
}

// `held` is the scopes still on the heap: the runs in flight, the finished ones
// the next major GC will take, and any something keeps. Only the last kind
// climbs across GCs, and no structure we can count would show it: what keeps a
// scope is an async context, not a list.
export function runScopeStats(): Record<string, number> {
  return {
    opened: scopesOpened,
    collected: scopesCollected,
    held: scopesOpened - scopesCollected,
  };
}

export function currentWorkflowId(): string | undefined {
  return storage.getStore()?.workflowId;
}

export function currentRunId(): string | undefined {
  return storage.getStore()?.runId ?? undefined;
}

// Undefined outside a run, which the block executor treats as "resolve
// nothing": only a run establishes a binding.
export function currentBoundConnections(): ReadonlySet<string> | undefined {
  return storage.getStore()?.connections;
}

export function currentDocumentRecorder():
  | ((documentIds: string[]) => Promise<void>)
  | undefined {
  return storage.getStore()?.recordDocuments;
}

// The run's own worker, asked for per step rather than held by the executor:
// the executor is shared, and the child it should use is not.
export function currentPieceWorker(): IPieceWorker | undefined {
  return storage.getStore()?.pieceWorker;
}

export function currentAttachmentOrigins(): RunAttachmentOrigins | undefined {
  return storage.getStore()?.attachments;
}

export function currentStepTest(): boolean {
  return storage.getStore()?.stepTest ?? false;
}

// Undefined outside a run, or when the run binds no reactor connection.
export function currentRunUser(): RunUser | null | undefined {
  return storage.getStore()?.runUser;
}

export function currentHostInitiated(): boolean {
  return storage.getStore()?.hostInitiated === true;
}

export function currentWaitpoints(): WaitpointPort | undefined {
  return storage.getStore()?.waitpoints;
}

export function currentFlows(): FlowsPort | undefined {
  return storage.getStore()?.flows;
}
