// `policy.concurrency` and `policy.onFailure`, enforced in the service: both
// were document-model fields nothing read (backlog item 4, W3.3).
import type { OperationWithContext, DocumentOf } from "document-model";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { Documents } from "../../test/helpers/documents.js";
import { testRuntime } from "../../test/helpers/runtime.js";
import { memoryWebhooks } from "../../test/helpers/webhooks.js";
import { ParkState } from "./park-state.js";
import { packagePieces } from "./piece-registry.js";
import { PARKED_TRIGGER_STATUS } from "./policy.js";
import type { WorkflowRunGate } from "./run-gate.js";
import type { PersistedRunResult, WorkflowRuntimeService } from "./service.js";
import { WorkflowRunStore } from "./store.js";
import { CORE_PIECE_NAME, CORE_PIECE_VERSION } from "../pieces/index.js";
import { REACTOR_PIECE } from "./reactor-piece.js";
import { runnableDefinition } from "./runnable.js";
import { Workflow } from "@powerhousedao/workflow/document-models/workflow";

type WorkflowDocument = DocumentOf<typeof Workflow>;

const PIECE = "@acme/piece-policy";
const CTX = { headers: {}, db: {}, user: { address: "0xabc" } } as never;

// `slow` records when it entered and left, so a suite can see whether two runs
// of one workflow overlapped. `boom` always fails.
const FIXTURE = `
const marks = [];
export const policy = {
  displayName: "Policy",
  actions: {
    slow: {
      name: "slow",
      displayName: "Slow",
      props: { tag: { displayName: "Tag", type: "SHORT_TEXT", required: false } },
      run: async (ctx) => {
        const tag = ctx.propsValue.tag ?? "";
        marks.push("in:" + tag);
        await new Promise((resolve) => setTimeout(resolve, 150));
        marks.push("out:" + tag);
        return { marks: [...marks] };
      },
    },
    crawl: {
      name: "crawl",
      displayName: "Crawl",
      props: {},
      run: async () => {
        await new Promise((resolve) => setTimeout(resolve, 1500));
        return { crawled: true };
      },
    },
    boom: {
      name: "boom",
      displayName: "Boom",
      props: {},
      run: async () => { throw new Error("always fails"); },
    },
  },
  triggers: {},
};
`;

let dir = "";
let documents: Documents;
let service: WorkflowRuntimeService;

interface WorkflowOptions {
  action: "slow" | "boom";
  policy?: Record<string, unknown>;
}

function workflow(id: string, options: WorkflowOptions) {
  documents.apply(
    id,
    Workflow.actions.setTrigger({
      id: "t1",
      pieceName: "@powerhousedao/piece-core",
      pieceVersion: CORE_PIECE_VERSION,
      triggerName: "manual",
      config: {},
    }),
    Workflow.actions.addStep({
      id: "a",
      key: "only",
      name: "Only",
      pieceName: PIECE,
      pieceVersion: "1.0.0",
      actionName: options.action,
      config: options.action === "slow" ? { tag: id } : {},
    }),
    Workflow.actions.addEdge({ id: "e1", from: "t1", to: "a", port: "next" }),
    ...(options.policy
      ? [Workflow.actions.setPolicy(options.policy as never)]
      : []),
    Workflow.actions.publishWorkflow({
      publishedAt: "2026-01-01T00:00:00.000Z",
    }),
    Workflow.actions.setWorkflowStatus({ status: "ENABLED" }),
  );
}

// A workflow edit as the read model delivers it, so a suite can arm a trigger
// the way the reactor does rather than by writing the row itself.
let ordinal = 0;
function workflowOp(id: string, document: WorkflowDocument) {
  ordinal += 1;
  return {
    operation: {
      index: ordinal,
      timestampUtcMs: `${ordinal}`,
      action: { type: "EDIT", input: {} },
      resultingState: JSON.stringify(document.state.global),
    },
    context: {
      documentId: id,
      documentType: "powerhouse/workflow",
      scope: "global",
      branch: "main",
      ordinal,
    },
  } as unknown as OperationWithContext;
}

// The runs of `workflowId` a trigger starts during `during`, settled. A
// trigger's fire is not awaited by onOperations, so its promise is the only
// completion signal.
async function settledFirings(
  runtime: WorkflowRuntimeService,
  workflowId: string,
  during: () => Promise<void>,
): Promise<PersistedRunResult[]> {
  const fire = vi.spyOn(runtime, "fire");
  try {
    await during();
    return await Promise.all(
      fire.mock.results
        .filter((_, index) => fire.mock.calls[index]?.[0] === workflowId)
        .map((result) => result.value as Promise<PersistedRunResult>),
    );
  } finally {
    fire.mockRestore();
  }
}

beforeAll(async () => {
  dir = await mkdtemp(join(tmpdir(), "rw-policy-"));
  const entryPath = join(dir, "index.mjs");
  await writeFile(entryPath, FIXTURE);
  packagePieces.setPieces([{ name: PIECE, version: "1.0.0", entryPath }]);
  documents = new Documents();
  service = testRuntime({ reactorClient: documents.client() as never });
});

afterAll(async () => {
  service.shutdown();
  packagePieces.reset();
  await rm(dir, { recursive: true, force: true });
});

describe("policy.concurrency", () => {
  it("serialises two runs of one workflow under QUEUE", async () => {
    workflow("wf-queue", {
      action: "slow",
      policy: { concurrency: "QUEUE", onFailure: "IGNORE" },
    });

    const [first, second] = await Promise.all([
      service.fire("wf-queue", undefined, "manual", undefined, CTX),
      service.fire("wf-queue", undefined, "manual", undefined, CTX),
    ]);

    expect(first.status).toBe("SUCCEEDED");
    expect(second.status).toBe("SUCCEEDED");
    // The piece's module-level marks survive within a worker, but each run
    // gets its own child, so overlap is read from the runs' own timings.
    const runs = await service.runs({ workflowId: "wf-queue" }, CTX);
    const spans = runs
      .filter((run) => run.row.status === "SUCCEEDED")
      .map((run) => [
        Date.parse(run.row.started_at),
        Date.parse(run.row.ended_at ?? run.row.started_at),
      ]);
    expect(spans).toHaveLength(2);
    const [earlier, later] = spans.sort((a, b) => a[0] - b[0]);
    // The second run did not start until the first had finished.
    expect(later[0]).toBeGreaterThanOrEqual(earlier[1] - 5);
  });

  it("skips the second firing under SINGLETON and journals it CANCELLED", async () => {
    workflow("wf-singleton", {
      action: "slow",
      policy: { concurrency: "SINGLETON", onFailure: "IGNORE" },
    });

    const [first, second] = await Promise.all([
      service.fire("wf-singleton", undefined, "manual", undefined, CTX),
      service.fire("wf-singleton", undefined, "manual", undefined, CTX),
    ]);

    const statuses = [first.status, second.status].sort();
    expect(statuses).toEqual(["CANCELLED", "SUCCEEDED"]);
    const skipped = [first, second].find((run) => run.status === "CANCELLED")!;
    // Journaled, not dropped: a firing that vanished looks exactly like a
    // trigger that never fired.
    expect(skipped.runId).not.toBeNull();
    const rows = await service.runs({ workflowId: "wf-singleton" }, CTX);
    const row = rows.find((run) => run.row.id === skipped.runId)!.row;
    expect(row.status).toBe("CANCELLED");
    expect(row.error).toContain("SINGLETON");
  });

  it("runs both at once under PARALLEL", async () => {
    workflow("wf-parallel", {
      action: "slow",
      policy: { concurrency: "PARALLEL", onFailure: "IGNORE" },
    });

    await Promise.all([
      service.fire("wf-parallel", undefined, "manual", undefined, CTX),
      service.fire("wf-parallel", undefined, "manual", undefined, CTX),
    ]);

    const spans = (await service.runs({ workflowId: "wf-parallel" }, CTX))
      .filter((run) => run.row.status === "SUCCEEDED")
      .map((run) => [
        Date.parse(run.row.started_at),
        Date.parse(run.row.ended_at ?? run.row.started_at),
      ])
      .sort((a, b) => a[0] - b[0]);
    expect(spans).toHaveLength(2);
    // Overlapping: the later run started before the earlier one ended.
    expect(spans[1][0]).toBeLessThan(spans[0][1]);
  });

  // A backfill's for-every trigger moves its cursor on every poll. Polled while
  // its earlier slice still ran, it queued the next one, where it expired
  // past runTimeoutSeconds or was skipped by a park, the slice lost.
  it("holds a serialised workflow's poll while a firing holds its slot", async () => {
    workflow("wf-held", {
      action: "slow",
      policy: { concurrency: "QUEUE", onFailure: "IGNORE" },
    });
    workflow("wf-unheld", {
      action: "slow",
      policy: { concurrency: "PARALLEL", onFailure: "IGNORE" },
    });
    const held = (id: string) =>
      (service as unknown as { pollHeld(id: string): boolean }).pollHeld(id);
    // Nothing is held before a firing has read the workflow's policy
    expect(held("wf-held")).toBe(false);
    await service.fire("wf-held", undefined, "manual", undefined, CTX);
    await service.fire("wf-unheld", undefined, "manual", undefined, CTX);
    expect(held("wf-held")).toBe(false);

    const queued = service.fire("wf-held", undefined, "manual", undefined, CTX);
    const parallel = service.fire(
      "wf-unheld",
      undefined,
      "manual",
      undefined,
      CTX,
    );
    // Held from the moment the firing reaches the runtime, before the gate
    expect(held("wf-held")).toBe(true);
    expect(held("wf-unheld")).toBe(false);
    await Promise.all([queued, parallel]);
    expect(held("wf-held")).toBe(false);
  });

  // The deadline used to be computed AFTER admission, so queue time was free:
  // a firing could wait out a whole shift under a one-second timeout and then
  // run its side effect anyway, with its full budget intact.
  it("cancels a firing that waited past its runTimeoutSeconds", async () => {
    // `slow` sleeps 150ms, so a queued second firing waits at least that long
    // for its slot — a tenth of a second is gone before it is ever admitted.
    workflow("wf-queue-expired", {
      action: "slow",
      policy: {
        concurrency: "QUEUE",
        onFailure: "IGNORE",
        runTimeoutSeconds: 0.1,
      },
    });

    const fired = await Promise.all([
      service.fire("wf-queue-expired", undefined, "manual", undefined, CTX),
      service.fire("wf-queue-expired", undefined, "manual", undefined, CTX),
    ]);

    expect(fired.map((run) => run.status)).toContain("CANCELLED");
    const rows = await service.runs({ workflowId: "wf-queue-expired" }, CTX);
    // The firing that waited the first one out had nothing left to run in, so
    // it is journaled CANCELLED naming the wait rather than running late.
    const waited = rows.find((run) =>
      run.row.error?.includes("waited past its runTimeoutSeconds"),
    );
    expect(waited).toBeDefined();
    expect(waited!.row.status).toBe("CANCELLED");
    // Not a step of it executed: a side effect fired long after the timeout
    // that was supposed to bound it is the thing being prevented.
    expect(
      await (await service.store())!.getSteps(waited!.row.id),
    ).toHaveLength(0);
  }, 60_000);

  it("journals the manual fire that queued, however close the fires land", async () => {
    workflow("wf-queue-journal", {
      action: "slow",
      policy: { concurrency: "QUEUE", onFailure: "IGNORE" },
    });
    const enqueueRun = vi.spyOn(WorkflowRunStore.prototype, "enqueueRun");

    const fired = await Promise.all([
      service.fire("wf-queue-journal", undefined, "manual", undefined, CTX),
      service.fire("wf-queue-journal", undefined, "manual", undefined, CTX),
    ]);
    const calls = enqueueRun.mock.calls.length;
    enqueueRun.mockRestore();

    expect(fired.map((run) => run.status)).toEqual(["SUCCEEDED", "SUCCEEDED"]);
    // One waited for the other's slot: it, and only it, was journaled first.
    expect(calls).toBe(1);
  }, 60_000);

  it("gives the slot back when journaling a queued fire fails", async () => {
    workflow("wf-queue-journal-fails", {
      action: "slow",
      policy: { concurrency: "QUEUE", onFailure: "IGNORE" },
    });
    const gate = (service as unknown as { runGate: WorkflowRunGate }).runGate;
    const enqueueRun = vi
      .spyOn(WorkflowRunStore.prototype, "enqueueRun")
      .mockRejectedValueOnce(new Error("the journal is gone"));

    const fired = await Promise.allSettled([
      service.fire(
        "wf-queue-journal-fails",
        undefined,
        "manual",
        undefined,
        CTX,
      ),
      service.fire(
        "wf-queue-journal-fails",
        undefined,
        "manual",
        undefined,
        CTX,
      ),
    ]);
    enqueueRun.mockRestore();

    expect(fired.map((outcome) => outcome.status).sort()).toEqual([
      "fulfilled",
      "rejected",
    ]);
    expect(gate.active("wf-queue-journal-fails")).toBe(0);
  }, 60_000);

  // A throw between admit() and the try whose finally releases would leak the
  // slot for the life of the process: SINGLETON would refuse every later
  // firing of this workflow, and nothing would ever free it.
  it("releases the slot when the run journal throws on the way in", async () => {
    workflow("wf-gate-leak", {
      action: "slow",
      policy: { concurrency: "SINGLETON", onFailure: "IGNORE" },
    });
    const gate = (service as unknown as { runGate: WorkflowRunGate }).runGate;
    const startRun = vi
      .spyOn(WorkflowRunStore.prototype, "startRun")
      .mockRejectedValueOnce(new Error("the journal is gone"));

    await expect(
      service.fire("wf-gate-leak", undefined, "manual", undefined, CTX),
    ).rejects.toThrow("the journal is gone");
    startRun.mockRestore();

    expect(gate.active("wf-gate-leak")).toBe(0);
    // And the workflow is not wedged: the next firing runs instead of being
    // refused by a slot the failed one never gave back.
    const next = await service.fire(
      "wf-gate-leak",
      undefined,
      "manual",
      undefined,
      CTX,
    );
    expect(next.status).toBe("SUCCEEDED");
  });
});

describe("policy.onFailure", () => {
  it("parks the trigger on PARK, so the schedule stops refiring", async () => {
    workflow("wf-park", { action: "boom", policy: { onFailure: "PARK" } });
    const store = await service.store();
    await store!.upsertTriggerState({
      workflow_id: "wf-park",
      piece_name: "@powerhousedao/piece-core",
      trigger_name: "schedule",
      config_hash: "h",
      status: "ENABLED",
      store_state: "{}",
      interval_ms: 1000,
      next_poll_at: "2020-01-01T00:00:00.000Z",
      last_poll_at: null,
      last_error: null,
      consecutive_failures: 0,
      lease_owner: null,
      lease_expires_at: null,
      updated_at: new Date().toISOString(),
    });

    const run = await service.fire("wf-park", undefined, "schedule");

    expect(run.status).toBe("FAILED");
    const row = await store!.getTriggerState("wf-park");
    expect(row?.status).toBe(PARKED_TRIGGER_STATUS);
    expect(row?.last_error).toContain("onFailure = PARK");
    // The supervisor's due query only returns ENABLED rows, so a parked
    // trigger is not due however overdue its next_poll_at is.
    const due = await store!.listDueTriggerStates(new Date().toISOString());
    expect(due.map((entry) => entry.workflow_id)).not.toContain("wf-park");
  });

  // Park is a runtime override of the document's enabled-ness: the document
  // still says ENABLED, so re-arming from it — which is what every restart
  // does — must not resurrect the trigger PARK took out of service.
  it("keeps a parked trigger parked across a restart", async () => {
    const schedule = { mode: "cron", cron: "0 * * * *" };
    const document = documents.apply(
      "wf-park-restart",
      Workflow.actions.setTrigger({
        id: "t1",
        pieceName: CORE_PIECE_NAME,
        pieceVersion: CORE_PIECE_VERSION,
        triggerName: "schedule",
        config: schedule,
      }),
      Workflow.actions.addStep({
        id: "a",
        key: "only",
        name: "Only",
        pieceName: PIECE,
        pieceVersion: "1.0.0",
        actionName: "boom",
        config: {},
      }),
      Workflow.actions.addEdge({ id: "e1", from: "t1", to: "a", port: "next" }),
      Workflow.actions.setPolicy({ onFailure: "PARK" } as never),
      Workflow.actions.publishWorkflow({
        publishedAt: "2026-01-01T00:00:00.000Z",
      }),
      Workflow.actions.setWorkflowStatus({ status: "ENABLED" }),
    );
    await service.onOperations([workflowOp("wf-park-restart", document)]);
    const store = (await service.store())!;
    await vi.waitFor(async () =>
      expect((await store.getTriggerState("wf-park-restart"))?.status).toBe(
        "ENABLED",
      ),
    );

    // A terminal failure under PARK takes it out of the ENABLED set.
    const run = await service.fire("wf-park-restart", undefined, "schedule");
    expect(run.status).toBe("FAILED");
    const parked = await store.getTriggerState("wf-park-restart");
    expect(parked?.status).toBe(PARKED_TRIGGER_STATUS);

    // The restart: a new runtime over the same journal, re-arming the very
    // same ENABLED document. Nothing in memory remembers the park.
    const rebooted = testRuntime({
      reactorClient: documents.client() as never,
    });
    const upsert = vi.spyOn(rebooted.supervisor(), "upsert");
    await rebooted.onOperations([workflowOp("wf-park-restart", document)]);
    await vi.waitFor(() => expect(upsert).toHaveBeenCalled());
    // The arming the service does not await, awaited: the park either holds
    // through a completed re-arm or it does not hold at all.
    await Promise.all(
      upsert.mock.results.map((result) => result.value as Promise<void>),
    );

    const after = await (await rebooted.store())!.getTriggerState(
      "wf-park-restart",
    );
    expect(after?.status).toBe(PARKED_TRIGGER_STATUS);
    expect(after?.last_error).toContain("onFailure = PARK");
    // And it is still not due, so the schedule does not fire it.
    const due = await store.listDueTriggerStates(
      new Date(Date.now() + 86_400_000).toISOString(),
    );
    expect(due.map((entry) => entry.workflow_id)).not.toContain(
      "wf-park-restart",
    );

    // The way out: a re-publish that changes the trigger arms it again.
    const republished = documents.apply(
      "wf-park-restart",
      Workflow.actions.setTrigger({
        id: "t1",
        pieceName: CORE_PIECE_NAME,
        pieceVersion: CORE_PIECE_VERSION,
        triggerName: "schedule",
        config: { mode: "cron", cron: "0 0 * * *" },
      }),
      Workflow.actions.publishWorkflow({
        publishedAt: "2026-01-02T00:00:00.000Z",
      }),
    );
    await rebooted.onOperations([workflowOp("wf-park-restart", republished)]);
    await vi.waitFor(async () =>
      expect((await store.getTriggerState("wf-park-restart"))?.status).toBe(
        "ENABLED",
      ),
    );
  }, 60_000);

  it("leaves the trigger alone on IGNORE", async () => {
    workflow("wf-ignore", { action: "boom", policy: { onFailure: "IGNORE" } });
    const store = await service.store();
    await store!.upsertTriggerState({
      workflow_id: "wf-ignore",
      piece_name: "@powerhousedao/piece-core",
      trigger_name: "schedule",
      config_hash: "h",
      status: "ENABLED",
      store_state: "{}",
      interval_ms: 1000,
      next_poll_at: "2020-01-01T00:00:00.000Z",
      last_poll_at: null,
      last_error: null,
      consecutive_failures: 0,
      lease_owner: null,
      lease_expires_at: null,
      updated_at: new Date().toISOString(),
    });

    await service.fire("wf-ignore", undefined, "schedule");

    expect((await store!.getTriggerState("wf-ignore"))?.status).toBe("ENABLED");
  });

  it("leaves the trigger alone on NOTIFY, and says so", async () => {
    const logged: string[] = [];
    const notifying = testRuntime({
      reactorClient: documents.client() as never,
      logger: {
        info: () => undefined,
        warn: () => undefined,
        debug: () => undefined,
        verbose: () => undefined,
        error: (message: string) => logged.push(message),
        child: () => notifying as never,
      } as never,
    });
    workflow("wf-notify", { action: "boom", policy: { onFailure: "NOTIFY" } });
    const store = await notifying.store();
    await store!.upsertTriggerState({
      workflow_id: "wf-notify",
      piece_name: "@powerhousedao/piece-core",
      trigger_name: "schedule",
      config_hash: "h",
      status: "ENABLED",
      store_state: "{}",
      interval_ms: 1000,
      next_poll_at: null,
      last_poll_at: null,
      last_error: null,
      consecutive_failures: 0,
      lease_owner: null,
      lease_expires_at: null,
      updated_at: new Date().toISOString(),
    });

    await notifying.fire("wf-notify", undefined, "schedule");
    notifying.shutdown();

    expect((await store!.getTriggerState("wf-notify"))?.status).toBe("ENABLED");
    expect(logged.join("\n")).toContain("NOTIFY");
  });
});

function scheduleRow(workflowId: string) {
  return {
    workflow_id: workflowId,
    piece_name: "@powerhousedao/piece-core",
    trigger_name: "schedule",
    config_hash: "h",
    status: "ENABLED",
    store_state: "{}",
    interval_ms: 1000,
    next_poll_at: null,
    last_poll_at: null,
    last_error: null,
    consecutive_failures: 0,
    lease_owner: null,
    lease_expires_at: null,
    updated_at: new Date().toISOString(),
  };
}

// onFailure is about the trigger: an operator's own run failing says nothing
// about whether the trigger should keep firing.
describe("policy.onFailure on an operator's run", () => {
  it("does not park the trigger when a manual run fails", async () => {
    workflow("wf-park-manual", {
      action: "boom",
      policy: { onFailure: "PARK" },
    });
    const store = (await service.store())!;
    await store.upsertTriggerState(scheduleRow("wf-park-manual"));

    const run = await service.fire(
      "wf-park-manual",
      undefined,
      "manual",
      undefined,
      CTX,
    );

    expect(run.status).toBe("FAILED");
    expect((await store.getTriggerState("wf-park-manual"))?.status).toBe(
      "ENABLED",
    );
  });

  it("does not park the trigger when a rerun fails", async () => {
    workflow("wf-park-rerun", {
      action: "boom",
      policy: { onFailure: "IGNORE" },
    });
    const store = (await service.store())!;
    await store.upsertTriggerState(scheduleRow("wf-park-rerun"));
    const failed = await service.fire("wf-park-rerun", undefined, "schedule");
    expect(failed.status).toBe("FAILED");
    documents.apply(
      "wf-park-rerun",
      Workflow.actions.setPolicy({ onFailure: "PARK" } as never),
      Workflow.actions.publishWorkflow({
        publishedAt: "2026-01-02T00:00:00.000Z",
      }),
    );

    const rerun = await service.rerun(failed.runId!, CTX);

    expect(rerun.status).toBe("FAILED");
    expect((await store.getTriggerState("wf-park-rerun"))?.status).toBe(
      "ENABLED",
    );
  });
});

function noteOp(documentId: string): OperationWithContext {
  ordinal += 1;
  return {
    operation: {
      index: ordinal,
      timestampUtcMs: `${ordinal}`,
      action: { type: "SET_TITLE", input: { title: `t${ordinal}` } },
    },
    context: {
      documentId,
      documentType: "powerhouse/note",
      scope: "global",
      branch: "main",
      ordinal,
    },
  } as unknown as OperationWithContext;
}

function documentEventWorkflow(id: string) {
  return documents.apply(
    id,
    Workflow.actions.setTrigger({
      id: "t1",
      pieceName: REACTOR_PIECE,
      pieceVersion: "1.0.0",
      triggerName: "document-event",
      config: { documentType: "powerhouse/note", actionType: "SET_TITLE" },
    }),
    Workflow.actions.addStep({
      id: "a",
      key: "only",
      name: "Only",
      pieceName: PIECE,
      pieceVersion: "1.0.0",
      actionName: "boom",
      config: {},
    }),
    Workflow.actions.addEdge({ id: "e1", from: "t1", to: "a", port: "next" }),
    Workflow.actions.setPolicy({ onFailure: "PARK" } as never),
    Workflow.actions.publishWorkflow({
      publishedAt: "2026-01-01T00:00:00.000Z",
    }),
    Workflow.actions.setWorkflowStatus({ status: "ENABLED" }),
  );
}

// PARK used to write only trigger_state, which a document-event trigger never
// reads, so the workflow kept firing while the log said it would not.
describe("PARK on a trigger the supervisor does not drive", () => {
  it("stops a document-event workflow firing", async () => {
    const id = "wf-park-event";
    await service.onOperations([workflowOp(id, documentEventWorkflow(id))]);
    const store = (await service.store())!;

    const fired = await settledFirings(service, id, () =>
      service.onOperations([noteOp("note-1")]),
    );
    expect(fired.map((run) => run.status)).toEqual(["FAILED"]);
    expect((await store.listRuns(id)).map((run) => run.status)).toEqual([
      "FAILED",
    ]);
    expect(await store.getWorkflowPark(id)).toBeDefined();

    expect(
      await settledFirings(service, id, () =>
        service.onOperations([noteOp("note-2")]),
      ),
    ).toEqual([]);
    expect(await store.listRuns(id)).toHaveLength(1);
  });
});

// The SDL and the log both say a park lasts until the workflow is re-published
// or re-enabled; a re-publish that left the trigger as it was used not to count.
describe("a re-publish of a PARKED workflow", () => {
  it("arms its schedule again with the trigger unchanged", async () => {
    const id = "wf-park-republish";
    const document = documents.apply(
      id,
      Workflow.actions.setTrigger({
        id: "t1",
        pieceName: CORE_PIECE_NAME,
        pieceVersion: CORE_PIECE_VERSION,
        triggerName: "schedule",
        config: { mode: "cron", cron: "0 * * * *" },
      }),
      Workflow.actions.addStep({
        id: "a",
        key: "only",
        name: "Only",
        pieceName: PIECE,
        pieceVersion: "1.0.0",
        actionName: "boom",
        config: {},
      }),
      Workflow.actions.addEdge({ id: "e1", from: "t1", to: "a", port: "next" }),
      Workflow.actions.setPolicy({ onFailure: "PARK" } as never),
      Workflow.actions.publishWorkflow({
        publishedAt: "2026-01-01T00:00:00.000Z",
      }),
      Workflow.actions.setWorkflowStatus({ status: "ENABLED" }),
    );
    await service.onOperations([workflowOp(id, document)]);
    const store = (await service.store())!;
    await vi.waitFor(async () =>
      expect((await store.getTriggerState(id))?.status).toBe("ENABLED"),
    );
    expect((await service.fire(id, undefined, "schedule")).status).toBe(
      "FAILED",
    );
    expect((await store.getTriggerState(id))?.status).toBe(
      PARKED_TRIGGER_STATUS,
    );

    const republished = documents.apply(
      id,
      Workflow.actions.setPolicy({
        onFailure: "PARK",
        runTimeoutSeconds: 600,
      } as never),
      Workflow.actions.publishWorkflow({
        publishedAt: "2026-01-02T00:00:00.000Z",
      }),
    );
    await service.onOperations([workflowOp(id, republished)]);

    await vi.waitFor(async () =>
      expect((await store.getTriggerState(id))?.status).toBe("ENABLED"),
    );
    expect((await service.fire(id, undefined, "schedule")).status).toBe(
      "FAILED",
    );
  }, 60_000);

  it("lets a document-event workflow fire again", async () => {
    const id = "wf-park-event-republish";
    await service.onOperations([workflowOp(id, documentEventWorkflow(id))]);
    const store = (await service.store())!;
    const fired = await settledFirings(service, id, () =>
      service.onOperations([noteOp("note-r1")]),
    );
    expect(fired.map((run) => run.status)).toEqual(["FAILED"]);
    expect(await store.getWorkflowPark(id)).toBeDefined();

    const republished = documents.apply(
      id,
      Workflow.actions.setPolicy({
        onFailure: "PARK",
        runTimeoutSeconds: 600,
      } as never),
      Workflow.actions.publishWorkflow({
        publishedAt: "2026-01-02T00:00:00.000Z",
      }),
    );
    await service.onOperations([workflowOp(id, republished)]);
    const refired = await settledFirings(service, id, () =>
      service.onOperations([noteOp("note-r2")]),
    );

    expect(refired.map((run) => run.status)).toEqual(["FAILED"]);
    expect(await store.listRuns(id)).toHaveLength(2);
  }, 60_000);
});

// A QUEUE waiter used to run against the document it read before it queued,
// so a workflow disabled or parked meanwhile still ran its side effect.
describe("a firing that waited for its slot", () => {
  const gate = () =>
    (service as unknown as { runGate: WorkflowRunGate }).runGate;

  it("does not run once the workflow is disabled", async () => {
    const id = "wf-queue-disabled";
    workflow(id, {
      action: "slow",
      policy: { concurrency: "QUEUE", onFailure: "IGNORE" },
    });

    const first = service.fire(id, undefined, "schedule");
    const second = service.fire(id, undefined, "schedule");
    await vi.waitFor(() => expect(gate().waiting(id)).toBe(1));
    const disabled = documents.apply(
      id,
      Workflow.actions.setWorkflowStatus({ status: "DISABLED" }),
    );
    await service.onOperations([workflowOp(id, disabled)]);

    expect((await first).status).toBe("SUCCEEDED");
    const queued = await second;
    expect(queued.status).toBe("CANCELLED");
    const store = (await service.store())!;
    expect(await store.getSteps(queued.runId!)).toHaveLength(0);
    expect((await store.getRun(queued.runId!))?.error).toContain("DISABLED");
  }, 60_000);

  it("does not run once the run ahead of it parked the workflow", async () => {
    const id = "wf-queue-parked";
    workflow(id, {
      action: "boom",
      policy: { concurrency: "QUEUE", onFailure: "PARK" },
    });
    // Holds the first run in its slot until the second is queued behind it.
    let releaseFirst!: () => void;
    const held = new Promise<void>((resolve) => (releaseFirst = resolve));
    const realAdmit = gate().admit.bind(gate());
    let admitted = 0;
    const admit = vi
      .spyOn(gate(), "admit")
      .mockImplementation(async (...args) => {
        const admission = await realAdmit(...args);
        admitted += 1;
        if (admitted === 1) await held;
        return admission;
      });

    const first = service.fire(id, undefined, "schedule");
    const second = service.fire(id, undefined, "schedule");
    await vi.waitFor(() => expect(gate().waiting(id)).toBe(1));
    releaseFirst();

    expect((await first).status).toBe("FAILED");
    const queued = await second;
    admit.mockRestore();
    expect(queued.status).toBe("CANCELLED");
    const store = (await service.store())!;
    expect(await store.getSteps(queued.runId!)).toHaveLength(0);
    expect((await store.getRun(queued.runId!))?.error).toContain("PARKED");
  }, 60_000);
});

function scheduleWorkflow(id: string) {
  return documents.apply(
    id,
    Workflow.actions.setTrigger({
      id: "t1",
      pieceName: CORE_PIECE_NAME,
      pieceVersion: CORE_PIECE_VERSION,
      triggerName: "schedule",
      config: { mode: "cron", cron: "0 * * * *" },
    }),
    Workflow.actions.addStep({
      id: "a",
      key: "only",
      name: "Only",
      pieceName: PIECE,
      pieceVersion: "1.0.0",
      actionName: "boom",
      config: {},
    }),
    Workflow.actions.addEdge({ id: "e1", from: "t1", to: "a", port: "next" }),
    Workflow.actions.setPolicy({ onFailure: "PARK" } as never),
    Workflow.actions.publishWorkflow({
      publishedAt: "2026-01-01T00:00:00.000Z",
    }),
    Workflow.actions.setWorkflowStatus({ status: "ENABLED" }),
  );
}

// Runs `during` just before the run's journal closes, i.e. while it is in flight.
function whileClosing(during: () => Promise<void>) {
  const spy = vi.spyOn(WorkflowRunStore.prototype, "finishRun");
  spy.mockImplementationOnce(async function (this: WorkflowRunStore, ...args) {
    await during();
    spy.mockRestore();
    return this.finishRun(...args);
  });
  return spy;
}

// A failure that finishes after the workflow changed must not park the change.
describe("a failed run that outlived its workflow version", () => {
  it("does not park a workflow disabled while it ran", async () => {
    const id = "wf-park-disabled-midrun";
    await service.onOperations([workflowOp(id, scheduleWorkflow(id))]);
    const store = (await service.store())!;
    await vi.waitFor(async () =>
      expect((await store.getTriggerState(id))?.status).toBe("ENABLED"),
    );
    const finish = whileClosing(async () => {
      const disabled = documents.apply(
        id,
        Workflow.actions.setWorkflowStatus({ status: "DISABLED" }),
      );
      await service.onOperations([workflowOp(id, disabled)]);
      await vi.waitFor(async () =>
        expect((await store.getTriggerState(id))?.status).toBe("DISABLED"),
      );
    });

    expect((await service.fire(id, undefined, "schedule")).status).toBe(
      "FAILED",
    );
    finish.mockRestore();

    expect(await store.getWorkflowPark(id)).toBeUndefined();
    const enabled = documents.apply(
      id,
      Workflow.actions.setWorkflowStatus({ status: "ENABLED" }),
    );
    await service.onOperations([workflowOp(id, enabled)]);
    await vi.waitFor(async () =>
      expect((await store.getTriggerState(id))?.status).toBe("ENABLED"),
    );
  }, 60_000);

  it("does not park the version published while it ran", async () => {
    const id = "wf-park-republished-midrun";
    await service.onOperations([workflowOp(id, scheduleWorkflow(id))]);
    const store = (await service.store())!;
    await vi.waitFor(async () =>
      expect((await store.getTriggerState(id))?.status).toBe("ENABLED"),
    );
    const finish = whileClosing(async () => {
      const republished = documents.apply(
        id,
        Workflow.actions.setPolicy({
          onFailure: "PARK",
          runTimeoutSeconds: 600,
        } as never),
        Workflow.actions.publishWorkflow({
          publishedAt: "2026-01-02T00:00:00.000Z",
        }),
      );
      await service.onOperations([workflowOp(id, republished)]);
    });

    expect((await service.fire(id, undefined, "schedule")).status).toBe(
      "FAILED",
    );
    finish.mockRestore();

    expect(await store.getWorkflowPark(id)).toBeUndefined();
    expect((await store.getTriggerState(id))?.status).toBe("ENABLED");
  }, 60_000);
});

// A disable this process never saw live still has to clear what the park left.
describe("a PARKED workflow disabled while the reactor was down", () => {
  it("arms again when re-enabled after the restart", async () => {
    const id = "wf-park-disabled-down";
    await service.onOperations([workflowOp(id, scheduleWorkflow(id))]);
    const store = (await service.store())!;
    await vi.waitFor(async () =>
      expect((await store.getTriggerState(id))?.status).toBe("ENABLED"),
    );
    expect((await service.fire(id, undefined, "schedule")).status).toBe(
      "FAILED",
    );
    expect((await store.getTriggerState(id))?.status).toBe(
      PARKED_TRIGGER_STATUS,
    );

    const disabled = documents.apply(
      id,
      Workflow.actions.setWorkflowStatus({ status: "DISABLED" }),
    );
    const rebooted = testRuntime({
      reactorClient: documents.client() as never,
    });
    await rebooted.onOperations([workflowOp(id, disabled)]);
    const enabled = documents.apply(
      id,
      Workflow.actions.setWorkflowStatus({ status: "ENABLED" }),
    );
    await rebooted.onOperations([workflowOp(id, enabled)]);

    const after = (await rebooted.store())!;
    await vi.waitFor(async () =>
      expect((await after.getTriggerState(id))?.status).toBe("ENABLED"),
    );
    rebooted.shutdown();
  }, 60_000);
});

describe("an adopted run whose park check throws", () => {
  it("is closed out rather than left PENDING", async () => {
    const id = "wf-park-check-throws";
    workflow(id, { action: "slow", policy: { onFailure: "IGNORE" } });
    // Fresh, so its first park read loads the parks from the store.
    const runtime = testRuntime({ reactorClient: documents.client() as never });
    try {
      const store = (await runtime.store())!;
      const runId = await store.enqueueRun({
        workflowId: id,
        triggerKind: "schedule",
      });
      const read = vi
        .spyOn(WorkflowRunStore.prototype, "listWorkflowParks")
        .mockRejectedValueOnce(new Error("the journal is gone"));

      await expect(
        runtime.fire(id, undefined, "schedule", undefined, undefined, runId),
      ).rejects.toThrow("the journal is gone");
      read.mockRestore();

      const run = await store.getRun(runId);
      expect(run?.status).toBe("FAILED");
      expect(run?.error).toContain("the journal is gone");
    } finally {
      runtime.shutdown();
    }
  });
});

// A deadline that cut a run short after side-effecting steps leaves work to
// resume; re-firing it would repeat those steps. A refused firing never ran.
describe("rerunning a CANCELLED run", () => {
  it("resumes a run its deadline cancelled", async () => {
    const id = "wf-deadline-rerun";
    documents.apply(
      id,
      Workflow.actions.setTrigger({
        id: "t1",
        pieceName: "@powerhousedao/piece-core",
        pieceVersion: CORE_PIECE_VERSION,
        triggerName: "manual",
        config: {},
      }),
      Workflow.actions.addStep({
        id: "a",
        key: "first",
        name: "First",
        pieceName: PIECE,
        pieceVersion: "1.0.0",
        actionName: "crawl",
        config: {},
      }),
      Workflow.actions.addStep({
        id: "b",
        key: "second",
        name: "Second",
        pieceName: PIECE,
        pieceVersion: "1.0.0",
        actionName: "slow",
        config: { tag: "second" },
      }),
      Workflow.actions.addEdge({ id: "e1", from: "t1", to: "a", port: "next" }),
      Workflow.actions.addEdge({ id: "e2", from: "a", to: "b", port: "next" }),
      Workflow.actions.setPolicy({
        concurrency: "PARALLEL",
        onFailure: "IGNORE",
        runTimeoutSeconds: 1,
      } as never),
      Workflow.actions.publishWorkflow({
        publishedAt: "2026-01-01T00:00:00.000Z",
      }),
      Workflow.actions.setWorkflowStatus({ status: "ENABLED" }),
    );
    const cancelled = await service.fire(
      id,
      undefined,
      "manual",
      undefined,
      CTX,
    );
    expect(cancelled.status).toBe("CANCELLED");
    expect(cancelled.steps.map((step) => step.status)).toEqual([
      "SUCCEEDED",
      "SKIPPED",
    ]);

    const rerun = await service.rerun(cancelled.runId!, CTX);

    expect(rerun.steps[0].status).toBe("REPLAYED");
    expect(rerun.steps[1].status).toBe("SUCCEEDED");
  }, 60_000);

  it("refuses a firing that was refused rather than run", async () => {
    const id = "wf-refused-rerun";
    workflow(id, {
      action: "slow",
      policy: { concurrency: "SINGLETON", onFailure: "IGNORE" },
    });
    const fired = await Promise.all([
      service.fire(id, undefined, "manual", undefined, CTX),
      service.fire(id, undefined, "manual", undefined, CTX),
    ]);
    const refused = fired.find((run) => run.status === "CANCELLED")!;

    await expect(service.rerun(refused.runId!, CTX)).rejects.toThrow(
      "can be rerun",
    );
  }, 60_000);
});

// A registration for the next version can land while the park is being
// written; its enable must arm the new version, and the undo of the stale
// park must not leave the old trigger armed.
describe("an enable that bailed on a park that was then undone", () => {
  it("arms the version published meanwhile", async () => {
    const id = "wf-park-bailed-enable";
    await service.onOperations([workflowOp(id, scheduleWorkflow(id))]);
    const store = (await service.store())!;
    await vi.waitFor(async () =>
      expect((await store.getTriggerState(id))?.status).toBe("ENABLED"),
    );
    const oldHash = (await store.getTriggerState(id))?.config_hash;
    const upsert = vi.spyOn(service.supervisor(), "upsert");
    const park = vi.spyOn(WorkflowRunStore.prototype, "parkWorkflow");
    park.mockImplementationOnce(async function (
      this: WorkflowRunStore,
      ...args
    ) {
      const republished = documents.apply(
        id,
        Workflow.actions.setTrigger({
          id: "t1",
          pieceName: CORE_PIECE_NAME,
          pieceVersion: CORE_PIECE_VERSION,
          triggerName: "schedule",
          config: { mode: "cron", cron: "0 0 * * *" },
        }),
        Workflow.actions.publishWorkflow({
          publishedAt: "2026-01-02T00:00:00.000Z",
        }),
      );
      await service.onOperations([workflowOp(id, republished)]);
      park.mockRestore();
      return this.parkWorkflow(...args);
    });

    expect((await service.fire(id, undefined, "schedule")).status).toBe(
      "FAILED",
    );
    park.mockRestore();

    expect(await store.getWorkflowPark(id)).toBeUndefined();
    await vi.waitFor(async () => {
      const row = await store.getTriggerState(id);
      expect(row?.status).toBe("ENABLED");
      expect(row?.config_hash).not.toBe(oldHash);
    });
    // Armed by its own registration only: undoing the stale park registers
    // nothing again, so no second enable runs as a republish.
    expect(upsert).toHaveBeenCalledTimes(1);
    upsert.mockRestore();
  }, 60_000);
});

// Registrations of one workflow apply in the order their operations arrive:
// a slow registration of an ENABLED snapshot must not re-arm a workflow a
// later operation has already disabled.
describe("registrations of one workflow", () => {
  it("apply in order, so a stale snapshot cannot re-arm", async () => {
    const id = "wf-registration-order";
    const enabled = scheduleWorkflow(id);
    const disabled = documents.apply(
      id,
      Workflow.actions.setWorkflowStatus({ status: "DISABLED" }),
    );
    const read = vi.spyOn(ParkState.prototype, "get");
    read.mockImplementationOnce(async function (this: ParkState, ...args) {
      await new Promise((resolve) => setTimeout(resolve, 300));
      read.mockRestore();
      return this.get(...args);
    });

    await Promise.all([
      service.onOperations([workflowOp(id, enabled)]),
      service.onOperations([workflowOp(id, disabled)]),
    ]);
    read.mockRestore();

    const store = (await service.store())!;
    await vi.waitFor(async () =>
      expect((await store.getTriggerState(id))?.status).toBe("DISABLED"),
    );
  }, 60_000);
});

// The supervisor's lane can be held for a minute by one onEnable; operation
// ingestion and boot seeding must not queue behind it to release a park.
describe("a park released while the trigger lane is busy", () => {
  // Holds the workflow's own lane: lanes are per workflow.
  function blockLane(
    runtime: WorkflowRuntimeService,
    workflowId: string,
  ): () => void {
    let open!: () => void;
    const gate = new Promise<void>((resolve) => {
      open = resolve;
    });
    void (
      runtime.supervisor() as unknown as {
        enqueue(id: string, task: () => Promise<void>): Promise<void>;
      }
    ).enqueue(workflowId, () => gate);
    return open;
  }

  async function settlesWithin(
    promise: Promise<unknown>,
    ms: number,
  ): Promise<boolean> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const late = new Promise<false>((resolve) => {
      timer = setTimeout(() => resolve(false), ms);
    });
    try {
      return await Promise.race([promise.then(() => true), late]);
    } finally {
      clearTimeout(timer);
    }
  }

  function deleteOp(workflowId: string): OperationWithContext {
    ordinal += 1;
    return {
      operation: {
        index: ordinal,
        timestampUtcMs: `${ordinal}`,
        action: { type: "DELETE_DOCUMENT", input: { documentId: workflowId } },
      },
      context: {
        documentId: workflowId,
        documentType: "powerhouse/workflow",
        scope: "document",
        branch: "main",
        ordinal,
      },
    } as unknown as OperationWithContext;
  }

  async function parkedEventWorkflow(id: string, note: string) {
    await service.onOperations([workflowOp(id, documentEventWorkflow(id))]);
    const store = (await service.store())!;
    const fired = await settledFirings(service, id, () =>
      service.onOperations([noteOp(note)]),
    );
    expect(fired.map((run) => run.status)).toEqual(["FAILED"]);
    expect(await store.getWorkflowPark(id)).toBeDefined();
    return store;
  }

  it("does not hold up a disable and re-enable, which then fires", async () => {
    const id = "wf-park-busy-toggle";
    const store = await parkedEventWorkflow(id, "note-busy-1");
    const open = blockLane(service, id);
    try {
      const disabled = documents.apply(
        id,
        Workflow.actions.setWorkflowStatus({ status: "DISABLED" }),
      );
      expect(
        await settlesWithin(
          service.onOperations([workflowOp(id, disabled)]),
          1000,
        ),
      ).toBe(true);
      const enabled = documents.apply(
        id,
        Workflow.actions.setWorkflowStatus({ status: "ENABLED" }),
      );
      expect(
        await settlesWithin(
          service.onOperations([workflowOp(id, enabled)]),
          1000,
        ),
      ).toBe(true);
    } finally {
      open();
    }
    await vi.waitFor(async () =>
      expect(await store.getWorkflowPark(id)).toBeUndefined(),
    );

    const refired = await settledFirings(service, id, () =>
      service.onOperations([noteOp("note-busy-2")]),
    );
    expect(refired.map((run) => run.status)).toEqual(["FAILED"]);
    expect(await store.listRuns(id)).toHaveLength(2);
  }, 60_000);

  it("does not hold up seeding a disabled workflow", async () => {
    const id = "wf-park-busy-seed";
    const store = await parkedEventWorkflow(id, "note-busy-seed");
    const disabled = documents.apply(
      id,
      Workflow.actions.setWorkflowStatus({ status: "DISABLED" }),
    );
    const rebooted = testRuntime({
      reactorClient: {
        ...documents.client(),
        find: () => Promise.resolve({ results: [structuredClone(disabled)] }),
      } as never,
    });
    const open = blockLane(rebooted, id);
    try {
      expect(await settlesWithin(rebooted.seedFailure(), 2000)).toBe(true);
    } finally {
      open();
    }
    await vi.waitFor(async () =>
      expect(await store.getWorkflowPark(id)).toBeUndefined(),
    );
    rebooted.shutdown();
  }, 60_000);

  // Readers off the lane see each park, lift and unpark as it is queued.
  it("reads a park as queued, before the lane writes it", async () => {
    const id = "wf-park-busy-queued";
    workflow(id, { action: "slow", policy: { onFailure: "IGNORE" } });
    const { version } = runnableDefinition(documents.apply(id).state.global);
    const store = (await service.store())!;
    const open = blockLane(service, id);
    let parking: Promise<boolean> | undefined;
    try {
      parking = service.supervisor().park(id, version, "parked for the test");
      const refused = await service.fire(id, undefined, "schedule");
      expect(refused.status).toBe("CANCELLED");
      expect((await store.getRun(refused.runId!))?.error).toContain("PARKED");
      expect(await store.getWorkflowPark(id)).toBeUndefined();

      const republished = documents.apply(
        id,
        Workflow.actions.setPolicy({
          onFailure: "IGNORE",
          runTimeoutSeconds: 600,
        } as never),
        Workflow.actions.publishWorkflow({
          publishedAt: "2026-01-02T00:00:00.000Z",
        }),
      );
      expect(
        await settlesWithin(
          service.onOperations([workflowOp(id, republished)]),
          1000,
        ),
      ).toBe(true);
      expect((await service.fire(id, undefined, "schedule")).status).toBe(
        "SUCCEEDED",
      );
    } finally {
      open();
    }
    expect(await parking).toBe(false);
    await vi.waitFor(async () =>
      expect(await store.getWorkflowPark(id)).toBeUndefined(),
    );
  }, 60_000);

  it("does not hold up the deletion of a parked workflow", async () => {
    const id = "wf-park-busy-delete";
    const store = await parkedEventWorkflow(id, "note-busy-delete");
    const open = blockLane(service, id);
    try {
      expect(
        await settlesWithin(service.onOperations([deleteOp(id)]), 1000),
      ).toBe(true);
    } finally {
      open();
    }
    await vi.waitFor(async () =>
      expect(await store.getWorkflowPark(id)).toBeUndefined(),
    );
  }, 60_000);
});

// The webhook token of a deleted workflow goes whatever became of its park.
describe("a deleted workflow whose park cannot be cleared", () => {
  it("still has its webhook token revoked", async () => {
    const id = "wf-park-delete-revoke";
    const hooks = memoryWebhooks();
    const runtime = testRuntime({
      reactorClient: documents.client() as never,
      webhooks: hooks.scope,
    });
    try {
      const endpoints = await hooks.scope.register(undefined as never);
      await endpoints.endpointFor(id);
      await runtime.supervisor().park(id, 1, "parked for the test");
      const clear = vi
        .spyOn(WorkflowRunStore.prototype, "clearWorkflowPark")
        .mockRejectedValueOnce(new Error("the journal is gone"));

      ordinal += 1;
      await runtime.onOperations([
        {
          operation: {
            index: ordinal,
            timestampUtcMs: `${ordinal}`,
            action: { type: "DELETE_DOCUMENT", input: { documentId: id } },
          },
          context: {
            documentId: id,
            documentType: "powerhouse/workflow",
            scope: "document",
            branch: "main",
            ordinal,
          },
        } as unknown as OperationWithContext,
      ]);

      await vi.waitFor(() => expect(clear).toHaveBeenCalled());
      await vi.waitFor(() => expect(hooks.rows.has(id)).toBe(false));
      clear.mockRestore();
    } finally {
      runtime.shutdown();
    }
  }, 60_000);
});
