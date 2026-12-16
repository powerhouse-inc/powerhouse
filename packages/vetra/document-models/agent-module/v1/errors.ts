/**
 * The operation errors of version 1 of powerhouse/agent.
 * Each operation lists the errors it throws.
 */
import { ph } from "document-model";

export const InvalidAgentIdError = ph.error("InvalidAgentIdError", {
  code: "INVALID_AGENT_ID",
  description:
    "The agent id does not match `^[a-z][a-z0-9-]*$`: lower-case letters, digits and hyphens, starting with a letter.",
});

export const DuplicateSectionError = ph.error("DuplicateSectionError", {
  code: "DUPLICATE_SECTION",
  description: "An instruction section already has the given id.",
});

export const SectionNotFoundError = ph.error("SectionNotFoundError", {
  code: "SECTION_NOT_FOUND",
  description: "No instruction section has the given id.",
});

export const InvalidOrderError = ph.error("InvalidOrderError", {
  code: "INVALID_ORDER",
  description: "The order does not list each existing item exactly once.",
});

export const InvalidToolPatternError = ph.error("InvalidToolPatternError", {
  code: "INVALID_TOOL_PATTERN",
  description: "A tool pattern is empty or whitespace.",
});

export const DuplicateSubAgentError = ph.error("DuplicateSubAgentError", {
  code: "DUPLICATE_SUB_AGENT",
  description: "A sub-agent reference already has the given id.",
});

export const DuplicateSubAgentKeyError = ph.error("DuplicateSubAgentKeyError", {
  code: "DUPLICATE_SUB_AGENT_KEY",
  description: "Another sub-agent reference already uses the key.",
});

export const InvalidSubAgentKeyError = ph.error("InvalidSubAgentKeyError", {
  code: "INVALID_SUB_AGENT_KEY",
  description: "A sub-agent key is empty or whitespace.",
});

export const DuplicateSubAgentDocumentError = ph.error(
  "DuplicateSubAgentDocumentError",
  {
    code: "DUPLICATE_SUB_AGENT_DOCUMENT",
    description: "Another sub-agent reference already points at the document.",
  },
);

export const SubAgentNotFoundError = ph.error("SubAgentNotFoundError", {
  code: "SUB_AGENT_NOT_FOUND",
  description: "No sub-agent reference has the given id.",
});

export const InvalidMemoryOptionError = ph.error("InvalidMemoryOptionError", {
  code: "INVALID_MEMORY_OPTION",
  description: "lastMessages is below 1.",
});

export const InvalidMaxStepsError = ph.error("InvalidMaxStepsError", {
  code: "INVALID_MAX_STEPS",
  description: "maxSteps is below 1.",
});

export const IncompleteAgentError = ph.error("IncompleteAgentError", {
  code: "INCOMPLETE_AGENT",
  description:
    "The specification cannot be confirmed: the name, the agent id or the first instruction section is missing, or a sub-agent has no description.",
});
