import type { ActionOf, DocumentOf, GlobalStateOf } from "document-model";
import { expect } from "vitest";
import { ChatSessionV1 } from "../../index.js";

export type ChatSessionDocument = DocumentOf<typeof ChatSessionV1>;
export type ChatSessionAction = ActionOf<typeof ChatSessionV1>;
export type ChatSessionState = GlobalStateOf<typeof ChatSessionV1>;
export type StoredMessage = ChatSessionState["messages"][number];
export type StoredContentPart = StoredMessage["content"][number];
export type AttachmentRef = NonNullable<StoredContentPart["attachment"]>;

export const { actions, reducer, utils } = ChatSessionV1;

export const T0 = "2026-01-01T00:00:00.000Z";
export const T1 = "2026-01-01T00:00:01.000Z";
export const T2 = "2026-01-01T00:00:02.000Z";
export const T3 = "2026-01-01T00:00:03.000Z";

/** A well-formed attachment ref: v1 and 64 times the hex digit `digit`. */
export function testRef(digit: string): AttachmentRef {
  return `attachment://v1:${digit.repeat(64)}`;
}

export function apply(
  doc: ChatSessionDocument,
  ...actionList: ChatSessionAction[]
): ChatSessionDocument {
  return actionList.reduce((d, a) => reducer(d, a), doc);
}

/** A started session with zeroed usage and one USER message `u1`. */
export function sessionWithUserMessage(): ChatSessionDocument {
  return apply(
    utils.createDocument(),
    actions.startSession({
      threadId: "t1",
      resourceId: "r1",
      agent: { name: "Agent" },
      startedAt: T0,
    }),
    actions.addUserMessage({
      id: "u1",
      content: [{ id: "u1-p1", type: "TEXT", text: "hello" }],
      createdAt: T1,
    }),
  );
}

/** `sessionWithUserMessage` plus an ASSISTANT message `a1` with one TEXT part `a1-t`. */
export function sessionWithAssistantMessage(): ChatSessionDocument {
  return apply(
    sessionWithUserMessage(),
    actions.addAssistantMessage({
      id: "a1",
      content: [{ id: "a1-t", type: "TEXT", text: "hi" }],
      createdAt: T2,
    }),
  );
}

/** A started session (agent with an avatar, token totals), messages `u1` and
 * `a1` (one TOOL_CALL part `a1-c`), a pending retry of `u1` and a set
 * interrupt: an operation that leaves these alone is observable. */
export function busySession(): ChatSessionDocument {
  return apply(
    utils.createDocument(),
    actions.startSession({
      threadId: "t1",
      resourceId: "r1",
      agent: { id: "ag", name: "Agent", model: "m1", description: "d" },
      startedAt: T0,
    }),
    actions.setAgentImage({ attachment: testRef("a") }),
    actions.addUserMessage({
      id: "u1",
      content: [{ id: "u1-p1", type: "TEXT", text: "hello" }],
      createdAt: T1,
    }),
    actions.addAssistantMessage({
      id: "a1",
      content: [
        {
          id: "a1-c",
          type: "TOOL_CALL",
          toolCallId: "tc1",
          toolName: "read",
          args: "{}",
        },
      ],
      createdAt: T2,
    }),
    actions.updateUsageSummary({ totalPromptTokens: 10, totalTokens: 30 }),
    actions.retryTurn({ userMessageId: "u1", requestedAt: T2 }),
    actions.interruptAgent({}),
  );
}

/** The content-part fields an input left out, as the reducers store them. */
export const EMPTY_PART = {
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
  error: null,
} as const;

/** The ways an input can leave out a field that must hold a non-empty string. */
export const MISSING = ["absent", "null", "empty"] as const;
export type Missing = (typeof MISSING)[number];

/** Every way to leave a field out, with the invalid part first or last. */
export const MISSING_PLACED = MISSING.flatMap((how) =>
  (["first", "last"] as const).map((position) => [how, position] as const),
);

/** `invalid` first or last next to `valid`. */
export function placed<P>(
  invalid: P,
  valid: P,
  position: "first" | "last",
): P[] {
  return position === "first" ? [invalid, valid] : [valid, invalid];
}

/** `part` with `field` left out the way `how` names. */
export function withMissing<P extends object>(
  part: P,
  field: keyof P & string,
  how: Missing,
): P {
  if (how === "absent") {
    const { [field]: _omitted, ...rest } = part;
    return rest as P;
  }
  return { ...part, [field]: how === "null" ? null : "" };
}

/** `messages` with the message `id` patched by `changes`, the rest kept. */
export function patchMessage(
  messages: readonly StoredMessage[],
  id: string,
  changes: Partial<StoredMessage>,
): StoredMessage[] {
  return messages.map((m) => (m.id === id ? { ...m, ...changes } : m));
}

/**
 * Applies `action` to `doc`, checks that it was accepted and that the global
 * state equals `doc`'s with `changes` applied and nothing else, and returns
 * the new document.
 */
export function expectApplied(
  doc: ChatSessionDocument,
  action: ChatSessionAction,
  changes: Partial<ChatSessionState>,
): ChatSessionDocument {
  const after = reducer(doc, action);
  expect(after.operations.global.at(-1)?.error).toBeUndefined();
  expect(after.state.global).toStrictEqual({ ...doc.state.global, ...changes });
  return after;
}

type DeclaredError = { is(value: unknown): boolean };

/**
 * Applies `action` to `doc` and checks that `error` rejected it with
 * `message` and that the global state did not change.
 */
export function expectRejected(
  doc: ChatSessionDocument,
  action: ChatSessionAction,
  error: DeclaredError,
  message: string,
): void {
  const after = reducer(doc, action);
  const operation = after.operations.global.at(-1);
  expect(operation?.error).toBe(message);
  expect(error.is(operation)).toBe(true);
  expect(after.state.global).toStrictEqual(doc.state.global);
}

export function expectAccepted(doc: ChatSessionDocument): void {
  expect(doc.operations.global.map((op) => op.error)).toStrictEqual(
    doc.operations.global.map(() => undefined),
  );
}
