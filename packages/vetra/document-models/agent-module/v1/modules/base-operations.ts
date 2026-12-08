/**
 * The Agent operations: one per field group. Each declares its input and its
 * errors and changes the state in place. Ids of list items come from the
 * input, so the reducers stay pure.
 */
import { ph } from "document-model";
import {
  AGENT_ID_PATTERN,
  AgentRole,
  agentModel,
  StatusType,
} from "../definition.js";

const SectionNotFoundError = {
  code: "SECTION_NOT_FOUND",
  description: "No instruction section has the given id.",
};
const SubAgentNotFoundError = {
  code: "SUB_AGENT_NOT_FOUND",
  description: "No sub-agent reference has the given id.",
};
const DuplicateSubAgentKeyError = {
  code: "DUPLICATE_SUB_AGENT_KEY",
  description: "Another sub-agent reference already uses the key.",
};
const InvalidSubAgentKeyError = {
  code: "INVALID_SUB_AGENT_KEY",
  description: "A sub-agent key is empty or whitespace.",
};
const InvalidOrderError = {
  code: "INVALID_ORDER",
  description: "The order does not list each existing item exactly once.",
};
const DuplicateSubAgentDocumentError = {
  code: "DUPLICATE_SUB_AGENT_DOCUMENT",
  description: "Another sub-agent reference already points at the document.",
};

/** Whether `order` lists each of `ids` exactly once. */
function isPermutation(order: readonly string[], ids: readonly string[]) {
  return (
    order.length === ids.length &&
    new Set(order).size === order.length &&
    order.every((id) => ids.includes(id))
  );
}

/** `items` in the order of `order`, which must be a permutation of their ids. */
function inOrder<T extends { readonly id: string }>(
  items: readonly T[],
  order: readonly string[],
): T[] {
  return order.flatMap((id) => items.filter((item) => item.id === id));
}

function isBlank(value: string) {
  return value.trim() === "";
}

/** Whether `value` is a count of at least one; null and undefined mean the default. */
function isCount(value: number | null | undefined) {
  return value == null || value >= 1;
}

export const agentBaseOperations = agentModel.module("baseOperations", {
  description:
    "Set the agent's identity, model, instructions, tools, skills, sub-agents, run settings and lifecycle status.",
  operations: ({ global }) => ({
    setAgentName: global({
      description:
        "Set the agent's display name. The editor derives the agent id from it until the id is set by hand.",
      input: ph.input({
        fields: {
          name: ph.String({ required: true }),
        },
      }),
      reduce(state, input) {
        state.name = input.name;
      },
    }),

    setAgentId: global({
      description:
        "Set the agent id: `^[a-z][a-z0-9-]*$`, the Mastra id and the `prompts.agents` key.",
      input: ph.input({
        fields: {
          agentId: ph.String({ required: true }),
        },
      }),
      errors: {
        InvalidAgentIdError: {
          code: "INVALID_AGENT_ID",
          description:
            "The agent id does not match `^[a-z][a-z0-9-]*$`: lower-case letters, digits and hyphens, starting with a letter.",
        },
      },
      reduce(state, input, { errors }) {
        if (!AGENT_ID_PATTERN.test(input.agentId)) {
          throw new errors.InvalidAgentIdError(
            `"${input.agentId}" is not an agent id. Use lower-case letters, digits and hyphens, starting with a letter.`,
          );
        }
        state.agentId = input.agentId;
      },
    }),

    setAgentDescription: global({
      description:
        "Set what the agent is for. A sub-agent needs one before it can be confirmed.",
      input: ph.input({
        fields: {
          description: ph.String({ required: true }),
        },
      }),
      reduce(state, input) {
        state.description = input.description;
      },
    }),

    setAgentImage: global({
      description:
        "Set the avatar the chat shows, a URL or a data URI. Omit it to clear the image.",
      input: ph.input({
        fields: {
          image: ph.String(),
        },
      }),
      reduce(state, input) {
        state.image = input.image ?? null;
      },
    }),

    setAgentRole: global({
      description:
        "Set the role: MAIN for a package's main agent, SUB for an agent another agent delegates to. Only a main agent delegates, so SUB clears the sub-agent references.",
      input: ph.input({
        fields: {
          role: ph.ref(AgentRole, { required: true }),
        },
      }),
      reduce(state, input) {
        state.role = input.role;
        if (input.role === "SUB") state.subAgents = [];
      },
    }),

    setAgentModel: global({
      description:
        "Replace the model block: the model id (empty means the host's role setting), the provider and the API-key variable name. An omitted field is cleared.",
      input: ph.input({
        fields: {
          id: ph.String({ required: true }),
          provider: ph.String(),
          apiKeyEnv: ph.String(),
        },
      }),
      reduce(state, input) {
        state.model = {
          id: input.id,
          provider: input.provider ?? null,
          apiKeyEnv: input.apiKeyEnv ?? null,
        };
      },
    }),

    addInstructionSection: global({
      description:
        "Append an instruction section. The caller supplies a stable id so the section can be changed, moved and removed later.",
      input: ph.input({
        fields: {
          id: ph.OID({ required: true }),
          title: ph.String({ required: true }),
          content: ph.String({ required: true }),
        },
      }),
      errors: {
        DuplicateSectionError: {
          code: "DUPLICATE_SECTION",
          description: "An instruction section already has the given id.",
        },
      },
      reduce(state, input, { errors }) {
        if (state.instructions.some((section) => section.id === input.id)) {
          throw new errors.DuplicateSectionError(
            `An instruction section with id "${input.id}" already exists.`,
          );
        }
        state.instructions.push({
          id: input.id,
          title: input.title,
          content: input.content,
        });
      },
    }),

    updateInstructionSection: global({
      description:
        "Change an instruction section's title, its content, or both. An omitted field keeps its value.",
      input: ph.input({
        fields: {
          id: ph.OID({ required: true }),
          title: ph.String(),
          content: ph.String(),
        },
      }),
      errors: { SectionNotFoundError },
      reduce(state, input, { errors }) {
        const section = state.instructions.find((s) => s.id === input.id);
        if (section === undefined) {
          throw new errors.SectionNotFoundError(
            `No instruction section has id "${input.id}".`,
          );
        }
        if (input.title != null) section.title = input.title;
        if (input.content != null) section.content = input.content;
      },
    }),

    removeInstructionSection: global({
      description: "Remove an instruction section by its id.",
      input: ph.input({
        fields: {
          id: ph.OID({ required: true }),
        },
      }),
      errors: { SectionNotFoundError },
      reduce(state, input, { errors }) {
        const index = state.instructions.findIndex((s) => s.id === input.id);
        if (index === -1) {
          throw new errors.SectionNotFoundError(
            `No instruction section has id "${input.id}".`,
          );
        }
        state.instructions.splice(index, 1);
      },
    }),

    reorderInstructionSections: global({
      description:
        "Put the instruction sections in the given order: every existing id exactly once.",
      input: ph.input({
        fields: {
          order: ph.list(ph.OID({ required: true }), { required: true }),
        },
      }),
      errors: { SectionNotFoundError, InvalidOrderError },
      reduce(state, input, { errors }) {
        const ids = state.instructions.map((s) => s.id);
        const unknown = input.order.find((id) => !ids.includes(id));
        if (unknown !== undefined) {
          throw new errors.SectionNotFoundError(
            `No instruction section has id "${unknown}".`,
          );
        }
        if (!isPermutation(input.order, ids)) {
          throw new errors.InvalidOrderError(
            "The order must list each instruction section exactly once.",
          );
        }
        state.instructions = inOrder(state.instructions, input.order);
      },
    }),

    setToolPatterns: global({
      description:
        "Replace the tool patterns: globs over command ids and MCP tool names. Empty means the host's default (every tool for a main agent, none for a sub-agent).",
      input: ph.input({
        fields: {
          toolPatterns: ph.list(ph.String({ required: true }), {
            required: true,
          }),
        },
      }),
      errors: {
        InvalidToolPatternError: {
          code: "INVALID_TOOL_PATTERN",
          description: "A tool pattern is empty or whitespace.",
        },
      },
      reduce(state, input, { errors }) {
        if (input.toolPatterns.some(isBlank)) {
          throw new errors.InvalidToolPatternError(
            "A tool pattern cannot be empty.",
          );
        }
        state.toolPatterns = [...input.toolPatterns];
      },
    }),

    setSkills: global({
      description:
        "Replace the ids of the skills the agent may use. Intent only until the host filters skills per agent.",
      input: ph.input({
        fields: {
          skills: ph.list(ph.String({ required: true }), { required: true }),
        },
      }),
      reduce(state, input) {
        state.skills = [...input.skills];
      },
    }),

    addSubAgent: global({
      description:
        "Reference a sub-agent's document under a key. The key becomes the delegation tool `agent-<key>` and must be unique. The caller supplies a stable id for the reference.",
      input: ph.input({
        fields: {
          id: ph.OID({ required: true }),
          key: ph.String({ required: true }),
          agentDocumentId: ph.PHID({ required: true }),
        },
      }),
      errors: {
        DuplicateSubAgentError: {
          code: "DUPLICATE_SUB_AGENT",
          description: "A sub-agent reference already has the given id.",
        },
        DuplicateSubAgentKeyError,
        InvalidSubAgentKeyError,
        DuplicateSubAgentDocumentError,
      },
      reduce(state, input, { errors }) {
        if (state.subAgents.some((ref) => ref.id === input.id)) {
          throw new errors.DuplicateSubAgentError(
            `A sub-agent reference with id "${input.id}" already exists.`,
          );
        }
        if (isBlank(input.key)) {
          throw new errors.InvalidSubAgentKeyError(
            "A sub-agent key cannot be empty.",
          );
        }
        if (state.subAgents.some((ref) => ref.key === input.key)) {
          throw new errors.DuplicateSubAgentKeyError(
            `A sub-agent already uses the key "${input.key}".`,
          );
        }
        if (
          state.subAgents.some(
            (ref) => ref.agentDocumentId === input.agentDocumentId,
          )
        ) {
          throw new errors.DuplicateSubAgentDocumentError(
            `A sub-agent reference already points at document "${input.agentDocumentId}".`,
          );
        }
        state.subAgents.push({
          id: input.id,
          key: input.key,
          agentDocumentId: input.agentDocumentId,
        });
      },
    }),

    updateSubAgent: global({
      description:
        "Change a sub-agent reference's key, its document, or both. An omitted field keeps its value.",
      input: ph.input({
        fields: {
          id: ph.OID({ required: true }),
          key: ph.String(),
          agentDocumentId: ph.PHID(),
        },
      }),
      errors: {
        SubAgentNotFoundError,
        DuplicateSubAgentKeyError,
        InvalidSubAgentKeyError,
        DuplicateSubAgentDocumentError,
      },
      reduce(state, input, { errors }) {
        const ref = state.subAgents.find((r) => r.id === input.id);
        if (ref === undefined) {
          throw new errors.SubAgentNotFoundError(
            `No sub-agent reference has id "${input.id}".`,
          );
        }
        // Every check comes before the first assignment, so a refused
        // operation leaves the reference as it was.
        const others = state.subAgents.filter((other) => other.id !== input.id);
        if (input.key != null) {
          if (isBlank(input.key)) {
            throw new errors.InvalidSubAgentKeyError(
              "A sub-agent key cannot be empty.",
            );
          }
          if (others.some((other) => other.key === input.key)) {
            throw new errors.DuplicateSubAgentKeyError(
              `A sub-agent already uses the key "${input.key}".`,
            );
          }
        }
        if (
          input.agentDocumentId != null &&
          others.some(
            (other) => other.agentDocumentId === input.agentDocumentId,
          )
        ) {
          throw new errors.DuplicateSubAgentDocumentError(
            `A sub-agent reference already points at document "${input.agentDocumentId}".`,
          );
        }
        if (input.key != null) ref.key = input.key;
        if (input.agentDocumentId != null) {
          ref.agentDocumentId = input.agentDocumentId;
        }
      },
    }),

    removeSubAgent: global({
      description: "Remove a sub-agent reference by its id.",
      input: ph.input({
        fields: {
          id: ph.OID({ required: true }),
        },
      }),
      errors: { SubAgentNotFoundError },
      reduce(state, input, { errors }) {
        const index = state.subAgents.findIndex((r) => r.id === input.id);
        if (index === -1) {
          throw new errors.SubAgentNotFoundError(
            `No sub-agent reference has id "${input.id}".`,
          );
        }
        state.subAgents.splice(index, 1);
      },
    }),

    reorderSubAgents: global({
      description:
        "Put the sub-agent references in the given order: every existing id exactly once.",
      input: ph.input({
        fields: {
          order: ph.list(ph.OID({ required: true }), { required: true }),
        },
      }),
      errors: { SubAgentNotFoundError, InvalidOrderError },
      reduce(state, input, { errors }) {
        const ids = state.subAgents.map((r) => r.id);
        const unknown = input.order.find((id) => !ids.includes(id));
        if (unknown !== undefined) {
          throw new errors.SubAgentNotFoundError(
            `No sub-agent reference has id "${unknown}".`,
          );
        }
        if (!isPermutation(input.order, ids)) {
          throw new errors.InvalidOrderError(
            "The order must list each sub-agent exactly once.",
          );
        }
        state.subAgents = inOrder(state.subAgents, input.order);
      },
    }),

    setMemory: global({
      description:
        "Replace the memory settings. An omitted option means the framework default; lastMessages, when given, is at least 1.",
      input: ph.input({
        fields: {
          enabled: ph.Boolean({ required: true }),
          lastMessages: ph.Int(),
          semanticRecall: ph.Boolean(),
          workingMemory: ph.Boolean(),
        },
      }),
      errors: {
        InvalidMemoryOptionError: {
          code: "INVALID_MEMORY_OPTION",
          description: "lastMessages is below 1.",
        },
      },
      reduce(state, input, { errors }) {
        if (!isCount(input.lastMessages)) {
          throw new errors.InvalidMemoryOptionError(
            `lastMessages must be at least 1, not ${input.lastMessages}. Omit it for the framework default.`,
          );
        }
        state.memory = {
          enabled: input.enabled,
          lastMessages: input.lastMessages ?? null,
          semanticRecall: input.semanticRecall ?? null,
          workingMemory: input.workingMemory ?? null,
        };
      },
    }),

    setWorkspace: global({
      description: "Set whether a main agent gets a workspace with file tools.",
      input: ph.input({
        fields: {
          workspace: ph.Boolean({ required: true }),
        },
      }),
      reduce(state, input) {
        state.workspace = input.workspace;
      },
    }),

    setMaxSteps: global({
      description:
        "Set the most tool steps one run may take, at least 1. Omit it for the framework default.",
      input: ph.input({
        fields: {
          maxSteps: ph.Int(),
        },
      }),
      errors: {
        InvalidMaxStepsError: {
          code: "INVALID_MAX_STEPS",
          description: "maxSteps is below 1.",
        },
      },
      reduce(state, input, { errors }) {
        if (!isCount(input.maxSteps)) {
          throw new errors.InvalidMaxStepsError(
            `maxSteps must be at least 1, not ${input.maxSteps}. Omit it for the framework default.`,
          );
        }
        state.maxSteps = input.maxSteps ?? null;
      },
    }),

    setAgentStatus: global({
      description:
        "Move the specification between DRAFT and CONFIRMED. CONFIRMED needs a name, a valid agent id, at least one instruction section and, for a sub-agent, a description.",
      input: ph.input({
        fields: {
          status: ph.ref(StatusType, { required: true }),
        },
      }),
      errors: {
        IncompleteAgentError: {
          code: "INCOMPLETE_AGENT",
          description:
            "The specification cannot be confirmed: the name, the agent id or the first instruction section is missing, or a sub-agent has no description.",
        },
      },
      reduce(state, input, { errors }) {
        if (input.status === "CONFIRMED") {
          const missing = missingForConfirm(state);
          if (missing.length > 0) {
            throw new errors.IncompleteAgentError(
              `The agent is missing ${missing.join(", ")}.`,
            );
          }
        }
        state.status = input.status;
      },
    }),
  }),
});

/**
 * What a specification still needs before it can be confirmed, in the words
 * the editor shows. Empty when it is complete.
 */
export function missingForConfirm(state: {
  readonly name: string;
  readonly agentId: string;
  readonly description: string;
  readonly role: "MAIN" | "SUB";
  readonly instructions: readonly unknown[];
}): string[] {
  const missing: string[] = [];
  if (isBlank(state.name)) missing.push("a name");
  if (!AGENT_ID_PATTERN.test(state.agentId)) missing.push("a valid agent id");
  if (state.instructions.length === 0) {
    missing.push("an instruction section");
  }
  if (state.role === "SUB" && isBlank(state.description)) {
    missing.push("a description (a sub-agent is delegated to by it)");
  }
  return missing;
}
