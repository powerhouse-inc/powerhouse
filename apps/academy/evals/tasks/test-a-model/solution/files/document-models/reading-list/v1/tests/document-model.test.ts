import { describe, expect, it } from "vitest";
import { ReadingListV1 } from "../../index.js";

describe("Reading List v1", () => {
  it("creates a document with an empty reading list", () => {
    const document = ReadingListV1.utils.createDocument();
    expect(document.header.documentType).toBe("project/reading-list");
    expect(document.state.global).toStrictEqual({ books: [] });
  });
});
