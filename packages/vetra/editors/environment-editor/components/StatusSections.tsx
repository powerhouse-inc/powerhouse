import {
  BUILDER_ACTION_TYPES,
  statusOf,
  type EnvironmentState,
} from "../../../document-models/environment/index.js";
import { useEnvironmentHost } from "../host-slot.js";
import { Section } from "./fields.js";

/** The operation of a document as the editor reads it: an id and the action's type. */
export type OperationOf = { id: string; action: { type: string } };

/** The address, the status, the phase, what runs and what is being rolled out. */
export function StatusSection({ state }: { state: EnvironmentState }) {
  const { labsDomain } = useEnvironmentHost();
  const { rollout } = state;
  const address = labsDomain
    ? `https://${state.subdomain}.${labsDomain}`
    : state.subdomain;
  return (
    <Section title="Status">
      <p className="text-lg font-semibold">{state.name || "New environment"}</p>
      <p className="text-sm">{address}</p>
      <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">Status</dt>
        <dd>{statusOf(state)}</dd>
        <dt className="text-muted-foreground">Phase</dt>
        <dd>{rollout.phase}</dd>
        {rollout.waitingFor && (
          <>
            <dt className="text-muted-foreground">Waiting for</dt>
            <dd>{rollout.waitingFor}</dd>
          </>
        )}
        <dt className="text-muted-foreground">Running</dt>
        <dd>{rollout.running ? rollout.running.version : "Nothing yet"}</dd>
        {rollout.target && (
          <>
            <dt className="text-muted-foreground">Rolling out</dt>
            <dd>{rollout.target.version}</dd>
          </>
        )}
        {rollout.failed && (
          <>
            <dt className="text-muted-foreground">Last failure</dt>
            <dd>
              {rollout.failed.version}: {rollout.failed.message}
            </dd>
          </>
        )}
      </dl>
    </Section>
  );
}

/** What Labs said about each operation a builder wrote; one without a verdict is pending. */
export function VerdictsSection({
  state,
  operations,
}: {
  state: EnvironmentState;
  operations: readonly OperationOf[];
}) {
  const builder = operations.filter((op) =>
    BUILDER_ACTION_TYPES.has(op.action.type),
  );
  if (builder.length === 0) return null;
  return (
    <Section title="Changes">
      <ul className="space-y-1 text-sm">
        {builder.map((op) => {
          const verdict = state.verdicts.find((v) => v.operationId === op.id);
          return (
            <li key={op.id} className="flex gap-2">
              <span className="font-medium">{op.action.type}</span>
              {verdict === undefined ? (
                <span className="text-warning">Pending</span>
              ) : verdict.accepted ? (
                <span className="text-success">Accepted</span>
              ) : (
                <span className="text-destructive">
                  Refused{verdict.reason ? `: ${verdict.reason}` : ""}
                </span>
              )}
            </li>
          );
        })}
      </ul>
    </Section>
  );
}
