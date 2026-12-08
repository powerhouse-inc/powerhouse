import {
  useSetSelectedNode,
  type DocumentDispatch,
} from "@powerhousedao/reactor-browser";
import type { ActionOf, DocumentOf } from "document-model";
import type { Agent } from "../../document-models/agent-module/index.js";
import { useSubAgentCandidates } from "../hooks/useSubAgentCandidates.js";
import {
  IdentitySection,
  InstructionsSection,
  ModelSection,
  RunSection,
  StatusSection,
  SubAgentsSection,
  ToolsSection,
} from "./components/sections.js";

/**
 * The form of an agent specification: identity, model, instructions, tools
 * and skills, sub-agents (main agent only), run settings and status. Each
 * field dispatches its own operation; text commits on blur or Enter, lists
 * at once, unchanged values are skipped. CONFIRMED makes the form read-only
 * until Reopen.
 */
export function AgentEditor({
  document,
  dispatch,
  knownModelIds,
}: {
  document: DocumentOf<typeof Agent>;
  dispatch: DocumentDispatch<ActionOf<typeof Agent>>;
  /** The model ids the host knows, suggested for the model id field. */
  knownModelIds?: readonly string[];
}) {
  const state = document.state.global;
  const readOnly = state.status === "CONFIRMED";
  const candidates = useSubAgentCandidates(document.header.id);
  const openNode = useSetSelectedNode();
  const section = { state, dispatch, readOnly };

  return (
    <div className="flex flex-col gap-8 text-foreground">
      <IdentitySection {...section} />
      <ModelSection {...section} knownModelIds={knownModelIds} />
      <InstructionsSection {...section} />
      <ToolsSection {...section} />
      {state.role === "MAIN" && (
        <SubAgentsSection
          {...section}
          candidates={candidates}
          onOpen={(documentId) => openNode(documentId)}
        />
      )}
      <RunSection {...section} />
      <StatusSection state={state} dispatch={dispatch} />
    </div>
  );
}
