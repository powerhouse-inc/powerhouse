import { createZip } from "document-model";
import { describe, expect, it } from "vitest";
import { ChatSession, ChatSessionV1 } from "../../index.js";
import {
  actions,
  apply,
  sessionWithUserMessage,
  T2,
  utils,
} from "./fixtures.js";

// From the legacy chat-session.json: module, operation (the stored action
// type), scope and declared error codes. Stored histories replay these.
const LEGACY_OPERATIONS: [string, string, string, string[]][] = [
  ["system", "START_SESSION", "global", []],
  ["system", "SET_AGENT_INFO", "global", []],
  ["system", "END_SESSION", "global", []],
  ["system", "UPDATE_USAGE_SUMMARY", "global", []],
  ["system", "ADD_SYSTEM_MESSAGE", "global", []],
  ["system", "SET_AGENT_IMAGE", "global", []],
  ["system", "SET_AGENT_DESCRIPTION", "global", []],
  ["user", "ADD_USER_MESSAGE", "global", ["INVALID_CONTENT_PART"]],
  [
    "user",
    "DELETE_USER_MESSAGE",
    "global",
    ["MESSAGE_NOT_FOUND", "NOT_USER_MESSAGE"],
  ],
  ["user", "ABORT_SESSION", "global", []],
  ["user", "INTERRUPT_AGENT", "global", []],
  ["user", "RETRY_TURN", "global", ["MESSAGE_NOT_FOUND", "NOT_USER_MESSAGE"]],
  ["user", "RESUME_SESSION", "global", ["SESSION_NOT_RESUMABLE"]],
  ["agent", "ADD_ASSISTANT_MESSAGE", "global", ["INVALID_CONTENT_PART"]],
  [
    "agent",
    "APPEND_ASSISTANT_CONTENT",
    "global",
    ["MESSAGE_NOT_FOUND", "NOT_ASSISTANT_MESSAGE", "INVALID_CONTENT_PART"],
  ],
  [
    "agent",
    "UPDATE_ASSISTANT_CONTENT",
    "global",
    ["MESSAGE_NOT_FOUND", "CONTENT_PART_NOT_FOUND"],
  ],
  ["agent", "SET_MESSAGE_USAGE", "global", ["MESSAGE_NOT_FOUND"]],
  ["agent", "FINISH_ASSISTANT_MESSAGE", "global", ["MESSAGE_NOT_FOUND"]],
  ["agent", "MARK_MESSAGE_PICKED_UP", "global", ["MESSAGE_NOT_FOUND"]],
  ["agent", "FAIL_TURN", "global", []],
  ["agent", "CLEAR_RETRY_REQUEST", "global", []],
  ["tool", "ADD_TOOL_RESULT", "global", []],
  ["tool", "ADD_TOOL_OUTPUT", "global", ["MESSAGE_NOT_FOUND"]],
];

describe("ChatSession v1", () => {
  it("is the latest version", () => {
    expect(ChatSession).toBe(ChatSessionV1);
  });

  it("declares its id, name, extension and author", () => {
    const model = ChatSessionV1.documentModel.global;
    expect(model.id).toBe("powerhouse/chat-session");
    expect(model.name).toBe("ChatSession");
    expect(model.extension).toBe("chat");
    expect(model.author).toStrictEqual({
      name: "Powerhouse",
      website: "https://www.powerhouse.inc/",
    });
    expect(utils.fileExtension).toBe("chat");
  });

  it("creates a version 1 document with the initial state", () => {
    const document = utils.createDocument();
    expect(document.header.documentType).toBe("powerhouse/chat-session");
    expect(document.state.document.version).toBe(1);
    expect(document.state.global).toStrictEqual({
      threadId: null,
      resourceId: null,
      agent: null,
      status: "ACTIVE",
      startedAt: null,
      endedAt: null,
      messages: [],
      usage: null,
      interruptRequested: false,
      retryRequestedFor: null,
      retryRequestedAt: null,
    });
    expect(document.state.local).toStrictEqual({});
    expect(utils.isDocumentOfType(document)).toBe(true);
    expect(utils.isStateOfType(document.state)).toBe(true);
  });

  it("refuses a document of another type", () => {
    const document = utils.createDocument();
    document.header.documentType = "powerhouse/other";
    expect(utils.isDocumentOfType(document)).toBe(false);
    expect(() => utils.assertIsDocumentOfType(document)).toThrow();
  });

  it("declares the legacy operations with their scopes and error codes", () => {
    const [specification] = ChatSessionV1.documentModel.global.specifications;
    const declared = specification.modules.flatMap((module) =>
      module.operations.map((operation) => [
        module.name,
        operation.name,
        operation.scope,
        operation.errors.map((error) => error.code),
      ]),
    );

    expect(declared).toStrictEqual(LEGACY_OPERATIONS);
  });

  it("refuses a state that is not a chat session", () => {
    const document = utils.createDocument();
    const state = { ...document.state, global: { notWhat: "you want" } };
    expect(utils.isStateOfType(state)).toBe(false);
    expect(() => utils.assertIsStateOfType(state)).toThrow();
    const withState = { ...document, state };
    expect(utils.isDocumentOfType(withState)).toBe(false);
    expect(() => utils.assertIsDocumentOfType(withState)).toThrow();
  });

  it("refuses a document whose initial state is not a chat session", () => {
    const document = utils.createDocument();
    const initialState = {
      ...document.initialState,
      global: { notWhat: "you want" },
    };
    const withInitialState = { ...document, initialState };
    expect(utils.isDocumentOfType(withInitialState)).toBe(false);
    expect(() => utils.assertIsDocumentOfType(withInitialState)).toThrow();
  });

  it.each(["id", "name", "createdAtUtcIso", "lastModifiedAtUtcIso"] as const)(
    "refuses a document whose header has no %s",
    (field) => {
      const document = utils.createDocument();
      const { [field]: _missing, ...header } = document.header;
      const withoutField = { ...document, header };
      expect(utils.isDocumentOfType(withoutField)).toBe(false);
      expect(() => utils.assertIsDocumentOfType(withoutField)).toThrow();
    },
  );

  it("loads a saved session with the same state", async () => {
    const saved = apply(
      sessionWithUserMessage(),
      actions.markMessagePickedUp({ messageId: "u1", pickedUpAt: T2 }),
    );

    const loaded = await utils.loadFromInput(await createZip(saved));

    expect(loaded.header.id).toBe(saved.header.id);
    expect(loaded.state.global).toStrictEqual(saved.state.global);
    expect(loaded.operations.global.map((op) => op.hash)).toStrictEqual(
      saved.operations.global.map((op) => op.hash),
    );
  });
});
