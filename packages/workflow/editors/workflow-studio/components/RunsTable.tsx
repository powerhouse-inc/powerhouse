// The run journal as a filterable table. Rows expand in place to their step
// executions, so drilling into a failure never leaves the list.
import { useSetSearchParams } from "@powerhousedao/reactor-browser";
import { Fragment, useMemo, useState } from "react";
import type {
  RunRecord,
  RunStepRecord,
} from "../../workflow-editor/runtime-client.js";
import {
  useRunQuery,
  useRuntimeActions,
} from "../../workflow-editor/runtime-context.js";
import {
  blockMeta,
  usePieceLogos,
} from "../../workflow-editor/ui/block-meta.js";
import { describeTrigger } from "../../workflow-editor/ui/trigger-text.js";
import {
  formatAbsolute,
  formatDuration,
  canRerun,
  formatMs,
  formatTrigger,
  formatWhen,
  durationMs,
  RUN_STATUSES,
  runStatusLabel,
  runTimeline,
  runTone,
  STEP_TONE,
  statusLabel,
  toneOf,
  TONE_DOT,
  type TimelineSpan,
  type Tone,
} from "./run-format.js";
import { MiniChain, runLinks, triggerOfKind } from "./chain.js";
import { triggerBlock } from "../../workflow-editor/ui/blocks.js";
import { Select } from "../../shared/controls.js";
import { useSearchParam, useSearchParamDraft } from "../../shared/url-param.js";
import { DataViewer } from "../../shared/data-viewer.js";
import { Button, Icon, StatusText } from "./ui.js";
import { StepError } from "../../workflow-editor/ui/StepError.js";
import { CancelRunButton, RunWaitpoints } from "./Waitpoints.js";
import { useWorkflowDocumentsInSelectedDrive } from "../../../document-models/workflow/v1/hooks.js";

type StatusFilter = "ALL" | (typeof RUN_STATUSES)[number];
const STATUS_FILTERS: readonly StatusFilter[] = ["ALL", ...RUN_STATUSES];

/** The runs table's query params. */
export const RUNS_PARAMS = {
  status: "runs.status",
  query: "runs.q",
  workflow: "runs.workflow",
  trigger: "runs.trigger",
} as const;
type SortKey = "startedAt" | "duration";

const DETAIL_POLL_MS = 5000;

const CONTROL =
  "h-8 rounded-md border border-solid border-border bg-card px-2.5 text-[13px] text-foreground placeholder:text-muted-foreground focus:outline-none focus-visible:ring-2 focus-visible:ring-ring";

function stringify(value: unknown): string {
  if (value === undefined) return "";
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value as string);
  }
}

// The step's slice of the run, drawn on a track shared by every row.
function TimelineBar(props: { span?: TimelineSpan; tone: Tone }) {
  return (
    <span className="ml-auto flex shrink-0 items-center gap-2">
      <span
        aria-hidden
        className="relative hidden h-1.5 w-40 overflow-hidden rounded-full bg-muted sm:block"
      >
        {props.span ? (
          <span
            className={`absolute inset-y-0 rounded-full ${TONE_DOT[props.tone]}`}
            style={{
              left: `${props.span.offset * 100}%`,
              width: `max(${props.span.width * 100}%, 4px)`,
            }}
          />
        ) : null}
      </span>
      <span className="w-14 text-right text-[11px] tabular-nums text-muted-foreground">
        {props.span ? formatMs(props.span.ms) : "–"}
      </span>
    </span>
  );
}

// "#2", or "#2.1" inside a nested loop: the iteration numbers of a path.
export function iterationLabel(path: string): string {
  const numbers = [...path.matchAll(/\[(\d+)\]/g)].map((match) => match[1]);
  return `#${numbers.join(".")}`;
}

// Set when the run's detail holds only the first iteration rows.
export function cappedIterationsNote(run: RunRecord): string | null {
  if (!run.iterationsTotal) return null;
  const shown = run.iterations?.length ?? 0;
  return `Showing ${shown} of ${run.iterationsTotal} loop iteration steps.`;
}

// The iteration rows of a top-level loop, grouped under it in run order.
export function loopIterations(
  run: RunRecord,
  loopId: string,
): RunStepRecord[] {
  return (run.iterations ?? []).filter((step) =>
    step.path?.startsWith(`${loopId}[`),
  );
}

function StepRow(props: {
  step: RunStepRecord;
  name?: string;
  // Set on a loop iteration's row, e.g. "#2".
  iteration?: string;
  span?: TimelineSpan;
  // The listing row has no input or output; the run's own fetch brings them.
  dataPending?: boolean;
  dataError?: string | null;
}) {
  const { step } = props;
  const meta = blockMeta({
    pieceName: step.pieceName,
    kind: "action",
    name: step.blockName,
  });
  const [open, setOpen] = useState(false);
  return (
    <div
      role="listitem"
      className={`border-t border-solid border-border ${props.iteration ? "pl-6" : ""}`}
    >
      <button
        type="button"
        aria-expanded={open}
        className="flex w-full items-center gap-3 px-3 py-2 text-left text-[13px] hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:outline-none"
        onClick={() => setOpen((value) => !value)}
      >
        <Icon
          name="chevron"
          className={`h-3.5 w-3.5 text-muted-foreground transition-transform ${open ? "rotate-90" : ""}`}
        />
        <StatusText
          tone={toneOf(STEP_TONE, step.status)}
          status={step.status}
          className="w-24 shrink-0 text-xs"
        />
        <span
          className="shrink-0 font-medium text-foreground"
          title={`Key: ${step.stepKey}`}
        >
          {props.name ?? step.stepKey}
          {props.iteration ? (
            <span className="ml-1.5 font-normal text-muted-foreground">
              {props.iteration}
            </span>
          ) : null}
        </span>
        <span className="flex min-w-0 items-center gap-1.5 text-xs text-muted-foreground">
          {meta.logoUrl ? (
            <img
              src={meta.logoUrl}
              alt=""
              title={meta.subtitle}
              className="h-3.5 w-3.5"
            />
          ) : null}
          <span className="truncate">
            {meta.logoUrl
              ? meta.displayName
              : `${meta.subtitle}: ${meta.displayName}`}
          </span>
        </span>
        {step.port && step.port !== "next" ? (
          <span className="shrink-0 rounded bg-muted px-1.5 text-[11px] text-muted-foreground">
            took {step.port}
          </span>
        ) : null}
        <TimelineBar span={props.span} tone={toneOf(STEP_TONE, step.status)} />
      </button>
      {open ? (
        <div className="space-y-2 pb-3 pl-10 pr-3">
          {step.error ? <StepError error={step.error} /> : null}
          {step.status === "SKIPPED" ? (
            <p className="text-xs text-muted-foreground">
              The run never reached this step.
            </p>
          ) : props.dataError ? (
            <p className="text-xs text-wf-warn">
              Couldn't load what this step received and produced.
              <span className="mt-0.5 block opacity-80">{props.dataError}</span>
            </p>
          ) : props.dataPending ? (
            <p className="text-xs text-muted-foreground">Loading step data…</p>
          ) : (
            <div className="grid items-start gap-2 md:grid-cols-2">
              <DataViewer label="Received" value={step.input} />
              <DataViewer
                label="Produced"
                value={step.output}
                root={`steps.${step.stepKey}.output`}
                emptyText={
                  step.status === "FAILED"
                    ? "Nothing, the step failed"
                    : undefined
                }
              />
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
}

export const TRIGGER_LABEL: Record<string, string> = {
  manual: "Manual",
  schedule: "Schedule",
  webhook: "Webhook",
  "document-event": "Document change",
  piece: "Piece trigger",
  rerun: "Rerun",
};

export function triggerLabel(kind: string): string {
  // A piece run's kind names its trigger; name it as the workflow list does.
  if (kind.startsWith("piece:")) {
    const trigger = triggerOfKind(kind);
    return describeTrigger({
      pieceName: trigger.pieceName,
      triggerName: trigger.name,
      config: null,
    });
  }
  return TRIGGER_LABEL[kind] ?? formatTrigger(kind);
}

// "Step \"ping\" failed: …" reads better with the step's own name.
function describeRunError(error: string, names: Map<string, string>): string {
  return error.replace(/^Step "([^"]+)" failed: /, (whole, key: string) => {
    const name = names.get(key);
    return name ? `${name} failed: ` : whole;
  });
}

// What started the run, drawn as the first row of its step list.
function TriggerRow(props: { run: RunRecord }) {
  const { run } = props;
  const [open, setOpen] = useState(false);
  const payload = stringify(run.triggerPayload);
  const hasPayload = payload !== "" && payload !== "null" && payload !== "{}";
  return (
    <div role="listitem">
      <button
        type="button"
        aria-expanded={hasPayload ? open : undefined}
        disabled={!hasPayload}
        className="flex w-full items-center gap-3 px-3 py-2 text-left text-[13px] enabled:hover:bg-accent/60 focus-visible:bg-accent/60 focus-visible:outline-none"
        onClick={() => setOpen((value) => !value)}
      >
        <Icon
          name="chevron"
          className={`h-3.5 w-3.5 text-muted-foreground transition-transform ${open ? "rotate-90" : ""} ${hasPayload ? "" : "invisible"}`}
        />
        <StatusText
          tone="ok"
          status="FIRED"
          className="w-24 shrink-0 text-xs"
        />
        <span className="shrink-0 font-medium text-foreground">Trigger</span>
        <span className="truncate text-xs text-muted-foreground">
          {triggerLabel(run.triggerKind)}
        </span>
        {!hasPayload ? (
          <span className="shrink-0 text-[11px] text-muted-foreground">
            No payload
          </span>
        ) : null}
        <span className="ml-auto flex shrink-0 items-center gap-2">
          <span aria-hidden className="relative hidden h-1.5 w-40 sm:block">
            <span className="absolute inset-y-0 left-0 w-1 rounded-full bg-wf-ok" />
          </span>
          <span className="w-14 text-right text-[11px] tabular-nums text-muted-foreground">
            {new Date(run.startedAt).toLocaleTimeString([], {
              hour: "2-digit",
              minute: "2-digit",
              second: "2-digit",
              hour12: false,
            })}
          </span>
        </span>
      </button>
      {open ? (
        <div className="pb-3 pl-10 pr-3">
          <DataViewer
            label="Payload"
            value={run.triggerPayload}
            root="trigger.payload"
          />
        </div>
      ) : null}
    </div>
  );
}

function RunDetail(props: {
  run: RunRecord;
  names: Map<string, string>;
  onChanged: () => void;
}) {
  const { names } = props;
  const { rerunRun } = useRuntimeActions();
  // The listing leaves step input and output out; the open run reads them.
  const full = useRunQuery(props.run.id, { pollMs: DETAIL_POLL_MS });
  const run = full.data ?? props.run;
  const dataPending = full.data === undefined && full.status === "pending";
  const dataError =
    full.status === "error"
      ? full.error instanceof Error
        ? full.error.message
        : String(full.error)
      : null;
  // Iterations are timed on the run's scale, keyed by their path.
  const timeline = runTimeline({
    ...run,
    steps: [
      ...run.steps,
      ...(run.iterations ?? []).map((step) => ({
        ...step,
        stepId: step.path!,
      })),
    ],
  });
  // A loop body step is shown by its iterations, not its last one again.
  const iterated = new Set((run.iterations ?? []).map((step) => step.stepId));
  const [rerunning, setRerunning] = useState(false);
  const [rerunError, setRerunError] = useState<string | null>(null);
  return (
    <div className="space-y-3 bg-muted/40 px-4 py-4">
      {run.error ? (
        <p className="rounded-md bg-wf-fail/10 px-3 py-2 text-[13px] text-wf-fail">
          {describeRunError(run.error, names)}
        </p>
      ) : null}
      {run.waitpoints ? (
        <RunWaitpoints
          waitpoints={run.waitpoints}
          names={names}
          steps={run.steps}
          onChanged={props.onChanged}
        />
      ) : null}
      {run.warningNotes.length > 0 ? (
        <ul
          aria-label="Run warnings"
          className="space-y-1 rounded-md bg-wf-warn/10 px-3 py-2 text-[13px] text-wf-warn"
        >
          {run.warningNotes.map((note) => (
            <li key={note}>{note}</li>
          ))}
        </ul>
      ) : null}
      <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-xs text-muted-foreground">
        <span>
          Run <span className="font-mono">{run.id.slice(0, 8)}</span>
        </span>
        <span>Started {formatAbsolute(run.startedAt)}</span>
        {run.rerunOf ? (
          <span>
            Resumes <span className="font-mono">{run.rerunOf.slice(0, 8)}</span>
          </span>
        ) : null}
        {canRerun(run) ? (
          <Button
            className="ml-auto"
            disabled={rerunning}
            onClick={() => {
              setRerunning(true);
              setRerunError(null);
              rerunRun(run.id)
                .then((result) => setRerunError(result.error))
                .catch((error: unknown) =>
                  setRerunError(
                    error instanceof Error ? error.message : String(error),
                  ),
                )
                .finally(() => {
                  setRerunning(false);
                  props.onChanged();
                });
            }}
          >
            <Icon name="retry" className="h-3.5 w-3.5" />
            {rerunning ? "Rerunning…" : "Rerun from failed step"}
          </Button>
        ) : null}
        {rerunError ? <span className="text-wf-fail">{rerunError}</span> : null}
        {run.status === "WAITING" ? (
          <span className="ml-auto flex items-center gap-2">
            <CancelRunButton run={run} onChanged={props.onChanged} />
          </span>
        ) : null}
      </div>
      <div
        role="list"
        aria-label="Steps of this run"
        className="overflow-hidden rounded-md border border-solid border-border bg-card"
      >
        <TriggerRow run={run} />
        {run.steps.map((step) => (
          <Fragment key={step.stepId + step.stepKey}>
            {iterated.has(step.stepId) ? null : (
              <StepRow
                step={step}
                name={names.get(step.stepKey)}
                span={timeline.get(step.stepId)}
                dataPending={dataPending}
                dataError={dataError}
              />
            )}
            {loopIterations(run, step.stepId).map((iteration) => (
              <StepRow
                key={iteration.path}
                step={iteration}
                name={names.get(iteration.stepKey)}
                iteration={iterationLabel(iteration.path!)}
                span={timeline.get(iteration.path!)}
                dataPending={dataPending}
                dataError={dataError}
              />
            ))}
          </Fragment>
        ))}
        {run.steps.length === 0 ? (
          <p className="border-t border-solid border-border px-3 py-2 pl-10 text-xs text-muted-foreground">
            No steps ran.
          </p>
        ) : null}
        {cappedIterationsNote(run) ? (
          <p className="border-t border-solid border-border px-3 py-2 pl-10 text-xs text-muted-foreground">
            {cappedIterationsNote(run)}
          </p>
        ) : null}
      </div>
    </div>
  );
}

function SortHeader(props: {
  label: string;
  active: boolean;
  descending: boolean;
  onClick: () => void;
  className?: string;
}) {
  return (
    <th scope="col" className={props.className}>
      <button
        type="button"
        className={`flex items-center gap-1 hover:text-foreground ${props.active ? "text-foreground" : ""}`}
        onClick={props.onClick}
      >
        {props.label}
        <span aria-hidden className={props.active ? "" : "opacity-0"}>
          {props.descending ? "↓" : "↑"}
        </span>
      </button>
    </th>
  );
}

export function RunsTable(props: {
  runs: RunRecord[];
  showWorkflow: boolean;
  onChanged: () => void;
}) {
  // Filters live in the URL (replaced, not pushed); the search box keeps its
  // own state so typing never waits on a navigation.
  const [query, setQuery] = useSearchParamDraft(RUNS_PARAMS.query);
  const [status, setStatusParam] = useSearchParam<StatusFilter>(
    RUNS_PARAMS.status,
    "ALL",
    STATUS_FILTERS,
  );
  const setStatus = (value: StatusFilter) =>
    setStatusParam(value, { replace: true });
  const [workflow, setWorkflowParam] = useSearchParam<string>(
    RUNS_PARAMS.workflow,
    "ALL",
  );
  const setWorkflow = (value: string) =>
    setWorkflowParam(value, { replace: true });
  const [trigger, setTriggerParam] = useSearchParam<string>(
    RUNS_PARAMS.trigger,
    "ALL",
  );
  const setTrigger = (value: string) =>
    setTriggerParam(value, { replace: true });
  const setParams = useSetSearchParams();
  const [sort, setSort] = useState<SortKey>("startedAt");
  const [descending, setDescending] = useState(true);
  const [expanded, setExpanded] = useState<string | null>(null);
  // Each run's chain starts at its workflow's trigger block.
  const documents = useWorkflowDocumentsInSelectedDrive() ?? [];
  const triggerBlocks = new Map(
    documents.map((document) => {
      const trigger = document.state.global.trigger;
      return [document.header.id, trigger ? triggerBlock(trigger) : undefined];
    }),
  );
  // Step names by key, per workflow; a run of an older version falls back
  // to the keys it recorded.
  const stepNames = new Map(
    documents.map((document) => [
      document.header.id,
      new Map(
        document.state.global.steps.map((step) => [
          step.key,
          step.name || step.key,
        ]),
      ),
    ]),
  );
  // Piece logos and names arrive with the catalog.
  usePieceLogos();

  const workflowOptions = useMemo(
    () =>
      [...new Map(props.runs.map((run) => [run.workflowId, run.workflowName]))]
        .map(([id, name]) => ({ id, name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    [props.runs],
  );
  const triggerOptions = useMemo(
    () => [...new Set(props.runs.map((run) => run.triggerKind))].sort(),
    [props.runs],
  );

  // Everything except the status filter, so the status counts describe what
  // picking each one would actually show.
  const scoped = useMemo(() => {
    const needle = query.trim().toLowerCase();
    return props.runs.filter((run) => {
      if (workflow !== "ALL" && run.workflowId !== workflow) return false;
      if (trigger !== "ALL" && run.triggerKind !== trigger) return false;
      if (!needle) return true;
      return (
        run.workflowName.toLowerCase().includes(needle) ||
        run.id.toLowerCase().includes(needle) ||
        (run.error?.toLowerCase().includes(needle) ?? false) ||
        run.steps.some((step) => step.stepKey.toLowerCase().includes(needle))
      );
    });
  }, [props.runs, query, workflow, trigger]);

  const counts = useMemo(
    () => ({
      ALL: scoped.length,
      RUNNING: scoped.filter((run) => run.status === "RUNNING").length,
      WAITING: scoped.filter((run) => run.status === "WAITING").length,
      SUCCEEDED: scoped.filter((run) => run.status === "SUCCEEDED").length,
      FAILED: scoped.filter((run) => run.status === "FAILED").length,
    }),
    [scoped],
  );

  const visible = useMemo(() => {
    const rows = scoped.filter(
      (run) => status === "ALL" || run.status === status,
    );
    const direction = descending ? -1 : 1;
    return [...rows].sort((a, b) => {
      if (sort === "duration") {
        // An unfinished run has no duration yet; keep those together.
        const left = durationMs(a.startedAt, a.endedAt) ?? Infinity;
        const right = durationMs(b.startedAt, b.endedAt) ?? Infinity;
        return (left - right) * direction;
      }
      return (
        (new Date(a.startedAt).getTime() - new Date(b.startedAt).getTime()) *
        direction
      );
    });
  }, [scoped, status, sort, descending]);

  const filtered = query.trim() || workflow !== "ALL" || trigger !== "ALL";
  const sortBy = (key: SortKey) => {
    if (key === sort) {
      setDescending((value) => !value);
      return;
    }
    setSort(key);
    setDescending(true);
  };

  return (
    <div>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <div className="flex h-8 items-center gap-0.5 rounded-md bg-muted p-0.5">
          {STATUS_FILTERS.map((option) => (
            <button
              key={option}
              type="button"
              aria-pressed={status === option}
              className={`h-7 rounded px-2.5 text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
                status === option
                  ? "bg-card font-medium text-foreground shadow-sm"
                  : "text-muted-foreground hover:text-foreground"
              }`}
              onClick={() => setStatus(option)}
            >
              {option === "ALL" ? "All" : statusLabel(option)}
              <span className="ml-1.5 tabular-nums text-muted-foreground">
                {counts[option]}
              </span>
            </button>
          ))}
        </div>
        <input
          type="search"
          className={`${CONTROL} w-48`}
          placeholder="Search runs"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {props.showWorkflow && workflowOptions.length > 1 ? (
          <div className="w-44">
            <Select
              value={workflow}
              options={[
                { value: "ALL", label: "Every workflow" },
                ...workflowOptions.map((option) => ({
                  value: option.id,
                  label: option.name,
                })),
              ]}
              onChange={setWorkflow}
            />
          </div>
        ) : null}
        {triggerOptions.length > 1 ? (
          <div className="w-40">
            <Select
              value={trigger}
              options={[
                { value: "ALL", label: "Every trigger" },
                ...triggerOptions.map((option) => ({
                  value: option,
                  label: triggerLabel(option),
                })),
              ]}
              onChange={setTrigger}
            />
          </div>
        ) : null}
        {filtered ? (
          <button
            type="button"
            className="text-[13px] text-muted-foreground underline underline-offset-2 hover:text-foreground"
            onClick={() => {
              setParams(
                {
                  [RUNS_PARAMS.query]: undefined,
                  [RUNS_PARAMS.workflow]: undefined,
                  [RUNS_PARAMS.trigger]: undefined,
                },
                { replace: true },
              );
            }}
          >
            Clear filters
          </button>
        ) : null}
        <span className="ml-auto text-xs tabular-nums text-muted-foreground">
          {visible.length} of {props.runs.length} runs
        </span>
      </div>

      <div className="overflow-x-auto rounded-lg border border-solid border-border bg-card">
        <table className="w-full border-collapse text-left">
          <thead>
            <tr className="border-b border-solid border-border text-xs font-medium text-muted-foreground">
              <th scope="col" className="px-3 py-2.5 font-medium">
                Status
              </th>
              {props.showWorkflow ? (
                <th scope="col" className="px-3 py-2.5 font-medium">
                  Workflow
                </th>
              ) : null}
              <th scope="col" className="px-3 py-2.5 font-medium">
                Trigger
              </th>
              <SortHeader
                label="Started"
                className="px-3 py-2.5 font-medium"
                active={sort === "startedAt"}
                descending={descending}
                onClick={() => sortBy("startedAt")}
              />
              <SortHeader
                label="Duration"
                className="px-3 py-2.5 font-medium"
                active={sort === "duration"}
                descending={descending}
                onClick={() => sortBy("duration")}
              />
              <th scope="col" className="px-3 py-2.5 font-medium">
                Steps
              </th>
              <th scope="col" className="w-8 px-3 py-2">
                <span className="sr-only">Details</span>
              </th>
            </tr>
          </thead>
          <tbody>
            {visible.length === 0 ? (
              <tr>
                <td
                  colSpan={props.showWorkflow ? 7 : 6}
                  className="px-3 py-8 text-center text-[13px] text-muted-foreground"
                >
                  No runs match these filters.
                </td>
              </tr>
            ) : (
              visible.map((run) => {
                const open = expanded === run.id;
                return (
                  <Fragment key={run.id}>
                    <tr
                      className={`cursor-pointer border-b border-solid border-border text-[13px] last:border-b-0 ${
                        open ? "bg-muted/40" : "hover:bg-accent/60"
                      }`}
                      onClick={() => setExpanded(open ? null : run.id)}
                    >
                      <td className="px-3 py-2.5">
                        <StatusText
                          tone={runTone(run)}
                          status={run.status}
                          label={runStatusLabel(run)}
                        />
                      </td>
                      {props.showWorkflow ? (
                        <td className="max-w-48 truncate px-3 py-2.5 font-medium text-foreground">
                          {run.workflowName}
                        </td>
                      ) : null}
                      <td className="px-3 py-2.5 text-muted-foreground">
                        {triggerLabel(run.triggerKind)}
                        <span className="ml-1.5 text-xs text-muted-foreground/70">
                          v{run.workflowVersion}
                        </span>
                      </td>
                      <td
                        className="whitespace-nowrap px-3 py-2.5 tabular-nums text-muted-foreground"
                        title={formatAbsolute(run.startedAt)}
                      >
                        {formatWhen(run.startedAt)}
                      </td>
                      <td className="whitespace-nowrap px-3 py-2.5 tabular-nums text-muted-foreground">
                        {formatDuration(run.startedAt, run.endedAt)}
                      </td>
                      <td className="px-3 py-2">
                        <MiniChain
                          links={runLinks(
                            run,
                            triggerBlocks.get(run.workflowId),
                          )}
                        />
                      </td>
                      <td className="px-3 py-2.5">
                        <button
                          type="button"
                          aria-expanded={open}
                          aria-label={`${open ? "Hide" : "Show"} steps of the run started ${formatAbsolute(run.startedAt)}`}
                          className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                          onClick={(event) => {
                            event.stopPropagation();
                            setExpanded(open ? null : run.id);
                          }}
                        >
                          <Icon
                            name="chevron"
                            className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-90" : ""}`}
                          />
                        </button>
                      </td>
                    </tr>
                    {open ? (
                      <tr>
                        <td
                          colSpan={props.showWorkflow ? 7 : 6}
                          className="border-b border-solid border-border p-0"
                        >
                          <RunDetail
                            run={run}
                            names={stepNames.get(run.workflowId) ?? new Map()}
                            onChanged={props.onChanged}
                          />
                        </td>
                      </tr>
                    ) : null}
                  </Fragment>
                );
              })
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}
