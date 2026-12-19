// Smoke grader of the live Vetra (grader-kit/vetra.ts): finds the Vetra that
// reactor-mcp started during the trial, or starts it on the same storage, and
// reads the reading lists in the project's drive.
import { describe, expect, it } from "vitest";
import { ReadingList } from "../document-models/reading-list/index.js";
import { driveDocuments } from "./grader-kit/graphql.js";
import { vetraGraphqlUrl } from "./grader-kit/vetra.js";

describe("the project's drive", () => {
  it("holds the Summer list with its three books", async () => {
    const lists = await driveDocuments(
      await vetraGraphqlUrl(),
      "powerhouse",
      ReadingList.documentModel.global.id,
    );
    expect(lists.map((list) => list.name)).toEqual(["Summer"]);
    const books = lists[0]!.state.global.books;
    expect(books.map(({ title, author }: any) => ({ title, author }))).toEqual([
      { title: "Dune", author: "Frank Herbert" },
      { title: "Emma", author: "Jane Austen" },
      { title: "Ulysses", author: "James Joyce" },
    ]);
  }, 240_000);
});
