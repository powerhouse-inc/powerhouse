import type { ActionOf, DocumentOf, GlobalStateOf } from "document-model";
import type { ChatSession } from "document-models/chat-session";

/** The chat-session types the editor reads, derived from the model. */
export type ChatSessionAction = ActionOf<typeof ChatSession>;
export type ChatSessionDocument = DocumentOf<typeof ChatSession>;
export type ChatSessionState = GlobalStateOf<typeof ChatSession>;
export type Message = ChatSessionState["messages"][number];
export type ContentPart = Message["content"][number];
export type ContentPartType = ContentPart["type"];
export type AttachmentRef = NonNullable<ContentPart["attachment"]>;
export type AgentInfo = NonNullable<ChatSessionState["agent"]>;
export type SessionStatus = ChatSessionState["status"];
export type UsageSummary = NonNullable<ChatSessionState["usage"]>;
export type TurnFailure = NonNullable<Message["failure"]>;
export type UserContentPartInput = Parameters<
  typeof ChatSession.actions.addUserMessage
>[0]["content"][number];
