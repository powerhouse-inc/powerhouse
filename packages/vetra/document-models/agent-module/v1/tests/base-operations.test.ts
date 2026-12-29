import type { ActionOf, DocumentOf } from "document-model";
import { describe, expect, it } from "vitest";
import { AgentV1, missingForConfirm } from "../../index.js";

const { actions, reducer, utils } = AgentV1;

type AgentDocument = DocumentOf<typeof AgentV1>;
type AgentAction = ActionOf<typeof AgentV1>;

/** Applies `steps` to a new document and returns it. */
function apply(...steps: AgentAction[]): AgentDocument {
  let document = utils.createDocument();
  for (const step of steps) document = reducer(document, step);
  return document;
}

/** The error of the last recorded operation. */
function lastError(document: AgentDocument) {
  const operation = document.operations.global.at(-1);
  return { message: operation?.error, code: operation?.errorCode };
}

const section = (id: string, title = id) =>
  actions.addInstructionSection({ id, title, content: `${title} content` });

const subAgent = (id: string, key = id) =>
  actions.addSubAgent({ id, key, agentDocumentId: `doc-${id}` });

describe("Agent v1 identity", () => {
  it("sets the name, the description and the image", () => {
    const document = apply(
      actions.setAgentName({ name: "Researcher" }),
      actions.setAgentDescription({ description: "Finds sources." }),
      actions.setAgentImage({ image: "data:image/png;base64,AAAA" }),
    );
    expect(document.state.global).toMatchObject({
      name: "Researcher",
      description: "Finds sources.",
      image: "data:image/png;base64,AAAA",
    });
  });

  it("clears the image when none is given", () => {
    const document = apply(
      actions.setAgentImage({ image: "https://example.com/a.png" }),
      actions.setAgentImage({}),
    );
    expect(document.state.global.image).toBeNull();
    expect(lastError(document).message).toBeUndefined();
  });

  it("sets an agent id that matches the pattern", () => {
    const document = apply(actions.setAgentId({ agentId: "research-2" }));
    expect(document.state.global.agentId).toBe("research-2");
  });

  it.each(["", "Researcher", "2nd", "my_agent", "my agent", "-x"])(
    "refuses the agent id %j with InvalidAgentIdError",
    (agentId) => {
      const document = apply(actions.setAgentId({ agentId }));
      expect(lastError(document)).toEqual({
        message: `"${agentId}" is not an agent id. Use lower-case letters, digits and hyphens, starting with a letter.`,
        code: "INVALID_AGENT_ID",
      });
      expect(document.state.global.agentId).toBe("");
    },
  );

  it("sets the role", () => {
    const document = apply(actions.setAgentRole({ role: "SUB" }));
    expect(document.state.global.role).toBe("SUB");
    expect(() =>
      actions.setAgentRole({ role: "LEAD" as unknown as "SUB" }),
    ).toThrow();
  });

  it("clears the sub-agent references when the role becomes SUB, and keeps them for MAIN", () => {
    const main = apply(
      subAgent("r", "researcher"),
      actions.setAgentRole({ role: "MAIN" }),
    );
    expect(main.state.global.subAgents).toHaveLength(1);
    const sub = reducer(main, actions.setAgentRole({ role: "SUB" }));
    expect(sub.state.global).toMatchObject({ role: "SUB", subAgents: [] });
    expect(lastError(sub).message).toBeUndefined();
  });
});

describe("Agent v1 model", () => {
  it("replaces the model block", () => {
    const document = apply(
      actions.setAgentModel({
        id: "anthropic/claude-sonnet-4.6",
        provider: "openrouter",
        apiKeyEnv: "OPENROUTER_API_KEY",
      }),
    );
    expect(document.state.global.model).toStrictEqual({
      id: "anthropic/claude-sonnet-4.6",
      provider: "openrouter",
      apiKeyEnv: "OPENROUTER_API_KEY",
    });
  });

  it("clears the provider and the key variable when they are omitted", () => {
    const document = apply(
      actions.setAgentModel({ id: "x", provider: "openrouter" }),
      actions.setAgentModel({ id: "" }),
    );
    expect(document.state.global.model).toStrictEqual({
      id: "",
      provider: null,
      apiKeyEnv: null,
    });
  });
});

describe("Agent v1 instruction sections", () => {
  it("appends sections in order", () => {
    const document = apply(section("a"), section("b"));
    expect(document.state.global.instructions.map((s) => s.id)).toEqual([
      "a",
      "b",
    ]);
    expect(document.state.global.instructions[0]).toStrictEqual({
      id: "a",
      title: "a",
      content: "a content",
    });
  });

  it("refuses a second section with the same id", () => {
    const document = apply(section("a"), section("a", "again"));
    expect(lastError(document)).toEqual({
      message: 'An instruction section with id "a" already exists.',
      code: "DUPLICATE_SECTION",
    });
    expect(document.state.global.instructions).toHaveLength(1);
  });

  it("updates the title, the content, or both, keeping omitted fields", () => {
    let document = apply(
      section("a"),
      actions.updateInstructionSection({ id: "a", title: "Tools" }),
    );
    expect(document.state.global.instructions[0]).toStrictEqual({
      id: "a",
      title: "Tools",
      content: "a content",
    });
    document = reducer(
      document,
      actions.updateInstructionSection({ id: "a", content: "Use them." }),
    );
    expect(document.state.global.instructions[0]).toStrictEqual({
      id: "a",
      title: "Tools",
      content: "Use them.",
    });
  });

  it("refuses to update, remove or order an unknown section", () => {
    const base = apply(section("a"));
    for (const action of [
      actions.updateInstructionSection({ id: "zz", title: "x" }),
      actions.removeInstructionSection({ id: "zz" }),
      actions.reorderInstructionSections({ order: ["zz"] }),
    ]) {
      const document = reducer(base, action);
      expect(lastError(document)).toEqual({
        message: 'No instruction section has id "zz".',
        code: "SECTION_NOT_FOUND",
      });
      expect(document.state.global.instructions).toHaveLength(1);
    }
  });

  it("removes a section", () => {
    const document = apply(
      section("a"),
      section("b"),
      actions.removeInstructionSection({ id: "a" }),
    );
    expect(document.state.global.instructions.map((s) => s.id)).toEqual(["b"]);
  });

  it("reorders the sections", () => {
    const document = apply(
      section("a"),
      section("b"),
      section("c"),
      actions.reorderInstructionSections({ order: ["c", "a", "b"] }),
    );
    expect(document.state.global.instructions.map((s) => s.id)).toEqual([
      "c",
      "a",
      "b",
    ]);
  });

  it("refuses an order that does not list every section once", () => {
    const base = apply(section("a"), section("b"));
    for (const order of [["a"], ["a", "a"], ["a", "b", "b"]]) {
      const document = reducer(
        base,
        actions.reorderInstructionSections({ order }),
      );
      expect(lastError(document)).toEqual({
        message: "The order must list each instruction section exactly once.",
        code: "INVALID_ORDER",
      });
      expect(document.state.global.instructions.map((s) => s.id)).toEqual([
        "a",
        "b",
      ]);
    }
  });
});

describe("Agent v1 tools and skills", () => {
  it("replaces the tool patterns and the skills at once", () => {
    const document = apply(
      actions.setToolPatterns({ toolPatterns: ["spec-*"] }),
      actions.setToolPatterns({ toolPatterns: ["reactor-*", "spec-get"] }),
      actions.setSkills({ skills: ["a", "b"] }),
      actions.setSkills({ skills: [] }),
    );
    expect(document.state.global.toolPatterns).toEqual([
      "reactor-*",
      "spec-get",
    ]);
    expect(document.state.global.skills).toEqual([]);
  });

  it("refuses an empty tool pattern", () => {
    const document = apply(
      actions.setToolPatterns({ toolPatterns: ["spec-*"] }),
      actions.setToolPatterns({ toolPatterns: ["reactor-*", "  "] }),
    );
    expect(lastError(document)).toEqual({
      message: "A tool pattern cannot be empty.",
      code: "INVALID_TOOL_PATTERN",
    });
    expect(document.state.global.toolPatterns).toEqual(["spec-*"]);
  });
});

describe("Agent v1 sub-agents", () => {
  it("adds references in order", () => {
    const document = apply(subAgent("r", "researcher"), subAgent("w"));
    expect(document.state.global.subAgents).toStrictEqual([
      { id: "r", key: "researcher", agentDocumentId: "doc-r" },
      { id: "w", key: "w", agentDocumentId: "doc-w" },
    ]);
  });

  it("refuses a second reference with the same id", () => {
    const document = apply(subAgent("r"), subAgent("r", "other"));
    expect(lastError(document)).toEqual({
      message: 'A sub-agent reference with id "r" already exists.',
      code: "DUPLICATE_SUB_AGENT",
    });
  });

  it("refuses a duplicate key on add and on update", () => {
    const base = apply(subAgent("r", "researcher"), subAgent("w", "writer"));
    for (const action of [
      subAgent("x", "researcher"),
      actions.updateSubAgent({ id: "w", key: "researcher" }),
    ]) {
      const document = reducer(base, action);
      expect(lastError(document)).toEqual({
        message: 'A sub-agent already uses the key "researcher".',
        code: "DUPLICATE_SUB_AGENT_KEY",
      });
      expect(document.state.global.subAgents).toEqual(
        base.state.global.subAgents,
      );
    }
  });

  it("keeps a reference's own key on update", () => {
    const document = apply(
      subAgent("r", "researcher"),
      actions.updateSubAgent({ id: "r", key: "researcher" }),
    );
    expect(lastError(document).message).toBeUndefined();
  });

  it("refuses an empty key on add and on update", () => {
    const base = apply(subAgent("r"));
    for (const action of [
      subAgent("x", " "),
      actions.updateSubAgent({ id: "r", key: "" }),
    ]) {
      const document = reducer(base, action);
      expect(lastError(document)).toEqual({
        message: "A sub-agent key cannot be empty.",
        code: "INVALID_SUB_AGENT_KEY",
      });
    }
  });

  it("updates the key, the document, or both", () => {
    const document = apply(
      subAgent("r"),
      actions.updateSubAgent({ id: "r", key: "research" }),
      actions.updateSubAgent({ id: "r", agentDocumentId: "doc-2" }),
      actions.updateSubAgent({ id: "r", agentDocumentId: "doc-2" }),
    );
    expect(lastError(document).message).toBeUndefined();
    expect(document.state.global.subAgents).toStrictEqual([
      { id: "r", key: "research", agentDocumentId: "doc-2" },
    ]);
  });

  it("refuses a document another reference already holds, on add and on update", () => {
    const base = apply(subAgent("r", "researcher"), subAgent("w", "writer"));
    for (const action of [
      actions.addSubAgent({ id: "x", key: "again", agentDocumentId: "doc-r" }),
      actions.updateSubAgent({ id: "w", agentDocumentId: "doc-r" }),
      actions.updateSubAgent({
        id: "w",
        key: "author",
        agentDocumentId: "doc-r",
      }),
    ]) {
      const document = reducer(base, action);
      expect(lastError(document)).toEqual({
        message: 'A sub-agent reference already points at document "doc-r".',
        code: "DUPLICATE_SUB_AGENT_DOCUMENT",
      });
      expect(document.state.global.subAgents).toEqual(
        base.state.global.subAgents,
      );
    }
  });

  it("refuses to update, remove or order an unknown reference", () => {
    const base = apply(subAgent("r"));
    for (const action of [
      actions.updateSubAgent({ id: "zz", key: "x" }),
      actions.removeSubAgent({ id: "zz" }),
      actions.reorderSubAgents({ order: ["zz"] }),
    ]) {
      const document = reducer(base, action);
      expect(lastError(document)).toEqual({
        message: 'No sub-agent reference has id "zz".',
        code: "SUB_AGENT_NOT_FOUND",
      });
      expect(document.state.global.subAgents).toHaveLength(1);
    }
  });

  it("removes and reorders references", () => {
    const document = apply(
      subAgent("a"),
      subAgent("b"),
      subAgent("c"),
      actions.removeSubAgent({ id: "b" }),
      actions.reorderSubAgents({ order: ["c", "a"] }),
    );
    expect(document.state.global.subAgents.map((r) => r.id)).toEqual([
      "c",
      "a",
    ]);
  });

  it("refuses an order that does not list every reference once", () => {
    const document = apply(
      subAgent("a"),
      subAgent("b"),
      actions.reorderSubAgents({ order: ["a"] }),
    );
    expect(lastError(document)).toEqual({
      message: "The order must list each sub-agent exactly once.",
      code: "INVALID_ORDER",
    });
  });
});

describe("Agent v1 run settings", () => {
  it("replaces the memory settings, defaulting omitted options to null", () => {
    let document = apply(
      actions.setMemory({
        enabled: true,
        lastMessages: 10,
        semanticRecall: true,
        workingMemory: false,
      }),
    );
    expect(document.state.global.memory).toStrictEqual({
      enabled: true,
      lastMessages: 10,
      semanticRecall: true,
      workingMemory: false,
    });
    document = reducer(document, actions.setMemory({ enabled: false }));
    expect(document.state.global.memory).toStrictEqual({
      enabled: false,
      lastMessages: null,
      semanticRecall: null,
      workingMemory: null,
    });
  });

  it("sets the workspace flag and the step limit", () => {
    let document = apply(
      actions.setWorkspace({ workspace: true }),
      actions.setMaxSteps({ maxSteps: 30 }),
    );
    expect(document.state.global).toMatchObject({
      workspace: true,
      maxSteps: 30,
    });
    document = reducer(document, actions.setMaxSteps({}));
    expect(document.state.global.maxSteps).toBeNull();
    expect(() =>
      actions.setMaxSteps({ maxSteps: "many" as unknown as number }),
    ).toThrow();
  });

  it.each([0, -5])("refuses a step limit of %i", (maxSteps) => {
    const document = apply(
      actions.setMaxSteps({ maxSteps: 30 }),
      actions.setMaxSteps({ maxSteps }),
    );
    expect(lastError(document)).toEqual({
      message: `maxSteps must be at least 1, not ${maxSteps}. Omit it for the framework default.`,
      code: "INVALID_MAX_STEPS",
    });
    expect(document.state.global.maxSteps).toBe(30);
  });

  it.each([0, -1])("refuses a last-messages count of %i", (lastMessages) => {
    const document = apply(
      actions.setMemory({ enabled: true, lastMessages: 10 }),
      actions.setMemory({ enabled: true, lastMessages }),
    );
    expect(lastError(document)).toEqual({
      message: `lastMessages must be at least 1, not ${lastMessages}. Omit it for the framework default.`,
      code: "INVALID_MEMORY_OPTION",
    });
    expect(document.state.global.memory.lastMessages).toBe(10);
  });

  it("accepts a step limit and a last-messages count of 1", () => {
    const document = apply(
      actions.setMaxSteps({ maxSteps: 1 }),
      actions.setMemory({ enabled: true, lastMessages: 1 }),
    );
    expect(document.operations.global.map((op) => op.error)).toEqual([
      undefined,
      undefined,
    ]);
    expect(document.state.global).toMatchObject({
      maxSteps: 1,
      memory: { lastMessages: 1 },
    });
  });
});

describe("Agent v1 status", () => {
  const complete = [
    actions.setAgentName({ name: "Vetra agent" }),
    actions.setAgentId({ agentId: "vetra-agent" }),
    section("base"),
  ];

  it("confirms a complete main agent and reopens it", () => {
    let document = apply(
      ...complete,
      actions.setAgentStatus({ status: "CONFIRMED" }),
    );
    expect(document.state.global.status).toBe("CONFIRMED");
    document = reducer(document, actions.setAgentStatus({ status: "DRAFT" }));
    expect(document.state.global.status).toBe("DRAFT");
  });

  it("refuses to confirm an empty specification, naming everything missing", () => {
    const document = apply(actions.setAgentStatus({ status: "CONFIRMED" }));
    expect(lastError(document)).toEqual({
      message:
        "The agent is missing a name, a valid agent id, an instruction section.",
      code: "INCOMPLETE_AGENT",
    });
    expect(document.state.global.status).toBe("DRAFT");
  });

  it.each([
    ["the name", actions.setAgentName({ name: "  " }), "a name"],
    [
      "the instruction section",
      actions.removeInstructionSection({ id: "base" }),
      "an instruction section",
    ],
  ])("refuses to confirm without %s", (_, undo, missing) => {
    const document = apply(
      ...complete,
      undo,
      actions.setAgentStatus({ status: "CONFIRMED" }),
    );
    expect(lastError(document).message).toBe(
      `The agent is missing ${missing}.`,
    );
  });

  it("needs a description to confirm a sub-agent, not a main agent", () => {
    const sub = apply(
      ...complete,
      actions.setAgentRole({ role: "SUB" }),
      actions.setAgentStatus({ status: "CONFIRMED" }),
    );
    expect(lastError(sub)).toEqual({
      message:
        "The agent is missing a description (a sub-agent is delegated to by it).",
      code: "INCOMPLETE_AGENT",
    });
    const described = reducer(
      reducer(
        sub,
        actions.setAgentDescription({ description: "Finds sources." }),
      ),
      actions.setAgentStatus({ status: "CONFIRMED" }),
    );
    expect(described.state.global.status).toBe("CONFIRMED");
  });

  it("reports what is missing the way the editor shows it", () => {
    expect(
      missingForConfirm({
        name: "",
        agentId: "Bad",
        description: "",
        role: "SUB",
        instructions: [],
      }),
    ).toEqual([
      "a name",
      "a valid agent id",
      "an instruction section",
      "a description (a sub-agent is delegated to by it)",
    ]);
    expect(
      missingForConfirm({
        name: "x",
        agentId: "x",
        description: "",
        role: "MAIN",
        instructions: [{}],
      }),
    ).toEqual([]);
  });

  it("refuses an input the declaration does not allow", () => {
    expect(() =>
      actions.setAgentStatus({ status: "DONE" as unknown as "DRAFT" }),
    ).toThrow();
    expect(() =>
      actions.addInstructionSection({
        id: "a",
        title: 1 as unknown as string,
        content: "",
      }),
    ).toThrow();
  });
});
