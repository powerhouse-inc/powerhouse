import { useDocumentsInSelectedDrive } from "@powerhousedao/reactor-browser";
import type { PHDocument } from "@powerhousedao/shared/document-model";
import { renderHook } from "@testing-library/react";
import type { GlobalStateOf } from "document-model";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Agent } from "../../document-models/agent-module/index.js";
import {
  subAgentDisplayName,
  useSubAgentCandidates,
} from "./useSubAgentCandidates.js";

vi.mock("@powerhousedao/reactor-browser", () => ({
  useDocumentsInSelectedDrive: vi.fn(),
}));

type AgentState = GlobalStateOf<typeof Agent>;

/** An agent document in the drive, with the header the drive gives it. */
function agentDocument(
  id: string,
  headerName: string,
  global: Partial<AgentState>,
): PHDocument {
  const document = Agent.utils.createDocument({ global: global as AgentState });
  document.header.id = id;
  document.header.name = headerName;
  return document;
}

const other = {
  header: {
    id: "proc-1",
    name: "Indexer",
    documentType: "powerhouse/processor",
  },
  state: { global: { role: "SUB" } },
} as unknown as PHDocument;

describe("useSubAgentCandidates", () => {
  beforeEach(() => {
    vi.mocked(useDocumentsInSelectedDrive).mockReset();
  });

  it("lists the drive's other SUB agents, not the document itself, MAIN agents or other types", () => {
    vi.mocked(useDocumentsInSelectedDrive).mockReturnValue([
      agentDocument("doc-main", "Main", { role: "MAIN", name: "Main" }),
      agentDocument("doc-self", "Me", { role: "SUB", name: "Me" }),
      agentDocument("doc-researcher", "researcher.agent", {
        role: "SUB",
        name: "Researcher",
        agentId: "researcher",
        description: "Finds sources.",
      }),
      other,
    ]);
    const { result } = renderHook(() => useSubAgentCandidates("doc-self"));
    expect(result.current).toEqual([
      {
        documentId: "doc-researcher",
        name: "Researcher",
        agentId: "researcher",
        description: "Finds sources.",
      },
    ]);
  });

  it("falls back to the file's name while the agent has none", () => {
    vi.mocked(useDocumentsInSelectedDrive).mockReturnValue([
      agentDocument("doc-w", "writer.agent", { role: "SUB", name: "  " }),
    ]);
    const { result } = renderHook(() => useSubAgentCandidates("doc-self"));
    expect(result.current).toEqual([
      {
        documentId: "doc-w",
        name: "writer.agent",
        agentId: "",
        description: "",
      },
    ]);
    expect(subAgentDisplayName(result.current[0])).toBe("writer.agent");
    expect(
      subAgentDisplayName({ name: " ", agentId: "w", documentId: "doc-w" }),
    ).toBe("w");
    expect(
      subAgentDisplayName({ name: "", agentId: "", documentId: "doc-w" }),
    ).toBe("doc-w");
  });

  it("is empty while the drive's documents are not loaded", () => {
    vi.mocked(useDocumentsInSelectedDrive).mockReturnValue(undefined);
    const { result } = renderHook(() => useSubAgentCandidates());
    expect(result.current).toEqual([]);
  });
});
