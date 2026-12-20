import {
  dispatchActions,
  useDocumentOperations,
  useDocumentsByIds,
  useRenownAuth,
} from "@powerhousedao/reactor-browser";
import {
  deleteNode,
  type FileNode,
  type Node,
} from "@powerhousedao/shared/document-drive";
import { Suspense, useMemo, useState } from "react";
import { findLayoutFolder } from "../../drive-layout/index.js";
import {
  EnvironmentV2,
  statusOf,
  isTag,
  isVersion,
  nameProblem,
  previewNameProblem,
  type EnvironmentState,
  type EnvironmentStatus,
} from "../../document-models/environment/index.js";
import {
  buttonClass,
  Field,
  inputClass,
  Problem,
} from "../environment-editor/components/fields.js";
import { useEnvironmentHost } from "../environment-editor/host-slot.js";
import type { CreateDocumentInput } from "./Explorer.js";
import { Light, type Tone } from "./lights.js";

export const ENVIRONMENT_DOCUMENT_TYPE = "vetra-labs/environment";
export const NO_PACKAGE_NAME = "This drive has no package name yet.";
const COULD_NOT_CREATE = "The environment could not be created.";
const COULD_NOT_CREATE_WHY = "The environment could not be created: ";
export const SIGN_IN_TO_CREATE = "Sign in to create an environment.";

const { actions } = EnvironmentV2;
// The action type `actions.create` makes.
const CREATE_TYPE = "CREATE";
const SIZES = ["SMALL", "MEDIUM", "LARGE"] as const;
// The version of the Environment model a new document is made with.
const MODEL_VERSION = 2;

type Standing = "Pending" | "Refused" | "Admitted";
type OperationLike = { id: string; action: { type: string } };
type EnvironmentDocument = {
  header: { id: string };
  state: { global: EnvironmentState };
  operations: { global: readonly OperationLike[] };
};
// The create is the document's first global operation: the first page holds it.
const CREATE_PAGE = 10;

/** An environment is admitted by Labs, refused by a verdict on its create, or pending. */
function standingOf(
  state: EnvironmentState,
  operations: readonly OperationLike[],
): Standing {
  if (state.admitted) return "Admitted";
  const create = operations.find((op) => op.action.type === CREATE_TYPE);
  const verdict = create
    ? state.verdicts.find((v) => v.operationId === create.id)
    : undefined;
  return verdict && !verdict.accepted ? "Refused" : "Pending";
}

/** The kind of follow a value names: a tag such as `latest`, or a version; null when neither. */
function followKindOf(value: string): "TAG" | "VERSION" | null {
  if (isTag(value)) return "TAG";
  if (isVersion(value)) return "VERSION";
  return null;
}

export type EnvironmentsPageProps = {
  /** The drive the environments live in. */
  driveId: string;
  nodes: readonly Node[];
  packageName?: string;
  /** Creates a document in the layout folder of its type. */
  createInFolder: (input: CreateDocumentInput) => Promise<Node | undefined>;
  onOpenDocument: (nodeId: string) => void;
  /** Called with the node of an environment this page created. */
  onCreated: (node: Node) => void;
};

/** The Environment documents of the drive, and a form for a new one. */
export function EnvironmentsPage({
  nodes,
  driveId,
  packageName,
  createInFolder,
  onOpenDocument,
  onCreated,
}: EnvironmentsPageProps) {
  const files = useMemo(() => {
    const folder = findLayoutFolder(nodes, "deploy/environments");
    return nodes
      .filter((node): node is FileNode => node.kind === "file")
      .filter(
        (node) =>
          node.documentType === ENVIRONMENT_DOCUMENT_TYPE &&
          folder !== undefined &&
          node.parentFolder === folder.id,
      );
  }, [nodes]);
  const [adding, setAdding] = useState(false);

  return (
    <section
      aria-label="Deploy · Environments"
      data-stage-page="environments"
      className="mx-auto w-full max-w-5xl space-y-4 px-10 py-8"
    >
      <div className="flex items-center justify-between">
        <h1 className="text-xl font-semibold">Deploy · Environments</h1>
        <button
          type="button"
          className={buttonClass}
          onClick={() => setAdding(true)}
        >
          New environment
        </button>
      </div>
      {adding ? (
        <NewEnvironmentForm
          driveId={driveId}
          packageName={packageName}
          createInFolder={createInFolder}
          onCreated={(node) => {
            setAdding(false);
            onCreated(node);
          }}
        />
      ) : null}
      <Suspense fallback={null}>
        <EnvironmentList files={files} onOpenDocument={onOpenDocument} />
      </Suspense>
    </section>
  );
}

function EnvironmentList({
  files,
  onOpenDocument,
}: {
  files: readonly Node[];
  onOpenDocument: (nodeId: string) => void;
}) {
  const ids = useMemo(() => files.map((file) => file.id), [files]);
  const documents = useDocumentsByIds(ids) as unknown as EnvironmentDocument[];
  if (files.length === 0)
    return (
      <p className="text-sm text-muted-foreground">No environments yet.</p>
    );
  return (
    <ul className="divide-y divide-border rounded-lg border border-border bg-card">
      {files.map((file) => (
        <EnvironmentRow
          key={file.id}
          file={file}
          document={documents.find((d) => d.header.id === file.id)}
          onOpenDocument={onOpenDocument}
        />
      ))}
    </ul>
  );
}

type Shown = { tone: Tone; label: string };

/** Before Labs admits it: its standing. After: what it is doing. */
function shownOf(state: EnvironmentState, standing: Standing): Shown {
  if (standing === "Refused") return { tone: "bad", label: "Refused by Labs" };
  if (standing === "Pending") return { tone: "off", label: "Waiting for Labs" };
  const shown: Record<EnvironmentStatus, Shown> = {
    CREATING: { tone: "busy", label: "Starting" },
    RUNNING: { tone: "lit", label: "Running" },
    UPDATING: { tone: "busy", label: "Updating" },
    FAILED: { tone: "bad", label: "Failed" },
    STOPPED: { tone: "off", label: "Stopped" },
    REMOVING: { tone: "off", label: "Removing" },
  };
  const status = statusOf(state);
  // Labs holds it back (nothing released yet, an image not in Harbor):
  // nothing is under way, so it says Waiting, not Starting.
  if (status === "CREATING" && state.rollout.waitingFor)
    return { tone: "off", label: "Waiting" };
  return shown[status];
}

/** What runs, or what it runs and what it is moving to. */
function versionsOf(state: EnvironmentState): string | undefined {
  const { phase, running, target } = state.rollout;
  if (phase !== "IDLE" && target && target.version !== running?.version)
    return running ? `${running.version} to ${target.version}` : target.version;
  return running?.version;
}

const followOf = (state: EnvironmentState) =>
  state.follow.kind === "TAG"
    ? `Follows ${state.follow.value}`
    : `Pinned to ${state.follow.value}`;

/**
 * One environment: its light, what it runs and follows, and its address once
 * Labs admits it. The document cache serves a document's state without its
 * operations, so the create comes from the operations cache; where that
 * serves none, from the document.
 */
function EnvironmentRow({
  file,
  document,
  onOpenDocument,
}: {
  file: Node;
  document: EnvironmentDocument | undefined;
  onOpenDocument: (nodeId: string) => void;
}) {
  const { labsDomain } = useEnvironmentHost();
  const { operations } = useDocumentOperations(file.id, "global", {
    limit: CREATE_PAGE,
  });
  const history =
    operations.length > 0 ? operations : (document?.operations.global ?? []);
  const state = document?.state.global;
  const standing: Standing = state ? standingOf(state, history) : "Pending";
  const shown: Shown = state
    ? shownOf(state, standing)
    : { tone: "off", label: "Waiting for Labs" };
  const versions =
    state && standing === "Admitted" ? versionsOf(state) : undefined;
  const failed = state?.rollout.failed;
  const waitingFor =
    standing === "Admitted" ? state?.rollout.waitingFor : undefined;
  const host =
    labsDomain && state?.subdomain && standing === "Admitted"
      ? `${state.subdomain}.${labsDomain}`
      : undefined;
  return (
    <li className="flex items-center gap-4 px-4 hover:bg-accent/50">
      <button
        type="button"
        onClick={() => onOpenDocument(file.id)}
        className="grid min-w-0 flex-1 grid-cols-[auto_minmax(0,1fr)_9rem_8rem] items-center gap-x-4 gap-y-1 py-3 text-left text-sm focus-visible:outline-2 focus-visible:outline-ring"
      >
        <Light tone={shown.tone} label={shown.label} />
        <span className="min-w-0">
          <span className="block truncate font-medium">
            {state?.name || file.name}
          </span>
          {state ? (
            <span className="block truncate text-xs text-muted-foreground">
              {followOf(state)}
            </span>
          ) : null}
        </span>
        <span>{shown.label}</span>
        <span className="font-mono text-xs text-muted-foreground tabular-nums">
          {versions ?? ""}
        </span>
        {failed ? (
          <span className="col-span-3 col-start-2 text-xs text-destructive">
            {`${failed.version} failed: ${failed.message}`}
          </span>
        ) : waitingFor ? (
          <span className="col-span-3 col-start-2 text-xs text-muted-foreground">
            {waitingFor}
          </span>
        ) : null}
      </button>
      {/* Always there, so every row's columns line up. */}
      <span className="w-56 shrink-0 truncate text-right text-xs">
        {host ? (
          <a
            href={`https://${host}`}
            target="_blank"
            rel="noreferrer"
            className="text-muted-foreground underline-offset-2 hover:text-foreground hover:underline"
          >
            {host}
          </a>
        ) : null}
      </span>
    </li>
  );
}

function NewEnvironmentForm({
  driveId,
  packageName,
  createInFolder,
  onCreated,
}: {
  driveId: string;
  packageName?: string;
  createInFolder: EnvironmentsPageProps["createInFolder"];
  onCreated: (node: Node) => void;
}) {
  const owner = useRenownAuth().address;
  const [host, setHost] = useState("cli");
  const [follow, setFollow] = useState("latest");
  const [name, setName] = useState("");
  const [subdomain, setSubdomain] = useState("");
  const [size, setSize] = useState<(typeof SIZES)[number]>("SMALL");
  const [dedicatedDatabase, setDedicatedDatabase] = useState(false);
  const [busy, setBusy] = useState(false);
  const [failure, setFailure] = useState<string | null>(null);

  if (!owner) return <p className="text-sm">{SIGN_IN_TO_CREATE}</p>;

  const followKind = followKindOf(follow);
  const touched = name !== "" || subdomain !== "";
  const problem =
    nameProblem(name, subdomain) ?? previewNameProblem(name, subdomain);
  const followProblem =
    followKind === null
      ? `${JSON.stringify(follow)} is not a tag or a version.`
      : null;
  const packageProblem = packageName ? null : NO_PACKAGE_NAME;
  const ready =
    problem === null &&
    followProblem === null &&
    packageProblem === null &&
    !busy;

  async function create() {
    if (!ready || followKind === null || !owner || !packageName) return;
    setBusy(true);
    setFailure(null);
    let node: Node | undefined;
    try {
      node = await createInFolder({
        name,
        documentType: ENVIRONMENT_DOCUMENT_TYPE,
        version: MODEL_VERSION,
      });
      if (!node) {
        setFailure(COULD_NOT_CREATE);
        return;
      }
      await dispatchActions(
        actions.create({
          name,
          subdomain,
          owner,
          package: packageName,
          host,
          followKind,
          followValue: follow,
          size,
          dedicatedDatabase,
          at: new Date().toISOString(),
        }),
        node.id,
      );
      onCreated(node);
    } catch (error) {
      console.error(error);
      const reason = error instanceof Error ? error.message : "";
      setFailure(
        reason ? `${COULD_NOT_CREATE_WHY}${reason}` : COULD_NOT_CREATE,
      );
      // A document that never took its create is removed again.
      if (node) {
        const empty = node;
        await dispatchActions(deleteNode({ id: empty.id }), driveId).catch(
          console.error,
        );
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="space-y-3 rounded-md border border-border p-4"
      onSubmit={(event) => {
        event.preventDefault();
        void create();
      }}
    >
      <Field id="new-env-name" label="Name">
        <input
          id="new-env-name"
          className={inputClass}
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </Field>
      <Field id="new-env-subdomain" label="Subdomain">
        <input
          id="new-env-subdomain"
          className={inputClass}
          value={subdomain}
          onChange={(e) => setSubdomain(e.target.value)}
        />
      </Field>
      <Problem text={touched ? problem : null} />
      <Field id="new-env-host" label="Host">
        <input
          id="new-env-host"
          className={inputClass}
          value={host}
          onChange={(e) => setHost(e.target.value)}
        />
      </Field>
      <Field id="new-env-follow" label="Follow">
        <input
          id="new-env-follow"
          className={inputClass}
          value={follow}
          onChange={(e) => setFollow(e.target.value)}
        />
      </Field>
      <Problem text={followProblem} />
      <Problem text={packageProblem} />
      <Problem text={failure} />
      <Field id="new-env-size" label="Size">
        <select
          id="new-env-size"
          className={inputClass}
          value={size}
          onChange={(e) => setSize(e.target.value as (typeof SIZES)[number])}
        >
          {SIZES.map((s) => (
            <option key={s} value={s}>
              {s}
            </option>
          ))}
        </select>
      </Field>
      <label className="flex items-center gap-2 text-sm">
        <input
          type="checkbox"
          checked={dedicatedDatabase}
          onChange={(e) => setDedicatedDatabase(e.target.checked)}
        />
        Database of its own
      </label>
      <button type="submit" className={buttonClass} disabled={!ready}>
        Create
      </button>
    </form>
  );
}
