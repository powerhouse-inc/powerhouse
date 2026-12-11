import { act, render, screen, within } from "@testing-library/react";
import { userEvent } from "@testing-library/user-event";
import type { GlobalStateOf } from "document-model";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Agent } from "../../document-models/agent-module/index.js";
import type * as SubAgentHooks from "../hooks/useSubAgentCandidates.js";
import type { SubAgentCandidate } from "../hooks/useSubAgentCandidates.js";
import { useSubAgentCandidates } from "../hooks/useSubAgentCandidates.js";
import { defaultSubAgentKey, deriveAgentId } from "./components/sections.js";
import Editor from "./editor.js";

const { utils } = Agent;
type AgentState = GlobalStateOf<typeof Agent>;

const openNode = vi.fn();

vi.mock("../hooks/useSubAgentCandidates.js", async (importOriginal) => ({
  ...(await importOriginal<typeof SubAgentHooks>()),
  useSubAgentCandidates: vi.fn(() => []),
}));

vi.mock("@powerhousedao/design-system/connect", () => ({
  DocumentToolbar: () => null,
}));

vi.mock("@powerhousedao/reactor-browser", () => ({
  useSetPHDocumentEditorConfig: vi.fn(),
  useSetSelectedNode: () => openNode,
}));

const researcher: SubAgentCandidate = {
  documentId: "doc-researcher",
  name: "Researcher",
  agentId: "researcher",
  description: "Finds sources.",
};
const writer: SubAgentCandidate = {
  documentId: "doc-writer",
  name: "Writer",
  agentId: "writer",
  description: "",
};

const complete: Partial<AgentState> = {
  name: "Vetra agent",
  agentId: "vetra-agent",
  instructions: [{ id: "s1", title: "Base", content: "You build packages." }],
};

/** Renders the editor on a document with `global` over the initial state. */
function renderEditor(global: Partial<AgentState> = {}) {
  const dispatch = vi.fn();
  const document = utils.createDocument({
    global: global as AgentState,
  });
  render(<Editor document={document} dispatch={dispatch} />);
  return { dispatch, document };
}

const action = (type: string, input: unknown) =>
  expect.objectContaining({ type, input });

describe("Agent editor", () => {
  beforeEach(() => {
    openNode.mockClear();
    vi.mocked(useSubAgentCandidates).mockReturnValue([]);
  });

  it("renders the seven sections", () => {
    renderEditor();
    for (const title of [
      "Identity",
      "Model",
      "Instructions",
      "Tools and skills",
      "Sub-agents",
      "Run",
      "Status",
    ]) {
      expect(screen.getByRole("heading", { name: title })).toBeInTheDocument();
    }
    expect(screen.getByText("Draft")).toBeInTheDocument();
  });

  describe("identity", () => {
    it("sets the name on Enter and derives the agent id from it", async () => {
      const user = userEvent.setup();
      const { dispatch } = renderEditor();
      await user.type(
        screen.getByPlaceholderText("Agent name"),
        "My Agent 2{Enter}",
      );
      expect(dispatch).toHaveBeenCalledWith(
        action("SET_AGENT_NAME", { name: "My Agent 2" }),
      );
      expect(dispatch).toHaveBeenCalledWith(
        action("SET_AGENT_ID", { agentId: "my-agent-2" }),
      );
      expect(
        screen.getByText("Derived from the name until you set it."),
      ).toBeInTheDocument();
    });

    it("treats an id equal to the derived one as derived, so a new name replaces it", async () => {
      const user = userEvent.setup();
      const { dispatch } = renderEditor({ name: "Old", agentId: "old" });
      expect(
        screen.getByText("Derived from the name until you set it."),
      ).toBeInTheDocument();
      const name = screen.getByLabelText("Agent name");
      await user.clear(name);
      await user.type(name, "New name{Enter}");
      expect(dispatch).toHaveBeenCalledTimes(2);
      expect(dispatch).toHaveBeenCalledWith(
        action("SET_AGENT_NAME", { name: "New name" }),
      );
      expect(dispatch).toHaveBeenCalledWith(
        action("SET_AGENT_ID", { agentId: "new-name" }),
      );
    });

    it("clears the agent id message once the original id is restored", async () => {
      const user = userEvent.setup();
      const { dispatch } = renderEditor({ name: "x", agentId: "custom" });
      const id = screen.getByLabelText("Agent id");
      await user.clear(id);
      await user.type(id, "Not Valid{Enter}");
      expect(screen.getByRole("alert")).toBeInTheDocument();
      await user.clear(id);
      await user.type(id, "custom{Enter}");
      expect(screen.queryByRole("alert")).toBeNull();
      expect(dispatch).not.toHaveBeenCalled();
    });

    it("keeps an agent id that was set by hand when the name changes", async () => {
      const user = userEvent.setup();
      const { dispatch } = renderEditor({ name: "Old", agentId: "custom" });
      expect(
        screen.getByText("The Mastra id and the prompts.agents key."),
      ).toBeInTheDocument();
      const name = screen.getByDisplayValue("Old");
      await user.clear(name);
      await user.type(name, "New name");
      await user.tab();
      expect(dispatch).toHaveBeenCalledTimes(1);
      expect(dispatch).toHaveBeenCalledWith(
        action("SET_AGENT_NAME", { name: "New name" }),
      );
    });

    it("sets a valid agent id on blur and refuses an invalid one without dispatching", async () => {
      const user = userEvent.setup();
      const { dispatch } = renderEditor();
      const id = screen.getByLabelText("Agent id");
      await user.type(id, "research-bot");
      await user.tab();
      expect(dispatch).toHaveBeenCalledWith(
        action("SET_AGENT_ID", { agentId: "research-bot" }),
      );
      dispatch.mockClear();
      await user.clear(id);
      await user.type(id, "Not Valid");
      await user.tab();
      expect(dispatch).not.toHaveBeenCalled();
      expect(screen.getByRole("alert")).toHaveTextContent(
        '"Not Valid" is not an agent id.',
      );
    });

    it("does not dispatch an unchanged description", async () => {
      const user = userEvent.setup();
      const { dispatch } = renderEditor({ description: "Same" });
      const description = screen.getByLabelText("Description");
      await user.click(description);
      await user.tab();
      expect(dispatch).not.toHaveBeenCalled();
      await user.type(description, " text");
      await user.tab();
      expect(dispatch).toHaveBeenCalledWith(
        action("SET_AGENT_DESCRIPTION", { description: "Same text" }),
      );
    });

    it("sets the role, and the image with a preview", async () => {
      const user = userEvent.setup();
      const { dispatch } = renderEditor({
        image: "https://example.com/a.png",
      });
      expect(screen.getByAltText("Agent avatar")).toHaveAttribute(
        "src",
        "https://example.com/a.png",
      );
      await user.selectOptions(screen.getByLabelText("Role"), "SUB");
      expect(dispatch).toHaveBeenCalledWith(
        action("SET_AGENT_ROLE", { role: "SUB" }),
      );
      const image = screen.getByLabelText("Image");
      await user.clear(image);
      await user.tab();
      expect(dispatch).toHaveBeenCalledWith(action("SET_AGENT_IMAGE", {}));
    });
  });

  describe("model", () => {
    it("dispatches the whole model block for each field", async () => {
      const user = userEvent.setup();
      const { dispatch } = renderEditor({
        model: { id: "", provider: null, apiKeyEnv: null },
      });
      await user.type(
        screen.getByLabelText("Model id"),
        "anthropic/claude-sonnet-4.6{Enter}",
      );
      expect(dispatch).toHaveBeenLastCalledWith(
        action("SET_AGENT_MODEL", { id: "anthropic/claude-sonnet-4.6" }),
      );
      await user.selectOptions(screen.getByLabelText("Provider"), "openrouter");
      expect(dispatch).toHaveBeenLastCalledWith(
        action("SET_AGENT_MODEL", { id: "", provider: "openrouter" }),
      );
      await user.type(
        screen.getByLabelText("API key variable"),
        "OPENROUTER_API_KEY{Enter}",
      );
      expect(dispatch).toHaveBeenLastCalledWith(
        action("SET_AGENT_MODEL", { id: "", apiKeyEnv: "OPENROUTER_API_KEY" }),
      );
      expect(dispatch).toHaveBeenCalledTimes(3);
    });

    it("lists a provider the document already has", () => {
      renderEditor({
        model: { id: "x", provider: "anthropic", apiKeyEnv: null },
      });
      const provider = screen.getByLabelText("Provider") as HTMLSelectElement;
      expect(provider.value).toBe("anthropic");
    });

    it("dispatches nothing for an unchanged model block", async () => {
      const user = userEvent.setup();
      const { dispatch } = renderEditor({
        model: { id: "x", provider: "openrouter", apiKeyEnv: "KEY" },
      });
      await user.selectOptions(screen.getByLabelText("Provider"), "openrouter");
      await user.click(screen.getByLabelText("Model id"));
      await user.tab();
      await user.click(screen.getByLabelText("API key variable"));
      await user.tab();
      expect(dispatch).not.toHaveBeenCalled();
      // The model id is free text; no datalist is wired to it.
      expect(screen.getByLabelText("Model id")).not.toHaveAttribute("list");
    });
  });

  describe("instructions", () => {
    it("adds a section with a generated id", async () => {
      const user = userEvent.setup();
      const { dispatch } = renderEditor();
      expect(
        screen.getByText(
          "No instructions yet. At least one section is needed to confirm.",
        ),
      ).toBeInTheDocument();
      await user.click(screen.getByRole("button", { name: "Add section" }));
      expect(dispatch).toHaveBeenCalledWith(
        action("ADD_INSTRUCTION_SECTION", {
          id: expect.any(String),
          title: "Section 1",
          content: "",
        }),
      );
    });

    it("updates a section's title and content, moves and removes it", async () => {
      const user = userEvent.setup();
      const { dispatch } = renderEditor({
        instructions: [
          { id: "a", title: "Base", content: "Be brief." },
          { id: "b", title: "Tools", content: "" },
        ],
      });
      await user.type(screen.getByDisplayValue("Base"), " rules{Enter}");
      expect(dispatch).toHaveBeenLastCalledWith(
        action("UPDATE_INSTRUCTION_SECTION", { id: "a", title: "Base rules" }),
      );
      const content = screen.getByDisplayValue("Be brief.");
      await user.type(content, " Cite sources.");
      await user.tab();
      expect(dispatch).toHaveBeenLastCalledWith(
        action("UPDATE_INSTRUCTION_SECTION", {
          id: "a",
          content: "Be brief. Cite sources.",
        }),
      );
      expect(
        screen.getByRole("button", { name: "Move section 1 up" }),
      ).toBeDisabled();
      await user.click(
        screen.getByRole("button", { name: "Move section 1 down" }),
      );
      expect(dispatch).toHaveBeenLastCalledWith(
        action("REORDER_INSTRUCTION_SECTIONS", { order: ["b", "a"] }),
      );
      await user.click(
        screen.getByRole("button", { name: "Remove section 2" }),
      );
      expect(dispatch).toHaveBeenLastCalledWith(
        action("REMOVE_INSTRUCTION_SECTION", { id: "b" }),
      );
    });
  });

  describe("tools and skills", () => {
    it("states the host's default for the role while a list is empty", () => {
      renderEditor({ role: "SUB" });
      expect(
        screen.getByText("No tools: the host's default for a sub-agent."),
      ).toBeInTheDocument();
      expect(screen.queryByRole("heading", { name: "Sub-agents" })).toBeNull();
    });

    it("dispatches the whole list on add and on remove", async () => {
      const user = userEvent.setup();
      const { dispatch } = renderEditor({
        toolPatterns: ["spec-*"],
        skills: ["document-modeling"],
      });
      expect(
        screen.queryByText("All tools: the host's default for a main agent."),
      ).toBeNull();
      expect(screen.getByLabelText("Skills")).toHaveAttribute(
        "placeholder",
        "skill id",
      );
      await user.type(
        screen.getByLabelText("Tool patterns"),
        "reactor-*{Enter}",
      );
      expect(dispatch).toHaveBeenLastCalledWith(
        action("SET_TOOL_PATTERNS", { toolPatterns: ["spec-*", "reactor-*"] }),
      );
      await user.click(
        screen.getByRole("button", { name: "Remove document-modeling" }),
      );
      expect(dispatch).toHaveBeenLastCalledWith(
        action("SET_SKILLS", { skills: [] }),
      );
    });
  });

  describe("sub-agents", () => {
    it("lists the drive's SUB agents not yet referenced, and adds one by key", async () => {
      vi.mocked(useSubAgentCandidates).mockReturnValue([researcher, writer]);
      const user = userEvent.setup();
      const { dispatch } = renderEditor({
        subAgents: [
          { id: "r1", key: "researcher", agentDocumentId: "doc-researcher" },
        ],
      });
      const picker = screen.getByLabelText("Add a sub-agent");
      expect(
        within(picker)
          .getAllByRole("option")
          .map((option) => option.textContent),
      ).toEqual(["Add a sub-agent…", "Writer"]);
      await user.selectOptions(picker, "doc-writer");
      expect(dispatch).toHaveBeenCalledWith(
        action("ADD_SUB_AGENT", {
          id: expect.any(String),
          key: "writer",
          agentDocumentId: "doc-writer",
        }),
      );
    });

    it("shows each reference by name, opens its document and edits its key", async () => {
      vi.mocked(useSubAgentCandidates).mockReturnValue([researcher, writer]);
      const user = userEvent.setup();
      const { dispatch } = renderEditor({
        subAgents: [
          { id: "r1", key: "researcher", agentDocumentId: "doc-researcher" },
          { id: "w1", key: "writer", agentDocumentId: "doc-writer" },
        ],
      });
      expect(screen.getByText("Researcher")).toBeInTheDocument();
      expect(screen.getByText("Finds sources.")).toBeInTheDocument();
      await user.click(screen.getAllByRole("button", { name: "Open" })[0]);
      expect(openNode).toHaveBeenCalledWith("doc-researcher");

      const key = screen.getByDisplayValue("writer");
      await user.clear(key);
      await user.type(key, "researcher{Enter}");
      expect(dispatch).not.toHaveBeenCalled();
      expect(screen.getByRole("alert")).toHaveTextContent(
        'Another sub-agent already uses the key "researcher".',
      );
      await user.clear(key);
      await user.type(key, "author{Enter}");
      expect(dispatch).toHaveBeenLastCalledWith(
        action("UPDATE_SUB_AGENT", { id: "w1", key: "author" }),
      );

      await user.click(
        screen.getByRole("button", { name: "Move sub-agent 2 up" }),
      );
      expect(dispatch).toHaveBeenLastCalledWith(
        action("REORDER_SUB_AGENTS", { order: ["w1", "r1"] }),
      );
      await user.click(
        screen.getByRole("button", { name: "Remove sub-agent 1" }),
      );
      expect(dispatch).toHaveBeenLastCalledWith(
        action("REMOVE_SUB_AGENT", { id: "r1" }),
      );
    });

    it("clears the key message once the original key is restored", async () => {
      vi.mocked(useSubAgentCandidates).mockReturnValue([researcher, writer]);
      const user = userEvent.setup();
      const { dispatch } = renderEditor({
        subAgents: [
          { id: "r1", key: "researcher", agentDocumentId: "doc-researcher" },
          { id: "w1", key: "writer", agentDocumentId: "doc-writer" },
        ],
      });
      const key = screen.getByDisplayValue("writer");
      await user.clear(key);
      await user.type(key, "researcher{Enter}");
      expect(screen.getByRole("alert")).toBeInTheDocument();
      await user.clear(key);
      await user.type(key, "writer{Enter}");
      expect(screen.queryByRole("alert")).toBeNull();
      expect(screen.getByText("agent-writer")).toBeInTheDocument();
      expect(dispatch).not.toHaveBeenCalled();
    });

    it("hides the picker, Remove and Move once confirmed, and keeps Open", async () => {
      vi.mocked(useSubAgentCandidates).mockReturnValue([researcher, writer]);
      const user = userEvent.setup();
      renderEditor({
        ...complete,
        status: "CONFIRMED",
        subAgents: [
          { id: "r1", key: "researcher", agentDocumentId: "doc-researcher" },
        ],
      });
      expect(screen.queryByLabelText("Add a sub-agent")).toBeNull();
      expect(
        screen.queryByRole("button", { name: "Remove sub-agent 1" }),
      ).toBeNull();
      expect(
        screen.queryByRole("button", { name: "Move sub-agent 1 up" }),
      ).toBeNull();
      expect(screen.getByDisplayValue("researcher")).toBeDisabled();
      await user.click(screen.getByRole("button", { name: "Open" }));
      expect(openNode).toHaveBeenCalledWith("doc-researcher");
    });

    it("marks a reference whose document is not in the drive", () => {
      vi.mocked(useSubAgentCandidates).mockReturnValue([]);
      renderEditor({
        subAgents: [{ id: "x", key: "gone", agentDocumentId: "doc-gone" }],
      });
      expect(screen.getByText("Missing document doc-gone")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Open" })).toBeNull();
      expect(screen.queryByLabelText("Add a sub-agent")).toBeNull();
    });

    it("derives a unique camelCase key", () => {
      expect(defaultSubAgentKey(researcher, [])).toBe("researcher");
      expect(
        defaultSubAgentKey({ agentId: "data-writer", name: "x" }, [
          "dataWriter",
          "dataWriter2",
        ]),
      ).toBe("dataWriter3");
      expect(defaultSubAgentKey({ agentId: "", name: "" }, [])).toBe("agent");
      expect(deriveAgentId("  Vetra Agent! ")).toBe("vetra-agent");
      expect(deriveAgentId("2nd Agent")).toBe("nd-agent");
    });
  });

  describe("run", () => {
    it("dispatches the memory block, the workspace flag and the step limit", async () => {
      const user = userEvent.setup();
      const { dispatch } = renderEditor();
      await user.click(screen.getByLabelText("Memory"));
      expect(dispatch).toHaveBeenLastCalledWith(
        action("SET_MEMORY", { enabled: true }),
      );
      await user.click(screen.getByLabelText("Workspace with file tools"));
      expect(dispatch).toHaveBeenLastCalledWith(
        action("SET_WORKSPACE", { workspace: true }),
      );
      await user.type(screen.getByLabelText("Max steps"), "80{Enter}");
      expect(dispatch).toHaveBeenLastCalledWith(
        action("SET_MAX_STEPS", { maxSteps: 80 }),
      );
    });

    it("shows the memory options when memory is on, and resets the step limit and the message count", async () => {
      const user = userEvent.setup();
      const { dispatch } = renderEditor({
        memory: {
          enabled: true,
          lastMessages: 10,
          semanticRecall: null,
          workingMemory: false,
        },
        maxSteps: 30,
      });
      await user.selectOptions(screen.getByLabelText("Semantic recall"), "on");
      expect(dispatch).toHaveBeenLastCalledWith(
        action("SET_MEMORY", {
          enabled: true,
          lastMessages: 10,
          semanticRecall: true,
          workingMemory: false,
        }),
      );
      // Last messages first, max steps second, in the order of the form.
      const defaults = screen.getAllByRole("button", {
        name: "Use the default",
      });
      expect(defaults).toHaveLength(2);
      await user.click(defaults[0]);
      expect(dispatch).toHaveBeenLastCalledWith(
        action("SET_MEMORY", { enabled: true, workingMemory: false }),
      );
      await user.click(defaults[1]);
      expect(dispatch).toHaveBeenLastCalledWith(action("SET_MAX_STEPS", {}));
    });

    it("offers no Use the default while the message count is the default", () => {
      renderEditor({
        memory: {
          enabled: true,
          lastMessages: null,
          semanticRecall: null,
          workingMemory: null,
        },
      });
      expect(
        screen.queryByRole("button", { name: "Use the default" }),
      ).toBeNull();
      expect(screen.getByLabelText("Last messages")).toHaveAttribute(
        "min",
        "1",
      );
    });

    it("hides Workspace for a sub-agent", () => {
      renderEditor({ role: "SUB" });
      expect(screen.queryByLabelText("Workspace with file tools")).toBeNull();
      expect(screen.getByLabelText("Max steps")).toBeInTheDocument();
    });
  });

  describe("status", () => {
    it("refuses to confirm an incomplete agent and reports what is missing", async () => {
      const user = userEvent.setup();
      const { dispatch } = renderEditor({ role: "SUB", name: "Researcher" });
      await user.click(screen.getByRole("button", { name: "Confirm" }));
      expect(dispatch).not.toHaveBeenCalled();
      expect(screen.getByRole("alert")).toHaveTextContent(
        "Cannot confirm yet. The agent is missing a valid agent id, an instruction section, a description (a sub-agent is delegated to by it).",
      );
    });

    it("confirms a complete agent, and shows the reducer's refusal if there is one", async () => {
      const user = userEvent.setup();
      const { dispatch } = renderEditor(complete);
      await user.click(screen.getByRole("button", { name: "Confirm" }));
      expect(dispatch).toHaveBeenCalledWith(
        action("SET_AGENT_STATUS", { status: "CONFIRMED" }),
        expect.any(Function),
      );
      expect(screen.queryByRole("alert")).toBeNull();
      const [, onErrors] = dispatch.mock.calls[0] as [
        unknown,
        (errors: Error[]) => void,
      ];
      act(() => onErrors([new Error("The agent is missing a name.")]));
      expect(screen.getByRole("alert")).toHaveTextContent(
        "The agent is missing a name.",
      );
    });

    it("is read-only once confirmed, until Reopen", async () => {
      const user = userEvent.setup();
      const { dispatch } = renderEditor({ ...complete, status: "CONFIRMED" });
      expect(screen.getByText("Confirmed")).toBeInTheDocument();
      expect(screen.queryByRole("button", { name: "Confirm" })).toBeNull();
      expect(screen.queryByRole("button", { name: "Add section" })).toBeNull();
      expect(screen.getByLabelText("Agent id")).toBeDisabled();
      expect(screen.getByDisplayValue("You build packages.")).toBeDisabled();
      expect(screen.getByLabelText("Memory")).toBeDisabled();
      await user.click(screen.getByRole("button", { name: "Reopen" }));
      expect(dispatch).toHaveBeenCalledWith(
        action("SET_AGENT_STATUS", { status: "DRAFT" }),
      );
    });
  });
});
