/**
 * Version 1 of the Agent document model: its metadata, state types and
 * initial state. An agent specification describes one agent a package will
 * run: who it is, which model it uses, what it is told, which tools and
 * skills it may use, and which sub-agents it delegates to. Nothing is
 * generated from it yet.
 */
import { defineDocumentModel, ph } from "document-model";

/** The pattern an agent id must match: the Mastra id and the `prompts.agents` key. */
export const AGENT_ID_PATTERN = /^[a-z][a-z0-9-]*$/;

export const AgentRole = ph.enum("AgentRole", {
  description:
    "Whether the agent is a package's main agent or a sub-agent another agent delegates to. A sub-agent is its own document, referenced by the main agent's `subAgents` list.",
  values: ["MAIN", "SUB"],
});

export const StatusType = ph.enum("StatusType", {
  description:
    "Lifecycle status of the specification.\n- DRAFT: still being edited.\n- CONFIRMED: complete; the completeness check passed.",
  values: ["DRAFT", "CONFIRMED"],
});

export const AgentModel = ph.object("AgentModel", {
  description:
    "The language model the agent runs on. An empty id means the host's setting for the agent's role.",
  fields: {
    id: ph.String({
      required: true,
      description:
        "The model id, such as `anthropic/claude-sonnet-4.6`. Empty means the host's role setting.",
    }),
    provider: ph.String({
      description:
        "The provider, such as `openrouter`. Null means the host's setting.",
    }),
    apiKeyEnv: ph.String({
      description:
        "The name of the environment variable that holds the provider's API key.",
    }),
  },
});

export const InstructionSection = ph.object("InstructionSection", {
  description:
    "One ordered section of the agent's instructions, in markdown. The sections together become the agent's profile.",
  fields: {
    id: ph.OID({ required: true, description: "Stable id of the section." }),
    title: ph.String({ required: true, description: "The section's heading." }),
    content: ph.String({
      required: true,
      description: "The section's body, markdown.",
    }),
  },
});

export const SubAgentRef = ph.object("SubAgentRef", {
  description:
    "A reference to a sub-agent's own `powerhouse/agent` document. The key becomes the delegation tool `agent-<key>`.",
  fields: {
    id: ph.OID({ required: true, description: "Stable id of the reference." }),
    key: ph.String({
      required: true,
      description:
        "The key the main agent delegates by; unique within the list. Becomes the tool `agent-<key>`.",
    }),
    agentDocumentId: ph.PHID({
      required: true,
      description:
        "The id of the sub-agent's `powerhouse/agent` document in the same drive.",
    }),
  },
});

export const AgentMemory = ph.object("AgentMemory", {
  description: "Whether the agent keeps memory between runs, and how.",
  fields: {
    enabled: ph.Boolean({
      required: true,
      description: "Whether the agent has memory at all.",
    }),
    lastMessages: ph.Int({
      description:
        "How many recent messages the agent is given back, at least 1. Null means the framework default.",
    }),
    semanticRecall: ph.Boolean({
      description:
        "Whether the agent recalls older messages by meaning. Null means the framework default.",
    }),
    workingMemory: ph.Boolean({
      description:
        "Whether the agent keeps a working-memory note. Null means the framework default.",
    }),
  },
});

export const AgentState = ph.object("AgentState", {
  description:
    "The specification of one agent a package runs: identity, model, instructions, tools, skills, sub-agents and run settings.",
  fields: {
    name: ph.String({
      required: true,
      description:
        "Display name of the agent; also the profile file name when code is generated.",
    }),
    agentId: ph.String({
      required: true,
      description:
        "The agent's id, `^[a-z][a-z0-9-]*$`: the Mastra id and the `prompts.agents` key. Derived from the name until set by hand.",
    }),
    description: ph.String({
      required: true,
      description:
        "What the agent is for. May be empty for a main agent; required for a sub-agent, which is delegated to by its description.",
    }),
    image: ph.String({
      description: "The avatar the chat shows: a URL or a data URI.",
    }),
    role: ph.ref(AgentRole, {
      required: true,
      description:
        "MAIN or SUB. Only a main agent delegates, so setting SUB clears `subAgents`.",
    }),
    model: ph.ref(AgentModel, {
      required: true,
      description: "The model the agent runs on.",
    }),
    instructions: ph.list(ph.ref(InstructionSection, { required: true }), {
      required: true,
      description:
        "The ordered instruction sections. At least one is needed to confirm.",
    }),
    toolPatterns: ph.list(ph.String({ required: true }), {
      required: true,
      description:
        "Globs over command ids and MCP tool names the agent may use. Empty means the host's default: every tool for a main agent, none for a sub-agent.",
    }),
    skills: ph.list(ph.String({ required: true }), {
      required: true,
      description:
        "The ids of the skills the agent may use. Intent only until the host filters skills per agent.",
    }),
    subAgents: ph.list(ph.ref(SubAgentRef, { required: true }), {
      required: true,
      description:
        "The sub-agents a main agent delegates to, in order. Each is its own `powerhouse/agent` document with `role: SUB`.",
    }),
    memory: ph.ref(AgentMemory, {
      required: true,
      description: "The agent's memory settings.",
    }),
    workspace: ph.Boolean({
      required: true,
      description:
        "Whether a main agent gets a workspace with file tools. Ignored for a sub-agent.",
    }),
    maxSteps: ph.Int({
      description:
        "The most tool steps one run may take, at least 1. Null means the framework default.",
    }),
    status: ph.ref(StatusType, {
      required: true,
      description: "DRAFT or CONFIRMED.",
    }),
  },
});

export const agentModel = defineDocumentModel({
  id: "powerhouse/agent",
  name: "Agent",
  description:
    "Specifies an agent a Vetra package runs: its identity, model, instructions, tools, skills, sub-agents and run settings. Create one Agent document per agent; a sub-agent is its own document with role SUB, which the main agent's sub-agent list references. Nothing is generated from the document yet.",
  extension: ".agent",
  version: 1,
  author: { name: "Powerhouse", website: "https://powerhouse.inc" },
  scopes: {
    global: {
      schema: AgentState,
      initialValue: {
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
      },
    },
  },
});
