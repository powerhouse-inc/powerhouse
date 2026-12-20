import { describe, expect, it } from "vitest";
import {
  actions,
  apply,
  busySession,
  EMPTY_PART,
  expectAccepted,
  expectApplied,
  T0,
  T1,
  T2,
  T3,
  testRef,
  utils,
} from "./fixtures.js";

const ZERO_USAGE = {
  totalPromptTokens: 0,
  totalCompletionTokens: 0,
  totalTokens: 0,
  totalSteps: 0,
  totalMessages: 0,
  totalToolCalls: 0,
};

const EMPTY_AGENT = {
  id: null,
  name: null,
  model: null,
  description: null,
  attachment: null,
};

describe("START_SESSION", () => {
  it("starts the session with its agent and zeroed usage", () => {
    const doc = apply(
      utils.createDocument(),
      actions.startSession({
        threadId: "t1",
        resourceId: "r1",
        agent: { id: "ag", name: "Agent", model: "m1", description: "d" },
        startedAt: T0,
      }),
    );

    expectAccepted(doc);
    const s = doc.state.global;
    expect(s.threadId).toBe("t1");
    expect(s.resourceId).toBe("r1");
    expect(s.startedAt).toBe(T0);
    expect(s.status).toBe("ACTIVE");
    expect(s.agent).toStrictEqual({
      id: "ag",
      name: "Agent",
      model: "m1",
      description: "d",
      attachment: null,
    });
    expect(s.usage).toStrictEqual(ZERO_USAGE);
  });

  it("stores null for agent fields the input leaves out", () => {
    const doc = apply(
      utils.createDocument(),
      actions.startSession({
        threadId: "t",
        resourceId: "r",
        agent: {},
        startedAt: T0,
      }),
    );

    expect(doc.state.global.agent).toStrictEqual(EMPTY_AGENT);
  });

  it("restarts an ended session: ACTIVE, zeroed usage, no pending retry, no avatar; keeps messages, endedAt and the interrupt", () => {
    const ended = apply(
      busySession(),
      actions.endSession({ status: "COMPLETED", endedAt: T2 }),
    );

    expectApplied(
      ended,
      actions.startSession({
        threadId: "t2",
        resourceId: "r2",
        agent: { name: "New" },
        startedAt: T3,
      }),
      {
        threadId: "t2",
        resourceId: "r2",
        agent: { ...EMPTY_AGENT, name: "New" },
        status: "ACTIVE",
        startedAt: T3,
        usage: ZERO_USAGE,
        retryRequestedFor: null,
        retryRequestedAt: null,
      },
    );
  });
});

describe("SET_AGENT_INFO", () => {
  it("creates the agent on a document without one", () => {
    const doc = apply(
      utils.createDocument(),
      actions.setAgentInfo({
        id: "i",
        name: "n",
        model: "m",
        description: "d",
      }),
    );

    expect(doc.state.global.agent).toStrictEqual({
      id: "i",
      name: "n",
      model: "m",
      description: "d",
      attachment: null,
    });
  });

  it("keeps a field the input leaves out, sets to null or to an empty string", () => {
    const doc = apply(
      utils.createDocument(),
      actions.setAgentImage({ attachment: testRef("a") }),
      actions.setAgentInfo({
        id: "i",
        name: "n",
        model: "m",
        description: "d",
      }),
      actions.setAgentInfo({ name: "renamed", model: null, description: "" }),
    );

    expect(doc.state.global.agent).toStrictEqual({
      id: "i",
      name: "renamed",
      model: "m",
      description: "d",
      attachment: testRef("a"),
    });
  });

  it("creates an empty agent from an empty input", () => {
    const doc = apply(utils.createDocument(), actions.setAgentInfo({}));

    expect(doc.state.global.agent).toStrictEqual(EMPTY_AGENT);
  });
});

describe("SET_AGENT_IMAGE", () => {
  it("sets the avatar ref, creating the agent when there is none", () => {
    const doc = apply(
      utils.createDocument(),
      actions.setAgentImage({ attachment: testRef("a") }),
    );

    expect(doc.state.global.agent).toStrictEqual({
      ...EMPTY_AGENT,
      attachment: testRef("a"),
    });
  });

  it("creates an agent without an avatar from an empty input", () => {
    const doc = apply(utils.createDocument(), actions.setAgentImage({}));

    expect(doc.state.global.agent).toStrictEqual(EMPTY_AGENT);
  });

  it("clears the avatar when the ref is null or left out", () => {
    const withAvatar = apply(
      utils.createDocument(),
      actions.setAgentImage({ attachment: testRef("a") }),
    );

    expect(
      apply(withAvatar, actions.setAgentImage({ attachment: null })).state
        .global.agent?.attachment,
    ).toBeNull();
    expect(
      apply(withAvatar, actions.setAgentImage({})).state.global.agent
        ?.attachment,
    ).toBeNull();
  });
});

describe("SET_AGENT_DESCRIPTION", () => {
  it("sets the description, creating the agent when there is none", () => {
    let doc = apply(
      utils.createDocument(),
      actions.setAgentDescription({ description: "first" }),
    );
    expect(doc.state.global.agent).toStrictEqual({
      ...EMPTY_AGENT,
      description: "first",
    });

    doc = apply(doc, actions.setAgentDescription({ description: "later" }));
    expect(doc.state.global.agent?.description).toBe("later");
  });
});

describe("END_SESSION", () => {
  it("sets the status and end time and nothing else", () => {
    expectApplied(
      busySession(),
      actions.endSession({ status: "ERROR", endedAt: T3 }),
      { status: "ERROR", endedAt: T3 },
    );
  });
});

describe("UPDATE_USAGE_SUMMARY", () => {
  it("creates zeroed usage on a document without it", () => {
    const doc = apply(utils.createDocument(), actions.updateUsageSummary({}));

    expect(doc.state.global.usage).toStrictEqual(ZERO_USAGE);
  });

  it("sets every given total", () => {
    const doc = apply(
      busySession(),
      actions.updateUsageSummary({
        totalPromptTokens: 10,
        totalCompletionTokens: 20,
        totalTokens: 30,
        totalSteps: 2,
        totalMessages: 3,
        totalToolCalls: 1,
      }),
    );

    expect(doc.state.global.usage).toStrictEqual({
      totalPromptTokens: 10,
      totalCompletionTokens: 20,
      totalTokens: 30,
      totalSteps: 2,
      totalMessages: 3,
      totalToolCalls: 1,
    });
  });

  it("overwrites a total with 0 and keeps every total that is null or left out", () => {
    const set = {
      totalPromptTokens: 10,
      totalCompletionTokens: 20,
      totalTokens: 30,
      totalSteps: 2,
      totalMessages: 3,
      totalToolCalls: 1,
    };
    const base = apply(utils.createDocument(), actions.updateUsageSummary(set));

    const zeroed = apply(
      base,
      actions.updateUsageSummary({
        totalPromptTokens: 0,
        totalCompletionTokens: 0,
        totalTokens: 0,
        totalSteps: 0,
        totalMessages: 0,
        totalToolCalls: 0,
      }),
    );
    expect(zeroed.state.global.usage).toStrictEqual(ZERO_USAGE);

    expectApplied(
      base,
      actions.updateUsageSummary({
        totalPromptTokens: null,
        totalCompletionTokens: null,
        totalTokens: null,
        totalSteps: null,
        totalMessages: null,
        totalToolCalls: null,
      }),
      {},
    );
    expectApplied(base, actions.updateUsageSummary({}), {});
  });
});

describe("ADD_SYSTEM_MESSAGE", () => {
  it("appends a SYSTEM message with one TEXT part and counts it", () => {
    const before = busySession();
    const { messages, usage } = before.state.global;

    expectApplied(
      before,
      actions.addSystemMessage({
        id: "s1",
        text: "You are helpful",
        createdAt: T1,
      }),
      {
        messages: [
          ...messages,
          {
            id: "s1",
            role: "SYSTEM",
            content: [
              {
                ...EMPTY_PART,
                id: "s1-text",
                type: "TEXT",
                text: "You are helpful",
              },
            ],
            stepIndex: null,
            createdAt: T1,
            usage: null,
            finishedAt: null,
            finishReason: null,
            pickedUpAt: null,
            failure: null,
          },
        ],
        usage: usage && { ...usage, totalMessages: 3 },
      },
    );
  });

  it("leaves usage null on a session that was never started", () => {
    const doc = apply(
      utils.createDocument(),
      actions.addSystemMessage({ id: "s1", text: "sys", createdAt: T0 }),
    );

    expect(doc.state.global.messages).toHaveLength(1);
    expect(doc.state.global.usage).toBeNull();
  });
});
