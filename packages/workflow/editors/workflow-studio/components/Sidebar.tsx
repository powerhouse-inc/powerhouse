// Studio navigation: the drive-wide journal, then the drive's workflows and
// connections. Each row carries its document's status as a dot.
import {
  showDeleteNodeModal,
  useDocumentSafe,
} from "@powerhousedao/reactor-browser";
import type { FileNode } from "@powerhousedao/shared/document-drive";
import {
  useEffect,
  useId,
  useState,
  type KeyboardEvent,
  type ReactNode,
} from "react";
import { errorMessage } from "../../shared/DocumentErrorBoundary.js";
import { CONNECTION_TONE, toneOf, workflowHealth } from "./run-format.js";
import { Icon, StatusDot } from "./ui.js";
import { ApprovalBadge, type PendingApprovals } from "./Waitpoints.js";
import {
  DeleteWorkflowDialog,
  deleteWorkflow,
  WorkflowMenu,
} from "./WorkflowMenu.js";
import type { Workflow } from "document-models/workflow";
import type { DocumentOf } from "document-model";

type WorkflowDocument = DocumentOf<typeof Workflow>;

const WORKFLOW_TYPE = "powerhouse/workflow";

// The drive node name goes stale after renames; the document state is the
// source of truth for both workflow and connection names.
function documentName(document: unknown, fallback: string): string {
  const state = (document as { state?: { global?: { name?: string } } } | null)
    ?.state?.global;
  return state?.name || fallback || "(unnamed)";
}

function documentStatus(document: unknown): {
  status?: string;
  published: boolean;
} {
  const state = (
    document as {
      state?: { global?: { status?: string; published?: unknown } };
    } | null
  )?.state?.global;
  return { status: state?.status, published: Boolean(state?.published) };
}

function Row(props: {
  active: boolean;
  onClick: () => void;
  onKeyDown?: (event: KeyboardEvent) => void;
  keyShortcuts?: string;
  children: ReactNode;
  trailing?: ReactNode;
}) {
  return (
    <div
      className={`group mx-2 flex items-center rounded-md ${
        props.active ? "bg-accent" : "hover:bg-accent/60"
      }`}
    >
      <button
        type="button"
        aria-current={props.active ? "true" : undefined}
        className={`flex min-w-0 grow items-center gap-2.5 rounded-md px-2 py-1.5 text-left text-[13px] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring ${
          props.active ? "font-medium text-foreground" : "text-foreground/80"
        }`}
        onClick={props.onClick}
        onKeyDown={props.onKeyDown}
        aria-keyshortcuts={props.keyShortcuts}
      >
        {props.children}
      </button>
      {props.trailing}
    </div>
  );
}

const ROW_ACTION =
  "flex h-6 w-6 shrink-0 items-center justify-center rounded text-muted-foreground opacity-0 hover:bg-background hover:text-foreground focus-visible:opacity-100 group-hover:opacity-100";

const DELETE_ACTION = `${ROW_ACTION} hover:text-wf-fail`;

// Workflows confirm by their own name; their home folder goes with them.
function DeleteButton(props: { node: FileNode; label: string }) {
  const [confirming, setConfirming] = useState(false);
  const isWorkflow = props.node.documentType === WORKFLOW_TYPE;
  return (
    <>
      <button
        type="button"
        title="Delete"
        aria-label={`Delete ${props.label}`}
        className={DELETE_ACTION}
        onClick={() =>
          isWorkflow ? setConfirming(true) : showDeleteNodeModal(props.node)
        }
      >
        <Icon name="trash" className="h-3.5 w-3.5" />
      </button>
      {confirming ? (
        <DeleteWorkflowDialog
          name={props.label}
          onCancel={() => setConfirming(false)}
          onConfirm={async () => {
            await deleteWorkflow(props.node.id);
            setConfirming(false);
          }}
        />
      ) : null}
    </>
  );
}

// A node can outlive its document (deleted, or unreadable history), so one
// broken node degrades to its drive name plus a warning marker.
function NodeRow(props: {
  node: FileNode;
  lastRunStatus?: string;
  approvals?: number;
  approvalsCapped?: boolean;
  onShowApprovals?: () => void;
  active: boolean;
  onOpen: () => void;
  onEdit?: () => void;
  onKeyDown?: (event: KeyboardEvent) => void;
  keyShortcuts?: string;
}) {
  const { node } = props;
  const { data: document, error } = useDocumentSafe(node.id);
  useEffect(() => {
    if (error !== undefined) {
      console.error(`Failed to load document ${node.id}:`, error);
    }
  }, [error, node.id]);

  if (error !== undefined) {
    return (
      <Row
        active={props.active}
        onClick={props.onOpen}
        onKeyDown={props.onKeyDown}
        keyShortcuts={props.keyShortcuts}
        trailing={
          <span className="mr-1.5 flex shrink-0 items-center">
            <DeleteButton node={node} label={node.name || node.id} />
          </span>
        }
      >
        <span
          className="shrink-0 text-xs text-wf-fail"
          title={`Could not load ${node.id}: ${errorMessage(error)}`}
          aria-hidden
        >
          ⚠
        </span>
        <span className="min-w-0 truncate text-wf-fail">
          {node.name || "(unnamed)"}
        </span>
      </Row>
    );
  }

  const { status, published } = documentStatus(document);
  const isWorkflow = node.documentType === WORKFLOW_TYPE;
  const { tone, label, hollow } = isWorkflow
    ? workflowHealth(status, props.lastRunStatus, published)
    : {
        tone: toneOf(CONNECTION_TONE, status),
        label: status,
        hollow: undefined,
      };
  return (
    <Row
      active={props.active}
      onClick={props.onOpen}
      onKeyDown={props.onKeyDown}
      keyShortcuts={props.keyShortcuts}
      trailing={
        <span className="mr-1.5 flex shrink-0 items-center">
          <ApprovalBadge
            count={props.approvals ?? 0}
            capped={props.approvalsCapped ?? false}
            onClick={props.onShowApprovals}
            className="mr-0.5"
          />
          {props.onEdit ? (
            <button
              type="button"
              title="Open in editor"
              aria-label={`Open ${documentName(document, node.name)} in the editor`}
              className={ROW_ACTION}
              onClick={props.onEdit}
            >
              <Icon name="pencil" className="h-3.5 w-3.5" />
            </button>
          ) : null}
          {isWorkflow && document ? (
            <WorkflowMenu
              subtle
              document={document as WorkflowDocument}
              nodeName={node.name}
            />
          ) : (
            <DeleteButton
              node={node}
              label={documentName(document, node.name)}
            />
          )}
        </span>
      }
    >
      <span title={label} className="flex">
        <StatusDot tone={tone} hollow={hollow} />
      </span>
      <span className="min-w-0 truncate">
        {documentName(document, node.name)}
      </span>
    </Row>
  );
}

function DropLine(props: { edge: "top" | "bottom" }) {
  return (
    <span
      aria-hidden
      className={`pointer-events-none absolute inset-x-3 z-10 h-0.5 rounded-full bg-primary ${
        props.edge === "top" ? "-top-px" : "-bottom-px"
      }`}
    />
  );
}

function Section(props: {
  title: string;
  addLabel: string;
  empty: string;
  nodes: FileNode[];
  lastRuns?: Map<string, string>;
  approvals?: PendingApprovals;
  onShowApprovals?: (node: FileNode) => void;
  activeId?: string | null;
  onOpen: (node: FileNode) => void;
  onEdit?: (node: FileNode) => void;
  onCreate: () => void;
  creating: boolean;
  // Moves the node at `from` to index `to` of the list without it.
  onReorder?: (from: number, to: number) => void;
}) {
  const { onReorder } = props;
  const headingId = useId();
  // `at` is the insertion index among all rows, before the dragged one leaves.
  const [drag, setDrag] = useState<{ from: number; at: number } | null>(null);
  const count = props.nodes.length;
  const drop = (from: number, at: number) => {
    const to = at > from ? at - 1 : at;
    if (to !== from) onReorder?.(from, to);
  };
  const showLine = (at: number) =>
    drag !== null && drag.at === at && at !== drag.from && at !== drag.from + 1;
  return (
    <div className="mt-5" role="group" aria-labelledby={headingId}>
      <div className="mb-1 flex items-center justify-between pl-4 pr-3">
        <h3
          id={headingId}
          className="text-xs font-medium text-muted-foreground"
        >
          {props.title}
        </h3>
        <button
          type="button"
          disabled={props.creating}
          className="flex h-6 w-6 items-center justify-center rounded text-muted-foreground hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-50"
          title={props.addLabel}
          aria-label={props.addLabel}
          onClick={props.onCreate}
        >
          <Icon name="plus" className="h-3.5 w-3.5" />
        </button>
      </div>
      {props.nodes.length === 0 ? (
        <p className="px-4 py-1 text-xs text-muted-foreground">{props.empty}</p>
      ) : (
        <div className="flex flex-col gap-0.5">
          {props.nodes.map((node, i) => (
            <div
              key={node.id}
              className={`relative ${drag?.from === i ? "opacity-50" : ""}`}
              draggable={Boolean(onReorder)}
              onDragStart={(event) => {
                event.dataTransfer.effectAllowed = "move";
                event.dataTransfer.setData("text/plain", node.id);
                setDrag({ from: i, at: i });
              }}
              onDragOver={(event) => {
                if (!drag) return;
                event.preventDefault();
                event.dataTransfer.dropEffect = "move";
                const box = event.currentTarget.getBoundingClientRect();
                const at = event.clientY < box.top + box.height / 2 ? i : i + 1;
                if (at !== drag.at) setDrag({ ...drag, at });
              }}
              onDrop={(event) => {
                event.preventDefault();
                if (drag) drop(drag.from, drag.at);
                setDrag(null);
              }}
              onDragEnd={() => setDrag(null)}
            >
              {showLine(i) ? <DropLine edge="top" /> : null}
              <NodeRow
                node={node}
                lastRunStatus={props.lastRuns?.get(node.id)}
                approvals={props.approvals?.byWorkflow.get(node.id)}
                approvalsCapped={props.approvals?.capped}
                onShowApprovals={
                  props.onShowApprovals
                    ? () => props.onShowApprovals!(node)
                    : undefined
                }
                active={props.activeId === node.id}
                onOpen={() => props.onOpen(node)}
                onEdit={props.onEdit ? () => props.onEdit!(node) : undefined}
                keyShortcuts={
                  onReorder ? "Alt+ArrowUp Alt+ArrowDown" : undefined
                }
                onKeyDown={
                  onReorder
                    ? (event) => {
                        if (!event.altKey) return;
                        if (event.key === "ArrowUp" && i > 0) {
                          event.preventDefault();
                          onReorder(i, i - 1);
                        } else if (event.key === "ArrowDown" && i < count - 1) {
                          event.preventDefault();
                          onReorder(i, i + 1);
                        }
                      }
                    : undefined
                }
              />
              {i === count - 1 && showLine(count) ? (
                <DropLine edge="bottom" />
              ) : null}
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

export function Sidebar(props: {
  workflows: FileNode[];
  connections: FileNode[];
  // Each workflow's latest run status, by workflow id.
  lastRuns: Map<string, string>;
  approvals: PendingApprovals;
  // Opens the waiting list: the drive's, or one workflow's.
  onShowApprovals: (workflowId?: string) => void;
  activeId?: string | null;
  allRunsActive: boolean;
  creating: boolean;
  onShowAllRuns: () => void;
  onReorderWorkflow: (from: number, to: number) => void;
  onOpenWorkflow: (node: FileNode) => void;
  onEditWorkflow: (node: FileNode) => void;
  onOpenConnection: (node: FileNode) => void;
  onCreateWorkflow: () => void;
  onCreateConnection: () => void;
}) {
  return (
    <aside className="max-h-56 w-full shrink-0 overflow-y-auto border-b border-solid border-border bg-muted/50 py-3 md:max-h-none md:w-60 md:border-r md:border-b-0">
      <Row
        active={props.allRunsActive}
        onClick={props.onShowAllRuns}
        trailing={
          <ApprovalBadge
            count={props.approvals.total}
            capped={props.approvals.capped}
            onClick={() => props.onShowApprovals()}
            className="mr-2"
          />
        }
      >
        <Icon name="list" className="text-muted-foreground" />
        <span>Overview</span>
      </Row>
      <Section
        title="Workflows"
        addLabel="New workflow"
        empty="No workflows yet."
        nodes={props.workflows}
        lastRuns={props.lastRuns}
        approvals={props.approvals}
        onShowApprovals={(node) => props.onShowApprovals(node.id)}
        activeId={props.activeId}
        onOpen={props.onOpenWorkflow}
        onEdit={props.onEditWorkflow}
        onCreate={props.onCreateWorkflow}
        onReorder={props.onReorderWorkflow}
        creating={props.creating}
      />
      <Section
        title="Connections"
        addLabel="New connection"
        empty="No connections yet."
        nodes={props.connections}
        activeId={props.activeId}
        onOpen={props.onOpenConnection}
        onCreate={props.onCreateConnection}
        creating={props.creating}
      />
    </aside>
  );
}
