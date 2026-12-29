import { describe, expect, it } from "vitest";
import { Todo, TodoV2 } from "../../index.js";

const { utils } = TodoV2;

describe("Todo v2", () => {
  it("is the latest version", () => {
    expect(Todo).toBe(TodoV2);
  });

  it("creates a version 2 document with an empty title and list", () => {
    const document = utils.createDocument();
    expect(document.header.documentType).toBe("test/todo");
    expect(document.state.document.version).toBe(2);
    expect(document.state.global).toStrictEqual({ todos: [], title: "" });
    expect(utils.isDocumentOfType(document)).toBe(true);
    expect(utils.isStateOfType(document.state)).toBe(true);
  });

  it("refuses a document of another type", () => {
    const document = utils.createDocument();
    document.header.documentType = "test/other";
    expect(utils.isDocumentOfType(document)).toBe(false);
    expect(() => utils.assertIsDocumentOfType(document)).toThrow();
  });
});
