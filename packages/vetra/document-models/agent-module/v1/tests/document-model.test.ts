import { describe, expect, it } from "vitest";
import { Agent, AgentV1, agentUpgradeManifest } from "../../index.js";

const { actions, reducer, utils } = AgentV1;

describe("Agent v1", () => {
  it("creates a document with the declared initial state", () => {
    const document = utils.createDocument();
    expect(document.header.documentType).toBe("powerhouse/agent");
    expect(document.state.global).toStrictEqual({
      name: "",
      agentId: "",
      description: "",
      image: null,
      role: "MAIN",
      model: { id: "", provider: null, apiKeyEnv: null },
      instructions: [],
      toolPatterns: [],
      skills: [],
      subAgents: [],
      memory: {
        enabled: false,
        lastMessages: null,
        semanticRecall: null,
        workingMemory: null,
      },
      workspace: false,
      maxSteps: null,
      status: "DRAFT",
    });
    expect(utils.isStateOfType(document.state)).toBe(true);
    expect(utils.isDocumentOfType(document)).toBe(true);
    expect(utils.fileExtension).toBe(".agent");
  });

  it("is the latest version and publishes version 1 only", () => {
    expect(Agent).toBe(AgentV1);
    expect(Agent.version).toBe(1);
    expect(agentUpgradeManifest).toMatchObject({
      documentType: "powerhouse/agent",
      latestVersion: 1,
      supportedVersions: [1],
      upgrades: {},
    });
    expect(Agent.documentModel.global).toMatchObject({
      id: "powerhouse/agent",
      name: "Agent",
      extension: ".agent",
    });
  });

  it("exposes its operations in the stored specification, for hosts and agents", () => {
    const [specification] = Agent.documentModel.global.specifications;
    const operations = specification.modules.flatMap((module) =>
      module.operations.map((operation) => operation.name),
    );
    expect(operations).toEqual([
      "SET_AGENT_NAME",
      "SET_AGENT_ID",
      "SET_AGENT_DESCRIPTION",
      "SET_AGENT_IMAGE",
      "SET_AGENT_ROLE",
      "SET_AGENT_MODEL",
      "ADD_INSTRUCTION_SECTION",
      "UPDATE_INSTRUCTION_SECTION",
      "REMOVE_INSTRUCTION_SECTION",
      "REORDER_INSTRUCTION_SECTIONS",
      "SET_TOOL_PATTERNS",
      "SET_SKILLS",
      "ADD_SUB_AGENT",
      "UPDATE_SUB_AGENT",
      "REMOVE_SUB_AGENT",
      "REORDER_SUB_AGENTS",
      "SET_MEMORY",
      "SET_WORKSPACE",
      "SET_MAX_STEPS",
      "SET_AGENT_STATUS",
    ]);
    // A sub-agent reference names another document, so its id is a PHID.
    expect(specification.state.global.schema).toMatch(
      /agentDocumentId:\s*PHID!/,
    );
    expect(
      Object.keys(Agent.actions).filter((key) => key.endsWith("AgentStatus")),
    ).toEqual(["setAgentStatus"]);
    expect(Agent.actions.setAgentStatus({ status: "DRAFT" }).type).toBe(
      "SET_AGENT_STATUS",
    );
  });

  it("fills a main agent and confirms it", () => {
    let document = utils.createDocument();
    const steps = [
      actions.setAgentName({ name: "Vetra agent" }),
      actions.setAgentId({ agentId: "vetra-agent" }),
      actions.setAgentDescription({ description: "Builds packages." }),
      actions.setAgentImage({ image: "https://example.com/agent.png" }),
      actions.setAgentModel({
        id: "anthropic/claude-sonnet-4.6",
        provider: "openrouter",
        apiKeyEnv: "OPENROUTER_API_KEY",
      }),
      actions.addInstructionSection({
        id: "s1",
        title: "Base",
        content: "You build Powerhouse packages.",
      }),
      actions.setToolPatterns({ toolPatterns: ["spec-*", "reactor-*"] }),
      actions.setSkills({ skills: ["document-modeling"] }),
      actions.addSubAgent({
        id: "r1",
        key: "researcher",
        agentDocumentId: "doc-researcher",
      }),
      actions.setMemory({ enabled: true, lastMessages: 20 }),
      actions.setWorkspace({ workspace: true }),
      actions.setMaxSteps({ maxSteps: 80 }),
      actions.setAgentStatus({ status: "CONFIRMED" }),
    ];
    for (const action of steps) document = reducer(document, action);

    expect(document.operations.global.map((op) => op.error)).toEqual(
      steps.map(() => undefined),
    );
    expect(document.state.global).toStrictEqual({
      name: "Vetra agent",
      agentId: "vetra-agent",
      description: "Builds packages.",
      image: "https://example.com/agent.png",
      role: "MAIN",
      model: {
        id: "anthropic/claude-sonnet-4.6",
        provider: "openrouter",
        apiKeyEnv: "OPENROUTER_API_KEY",
      },
      instructions: [
        { id: "s1", title: "Base", content: "You build Powerhouse packages." },
      ],
      toolPatterns: ["spec-*", "reactor-*"],
      skills: ["document-modeling"],
      subAgents: [
        { id: "r1", key: "researcher", agentDocumentId: "doc-researcher" },
      ],
      memory: {
        enabled: true,
        lastMessages: 20,
        semanticRecall: null,
        workingMemory: null,
      },
      workspace: true,
      maxSteps: 80,
      status: "CONFIRMED",
    });
  });
});
