# Agent specifications

An agent specification is a `powerhouse/agent` document under **Specify** in Vetra Studio, beside
the package's document models, editors, apps, processors and subgraphs. One document describes one
agent the package will run: who it is, which model it uses, what it is told, which tools and skills
it may use, and which sub-agents it delegates to.

Nothing is generated from the document yet. It records the intent; the code generation that turns
it into a running agent comes with a later release (see [What will be generated](#what-will-be-generated)).

## Create one

In the Specs tree, open **Specify** and click **+**, then pick **Agent**. The document is filed under
`specify/agents/` in the package drive, and its editor opens. A sub-agent is a second Agent document
with the role **Sub-agent** (below).

The `@powerhousedao/vetra` package ships the model and the editor. The Studio agent and the `spec-*`
commands learn the type in a later `vetra-cli` release; until then you fill the document in the editor.

## Fields

| Field | What it holds |
| --- | --- |
| Name | The display name. Later the profile file name. |
| Agent id | The id, `^[a-z][a-z0-9-]*$`. Derived from the name until you set it. See [The agent id rule](#the-agent-id-rule). |
| Role | **Main agent** or **Sub-agent**. Only a main agent delegates, so switching to **Sub-agent** clears the sub-agents list. |
| Description | What the agent is for. Optional for a main agent, required for a sub-agent: a main agent delegates to a sub-agent by its description. |
| Image | The avatar the chat shows, a URL or a data URI. No upload. |
| Model | The model id (empty means the host's model for the role), the provider (`openrouter`, or the host's setting) and the name of the environment variable that holds the API key. |
| Instructions | Ordered sections, each a title and markdown. Together they become the agent's profile. At least one is needed to confirm. |
| Tool patterns | Globs over command ids and MCP tool names. Empty means the host's default: every tool for a main agent, none for a sub-agent. |
| Skills | Skill ids by name. Intent only until the host filters skills per agent. |
| Sub-agents | Main agent only. References to the drive's sub-agent documents, each under a key. See [Sub-agents are documents](#sub-agents-are-documents). |
| Memory | On or off, with the last-messages count (at least 1), semantic recall and working memory; each option left at **Default** means the framework default. |
| Workspace | Main agent only. Whether the agent gets a workspace with file tools. |
| Max steps | The most tool steps one run may take, at least 1. Empty means the framework default. |
| Status | **Draft** or **Confirmed**. |

Each field saves with its own operation: text when you leave the field or press Enter, a list as a
whole, an unchanged value not at all.

## The agent id rule

The agent id matches `^[a-z][a-z0-9-]*$`: lower-case letters, digits and hyphens, starting with a
letter. It becomes the Mastra agent id and the key under `prompts.agents` in a `Cli` host.

The editor derives it from the name until you set it by hand: the name `Order Desk 2` gives
`order-desk-2`. Once set by hand, a new name leaves it alone. An id outside the rule is refused in
the editor and by the document model (`InvalidAgentIdError`), so a stored document never carries
one.

## Sub-agents are documents

A sub-agent is its own `powerhouse/agent` document with the role **Sub-agent**. It has the same
fields as a main agent and its instructions are as long, so it is not embedded in the main agent's
document.

The main agent's **Sub-agents** section lists the drive's other Agent documents with that role.
Picking one adds a reference with a key, by default the sub-agent's id in camelCase (`order-desk` becomes
`orderDesk`). The key is unique in the list and becomes the delegation tool `agent-<key>`. **Open**
goes to the sub-agent's document; the arrows order the list.

The reference is the sub-agent's document id, so it holds inside the drive. A single Agent document
exported as a `.phd` file and imported elsewhere loses the link; the editor then shows the reference
as **Missing document**.

## Confirm

**Confirm** runs the completeness check: a name, a valid agent id, at least one instruction section
and, for a sub-agent, a description. When something is missing, the editor says what and changes
nothing. When the check passes, the document becomes **Confirmed** and the form read-only.
**Reopen** sets it back to **Draft**.

Confirming an agent specification starts no code generation.

## What will be generated

When the code generation resumes, an Agent document is the source for one of:

- a `Cli` host's agents: the `prompts.agents` entry (name, sections, skills), the profile
  `agents/agent-profiles/<name>.md` built from the instruction sections, and `agents/agent.ts`
  with one Mastra `Agent` per sub-agent and the main agent over them, carrying the tool patterns,
  memory, workspace and step limit;
- a `mastra-runner` host, with the model, the API-key variable and the instructions.

Two fields are recorded now and honoured later: the model per agent (a `Cli` host today runs one
model per role) and the skills per agent (a host today offers every skill to every agent).

## In code

The model lives in `@powerhousedao/vetra/document-models/agent-module`, declared with
`defineDocumentModel`. Import `Agent` from it and take `Agent.actions`, `Agent.reducer` and
`Agent.utils`; the document type is `DocumentOf<typeof Agent>` from `document-model`. The editor is
`agent-editor` in `@powerhousedao/vetra/editors`.

The operations, one per field group: `SET_AGENT_NAME`, `SET_AGENT_ID`, `SET_AGENT_DESCRIPTION`,
`SET_AGENT_IMAGE`, `SET_AGENT_ROLE`, `SET_AGENT_MODEL`, `ADD_INSTRUCTION_SECTION`,
`UPDATE_INSTRUCTION_SECTION`, `REMOVE_INSTRUCTION_SECTION`, `REORDER_INSTRUCTION_SECTIONS`,
`SET_TOOL_PATTERNS`, `SET_SKILLS`, `ADD_SUB_AGENT`, `UPDATE_SUB_AGENT`, `REMOVE_SUB_AGENT`,
`REORDER_SUB_AGENTS`, `SET_MEMORY`, `SET_WORKSPACE`, `SET_MAX_STEPS` and `SET_AGENT_STATUS`.
Ids of list items come from the caller (`generateId()`), so the reducers stay pure.
