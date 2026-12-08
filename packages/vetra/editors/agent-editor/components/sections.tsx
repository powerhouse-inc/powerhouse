import type { DocumentDispatch } from "@powerhousedao/reactor-browser";
import { camelCase } from "change-case";
import type { ActionOf, GlobalStateOf } from "document-model";
import { generateId } from "document-model";
import { useState } from "react";
import {
  Agent,
  AGENT_ID_PATTERN,
  missingForConfirm,
} from "../../../document-models/agent-module/index.js";
import { StatusPill } from "../../components/index.js";
import {
  subAgentDisplayName,
  type SubAgentCandidate,
} from "../../hooks/useSubAgentCandidates.js";
import {
  AddButton,
  Card,
  ChipList,
  EditableNumber,
  EditableText,
  EmptyHint,
  Field,
  LinkButton,
  Pill,
  RemoveButton,
  Section,
  Select,
} from "../../shared/fields.js";

export type AgentState = GlobalStateOf<typeof Agent>;
type Dispatch = DocumentDispatch<ActionOf<typeof Agent>>;
type SectionProps = {
  state: AgentState;
  dispatch: Dispatch;
  readOnly: boolean;
};

const { actions } = Agent;

/** The agent id the editor derives from a name: `My Agent 2` becomes `my-agent-2`. */
export function deriveAgentId(name: string): string {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^[^a-z]+/, "")
    .replace(/-+$/, "");
}

/** Whether the agent id still follows the name, so a new name changes it. */
export function isDerivedAgentId(state: {
  name: string;
  agentId: string;
}): boolean {
  return state.agentId === "" || state.agentId === deriveAgentId(state.name);
}

/** The default key of a sub-agent: its agent id in camelCase, made unique. */
export function defaultSubAgentKey(
  candidate: { agentId: string; name: string },
  taken: readonly string[],
): string {
  const base = camelCase(candidate.agentId || candidate.name) || "agent";
  let key = base;
  for (let n = 2; taken.includes(key); n++) key = `${base}${n}`;
  return key;
}

/**
 * Editable controls of a section. A confirmed specification disables them
 * all at once; what must stay usable (Reopen, Open) sits outside.
 */
function Editable({
  disabled,
  className = "flex flex-col gap-3",
  children,
}: {
  disabled: boolean;
  className?: string;
  children: React.ReactNode;
}) {
  return (
    <fieldset
      disabled={disabled}
      className={`m-0 min-w-0 border-0 p-0 ${className}`}
    >
      {children}
    </fieldset>
  );
}

/** A heading over a control group that is not one input, so no `<label>`. */
function Labeled({
  label,
  children,
}: {
  label: string;
  children: React.ReactNode;
}) {
  return (
    <div>
      <span className="mb-1 block text-xs font-medium tracking-wide text-muted-foreground uppercase">
        {label}
      </span>
      {children}
    </div>
  );
}

function Hint({ children }: { children: React.ReactNode }) {
  return <p className="text-xs text-muted-foreground">{children}</p>;
}

function IconButton({
  label,
  onClick,
  disabled,
  children,
}: {
  label: string;
  onClick: () => void;
  disabled?: boolean;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={onClick}
      disabled={disabled}
      className="rounded-sm border border-transparent px-1.5 text-sm text-muted-foreground hover:border-border hover:text-foreground disabled:opacity-30"
    >
      {children}
    </button>
  );
}

/** `items` with the entries at `from` and `to` swapped. */
function swapped<T>(items: readonly T[], from: number, to: number): T[] {
  const next = [...items];
  [next[from], next[to]] = [next[to], next[from]];
  return next;
}

/** 1. Identity: name, agent id, role, description, image. */
export function IdentitySection({ state, dispatch, readOnly }: SectionProps) {
  const [idError, setIdError] = useState<string>();
  const derived = isDerivedAgentId(state);

  const commitName = (name: string) => {
    dispatch(actions.setAgentName({ name }));
    const agentId = deriveAgentId(name);
    if (derived && agentId && agentId !== state.agentId) {
      dispatch(actions.setAgentId({ agentId }));
    }
  };

  // Every commit attempt clears the message, the restored original included.
  const commitId = (agentId: string) => {
    if (!AGENT_ID_PATTERN.test(agentId)) {
      setIdError(
        `"${agentId}" is not an agent id. Use lower-case letters, digits and hyphens, starting with a letter.`,
      );
      return;
    }
    setIdError(undefined);
    if (agentId !== state.agentId) dispatch(actions.setAgentId({ agentId }));
  };

  return (
    <Section title="Identity">
      <Editable disabled={readOnly}>
        <EditableText
          value={state.name}
          placeholder="Agent name"
          label="Agent name"
          required
          variant="plain"
          onCommit={commitName}
          className="text-2xl font-semibold text-foreground"
        />
        <div className="grid gap-3 sm:grid-cols-2">
          <div>
            <Field label="Agent id">
              <EditableText
                value={state.agentId}
                placeholder="agent-id"
                required
                commitUnchanged
                onCommit={commitId}
                className="font-mono text-sm"
              />
            </Field>
            {idError ? (
              <p role="alert" className="mt-1 text-xs text-destructive">
                {idError}
              </p>
            ) : (
              <p className="mt-1 text-xs text-muted-foreground">
                {derived
                  ? "Derived from the name until you set it."
                  : "The Mastra id and the prompts.agents key."}
              </p>
            )}
          </div>
          <Field label="Role">
            <Select<AgentState["role"]>
              value={state.role}
              options={[
                { value: "MAIN", label: "Main agent" },
                { value: "SUB", label: "Sub-agent" },
              ]}
              onChange={(role) => dispatch(actions.setAgentRole({ role }))}
              className="w-full"
            />
          </Field>
        </div>
        <Field label="Description">
          <EditableText
            value={state.description}
            placeholder={
              state.role === "SUB"
                ? "What this sub-agent is delegated to do (needed to confirm)"
                : "What the agent is for"
            }
            multiline
            onCommit={(description) =>
              dispatch(actions.setAgentDescription({ description }))
            }
          />
        </Field>
        <div className="flex items-end gap-3">
          <div className="flex-1">
            <Field label="Image">
              <EditableText
                value={state.image ?? ""}
                placeholder="https://… or data:image/…"
                onCommit={(image) =>
                  dispatch(actions.setAgentImage(image ? { image } : {}))
                }
              />
            </Field>
          </div>
          {state.image && (
            <img
              src={state.image}
              alt="Agent avatar"
              className="size-12 rounded-full border border-border object-cover"
            />
          )}
        </div>
      </Editable>
    </Section>
  );
}

const PROVIDERS = ["openrouter"];

/** 2. Model: id, provider, API-key variable. */
export function ModelSection({ state, dispatch, readOnly }: SectionProps) {
  const model = state.model;
  const commit = (patch: Partial<AgentState["model"]>) => {
    const next = { ...model, ...patch };
    if (
      next.id === model.id &&
      next.provider === model.provider &&
      next.apiKeyEnv === model.apiKeyEnv
    ) {
      return;
    }
    dispatch(
      actions.setAgentModel({
        id: next.id,
        ...(next.provider ? { provider: next.provider } : {}),
        ...(next.apiKeyEnv ? { apiKeyEnv: next.apiKeyEnv } : {}),
      }),
    );
  };
  const providers = [
    { value: "", label: "Host setting" },
    ...[...new Set([...PROVIDERS, ...(model.provider ? [model.provider] : [])])]
      .sort()
      .map((value) => ({ value, label: value })),
  ];

  return (
    <Section title="Model">
      <Editable disabled={readOnly}>
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Model id">
            <EditableText
              value={model.id}
              placeholder="Host setting"
              onCommit={(id) => commit({ id })}
              className="font-mono text-sm"
            />
          </Field>
          <Field label="Provider">
            <Select
              value={model.provider ?? ""}
              options={providers}
              onChange={(provider) => commit({ provider: provider || null })}
              className="w-full"
            />
          </Field>
          <Field label="API key variable">
            <EditableText
              value={model.apiKeyEnv ?? ""}
              placeholder="OPENROUTER_API_KEY"
              onCommit={(apiKeyEnv) => commit({ apiKeyEnv: apiKeyEnv || null })}
              className="font-mono text-sm"
            />
          </Field>
        </div>
        <Hint>
          An empty model id means the host's model for the agent's role.
        </Hint>
      </Editable>
    </Section>
  );
}

/** 3. Instructions: ordered sections of markdown. */
export function InstructionsSection({
  state,
  dispatch,
  readOnly,
}: SectionProps) {
  const sections = state.instructions;
  const move = (from: number, to: number) =>
    dispatch(
      actions.reorderInstructionSections({
        order: swapped(
          sections.map((s) => s.id),
          from,
          to,
        ),
      }),
    );

  return (
    <Section
      title="Instructions"
      action={
        !readOnly && (
          <AddButton
            onClick={() =>
              dispatch(
                actions.addInstructionSection({
                  id: generateId(),
                  title: `Section ${sections.length + 1}`,
                  content: "",
                }),
              )
            }
          >
            Add section
          </AddButton>
        )
      }
    >
      <Editable disabled={readOnly}>
        {sections.length === 0 && (
          <EmptyHint>
            No instructions yet. At least one section is needed to confirm.
          </EmptyHint>
        )}
        {sections.map((section, index) => (
          <Card key={section.id}>
            <div className="mb-2 flex items-center gap-2">
              <EditableText
                value={section.title}
                placeholder="Section title"
                variant="plain"
                onCommit={(title) =>
                  dispatch(
                    actions.updateInstructionSection({ id: section.id, title }),
                  )
                }
                className="font-medium text-foreground"
              />
              <IconButton
                label={`Move section ${index + 1} up`}
                disabled={index === 0}
                onClick={() => move(index, index - 1)}
              >
                ↑
              </IconButton>
              <IconButton
                label={`Move section ${index + 1} down`}
                disabled={index === sections.length - 1}
                onClick={() => move(index, index + 1)}
              >
                ↓
              </IconButton>
              <RemoveButton
                label={`Remove section ${index + 1}`}
                onClick={() =>
                  dispatch(actions.removeInstructionSection({ id: section.id }))
                }
              />
            </div>
            <EditableText
              value={section.content}
              placeholder="Markdown the agent is told"
              multiline
              onCommit={(content) =>
                dispatch(
                  actions.updateInstructionSection({ id: section.id, content }),
                )
              }
              className="font-mono text-sm"
            />
          </Card>
        ))}
      </Editable>
    </Section>
  );
}

/** 4. Tools and skills: two chip lists with the host's default stated. */
export function ToolsSection({ state, dispatch, readOnly }: SectionProps) {
  return (
    <Section title="Tools and skills">
      <Editable disabled={readOnly}>
        <Labeled label="Tool patterns">
          <ChipList
            items={state.toolPatterns}
            placeholder="spec-* or an MCP tool name"
            label="Tool patterns"
            onChange={(toolPatterns) =>
              dispatch(actions.setToolPatterns({ toolPatterns }))
            }
          />
          {state.toolPatterns.length === 0 && (
            <Hint>
              {state.role === "MAIN"
                ? "All tools: the host's default for a main agent."
                : "No tools: the host's default for a sub-agent."}
            </Hint>
          )}
        </Labeled>
        <Labeled label="Skills">
          <ChipList
            items={state.skills}
            placeholder="skill id"
            label="Skills"
            onChange={(skills) => dispatch(actions.setSkills({ skills }))}
          />
          {state.skills.length === 0 && (
            <Hint>
              No skills named. The host's skills apply until it filters them per
              agent.
            </Hint>
          )}
        </Labeled>
      </Editable>
    </Section>
  );
}

/** 5. Sub-agents (main agent only): references to the drive's SUB agents. */
export function SubAgentsSection({
  state,
  dispatch,
  readOnly,
  candidates,
  onOpen,
}: SectionProps & {
  candidates: readonly SubAgentCandidate[];
  onOpen: (documentId: string) => void;
}) {
  const [keyErrors, setKeyErrors] = useState<Record<string, string>>({});
  const refs = state.subAgents;
  const available = candidates.filter(
    (c) => !refs.some((ref) => ref.agentDocumentId === c.documentId),
  );

  const add = (documentId: string) => {
    const candidate = candidates.find((c) => c.documentId === documentId);
    if (!candidate) return;
    dispatch(
      actions.addSubAgent({
        id: generateId(),
        key: defaultSubAgentKey(
          candidate,
          refs.map((ref) => ref.key),
        ),
        agentDocumentId: documentId,
      }),
    );
  };

  // Every commit attempt clears the message, the restored original included.
  const commitKey = (id: string, key: string) => {
    if (refs.some((ref) => ref.id !== id && ref.key === key)) {
      setKeyErrors((errors) => ({
        ...errors,
        [id]: `Another sub-agent already uses the key "${key}".`,
      }));
      return;
    }
    setKeyErrors(({ [id]: _, ...rest }) => rest);
    if (refs.some((ref) => ref.id === id && ref.key === key)) return;
    dispatch(actions.updateSubAgent({ id, key }));
  };

  const move = (from: number, to: number) =>
    dispatch(
      actions.reorderSubAgents({
        order: swapped(
          refs.map((ref) => ref.id),
          from,
          to,
        ),
      }),
    );

  return (
    <Section
      title="Sub-agents"
      action={
        !readOnly &&
        available.length > 0 && (
          <select
            aria-label="Add a sub-agent"
            value=""
            onChange={(e) => add(e.target.value)}
            className="rounded-sm border border-border bg-card px-1.5 py-1 text-sm"
          >
            <option value="">Add a sub-agent…</option>
            {available.map((candidate) => (
              <option key={candidate.documentId} value={candidate.documentId}>
                {subAgentDisplayName(candidate)}
              </option>
            ))}
          </select>
        )
      }
    >
      {refs.length === 0 && (
        <EmptyHint>
          {candidates.length === 0
            ? "No sub-agents in this drive yet. Create an agent with the role Sub-agent to delegate to it."
            : "No sub-agents yet. Pick one above."}
        </EmptyHint>
      )}
      <div className="flex flex-col gap-3">
        {refs.map((ref, index) => {
          const candidate = candidates.find(
            (c) => c.documentId === ref.agentDocumentId,
          );
          return (
            <Card key={ref.id}>
              <div className="mb-2 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  {candidate ? (
                    <span className="font-medium text-foreground">
                      {subAgentDisplayName(candidate)}
                    </span>
                  ) : (
                    <Pill tone="avoid">
                      Missing document {ref.agentDocumentId}
                    </Pill>
                  )}
                  {candidate?.description && (
                    <p className="text-sm text-muted-foreground">
                      {candidate.description}
                    </p>
                  )}
                </div>
                <div className="flex items-center gap-2">
                  {candidate && (
                    <LinkButton onClick={() => onOpen(ref.agentDocumentId)}>
                      Open
                    </LinkButton>
                  )}
                  {!readOnly && (
                    <div className="flex items-center gap-1">
                      <IconButton
                        label={`Move sub-agent ${index + 1} up`}
                        disabled={index === 0}
                        onClick={() => move(index, index - 1)}
                      >
                        ↑
                      </IconButton>
                      <IconButton
                        label={`Move sub-agent ${index + 1} down`}
                        disabled={index === refs.length - 1}
                        onClick={() => move(index, index + 1)}
                      >
                        ↓
                      </IconButton>
                      <RemoveButton
                        label={`Remove sub-agent ${index + 1}`}
                        onClick={() =>
                          dispatch(actions.removeSubAgent({ id: ref.id }))
                        }
                      />
                    </div>
                  )}
                </div>
              </div>
              <Editable disabled={readOnly} className="flex items-end gap-3">
                <div className="w-64">
                  <Field label="Key">
                    <EditableText
                      value={ref.key}
                      placeholder="key"
                      required
                      commitUnchanged
                      onCommit={(key) => commitKey(ref.id, key)}
                      className="font-mono text-sm"
                    />
                  </Field>
                </div>
                {keyErrors[ref.id] ? (
                  <p role="alert" className="text-xs text-destructive">
                    {keyErrors[ref.id]}
                  </p>
                ) : (
                  <Hint>
                    Delegation tool <code>agent-{ref.key}</code>
                  </Hint>
                )}
              </Editable>
            </Card>
          );
        })}
      </div>
    </Section>
  );
}

type TriState = "default" | "on" | "off";
const TRI_OPTIONS: { value: TriState; label: string }[] = [
  { value: "default", label: "Default" },
  { value: "on", label: "On" },
  { value: "off", label: "Off" },
];
const toTri = (value: boolean | null | undefined): TriState =>
  value == null ? "default" : value ? "on" : "off";
const fromTri = (value: TriState): boolean | null =>
  value === "default" ? null : value === "on";

/** 6. Run: memory, workspace (main agent only), max steps. */
export function RunSection({ state, dispatch, readOnly }: SectionProps) {
  const memory = state.memory;
  const commitMemory = (patch: Partial<AgentState["memory"]>) => {
    const next = { ...memory, ...patch };
    dispatch(
      actions.setMemory({
        enabled: next.enabled,
        ...(next.lastMessages != null
          ? { lastMessages: next.lastMessages }
          : {}),
        ...(next.semanticRecall != null
          ? { semanticRecall: next.semanticRecall }
          : {}),
        ...(next.workingMemory != null
          ? { workingMemory: next.workingMemory }
          : {}),
      }),
    );
  };

  return (
    <Section title="Run">
      <Editable disabled={readOnly}>
        <label className="flex items-center gap-2 text-sm text-foreground">
          <input
            type="checkbox"
            checked={memory.enabled}
            onChange={(e) => commitMemory({ enabled: e.target.checked })}
          />
          Memory
        </label>
        {memory.enabled && (
          <div className="grid gap-3 pl-6 sm:grid-cols-3">
            <div className="flex items-end gap-3">
              <div className="flex-1">
                <Field label="Last messages">
                  <EditableNumber
                    value={memory.lastMessages}
                    placeholder="Default"
                    min={1}
                    onCommit={(lastMessages) => commitMemory({ lastMessages })}
                    className="w-full"
                  />
                </Field>
              </div>
              {memory.lastMessages != null && (
                <LinkButton
                  onClick={() => commitMemory({ lastMessages: null })}
                >
                  Use the default
                </LinkButton>
              )}
            </div>
            <Field label="Semantic recall">
              <Select<TriState>
                value={toTri(memory.semanticRecall)}
                options={TRI_OPTIONS}
                onChange={(value) =>
                  commitMemory({ semanticRecall: fromTri(value) })
                }
                className="w-full"
              />
            </Field>
            <Field label="Working memory">
              <Select<TriState>
                value={toTri(memory.workingMemory)}
                options={TRI_OPTIONS}
                onChange={(value) =>
                  commitMemory({ workingMemory: fromTri(value) })
                }
                className="w-full"
              />
            </Field>
          </div>
        )}
        {state.role === "MAIN" && (
          <div>
            <label className="flex items-center gap-2 text-sm text-foreground">
              <input
                type="checkbox"
                checked={state.workspace}
                onChange={(e) =>
                  dispatch(
                    actions.setWorkspace({ workspace: e.target.checked }),
                  )
                }
              />
              Workspace with file tools
            </label>
            <Hint>
              Off by default; Vetra's own agent has one, so an agent that reads
              or writes files needs it.
            </Hint>
          </div>
        )}
        <div className="flex items-end gap-3">
          <div className="w-40">
            <Field label="Max steps">
              <EditableNumber
                value={state.maxSteps}
                placeholder="Default"
                min={1}
                onCommit={(maxSteps) =>
                  dispatch(actions.setMaxSteps({ maxSteps }))
                }
                className="w-full"
              />
            </Field>
          </div>
          {state.maxSteps != null && (
            <LinkButton onClick={() => dispatch(actions.setMaxSteps({}))}>
              Use the default
            </LinkButton>
          )}
        </div>
      </Editable>
    </Section>
  );
}

/** 7. Status: the pill, Confirm with the completeness report, Reopen. */
export function StatusSection({
  state,
  dispatch,
}: Omit<SectionProps, "readOnly">) {
  const [report, setReport] = useState<string>();
  const confirmed = state.status === "CONFIRMED";

  const confirm = () => {
    const missing = missingForConfirm(state);
    if (missing.length > 0) {
      setReport(
        `Cannot confirm yet. The agent is missing ${missing.join(", ")}.`,
      );
      return;
    }
    setReport(undefined);
    dispatch(actions.setAgentStatus({ status: "CONFIRMED" }), (errors) =>
      setReport(errors[0]?.message),
    );
  };

  const reopen = () => {
    setReport(undefined);
    dispatch(actions.setAgentStatus({ status: "DRAFT" }));
  };

  return (
    <Section
      title="Status"
      action={
        <StatusPill
          status={confirmed ? "confirmed" : "draft"}
          label={confirmed ? "Confirmed" : "Draft"}
        />
      }
    >
      <div className="flex flex-col gap-2">
        {confirmed ? (
          <>
            <p className="text-sm text-muted-foreground">
              Confirmed. Reopen the specification to change it.
            </p>
            <div>
              <button
                type="button"
                onClick={reopen}
                className="rounded-md border border-border bg-card px-4 py-2 text-sm text-foreground hover:bg-muted"
              >
                Reopen
              </button>
            </div>
          </>
        ) : (
          <div>
            <button
              type="button"
              onClick={confirm}
              className="rounded-md bg-primary px-4 py-2 text-sm text-primary-foreground hover:hover-effect focus:ring-2 focus:ring-ring focus:outline-none"
            >
              Confirm
            </button>
          </div>
        )}
        {report && (
          <p role="alert" className="text-sm text-destructive">
            {report}
          </p>
        )}
      </div>
    </Section>
  );
}
