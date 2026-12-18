import { describe, expect, it } from "vitest";
import { ReadingList, ReadingListV2 } from "../../index.js";

describe("Reading List v2", () => {
  it("creates a version 2 document with an empty reading list", () => {
    const document = ReadingListV2.utils.createDocument();
    expect(document.header.documentType).toBe("project/reading-list");
    expect(document.state.document.version).toBe(2);
    expect(document.state.global).toStrictEqual({ books: [] });
  });

  it("is the latest version", () => {
    expect(ReadingList).toBe(ReadingListV2);
  });
});
