import { ph } from "document-model";
import { AssistantContentPartInput, chatSessionModel } from "../definition.js";
import {
  ContentPartNotFoundError,
  InvalidContentPartError,
  MessageNotFoundError,
  NotAssistantMessageError,
} from "../errors.js";

export const agentOperations = chatSessionModel.module("agent", {
  description:
    "LLM/assistant operations: adding responses, streaming content parts, recording token usage.",
  operations: ({ global }) => ({
    addAssistantMessage: global({
      description:
        "Add a complete assistant message with text, tool calls, reasoning, and/or file content parts.",
      input: {
        id: ph.OID({ required: true }),
        content: ph.list(
          ph.ref(AssistantContentPartInput, { required: true }),
          {
            required: true,
          },
        ),
        stepIndex: ph.Int(),
        createdAt: ph.DateTime({ required: true }),
      },
      errors: [InvalidContentPartError],
      reduce(state, input) {
        for (const p of input.content) {
          if ((p.type === "TEXT" || p.type === "REASONING") && !p.text) {
            throw new InvalidContentPartError(p.type + " part requires text");
          }
          if (p.type === "TOOL_CALL") {
            if (!p.toolCallId)
              throw new InvalidContentPartError(
                "TOOL_CALL part requires toolCallId",
              );
            if (!p.toolName)
              throw new InvalidContentPartError(
                "TOOL_CALL part requires toolName",
              );
          }
          if (p.type === "ERROR" && !p.error) {
            throw new InvalidContentPartError(
              "ERROR part requires error field",
            );
          }
        }
        const parts = input.content.map((p) => ({
          id: p.id,
          type: p.type,
          text: p.text ?? null,
          toolCallId: p.toolCallId ?? null,
          toolName: p.toolName ?? null,
          args: p.args ?? null,
          result: null,
          isError: null,
          mediaType: p.mediaType ?? null,
          url: p.url ?? null,
          attachment: p.attachment ?? null,
          filename: p.filename ?? null,
          error: p.error ?? null,
        }));
        state.messages.push({
          id: input.id,
          role: "ASSISTANT",
          content: parts,
          stepIndex: input.stepIndex ?? null,
          createdAt: input.createdAt,
          usage: null,
          finishedAt: null,
          finishReason: null,
          pickedUpAt: null,
          failure: null,
        });
        if (state.usage) {
          state.usage.totalMessages += 1;
          const toolCalls = parts.filter((p) => p.type === "TOOL_CALL").length;
          state.usage.totalToolCalls += toolCalls;
        }
      },
    }),
    appendAssistantContent: global({
      description:
        "Add a content part to an existing assistant message. Used during streaming to build up a message incrementally.",
      input: {
        messageId: ph.OID({ required: true }),
        part: ph.ref(AssistantContentPartInput, { required: true }),
      },
      errors: [
        MessageNotFoundError,
        NotAssistantMessageError,
        InvalidContentPartError,
      ],
      reduce(state, input) {
        const msg = state.messages.find((m) => m.id === input.messageId);
        if (!msg)
          throw new MessageNotFoundError(
            "Message not found: " + input.messageId,
          );
        if (msg.role !== "ASSISTANT")
          throw new NotAssistantMessageError(
            "Can only append to ASSISTANT messages",
          );
        const p = input.part;
        if ((p.type === "TEXT" || p.type === "REASONING") && !p.text) {
          throw new InvalidContentPartError(p.type + " part requires text");
        }
        if (p.type === "TOOL_CALL") {
          if (!p.toolCallId)
            throw new InvalidContentPartError(
              "TOOL_CALL part requires toolCallId",
            );
          if (!p.toolName)
            throw new InvalidContentPartError(
              "TOOL_CALL part requires toolName",
            );
        }
        if (p.type === "ERROR" && !p.error) {
          throw new InvalidContentPartError("ERROR part requires error field");
        }
        msg.content.push({
          id: p.id,
          type: p.type,
          text: p.text ?? null,
          toolCallId: p.toolCallId ?? null,
          toolName: p.toolName ?? null,
          args: p.args ?? null,
          result: null,
          isError: null,
          mediaType: p.mediaType ?? null,
          url: p.url ?? null,
          attachment: p.attachment ?? null,
          filename: p.filename ?? null,
          error: p.error ?? null,
        });
        if (state.usage && p.type === "TOOL_CALL")
          state.usage.totalToolCalls += 1;
      },
    }),
    updateAssistantContent: global({
      description:
        "Update an existing content part within an assistant message. Used to accumulate streamed text deltas.",
      input: {
        messageId: ph.OID({ required: true }),
        partId: ph.OID({ required: true }),
        text: ph.String(),
        args: ph.String(),
        error: ph.String(),
      },
      errors: [MessageNotFoundError, ContentPartNotFoundError],
      reduce(state, input) {
        const msg = state.messages.find((m) => m.id === input.messageId);
        if (!msg)
          throw new MessageNotFoundError(
            "Message not found: " + input.messageId,
          );
        const part = msg.content.find((p) => p.id === input.partId);
        if (!part)
          throw new ContentPartNotFoundError(
            "Content part not found: " + input.partId,
          );
        if (input.text) part.text = input.text;
        if (input.args) part.args = input.args;
        if (input.error) part.error = input.error;
      },
    }),
    setMessageUsage: global({
      description: "Record token usage for a specific message.",
      input: {
        messageId: ph.OID({ required: true }),
        promptTokens: ph.Int(),
        completionTokens: ph.Int(),
        totalTokens: ph.Int(),
      },
      errors: [MessageNotFoundError],
      reduce(state, input) {
        const msg = state.messages.find((m) => m.id === input.messageId);
        if (!msg)
          throw new MessageNotFoundError(
            "Message not found: " + input.messageId,
          );
        msg.usage = {
          promptTokens: input.promptTokens ?? null,
          completionTokens: input.completionTokens ?? null,
          totalTokens: input.totalTokens ?? null,
        };
      },
    }),
    finishAssistantMessage: global({
      description:
        "Mark an assistant message as the final message of the agent's turn.",
      input: {
        messageId: ph.OID({ required: true }),
        finishReason: ph.String(),
        finishedAt: ph.DateTime({ required: true }),
      },
      errors: [MessageNotFoundError],
      reduce(state, input) {
        const msg = state.messages.find((m) => m.id === input.messageId);
        if (!msg)
          throw new MessageNotFoundError(
            "Message not found: " + input.messageId,
          );
        msg.finishedAt = input.finishedAt;
        msg.finishReason = input.finishReason ?? null;
      },
    }),
    markMessagePickedUp: global({
      description:
        "The agent records that it picked up a user message and is starting its turn.",
      input: {
        messageId: ph.OID({ required: true }),
        pickedUpAt: ph.DateTime({ required: true }),
      },
      errors: [
        MessageNotFoundError.describe(
          "The message to mark as picked up does not exist in the session.",
        ),
      ],
      reduce(state, input) {
        const msg = state.messages.find((m) => m.id === input.messageId);
        if (!msg)
          throw new MessageNotFoundError(
            "Message not found: " + input.messageId,
          );
        msg.pickedUpAt = input.pickedUpAt;
      },
    }),
    failTurn: global({
      description:
        "The agent turn for a user message failed. Appends a finished ASSISTANT message with an ERROR part and the failure details. The session stays ACTIVE so the user can retry or keep chatting.",
      input: {
        id: ph.OID({ required: true }),
        userMessageId: ph.OID({ required: true }),
        code: ph.String({ required: true }),
        message: ph.String({ required: true }),
        retryable: ph.Boolean({ required: true }),
        failedAt: ph.DateTime({ required: true }),
      },
      reduce(state, input) {
        state.messages.push({
          id: input.id,
          role: "ASSISTANT",
          content: [
            {
              id: input.id + "-error",
              type: "ERROR",
              text: null,
              toolCallId: null,
              toolName: null,
              args: null,
              result: null,
              isError: null,
              mediaType: null,
              url: null,
              attachment: null,
              filename: null,
              error: input.message,
            },
          ],
          stepIndex: null,
          createdAt: input.failedAt,
          usage: null,
          finishedAt: input.failedAt,
          finishReason: "error",
          pickedUpAt: null,
          failure: {
            userMessageId: input.userMessageId,
            code: input.code,
            message: input.message,
            retryable: input.retryable,
            failedAt: input.failedAt,
          },
        });
        if (state.usage) state.usage.totalMessages += 1;
      },
    }),
    clearRetryRequest: global({
      description:
        "The agent acknowledges a retry request by clearing retryRequestedFor before it re-runs the turn.",
      // `_` keeps the served input as legacy declared it; `{}` would serve `_empty`.
      input: { _: ph.Boolean() },
      reduce(state) {
        state.retryRequestedFor = null;
        state.retryRequestedAt = null;
      },
    }),
  }),
});
