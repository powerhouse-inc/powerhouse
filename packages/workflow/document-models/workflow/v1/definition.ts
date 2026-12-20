/**
 * Version 1 of the Workflow document model: its metadata, state types and initial
 * state.
 */
import { defineDocumentModel, ph } from "document-model";

export const WorkflowStatus = ph.enum("WorkflowStatus", {
  values: ["DRAFT", "ENABLED", "DISABLED", "ARCHIVED"],
});

export const RunStatus = ph.enum("RunStatus", {
  values: [
    "PENDING",
    "RUNNING",
    "WAITING",
    "SUCCEEDED",
    "FAILED",
    "CANCELLED",
    "PARKED",
  ],
});

export const ConcurrencyMode = ph.enum("ConcurrencyMode", {
  values: ["SINGLETON", "QUEUE", "PARALLEL"],
});

export const FailureMode = ph.enum("FailureMode", {
  values: ["PARK", "NOTIFY", "IGNORE"],
});

export const BackoffKind = ph.enum("BackoffKind", {
  values: ["FIXED", "EXPONENTIAL"],
});

export const RetryPolicy = ph.object("RetryPolicy", {
  fields: {
    maxAttempts: ph.Int({
      required: true,
      description:
        "Attempts, not retries: 1 is no retry. Clamped to 10 by the runtime, since each attempt re-runs a side effect and holds the run's worker slot.",
    }),
    backoff: ph.ref(BackoffKind, { required: true }),
    initialDelaySeconds: ph.Int({ required: true }),
    maxDelaySeconds: ph.Int({ required: true }),
    retryOn: ph.list(ph.String({ required: true }), {
      required: true,
      description:
        "Error classes that are retryable, matched against the error's class name or anywhere in its message, case-insensitively. EMPTY admits every error: an empty list with maxAttempts > 1 means retry, not never-retry.",
    }),
  },
});

export const PropertyMode = ph.enum("PropertyMode", {
  values: [
    { name: "MANUAL", description: "The field's own control." },
    {
      name: "EXPRESSION",
      description: "The author switched the field to a free {{…}} expression.",
    },
  ],
});

export const PropertySetting = ph.object("PropertySetting", {
  fields: {
    prop: ph.String({ required: true }),
    mode: ph.ref(PropertyMode, { required: true }),
    schema: ph.Unknown({
      description: "Resolved DynamicProperties children, options stripped.",
    }),
  },
});

export const StepTestRecord = ph.object("StepTestRecord", {
  description: "Reference to the latest test run in the run store.",
  fields: {
    runId: ph.String({ required: true }),
    testedAt: ph.DateTime({ required: true }),
  },
});

export const Point = ph.object("Point", {
  description: "Layout only. The runtime ignores it.",
  fields: { x: ph.Float({ required: true }), y: ph.Float({ required: true }) },
});

export const TriggerBinding = ph.object("TriggerBinding", {
  fields: {
    id: ph.OID({ required: true }),
    pieceName: ph.String({
      required: true,
      description:
        "Package name of the trigger's piece, e.g. '@powerhousedao/piece-core' or '@acme/piece-imap'.",
    }),
    pieceVersion: ph.String({
      required: true,
      description: "Exact semver of the piece, e.g. '1.2.0'.",
    }),
    triggerName: ph.String({
      required: true,
      description:
        "Trigger name within the piece, e.g. 'schedule' or 'new_message'.",
    }),
    connectionId: ph.PHID({
      description:
        "Connection document id, when the trigger's connector requires one.",
    }),
    reactorConnectionId: ph.PHID({
      description:
        "Reactor connection document id, when the trigger declares requireReactor.",
    }),
    config: ph.Unknown({
      required: true,
      description: "Validated against the trigger's configSchema.",
    }),
    propertySettings: ph.list(ph.ref(PropertySetting, { required: true })),
    lastTest: ph.ref(StepTestRecord),
    updatedAt: ph.DateTime({
      description:
        "Timestamp of the last real edit; a lastTest before it is stale.",
    }),
  },
});

export const WorkflowStep = ph.object("WorkflowStep", {
  fields: {
    id: ph.OID({ required: true }),
    key: ph.String({
      required: true,
      description:
        "Author-visible label; unique within the workflow; used in expressions.",
    }),
    name: ph.String({ required: true }),
    pieceName: ph.String({
      required: true,
      description:
        "Package name of the step's piece, e.g. '@powerhousedao/piece-core' or '@activepieces/piece-http'.",
    }),
    pieceVersion: ph.String({
      required: true,
      description: "Exact semver of the piece, e.g. '0.11.19'.",
    }),
    actionName: ph.String({
      required: true,
      description:
        "Action name within the piece, e.g. 'branch' or 'send_request'.",
    }),
    connectionId: ph.PHID(),
    reactorConnectionId: ph.PHID({
      description:
        "Reactor connection document id, when the action declares requireReactor.",
    }),
    config: ph.Unknown({ required: true }),
    retry: ph.ref(RetryPolicy, {
      description:
        "ENFORCED. Per-step override of the workflow default retry policy.",
    }),
    timeoutSeconds: ph.Int({
      description:
        "ENFORCED. Also raises the cap on each host call the step's piece makes, which is never shorter than the step's own timeout.",
    }),
    idempotencyKeyExpression: ph.String({
      description:
        "NOT YET ENFORCED. Expression yielding a stable key; two executions with the same key are one side effect. A fire is deduplicated on its trigger operation or a trigger item's _dedupe_key, never on a step expression.",
    }),
    position: ph.ref(Point),
    propertySettings: ph.list(ph.ref(PropertySetting, { required: true })),
    lastTest: ph.ref(StepTestRecord),
    skip: ph.Boolean({
      description: "Skipped steps are passed over at run time.",
    }),
    updatedAt: ph.DateTime({
      description:
        "Timestamp of the last real edit; a lastTest before it is stale.",
    }),
  },
});

export const WorkflowEdge = ph.object("WorkflowEdge", {
  fields: {
    id: ph.OID({ required: true }),
    from: ph.OID({
      required: true,
      description: "Source step id, or the trigger id for the entry edge.",
    }),
    to: ph.OID({ required: true }),
    port: ph.String({
      required: true,
      description:
        "Output port of the source, one it declares: 'next' and 'error' for a piece action, 'next' for the trigger, 'true', 'false' and 'error' for a branch.",
    }),
    condition: ph.String({
      description:
        "Optional guard expression; the edge is taken only when it evaluates truthy.",
    }),
  },
});

export const VariableType = ph.enum("VariableType", {
  values: [
    "TEXT",
    "NUMBER",
    "BOOLEAN",
    "JSON",
    {
      name: "SECRET",
      description:
        "value is a secret-provider handle (the format of a connection SecretRef.ref), never the plaintext.",
    },
  ],
});

export const WorkflowVariable = ph.object("WorkflowVariable", {
  fields: {
    id: ph.OID({ required: true }),
    key: ph.String({
      required: true,
      description: "Name used in expressions.",
    }),
    value: ph.Unknown({
      description: "The value a run reads as variables.<key>.",
    }),
    description: ph.String(),
    type: ph.ref(VariableType, {
      description:
        "Null means untyped; consumers infer the kind of value it holds.",
    }),
  },
});

export const WorkflowPolicy = ph.object("WorkflowPolicy", {
  fields: {
    concurrency: ph.ref(ConcurrencyMode, {
      required: true,
      description:
        "ENFORCED. SINGLETON drops a firing while a run is active (journaled CANCELLED, not dropped silently); QUEUE serialises; PARALLEL runs concurrently.",
    }),
    maxParallelRuns: ph.Int({
      description:
        "ENFORCED under PARALLEL: how many runs of this workflow may execute at once; null is unbounded. SINGLETON and QUEUE are 1 by definition.",
    }),
    runTimeoutSeconds: ph.Int({
      required: true,
      description:
        "ENFORCED. Checked between steps and while a retry waits; past it the run ends CANCELLED.",
    }),
    maxSuspensionDays: ph.Int({
      required: true,
      description:
        "Bounds how long a run may stay suspended on a waitpoint: a waitpoint expires this long after it is created, ending the run CANCELLED with WaitpointExpired. A Delay longer than this is refused.",
    }),
    defaultRetry: ph.ref(RetryPolicy, {
      required: true,
      description:
        "ENFORCED. The fallback for a step with no retry of its own.",
    }),
    onFailure: ph.ref(FailureMode, {
      required: true,
      description:
        "ENFORCED. What happens to a run whose steps have all failed terminally: PARK takes the trigger out of the supervisor's ENABLED set until the workflow is re-published or re-enabled, NOTIFY logs at error level (the only notification channel this engine has), IGNORE does nothing.",
    }),
    retainRunsDays: ph.Int({
      required: true,
      description:
        "NOT YET ENFORCED per workflow. Retention is a journal-wide sweep on the relational handle, which has no reactor read to resolve a per-workflow window with; PH_WORKFLOWS_RUN_RETENTION_DAYS (30 days by default) is the control that applies.",
    }),
    journalAsDocument: ph.Boolean({
      required: true,
      description:
        "NOT YET ENFORCED. The run journal is relational; there is no run document model to write.",
    }),
  },
});

export const PublishedWorkflow = ph.object("PublishedWorkflow", {
  description: "Snapshot of the draft taken by PUBLISH_WORKFLOW.",
  fields: {
    version: ph.Int({
      required: true,
      description: "Draft version the snapshot was taken at.",
    }),
    publishedAt: ph.DateTime({ required: true }),
    trigger: ph.ref(TriggerBinding),
    steps: ph.list(ph.ref(WorkflowStep, { required: true }), {
      required: true,
    }),
    edges: ph.list(ph.ref(WorkflowEdge, { required: true }), {
      required: true,
    }),
    variables: ph.list(ph.ref(WorkflowVariable, { required: true }), {
      required: true,
    }),
    policy: ph.ref(WorkflowPolicy, { required: true }),
  },
});

export const WorkflowManager = ph.object("WorkflowManager", {
  description:
    "What manages a workflow: the document that defines it, and how to name it to a person.",
  fields: {
    documentId: ph.PHID({ required: true }),
    documentType: ph.String({
      required: true,
      description: "e.g. sektar/integration",
    }),
    label: ph.String({
      required: true,
      description: "e.g. Powerhouse - Google Calendar",
    }),
  },
});

export const WorkflowState = ph.object("WorkflowState", {
  fields: {
    name: ph.String({ required: true }),
    description: ph.String(),
    status: ph.ref(WorkflowStatus, {
      required: true,
      description: "Only ENABLED workflows get trigger instances.",
    }),
    version: ph.Int({
      required: true,
      description:
        "Bumped on every draft edit; REVERT_TO_PUBLISHED resets it to published.version. A run records the version it executed.",
    }),
    trigger: ph.ref(TriggerBinding),
    steps: ph.list(ph.ref(WorkflowStep, { required: true }), {
      required: true,
    }),
    edges: ph.list(ph.ref(WorkflowEdge, { required: true }), {
      required: true,
    }),
    variables: ph.list(ph.ref(WorkflowVariable, { required: true }), {
      required: true,
    }),
    policy: ph.ref(WorkflowPolicy, { required: true }),
    published: ph.ref(PublishedWorkflow, {
      description:
        "Last published snapshot; version !== published.version means unpublished changes.",
    }),
    managedBy: ph.ref(WorkflowManager, {
      description:
        "Who keeps this workflow as it is, e.g. an app's integration; null: people edit it. Editors show a managed workflow read-only.",
    }),
    lastRunAt: ph.DateTime({
      description: "Denormalised for inspectors; written by the runtime.",
    }),
    lastRunStatus: ph.ref(RunStatus),
  },
});

export const SetTriggerPropertySettingInput = ph.input(
  "SetTriggerPropertySettingInput",
  {
    fields: {
      prop: ph.String({ required: true }),
      mode: ph.ref(PropertyMode, { required: true }),
      schema: ph.Unknown(),
    },
  },
);

export const SetTriggerConfigPropertySettingInput = ph.input(
  "SetTriggerConfigPropertySettingInput",
  {
    fields: {
      prop: ph.String({ required: true }),
      mode: ph.ref(PropertyMode, { required: true }),
      schema: ph.Unknown(),
    },
  },
);

export const AddStepRetryPolicyInput = ph.input("AddStepRetryPolicyInput", {
  fields: {
    maxAttempts: ph.Int({ required: true }),
    backoff: ph.ref(BackoffKind, { required: true }),
    initialDelaySeconds: ph.Int({ required: true }),
    maxDelaySeconds: ph.Int({ required: true }),
    retryOn: ph.list(ph.String({ required: true }), { required: true }),
  },
});

export const AddStepPositionInput = ph.input("AddStepPositionInput", {
  fields: { x: ph.Float({ required: true }), y: ph.Float({ required: true }) },
});

export const AddStepPropertySettingInput = ph.input(
  "AddStepPropertySettingInput",
  {
    fields: {
      prop: ph.String({ required: true }),
      mode: ph.ref(PropertyMode, { required: true }),
      schema: ph.Unknown(),
    },
  },
);

export const UpdateStepRetryPolicyInput = ph.input(
  "UpdateStepRetryPolicyInput",
  {
    fields: {
      maxAttempts: ph.Int({ required: true }),
      backoff: ph.ref(BackoffKind, { required: true }),
      initialDelaySeconds: ph.Int({ required: true }),
      maxDelaySeconds: ph.Int({ required: true }),
      retryOn: ph.list(ph.String({ required: true }), { required: true }),
    },
  },
);

export const UpdateStepPositionInput = ph.input("UpdateStepPositionInput", {
  fields: { x: ph.Float({ required: true }), y: ph.Float({ required: true }) },
});

export const SetStepConfigPropertySettingInput = ph.input(
  "SetStepConfigPropertySettingInput",
  {
    fields: {
      prop: ph.String({ required: true }),
      mode: ph.ref(PropertyMode, { required: true }),
      schema: ph.Unknown(),
    },
  },
);

export const SetPolicyRetryPolicyInput = ph.input("SetPolicyRetryPolicyInput", {
  fields: {
    maxAttempts: ph.Int({ required: true }),
    backoff: ph.ref(BackoffKind, { required: true }),
    initialDelaySeconds: ph.Int({ required: true }),
    maxDelaySeconds: ph.Int({ required: true }),
    retryOn: ph.list(ph.String({ required: true }), { required: true }),
  },
});

export const workflowModel = defineDocumentModel({
  id: "powerhouse/workflow",
  name: "Workflow",
  description:
    "Workflow definition: trigger, steps, edges, variables and execution policy for the Powerhouse workflow automation runtime.",
  extension: ".flow",
  version: 1,
  author: { name: "Powerhouse", website: "https://www.powerhouse.inc" },
  scopes: {
    global: {
      schema: WorkflowState,
      initialValue: {
        name: "",
        description: null,
        status: "DRAFT",
        version: 0,
        trigger: null,
        steps: [],
        edges: [],
        variables: [],
        policy: {
          concurrency: "QUEUE",
          maxParallelRuns: null,
          runTimeoutSeconds: 3600,
          maxSuspensionDays: 30,
          defaultRetry: {
            maxAttempts: 1,
            backoff: "FIXED",
            initialDelaySeconds: 5,
            maxDelaySeconds: 300,
            retryOn: [],
          },
          onFailure: "PARK",
          retainRunsDays: 30,
          journalAsDocument: false,
        },
        published: null,
        lastRunAt: null,
        lastRunStatus: null,
        managedBy: null,
      },
    },
  },
});
