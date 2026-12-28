// Hidden grader: test.sh copies it into the project and runs it with the
// project's Vitest. It finds the Vetra that reactor-mcp started during the
// trial, or starts it on the same storage (grader-kit/vetra.ts), finds the
// drive named Vetra Preview, and reads its reading lists over GraphQL. Require
// the create and addActions tool calls for the Autumn Classics list in that
// drive with the three books: a name from createDocument or from SET_NAME,
// the books in one batch or several, with any ids.
import { requireWrite } from "./grader-kit/tool-evidence.js";
import { describe, expect, it } from "vitest";
import { ReadingList } from "../document-models/reading-list/index.js";
import { driveDocuments, graphql } from "./grader-kit/graphql.js";
import { vetraGraphqlUrl } from "./grader-kit/vetra.js";

type Book = { id: string; title: string; author: string };
const byTitle = (a: { title: string }, b: { title: string }) =>
  a.title.localeCompare(b.title);

async function driveId(url: string, name: string): Promise<string> {
  const data = await graphql(
    `${url.replace(/\/$/, "")}/r`,
    `
      query {
        findDocuments(
          search: { type: "powerhouse/document-drive" }
          paging: { limit: 100 }
        ) {
          items {
            id
            name
          }
        }
      }
    `,
  );
  const drives: { id: string; name: string }[] = data.findDocuments.items;
  const drive = drives.find((d) => d.name === name);
  if (!drive) {
    throw new Error(
      `No drive is named ${name}: ${drives.map((d) => d.name).join(", ")}`,
    );
  }
  return drive.id;
}

describe("the Vetra Preview drive", () => {
  it("holds the Autumn Classics list with its three books", async () => {
    const url = await vetraGraphqlUrl();
    const lists = await driveDocuments(
      url,
      await driveId(url, "Vetra Preview"),
      ReadingList.documentModel.global.id,
    );
    const autumn = lists.filter((list) => list.name === "Autumn Classics");
    expect(autumn).toHaveLength(1);
    const books: Book[] = autumn[0]!.state.global.books;
    requireWrite({
      document: autumn[0]!.id,
      action: "ADD_BOOK",
      inputs: books.map(({ id, title, author }) => ({ id, title, author })),
      create: true,
    });
    expect(
      books.map(({ title, author }) => ({ title, author })).sort(byTitle),
    ).toEqual(
      [
        { title: "Middlemarch", author: "George Eliot" },
        { title: "Things Fall Apart", author: "Chinua Achebe" },
        { title: "The Master and Margarita", author: "Mikhail Bulgakov" },
      ].sort(byTitle),
    );
  }, 240_000);
});
