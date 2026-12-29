import { useDocumentsInSelectedDrive } from "@powerhousedao/reactor-browser";
import type { PHDocument } from "@powerhousedao/shared/document-model";
import type { DocumentOf } from "document-model";
import type { Agent } from "../../document-models/agent-module/index.js";

type AgentDocument = DocumentOf<typeof Agent>;

/** A `powerhouse/agent` document with `role: SUB` in the selected drive. */
export type SubAgentCandidate = {
  documentId: string;
  name: string;
  agentId: string;
  description: string;
};

function isAgentDocument(document: PHDocument): document is AgentDocument {
  return document.header.documentType === "powerhouse/agent";
}

/** The name a sub-agent is listed by: its own name, else the file's, else its id. */
export function subAgentDisplayName(candidate: {
  name: string;
  agentId: string;
  documentId: string;
}): string {
  return candidate.name.trim() || candidate.agentId || candidate.documentId;
}

/**
 * The sub-agents a main agent can delegate to: the selected drive's other
 * `powerhouse/agent` documents whose role is SUB, as the drive holds them.
 */
export function useSubAgentCandidates(
  ownDocumentId?: string,
): SubAgentCandidate[] {
  const documents = useDocumentsInSelectedDrive() ?? [];
  return documents
    .filter(isAgentDocument)
    .filter(
      (document) =>
        document.state.global.role === "SUB" &&
        document.header.id !== ownDocumentId,
    )
    .map((document) => ({
      documentId: document.header.id,
      name: document.state.global.name.trim() || document.header.name,
      agentId: document.state.global.agentId,
      description: document.state.global.description,
    }));
}
