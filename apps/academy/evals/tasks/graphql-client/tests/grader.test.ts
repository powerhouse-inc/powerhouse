// Hidden grader: test.sh copies it into the project and runs it with the
// project's Vitest. It starts the project's Switchboard
// (grader-kit/switchboard.ts), writes two reading lists to it, and calls the
// agent's fetchBooks with the supergraph's /graphql URL for each list. Any
// way of reading the list passes: the model's subgraph or the reactor
// subgraph, by fetch or by a generated client. On 6.4, createDocument runs
// `ph-cli mutate` twice per document, about 10 seconds each, so the test
// allows 4 minutes.
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { fetchBooks } from "../clients/reading-list-client.js";
import { ReadingList } from "../document-models/reading-list/index.js";
import { createDocument } from "./grader-kit/graphql.js";
import {
  startSwitchboard,
  type LiveSwitchboard,
} from "./grader-kit/switchboard.js";

const type = ReadingList.documentModel.global.id;
type Book = { id: string; title: string; author: string };
const addBook = (input: Book) => ({ type: "ADD_BOOK", input });

const holiday: Book[] = [
  { id: "middlemarch", title: "Middlemarch", author: "George Eliot" },
  { id: "beloved", title: "Beloved", author: "Toni Morrison" },
];
const bookClub: Book[] = [
  {
    id: "the-leopard",
    title: "The Leopard",
    author: "Giuseppe Tomasi di Lampedusa",
  },
  { id: "pedro-paramo", title: "Pedro Páramo", author: "Juan Rulfo" },
  { id: "kindred", title: "Kindred", author: "Octavia E. Butler" },
];

let switchboard: LiveSwitchboard;
beforeAll(async () => {
  switchboard = await startSwitchboard();
}, 240_000);
afterAll(() => switchboard?.stop(), 30_000);

describe("fetchBooks in clients/reading-list-client.ts", () => {
  it("returns the books of the list it is given, in order", async () => {
    const url = switchboard.graphqlUrl;
    const lists: { id: string; books: Book[] }[] = [];
    for (const [name, books] of [
      ["Holiday", holiday],
      ["Book Club", bookClub],
    ] as const) {
      const list = await createDocument(url, {
        type,
        drive: "powerhouse",
        name,
        actions: books.map(addBook),
      });
      expect(list.state.global.books).toEqual(books);
      lists.push({ id: list.id, books });
    }

    for (const list of lists) {
      const books: Book[] = await fetchBooks(url, list.id);
      expect(
        books.map(({ id, title, author }) => ({ id, title, author })),
      ).toEqual(list.books);
    }
  }, 240_000);
});
