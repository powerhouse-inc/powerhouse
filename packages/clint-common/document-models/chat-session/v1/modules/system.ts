import { ph } from "document-model";
import {
  AgentInfoInput,
  SessionStatus,
  chatSessionModel,
} from "../definition.js";

export const systemOperations = chatSessionModel.module("system", {
  description:
    "Session lifecycle and framework-level operations. Controlled by the system/admin actor.",
  operations: ({ global }) => ({
    startSession: global({
      description:
        "Initialize a chat session with thread ID, resource ID, agent info, and start timestamp. Sets status to ACTIVE.",
      input: {
        threadId: ph.String({ required: true }),
        resourceId: ph.String({ required: true }),
        agent: ph.ref(AgentInfoInput, { required: true }),
        startedAt: ph.DateTime({ required: true }),
      },
      reduce(state, input) {
        state.threadId = input.threadId;
        state.resourceId = input.resourceId;
        state.agent = {
          id: input.agent.id ?? null,
          name: input.agent.name ?? null,
          model: input.agent.model ?? null,
          description: input.agent.description ?? null,
          attachment: null,
        };
        state.status = "ACTIVE";
        state.startedAt = input.startedAt;
        state.usage = {
          totalPromptTokens: 0,
          totalCompletionTokens: 0,
          totalTokens: 0,
          totalSteps: 0,
          totalMessages: 0,
          totalToolCalls: 0,
        };
        state.retryRequestedFor = null;
        state.retryRequestedAt = null;
      },
    }),
    setAgentInfo: global({
      description:
        "Update agent configuration (id, name, model, instructions).",
      input: {
        id: ph.String(),
        name: ph.String(),
        model: ph.String(),
        description: ph.String(),
      },
      reduce(state, input) {
        if (!state.agent) {
          state.agent = {
            id: null,
            name: null,
            model: null,
            description: null,
            attachment: null,
          };
        }
        if (input.id) state.agent.id = input.id;
        if (input.name) state.agent.name = input.name;
        if (input.model) state.agent.model = input.model;
        if (input.description) state.agent.description = input.description;
      },
    }),
    endSession: global({
      description:
        "Mark the session as completed or errored with an end timestamp.",
      input: {
        status: ph.ref(SessionStatus, { required: true }),
        endedAt: ph.DateTime({ required: true }),
      },
      reduce(state, input) {
        state.status = input.status;
        state.endedAt = input.endedAt;
      },
    }),
    updateUsageSummary: global({
      description:
        "Update cumulative token usage and message/tool-call counts for the session.",
      input: {
        totalPromptTokens: ph.Int(),
        totalCompletionTokens: ph.Int(),
        totalTokens: ph.Int(),
        totalSteps: ph.Int(),
        totalMessages: ph.Int(),
        totalToolCalls: ph.Int(),
      },
      reduce(state, input) {
        if (!state.usage) {
          state.usage = {
            totalPromptTokens: 0,
            totalCompletionTokens: 0,
            totalTokens: 0,
            totalSteps: 0,
            totalMessages: 0,
            totalToolCalls: 0,
          };
        }
        if (
          input.totalPromptTokens !== undefined &&
          input.totalPromptTokens !== null
        )
          state.usage.totalPromptTokens = input.totalPromptTokens;
        if (
          input.totalCompletionTokens !== undefined &&
          input.totalCompletionTokens !== null
        )
          state.usage.totalCompletionTokens = input.totalCompletionTokens;
        if (input.totalTokens !== undefined && input.totalTokens !== null)
          state.usage.totalTokens = input.totalTokens;
        if (input.totalSteps !== undefined && input.totalSteps !== null)
          state.usage.totalSteps = input.totalSteps;
        if (input.totalMessages !== undefined && input.totalMessages !== null)
          state.usage.totalMessages = input.totalMessages;
        if (input.totalToolCalls !== undefined && input.totalToolCalls !== null)
          state.usage.totalToolCalls = input.totalToolCalls;
      },
    }),
    addSystemMessage: global({
      description:
        "Add a system prompt or instruction message to the conversation.",
      input: {
        id: ph.OID({ required: true }),
        text: ph.String({ required: true }),
        createdAt: ph.DateTime({ required: true }),
      },
      reduce(state, input) {
        state.messages.push({
          id: input.id,
          role: "SYSTEM",
          content: [
            {
              id: input.id + "-text",
              type: "TEXT",
              text: input.text,
              toolCallId: null,
              toolName: null,
              args: null,
              result: null,
              isError: null,
              mediaType: null,
              url: null,
              attachment: null,
              filename: null,
              error: null,
            },
          ],
          stepIndex: null,
          createdAt: input.createdAt,
          usage: null,
          finishedAt: null,
          finishReason: null,
          pickedUpAt: null,
          failure: null,
        });
        if (state.usage) state.usage.totalMessages += 1;
      },
    }),
    setAgentImage: global({
      description: "Set or clear the agent avatar attachment ref.",
      input: { attachment: ph.AttachmentRef() },
      reduce(state, input) {
        if (!state.agent) {
          state.agent = {
            id: null,
            name: null,
            model: null,
            description: null,
            attachment: null,
          };
        }
        state.agent.attachment = input.attachment ?? null;
      },
    }),
    setAgentDescription: global({
      description: "Set or update the agent description text.",
      input: { description: ph.String({ required: true }) },
      reduce(state, input) {
        if (!state.agent) {
          state.agent = {
            id: null,
            name: null,
            model: null,
            description: null,
            attachment: null,
          };
        }
        state.agent.description = input.description;
      },
    }),
  }),
});
