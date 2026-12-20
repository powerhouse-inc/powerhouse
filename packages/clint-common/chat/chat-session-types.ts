import type { ActionOf, DocumentOf, GlobalStateOf } from "document-model";
import type { ChatSession } from "@powerhousedao/clint-common/document-models/chat-session";

/** The chat-session types the chat module reads, derived from the model. */
export type ChatSessionAction = ActionOf<typeof ChatSession>;
export type ChatSessionPHState = DocumentOf<typeof ChatSession>["state"];
export type ChatSessionState = GlobalStateOf<typeof ChatSession>;
export type Message = ChatSessionState["messages"][number];
export type ContentPart = Message["content"][number];
