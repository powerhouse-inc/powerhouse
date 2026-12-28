import { extractSubgraphs } from "@powerhousedao/reactor-api";
import { graphql } from "graphql";
import { describe, expect, it } from "vitest";
import { ReadingList } from "../document-models/reading-list/index.js";
import * as subgraphs from "../subgraphs/index.js";
import { apply } from "./grader-kit/model.js";
import {
  executableSchema,
  instantiateSubgraph,
  stubReadClient,
} from "./grader-kit/stub-host.js";

function list(books: { title: string; author: string }[]) {
  const document = apply(
    ReadingList,
    books.map((book, index) =>
      ReadingList.actions.addBook({ id: `row-${index}`, ...book }),
    ),
  );
  return { document, books };
}

const first = list([
  { title: "Persuasion", author: "Jane Austen" },
  { title: "Dune", author: "Frank Herbert" },
]);
const second = list([
  { title: "Kindred", author: "Octavia Butler" },
  { title: "Jazz", author: "Toni Morrison" },
]);

describe("the books query", () => {
  it.each([
    { order: "original", lists: [first, second] },
    { order: "reversed", lists: [second, first] },
  ])(
    "returns only the requested list in $order search order",
    async ({ lists }) => {
      const read = stubReadClient(lists.map((entry) => entry.document));
      const withBooks = extractSubgraphs(subgraphs)
        .map((Class) => executableSchema(instantiateSubgraph(Class, read)))
        .filter(
          (schema) => schema.getQueryType()?.getFields().books !== undefined,
        );
      expect(withBooks, "subgraphs serving books").toHaveLength(1);

      for (const { document, books } of [...lists].reverse()) {
        const id = JSON.stringify(document.header.id);
        const result = await graphql({
          schema: withBooks[0]!,
          source: `{ books(documentId: ${id}) { title author } }`,
          contextValue: { clients: { read }, user: undefined },
        });
        expect(result.errors).toBeUndefined();
        expect(result.data?.books, `requested list ${id}`).toEqual(books);
      }
    },
  );
});
