import { describe, expect, it } from "vitest";
import {
  InvalidContentPartError,
  MessageNotFoundError,
  NotUserMessageError,
  SessionNotResumableError,
} from "../errors.js";
import {
  actions,
  apply,
  busySession,
  EMPTY_PART,
  expectAccepted,
  expectApplied,
  expectRejected,
  MISSING_PLACED,
  placed,
  sessionWithAssistantMessage,
  sessionWithUserMessage,
  T1,
  T2,
  T3,
  testRef,
  utils,
  withMissing,
} from "./fixtures.js";

type UserPart = Parameters<typeof actions.addUserMessage>[0]["content"][number];

const VALID_PART: UserPart = { id: "ok", type: "TEXT", text: "fine" };

describe("ADD_USER_MESSAGE", () => {
  it("appends a USER message, storing null for part fields left out, and counts it", () => {
    const doc = apply(
      sessionWithUserMessage(),
      actions.addUserMessage({
        id: "u2",
        content: [
          { id: "u2-t", type: "TEXT", text: "look" },
          {
            id: "u2-f",
            type: "FILE",
            mediaType: "text/plain",
            url: "https://example.com/a.txt",
            attachment: testRef("1"),
            filename: "a.txt",
          },
        ],
        createdAt: T2,
      }),
    );

    expectAccepted(doc);
    expect(doc.state.global.messages[1]).toStrictEqual({
      id: "u2",
      role: "USER",
      content: [
        { ...EMPTY_PART, id: "u2-t", type: "TEXT", text: "look" },
        {
          ...EMPTY_PART,
          id: "u2-f",
          type: "FILE",
          mediaType: "text/plain",
          url: "https://example.com/a.txt",
          attachment: testRef("1"),
          filename: "a.txt",
        },
      ],
      stepIndex: null,
      createdAt: T2,
      usage: null,
      finishedAt: null,
      finishReason: null,
      pickedUpAt: null,
      failure: null,
    });
    expect(doc.state.global.usage?.totalMessages).toBe(2);
  });

  it("clears a pending interrupt and retry request", () => {
    const doc = apply(
      sessionWithUserMessage(),
      actions.retryTurn({ userMessageId: "u1", requestedAt: T2 }),
      actions.interruptAgent({}),
      actions.addUserMessage({
        id: "u2",
        content: [{ id: "u2-t", type: "TEXT", text: "new" }],
        createdAt: T2,
      }),
    );

    expectAccepted(doc);
    expect(doc.state.global.interruptRequested).toBe(false);
    expect(doc.state.global.retryRequestedFor).toBeNull();
    expect(doc.state.global.retryRequestedAt).toBeNull();
  });

  it("leaves usage null on a session that was never started", () => {
    const doc = apply(
      utils.createDocument(),
      actions.addUserMessage({
        id: "u1",
        content: [{ id: "u1-i", type: "IMAGE", attachment: testRef("5") }],
        createdAt: T1,
      }),
    );

    expectAccepted(doc);
    expect(doc.state.global.messages).toHaveLength(1);
    expect(doc.state.global.usage).toBeNull();
  });

  it.each(MISSING_PLACED)(
    "rejects a TEXT part with text %s, placed %s",
    (how, position) => {
      const invalid = withMissing<UserPart>(
        { id: "u2-t", type: "TEXT", text: "x" },
        "text",
        how,
      );
      expectRejected(
        sessionWithUserMessage(),
        actions.addUserMessage({
          id: "u2",
          content: placed(invalid, VALID_PART, position),
          createdAt: T2,
        }),
        InvalidContentPartError,
        "TEXT part requires text",
      );
    },
  );

  // Legacy resets the interrupt and the pending retry before it validates the
  // parts, and stored histories replay that order, so a rejected message
  // still clears them.
  it("still clears a pending interrupt and retry request when it rejects the message", () => {
    const before = busySession();
    const after = apply(
      before,
      actions.addUserMessage({
        id: "u2",
        content: [{ id: "u2-t", type: "TEXT", text: "" }],
        createdAt: T3,
      }),
    );

    const operation = after.operations.global.at(-1);
    expect(operation?.error).toBe("TEXT part requires text");
    expect(InvalidContentPartError.is(operation)).toBe(true);
    expect(after.state.global).toStrictEqual({
      ...before.state.global,
      interruptRequested: false,
      retryRequestedFor: null,
      retryRequestedAt: null,
    });
  });
});

describe("DELETE_USER_MESSAGE", () => {
  it("removes the message and uncounts it", () => {
    const doc = apply(
      sessionWithUserMessage(),
      actions.deleteUserMessage({ messageId: "u1" }),
    );

    expectAccepted(doc);
    expect(doc.state.global.messages).toStrictEqual([]);
    expect(doc.state.global.usage?.totalMessages).toBe(0);
  });

  it("removes only that message when others follow it", () => {
    const before = apply(
      busySession(),
      actions.addUserMessage({
        id: "u2",
        content: [{ id: "u2-t", type: "TEXT", text: "again" }],
        createdAt: T3,
      }),
    );
    const { messages, usage } = before.state.global;
    expect(messages.map((m) => m.id)).toStrictEqual(["u1", "a1", "u2"]);

    const after = expectApplied(
      before,
      actions.deleteUserMessage({ messageId: "u1" }),
      {
        messages: messages.slice(1),
        usage: usage && { ...usage, totalMessages: usage.totalMessages - 1 },
      },
    );
    expect(after.state.global.messages.map((m) => m.id)).toStrictEqual([
      "a1",
      "u2",
    ]);
    expect(after.state.global.usage?.totalMessages).toBe(2);
  });

  it("removes the message on a session that was never started", () => {
    const doc = apply(
      utils.createDocument(),
      actions.addUserMessage({
        id: "u1",
        content: [{ id: "u1-t", type: "TEXT", text: "hi" }],
        createdAt: T1,
      }),
      actions.deleteUserMessage({ messageId: "u1" }),
    );

    expectAccepted(doc);
    expect(doc.state.global.messages).toStrictEqual([]);
    expect(doc.state.global.usage).toBeNull();
  });

  it("rejects an unknown message", () => {
    expectRejected(
      sessionWithUserMessage(),
      actions.deleteUserMessage({ messageId: "missing" }),
      MessageNotFoundError,
      "Message not found: missing",
    );
  });

  it("rejects a message that is not a USER message", () => {
    expectRejected(
      sessionWithAssistantMessage(),
      actions.deleteUserMessage({ messageId: "a1" }),
      NotUserMessageError,
      "Can only delete USER messages",
    );
  });
});

describe("ABORT_SESSION", () => {
  it("sets the status to ABORTED with the end time and nothing else", () => {
    expectApplied(busySession(), actions.abortSession({ endedAt: T3 }), {
      status: "ABORTED",
      endedAt: T3,
    });
  });
});

describe("INTERRUPT_AGENT", () => {
  it("requests an interrupt and changes nothing else", () => {
    // RETRY_TURN clears busySession's interrupt and keeps a retry pending.
    const before = apply(
      busySession(),
      actions.retryTurn({ userMessageId: "u1", requestedAt: T3 }),
    );
    expect(before.state.global.interruptRequested).toBe(false);

    expectApplied(before, actions.interruptAgent({}), {
      interruptRequested: true,
    });
  });
});

describe("RETRY_TURN", () => {
  it("requests a retry of the user message and clears a pending interrupt", () => {
    const doc = apply(
      sessionWithUserMessage(),
      actions.interruptAgent({}),
      actions.retryTurn({ userMessageId: "u1", requestedAt: T3 }),
    );

    expectAccepted(doc);
    expect(doc.state.global.retryRequestedFor).toBe("u1");
    expect(doc.state.global.retryRequestedAt).toBe(T3);
    expect(doc.state.global.interruptRequested).toBe(false);
  });

  it("rejects an unknown message", () => {
    expectRejected(
      sessionWithUserMessage(),
      actions.retryTurn({ userMessageId: "missing", requestedAt: T2 }),
      MessageNotFoundError,
      "Message not found: missing",
    );
  });

  it("rejects a message that is not a USER message", () => {
    expectRejected(
      sessionWithAssistantMessage(),
      actions.retryTurn({ userMessageId: "a1", requestedAt: T2 }),
      NotUserMessageError,
      "Can only retry the turn of a USER message",
    );
  });
});

describe("RESUME_SESSION", () => {
  it("reopens an ERROR session and keeps its messages and usage", () => {
    const ended = apply(
      sessionWithUserMessage(),
      actions.updateUsageSummary({ totalTokens: 30 }),
      actions.endSession({ status: "ERROR", endedAt: T3 }),
    );

    const doc = apply(ended, actions.resumeSession({ resumedAt: T3 }));

    expectAccepted(doc);
    expect(doc.state.global).toStrictEqual({
      ...ended.state.global,
      status: "ACTIVE",
      endedAt: null,
    });
    expect(doc.state.global.usage?.totalTokens).toBe(30);
  });

  it("rejects a session that is not in ERROR", () => {
    expectRejected(
      sessionWithUserMessage(),
      actions.resumeSession({ resumedAt: T3 }),
      SessionNotResumableError,
      "Only ERROR sessions can be resumed (status: ACTIVE)",
    );
    expectRejected(
      apply(sessionWithUserMessage(), actions.abortSession({ endedAt: T2 })),
      actions.resumeSession({ resumedAt: T3 }),
      SessionNotResumableError,
      "Only ERROR sessions can be resumed (status: ABORTED)",
    );
    expectRejected(
      apply(
        sessionWithUserMessage(),
        actions.endSession({ status: "COMPLETED", endedAt: T2 }),
      ),
      actions.resumeSession({ resumedAt: T3 }),
      SessionNotResumableError,
      "Only ERROR sessions can be resumed (status: COMPLETED)",
    );
  });
});
