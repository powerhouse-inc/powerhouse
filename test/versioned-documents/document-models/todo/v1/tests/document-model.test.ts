import { describe, expect, it } from "vitest";
import { TodoV1 } from "../../index.js";

const { utils } = TodoV1;

describe("Todo v1", () => {
  it("creates a version 1 document with an empty list", () => {
    const document = utils.createDocument();
    expect(document.header.documentType).toBe("test/todo");
    expect(document.state.document.version).toBe(1);
    expect(document.state.global).toStrictEqual({ todos: [] });
    expect(utils.isDocumentOfType(document)).toBe(true);
    expect(utils.isStateOfType(document.state)).toBe(true);
  });

  it("refuses a document of another type", () => {
    const document = utils.createDocument();
    document.header.documentType = "test/other";
    expect(utils.isDocumentOfType(document)).toBe(false);
    expect(() => utils.assertIsDocumentOfType(document)).toThrow();
  });

  it("refuses a state without the todo list", () => {
    const document = utils.createDocument();
    const state = { ...document.state, global: { notWhat: "you want" } };
    expect(utils.isStateOfType(state)).toBe(false);
    expect(() => utils.assertIsStateOfType(state)).toThrow();
  });
});
