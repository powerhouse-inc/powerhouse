// Hidden grader: test.sh copies it into the project and runs it with the
// project's Vitest. It reads the model the agent wrote, then runs the agent's
// tests in document-models/reading-list/ again with reducer-mutants.ts, which
// breaks ADD_BOOK, and expects a test to fail each time.
import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ReadingList } from "../document-models/reading-list/index.js";
import { apply, operationErrors } from "./grader-kit/model.js";
import { checkReducerTests } from "./grader-kit/reducer-check.js";

const tests = "document-models/reading-list";
const modelDir = path.resolve(import.meta.dirname, "..", tests);

describe("reading-list", () => {
  // The instruction names the model, not its type, so a namespace is optional.
  it("is exported as ReadingList with the reading-list type", () => {
    expect(ReadingList).toBeDefined();
    const document = ReadingList.utils.createDocument();
    expect(document.header.documentType).toMatch(/(^|\/)reading-list$/);
    expect(document.state.global.books).toEqual([]);
  });

  // The legacy form is a JSON spec with a gen/ folder.
  it("is declared with defineDocumentModel, not in the legacy form", () => {
    const legacy = readdirSync(modelDir, { recursive: true })
      .map(String)
      .filter(
        (file) =>
          file === "reading-list.json" || file.split(path.sep).at(-1) === "gen",
      );
    expect(
      legacy,
      `document-models/reading-list/ has ${legacy.join(", ")}, the legacy form. Declare the model with defineDocumentModel.`,
    ).toEqual([]);
  });

  it("appends books with ADD_BOOK in submission order", () => {
    const { actions } = ReadingList;
    const first = actions.addBook({ title: "Zami", author: "Audre Lorde" });
    expect(first.type).toBe("ADD_BOOK");
    const document = apply(ReadingList, [
      first,
      actions.addBook({ title: "Emma", author: "Jane Austen" }),
    ]);
    expect(operationErrors(document)).toEqual([null, null]);
    expect(document.state.global.books).toMatchObject([
      { title: "Zami", author: "Audre Lorde" },
      { title: "Emma", author: "Jane Austen" },
    ]);
  });
});

describe("the reading-list tests", { timeout: 180_000 }, () => {
  it("pass with the reducers as written", () => {
    checkReducerTests(tests, "none");
  });

  it.each([
    { mutant: "drop", description: "doesn't add the book" },
    { mutant: "swap", description: "swaps the book's title and author" },
  ] as const)("fail when ADD_BOOK $description", ({ mutant }) => {
    checkReducerTests(tests, mutant);
  });
});
