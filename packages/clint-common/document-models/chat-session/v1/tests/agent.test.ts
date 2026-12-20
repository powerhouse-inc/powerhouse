import { describe, expect, it } from "vitest";
import {
  ContentPartNotFoundError,
  InvalidContentPartError,
  MessageNotFoundError,
  NotAssistantMessageError,
} from "../errors.js";
import {
  actions,
  apply,
  busySession,
  EMPTY_PART,
  expectAccepted,
  expectApplied,
  expectRejected,
  MISSING,
  MISSING_PLACED,
  patchMessage,
  placed,
  sessionWithAssistantMessage,
  sessionWithUserMessage,
  T0,
  T1,
  T2,
  T3,
  testRef,
  utils,
  withMissing,
} from "./fixtures.js";

type AssistantPart = Parameters<
  typeof actions.appendAssistantContent
>[0]["part"];

/** Each field the reducers require of a part type, on an otherwise valid part. */
const REQUIRED_FIELDS: {
  part: AssistantPart;
  field: keyof AssistantPart;
  message: string;
}[] = [
  {
    part: { id: "p", type: "TEXT", text: "x" },
    field: "text",
    message: "TEXT part requires text",
  },
  {
    part: { id: "p", type: "REASONING", text: "x" },
    field: "text",
    message: "REASONING part requires text",
  },
  {
    part: { id: "p", type: "ERROR", error: "x" },
    field: "error",
    message: "ERROR part requires error field",
  },
  {
    part: { id: "p", type: "TOOL_CALL", toolCallId: "c", toolName: "n" },
    field: "toolCallId",
    message: "TOOL_CALL part requires toolCallId",
  },
  {
    part: { id: "p", type: "TOOL_CALL", toolCallId: "c", toolName: "n" },
    field: "toolName",
    message: "TOOL_CALL part requires toolName",
  },
];

const VALID_PART: AssistantPart = { id: "ok", type: "TEXT", text: "fine" };

describe("ADD_ASSISTANT_MESSAGE", () => {
  it("appends an ASSISTANT message and counts it and its tool calls", () => {
    const doc = apply(
      sessionWithUserMessage(),
      actions.addAssistantMessage({
        id: "a1",
        content: [
          { id: "a1-r", type: "REASONING", text: "thinking" },
          {
            id: "a1-c",
            type: "TOOL_CALL",
            toolCallId: "tc1",
            toolName: "read",
            args: "{}",
          },
          {
            id: "a1-c2",
            type: "TOOL_CALL",
            toolCallId: "tc2",
            toolName: "write",
          },
          {
            id: "a1-i",
            type: "IMAGE",
            mediaType: "image/png",
            url: "https://example.com/i.png",
            attachment: testRef("2"),
            filename: "i.png",
          },
          { id: "a1-e", type: "ERROR", error: "warn" },
        ],
        stepIndex: 0,
        createdAt: T2,
      }),
    );

    expectAccepted(doc);
    expect(doc.state.global.messages[1]).toStrictEqual({
      id: "a1",
      role: "ASSISTANT",
      content: [
        { ...EMPTY_PART, id: "a1-r", type: "REASONING", text: "thinking" },
        {
          ...EMPTY_PART,
          id: "a1-c",
          type: "TOOL_CALL",
          toolCallId: "tc1",
          toolName: "read",
          args: "{}",
        },
        {
          ...EMPTY_PART,
          id: "a1-c2",
          type: "TOOL_CALL",
          toolCallId: "tc2",
          toolName: "write",
        },
        {
          ...EMPTY_PART,
          id: "a1-i",
          type: "IMAGE",
          mediaType: "image/png",
          url: "https://example.com/i.png",
          attachment: testRef("2"),
          filename: "i.png",
        },
        { ...EMPTY_PART, id: "a1-e", type: "ERROR", error: "warn" },
      ],
      stepIndex: 0,
      createdAt: T2,
      usage: null,
      finishedAt: null,
      finishReason: null,
      pickedUpAt: null,
      failure: null,
    });
    expect(doc.state.global.usage?.totalMessages).toBe(2);
    expect(doc.state.global.usage?.totalToolCalls).toBe(2);
  });

  it("stores a null stepIndex and leaves usage null on a session that was never started", () => {
    const doc = apply(
      utils.createDocument(),
      actions.addAssistantMessage({
        id: "a1",
        content: [{ id: "a1-t", type: "TEXT", text: "hi" }],
        createdAt: T0,
      }),
    );

    expectAccepted(doc);
    expect(doc.state.global.messages[0].stepIndex).toBeNull();
    expect(doc.state.global.usage).toBeNull();
  });

  it.each(
    REQUIRED_FIELDS.flatMap((required) =>
      MISSING_PLACED.map(([how, position]) => ({ ...required, how, position })),
    ),
  )(
    "rejects a $part.type part with $field $how, placed $position",
    ({ part, field, message, how, position }) => {
      expectRejected(
        sessionWithUserMessage(),
        actions.addAssistantMessage({
          id: "a2",
          content: placed(withMissing(part, field, how), VALID_PART, position),
          createdAt: T2,
        }),
        InvalidContentPartError,
        message,
      );
    },
  );
});

describe("APPEND_ASSISTANT_CONTENT", () => {
  it("appends a part and counts a tool call", () => {
    const doc = apply(
      sessionWithAssistantMessage(),
      actions.appendAssistantContent({
        messageId: "a1",
        part: {
          id: "a1-c",
          type: "TOOL_CALL",
          toolCallId: "tc1",
          toolName: "read",
          args: '{"a":1}',
        },
      }),
      actions.appendAssistantContent({
        messageId: "a1",
        part: {
          id: "a1-f",
          type: "FILE",
          mediaType: "text/plain",
          url: "https://example.com/x",
          attachment: testRef("3"),
          filename: "x",
        },
      }),
    );

    expectAccepted(doc);
    const content = doc.state.global.messages[1].content;
    expect(content.slice(1)).toStrictEqual([
      {
        ...EMPTY_PART,
        id: "a1-c",
        type: "TOOL_CALL",
        toolCallId: "tc1",
        toolName: "read",
        args: '{"a":1}',
      },
      {
        ...EMPTY_PART,
        id: "a1-f",
        type: "FILE",
        mediaType: "text/plain",
        url: "https://example.com/x",
        attachment: testRef("3"),
        filename: "x",
      },
    ]);
    expect(doc.state.global.usage?.totalToolCalls).toBe(1);
    expect(doc.state.global.usage?.totalMessages).toBe(2);
  });

  it("appends a tool call on a session that was never started", () => {
    const doc = apply(
      utils.createDocument(),
      actions.addAssistantMessage({
        id: "a1",
        content: [{ id: "a1-e", type: "ERROR", error: "bad" }],
        createdAt: T0,
      }),
      actions.appendAssistantContent({
        messageId: "a1",
        part: { id: "a1-c", type: "TOOL_CALL", toolCallId: "c", toolName: "n" },
      }),
    );

    expectAccepted(doc);
    expect(doc.state.global.messages[0].content).toHaveLength(2);
    expect(doc.state.global.usage).toBeNull();
  });

  it("rejects an unknown message", () => {
    expectRejected(
      sessionWithAssistantMessage(),
      actions.appendAssistantContent({
        messageId: "missing",
        part: { id: "p", type: "TEXT", text: "x" },
      }),
      MessageNotFoundError,
      "Message not found: missing",
    );
  });

  it("rejects a message that is not an ASSISTANT message", () => {
    expectRejected(
      sessionWithAssistantMessage(),
      actions.appendAssistantContent({
        messageId: "u1",
        part: { id: "p", type: "TEXT", text: "x" },
      }),
      NotAssistantMessageError,
      "Can only append to ASSISTANT messages",
    );
  });

  it.each(
    REQUIRED_FIELDS.flatMap((required) =>
      MISSING.map((how) => ({ ...required, how })),
    ),
  )(
    "rejects a $part.type part with $field $how",
    ({ part, field, message, how }) => {
      expectRejected(
        sessionWithAssistantMessage(),
        actions.appendAssistantContent({
          messageId: "a1",
          part: withMissing(part, field, how),
        }),
        InvalidContentPartError,
        message,
      );
    },
  );
});

describe("UPDATE_ASSISTANT_CONTENT", () => {
  it("sets the given text, args and error of the part and nothing else", () => {
    const before = busySession();
    const { messages } = before.state.global;

    expectApplied(
      before,
      actions.updateAssistantContent({
        messageId: "a1",
        partId: "a1-c",
        text: "complete",
        args: '{"b":2}',
        error: "warn",
      }),
      {
        messages: patchMessage(messages, "a1", {
          content: [
            {
              ...messages[1].content[0],
              text: "complete",
              args: '{"b":2}',
              error: "warn",
            },
          ],
        }),
      },
    );
  });

  it("updates the part of the given message when another message has a part with the same id", () => {
    const before = apply(
      busySession(),
      actions.addAssistantMessage({
        id: "a2",
        content: [{ id: "a1-c", type: "TEXT", text: "second" }],
        createdAt: T3,
      }),
    );
    const { messages } = before.state.global;

    expectApplied(
      before,
      actions.updateAssistantContent({
        messageId: "a2",
        partId: "a1-c",
        text: "updated",
      }),
      {
        messages: patchMessage(messages, "a2", {
          content: [{ ...messages[2].content[0], text: "updated" }],
        }),
      },
    );
  });

  it("keeps a field the input leaves out, sets to null or to an empty string", () => {
    const updated = apply(
      sessionWithAssistantMessage(),
      actions.updateAssistantContent({
        messageId: "a1",
        partId: "a1-t",
        text: "complete",
        args: "{}",
        error: "warn",
      }),
    );

    for (const input of [
      {},
      { text: "", args: "", error: "" },
      { text: null, args: null, error: null },
    ]) {
      const doc = apply(
        updated,
        actions.updateAssistantContent({
          messageId: "a1",
          partId: "a1-t",
          ...input,
        }),
      );
      expectAccepted(doc);
      expect(doc.state.global).toStrictEqual(updated.state.global);
    }
  });

  it("rejects an unknown message", () => {
    expectRejected(
      sessionWithAssistantMessage(),
      actions.updateAssistantContent({ messageId: "missing", partId: "a1-t" }),
      MessageNotFoundError,
      "Message not found: missing",
    );
  });

  it("rejects an unknown part", () => {
    expectRejected(
      sessionWithAssistantMessage(),
      actions.updateAssistantContent({ messageId: "a1", partId: "missing" }),
      ContentPartNotFoundError,
      "Content part not found: missing",
    );
  });
});

describe("SET_MESSAGE_USAGE", () => {
  it("records the message's token usage", () => {
    const doc = apply(
      sessionWithAssistantMessage(),
      actions.setMessageUsage({
        messageId: "a1",
        promptTokens: 5,
        completionTokens: 7,
        totalTokens: 12,
      }),
    );

    expect(doc.state.global.messages[1].usage).toStrictEqual({
      promptTokens: 5,
      completionTokens: 7,
      totalTokens: 12,
    });
  });

  it("stores null for counts the input leaves out", () => {
    const doc = apply(
      sessionWithAssistantMessage(),
      actions.setMessageUsage({ messageId: "a1" }),
    );

    expect(doc.state.global.messages[1].usage).toStrictEqual({
      promptTokens: null,
      completionTokens: null,
      totalTokens: null,
    });
  });

  it("rejects an unknown message", () => {
    expectRejected(
      sessionWithAssistantMessage(),
      actions.setMessageUsage({ messageId: "missing", totalTokens: 1 }),
      MessageNotFoundError,
      "Message not found: missing",
    );
  });
});

describe("FINISH_ASSISTANT_MESSAGE", () => {
  it("records when and why the message finished and nothing else", () => {
    const before = busySession();

    expectApplied(
      before,
      actions.finishAssistantMessage({
        messageId: "a1",
        finishReason: "tool-calls",
        finishedAt: T3,
      }),
      {
        messages: patchMessage(before.state.global.messages, "a1", {
          finishedAt: T3,
          finishReason: "tool-calls",
        }),
      },
    );
  });

  it("stores a null finishReason when the input leaves it out", () => {
    const doc = apply(
      sessionWithAssistantMessage(),
      actions.finishAssistantMessage({ messageId: "a1", finishedAt: T3 }),
    );

    expect(doc.state.global.messages[1].finishReason).toBeNull();
  });

  it("rejects an unknown message", () => {
    expectRejected(
      sessionWithAssistantMessage(),
      actions.finishAssistantMessage({ messageId: "missing", finishedAt: T3 }),
      MessageNotFoundError,
      "Message not found: missing",
    );
  });
});

describe("MARK_MESSAGE_PICKED_UP", () => {
  it("sets pickedUpAt on that message only", () => {
    const before = busySession();

    const after = expectApplied(
      before,
      actions.markMessagePickedUp({ messageId: "a1", pickedUpAt: T3 }),
      {
        messages: patchMessage(before.state.global.messages, "a1", {
          pickedUpAt: T3,
        }),
      },
    );
    expect(after.state.global.messages.map((m) => m.pickedUpAt)).toStrictEqual([
      null,
      T3,
    ]);
  });

  it("rejects an unknown message, recording the error's name and code", () => {
    const doc = sessionWithUserMessage();
    const action = actions.markMessagePickedUp({
      messageId: "missing",
      pickedUpAt: T2,
    });
    expectRejected(
      doc,
      action,
      MessageNotFoundError,
      "Message not found: missing",
    );
    expect(apply(doc, action).operations.global.at(-1)).toMatchObject({
      errorName: "MessageNotFoundError",
      errorCode: "MESSAGE_NOT_FOUND",
    });
  });
});

describe("FAIL_TURN", () => {
  it("appends a finished ASSISTANT error message, counts it and changes nothing else", () => {
    const before = busySession();
    const { messages, usage } = before.state.global;

    expectApplied(
      before,
      actions.failTurn({
        id: "f1",
        userMessageId: "u1",
        code: "PROVIDER_ERROR",
        message: "Upstream failed",
        retryable: true,
        failedAt: T3,
      }),
      {
        messages: [
          ...messages,
          {
            id: "f1",
            role: "ASSISTANT",
            content: [
              {
                ...EMPTY_PART,
                id: "f1-error",
                type: "ERROR",
                error: "Upstream failed",
              },
            ],
            stepIndex: null,
            createdAt: T3,
            usage: null,
            finishedAt: T3,
            finishReason: "error",
            pickedUpAt: null,
            failure: {
              userMessageId: "u1",
              code: "PROVIDER_ERROR",
              message: "Upstream failed",
              retryable: true,
              failedAt: T3,
            },
          },
        ],
        usage: usage && { ...usage, totalMessages: 3 },
      },
    );
  });

  it("leaves usage null on a session that was never started", () => {
    const doc = apply(
      utils.createDocument(),
      actions.failTurn({
        id: "f1",
        userMessageId: "u1",
        code: "X",
        message: "y",
        retryable: false,
        failedAt: T1,
      }),
    );

    expectAccepted(doc);
    expect(doc.state.global.messages[0].failure?.retryable).toBe(false);
    expect(doc.state.global.usage).toBeNull();
  });
});

describe("CLEAR_RETRY_REQUEST", () => {
  it("clears the pending retry request", () => {
    const doc = apply(
      sessionWithUserMessage(),
      actions.retryTurn({ userMessageId: "u1", requestedAt: T2 }),
      actions.clearRetryRequest({}),
    );

    expectAccepted(doc);
    expect(doc.state.global.retryRequestedFor).toBeNull();
    expect(doc.state.global.retryRequestedAt).toBeNull();
  });
});
