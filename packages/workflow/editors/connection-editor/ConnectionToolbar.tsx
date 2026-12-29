// Connection identity and state, in the same shape as the workflow editor's
// toolbar: name, connector, status, and the one destructive action.
import { useState } from "react";
import type { Connection } from "document-models/connection";
import { isReactorConnectorId } from "document-models/connection";
import { useSignInGate } from "../workflow-editor/reactor-hooks.js";
import { SignInPrompt } from "../workflow-editor/ui/SignInPrompt.js";
import type { ConnectionCheckResult } from "../workflow-editor/runtime-client.js";
import {
  usePieceCatalog,
  useRuntimeActions,
} from "../workflow-editor/runtime-context.js";
import { packageFromConnectorId } from "./piece-auth.js";
import { Button } from "../shared/controls.js";
import { Icon } from "../shared/icons.js";
import { formatWhen } from "../workflow-studio/components/run-format.js";
import { CONNECTION_STATUS_LABEL, CONNECTION_STATUS_STYLES } from "./status.js";
import type { GlobalStateOf } from "document-model";

type ConnectionState = GlobalStateOf<typeof Connection>;

// Runs the piece's own check server-side; the outcome lands on the document.
function useConnectionTest(connectionId: string) {
  const [testing, setTesting] = useState(false);
  const [result, setResult] = useState<ConnectionCheckResult | null>(null);
  const { checkConnection } = useRuntimeActions();
  const test = () => {
    setTesting(true);
    setResult(null);
    checkConnection(connectionId)
      .then(setResult)
      .catch((error: unknown) =>
        setResult({
          ok: false,
          detail: error instanceof Error ? error.message : String(error),
          accountLabel: null,
        }),
      )
      .finally(() => setTesting(false));
  };
  return { testing, result, test };
}

export function ConnectionToolbar(props: {
  connectionId: string;
  // Enabled workflows that stop working if this is revoked.
  enabledDependents: number;
  state: ConnectionState;
  onRename: (name: string) => void;
  onSetStatus: (status: "OK" | "REVOKED") => void;
  onDelete: () => void;
}) {
  const { state } = props;
  // Shared with the form below through the editor's query cache.
  const catalog = usePieceCatalog().data;

  const packageName = packageFromConnectorId(state.connectorId);
  const piece = catalog?.find((entry) => entry.name === packageName);
  const revoked = state.status === "REVOKED";
  const { testing, result, test } = useConnectionTest(props.connectionId);
  const reactor = isReactorConnectorId(state.connectorId);
  const gate = useSignInGate();
  const signInFirst = reactor && gate.required;

  return (
    <header className="mb-8 flex flex-wrap items-start gap-4">
      <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-xl border border-solid border-foreground/10 bg-white">
        {piece?.logoUrl ? (
          <img src={piece.logoUrl} alt="" className="h-8 w-8 object-contain" />
        ) : (
          <Icon name="link" className="h-6 w-6 text-neutral-500" />
        )}
      </div>
      <div className="min-w-0 flex-1">
        <input
          key={state.name}
          className="-mx-1.5 w-full max-w-md rounded-md border border-solid border-transparent bg-transparent px-1.5 text-xl font-semibold tracking-tight text-foreground hover:border-foreground/15 focus:border-ring focus:outline-none focus:ring-2 focus:ring-ring/25"
          defaultValue={state.name}
          placeholder="Untitled connection"
          spellCheck={false}
          aria-label="Connection name"
          onKeyDown={(event) => {
            if (event.key === "Enter") event.currentTarget.blur();
          }}
          onBlur={(event) => {
            const name = event.target.value.trim();
            if (name && name !== state.name) props.onRename(name);
          }}
        />
        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-muted-foreground">
          <span
            className={`rounded-full px-2 py-0.5 text-xs font-medium ${CONNECTION_STATUS_STYLES[state.status]}`}
          >
            {reactor && state.status === "OK"
              ? "Checked"
              : CONNECTION_STATUS_LABEL[state.status]}
          </span>
          <span>
            {reactor
              ? "Powerhouse documents"
              : (piece?.displayName ?? (packageName || "No service picked"))}
            {state.accountLabel ? (
              <>
                {" "}
                as{" "}
                <span className="font-medium text-foreground">
                  {state.accountLabel}
                </span>
              </>
            ) : null}
          </span>
        </p>
        <p
          className="mt-1 text-xs text-muted-foreground"
          title={
            state.lastCheckedAt
              ? new Date(state.lastCheckedAt).toLocaleString()
              : undefined
          }
        >
          {state.lastCheckedAt
            ? `Last checked ${formatWhen(state.lastCheckedAt)}`
            : "Never checked"}
        </p>
      </div>
      <div className="flex items-center gap-2">
        <Button size="sm" variant="danger" onClick={props.onDelete}>
          Delete
        </Button>
        <Button
          size="sm"
          title={
            !revoked && props.enabledDependents > 0
              ? `${props.enabledDependents} enabled ${props.enabledDependents === 1 ? "workflow stops" : "workflows stop"} working while it's revoked`
              : undefined
          }
          onClick={() => props.onSetStatus(revoked ? "OK" : "REVOKED")}
        >
          {revoked ? "Reactivate" : "Revoke"}
        </Button>
        <Button
          size="sm"
          variant="primary"
          disabled={testing || revoked || !packageName || signInFirst}
          onClick={test}
        >
          <Icon name="check" className="h-3.5 w-3.5" />
          {reactor
            ? testing
              ? "Checking…"
              : "Check connection"
            : testing
              ? "Testing…"
              : "Test connection"}
        </Button>
      </div>
      {signInFirst ? (
        <div className="w-full">
          <SignInPrompt
            gate={gate}
            reason="Sign in to check this connection."
          />
        </div>
      ) : null}
      {result ? (
        <p
          role="status"
          className={`flex w-full items-start gap-2 rounded-md px-3 py-2 text-xs ${
            result.ok ? "bg-wf-ok/10 text-wf-ok" : "bg-wf-fail/10 text-wf-fail"
          }`}
        >
          <Icon
            name={result.ok ? "check" : "alert"}
            className="mt-px h-3.5 w-3.5"
          />
          <span className="min-w-0 break-words">
            {result.ok
              ? reactor
                ? result.detail
                : `It works${result.accountLabel ? `, signed in as ${result.accountLabel}` : ""}.`
              : result.detail}
          </span>
        </p>
      ) : null}
    </header>
  );
}
