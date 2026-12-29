/**
 * The operation errors of version 1 of powerhouse/chat-session.
 * Each operation lists the errors it throws.
 */
import { ph } from "document-model";

export const InvalidContentPartError = ph.error("InvalidContentPartError", {
  code: "INVALID_CONTENT_PART",
  description:
    "A content part is missing required fields for its type (e.g. TEXT without text, TOOL_CALL without toolCallId).",
});

export const MessageNotFoundError = ph.error("MessageNotFoundError", {
  code: "MESSAGE_NOT_FOUND",
  description: "The specified message ID does not exist in the session.",
});

export const NotUserMessageError = ph.error("NotUserMessageError", {
  code: "NOT_USER_MESSAGE",
});

export const SessionNotResumableError = ph.error("SessionNotResumableError", {
  code: "SESSION_NOT_RESUMABLE",
  description: "Only sessions with status ERROR can be resumed.",
});

export const NotAssistantMessageError = ph.error("NotAssistantMessageError", {
  code: "NOT_ASSISTANT_MESSAGE",
  description: "Content can only be appended to messages with role ASSISTANT.",
});

export const ContentPartNotFoundError = ph.error("ContentPartNotFoundError", {
  code: "CONTENT_PART_NOT_FOUND",
  description: "The specified content part ID does not exist in the message.",
});
