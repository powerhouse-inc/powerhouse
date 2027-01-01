// Persisted run journal in the relational "workflow_runtime" namespace.
// Dates are ISO text columns: PGlite parses `timestamp` as local time.
import type { BlockIdentity } from "@powerhousedao/pieces-framework/block-type";
import {
  DOCUMENT_REF_KEY,
  isDocumentRefMarker,
  referenceDocuments,
} from "@powerhousedao/pieces-framework/workflow";
import type { IRelationalDb } from "@powerhousedao/shared/processors";
import {
  containsRedactedMarker,
  redact,
  redactMessage,
  type StepExecutionRecord,
  type WorkflowRunResult,
} from "../pieces/index.js";
import { childLogger } from "document-model";
import {
  sql,
  type ColumnType,
  type Expression,
  type ExpressionBuilder,
  type Kysely,
  type SqlBool,
} from "kysely";
import { createHash, randomUUID } from "node:crypto";
import { CORE_PIECE_NAME } from "../pieces/index.js";
import { PROJECT_SCOPE_KEY } from "./piece-store-port.js";
import { PARKED_TRIGGER_STATUS } from "./policy.js";
import {
  WAITPOINT_EXPIRED_ERROR_NAME,
  WAITPOINT_NOT_LIVE_ERROR_NAME,
} from "./waitpoint-types.js";

export interface RunRow {
  id: string;
  workflow_id: string;
  workflow_name: string;
  workflow_version: number;
  trigger_kind: string;
  trigger_payload: string | null;
  status: string;
  error: string | null;
  // The thrown error's name, e.g. ReactorAccessDeniedError.
  error_name: string | null;
  // When the run was journaled; the listing's stable key, unlike started_at.
  enqueued_at: string;
  // When it began executing; a PENDING run holds its enqueue time here.
  started_at: string;
  ended_at: string | null;
  // Failed run this one resumes; null for first-hand runs.
  rerun_of: string | null;
  // How many warning_notes there are.
  warnings: number;
  // JSON list: fallback piece versions, edges on ports nothing emits.
  warning_notes: string | null;
}

export interface StepExecutionRow {
  id: string;
  run_id: string;
  // Execution order; runs journaled before per-step journaling landed hold
  // the definition index. Both are per-run, and nothing compares across runs.
  ordinal: number;
  step_id: string;
  // The step id, or "<loop>[<i>]/<step>" for one iteration of a loop body.
  step_path: string;
  step_key: string;
  piece_name: string;
  // The action a step ran, or the trigger a trigger test sampled.
  block_name: string;
  status: string;
  input: string | null;
  output: string | null;
  port: string | null;
  error: string | null;
  error_name: string | null;
  started_at: string | null;
  ended_at: string | null;
  // The piece version that ran and how it matched the pin; null when unresolved.
  piece_version: string | null;
  piece_source: string | null;
  version_match: string | null;
  version_note: string | null;
  // Hash of the step definition it ran from; rerun replays only on a match.
  config_hash: string | null;
  // How many times the block ran, when its retry policy let it run more than
  // once. Null for a single attempt, which is what every row written before
  // retry was enforced holds.
  attempts: number | null;
}

// A document a run's steps were handed through the reactor port.
export interface RunDocumentRow {
  run_id: string;
  document_id: string;
}

export interface TriggerStateRow {
  workflow_id: string;
  piece_name: string;
  trigger_name: string;
  config_hash: string;
  // ENABLED | DISABLED | ERROR | PARKED. PARKED is terminal: it is a runtime
  // override of the document's enabled-ness, and only a re-publish that
  // changes the trigger or a disable/re-enable clears it — never a restart.
  status: string;
  // Vestigial: hook state lives in piece_store now, and this is written "{}"
  // and never read. Rolling back past the migration re-delivers; see up().
  store_state: string;
  interval_ms: number;
  next_poll_at: string | null;
  last_poll_at: string | null;
  last_error: string | null;
  consecutive_failures: number;
  // Always null and never read: kept so the schema matches main's and a
  // rollback finds the columns it writes. Placement is singleton-lease.ts.
  lease_owner: string | null;
  lease_expires_at: string | null;
  updated_at: string;
  // The piece version the trigger armed with; null for a host-fed trigger.
  piece_version: string | null;
  piece_source: string | null;
  version_match: string | null;
  version_note: string | null;
  // When onRenew is next due; null for a trigger that never renews.
  next_renew_at: string | null;
  // The last onRenew failure and its streak, apart from the poll's.
  renew_error: string | null;
  renew_failures: number;
}

type DefaultedTriggerColumn =
  | "piece_version"
  | "piece_source"
  | "version_match"
  | "version_note"
  | "next_renew_at"
  | "renew_error"
  | "renew_failures";

// A trigger row as written; the piece and renew columns default to null.
export type TriggerStateInput = Omit<TriggerStateRow, DefaultedTriggerColumn> &
  Partial<Pick<TriggerStateRow, DefaultedTriggerColumn>>;

// The trigger a row was written for, and the columns that name it.
export function triggerRowBlock(row: TriggerStateRow): BlockIdentity {
  return { pieceName: row.piece_name, kind: "trigger", name: row.trigger_name };
}

export function triggerBlockColumns(
  block: BlockIdentity,
): Pick<TriggerStateRow, "piece_name" | "trigger_name"> {
  return { piece_name: block.pieceName, trigger_name: block.name };
}

export interface TriggerDedupeRow {
  workflow_id: string;
  dedupe_key: string;
  run_id: string | null;
  created_at: string;
  // How many times this operation has been DELIVERED. Counted before the run
  // is journaled, so a fire that takes the process down before the write
  // lands is still countable on the next boot — which is what bounds the
  // crash-replay loop (see claimAndEnqueueRun). Null on rows written before
  // the budget existed.
  attempts: number | null;
}

/**
 * How many times one operation may be re-delivered without ever having
 * journaled a run before it is abandoned.
 *
 * Three, not one: a delivery can fail to journal for reasons that are nothing
 * to do with the fire — a store mid-recreate, a transient database error — and
 * losing a legitimate trigger to the first hiccup would be worse than the loop
 * this bounds. Three deliveries of the same operation that never once reach a
 * run row is not a hiccup.
 */
export const FIRE_CRASH_BUDGET = 3;

// A dedupe row's run_id for a fire with no run linked: run unjournaled, run
// erased, or written before claims. NULL is reserved for "not yet claimed".
export const FIRED_WITHOUT_RUN_ID = "fired-without-run";

const DEDUPE_CLAIM_MIGRATION = "trigger_dedupe.run_id-null-is-unclaimed";
// step_execution is unique per (run_id, step_path), not per step id.
const STEP_PATH_MIGRATION = "step_execution.step_path";

export function abandonedAdmissionError(attempts: number): string {
  return (
    `This run was admitted at ${attempts} boots and the reactor stopped ` +
    "each time before it started, so it is no longer admitted on boot. Fix " +
    "the cause, then rerun it to fire the workflow with the same payload."
  );
}

export function abandonedFireError(attempts: number): string {
  return (
    `This operation was delivered ${attempts} times and never once got as ` +
    "far as journaling a run, so the reactor was taken down before the " +
    "write landed each time. It is abandoned rather than replayed on every " +
    "boot. Fix the cause, then rerun this run to fire the workflow with the " +
    "same payload."
  );
}

/** What a fire claim resolved to; see {@link WorkflowRunStore.claimAndEnqueueRun}. */
export type FireClaim =
  | { outcome: "claimed"; runId: string }
  | { outcome: "duplicate" }
  | { outcome: "abandoned"; attempts: number };

// One key a piece wrote through `ctx.store`, from an action or a trigger hook
// alike — the same table for both, as Activepieces has.

// `scope` mirrors their StoreScope: FLOW partitions by workflow, PROJECT by
// the reactor, which is the only project identity we have. See issue #16.
export interface PieceStoreRow {
  scope: string; // FLOW | PROJECT
  scope_key: string;
  key: string;
  value: string; // JSON
  updated_at: string;
}

// A workflow PARK took out of service, whatever its trigger kind.
export interface WorkflowParkRow {
  workflow_id: string;
  // The published version that failed.
  published_version: number;
  reason: string;
  parked_at: string;
}

export function workflowParkRow(
  workflowId: string,
  publishedVersion: number,
  reason: string,
): WorkflowParkRow {
  return {
    workflow_id: workflowId,
    published_version: publishedVersion,
    reason: redactMessage(reason),
    parked_at: new Date().toISOString(),
  };
}

// What a suspended run executes on resume: written when it first waits.
export interface RunPinRow {
  // Our hash of the runnable definition the run started from.
  definition_hash: string | null;
  // The workflow document's global revision, and its state hash, at that read.
  definition_op_index: number | null;
  definition_scope_hash: string | null;
  index_host_initiated?: number | null;
}

type NullableColumn<T> = ColumnType<T | null, T | null | undefined, T | null>;

export interface WaitpointRow {
  id: string;
  run_id: string;
  workflow_id: string;
  step_id: string;
  step_key: string;
  // Full step path; the step id outside loops.
  step_path: string;
  piece_name: string;
  block_name: string;
  type: string; // DELAY | WEBHOOK
  kind: string; // approval | webhook | delay
  status: string; // see WaitpointStatus
  // sha256 hex of the resume URL's token; null for a DELAY.
  token_hash: string | null;
  created_at: string;
  resume_at: string | null;
  expires_at: string | null;
  resolved_at: string | null;
  decided_by: string | null;
  // JSON: ApprovalRequest, WaitpointResumePayload, the sync response.
  approval: string | null;
  resume_payload: string | null;
  response_to_send: string | null;
}

export const WAITING_RUN_STATUS = "WAITING";

export interface WorkflowRuntimeDB {
  // admit_attempts: boots that admitted this PENDING run without it starting.
  run: RunRow & {
    admit_attempts: ColumnType<number, number | undefined, number>;
    definition_hash: NullableColumn<string>;
    definition_op_index: NullableColumn<number>;
    definition_scope_hash: NullableColumn<string>;
    index_host_initiated: NullableColumn<number>;
    // The waitpoint a WAITING run waits on.
    waiting_on: NullableColumn<string>;
    // The run that called this one (Call Flow), and the caller's waitpoint to
    // fail when this run fails; null when the caller asked for neither.
    parent_run_id: NullableColumn<string>;
    parent_waitpoint_id: NullableColumn<string>;
  };
  waitpoint: WaitpointRow;
  step_execution: StepExecutionRow;
  run_document: RunDocumentRow;
  trigger_state: TriggerStateRow;
  trigger_dedupe: TriggerDedupeRow;
  piece_store: PieceStoreRow;
  workflow_park: WorkflowParkRow;
  migration_mark: { name: string; applied_at: string };
}

const logger = childLogger(["workflow", "runtime", "store"]);

// Recorded as the run's error when the reactor died mid-run, so the cause is
// legible in the UI rather than the run just stopping.
export const ORPHANED_RUN_ERROR =
  "Reactor stopped before the run finished; steps completed before then were journaled";

// A matched fire, durable before the operation batch that matched it returns.
// Nothing executes it yet: fire() adopts the row and turns it RUNNING.
export const PENDING_RUN_STATUS = "PENDING";

// A run that has not ended; only these may end, wait or resume.
const LIVE_RUN_STATUSES = [PENDING_RUN_STATUS, "RUNNING", WAITING_RUN_STATUS];
// A waitpoint that may still resume its run.
const LIVE_WAITPOINT_STATUSES = ["PENDING", "COMPLETED"];

// A run's live waitpoints, now closed; the ids it closed.
async function closeLiveWaitpoints(
  db: Kysely<WorkflowRuntimeDB>,
  runIds: string[],
  status: "EXPIRED" | "CANCELLED",
  resolvedAt: string,
  keep?: (
    eb: ExpressionBuilder<WorkflowRuntimeDB, "waitpoint">,
  ) => Expression<SqlBool>,
): Promise<string[]> {
  if (runIds.length === 0) return [];
  const closed = await db
    .updateTable("waitpoint")
    .set({ status, resolved_at: resolvedAt })
    .where("run_id", "in", runIds)
    .where("status", "in", LIVE_WAITPOINT_STATUSES)
    .$if(keep !== undefined, (qb) => qb.where((eb) => eb.not(keep!(eb))))
    .returning("id")
    .execute();
  return closed.map((row) => row.id);
}

// The step a run waited on, once the run ended without resuming it.
async function failWaitingSteps(
  db: Kysely<WorkflowRuntimeDB>,
  runIds: string[],
  reason: string,
  errorName: string | null,
  endedAt: string,
): Promise<void> {
  if (runIds.length === 0) return;
  await db
    .updateTable("step_execution")
    .set({
      status: "FAILED",
      error: redactMessage(reason),
      error_name: errorName,
      ended_at: endedAt,
    })
    .where("run_id", "in", runIds)
    .where("status", "=", WAITING_RUN_STATUS)
    .execute();
}

// Why the poller ended a WAITING run on its waitpoint's expiry.
export function waitpointExpiryReason(waitpoint: WaitpointRow): string {
  const what = waitpoint.kind === "approval" ? "approval" : "wait for a resume";
  return (
    `The ${what} at step "${waitpoint.step_key}" expired at ` +
    `${waitpoint.expires_at} without being resolved`
  );
}

// A WAITING run whose waitpoint is no longer live and holds no delivered resume.
function strandedWait(
  eb: ExpressionBuilder<WorkflowRuntimeDB, "run">,
): Expression<SqlBool> {
  const live = eb
    .selectFrom("waitpoint")
    .select("waitpoint.id")
    .where("waitpoint.status", "in", LIVE_WAITPOINT_STATUSES);
  return eb.and([
    eb.not(eb.exists(completedOf(eb))),
    eb.or([
      eb.and([
        eb("run.waiting_on", "is not", null),
        eb.not(eb.exists(live.whereRef("waitpoint.id", "=", "run.waiting_on"))),
      ]),
      eb.and([
        eb("run.waiting_on", "is", null),
        eb.not(eb.exists(live.whereRef("waitpoint.run_id", "=", "run.id"))),
      ]),
    ]),
  ]);
}

// A run's COMPLETED waitpoints: a resume was delivered and wins over an end.
function completedOf(eb: ExpressionBuilder<WorkflowRuntimeDB, "run">) {
  return eb
    .selectFrom("waitpoint")
    .select("waitpoint.id")
    .whereRef("waitpoint.run_id", "=", "run.id")
    .where("waitpoint.status", "=", "COMPLETED");
}

// Ends a WAITING run CANCELLED: on the expiry of the waitpoint it waits on,
// or, without one, when its wait is stranded. Undefined when it did not end.
async function endWaitingRun(
  db: Kysely<WorkflowRuntimeDB>,
  runId: string,
  end: {
    reason: string;
    errorName: string;
    endedAt: string;
    waitpointId?: string;
  },
): Promise<EndedWait | undefined> {
  const { waitpointId } = end;
  const rows = await db
    .updateTable("run")
    .set({
      status: "CANCELLED",
      error: redactMessage(end.reason),
      error_name: end.errorName,
      ended_at: end.endedAt,
    })
    .where("id", "=", runId)
    .where("status", "=", WAITING_RUN_STATUS)
    .where((eb) =>
      waitpointId === undefined
        ? strandedWait(eb)
        : eb.and([
            eb.or([
              eb("run.waiting_on", "=", waitpointId),
              eb("run.waiting_on", "is", null),
            ]),
            eb.not(eb.exists(completedOf(eb))),
          ]),
    )
    .returning("id")
    .execute();
  if (rows.length === 0) return undefined;
  await failWaitingSteps(db, [runId], end.reason, end.errorName, end.endedAt);
  const closed = await closeLiveWaitpoints(db, [runId], "EXPIRED", end.endedAt);
  return { runId, reason: end.reason, closed };
}

function priorNotes(text: string | null): string[] {
  if (!text) return [];
  try {
    const notes = JSON.parse(text) as unknown;
    return Array.isArray(notes)
      ? notes.filter((note): note is string => typeof note === "string")
      : [];
  } catch {
    return [];
  }
}

export const STRANDED_WAIT_REASON =
  "The run waited on a waitpoint that is no longer live";

// A WAITING run the poller ended, and the waitpoints that closed with it.
export interface EndedWait {
  runId: string;
  reason: string;
  closed: string[];
}

function errorMessage(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}

// Postgres 42P07: the constraint's backing index is already there, which is
// what a re-run migration looks like. Bad data raises 23505 instead.
function isDuplicateObject(error: unknown): boolean {
  if (typeof error !== "object" || error === null) return false;
  return (error as { code?: unknown }).code === "42P07";
}

// A trigger with nothing to renew, and no renewal failure left on it.
const RENEW_CLEARED = {
  next_renew_at: null,
  renew_error: null,
  renew_failures: 0,
} as const;

async function up(db: IRelationalDb<WorkflowRuntimeDB>): Promise<Set<string>> {
  await db.schema
    .createTable("run")
    .addColumn("id", "text", (col) => col.primaryKey())
    .addColumn("workflow_id", "text", (col) => col.notNull())
    .addColumn("workflow_name", "text", (col) => col.notNull())
    .addColumn("workflow_version", "integer", (col) => col.notNull())
    .addColumn("trigger_kind", "text", (col) => col.notNull())
    .addColumn("trigger_payload", "text")
    .addColumn("status", "text", (col) => col.notNull())
    .addColumn("error", "text")
    .addColumn("started_at", "text", (col) => col.notNull())
    .addColumn("ended_at", "text")
    .addColumn("rerun_of", "text")
    .ifNotExists()
    .execute();

  // Additive migration for journals created before rerun support.
  try {
    await db.schema.alterTable("run").addColumn("rerun_of", "text").execute();
  } catch {
    // column already exists
  }

  await db.schema
    .createTable("trigger_state")
    .addColumn("workflow_id", "text", (col) => col.primaryKey())
    .addColumn("piece_name", "text", (col) => col.notNull())
    .addColumn("trigger_name", "text", (col) => col.notNull())
    .addColumn("config_hash", "text", (col) => col.notNull())
    .addColumn("status", "text", (col) => col.notNull())
    .addColumn("store_state", "text", (col) => col.notNull())
    .addColumn("interval_ms", "integer", (col) => col.notNull())
    .addColumn("next_poll_at", "text")
    .addColumn("last_poll_at", "text")
    .addColumn("last_error", "text")
    .addColumn("consecutive_failures", "integer", (col) => col.notNull())
    .addColumn("lease_owner", "text")
    .addColumn("lease_expires_at", "text")
    .addColumn("updated_at", "text", (col) => col.notNull())
    .ifNotExists()
    .execute();

  await db.schema
    .createTable("trigger_dedupe")
    .addColumn("workflow_id", "text", (col) => col.notNull())
    .addColumn("dedupe_key", "text", (col) => col.notNull())
    .addColumn("run_id", "text")
    .addColumn("created_at", "text", (col) => col.notNull())
    .addPrimaryKeyConstraint("trigger_dedupe_pk", ["workflow_id", "dedupe_key"])
    .ifNotExists()
    .execute();

  await db.schema
    .createTable("workflow_park")
    .addColumn("workflow_id", "text", (col) => col.primaryKey())
    .addColumn("published_version", "integer", (col) => col.notNull())
    .addColumn("reason", "text", (col) => col.notNull())
    .addColumn("parked_at", "text", (col) => col.notNull())
    .ifNotExists()
    .execute();

  await db.schema
    .createTable("step_execution")
    .addColumn("id", "text", (col) => col.primaryKey())
    .addColumn("run_id", "text", (col) => col.notNull())
    .addColumn("ordinal", "integer", (col) => col.notNull())
    .addColumn("step_id", "text", (col) => col.notNull())
    .addColumn("step_key", "text", (col) => col.notNull())
    .addColumn("piece_name", "text", (col) => col.notNull())
    .addColumn("block_name", "text", (col) => col.notNull())
    .addColumn("status", "text", (col) => col.notNull())
    .addColumn("input", "text")
    .addColumn("output", "text")
    .addColumn("port", "text")
    .addColumn("error", "text")
    .addColumn("started_at", "text")
    .addColumn("ended_at", "text")
    .addUniqueConstraint("step_execution_run_step", ["run_id", "step_id"])
    .ifNotExists()
    .execute();

  // Additive migration for journals created before step timings.
  for (const column of ["started_at", "ended_at"]) {
    try {
      await db.schema
        .alterTable("step_execution")
        .addColumn(column, "text")
        .execute();
    } catch {
      // column already exists
    }
  }

  await db.schema
    .createTable("migration_mark")
    .addColumn("name", "text", (col) => col.primaryKey())
    .addColumn("applied_at", "text", (col) => col.notNull())
    .ifNotExists()
    .execute();
  const stepPathMigrated = await db
    .selectFrom("migration_mark")
    .select("name")
    .where("name", "=", STEP_PATH_MIGRATION)
    .executeTakeFirst();

  // Additive migration for journals created before per-step journaling: the
  // upsert in recordStep/finishRun needs this constraint to conflict on.
  // Superseded by (run_id, step_path) below.
  if (!stepPathMigrated) {
    try {
      await db.schema
        .alterTable("step_execution")
        .addUniqueConstraint("step_execution_run_step", ["run_id", "step_id"])
        .execute();
    } catch (error) {
      // Only "already there" is benign. Swallowing anything else would leave
      // every later upsert failing on a missing ON CONFLICT target.
      if (!isDuplicateObject(error)) {
        throw new Error(
          `Could not add the step_execution (run_id, step_id) unique constraint, ` +
            `which per-step journaling upserts against: ${errorMessage(error)}`,
          { cause: error },
        );
      }
    }
  }

  // Additive migration for block versioning: what each step and trigger ran.
  for (const table of ["step_execution", "trigger_state"] as const) {
    for (const column of [
      "piece_version",
      "piece_source",
      "version_match",
      "version_note",
      ...(table === "step_execution" ? ["config_hash"] : []),
    ]) {
      try {
        await db.schema.alterTable(table).addColumn(column, "text").execute();
      } catch {
        // column already exists
      }
    }
  }
  // Additive migration for the crash-replay budget: how many times one
  // operation has been delivered. Defaulted, so a row written before this
  // counts as its first delivery rather than as none.
  try {
    await db.schema
      .alterTable("trigger_dedupe")
      .addColumn("attempts", "integer", (col) => col.notNull().defaultTo(1))
      .execute();
  } catch {
    // column already exists
  }
  // Before claims, a NULL run_id meant "fired"; it now means "not claimed".
  // Keyed on its own mark, committed with it, so an interrupted upgrade
  // converts on the next open rather than never.
  if (!stepPathMigrated) await migrateStepPath(db);
  await db.transaction().execute(async (trx) => {
    const done = await trx
      .selectFrom("migration_mark")
      .select("name")
      .where("name", "=", DEDUPE_CLAIM_MIGRATION)
      .executeTakeFirst();
    if (done) return;
    await trx
      .updateTable("trigger_dedupe")
      .set({ run_id: FIRED_WITHOUT_RUN_ID })
      .where("run_id", "is", null)
      .execute();
    await trx
      .insertInto("migration_mark")
      .values({
        name: DEDUPE_CLAIM_MIGRATION,
        applied_at: new Date().toISOString(),
      })
      .onConflict((oc) => oc.column("name").doNothing())
      .execute();
  });

  // Additive migration for enforced step retry: how many times a step ran.
  try {
    await db.schema
      .alterTable("step_execution")
      .addColumn("attempts", "integer")
      .execute();
  } catch {
    // column already exists
  }
  try {
    await db.schema
      .alterTable("trigger_state")
      .addColumn("next_renew_at", "text")
      .execute();
  } catch {
    // column already exists
  }
  try {
    await db.schema
      .alterTable("trigger_state")
      .addColumn("renew_error", "text")
      .execute();
  } catch {
    // column already exists
  }
  try {
    await db.schema
      .alterTable("trigger_state")
      .addColumn("renew_failures", "integer", (col) =>
        col.notNull().defaultTo(0),
      )
      .execute();
  } catch {
    // column already exists
  }
  await db.schema
    .createIndex("trigger_state_renew_due")
    .ifNotExists()
    .on("trigger_state")
    .columns(["status", "next_renew_at"])
    .execute();
  try {
    await db.schema
      .alterTable("run")
      .addColumn("warnings", "integer", (col) => col.notNull().defaultTo(0))
      .execute();
  } catch {
    // column already exists
  }
  try {
    await db.schema
      .alterTable("run")
      .addColumn("warning_notes", "text")
      .execute();
  } catch {
    // column already exists
  }
  for (const table of ["run", "step_execution"] as const) {
    try {
      await db.schema
        .alterTable(table)
        .addColumn("error_name", "text")
        .execute();
    } catch {
      // column already exists
    }
  }

  await db.schema
    .createTable("run_document")
    .addColumn("run_id", "text", (col) => col.notNull())
    .addColumn("document_id", "text", (col) => col.notNull())
    .addPrimaryKeyConstraint("run_document_pk", ["run_id", "document_id"])
    .ifNotExists()
    .execute();

  await db.schema
    .createTable("piece_store")
    .addColumn("scope", "text", (col) => col.notNull())
    .addColumn("scope_key", "text", (col) => col.notNull())
    .addColumn("key", "text", (col) => col.notNull())
    .addColumn("value", "text", (col) => col.notNull())
    .addColumn("updated_at", "text", (col) => col.notNull())
    .addPrimaryKeyConstraint("piece_store_pk", ["scope", "scope_key", "key"])
    .ifNotExists()
    .execute();

  // Additive migration: rows journaled before enqueued_at list by their start.
  try {
    await db.schema
      .alterTable("run")
      .addColumn("enqueued_at", "text")
      .execute();
  } catch {
    // column already exists
  }
  await db
    .updateTable("run")
    .set({ enqueued_at: sql.ref("started_at") })
    .where("enqueued_at", "is", null)
    .execute();

  // Additive migration: boot admission's crash budget.
  try {
    await db.schema
      .alterTable("run")
      .addColumn("admit_attempts", "integer", (col) =>
        col.notNull().defaultTo(0),
      )
      .execute();
  } catch {
    // column already exists
  }

  // Run listings, scoped and unscoped, page newest first on (enqueued_at, id).
  await db.schema.dropIndex("run_workflow_started").ifExists().execute();
  await db.schema.dropIndex("run_started").ifExists().execute();
  await db.schema
    .createIndex("run_workflow_enqueued")
    .ifNotExists()
    .on("run")
    .columns(["workflow_id", "enqueued_at desc", "id desc"])
    .execute();
  await db.schema
    .createIndex("run_enqueued")
    .ifNotExists()
    .on("run")
    .columns(["enqueued_at desc", "id desc"])
    .execute();
  // claimDedupe prunes one workflow's expired keys on every claim.
  await db.schema
    .createIndex("trigger_dedupe_workflow_created")
    .ifNotExists()
    .on("trigger_dedupe")
    .columns(["workflow_id", "created_at"])
    .execute();
  // The retention sweep: finished runs by age, and dedupe keys past every TTL.
  await db.schema
    .createIndex("run_ended")
    .ifNotExists()
    .on("run")
    .column("ended_at")
    .execute();
  await db.schema
    .createIndex("trigger_dedupe_created")
    .ifNotExists()
    .on("trigger_dedupe")
    .column("created_at")
    .execute();
  // The PENDING sweep, every minute: only the rows still waiting to start.
  await db.schema
    .createIndex("run_pending")
    .ifNotExists()
    .on("run")
    .columns(["enqueued_at", "id"])
    .where(sql.ref("status"), "=", PENDING_RUN_STATUS)
    .execute();
  // The supervisor's due-trigger query on every tick.
  await db.schema
    .createIndex("trigger_state_due")
    .ifNotExists()
    .on("trigger_state")
    .column("next_poll_at")
    .where(sql.ref("status"), "=", "ENABLED")
    .execute();

  // The reactor's webhook service owns tokens now, in its own namespace, so
  // the local table is dead weight wherever the GraphQL ingress once ran.

  // Nothing is migrated: those tokens addressed a mutation that no longer
  // exists, so a trigger re-enables onto a freshly minted endpoint.
  try {
    await db.schema.dropTable("webhook_endpoint").ifExists().execute();
  } catch {
    // Never blocks the journal: a leftover table costs nothing.
  }

  // Additive migration for suspended runs: the definition a run pins, and
  // the waitpoints it waits on.
  for (const [column, type] of [
    ["definition_hash", "text"],
    ["definition_op_index", "integer"],
    ["definition_scope_hash", "text"],
    ["index_host_initiated", "integer"],
    ["waiting_on", "text"],
    ["parent_run_id", "text"],
    ["parent_waitpoint_id", "text"],
  ] as const) {
    try {
      await db.schema.alterTable("run").addColumn(column, type).execute();
    } catch {
      // column already exists
    }
  }
  await db.schema
    .createTable("waitpoint")
    .addColumn("id", "text", (col) => col.primaryKey())
    .addColumn("run_id", "text", (col) => col.notNull())
    .addColumn("workflow_id", "text", (col) => col.notNull())
    .addColumn("step_id", "text", (col) => col.notNull())
    .addColumn("step_key", "text", (col) => col.notNull())
    .addColumn("step_path", "text", (col) => col.notNull())
    .addColumn("piece_name", "text", (col) => col.notNull())
    .addColumn("block_name", "text", (col) => col.notNull())
    .addColumn("type", "text", (col) => col.notNull())
    .addColumn("kind", "text", (col) => col.notNull())
    .addColumn("status", "text", (col) => col.notNull())
    .addColumn("token_hash", "text")
    .addColumn("created_at", "text", (col) => col.notNull())
    .addColumn("resume_at", "text")
    .addColumn("expires_at", "text")
    .addColumn("resolved_at", "text")
    .addColumn("decided_by", "text")
    .addColumn("approval", "text")
    .addColumn("resume_payload", "text")
    .addColumn("response_to_send", "text")
    .ifNotExists()
    .execute();
  await db.schema
    .createIndex("waitpoint_token")
    .ifNotExists()
    .unique()
    .on("waitpoint")
    .column("token_hash")
    .execute();
  // The DELAY poller's due scan, and expiry.
  await db.schema
    .createIndex("waitpoint_status_resume")
    .ifNotExists()
    .on("waitpoint")
    .columns(["status", "resume_at"])
    .execute();
  // The poller's expiry scan.
  await db.schema
    .createIndex("waitpoint_status_expires")
    .ifNotExists()
    .on("waitpoint")
    .columns(["status", "expires_at"])
    .execute();
  await db.schema
    .createIndex("waitpoint_run")
    .ifNotExists()
    .on("waitpoint")
    .column("run_id")
    .execute();
  // One live waitpoint per step, as upstream's (flowRunId, stepName).
  const liveStep = db.schema
    .createIndex("waitpoint_live_step")
    .ifNotExists()
    .unique()
    .on("waitpoint")
    .columns(["run_id", "step_path"])
    .where(sql.ref("status"), "in", LIVE_WAITPOINT_STATUSES);
  try {
    await liveStep.execute();
  } catch {
    // Rows from before the index: a step keeps only the one its run waits on.
    await db
      .updateTable("waitpoint")
      .set({ status: "CANCELLED", resolved_at: new Date().toISOString() })
      .where("status", "in", LIVE_WAITPOINT_STATUSES)
      .where((eb) =>
        eb.and([
          eb.not(
            eb.exists(
              eb
                .selectFrom("run")
                .select("run.id")
                .whereRef("run.waiting_on", "=", "waitpoint.id"),
            ),
          ),
          eb.exists(
            eb
              .selectFrom("waitpoint as sibling")
              .select("sibling.id")
              .whereRef("sibling.run_id", "=", "waitpoint.run_id")
              .whereRef("sibling.step_path", "=", "waitpoint.step_path")
              .whereRef("sibling.id", "!=", "waitpoint.id")
              .where("sibling.status", "in", LIVE_WAITPOINT_STATUSES),
          ),
        ]),
      )
      .execute();
    await liveStep.execute();
  }
  await db.schema
    .createIndex("waitpoint_workflow_status")
    .ifNotExists()
    .on("waitpoint")
    .columns(["workflow_id", "status"])
    .execute();
  // Waiting-runs listings.
  await db.schema
    .createIndex("run_waiting")
    .ifNotExists()
    .on("run")
    .columns(["workflow_id", "enqueued_at"])
    .where(sql.ref("status"), "=", WAITING_RUN_STATUS)
    .execute();

  await migrateBlockType(db, "trigger_state", "trigger_name");
  await migrateBlockType(db, "step_execution", "block_name");

  return migrateTriggerStoreState(db);
}

// Journals from before block identities named a block by one packed string,
// block_type: "<pkg>[@<version>]#<action>" or "<pkg>[@<version>]#trigger:<name>".
type LegacyBlockTable = "trigger_state" | "step_execution";

interface LegacyBlockTypeDB {
  trigger_state: LegacyBlockTypeRow;
  step_execution: LegacyBlockTypeRow;
}

interface LegacyBlockTypeRow {
  workflow_id: string;
  id: string;
  block_type: string | null;
  piece_name: string | null;
  trigger_name: string | null;
  block_name: string | null;
}

// The pre-rename core piece.
const LEGACY_CORE_PIECE = "core";

function legacyBlockIdentity(blockType: string): {
  pieceName: string;
  name: string;
} {
  const separator = blockType.lastIndexOf("#");
  if (separator <= 0) return { pieceName: blockType, name: "" };
  const spec = blockType.slice(0, separator);
  const fragment = blockType.slice(separator + 1);
  const name = fragment.startsWith("trigger:")
    ? fragment.slice("trigger:".length)
    : fragment;
  const versionAt = spec.indexOf("@", 1);
  const pieceName = versionAt > 0 ? spec.slice(0, versionAt) : spec;
  return {
    pieceName: pieceName === LEGACY_CORE_PIECE ? CORE_PIECE_NAME : pieceName,
    name,
  };
}

// Iteration steps get their own path; others keep their id. Idempotent, as two
// runtimes may open one journal at once; the mark lands last.
async function migrateStepPath(
  db: IRelationalDb<WorkflowRuntimeDB>,
): Promise<void> {
  await db.schema
    .alterTable("step_execution")
    .addColumn("step_path", "text", (col) => col.ifNotExists())
    .execute();
  await db
    .updateTable("step_execution")
    .set({ step_path: sql.ref("step_id") })
    .where("step_path", "is", null)
    .execute();
  await db.schema
    .alterTable("step_execution")
    .alterColumn("step_path", (col) => col.setNotNull())
    .execute();
  try {
    await db.schema
      .alterTable("step_execution")
      .addUniqueConstraint("step_execution_run_path", ["run_id", "step_path"])
      .execute();
  } catch (error) {
    if (!isDuplicateObject(error)) throw error;
  }
  await db.schema
    .alterTable("step_execution")
    .dropConstraint("step_execution_run_step")
    .ifExists()
    .execute();
  await db
    .insertInto("migration_mark")
    .values({
      name: STEP_PATH_MIGRATION,
      applied_at: new Date().toISOString(),
    })
    .onConflict((oc) => oc.column("name").doNothing())
    .execute();
}

// Adds the identity columns to a table created with block_type and fills them
// from it. block_type stays, nullable, since nothing writes it any more.
async function migrateBlockType(
  db: IRelationalDb<WorkflowRuntimeDB>,
  table: LegacyBlockTable,
  nameColumn: "trigger_name" | "block_name",
): Promise<void> {
  const legacy = db as unknown as IRelationalDb<LegacyBlockTypeDB>;
  try {
    await legacy.schema
      .alterTable(table)
      .alterColumn("block_type", (col) => col.dropNotNull())
      .execute();
  } catch {
    // no block_type: created with the identity columns
    return;
  }
  for (const column of ["piece_name", nameColumn]) {
    try {
      await legacy.schema.alterTable(table).addColumn(column, "text").execute();
    } catch {
      // column already exists
    }
  }
  const key = table === "trigger_state" ? "workflow_id" : "id";
  const rows = await legacy
    .selectFrom(table)
    .select([key, "block_type"])
    .where((eb) =>
      eb.or([eb("piece_name", "is", null), eb(nameColumn, "is", null)]),
    )
    .execute();
  for (const row of rows) {
    const { pieceName, name } = legacyBlockIdentity(row.block_type ?? "");
    await legacy
      .updateTable(table)
      .set({ piece_name: pieceName, [nameColumn]: name })
      .where(key, "=", row[key])
      .execute();
  }
}

// MIGRATION: trigger store state used to round-trip through
// trigger_state.store_state as one JSON blob; it lives in piece_store now.

// Stranding it would strand a WEBHOOK trigger's registered endpoint id, and
// then onDisable can never delete that endpoint: it leaks at the provider.

// ONE-WAY DOOR: the blob is blanked once moved and never written again, so a
// reactor rolled back past this point reads an empty cursor and re-delivers.
interface LegacyStoreStateRow {
  workflow_id: string;
  store_state: string;
}

interface LegacyEntry {
  scope: "FLOW" | "PROJECT";
  scopeKey: string;
  key: string;
  value: unknown;
}

interface PendingMigration {
  workflowId: string;
  entries: LegacyEntry[];
}

// Returns the workflows whose blob did not move: nothing reads store_state any
// more, so their hooks would run against an empty piece_store.
async function migrateTriggerStoreState(
  db: IRelationalDb<WorkflowRuntimeDB>,
): Promise<Set<string>> {
  const unmigrated = new Set<string>();
  let rows: LegacyStoreStateRow[];
  try {
    // Oldest first, so a later row's project key overwrites an earlier one;
    // workflow_id settles a tie rather than leaving it to row order.
    rows = await db
      .selectFrom("trigger_state")
      .select(["workflow_id", "store_state"])
      .orderBy("updated_at", "asc")
      .orderBy("workflow_id", "asc")
      .execute();
  } catch (error) {
    // Never blocks the journal: a store that fails to open is returned as
    // `undefined` forever, which silently stops every trigger in the process.
    logger.error("Could not read trigger_state to migrate it: @error", error);
    return unmigrated;
  }
  const pending: PendingMigration[] = [];
  for (const row of rows) {
    const entries = parseLegacyBlob(row, unmigrated);
    if (entries) pending.push({ workflowId: row.workflow_id, entries });
  }
  const projectWinner = resolveProjectCollisions(pending);
  for (const row of pending) {
    try {
      await migrateOneRow(db, row, projectWinner);
    } catch (error) {
      // Per row, for the same reason. The blob is only blanked on success, so
      // a row that failed here is retried on the next startup.
      unmigrated.add(row.workflowId);
      logger.error(
        `Could not migrate trigger store state for ${row.workflowId}`,
        error,
      );
    }
  }
  return unmigrated;
}

// A blob that cannot be read is left exactly as it is, and its workflow is
// reported unmigrated: guessing at it would lose the state for good.
function parseLegacyBlob(
  row: LegacyStoreStateRow,
  unmigrated: Set<string>,
): LegacyEntry[] | null {
  if (!row.store_state || row.store_state === "{}") return null;
  let state: unknown;
  try {
    state = JSON.parse(row.store_state);
  } catch {
    logger.warn(
      `Leaving unparseable store_state for ${row.workflow_id} in place`,
    );
    unmigrated.add(row.workflow_id);
    return null;
  }
  if (typeof state !== "object" || state === null) {
    unmigrated.add(row.workflow_id);
    return null;
  }
  const entries: LegacyEntry[] = [];
  for (const [key, value] of Object.entries(state)) {
    // Only the unambiguous shape a test hook wrote is dropped. A bare "test…"
    // key may be a piece's own ("testimonials"), so it migrates instead.
    if (/^testflow_.+\//.test(key)) continue;
    const flow = /^flow_(.+?)\/(.+)$/.exec(key);
    if (flow) {
      entries.push({
        scope: "FLOW",
        scopeKey: flow[1],
        key: flow[2],
        value,
      });
      continue;
    }
    if (key.startsWith("test")) {
      logger.info(
        `Migrating "${key}" for ${row.workflow_id} as a project key; it may be a test leftover`,
      );
    }
    entries.push({
      scope: "PROJECT",
      scopeKey: PROJECT_SCOPE_KEY,
      key,
      value,
    });
  }
  return entries;
}

// A bare project key lived inside each workflow's own row, so two workflows
// can hold different values for one key and only one can survive the move.

// Last write wins, over the whole set rather than whichever row the database
// returned first, and every discarded value is named so an operator sees it.
function resolveProjectCollisions(
  pending: PendingMigration[],
): Map<string, string> {
  const winner = new Map<string, string>();
  const contested = new Map<string, string[]>();
  for (const row of pending) {
    for (const entry of row.entries) {
      if (entry.scope !== "PROJECT") continue;
      const previous = winner.get(entry.key);
      if (previous !== undefined) {
        const seen = contested.get(entry.key) ?? [previous];
        contested.set(entry.key, [...seen, row.workflowId]);
      }
      winner.set(entry.key, row.workflowId);
    }
  }
  for (const [key, workflows] of contested) {
    logger.warn(
      `Project store key "@key" was written by ${workflows.join(", ")}; keeping the value last updated, from ${winner.get(key)}, and discarding the rest`,
      key,
    );
  }
  return winner;
}

async function migrateOneRow(
  db: IRelationalDb<WorkflowRuntimeDB>,
  row: PendingMigration,
  projectWinner: Map<string, string>,
): Promise<void> {
  for (const entry of row.entries) {
    // Another workflow updated its row later, so its copy of this project key
    // is the surviving one.
    if (
      entry.scope === "PROJECT" &&
      projectWinner.get(entry.key) !== row.workflowId
    ) {
      continue;
    }
    await insertPieceStoreIfAbsent(
      db,
      entry.scope,
      entry.scopeKey,
      entry.key,
      entry.value,
    );
  }
  // Blanked once moved, so a later startup cannot replay a stale blob over
  // what the trigger has written since.
  await db
    .updateTable("trigger_state")
    .set({ store_state: "{}" })
    .where("workflow_id", "=", row.workflowId)
    .execute();
}

// A key the piece has already rewritten under the new layout wins: the blob is
// the older copy by construction.
async function insertPieceStoreIfAbsent(
  db: IRelationalDb<WorkflowRuntimeDB>,
  scope: string,
  scopeKey: string,
  key: string,
  value: unknown,
): Promise<void> {
  const encoded = jsonOrNull(value);
  if (encoded === null) return;
  // The blob had no ceilings; piece_store inherits the action ones. A value
  // over them still migrates, but every later put on it will throw.
  warnIfOverPieceStoreLimits(scope, scopeKey, key, encoded);
  const existing = await db
    .selectFrom("piece_store")
    .select("key")
    .where("scope", "=", scope)
    .where("scope_key", "=", scopeKey)
    .where("key", "=", key)
    .executeTakeFirst();
  if (existing) return;
  // doNothing, not a bare insert: two reactors starting against one journal
  // both see no row, and a PK violation here would reject up() and the store.
  await db
    .insertInto("piece_store")
    .values({
      scope,
      scope_key: scopeKey,
      key,
      value: encoded,
      updated_at: new Date().toISOString(),
    })
    .onConflict((oc) => oc.columns(["scope", "scope_key", "key"]).doNothing())
    .execute();
}

// Loud rather than fatal: a trigger whose accumulated state is already over
// the ceiling would otherwise start failing on its next put with no clue why.
function warnIfOverPieceStoreLimits(
  scope: string,
  scopeKey: string,
  key: string,
  encoded: string,
): void {
  const at = `${scope}/${scopeKey}/${key}`;
  if (key.length > PIECE_STORE_MAX_KEY_LENGTH) {
    logger.warn(
      `Migrated store key ${at} is ${key.length} chars, over the ${PIECE_STORE_MAX_KEY_LENGTH} limit; writes to it will fail`,
    );
  }
  const size = Buffer.byteLength(encoded, "utf8");
  if (size > PIECE_STORE_MAX_VALUE_BYTES) {
    logger.warn(
      `Migrated store value ${at} is ${size} bytes, over the ${PIECE_STORE_MAX_VALUE_BYTES} limit; writes to it will fail`,
    );
  }
}

// Their own ceilings (STORE_KEY_MAX_LENGTH, STORE_VALUE_MAX_SIZE), so a piece
// that behaves on Activepieces behaves here. Enforced on the host, not the child.
export const PIECE_STORE_MAX_KEY_LENGTH = 128;
export const PIECE_STORE_MAX_VALUE_BYTES = 512 * 1024;

export class PieceStoreLimitError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "PieceStoreLimitError";
  }
}

function assertPieceStoreEntry(key: string, value: unknown): void {
  if (key.length === 0 || key.length > PIECE_STORE_MAX_KEY_LENGTH) {
    throw new PieceStoreLimitError(
      `Store key must be 1-${PIECE_STORE_MAX_KEY_LENGTH} characters, got ${key.length}`,
    );
  }
  // stringify yields undefined for functions/symbols despite its typing.
  const encoded = JSON.stringify(value) as string | undefined;
  if (encoded === undefined) {
    throw new PieceStoreLimitError(`Store value for "${key}" is not JSON`);
  }
  const size = Buffer.byteLength(encoded, "utf8");
  if (size > PIECE_STORE_MAX_VALUE_BYTES) {
    throw new PieceStoreLimitError(
      `Store value for "${key}" is ${size} bytes, over the ${PIECE_STORE_MAX_VALUE_BYTES} byte limit`,
    );
  }
}

// The journal's ceiling per payload: a step's input and output, and a run's
// trigger payload, are each capped at serialization time. Over the cap, the
// row keeps a marker — the original byte count and a prefix of the
// serialized JSON — rather than refusing the write, because the journal is
// diagnostic and a refused write loses the evidence. Half the piece-store ceiling: the piece store holds working state
// a trigger needs back intact, while the journal only needs enough of a
// payload to diagnose a run (the case that forced the cap was document-get
// journaling whole multi-megabyte documents, where the first kilobytes carry
// everything a reader uses).
//
// This bounds row width only. Row COUNT is bounded by the retention sweep
// (run-retention.ts), which defaults to 30 days — change either bound with the
// other in view.
export const STEP_PAYLOAD_MAX_BYTES = 256 * 1024;

// What survives of an over-cap payload: the head of its serialized JSON.
export const STEP_PAYLOAD_PREFIX_CHARS = 32 * 1024;

/**
 * The reserved key a truncation marker is recognised by, and its value.
 *
 * A marker has to be distinguishable from a legitimate payload that merely
 * LOOKS like one, because a run whose output is mistaken for a marker is a
 * step that silently re-executes on rerun. The original predicate duck-typed
 * `{truncated: true, bytes: number, prefix: string}` (review backlog item 15),
 * which any piece returning a truncation report of its own would match — and
 * "did we truncate this?" is exactly the shape such a report takes.
 *
 * So the marker is keyed on a namespaced sentinel whose VALUE is a versioned
 * magic string. A piece would have to emit that exact pair to collide, which
 * is not something a payload produces by accident.
 */
export const TRUNCATED_PAYLOAD_KEY =
  "@powerhousedao/reactor-workflow:runJournal";
export const TRUNCATED_PAYLOAD_SENTINEL = "truncated-payload/v1";

// The shape journaled in place of an over-cap payload.
export interface TruncatedStepPayload {
  [TRUNCATED_PAYLOAD_KEY]: typeof TRUNCATED_PAYLOAD_SENTINEL;
  // Byte length of the serialized payload the prefix was cut from.
  bytes: number;
  prefix: string;
  // The payload's own top-level ids, carried past the cap: erasure
  // (journaledPayloadNames) and run serving (triggerDocumentIds) both read
  // them off the journaled row, and would otherwise lose the row the moment
  // it is capped. Ids, not bulk.
  documentId?: string;
  driveId?: string;
}

// Every key a legacy marker could carry, and no others.
const LEGACY_MARKER_KEYS: readonly string[] = [
  "truncated",
  "bytes",
  "prefix",
  "documentId",
  "driveId",
];

/**
 * True for a journaled value this store truncated.
 *
 * Two shapes are accepted and only one is written. New rows carry the reserved
 * key, which a payload cannot produce by accident. Rows journaled before it
 * carry the old `{truncated: true, bytes, prefix}`, and those still have to be
 * recognised: reading one as data would re-run the side-effectful step that
 * produced it, which is the whole bug.
 *
 * So the legacy branch is matched by its EXACT key set, not by duck-typing.
 * `{truncated, bytes, prefix, source}` — a truncation report a piece might
 * legitimately return, and the collision the review found — is no longer a
 * marker. A payload whose keys are exactly the legacy marker's is still
 * ambiguous, and nothing can resolve that for a row already written; the
 * window is as narrow as the stored data allows.
 */
function unreplayablePayload(
  payload: unknown,
): "truncated" | "redacted" | undefined {
  if (isTruncatedStepPayload(payload)) return "truncated";
  if (containsRedactedMarker(payload)) return "redacted";
  return undefined;
}

export function isTruncatedStepPayload(
  value: unknown,
): value is TruncatedStepPayload {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return false;
  }
  const record = value as Record<string, unknown>;
  if (record[TRUNCATED_PAYLOAD_KEY] === TRUNCATED_PAYLOAD_SENTINEL) return true;
  // LEGACY, read-only.
  return (
    record.truncated === true &&
    typeof record.bytes === "number" &&
    typeof record.prefix === "string" &&
    Object.keys(record).every((key) => LEGACY_MARKER_KEYS.includes(key))
  );
}

// The two top-level ids a journaled payload is matched by after the fact.
// Top level only, and strings only: a list sample carries its ids per item,
// and collecting those would grow with the payload — the one thing the cap
// exists to prevent (store.erase-runs.test.ts pins that accepted gap).
function topLevelDocumentIds(
  value: unknown,
): Pick<TruncatedStepPayload, "documentId" | "driveId"> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    return {};
  }
  const { documentId, driveId } = value as Record<string, unknown>;
  return {
    ...(typeof documentId === "string" ? { documentId } : {}),
    ...(typeof driveId === "string" ? { driveId } : {}),
  };
}

// Takes the already-redacted payload value, not its JSON: the marker keeps
// the value's top-level document ids, which a serialized string cannot give
// back without a second parse.
function cappedPayload(value: unknown): string | null {
  const json = jsonOrNull(value);
  if (json === null) return null;
  const bytes = Buffer.byteLength(json, "utf8");
  if (bytes <= STEP_PAYLOAD_MAX_BYTES) return json;
  let prefix = json.slice(0, STEP_PAYLOAD_PREFIX_CHARS);
  // Never cut through a surrogate pair; the prefix must stay serializable.
  const last = prefix.charCodeAt(prefix.length - 1);
  if (last >= 0xd800 && last <= 0xdbff) prefix = prefix.slice(0, -1);
  const marker: TruncatedStepPayload = {
    [TRUNCATED_PAYLOAD_KEY]: TRUNCATED_PAYLOAD_SENTINEL,
    bytes,
    prefix,
    ...topLevelDocumentIds(value),
  };
  return JSON.stringify(marker);
}

// Every column of a step_execution row but its surrogate id, shared by the
// per-step write and the closing sweep so the two cannot drift.

// It is also the last gate before a credential becomes a database row, which
// is why the redaction sits here rather than at each writer.

// Only the key-based pass runs here; the run's own secret values are the
// engine's to match, and the store never sees them.

// A document in an output is journaled as a reference marker, before
// redaction and the cap: whoever needs its state reads the document.
// What the closing sweep compares, kept instead of the row's payloads.
function rowHash(values: ReturnType<typeof stepValues>): string {
  return createHash("sha1").update(JSON.stringify(values)).digest("base64");
}

function stepValues(runId: string, ordinal: number, step: StepExecutionRecord) {
  return {
    run_id: runId,
    ordinal,
    step_id: step.stepId,
    step_path: step.path ?? step.stepId,
    step_key: step.key,
    piece_name: step.pieceName,
    block_name: step.blockName,
    status: step.status,
    input: cappedPayload(redact(step.input)),
    // `journaledOutput` wins where it is set: the record has no output to give
    // a caller, but the row still has to carry what the journal holds — the
    // truncation marker of a REPLAYED step, so a second rerun can read it.
    output: cappedPayload(
      redact(
        referenceDocuments(
          step.journaledOutput !== undefined
            ? step.journaledOutput
            : step.output,
        ),
      ),
    ),
    port: step.port ?? null,
    error: step.error ? redactMessage(step.error) : null,
    error_name: step.errorName ?? null,
    started_at: step.startedAt ?? null,
    ended_at: step.endedAt ?? null,
    piece_version: step.piece?.version ?? null,
    piece_source: step.piece?.source ?? null,
    version_match: step.piece?.match ?? null,
    version_note: step.piece?.note ?? null,
    config_hash: step.configHash ?? null,
    attempts: step.attempts ?? null,
  };
}

// What a run should not be read as a plain success for.
export function runWarningNotes(result: WorkflowRunResult): string[] {
  const fallbacks = result.steps
    .filter((step) => step.piece?.match === "fallback")
    .map(
      (step) =>
        `Step "${step.key}" ran ${step.piece!.version}, a fallback for the version it pins`,
    );
  return [...fallbacks, ...(result.warnings ?? [])];
}

export function runWarnings(result: WorkflowRunResult): number {
  return runWarningNotes(result).length;
}

function jsonOrNull(value: unknown): string | null {
  if (value === undefined) return null;
  try {
    // stringify yields undefined for functions/symbols despite its typing.
    const text = JSON.stringify(value) as string | undefined;
    return text ?? null;
  } catch {
    return null;
  }
}

// The documents a trigger names: the one whose operation fired, and its drive.
export function triggerDocumentIds(payload: unknown): string[] {
  if (payload === null || typeof payload !== "object") return [];
  const record = payload as Record<string, unknown>;
  return [
    ...new Set(
      [record.documentId, record.driveId].filter(
        (id): id is string => typeof id === "string" && id !== "",
      ),
    ),
  ];
}

export function journaledTriggerDocumentIds(payload: string | null): string[] {
  if (payload === null) return [];
  try {
    return triggerDocumentIds(JSON.parse(payload));
  } catch {
    return [];
  }
}

// The trigger kind a design-time test journals its one-step run under.
export const TEST_TRIGGER_KIND = "test";

// A payload, or a sample's list of them, naming an id where erasure looks.
function journaledPayloadNames(
  json: string | null,
  ids: readonly string[],
): boolean {
  if (json === null) return false;
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return false;
  }
  return (Array.isArray(value) ? value : [value]).some((item) => {
    if (item === null || typeof item !== "object") return false;
    const record = item as Record<string, unknown>;
    const referenced = isDocumentRefMarker(record)
      ? record[DOCUMENT_REF_KEY].documentId
      : undefined;
    return [
      record.documentId,
      record.driveId,
      record.parentId,
      referenced,
    ].some((id) => typeof id === "string" && ids.includes(id));
  });
}

// Runs erased mid-flight; process-wide, as a run keeps its store across reloads.
const erasedRuns = new Set<string>();

// What eraseRunsForDocuments removed, by table.
export interface ErasedRuns {
  runs: number;
  steps: number;
  documents: number;
  dedupeKeysUnlinked: number;
}

export interface AdmittedRun {
  runId: string;
  workflowId: string;
  triggerKind: string;
  triggerPayload: unknown;
}

export interface PollSuccess {
  workflowId: string;
  storeState: string;
  nextPollAtIso: string | null;
}

async function pollSucceededIn(
  db: Kysely<WorkflowRuntimeDB>,
  workflowId: string,
  storeState: string,
  nowIso: string,
  nextPollAtIso: string | null,
): Promise<void> {
  await db
    .updateTable("trigger_state")
    .set({
      store_state: storeState,
      last_poll_at: nowIso,
      next_poll_at: nextPollAtIso,
      last_error: null,
      consecutive_failures: 0,
      updated_at: nowIso,
    })
    .where("workflow_id", "=", workflowId)
    .execute();
}

// The insert's own conflict outcome is the claim; a prior select can't be trusted.
async function claimDedupeIn(
  db: Kysely<WorkflowRuntimeDB>,
  workflowId: string,
  dedupeKey: string,
  ttlMs: number,
  nowIso: string,
  runId = FIRED_WITHOUT_RUN_ID,
): Promise<boolean> {
  const cutoff = new Date(Date.parse(nowIso) - ttlMs).toISOString();
  await db
    .deleteFrom("trigger_dedupe")
    .where("workflow_id", "=", workflowId)
    .where("created_at", "<", cutoff)
    .execute();
  const inserted = await db
    .insertInto("trigger_dedupe")
    .values({
      workflow_id: workflowId,
      dedupe_key: dedupeKey,
      run_id: runId,
      created_at: nowIso,
      attempts: 1,
    })
    // A row left unclaimed by a claim whose run never landed is taken too.
    .onConflict((oc) =>
      oc
        .columns(["workflow_id", "dedupe_key"])
        .doUpdateSet({ run_id: runId })
        .where("trigger_dedupe.run_id", "is", null),
    )
    .returning("dedupe_key")
    .executeTakeFirst();
  return inserted !== undefined;
}

const STEP_COLUMNS_WITHOUT_DATA = [
  "id",
  "run_id",
  "ordinal",
  "step_id",
  "step_path",
  "step_key",
  "piece_name",
  "block_name",
  "status",
  "port",
  "error",
  "error_name",
  "started_at",
  "ended_at",
  "piece_version",
  "piece_source",
  "version_match",
  "version_note",
  "config_hash",
  "attempts",
] as const satisfies readonly Exclude<
  keyof StepExecutionRow,
  "input" | "output"
>[];

// A run's position in the newest-first listing; fixed once journaled.
export interface RunKey {
  enqueuedAt: string;
  id: string;
}

export interface ListRunsOptions {
  after?: RunKey;
  excludeTriggerKinds?: string[];
}

export const MAX_LIST_RUNS = 100;

const PRUNE_BATCH_SIZE = 500;

export interface EnqueueRunOptions {
  workflowId: string;
  triggerKind: string;
  triggerPayload?: unknown;
  parent?: RunParent;
}

// A sub-flow's caller: its run, and the waitpoint failed when this run fails.
export interface RunParent {
  runId: string;
  waitpointId: string | null;
}

export interface StartRunOptions {
  workflowId: string;
  workflowName: string;
  workflowVersion: number;
  triggerKind: string;
  triggerPayload?: unknown;
  rerunOf?: string;
}

// Runs this process started and has not closed out. A run outlives its store:
// configure() opens a new one on each hot reload, mid-flight runs and all.

export class WorkflowRunStore {
  // Runtime-local on purpose. A second reactor over the same journal would
  // need a lease, and one that can block startup costs more than a sweep.
  private readonly runsInFlight = new Set<string>();
  // Runs the last recoverOrphanedRuns failed, for the host to close out.
  orphanedRunIds: string[] = [];
  // Rows this process wrote for each run it began, so finishRun can skip a
  // closing sweep that would rewrite them unchanged.
  private readonly journaledSteps = new Map<
    string,
    Map<string, { ordinal: number; hash: string }>
  >();
  // Runs whose current leg made a waitpoint, and legs this process resumed:
  // only their close-out reads prior notes and closes waitpoints.
  private readonly pausingRuns = new Set<string>();
  private readonly resumedLegs = new Set<string>();

  private constructor(
    private readonly db: IRelationalDb<WorkflowRuntimeDB>,
    private readonly unmigrated: Set<string>,
  ) {}

  static async create(relationalDb: IRelationalDb): Promise<WorkflowRunStore> {
    const db = (await relationalDb.createNamespace(
      "workflow_runtime",
    )) as IRelationalDb<WorkflowRuntimeDB>;
    const unmigrated = await up(db);
    const store = new WorkflowRunStore(db, unmigrated);
    await store.recoverOrphanedRuns();
    return store;
  }

  // Its legacy store_state never reached piece_store, so the hook would run
  // against an empty one, unable to name the endpoint onDisable has to free.
  hasUnmigratedTriggerState(workflowId: string): boolean {
    return this.unmigrated.has(workflowId);
  }

  // The trigger no longer depends on the blob — it was re-enabled from
  // scratch — so it may be scheduled again without waiting for a restart.
  clearUnmigratedTriggerState(workflowId: string): void {
    this.unmigrated.delete(workflowId);
  }

  // A run still RUNNING when the journal opens, and not one of ours, belongs
  // to a process that is gone: close it out as FAILED.

  // Without this the steps journaled before the crash are unreachable, since
  // rerun() only accepts a FAILED run.
  async recoverOrphanedRuns(): Promise<number> {
    const endedAt = new Date().toISOString();
    const inFlight = [...this.runsInFlight];
    const recovered = await this.db.transaction().execute(async (trx) => {
      let query = trx
        .updateTable("run")
        .set({
          status: "FAILED",
          error: ORPHANED_RUN_ERROR,
          ended_at: endedAt,
        })
        .where("status", "=", "RUNNING");
      // Failing a run this process is still executing would hand rerun() a
      // live run, and its side effects would happen twice.
      if (inFlight.length > 0) {
        query = query.where("id", "not in", inFlight);
      }
      // Counted off RETURNING: the knex-backed dialect reports no row count.
      const ids = (await query.returning("id").execute()).map((row) => row.id);
      // A run that crashed after it resumed still has its waiting step.
      await failWaitingSteps(trx, ids, ORPHANED_RUN_ERROR, null, endedAt);
      await closeLiveWaitpoints(trx, ids, "CANCELLED", endedAt);
      return ids;
    });
    this.orphanedRunIds = recovered;
    if (recovered.length > 0) {
      logger.warn(
        `Recovered ${recovered.length} workflow run(s) left RUNNING by a stopped reactor; they are now FAILED and rerunnable`,
      );
    }
    return recovered.length;
  }

  // PENDING runs a stopped process journaled, oldest first, each counted as
  // one more admission. The host starts them; RUNNING ones are failed instead.

  // Past the crash budget a run is failed: a fire that takes the reactor down
  // before it starts is not replayed on every boot.
  async admitAbandonedRuns(
    options: { enqueuedBefore?: Date } = {},
  ): Promise<AdmittedRun[]> {
    const admitted = await this.db.transaction().execute(async (trx) => {
      let query = trx
        .selectFrom("run")
        .select([
          "id",
          "workflow_id",
          "trigger_kind",
          "trigger_payload",
          "admit_attempts",
        ])
        .where("status", "=", PENDING_RUN_STATUS)
        .orderBy("enqueued_at", "asc")
        .orderBy("id", "asc");
      if (this.runsInFlight.size > 0) {
        query = query.where("id", "not in", [...this.runsInFlight]);
      }
      if (options.enqueuedBefore) {
        query = query.where(
          "enqueued_at",
          "<",
          options.enqueuedBefore.toISOString(),
        );
      }
      const rows = await query.execute();
      const runs: AdmittedRun[] = [];
      const now = new Date().toISOString();
      for (const row of rows) {
        if (row.admit_attempts >= FIRE_CRASH_BUDGET) {
          await trx
            .updateTable("run")
            .set({
              status: "FAILED",
              error: abandonedAdmissionError(row.admit_attempts),
              ended_at: now,
            })
            .where("id", "=", row.id)
            .execute();
          continue;
        }
        const triggerPayload =
          row.trigger_payload === null
            ? undefined
            : (JSON.parse(row.trigger_payload) as unknown);
        // The journal keeps a capped, redacted copy: running it would feed the
        // workflow markers. Failed as rerun() refuses the same payloads.
        const unreplayable = unreplayablePayload(triggerPayload);
        if (unreplayable) {
          await trx
            .updateTable("run")
            .set({
              status: "FAILED",
              error: `The trigger payload was ${unreplayable} by the journal and cannot be run after a restart; fire the workflow again`,
              ended_at: now,
            })
            .where("id", "=", row.id)
            .execute();
          continue;
        }
        await trx
          .updateTable("run")
          .set({ admit_attempts: row.admit_attempts + 1 })
          .where("id", "=", row.id)
          .execute();
        runs.push({
          runId: row.id,
          workflowId: row.workflow_id,
          triggerKind: row.trigger_kind,
          triggerPayload,
        });
      }
      return runs;
    });
    for (const run of admitted) this.runsInFlight.add(run.runId);
    if (admitted.length > 0) {
      logger.info(
        `Admitting ${admitted.length} workflow run(s) journaled by a stopped reactor`,
      );
    }
    return admitted;
  }

  // A graceful shutdown refused this PENDING run before it started: the boot
  // that admitted it did not crash, so its attempt is given back.
  async releaseAdmission(runId: string): Promise<void> {
    this.runsInFlight.delete(runId);
    await this.db
      .updateTable("run")
      .set({ admit_attempts: sql<number>`greatest(admit_attempts - 1, 0)` })
      .where("id", "=", runId)
      .where("status", "=", PENDING_RUN_STATUS)
      .execute();
  }

  /**
   * Closes a run out as CANCELLED, with the reason as its error.
   *
   * Two callers, one meaning — "this run did not finish, and the workflow is
   * not at fault": a firing SINGLETON concurrency refused, and a run that
   * passed its `runTimeoutSeconds`. Separate from `failRun` because a
   * CANCELLED run is not rerunnable and must not read as a workflow defect.
   */
  // A run that already ended keeps its status. Returns the waitpoints closed.
  async cancelRun(runId: string, reason: string): Promise<string[]> {
    return this.endLiveRun(runId, "CANCELLED", reason, null);
  }

  // Ends a run that has not ended, its waiting step FAILED and its
  // waitpoints CANCELLED; the ids of the waitpoints it closed.
  private async endLiveRun(
    runId: string,
    status: "CANCELLED" | "FAILED",
    reason: string,
    errorName: string | null,
  ): Promise<string[]> {
    this.runsInFlight.delete(runId);
    this.journaledSteps.delete(runId);
    this.pausingRuns.delete(runId);
    this.resumedLegs.delete(runId);
    if (erasedRuns.delete(runId)) return [];
    const endedAt = new Date().toISOString();
    return this.db.transaction().execute(async (trx) => {
      const ended = await trx
        .updateTable("run")
        .set({
          status,
          error: redactMessage(reason),
          error_name: errorName,
          ended_at: endedAt,
        })
        .where("id", "=", runId)
        .where("status", "in", LIVE_RUN_STATUSES)
        .returning("id")
        .execute();
      if (ended.length === 0) return [];
      await failWaitingSteps(trx, [runId], reason, errorName, endedAt);
      return closeLiveWaitpoints(trx, [runId], "CANCELLED", endedAt);
    });
  }

  // The durable record of a matched trigger, written before the operation
  // batch that matched it is acknowledged. The workflow's name and version are
  // only known once fire() reads the document, so beginRun fills them in.
  async enqueueRun(options: EnqueueRunOptions): Promise<string> {
    const id = randomUUID();
    await this.unmarkOnFailure([id], () =>
      this.insertPendingRun(this.db, id, options),
    );
    return id;
  }

  // A row insertPendingRun marked but whose write never landed is no run.
  private async unmarkOnFailure<T>(
    ids: string[],
    write: () => Promise<T>,
  ): Promise<T> {
    try {
      return await write();
    } catch (error) {
      for (const id of ids) {
        this.runsInFlight.delete(id);
        this.journaledSteps.delete(id);
      }
      throw error;
    }
  }

  /**
   * Claims the dedupe key and journals the PENDING run, bounding crash replays.
   *
   * Three outcomes, as {@link FireClaim}:
   *
   * - **`"claimed"`** with a run id: this fire is ours to run.
   * - **`"duplicate"`**: an earlier delivery of this operation already
   *   fired: it journaled a run, or ran without one
   *   ({@link FIRED_WITHOUT_RUN_ID}).
   * - **`"abandoned"`**: the operation has been delivered
   *   {@link FIRE_CRASH_BUDGET} times and has never once got as far as
   *   journaling a run — i.e. it is taking the process down before the write
   *   lands, and the read-model cursor replays it on every boot. That is the
   *   EPIPE boot loop (backlog item 5), and a budget is what turns it from an
   *   unbootable reactor into one FAILED run naming the loop.
   *
   * Two writes, and which one is which matters:
   *
   * - The **attempt count** is bumped in its own committed transaction,
   *   BEFORE the risky work. That is the only way a delivery that leaves no
   *   run behind can be counted at all, which is what the budget needs. The
   *   counter is never a claim signal — it only decides the budget.
   * - The **claim** is `run_id`, and it is set in the SAME transaction as the
   *   run row, under a `WHERE run_id IS NULL` guard. The guard takes the
   *   row's lock, so of two concurrent deliveries of one operation the second
   *   blocks until the first commits and then matches no row: exactly one
   *   delivery wins, and the run it journaled is committed with the claim. A
   *   crash in between rolls BOTH back, so a claim that holds a run id always
   *   holds a run — and a claim without one is retried, up to the budget.
   *
   * Counting and claiming are deliberately not the same write: if the bump
   * rode along inside the claim transaction, a run insert that takes the
   * process down would roll the count back with it and the budget could never
   * reach its limit — the boot loop it exists to bound.
   */
  async claimAndEnqueueRun(
    dedupeKey: string,
    ttlMs: number,
    nowIso: string,
    options: EnqueueRunOptions,
  ): Promise<FireClaim> {
    const attempt = await this.recordFireAttempt(
      options.workflowId,
      dedupeKey,
      ttlMs,
      nowIso,
    );
    if (attempt.runId !== null) return { outcome: "duplicate" };
    if (attempt.attempts > FIRE_CRASH_BUDGET) {
      return { outcome: "abandoned", attempts: attempt.attempts };
    }

    const id = randomUUID();
    const claimed = await this.unmarkOnFailure([id], () =>
      this.db.transaction().execute(async (trx) => {
        // RETURNING, not a row count: the knex-backed dialect reports none.
        const won = await trx
          .updateTable("trigger_dedupe")
          .set({ run_id: id })
          .where("workflow_id", "=", options.workflowId)
          .where("dedupe_key", "=", dedupeKey)
          .where("run_id", "is", null)
          .returning("dedupe_key")
          .executeTakeFirst();
        if (won === undefined) return false;
        await this.insertPendingRun(trx, id, options);
        return true;
      }),
    );
    // The read this lost to is committed, so it holds the winner's run.
    if (!claimed) return { outcome: "duplicate" };
    return { outcome: "claimed", runId: id };
  }

  // A trigger batch's claims and PENDING runs, in one write; undefined where already claimed.
  // With `success`, the poll's success lands with its rows, or neither does:
  // a crash between them would advance next_poll_at past items never journaled.
  async journalTriggerItems(
    items: { dedupeKey?: string; options: EnqueueRunOptions }[],
    ttlMs: number,
    nowIso: string,
    success?: PollSuccess,
  ): Promise<(string | undefined)[]> {
    const marked: string[] = [];
    return this.unmarkOnFailure(marked, () =>
      this.db.transaction().execute(async (trx) => {
        if (success) {
          await pollSucceededIn(
            trx,
            success.workflowId,
            success.storeState,
            nowIso,
            success.nextPollAtIso,
          );
        }
        const journaled: (string | undefined)[] = [];
        for (const { dedupeKey, options } of items) {
          const id = randomUUID();
          const won =
            dedupeKey === undefined ||
            (await claimDedupeIn(
              trx,
              options.workflowId,
              dedupeKey,
              ttlMs,
              nowIso,
              id,
            ));
          if (won) {
            marked.push(id);
            await this.insertPendingRun(trx, id, options);
          }
          journaled.push(won ? id : undefined);
        }
        return journaled;
      }),
    );
  }

  // A schedule slot is consumed and its firing journaled together, or neither.
  async recordScheduleFire(
    nowIso: string,
    nextPollAtIso: string,
    options: EnqueueRunOptions,
  ): Promise<string> {
    const id = randomUUID();
    await this.unmarkOnFailure([id], () =>
      this.db.transaction().execute(async (trx) => {
        await pollSucceededIn(
          trx,
          options.workflowId,
          "{}",
          nowIso,
          nextPollAtIso,
        );
        await this.insertPendingRun(trx, id, options);
      }),
    );
    return id;
  }

  /**
   * Puts a piece_store partition back to `entries` and, in the same write,
   * cancels the runs the restored cursor delivers again and releases their
   * claims, so no reader sees the old cursor while the claims still hold.
   */
  async rewindPieceStore(
    scope: string,
    scopeKey: string,
    entries: Record<string, unknown>,
    redelivered: { runIds: string[]; reason: string } = {
      runIds: [],
      reason: "",
    },
  ): Promise<void> {
    const live = redelivered.runIds.filter((runId) => !erasedRuns.has(runId));
    const nowIso = new Date().toISOString();
    await this.db.transaction().execute(async (trx) => {
      await trx
        .deleteFrom("piece_store")
        .where("scope", "=", scope)
        .where("scope_key", "=", scopeKey)
        .execute();
      for (const [key, value] of Object.entries(entries)) {
        assertPieceStoreEntry(key, value);
        await trx
          .insertInto("piece_store")
          .values({
            scope,
            scope_key: scopeKey,
            key,
            value: JSON.stringify(value),
            updated_at: nowIso,
          })
          .execute();
      }
      if (live.length === 0) return;
      await trx
        .updateTable("run")
        .set({
          status: "CANCELLED",
          error: redactMessage(redelivered.reason),
          ended_at: nowIso,
        })
        .where("id", "in", live)
        .execute();
      await trx
        .deleteFrom("trigger_dedupe")
        .where("run_id", "in", live)
        .execute();
    });
    for (const runId of redelivered.runIds) {
      this.runsInFlight.delete(runId);
      this.journaledSteps.delete(runId);
      erasedRuns.delete(runId);
    }
  }

  /**
   * Counts one delivery of an operation, and reports whether a run was ever
   * journaled for it.
   *
   * Committed on its own: the point is to leave a trace even when whatever
   * comes next takes the process down. It is NOT a claim — the row it writes
   * holds no run id, and {@link claimAndEnqueueRun} is what decides, under a
   * lock, which delivery gets to fill it in.
   */
  async recordFireAttempt(
    workflowId: string,
    dedupeKey: string,
    ttlMs: number,
    nowIso: string,
  ): Promise<{ attempts: number; runId: string | null }> {
    const cutoff = new Date(Date.parse(nowIso) - ttlMs).toISOString();
    await this.db
      .deleteFrom("trigger_dedupe")
      .where("workflow_id", "=", workflowId)
      .where("created_at", "<", cutoff)
      .execute();
    const row = await this.db
      .insertInto("trigger_dedupe")
      .values({
        workflow_id: workflowId,
        dedupe_key: dedupeKey,
        run_id: null,
        created_at: nowIso,
        attempts: 1,
      })
      .onConflict((oc) =>
        oc.columns(["workflow_id", "dedupe_key"]).doUpdateSet({
          attempts: sql`${sql.table("trigger_dedupe")}.attempts + 1`,
        }),
      )
      .returning(["attempts", "run_id"])
      .executeTakeFirstOrThrow();
    return { attempts: row.attempts ?? 1, runId: row.run_id };
  }

  /**
   * The abandonment of an over-budget fire, as a visible FAILED run, linked to
   * its dedupe key so a later delivery is a duplicate rather than another one.
   */
  async journalAbandonedFire(
    dedupeKey: string,
    options: EnqueueRunOptions & { attempts: number },
  ): Promise<string> {
    const id = randomUUID();
    const now = new Date().toISOString();
    await this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("run")
        .values({
          id,
          workflow_id: options.workflowId,
          workflow_name: "",
          workflow_version: 0,
          trigger_kind: options.triggerKind,
          trigger_payload: cappedPayload(redact(options.triggerPayload)),
          status: "FAILED",
          error: redactMessage(abandonedFireError(options.attempts)),
          enqueued_at: now,
          started_at: now,
          ended_at: now,
          rerun_of: null,
          warnings: 0,
          warning_notes: null,
        })
        .execute();
      await trx
        .updateTable("trigger_dedupe")
        .set({ run_id: id })
        .where("workflow_id", "=", options.workflowId)
        .where("dedupe_key", "=", dedupeKey)
        .where("run_id", "is", null)
        .execute();
    });
    return id;
  }

  // In flight before the row commits: boot admission must never see a row
  // this process is about to start as one a stopped process left behind.
  private async insertPendingRun(
    db: Kysely<WorkflowRuntimeDB>,
    id: string,
    options: EnqueueRunOptions,
  ): Promise<void> {
    this.runsInFlight.add(id);
    const now = new Date().toISOString();
    await db
      .insertInto("run")
      .values({
        id,
        workflow_id: options.workflowId,
        workflow_name: "",
        workflow_version: 0,
        trigger_kind: options.triggerKind,
        trigger_payload: cappedPayload(redact(options.triggerPayload)),
        status: PENDING_RUN_STATUS,
        error: null,
        enqueued_at: now,
        started_at: now,
        ended_at: null,
        rerun_of: null,
        warnings: 0,
        warning_notes: null,
        ...(options.parent
          ? {
              parent_run_id: options.parent.runId,
              parent_waitpoint_id: options.parent.waitpointId,
            }
          : {}),
      })
      .execute();
  }

  async getRunParent(runId: string): Promise<RunParent | undefined> {
    const row = await this.db
      .selectFrom("run")
      .select(["parent_run_id", "parent_waitpoint_id"])
      .where("id", "=", runId)
      .executeTakeFirst();
    if (!row?.parent_run_id) return undefined;
    return {
      runId: row.parent_run_id,
      waitpointId: row.parent_waitpoint_id ?? null,
    };
  }

  // Adopts an enqueued row: the run starts now, with the definition fire() read.
  // False when the row is no longer PENDING: cancelled while it queued.
  async beginRun(
    runId: string,
    details: { workflowName: string; workflowVersion: number },
  ): Promise<boolean> {
    this.runsInFlight.add(runId);
    this.journaledSteps.set(runId, new Map());
    const adopted = await this.db
      .updateTable("run")
      .set({
        status: "RUNNING",
        workflow_name: details.workflowName,
        workflow_version: details.workflowVersion,
        // The wait between enqueue and start is queueing, not run time;
        // enqueued_at keeps the run's place in the listing.
        started_at: new Date().toISOString(),
      })
      .where("id", "=", runId)
      .where("status", "=", PENDING_RUN_STATUS)
      .returning("id")
      .execute();
    if (adopted.length > 0) return true;
    this.runsInFlight.delete(runId);
    this.journaledSteps.delete(runId);
    return false;
  }

  async startRun(options: StartRunOptions): Promise<string> {
    const id = randomUUID();
    const now = new Date().toISOString();
    await this.db
      .insertInto("run")
      .values({
        id,
        workflow_id: options.workflowId,
        workflow_name: options.workflowName,
        workflow_version: options.workflowVersion,
        trigger_kind: options.triggerKind,
        trigger_payload: cappedPayload(redact(options.triggerPayload)),
        status: "RUNNING",
        error: null,
        enqueued_at: now,
        started_at: now,
        ended_at: null,
        rerun_of: options.rerunOf ?? null,
        warnings: 0,
        warning_notes: null,
      })
      .execute();
    this.runsInFlight.add(id);
    this.journaledSteps.set(id, new Map());
    return id;
  }

  // One step's terminal state, written the moment it reaches it, so a
  // reactor killed mid-run leaves the work it finished behind.

  // Keyed by (run_id, step_path): a re-executed step corrects its row.
  async recordStep(
    runId: string,
    ordinal: number,
    step: StepExecutionRecord,
  ): Promise<void> {
    if (erasedRuns.has(runId)) return;
    const values = stepValues(runId, ordinal, step);
    const {
      run_id: _run,
      step_id: _step,
      step_path: _path,
      ...mutable
    } = values;
    const written = await this.withRunRow(runId, (trx) =>
      trx
        .insertInto("step_execution")
        .values({ id: randomUUID(), ...values })
        .onConflict((oc) =>
          oc.columns(["run_id", "step_path"]).doUpdateSet(mutable),
        )
        .execute(),
    );
    if (!written) return;
    this.journaledSteps
      .get(runId)
      ?.set(values.step_path, { ordinal, hash: rowHash(values) });
  }

  // True when every step already has the row the sweep would write.
  private sweepIsNoop(runId: string, result: WorkflowRunResult): boolean {
    const journaled = this.journaledSteps.get(runId);
    if (!journaled) return false;
    return result.steps.every((step) => {
      const row = journaled.get(step.stepId);
      if (row === undefined) return false;
      return row.hash === rowHash(stepValues(runId, row.ordinal, step));
    });
  }

  // Closes the run out. `executionOrder` maps step id to the ordinal the step
  // ran with, which a lost row cannot otherwise be given back.
  // A WAITING result stays open with its pin; `held` false, leaving the run
  // RUNNING, when no live waitpoint of its step holds it.
  async finishRun(
    runId: string,
    result: WorkflowRunResult,
    executionOrder?: ReadonlyMap<string, number>,
    pin?: RunPinRow,
  ): Promise<{ held: boolean; closed: string[] }> {
    // Terminal from here whatever the writes below do: if we leave the run
    // RUNNING, a later sweep should be free to reach it.
    this.runsInFlight.delete(runId);
    const resumed = this.resumedLegs.delete(runId);
    const paused = this.pausingRuns.delete(runId) || resumed;
    // A carried step's row is the earlier leg's, already written.
    const own = result.steps.some((step) => step.carried)
      ? { ...result, steps: result.steps.filter((step) => !step.carried) }
      : result;
    const sweep = !this.sweepIsNoop(runId, own);
    this.journaledSteps.delete(runId);
    if (erasedRuns.delete(runId)) return { held: true, closed: [] };
    if (sweep && own.steps.length > 0) {
      try {
        await this.sweepSteps(runId, own, executionOrder);
      } catch (error) {
        // The work is done and the caller is owed its result: a journal that
        // cannot record the steps must not also cost the run its status.
        logger.warn(
          `Run ${runId}: writing the closing step journal failed; the run is closed out without it`,
          error,
        );
      }
    }
    const waiting = result.status === WAITING_RUN_STATUS;
    const on = result.waiting;
    const now = new Date().toISOString();
    // A leg that made no waitpoint and resumed none closes in one statement.
    const close = async (trx: Kysely<WorkflowRuntimeDB>) => {
      // Earlier legs' notes stay; this leg adds its own steps' notes.
      const prior = resumed
        ? await trx
            .selectFrom("run")
            .select("warning_notes")
            .where("id", "=", runId)
            .executeTakeFirst()
        : undefined;
      const notes = [
        ...new Set([
          ...priorNotes(prior?.warning_notes ?? null),
          ...runWarningNotes(own),
        ]),
      ];
      const written = await trx
        .updateTable("run")
        .set({
          status: result.status,
          error: result.error ? redactMessage(result.error) : null,
          error_name: result.errorName ?? null,
          ended_at: waiting ? null : now,
          warnings: notes.length,
          warning_notes: notes.length > 0 ? JSON.stringify(notes) : null,
          waiting_on: waiting ? (on?.waitpointId ?? null) : null,
          ...(pin ?? {}),
        })
        .where("id", "=", runId)
        // In one statement, so an expiry cannot land between check and write.
        .$if(waiting, (qb) =>
          qb.where((eb) =>
            eb.exists(
              eb
                .selectFrom("waitpoint")
                .select("waitpoint.id")
                .where("waitpoint.id", "=", on?.waitpointId ?? "")
                .where("waitpoint.run_id", "=", runId)
                .where("waitpoint.step_id", "=", on?.stepId ?? "")
                .where("waitpoint.status", "in", LIVE_WAITPOINT_STATUSES),
            ),
          ),
        )
        .returning("id")
        .execute();
      if (!waiting) {
        return {
          held: true,
          closed: paused
            ? await closeLiveWaitpoints(trx, [runId], "EXPIRED", now)
            : [],
        };
      }
      if (written.length === 0) return { held: false, closed: [] };
      // Only the waitpoint it waits on, and links a succeeded step made, resume it.
      // A link already resolved cannot resume an approval or a delay.
      const awaited = await trx
        .selectFrom("waitpoint")
        .select("kind")
        .where("id", "=", on!.waitpointId)
        .executeTakeFirst();
      const linkStatuses =
        awaited?.kind === "webhook" ? LIVE_WAITPOINT_STATUSES : ["PENDING"];
      const closed = await closeLiveWaitpoints(
        trx,
        [runId],
        "CANCELLED",
        now,
        (eb) =>
          eb.or([
            eb("waitpoint.id", "=", on!.waitpointId),
            eb.and([
              eb("waitpoint.type", "=", "WEBHOOK"),
              eb("waitpoint.kind", "=", "webhook"),
              eb("waitpoint.status", "in", linkStatuses),
              eb.exists(
                eb
                  .selectFrom("step_execution")
                  .select("step_execution.id")
                  .whereRef("step_execution.run_id", "=", "waitpoint.run_id")
                  .whereRef("step_execution.step_id", "=", "waitpoint.step_id")
                  .where("step_execution.status", "=", "SUCCEEDED"),
              ),
            ]),
          ]),
      );
      return { held: true, closed };
    };
    return waiting || paused
      ? this.db.transaction().execute(close)
      : close(this.db);
  }

  // Upserts the whole step set: fills in the SKIPPED sweep per-step journaling
  // omits, and repairs the rows a failed journal write left behind.
  private async sweepSteps(
    runId: string,
    result: WorkflowRunResult,
    executionOrder?: ReadonlyMap<string, number>,
  ): Promise<void> {
    const journaled = await this.db
      .selectFrom("step_execution")
      .select(["step_id", "ordinal"])
      .where("run_id", "=", runId)
      .whereRef("step_path", "=", "step_id")
      .execute();
    // A journaled step keeps the ordinal it ran with; the sweep lands after
    // the highest of them.
    const ordinals = new Map(
      journaled.map((row) => [row.step_id, row.ordinal]),
    );
    let nextOrdinal = journaled.reduce(
      (max, row) => Math.max(max, row.ordinal + 1),
      0,
    );
    for (const step of result.steps) {
      const ran = executionOrder?.get(step.stepId);
      // A step that ran but lost its write goes back where it ran, not where
      // the definition happens to list it.
      if (ran === undefined || ordinals.has(step.stepId)) continue;
      ordinals.set(step.stepId, ran);
      nextOrdinal = Math.max(nextOrdinal, ran + 1);
    }
    // Skips never ran and never journaled an ordinal, so they trail everything
    // that did, in definition order.
    const ordinalFor = (step: StepExecutionRecord) =>
      ordinals.get(step.stepId) ?? nextOrdinal++;
    await this.withRunRow(runId, (trx) =>
      trx
        .insertInto("step_execution")
        .values(
          result.steps.map((step) => ({
            id: randomUUID(),
            ...stepValues(runId, ordinalFor(step), step),
          })),
        )
        .onConflict((oc) =>
          oc.columns(["run_id", "step_path"]).doUpdateSet((eb) => ({
            ordinal: eb.ref("excluded.ordinal"),
            step_key: eb.ref("excluded.step_key"),
            piece_name: eb.ref("excluded.piece_name"),
            block_name: eb.ref("excluded.block_name"),
            status: eb.ref("excluded.status"),
            input: eb.ref("excluded.input"),
            output: eb.ref("excluded.output"),
            port: eb.ref("excluded.port"),
            error: eb.ref("excluded.error"),
            error_name: eb.ref("excluded.error_name"),
            started_at: eb.ref("excluded.started_at"),
            ended_at: eb.ref("excluded.ended_at"),
            piece_version: eb.ref("excluded.piece_version"),
            piece_source: eb.ref("excluded.piece_source"),
            version_match: eb.ref("excluded.version_match"),
            version_note: eb.ref("excluded.version_note"),
            config_hash: eb.ref("excluded.config_hash"),
          })),
        )
        .execute(),
    );
  }

  // `fn` under a key-share lock on the run row, so an erase cannot interleave;
  // undefined, writing nothing, once the row is gone.
  private async withRunRow<T>(
    runId: string,
    fn: (trx: Kysely<WorkflowRuntimeDB>) => Promise<T>,
  ): Promise<T | undefined> {
    return this.db.transaction().execute(async (trx) => {
      const run = await trx
        .selectFrom("run")
        .select("id")
        .where("id", "=", runId)
        .forKeyShare()
        .executeTakeFirst();
      return run ? fn(trx) : undefined;
    });
  }

  // A run that already ended keeps its status. Returns the waitpoints closed.
  async failRun(
    runId: string,
    error: string,
    errorName?: string,
  ): Promise<string[]> {
    return this.endLiveRun(runId, "FAILED", error, errorName ?? null);
  }

  // Scope is one workflow id, or a set of them (a drive's workflows). An
  // empty set matches nothing, which is not the same as an unscoped listing.

  // Newest first on (enqueued_at, id); `after` resumes past a row keyset-style.
  async listRuns(
    workflowId?: string | string[],
    limit = 25,
    options: ListRunsOptions = {},
  ): Promise<RunRow[]> {
    if (Array.isArray(workflowId) && workflowId.length === 0) return [];
    let query = this.db
      .selectFrom("run")
      .selectAll()
      .orderBy("enqueued_at", "desc")
      .orderBy("id", "desc")
      .limit(Math.min(Math.max(limit, 1), MAX_LIST_RUNS));
    if (Array.isArray(workflowId)) {
      query = query.where("workflow_id", "in", workflowId);
    } else if (workflowId) {
      query = query.where("workflow_id", "=", workflowId);
    }
    const { after, excludeTriggerKinds } = options;
    if (after) {
      query = query.where((eb) =>
        eb(
          eb.refTuple("enqueued_at", "id"),
          "<",
          eb.tuple(after.enqueuedAt, after.id),
        ),
      );
    }
    if (excludeTriggerKinds && excludeTriggerKinds.length > 0) {
      query = query.where("trigger_kind", "not in", excludeTriggerKinds);
    }
    return query.execute();
  }

  async getRun(id: string): Promise<RunRow | undefined> {
    return this.db
      .selectFrom("run")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
  }

  // A run's steps in execution order; a loop's iteration rows only with
  // `withIterations`, the first `iterationLimit` of them when set.
  async getSteps(
    runId: string,
    options: { withIterations?: boolean; iterationLimit?: number } = {},
  ): Promise<StepExecutionRow[]> {
    const base = this.db
      .selectFrom("step_execution")
      .selectAll()
      .where("run_id", "=", runId)
      .orderBy("ordinal", "asc");
    const own = base.whereRef("step_path", "=", "step_id");
    if (!options.withIterations) return own.execute();
    if (options.iterationLimit === undefined) return base.execute();
    const [steps, iterations] = await Promise.all([
      own.execute(),
      base
        .whereRef("step_path", "!=", "step_id")
        .limit(options.iterationLimit)
        .execute(),
    ]);
    return [...steps, ...iterations].sort((a, b) => a.ordinal - b.ordinal);
  }

  // How many loop iteration rows a run journaled.
  async countIterations(runId: string): Promise<number> {
    const row = await this.db
      .selectFrom("step_execution")
      .select((eb) => eb.fn.countAll<number>().as("count"))
      .where("run_id", "=", runId)
      .whereRef("step_path", "!=", "step_id")
      .executeTakeFirst();
    return Number(row?.count ?? 0);
  }

  // Each run's own step rows in one query, in execution order; loop iteration
  // rows are left out. Without `withData` the blobs read as null.
  async getStepsForRuns(
    runIds: string[],
    options: { withData?: boolean } = {},
  ): Promise<Map<string, StepExecutionRow[]>> {
    const byRun = new Map<string, StepExecutionRow[]>(
      runIds.map((id) => [id, []]),
    );
    if (runIds.length === 0) return byRun;
    const base = this.db
      .selectFrom("step_execution")
      .where("run_id", "in", [...new Set(runIds)])
      .whereRef("step_path", "=", "step_id")
      .orderBy("run_id")
      .orderBy("ordinal", "asc");
    const rows: StepExecutionRow[] =
      options.withData === false
        ? (await base.select(STEP_COLUMNS_WITHOUT_DATA).execute()).map(
            (row) => ({ ...row, input: null, output: null }),
          )
        : await base.selectAll().execute();
    for (const row of rows) byRun.get(row.run_id)?.push(row);
    return byRun;
  }

  async recordRunDocuments(
    runId: string,
    documentIds: string[],
  ): Promise<void> {
    if (documentIds.length === 0 || erasedRuns.has(runId)) return;
    await this.withRunRow(runId, (trx) =>
      trx
        .insertInto("run_document")
        .values(
          [...new Set(documentIds)].map((documentId) => ({
            run_id: runId,
            document_id: documentId,
          })),
        )
        .onConflict((oc) => oc.columns(["run_id", "document_id"]).doNothing())
        .execute(),
    );
  }

  async getRunDocuments(runId: string): Promise<string[]> {
    const rows = await this.db
      .selectFrom("run_document")
      .select("document_id")
      .where("run_id", "=", runId)
      .execute();
    return rows.map((row) => row.document_id);
  }

  async getRunDocumentsForRuns(
    runIds: string[],
  ): Promise<Map<string, string[]>> {
    const byRun = new Map<string, string[]>(runIds.map((id) => [id, []]));
    if (runIds.length === 0) return byRun;
    const rows = await this.db
      .selectFrom("run_document")
      .select(["run_id", "document_id"])
      .where("run_id", "in", [...new Set(runIds)])
      .execute();
    for (const row of rows) byRun.get(row.run_id)?.push(row.document_id);
    return byRun;
  }

  /**
   * Parks a workflow: its park row, and an ENABLED trigger_state row turned
   * PARKED, in one transaction. True when a trigger_state row was parked.
   */
  async parkWorkflow(
    workflowId: string,
    publishedVersion: number,
    reason: string,
  ): Promise<boolean> {
    const { workflow_id: _, ...row } = workflowParkRow(
      workflowId,
      publishedVersion,
      reason,
    );
    const now = row.parked_at;
    return this.db.transaction().execute(async (trx) => {
      await trx
        .insertInto("workflow_park")
        .values({ workflow_id: workflowId, ...row })
        .onConflict((oc) => oc.column("workflow_id").doUpdateSet(row))
        .execute();
      const parked = await trx
        .updateTable("trigger_state")
        .set({
          status: PARKED_TRIGGER_STATUS,
          last_error: row.reason,
          // Kept for a lift: renewal selects only ENABLED rows.
          updated_at: now,
        })
        .where("workflow_id", "=", workflowId)
        .where("status", "=", "ENABLED")
        .returning("workflow_id")
        .execute();
      return parked.length > 0;
    });
  }

  /** A disable clears a park: the park row, and a PARKED trigger row turned
   * DISABLED, so re-enabling arms it whether or not the supervisor held it. */
  async clearParkOnDisable(workflowId: string): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await trx
        .deleteFrom("workflow_park")
        .where("workflow_id", "=", workflowId)
        .execute();
      await trx
        .updateTable("trigger_state")
        .set({
          status: "DISABLED",
          ...RENEW_CLEARED,
          updated_at: new Date().toISOString(),
        })
        .where("workflow_id", "=", workflowId)
        .where("status", "=", PARKED_TRIGGER_STATUS)
        .execute();
    });
  }

  /** Undoes {@link parkWorkflow}; `trigger` says whether it parked a row. */
  async liftPark(workflowId: string, trigger: boolean): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await trx
        .deleteFrom("workflow_park")
        .where("workflow_id", "=", workflowId)
        .execute();
      if (!trigger) return;
      await trx
        .updateTable("trigger_state")
        .set({
          status: "ENABLED",
          last_error: null,
          updated_at: new Date().toISOString(),
        })
        .where("workflow_id", "=", workflowId)
        .where("status", "=", PARKED_TRIGGER_STATUS)
        .execute();
    });
  }

  async getWorkflowPark(
    workflowId: string,
  ): Promise<WorkflowParkRow | undefined> {
    return this.db
      .selectFrom("workflow_park")
      .selectAll()
      .where("workflow_id", "=", workflowId)
      .executeTakeFirst();
  }

  async listWorkflowParks(): Promise<WorkflowParkRow[]> {
    return this.db.selectFrom("workflow_park").selectAll().execute();
  }

  async clearWorkflowPark(workflowId: string): Promise<void> {
    await this.db
      .deleteFrom("workflow_park")
      .where("workflow_id", "=", workflowId)
      .execute();
  }

  async getTriggerState(
    workflowId: string,
  ): Promise<TriggerStateRow | undefined> {
    return this.db
      .selectFrom("trigger_state")
      .selectAll()
      .where("workflow_id", "=", workflowId)
      .executeTakeFirst();
  }

  // last_error is whatever a piece's onEnable or a schedule parse threw, so it
  // goes through the same gate a poll failure does.
  async upsertTriggerState(row: TriggerStateInput): Promise<void> {
    const values: TriggerStateRow = {
      piece_version: null,
      piece_source: null,
      version_match: null,
      version_note: null,
      next_renew_at: null,
      renew_failures: 0,
      ...row,
      last_error: row.last_error ? redactMessage(row.last_error) : null,
      renew_error: row.renew_error ? redactMessage(row.renew_error) : null,
    };
    await this.db
      .insertInto("trigger_state")
      .values(values)
      .onConflict((oc) => {
        const { workflow_id: _, ...rest } = values;
        return oc.column("workflow_id").doUpdateSet(rest);
      })
      .execute();
  }

  async setTriggerStatus(
    workflowId: string,
    status: string,
    error?: string,
  ): Promise<void> {
    await this.db
      .updateTable("trigger_state")
      .set({
        status,
        last_error: error ? redactMessage(error) : null,
        // Only an ENABLED trigger holds a subscription to renew.
        ...(status === "ENABLED" ? {} : RENEW_CLEARED),
        updated_at: new Date().toISOString(),
      })
      .where("workflow_id", "=", workflowId)
      .execute();
  }

  async listDueTriggerStates(nowIso: string): Promise<TriggerStateRow[]> {
    const rows = await this.db
      .selectFrom("trigger_state")
      .selectAll()
      .where("status", "=", "ENABLED")
      .where("next_poll_at", "<=", nowIso)
      .execute();
    // A row whose state is still trapped in the blob is not runnable: polling
    // it would advance an empty cursor and re-deliver everything it ever saw.
    return rows.filter((row) => !this.unmigrated.has(row.workflow_id));
  }

  async listDueTriggerRenewals(nowIso: string): Promise<TriggerStateRow[]> {
    const rows = await this.db
      .selectFrom("trigger_state")
      .selectAll()
      .where("status", "=", "ENABLED")
      .where("next_renew_at", "<=", nowIso)
      .execute();
    return rows.filter((row) => !this.unmigrated.has(row.workflow_id));
  }

  async setTriggerRenewAt(
    workflowId: string,
    nextRenewAtIso: string | null,
  ): Promise<void> {
    await this.db
      .updateTable("trigger_state")
      .set(
        nextRenewAtIso === null
          ? RENEW_CLEARED
          : { next_renew_at: nextRenewAtIso },
      )
      .where("workflow_id", "=", workflowId)
      .execute();
  }

  async recordRenewSuccess(
    workflowId: string,
    nowIso: string,
    nextRenewAtIso: string,
  ): Promise<void> {
    await this.db
      .updateTable("trigger_state")
      .set({
        next_renew_at: nextRenewAtIso,
        renew_error: null,
        renew_failures: 0,
        updated_at: nowIso,
      })
      .where("workflow_id", "=", workflowId)
      .execute();
  }

  async recordRenewFailure(
    workflowId: string,
    error: string,
    nowIso: string,
    nextRenewAtIso: string,
    renewFailures: number,
  ): Promise<void> {
    await this.db
      .updateTable("trigger_state")
      .set({
        next_renew_at: nextRenewAtIso,
        renew_error: redactMessage(error),
        renew_failures: renewFailures,
        updated_at: nowIso,
      })
      .where("workflow_id", "=", workflowId)
      .execute();
  }

  // A deleted workflow's row, with the FLOW partition its trigger wrote.
  async deleteTriggerState(workflowId: string): Promise<void> {
    await this.db.transaction().execute(async (trx) => {
      await trx
        .deleteFrom("trigger_state")
        .where("workflow_id", "=", workflowId)
        .execute();
      await trx
        .deleteFrom("piece_store")
        .where("scope", "=", "FLOW")
        .where("scope_key", "=", workflowId)
        .execute();
    });
    this.unmigrated.delete(workflowId);
  }

  async listTriggerStates(): Promise<TriggerStateRow[]> {
    return this.db
      .selectFrom("trigger_state")
      .selectAll()
      .orderBy("workflow_id", "asc")
      .execute();
  }

  // A null next_poll_at leaves the trigger unscheduled, which is what a
  // webhook delivery wants: it recorded a success without becoming a poll.
  async recordPollSuccess(
    workflowId: string,
    storeState: string,
    nowIso: string,
    nextPollAtIso: string | null,
  ): Promise<void> {
    await pollSucceededIn(
      this.db,
      workflowId,
      storeState,
      nowIso,
      nextPollAtIso,
    );
  }

  async recordPollFailure(
    workflowId: string,
    error: string,
    nowIso: string,
    nextPollAtIso: string,
    consecutiveFailures: number,
  ): Promise<void> {
    await this.db
      .updateTable("trigger_state")
      .set({
        last_poll_at: nowIso,
        next_poll_at: nextPollAtIso,
        last_error: redactMessage(error),
        consecutive_failures: consecutiveFailures,
        updated_at: nowIso,
      })
      .where("workflow_id", "=", workflowId)
      .execute();
  }

  // Claim-with-status dedupe: true when the key was free (caller fires).
  async claimDedupe(
    workflowId: string,
    dedupeKey: string,
    ttlMs: number,
    nowIso: string,
  ): Promise<boolean> {
    return claimDedupeIn(this.db, workflowId, dedupeKey, ttlMs, nowIso);
  }

  // A removed workflow's keys would otherwise wait for a claim that never comes.
  async deleteDedupe(workflowId: string): Promise<void> {
    await this.db
      .deleteFrom("trigger_dedupe")
      .where("workflow_id", "=", workflowId)
      .execute();
  }

  // ── suspended runs ──────────────────────────────────────────────────────

  // Inserts the step's waitpoint, or returns the live one it already has, as
  // upstream's createForPause: a repeat create or a retry gets the same row.
  async createWaitpoint(
    row: WaitpointRow,
  ): Promise<{ waitpoint: WaitpointRow; created: boolean }> {
    if (this.runsInFlight.has(row.run_id)) this.pausingRuns.add(row.run_id);
    for (let attempt = 1; ; attempt++) {
      const inserted = await this.withRunRow(row.run_id, (trx) =>
        trx
          .insertInto("waitpoint")
          .values(row)
          .onConflict((oc) => oc.doNothing())
          .returningAll()
          .executeTakeFirst()
          .then((waitpoint) => ({ waitpoint })),
      );
      if (!inserted) throw new Error(`Run "${row.run_id}" no longer exists`);
      if (inserted.waitpoint) {
        return { waitpoint: inserted.waitpoint, created: true };
      }
      const live = await this.db
        .selectFrom("waitpoint")
        .selectAll()
        .where("run_id", "=", row.run_id)
        .where("step_path", "=", row.step_path)
        .where("status", "in", LIVE_WAITPOINT_STATUSES)
        .executeTakeFirst();
      if (live) return { waitpoint: live, created: false };
      // It closed between the two statements; the step gets a new one.
      if (attempt >= 3) {
        throw new Error(
          `Could not create a waitpoint for step "${row.step_key}"`,
        );
      }
    }
  }

  async getWaitpoint(id: string): Promise<WaitpointRow | undefined> {
    return this.db
      .selectFrom("waitpoint")
      .selectAll()
      .where("id", "=", id)
      .executeTakeFirst();
  }

  async getWaitpointByTokenHash(
    tokenHash: string,
  ): Promise<WaitpointRow | undefined> {
    return this.db
      .selectFrom("waitpoint")
      .selectAll()
      .where("token_hash", "=", tokenHash)
      .executeTakeFirst();
  }

  // PENDING → COMPLETED, once, while unexpired and its run RUNNING or WAITING.
  // Never a link while its run waits on an approval or a delay.
  async completeWaitpoint(
    id: string,
    resolution: {
      payload: unknown;
      decidedBy?: string | null;
      resolvedAt?: string;
    },
  ): Promise<WaitpointRow | undefined> {
    const now = new Date().toISOString();
    const rows = await this.db
      .updateTable("waitpoint")
      .set({
        status: "COMPLETED",
        resume_payload: JSON.stringify(resolution.payload ?? {}),
        resolved_at: resolution.resolvedAt ?? now,
        decided_by: resolution.decidedBy ?? null,
      })
      .where("id", "=", id)
      .where("status", "=", "PENDING")
      .where((eb) =>
        eb.or([eb("expires_at", "is", null), eb("expires_at", ">", now)]),
      )
      .where((eb) =>
        eb.not(
          eb.exists(
            eb
              .selectFrom("run")
              .innerJoin("waitpoint as awaited", "awaited.id", "run.waiting_on")
              .select("run.id")
              .whereRef("run.id", "=", "waitpoint.run_id")
              .whereRef("awaited.id", "!=", "waitpoint.id")
              .where("awaited.kind", "!=", "webhook")
              .where("awaited.status", "in", LIVE_WAITPOINT_STATUSES),
          ),
        ),
      )
      .where((eb) =>
        eb.exists(
          eb
            .selectFrom("run")
            .select("run.id")
            .whereRef("run.id", "=", "waitpoint.run_id")
            .where("run.status", "in", ["RUNNING", WAITING_RUN_STATUS]),
        ),
      )
      .returningAll()
      .execute();
    return rows[0];
  }

  // Due DELAY waitpoints, claimed PENDING → COMPLETED in one batch.
  async claimDueDelayWaitpoints(
    nowIso: string,
    limit: number,
  ): Promise<WaitpointRow[]> {
    return this.db
      .updateTable("waitpoint")
      .set({ status: "COMPLETED", resolved_at: nowIso, resume_payload: "{}" })
      .where("id", "in", (eb) =>
        eb
          .selectFrom("waitpoint")
          .select("id")
          .where("status", "=", "PENDING")
          .where("type", "=", "DELAY")
          .where("resume_at", "<=", nowIso)
          .orderBy("resume_at")
          .limit(limit),
      )
      .where("status", "=", "PENDING")
      .returningAll()
      .execute();
  }

  // PENDING waitpoints past their expiry, claimed PENDING → EXPIRED in one
  // batch; the WAITING runs that waited on them end CANCELLED in the same transaction.
  async expireDueWaitpoints(
    nowIso: string,
    limit: number,
  ): Promise<{ expired: WaitpointRow[]; ended: EndedWait[] }> {
    return this.db.transaction().execute(async (trx) => {
      const expired = await trx
        .updateTable("waitpoint")
        .set({ status: "EXPIRED", resolved_at: nowIso })
        .where("id", "in", (eb) =>
          eb
            .selectFrom("waitpoint")
            .select("id")
            .where("status", "=", "PENDING")
            .where("expires_at", "<=", nowIso)
            .orderBy("expires_at")
            .limit(limit),
        )
        .where("status", "=", "PENDING")
        .returningAll()
        .execute();
      const ended: EndedWait[] = [];
      for (const waitpoint of expired) {
        const end = await endWaitingRun(trx, waitpoint.run_id, {
          reason: waitpointExpiryReason(waitpoint),
          errorName: WAITPOINT_EXPIRED_ERROR_NAME,
          endedAt: nowIso,
          waitpointId: waitpoint.id,
        });
        if (end) ended.push(end);
      }
      return { expired, ended };
    });
  }

  // WAITING runs whose waitpoint is no longer live, with no resume delivered:
  // nothing would ever end them, so they end CANCELLED.
  async endStrandedWaits(limit: number): Promise<EndedWait[]> {
    const runs = await this.db
      .selectFrom("run")
      .select("id")
      .where("status", "=", WAITING_RUN_STATUS)
      .where((eb) => strandedWait(eb))
      .limit(limit)
      .execute();
    const ended: EndedWait[] = [];
    for (const run of runs) {
      const end = await this.db.transaction().execute((trx) =>
        endWaitingRun(trx, run.id, {
          reason: STRANDED_WAIT_REASON,
          errorName: WAITPOINT_NOT_LIVE_ERROR_NAME,
          endedAt: new Date().toISOString(),
        }),
      );
      if (end) ended.push(end);
    }
    return ended;
  }

  // The next PENDING expiry, for the same timer as DELAY.
  async nextExpiry(): Promise<string | undefined> {
    const row = await this.db
      .selectFrom("waitpoint")
      .select("expires_at")
      .where("status", "=", "PENDING")
      .where("expires_at", "is not", null)
      .orderBy("expires_at")
      .limit(1)
      .executeTakeFirst();
    return row?.expires_at ?? undefined;
  }

  async countWaitingRuns(): Promise<number> {
    const row = await this.db
      .selectFrom("run")
      .select((eb) => eb.fn.countAll<number>().as("count"))
      .where("status", "=", WAITING_RUN_STATUS)
      .executeTakeFirst();
    return Number(row?.count ?? 0);
  }

  // The next DELAY due time, for a single timer.
  async nextDelayDue(): Promise<string | undefined> {
    const row = await this.db
      .selectFrom("waitpoint")
      .select("resume_at")
      .where("status", "=", "PENDING")
      .where("type", "=", "DELAY")
      .where("resume_at", "is not", null)
      .orderBy("resume_at")
      .limit(1)
      .executeTakeFirst();
    return row?.resume_at ?? undefined;
  }

  async hasCompletedWaitpoint(runId: string): Promise<boolean> {
    const row = await this.db
      .selectFrom("waitpoint")
      .select("id")
      .where("run_id", "=", runId)
      .where("status", "=", "COMPLETED")
      .limit(1)
      .executeTakeFirst();
    return row !== undefined;
  }

  // WAITING runs a resume was delivered to but which never re-entered.
  async heldRunIds(): Promise<string[]> {
    const rows = await this.db
      .selectFrom("waitpoint")
      .innerJoin("run", "run.id", "waitpoint.run_id")
      .select("waitpoint.run_id")
      .distinct()
      .where("waitpoint.status", "=", "COMPLETED")
      .where("run.status", "=", WAITING_RUN_STATUS)
      .execute();
    return rows.map((row) => row.run_id);
  }

  // Whether this process is executing the run.
  isRunInFlight(runId: string): boolean {
    return this.runsInFlight.has(runId);
  }

  // WAITING → RUNNING, once; false when it was not WAITING.
  async claimWaitingRun(runId: string): Promise<boolean> {
    const claimed = await this.db
      .updateTable("run")
      .set({ status: "RUNNING" })
      .where("id", "=", runId)
      .where("status", "=", WAITING_RUN_STATUS)
      .returning("id")
      .execute();
    if (claimed.length === 0) return false;
    this.runsInFlight.add(runId);
    this.resumedLegs.add(runId);
    this.journaledSteps.set(runId, new Map());
    return true;
  }

  // A claimed run with nothing to resume on goes back to waiting.
  async returnToWaiting(runId: string): Promise<void> {
    this.runsInFlight.delete(runId);
    this.resumedLegs.delete(runId);
    this.journaledSteps.delete(runId);
    await this.db
      .updateTable("run")
      .set({ status: WAITING_RUN_STATUS })
      .where("id", "=", runId)
      .where("status", "=", "RUNNING")
      .execute();
  }

  // The run's COMPLETED waitpoint, now CONSUMED: the one it waits on, else,
  // for a webhook wait, the oldest link resolved, which closes the one it waits on.
  async consumeCompletedWaitpoint(
    runId: string,
  ): Promise<{ waitpoint: WaitpointRow; closed: string[] } | undefined> {
    return this.db.transaction().execute(async (trx) => {
      const run = await trx
        .selectFrom("run")
        .select("waiting_on")
        .where("id", "=", runId)
        .executeTakeFirst();
      const waitingOn = run?.waiting_on ?? null;
      const candidates = await trx
        .selectFrom("waitpoint")
        .selectAll()
        .where("run_id", "=", runId)
        .where("status", "=", "COMPLETED")
        .orderBy("resolved_at")
        .execute();
      const awaited = waitingOn
        ? await trx
            .selectFrom("waitpoint")
            .select("kind")
            .where("id", "=", waitingOn)
            .executeTakeFirst()
        : undefined;
      // An approval or a delay is resumed only by its own waitpoint.
      const linksResume = !awaited || awaited.kind === "webhook";
      const chosen =
        candidates.find((row) => row.id === waitingOn) ??
        (linksResume ? candidates[0] : undefined);
      if (!chosen) return undefined;
      const rows = await trx
        .updateTable("waitpoint")
        .set({ status: "CONSUMED" })
        .where("id", "=", chosen.id)
        .where("status", "=", "COMPLETED")
        .returningAll()
        .execute();
      const waitpoint = rows[0];
      if (!waitpoint) return undefined;
      // So the waiting step, run again, can wait anew.
      const closed =
        waitingOn && waitingOn !== waitpoint.id
          ? await closeLiveWaitpoints(
              trx,
              [runId],
              "CANCELLED",
              new Date().toISOString(),
              (eb) => eb("waitpoint.id", "!=", waitingOn),
            )
          : [];
      return { waitpoint, closed };
    });
  }

  async getRunPin(runId: string): Promise<RunPinRow | undefined> {
    return this.db
      .selectFrom("run")
      .select([
        "definition_hash",
        "definition_op_index",
        "definition_scope_hash",
        "index_host_initiated",
      ])
      .where("id", "=", runId)
      .executeTakeFirst();
  }

  // Closes out a run that is not executing: WAITING, or PENDING in a queue.
  async cancelIdleRun(
    runId: string,
    reason: string,
  ): Promise<string | undefined> {
    const endedAt = new Date().toISOString();
    const ended = await this.db.transaction().execute(async (trx) => {
      const rows = await trx
        .updateTable("run")
        .set({
          status: "CANCELLED",
          error: redactMessage(reason),
          ended_at: endedAt,
        })
        .where("id", "=", runId)
        .where("status", "in", [WAITING_RUN_STATUS, PENDING_RUN_STATUS])
        .returning("id")
        .execute();
      if (rows.length === 0) return false;
      await failWaitingSteps(trx, [runId], reason, null, endedAt);
      await closeLiveWaitpoints(trx, [runId], "CANCELLED", endedAt);
      return true;
    });
    if (!ended) return undefined;
    this.runsInFlight.delete(runId);
    return runId;
  }

  // Ends a RUNNING run whose wait cannot go on, its waiting step FAILED.
  async endWait(
    runId: string,
    end: {
      status: "CANCELLED" | "FAILED";
      reason: string;
      errorName: string;
      waitpoints: "EXPIRED" | "CANCELLED";
    },
  ): Promise<string[]> {
    this.runsInFlight.delete(runId);
    this.journaledSteps.delete(runId);
    this.pausingRuns.delete(runId);
    this.resumedLegs.delete(runId);
    const endedAt = new Date().toISOString();
    return this.db.transaction().execute(async (trx) => {
      const rows = await trx
        .updateTable("run")
        .set({
          status: end.status,
          error: redactMessage(end.reason),
          error_name: end.errorName,
          ended_at: endedAt,
        })
        .where("id", "=", runId)
        .where("status", "=", "RUNNING")
        .returning("id")
        .execute();
      if (rows.length === 0) return [];
      await failWaitingSteps(trx, [runId], end.reason, end.errorName, endedAt);
      return closeLiveWaitpoints(trx, [runId], end.waitpoints, endedAt);
    });
  }

  async listWaitpointsForRuns(
    runIds: string[],
  ): Promise<Map<string, WaitpointRow[]>> {
    const byRun = new Map<string, WaitpointRow[]>(runIds.map((id) => [id, []]));
    if (runIds.length === 0) return byRun;
    const rows = await this.db
      .selectFrom("waitpoint")
      .selectAll()
      .where("run_id", "in", [...new Set(runIds)])
      .orderBy("created_at")
      .execute();
    for (const row of rows) byRun.get(row.run_id)?.push(row);
    return byRun;
  }

  // WAITING runs, oldest first; an empty scope matches nothing.
  async listWaitingRuns(
    workflowId: string | string[] | undefined,
    limit: number,
  ): Promise<RunRow[]> {
    if (Array.isArray(workflowId) && workflowId.length === 0) return [];
    let query = this.db
      .selectFrom("run")
      .selectAll()
      .where("status", "=", WAITING_RUN_STATUS)
      .orderBy("enqueued_at", "asc")
      .orderBy("id", "asc")
      .limit(Math.min(Math.max(limit, 1), MAX_LIST_RUNS));
    if (Array.isArray(workflowId)) {
      query = query.where("workflow_id", "in", workflowId);
    } else if (workflowId) {
      query = query.where("workflow_id", "=", workflowId);
    }
    return query.execute();
  }

  // Deletes runs that finished before `cutoffIso`, with their steps and
  // documents, a batch per transaction. Returns how many runs went.
  async pruneFinishedRuns(
    cutoffIso: string,
    batchSize = PRUNE_BATCH_SIZE,
  ): Promise<number> {
    let pruned = 0;
    for (;;) {
      const deleted = await this.db.transaction().execute(async (trx) => {
        const ids = (
          await trx
            .selectFrom("run")
            .select("id")
            .where("ended_at", "is not", null)
            .where("ended_at", "<", cutoffIso)
            .limit(batchSize)
            .execute()
        ).map((row) => row.id);
        if (ids.length === 0) return 0;
        await trx
          .deleteFrom("step_execution")
          .where("run_id", "in", ids)
          .execute();
        await trx.deleteFrom("waitpoint").where("run_id", "in", ids).execute();
        await trx
          .deleteFrom("run_document")
          .where("run_id", "in", ids)
          .execute();
        await trx.deleteFrom("run").where("id", "in", ids).execute();
        return ids.length;
      });
      pruned += deleted;
      if (deleted < batchSize) return pruned;
    }
  }

  // Runs that carried a document, or a purged workflow's runs, go with their
  // reruns; dedupe keys stay, unlinked.
  async eraseRunsForDocuments(documentIds: string[]): Promise<ErasedRuns> {
    const ids = [...new Set(documentIds)];
    const erased: ErasedRuns = {
      runs: 0,
      steps: 0,
      documents: 0,
      dedupeKeysUnlinked: 0,
    };
    if (ids.length === 0) return erased;
    return this.db.transaction().execute(async (trx) => {
      const runIds = new Set(
        (
          await trx
            .selectFrom("run_document")
            .select("run_id")
            .where("document_id", "in", ids)
            .execute()
        ).map((row) => row.run_id),
      );
      // A purged workflow's own runs, test runs included.
      const own = await trx
        .selectFrom("run")
        .select("id")
        .where("workflow_id", "in", ids)
        .execute();
      for (const row of own) runIds.add(row.id);
      const named = await trx
        .selectFrom("run")
        .select(["id", "trigger_payload"])
        .where((eb) =>
          eb.or(
            ids.map((id) => eb(sql`strpos(trigger_payload, ${id})`, ">", 0)),
          ),
        )
        .execute();
      for (const row of named) {
        if (journaledPayloadNames(row.trigger_payload, ids)) runIds.add(row.id);
      }
      // A trigger test journals its sample as the step's output.
      const sampled = await trx
        .selectFrom("step_execution")
        .innerJoin("run", "run.id", "step_execution.run_id")
        .select(["step_execution.run_id as runId", "step_execution.output"])
        .where("run.trigger_kind", "=", TEST_TRIGGER_KIND)
        .where((eb) =>
          eb.or(
            ids.map((id) =>
              eb(sql`strpos(step_execution.output, ${id})`, ">", 0),
            ),
          ),
        )
        .execute();
      for (const row of sampled) {
        if (journaledPayloadNames(row.output, ids)) runIds.add(row.runId);
      }
      // A rerun replays its original's step outputs.
      let frontier = [...runIds];
      while (frontier.length > 0) {
        const reruns = await trx
          .selectFrom("run")
          .select("id")
          .where("rerun_of", "in", frontier)
          .execute();
        frontier = reruns.map((row) => row.id).filter((id) => !runIds.has(id));
        for (const id of frontier) runIds.add(id);
      }
      if (runIds.size === 0) return erased;

      const all = [...runIds].sort();
      // Locked first: a claim or admission waits for the erase and then finds
      // no row, and one that committed already is read here as live.
      const locked = await trx
        .selectFrom("run")
        .select(["id", "status"])
        .where("id", "in", all)
        .orderBy("id")
        .forUpdate()
        .execute();
      // Before the deletes, so a step journaled meanwhile is dropped too.
      for (const row of locked) {
        if (row.status === "RUNNING" || row.status === PENDING_RUN_STATUS) {
          erasedRuns.add(row.id);
        }
      }
      erased.steps = (
        await trx
          .deleteFrom("step_execution")
          .where("run_id", "in", all)
          .returning("id")
          .execute()
      ).length;
      await trx.deleteFrom("waitpoint").where("run_id", "in", all).execute();
      erased.documents = (
        await trx
          .deleteFrom("run_document")
          .where("run_id", "in", all)
          .returning("run_id")
          .execute()
      ).length;
      erased.dedupeKeysUnlinked = (
        await trx
          .updateTable("trigger_dedupe")
          .set({ run_id: FIRED_WITHOUT_RUN_ID })
          .where("run_id", "in", all)
          .returning("dedupe_key")
          .execute()
      ).length;
      erased.runs = (
        await trx
          .deleteFrom("run")
          .where("id", "in", all)
          .returning("id")
          .execute()
      ).length;
      return erased;
    });
  }

  // Keys older than the longest dedupe TTL can no longer suppress anything.
  async pruneDedupe(cutoffIso: string): Promise<number> {
    const deleted = await this.db
      .deleteFrom("trigger_dedupe")
      .where("created_at", "<", cutoffIso)
      .returning("dedupe_key")
      .execute();
    return deleted.length;
  }

  async getPieceStoreValue(
    scope: string,
    scopeKey: string,
    key: string,
  ): Promise<unknown> {
    const row = await this.db
      .selectFrom("piece_store")
      .select("value")
      .where("scope", "=", scope)
      .where("scope_key", "=", scopeKey)
      .where("key", "=", key)
      .executeTakeFirst();
    if (!row) return null;
    try {
      return JSON.parse(row.value);
    } catch {
      // A row we cannot parse is a row we cannot honour; the piece sees the
      // key as absent and the next write replaces it.
      return null;
    }
  }

  async setPieceStoreValue(
    scope: string,
    scopeKey: string,
    key: string,
    value: unknown,
  ): Promise<void> {
    assertPieceStoreEntry(key, value);
    const encoded = JSON.stringify(value);
    const nowIso = new Date().toISOString();
    // One upsert, not select-then-branch: concurrent writers can share a scope
    // (PROJECT scope_key is one row for every workflow) and would otherwise race.
    await this.db
      .insertInto("piece_store")
      .values({
        scope,
        scope_key: scopeKey,
        key,
        value: encoded,
        updated_at: nowIso,
      })
      .onConflict((oc) =>
        oc
          .columns(["scope", "scope_key", "key"])
          .doUpdateSet({ value: encoded, updated_at: nowIso }),
      )
      .execute();
  }

  async deletePieceStoreValue(
    scope: string,
    scopeKey: string,
    key: string,
  ): Promise<void> {
    await this.db
      .deleteFrom("piece_store")
      .where("scope", "=", scope)
      .where("scope_key", "=", scopeKey)
      .where("key", "=", key)
      .execute();
  }

  // Every key one scope holds; for inspection and for tearing a workflow down.
  async listPieceStore(
    scope: string,
    scopeKey: string,
  ): Promise<Record<string, unknown>> {
    const rows = await this.db
      .selectFrom("piece_store")
      .selectAll()
      .where("scope", "=", scope)
      .where("scope_key", "=", scopeKey)
      .execute();
    const out: Record<string, unknown> = {};
    for (const row of rows) {
      try {
        out[row.key] = JSON.parse(row.value);
      } catch {
        // Same reasoning as the single-key read above.
      }
    }
    return out;
  }

  async deletePieceStore(scope: string, scopeKey: string): Promise<void> {
    await this.db
      .deleteFrom("piece_store")
      .where("scope", "=", scope)
      .where("scope_key", "=", scopeKey)
      .execute();
  }
}
