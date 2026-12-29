import { describe, expect, it } from "vitest";
import { MessageNotFoundError } from "../errors.js";
import {
  actions,
  apply,
  busySession,
  EMPTY_PART,
  expectAccepted,
  expectApplied,
  expectRejected,
  patchMessage,
  sessionWithUserMessage,
  T0,
  T2,
  testRef,
  utils,
} from "./fixtures.js";

const toolResult = actions.addToolResult({
  id: "tr1",
  content: [
    {
      id: "tr1-p",
      type: "TOOL_RESULT",
      toolCallId: "tc1",
      toolName: "read",
      result: "ok",
      isError: false,
      text: "ok",
      mediaType: "text/plain",
      url: "https://example.com/r",
      attachment: testRef("4"),
    },
    { id: "tr1-q", type: "TOOL_RESULT", toolCallId: "tc2", toolName: "list" },
  ],
  stepIndex: 1,
  createdAt: T2,
});

describe("ADD_TOOL_RESULT", () => {
  it("appends a TOOL message, storing null for part fields left out, and counts it", () => {
    const doc = apply(sessionWithUserMessage(), toolResult);

    expectAccepted(doc);
    expect(doc.state.global.messages[1]).toStrictEqual({
      id: "tr1",
      role: "TOOL",
      content: [
        {
          ...EMPTY_PART,
          id: "tr1-p",
          type: "TOOL_RESULT",
          toolCallId: "tc1",
          toolName: "read",
          result: "ok",
          isError: false,
          text: "ok",
          mediaType: "text/plain",
          url: "https://example.com/r",
          attachment: testRef("4"),
        },
        {
          ...EMPTY_PART,
          id: "tr1-q",
          type: "TOOL_RESULT",
          toolCallId: "tc2",
          toolName: "list",
        },
      ],
      stepIndex: 1,
      createdAt: T2,
      usage: null,
      finishedAt: null,
      finishReason: null,
      pickedUpAt: null,
      failure: null,
    });
    expect(doc.state.global.usage?.totalMessages).toBe(2);
  });

  it("stores a null stepIndex and leaves usage null on a session that was never started", () => {
    const doc = apply(
      utils.createDocument(),
      actions.addToolResult({
        id: "tr1",
        content: [
          { id: "tr1-p", type: "TOOL_RESULT", toolCallId: "c", toolName: "n" },
        ],
        createdAt: T0,
      }),
    );

    expectAccepted(doc);
    expect(doc.state.global.messages[0].stepIndex).toBeNull();
    expect(doc.state.global.usage).toBeNull();
  });
});

describe("ADD_TOOL_OUTPUT", () => {
  it("appends a TEXT part linked to the tool call and counts nothing", () => {
    const before = apply(busySession(), toolResult);
    const { messages } = before.state.global;

    expectApplied(
      before,
      actions.addToolOutput({
        messageId: "tr1",
        partId: "tr1-o",
        toolCallId: "tc1",
        toolName: "read",
        text: "streamed",
      }),
      {
        messages: patchMessage(messages, "tr1", {
          content: [
            ...messages[2].content,
            {
              ...EMPTY_PART,
              id: "tr1-o",
              type: "TEXT",
              text: "streamed",
              toolCallId: "tc1",
              toolName: "read",
            },
          ],
        }),
      },
    );
  });

  it("rejects an unknown message", () => {
    expectRejected(
      sessionWithUserMessage(),
      actions.addToolOutput({
        messageId: "missing",
        partId: "p",
        toolCallId: "c",
        toolName: "n",
        text: "t",
      }),
      MessageNotFoundError,
      "Message not found: missing",
    );
  });
});
