import { describe, expect, it } from "vitest";
import {
  actions,
  apply,
  expectAccepted,
  T0,
  T1,
  T2,
  T3,
  utils,
} from "./fixtures.js";

describe("chat-session scenarios", () => {
  it("counts messages and tool calls across a conversation with a tool round-trip, a failure, a retry and a resume", () => {
    const doc = apply(
      utils.createDocument(),
      actions.startSession({
        threadId: "t1",
        resourceId: "r1",
        agent: { name: "Agent" },
        startedAt: T0,
      }),
      actions.addSystemMessage({ id: "s1", text: "Be helpful", createdAt: T0 }),
      actions.addUserMessage({
        id: "u0",
        content: [{ id: "u0-t", type: "TEXT", text: "oops" }],
        createdAt: T0,
      }),
      actions.deleteUserMessage({ messageId: "u0" }),
      actions.addUserMessage({
        id: "u1",
        content: [{ id: "u1-t", type: "TEXT", text: "read a.txt" }],
        createdAt: T1,
      }),
      actions.markMessagePickedUp({ messageId: "u1", pickedUpAt: T1 }),
      actions.addAssistantMessage({
        id: "a1",
        content: [
          {
            id: "a1-c",
            type: "TOOL_CALL",
            toolCallId: "tc1",
            toolName: "read",
          },
        ],
        stepIndex: 0,
        createdAt: T1,
      }),
      actions.appendAssistantContent({
        messageId: "a1",
        part: {
          id: "a1-c2",
          type: "TOOL_CALL",
          toolCallId: "tc2",
          toolName: "ls",
        },
      }),
      actions.finishAssistantMessage({
        messageId: "a1",
        finishReason: "tool-calls",
        finishedAt: T2,
      }),
      actions.addToolResult({
        id: "tr1",
        content: [
          {
            id: "tr1-p",
            type: "TOOL_RESULT",
            toolCallId: "tc1",
            toolName: "read",
          },
        ],
        stepIndex: 1,
        createdAt: T2,
      }),
      actions.failTurn({
        id: "f1",
        userMessageId: "u1",
        code: "PROVIDER_ERROR",
        message: "boom",
        retryable: true,
        failedAt: T2,
      }),
      actions.retryTurn({ userMessageId: "u1", requestedAt: T2 }),
      actions.clearRetryRequest({}),
      actions.endSession({ status: "ERROR", endedAt: T3 }),
      actions.resumeSession({ resumedAt: T3 }),
    );

    expectAccepted(doc);
    const s = doc.state.global;
    expect(s.status).toBe("ACTIVE");
    expect(s.endedAt).toBeNull();
    expect(s.retryRequestedFor).toBeNull();
    expect(s.messages.map((m) => [m.id, m.role])).toStrictEqual([
      ["s1", "SYSTEM"],
      ["u1", "USER"],
      ["a1", "ASSISTANT"],
      ["tr1", "TOOL"],
      ["f1", "ASSISTANT"],
    ]);
    expect(s.usage).toStrictEqual({
      totalPromptTokens: 0,
      totalCompletionTokens: 0,
      totalTokens: 0,
      totalSteps: 0,
      totalMessages: 5,
      totalToolCalls: 2,
    });
  });
});
