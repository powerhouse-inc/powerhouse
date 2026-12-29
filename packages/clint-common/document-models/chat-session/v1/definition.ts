/**
 * Version 1 of the ChatSession document model: its metadata, its state types,
 * the content-part inputs its operations share, and its initial state.
 */
import { defineDocumentModel, ph } from "document-model";

export const SessionStatus = ph.enum("SessionStatus", {
  values: ["ACTIVE", "COMPLETED", "ABORTED", "ERROR"],
});

export const MessageRole = ph.enum("MessageRole", {
  values: ["SYSTEM", "USER", "ASSISTANT", "TOOL"],
});

export const ContentPartType = ph.enum("ContentPartType", {
  values: [
    "TEXT",
    "IMAGE",
    "FILE",
    "TOOL_CALL",
    "TOOL_RESULT",
    "REASONING",
    "ERROR",
  ],
});

export const AgentInfo = ph.object("AgentInfo", {
  fields: {
    id: ph.String(),
    name: ph.String(),
    model: ph.String(),
    description: ph.String(),
    attachment: ph.AttachmentRef(),
  },
});

export const MessageUsage = ph.object("MessageUsage", {
  fields: {
    promptTokens: ph.Int(),
    completionTokens: ph.Int(),
    totalTokens: ph.Int(),
  },
});

export const UsageSummary = ph.object("UsageSummary", {
  fields: {
    totalPromptTokens: ph.Int({ required: true }),
    totalCompletionTokens: ph.Int({ required: true }),
    totalTokens: ph.Int({ required: true }),
    totalSteps: ph.Int({ required: true }),
    totalMessages: ph.Int({ required: true }),
    totalToolCalls: ph.Int({ required: true }),
  },
});

export const ContentPart = ph.object("ContentPart", {
  fields: {
    id: ph.OID({ required: true }),
    type: ph.ref(ContentPartType, { required: true }),
    text: ph.String(),
    toolCallId: ph.String(),
    toolName: ph.String(),
    args: ph.String(),
    result: ph.String(),
    isError: ph.Boolean(),
    mediaType: ph.String(),
    url: ph.URL(),
    attachment: ph.AttachmentRef(),
    filename: ph.String(),
    error: ph.String(),
  },
});

export const TurnFailure = ph.object("TurnFailure", {
  fields: {
    userMessageId: ph.OID({ required: true }),
    code: ph.String({ required: true }),
    message: ph.String({ required: true }),
    retryable: ph.Boolean({ required: true }),
    failedAt: ph.DateTime({ required: true }),
  },
});

export const Message = ph.object("Message", {
  fields: {
    id: ph.OID({ required: true }),
    role: ph.ref(MessageRole, { required: true }),
    content: ph.list(ph.ref(ContentPart, { required: true }), {
      required: true,
    }),
    stepIndex: ph.Int(),
    createdAt: ph.DateTime({ required: true }),
    usage: ph.ref(MessageUsage),
    finishedAt: ph.DateTime(),
    finishReason: ph.String(),
    pickedUpAt: ph.DateTime(),
    failure: ph.ref(TurnFailure),
  },
});

export const ChatSessionState = ph.object("ChatSessionState", {
  fields: {
    threadId: ph.String(),
    resourceId: ph.String(),
    agent: ph.ref(AgentInfo),
    status: ph.ref(SessionStatus, { required: true }),
    startedAt: ph.DateTime(),
    endedAt: ph.DateTime(),
    messages: ph.list(ph.ref(Message, { required: true }), { required: true }),
    usage: ph.ref(UsageSummary),
    interruptRequested: ph.Boolean(),
    retryRequestedFor: ph.OID(),
    retryRequestedAt: ph.DateTime(),
  },
});

export const AgentInfoInput = ph.input("AgentInfoInput", {
  fields: {
    id: ph.String(),
    name: ph.String(),
    model: ph.String(),
    description: ph.String(),
  },
});

export const UserContentPartInput = ph.input("UserContentPartInput", {
  fields: {
    id: ph.OID({ required: true }),
    type: ph.ref(ContentPartType, { required: true }),
    text: ph.String(),
    mediaType: ph.String(),
    url: ph.URL(),
    attachment: ph.AttachmentRef(),
    filename: ph.String(),
  },
});

export const AssistantContentPartInput = ph.input("AssistantContentPartInput", {
  fields: {
    id: ph.OID({ required: true }),
    type: ph.ref(ContentPartType, { required: true }),
    text: ph.String(),
    toolCallId: ph.String(),
    toolName: ph.String(),
    args: ph.String(),
    mediaType: ph.String(),
    url: ph.URL(),
    attachment: ph.AttachmentRef(),
    filename: ph.String(),
    error: ph.String(),
  },
});

export const ToolResultPartInput = ph.input("ToolResultPartInput", {
  fields: {
    id: ph.OID({ required: true }),
    type: ph.ref(ContentPartType, { required: true }),
    toolCallId: ph.String({ required: true }),
    toolName: ph.String({ required: true }),
    result: ph.String(),
    isError: ph.Boolean(),
    text: ph.String(),
    mediaType: ph.String(),
    url: ph.URL(),
    attachment: ph.AttachmentRef(),
  },
});

export const chatSessionModel = defineDocumentModel({
  id: "powerhouse/chat-session",
  name: "ChatSession",
  description:
    "Captures the complete transcript of a conversation session with a Mastra-powered AI agent, including system prompts, multi-modal user input, assistant responses, multi-step tool use, reasoning, and error states. Operations are split by actor role (system, user, agent, tool) for permission enforcement.",
  extension: "chat",
  version: 1,
  author: { name: "Powerhouse", website: "https://www.powerhouse.inc/" },

  scopes: {
    global: {
      schema: ChatSessionState,
      initialValue: {
        threadId: null,
        resourceId: null,
        agent: null,
        status: "ACTIVE",
        startedAt: null,
        endedAt: null,
        messages: [],
        usage: null,
        interruptRequested: false,
        retryRequestedFor: null,
        retryRequestedAt: null,
      },
    },
  },
});
