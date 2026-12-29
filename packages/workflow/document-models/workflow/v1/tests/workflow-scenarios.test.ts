import { describe, expect, it } from "vitest";
import { Workflow } from "../../index.js";
import type { DocumentOf } from "document-model";

type WorkflowDocument = DocumentOf<typeof Workflow>;

const STEP_A = "step-aaaaaaaa";
const STEP_B = "step-bbbbbbbb";
const TRIGGER = "trigger-tttttt";

function buildGraph(): WorkflowDocument {
  let document = Workflow.utils.createDocument();
  document = Workflow.reducer(
    document,
    Workflow.actions.setTrigger({
      id: TRIGGER,
      pieceName: "@powerhousedao/piece-core",
      pieceVersion: "1.0.0",
      triggerName: "schedule",
      config: { cron: "0 * * * *" },
    }),
  );
  document = Workflow.reducer(
    document,
    Workflow.actions.addStep({
      id: STEP_A,
      key: "fetch",
      name: "Fetch",
      pieceName: "@acme/connector-http",
      pieceVersion: "1.0.0",
      actionName: "http.sendRequest",
      config: { url: "https://example.com" },
    }),
  );
  document = Workflow.reducer(
    document,
    Workflow.actions.addStep({
      id: STEP_B,
      key: "notify",
      name: "Notify",
      pieceName: "@acme/connector-slack",
      pieceVersion: "1.0.0",
      actionName: "slack.postMessage",
      connectionId: "phd:connection-1",
      config: { channel: "#ops" },
      retry: {
        maxAttempts: 3,
        backoff: "EXPONENTIAL",
        initialDelaySeconds: 2,
        maxDelaySeconds: 60,
        retryOn: ["TRANSIENT"],
      },
      timeoutSeconds: 30,
      idempotencyKeyExpression: "{{trigger.id}}",
      position: { x: 100, y: 200 },
    }),
  );
  document = Workflow.reducer(
    document,
    Workflow.actions.addEdge({
      id: "edge-entry",
      from: TRIGGER,
      to: STEP_A,
      port: "next",
    }),
  );
  document = Workflow.reducer(
    document,
    Workflow.actions.addEdge({
      id: "edge-a-b",
      from: STEP_A,
      to: STEP_B,
      port: "true",
      condition: "{{fetch.status}} == 200",
    }),
  );
  return document;
}

describe("workflow scenarios", () => {
  it("builds a full graph and bumps version per structural edit", () => {
    const document = buildGraph();
    const state = document.state.global;

    expect(state.trigger?.pieceName).toBe("@powerhousedao/piece-core");
    expect(state.trigger?.triggerName).toBe("schedule");
    expect(state.trigger?.connectionId).toBeNull();
    expect(state.steps).toHaveLength(2);
    expect(state.steps[0].retry).toBeNull();
    expect(state.steps[0].timeoutSeconds).toBeNull();
    expect(state.steps[0].position).toBeNull();
    expect(state.steps[1].retry?.backoff).toBe("EXPONENTIAL");
    expect(state.steps[1].position).toEqual({ x: 100, y: 200 });
    expect(state.edges).toHaveLength(2);
    expect(state.edges[0].condition).toBeNull();
    expect(state.edges[1].condition).toBe("{{fetch.status}} == 200");
    expect(state.version).toBe(5);
    expect(document.operations.global.every((op) => !op.error)).toBe(true);
  });

  it("handles name, description, status and lastRun without version bumps", () => {
    let document = Workflow.utils.createDocument();
    document = Workflow.reducer(
      document,
      Workflow.actions.setWorkflowName({ name: "Nightly sync" }),
    );
    document = Workflow.reducer(
      document,
      Workflow.actions.setWorkflowDescription({ description: "Syncs things" }),
    );
    document = Workflow.reducer(
      document,
      Workflow.actions.setWorkflowStatus({ status: "DISABLED" }),
    );
    document = Workflow.reducer(
      document,
      Workflow.actions.setLastRun({
        lastRunAt: "2026-09-01T00:00:00.000Z",
        lastRunStatus: "SUCCEEDED",
      }),
    );

    const state = document.state.global;
    expect(state.name).toBe("Nightly sync");
    expect(state.description).toBe("Syncs things");
    expect(state.status).toBe("DISABLED");
    expect(state.lastRunAt).toBe("2026-09-01T00:00:00.000Z");
    expect(state.lastRunStatus).toBe("SUCCEEDED");
    expect(state.version).toBe(0);

    document = Workflow.reducer(
      document,
      Workflow.actions.setWorkflowDescription({}),
    );
    expect(document.state.global.description).toBeNull();
  });

  it("replaces and clears the trigger", () => {
    let document = buildGraph();
    document = Workflow.reducer(
      document,
      Workflow.actions.setTrigger({
        id: "trigger-2",
        pieceName: "@acme/connector-imap",
        pieceVersion: "1.0.0",
        triggerName: "imap.newMessage",
        connectionId: "phd:connection-2",
        config: { folder: "INBOX" },
      }),
    );
    let state = document.state.global;
    expect(state.trigger?.connectionId).toBe("phd:connection-2");
    expect(state.trigger).not.toHaveProperty("filter");

    document = Workflow.reducer(document, Workflow.actions.clearTrigger({}));
    state = document.state.global;
    expect(state.trigger).toBeNull();
    expect(state.version).toBe(7);
  });

  it("clearing the trigger prunes its outgoing edges", () => {
    let document = buildGraph();
    expect(document.state.global.edges.map((edge) => edge.id)).toEqual([
      "edge-entry",
      "edge-a-b",
    ]);

    document = Workflow.reducer(document, Workflow.actions.clearTrigger({}));

    const state = document.state.global;
    expect(state.trigger).toBeNull();
    // edge-entry ran from the trigger and is now orphaned; edge-a-b (A->B)
    // does not touch the trigger and survives.
    expect(state.edges.map((edge) => edge.id)).toEqual(["edge-a-b"]);
  });

  it("rejects clearing an unset trigger and keeps state unchanged", () => {
    const document = Workflow.utils.createDocument();
    const updated = Workflow.reducer(
      document,
      Workflow.actions.clearTrigger({}),
    );
    expect(updated.operations.global[0].error).toBe(
      "Workflow has no trigger to clear",
    );
    expect(updated.state.global.trigger).toBeNull();
    expect(updated.state.global.version).toBe(0);
  });

  it("rejects duplicate step ids and keys", () => {
    let document = buildGraph();
    document = Workflow.reducer(
      document,
      Workflow.actions.addStep({
        id: STEP_A,
        key: "other",
        name: "Other",
        pieceName: "@powerhousedao/piece-core",
        pieceVersion: "1.0.0",
        actionName: "branch",
        config: {},
      }),
    );
    expect(document.operations.global[5].error).toBe(
      "A step with this id already exists",
    );
    document = Workflow.reducer(
      document,
      Workflow.actions.addStep({
        id: "step-c",
        key: "fetch",
        name: "Other",
        pieceName: "@powerhousedao/piece-core",
        pieceVersion: "1.0.0",
        actionName: "branch",
        config: {},
      }),
    );
    expect(document.operations.global[6].error).toBe(
      "A step with this key already exists",
    );
    expect(document.state.global.steps).toHaveLength(2);
    expect(document.state.global.version).toBe(5);
  });

  it("updates every step field and honors partial updates", () => {
    let document = buildGraph();
    document = Workflow.reducer(
      document,
      Workflow.actions.updateStep({
        id: STEP_A,
        key: "fetch2",
        name: "Fetch v2",
        pieceName: "@acme/connector-http",
        pieceVersion: "1.0.0",
        actionName: "http.sendRequestV2",
        connectionId: "phd:connection-3",
        config: { url: "https://example.org" },
        retry: {
          maxAttempts: 2,
          backoff: "FIXED",
          initialDelaySeconds: 1,
          maxDelaySeconds: 10,
          retryOn: [],
        },
        timeoutSeconds: 15,
        idempotencyKeyExpression: "{{trigger.dedupe}}",
        position: { x: 1, y: 2 },
      }),
    );
    const full = document.state.global.steps[0];
    expect(full.key).toBe("fetch2");
    expect(full.name).toBe("Fetch v2");
    expect(full.connectionId).toBe("phd:connection-3");
    expect(full.config).toEqual({ url: "https://example.org" });
    expect(full.retry?.maxAttempts).toBe(2);
    expect(full.timeoutSeconds).toBe(15);
    expect(full.idempotencyKeyExpression).toBe("{{trigger.dedupe}}");
    expect(full.position).toEqual({ x: 1, y: 2 });

    document = Workflow.reducer(
      document,
      Workflow.actions.updateStep({ id: STEP_A }),
    );
    expect(document.state.global.steps[0].key).toBe("fetch2");
    expect(document.state.global.version).toBe(7);

    document = Workflow.reducer(
      document,
      Workflow.actions.updateStep({ id: STEP_A, key: "fetch2" }),
    );
    expect(document.operations.global[7].error).toBeUndefined();
  });

  it("distinguishes an explicit null position from an omitted one", () => {
    let document = buildGraph();
    document = Workflow.reducer(
      document,
      Workflow.actions.updateStep({ id: STEP_A, position: { x: 1, y: 2 } }),
    );
    expect(document.state.global.steps[0].position).toEqual({ x: 1, y: 2 });

    // Omitted: leave the stored position unchanged.
    document = Workflow.reducer(
      document,
      Workflow.actions.updateStep({ id: STEP_A, name: "Fetch v2" }),
    );
    expect(document.state.global.steps[0].position).toEqual({ x: 1, y: 2 });

    // Explicit null: clear it.
    document = Workflow.reducer(
      document,
      Workflow.actions.updateStep({ id: STEP_A, position: null }),
    );
    expect(document.state.global.steps[0].position).toBeNull();
  });

  it("rejects updates to missing steps and conflicting keys", () => {
    let document = buildGraph();
    document = Workflow.reducer(
      document,
      Workflow.actions.updateStep({ id: "step-x", name: "Nope" }),
    );
    expect(document.operations.global[5].error).toBe("Step not found");

    document = Workflow.reducer(
      document,
      Workflow.actions.updateStep({ id: STEP_A, key: "notify" }),
    );
    expect(document.operations.global[6].error).toBe(
      "Another step already uses this key",
    );
    expect(document.state.global.steps[0].key).toBe("fetch");
  });

  it("removes a step and prunes its edges", () => {
    let document = buildGraph();
    document = Workflow.reducer(
      document,
      Workflow.actions.removeStep({ id: STEP_A }),
    );
    const state = document.state.global;
    expect(state.steps.map((step) => step.id)).toEqual([STEP_B]);
    expect(state.edges).toHaveLength(0);
    expect(state.version).toBe(6);

    document = Workflow.reducer(
      document,
      Workflow.actions.removeStep({ id: STEP_A }),
    );
    expect(document.operations.global[6].error).toBe("Step not found");
  });

  it("sets step config and rejects unknown steps", () => {
    let document = buildGraph();
    document = Workflow.reducer(
      document,
      Workflow.actions.setStepConfig({
        id: STEP_A,
        config: { url: "https://new.example" },
      }),
    );
    expect(document.state.global.steps[0].config).toEqual({
      url: "https://new.example",
    });
    expect(document.state.global.version).toBe(6);

    document = Workflow.reducer(
      document,
      Workflow.actions.setStepConfig({ id: "step-x", config: {} }),
    );
    expect(document.operations.global[6].error).toBe("Step not found");
  });

  it("validates edge endpoints and ids", () => {
    let document = buildGraph();
    document = Workflow.reducer(
      document,
      Workflow.actions.addEdge({
        id: "edge-entry",
        from: STEP_A,
        to: STEP_B,
        port: "next",
      }),
    );
    expect(document.operations.global[5].error).toBe(
      "An edge with this id already exists",
    );
    document = Workflow.reducer(
      document,
      Workflow.actions.addEdge({
        id: "edge-x",
        from: "step-x",
        to: STEP_B,
        port: "next",
      }),
    );
    expect(document.operations.global[6].error).toBe(
      "Edge source step or trigger not found",
    );
    document = Workflow.reducer(
      document,
      Workflow.actions.addEdge({
        id: "edge-y",
        from: STEP_A,
        to: "step-x",
        port: "next",
      }),
    );
    expect(document.operations.global[7].error).toBe(
      "Edge target step not found",
    );
    expect(document.state.global.edges).toHaveLength(2);
  });

  it("rejects an edge that would close a cycle", () => {
    let document = buildGraph();
    // buildGraph already wires trigger->A->B; B->A would close the loop.
    document = Workflow.reducer(
      document,
      Workflow.actions.addEdge({
        id: "edge-b-a",
        from: STEP_B,
        to: STEP_A,
        port: "next",
      }),
    );
    expect(document.operations.global[5].error).toBe(
      "Edge would create a cycle in the workflow graph",
    );
    expect(document.state.global.edges).toHaveLength(2);

    // A self-loop is a trivial cycle too.
    document = Workflow.reducer(
      document,
      Workflow.actions.addEdge({
        id: "edge-a-a",
        from: STEP_A,
        to: STEP_A,
        port: "next",
      }),
    );
    expect(document.operations.global[6].error).toBe(
      "Edge would create a cycle in the workflow graph",
    );
  });

  it("removes edges and rejects unknown edge ids", () => {
    let document = buildGraph();
    document = Workflow.reducer(
      document,
      Workflow.actions.removeEdge({ id: "edge-a-b" }),
    );
    expect(document.state.global.edges.map((edge) => edge.id)).toEqual([
      "edge-entry",
    ]);
    expect(document.state.global.version).toBe(6);

    document = Workflow.reducer(
      document,
      Workflow.actions.removeEdge({ id: "edge-a-b" }),
    );
    expect(document.operations.global[6].error).toBe("Edge not found");
  });

  it("upserts variables by id and removes them by id", () => {
    let document = Workflow.utils.createDocument();
    document = Workflow.reducer(
      document,
      Workflow.actions.setVariable({
        id: "var-1",
        key: "region",
        value: "eu-west-1",
        description: "Deployment region",
      }),
    );
    document = Workflow.reducer(
      document,
      Workflow.actions.setVariable({ id: "var-2", key: "dryRun" }),
    );
    let state = document.state.global;
    expect(state.variables).toHaveLength(2);
    expect(state.variables[1].value).toBeNull();
    expect(state.variables[1].description).toBeNull();

    document = Workflow.reducer(
      document,
      Workflow.actions.setVariable({
        id: "var-1",
        key: "region",
        value: "us-east-1",
      }),
    );
    state = document.state.global;
    expect(state.variables).toHaveLength(2);
    expect(state.variables[0].id).toBe("var-1");
    expect(state.variables[0].value).toBe("us-east-1");
    expect(state.variables[0].description).toBe("Deployment region");

    document = Workflow.reducer(
      document,
      Workflow.actions.setVariable({
        id: "var-1",
        key: "region",
        description: "Primary",
      }),
    );
    expect(document.state.global.variables[0].description).toBe("Primary");

    document = Workflow.reducer(
      document,
      Workflow.actions.removeVariable({ id: "var-1" }),
    );
    expect(document.state.global.variables.map((v) => v.key)).toEqual([
      "dryRun",
    ]);
    expect(document.state.global.version).toBe(5);

    document = Workflow.reducer(
      document,
      Workflow.actions.removeVariable({ id: "var-1" }),
    );
    expect(document.operations.global[5].error).toBe("Variable not found");
  });

  it("clears a variable description via null or empty string, but not by omitting it", () => {
    let document = Workflow.utils.createDocument();
    document = Workflow.reducer(
      document,
      Workflow.actions.setVariable({
        id: "var-1",
        key: "region",
        value: "eu-west-1",
        description: "Deployment region",
      }),
    );

    // Omitted: leaves the stored description alone.
    document = Workflow.reducer(
      document,
      Workflow.actions.setVariable({
        id: "var-1",
        key: "region",
        value: "us-east-1",
      }),
    );
    expect(document.state.global.variables[0].description).toBe(
      "Deployment region",
    );

    // Explicit null: clears it.
    document = Workflow.reducer(
      document,
      Workflow.actions.setVariable({
        id: "var-1",
        key: "region",
        description: null,
      }),
    );
    expect(document.state.global.variables[0].description).toBeNull();

    document = Workflow.reducer(
      document,
      Workflow.actions.setVariable({
        id: "var-1",
        key: "region",
        description: "Restored",
      }),
    );
    // Explicit "": also clears it.
    document = Workflow.reducer(
      document,
      Workflow.actions.setVariable({
        id: "var-1",
        key: "region",
        description: "",
      }),
    );
    expect(document.state.global.variables[0].description).toBeNull();
  });

  it("updates policy fields individually and together", () => {
    let document = Workflow.utils.createDocument();
    document = Workflow.reducer(
      document,
      Workflow.actions.setPolicy({
        concurrency: "PARALLEL",
        maxParallelRuns: 4,
        runTimeoutSeconds: 600,
        maxSuspensionDays: 7,
        defaultRetry: {
          maxAttempts: 5,
          backoff: "EXPONENTIAL",
          initialDelaySeconds: 1,
          maxDelaySeconds: 120,
          retryOn: ["TRANSIENT", "RATE_LIMIT"],
        },
        onFailure: "NOTIFY",
        retainRunsDays: 90,
        journalAsDocument: true,
      }),
    );
    let policy = document.state.global.policy;
    expect(policy.concurrency).toBe("PARALLEL");
    expect(policy.maxParallelRuns).toBe(4);
    expect(policy.runTimeoutSeconds).toBe(600);
    expect(policy.maxSuspensionDays).toBe(7);
    expect(policy.defaultRetry.retryOn).toEqual(["TRANSIENT", "RATE_LIMIT"]);
    expect(policy.onFailure).toBe("NOTIFY");
    expect(policy.retainRunsDays).toBe(90);
    expect(policy.journalAsDocument).toBe(true);
    expect(document.state.global.version).toBe(1);

    document = Workflow.reducer(
      document,
      Workflow.actions.setPolicy({ journalAsDocument: false }),
    );
    policy = document.state.global.policy;
    expect(policy.journalAsDocument).toBe(false);
    expect(policy.concurrency).toBe("PARALLEL");
    expect(document.state.global.version).toBe(2);

    document = Workflow.reducer(
      document,
      Workflow.actions.setPolicy({ retainRunsDays: null }),
    );
    expect(document.state.global.policy.retainRunsDays).toBe(90);
  });

  it("clears retry, timeout and idempotency when updated with null", () => {
    let document = Workflow.utils.createDocument();
    document = Workflow.reducer(
      document,
      Workflow.actions.addStep({
        id: "s1",
        key: "s1",
        name: "Step",
        pieceName: "@powerhousedao/piece-reactor",
        pieceVersion: "1.0.0",
        actionName: "document-get",
        config: {},
        retry: {
          maxAttempts: 2,
          backoff: "FIXED",
          initialDelaySeconds: 1,
          maxDelaySeconds: 2,
          retryOn: [],
        },
        timeoutSeconds: 30,
        idempotencyKeyExpression: "{{trigger.payload.id}}",
      }),
    );
    // Undefined fields leave the runtime options untouched.
    document = Workflow.reducer(
      document,
      Workflow.actions.updateStep({ id: "s1", name: "Renamed" }),
    );
    const untouched = document.state.global.steps[0];
    expect(untouched.retry?.maxAttempts).toBe(2);
    expect(untouched.timeoutSeconds).toBe(30);
    expect(untouched.idempotencyKeyExpression).toBe("{{trigger.payload.id}}");

    document = Workflow.reducer(
      document,
      Workflow.actions.updateStep({
        id: "s1",
        retry: null,
        timeoutSeconds: null,
        idempotencyKeyExpression: null,
      }),
    );
    const cleared = document.state.global.steps[0];
    expect(cleared.retry).toBeNull();
    expect(cleared.timeoutSeconds).toBeNull();
    expect(cleared.idempotencyKeyExpression).toBeNull();
  });
});
