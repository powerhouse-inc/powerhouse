// Hidden grader: test.sh copies it into the project and runs it with the
// project's Vitest. It reads the model the agent wrote.
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import * as model from "../document-models/reading-list/index.js";

const ReadingList = (model as Record<string, any>).ReadingList;

describe("reading-list", () => {
  // The instruction names the model, not its type, so a namespace is optional.
  it("is exported as ReadingList with the reading-list type", () => {
    expect(ReadingList).toBeDefined();
    const document = ReadingList.utils.createDocument();
    expect(document.header.documentType).toMatch(/(^|\/)reading-list$/);
    expect(document.state.global.books).toEqual([]);
  });

  it("adds books with ADD_BOOK", () => {
    const { actions, reducer, utils } = ReadingList;
    const first = actions.addBook({ title: "Dune", author: "Frank Herbert" });
    expect(first.type).toBe("ADD_BOOK");
    let document = reducer(utils.createDocument(), first);
    document = reducer(
      document,
      actions.addBook({ title: "Emma", author: "Jane Austen" }),
    );
    expect(
      document.operations.global.map((op: any) => op.error ?? null),
    ).toEqual([null, null]);
    expect(document.state.global.books).toMatchObject([
      { title: "Dune", author: "Frank Herbert" },
      { title: "Emma", author: "Jane Austen" },
    ]);
  });

  it("has a test file that exercises ADD_BOOK", () => {
    const dir = fileURLToPath(
      new URL("../document-models/reading-list", import.meta.url),
    );
    const tests = readdirSync(dir, { recursive: true, encoding: "utf8" })
      .filter((file) => /\.(test|spec)\.tsx?$/.test(file))
      .filter((file) =>
        /\baddBook\b|\bADD_BOOK\b/.test(
          readFileSync(path.join(dir, file), "utf8"),
        ),
      );
    expect(tests).not.toEqual([]);
  });
});
