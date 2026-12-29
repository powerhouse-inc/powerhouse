import { ph } from "document-model";
import { UserContentPartInput, chatSessionModel } from "../definition.js";
import {
  InvalidContentPartError,
  MessageNotFoundError,
  NotUserMessageError,
  SessionNotResumableError,
} from "../errors.js";

export const userOperations = chatSessionModel.module("user", {
  description:
    "Human user operations: sending messages, deleting own messages, aborting the session.",
  operations: ({ global }) => ({
    addUserMessage: global({
      description:
        "Add a user message with text, image, and/or file content parts.",
      input: {
        id: ph.OID({ required: true }),
        content: ph.list(ph.ref(UserContentPartInput, { required: true }), {
          required: true,
        }),
        createdAt: ph.DateTime({ required: true }),
      },
      errors: [
        InvalidContentPartError.describe(
          "A content part is missing required fields for its type (e.g. TEXT without text).",
        ),
      ],
      reduce(state, input) {
        // interruptRequested resets only here and in RETRY_TURN: a set flag
        // tombstones a stopped turn until the next user message or retry.
        state.interruptRequested = false;
        // A new user message supersedes any pending retry request.
        state.retryRequestedFor = null;
        state.retryRequestedAt = null;
        for (const p of input.content) {
          if (p.type === "TEXT" && !p.text) {
            throw new InvalidContentPartError("TEXT part requires text");
          }
        }
        const parts = input.content.map((p) => ({
          id: p.id,
          type: p.type,
          text: p.text ?? null,
          toolCallId: null,
          toolName: null,
          args: null,
          result: null,
          isError: null,
          mediaType: p.mediaType ?? null,
          url: p.url ?? null,
          attachment: p.attachment ?? null,
          filename: p.filename ?? null,
          error: null,
        }));
        state.messages.push({
          id: input.id,
          role: "USER",
          content: parts,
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
    deleteUserMessage: global({
      description:
        "Remove a user message by ID. Only messages with role USER can be deleted.",
      input: { messageId: ph.OID({ required: true }) },
      errors: [
        MessageNotFoundError,
        NotUserMessageError.describe(
          "Only messages with role USER can be deleted via this operation.",
        ),
      ],
      reduce(state, input) {
        const idx = state.messages.findIndex((m) => m.id === input.messageId);
        if (idx === -1)
          throw new MessageNotFoundError(
            "Message not found: " + input.messageId,
          );
        if (state.messages[idx].role !== "USER")
          throw new NotUserMessageError("Can only delete USER messages");
        state.messages.splice(idx, 1);
        if (state.usage) state.usage.totalMessages -= 1;
      },
    }),
    abortSession: global({
      description:
        "User-initiated session abort. Sets status to ABORTED with end timestamp.",
      input: { endedAt: ph.DateTime({ required: true }) },
      reduce(state, input) {
        state.status = "ABORTED";
        state.endedAt = input.endedAt;
      },
    }),
    interruptAgent: global({
      description:
        "User-initiated interrupt of the in-flight agent turn. Sets interruptRequested so the agent watcher aborts the current stream. The session stays ACTIVE so the user can keep chatting.",
      // `_` keeps the served input as legacy declared it; `{}` would serve `_empty`.
      input: { _: ph.Boolean() },
      reduce(state) {
        state.interruptRequested = true;
      },
    }),
    retryTurn: global({
      description:
        "Ask the agent to run the turn for a user message again (e.g. after a failed turn). Sets retryRequestedFor; the agent clears it with CLEAR_RETRY_REQUEST once it picks the retry up.",
      input: {
        userMessageId: ph.OID({ required: true }),
        requestedAt: ph.DateTime({ required: true }),
      },
      errors: [
        MessageNotFoundError.describe(
          "The user message to retry does not exist in the session.",
        ),
        NotUserMessageError.describe(
          "Only the turn of a USER message can be retried.",
        ),
      ],
      reduce(state, input) {
        const msg = state.messages.find((m) => m.id === input.userMessageId);
        if (!msg)
          throw new MessageNotFoundError(
            "Message not found: " + input.userMessageId,
          );
        if (msg.role !== "USER")
          throw new NotUserMessageError(
            "Can only retry the turn of a USER message",
          );
        // A retry starts a turn like a new user message, so it clears a stale interrupt.
        state.interruptRequested = false;
        state.retryRequestedFor = input.userMessageId;
        state.retryRequestedAt = input.requestedAt;
      },
    }),
    resumeSession: global({
      description:
        "Reopen a session that ended in ERROR. Sets status back to ACTIVE and clears endedAt; messages and usage are kept.",
      input: { resumedAt: ph.DateTime({ required: true }) },
      errors: [SessionNotResumableError],
      reduce(state) {
        if (state.status !== "ERROR")
          throw new SessionNotResumableError(
            "Only ERROR sessions can be resumed (status: " + state.status + ")",
          );
        state.status = "ACTIVE";
        state.endedAt = null;
      },
    }),
  }),
});
