// Hidden grader: test.sh copies it into the project and runs it with the
// project's Vitest. It finds the agent's subgraph classes as the host does,
// builds each with the stub host (grader-kit/stub-host.ts), and runs the
// `books` query against a read client that holds one reading list with two
// books. No server, no reactor.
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

const document = apply(ReadingList, [
  ReadingList.actions.addBook({
    id: "dune",
    title: "Dune",
    author: "Frank Herbert",
  }),
  ReadingList.actions.addBook({
    id: "emma",
    title: "Emma",
    author: "Jane Austen",
  }),
]);
const read = stubReadClient([document]);

describe("the books query", () => {
  const withBooks = extractSubgraphs(subgraphs)
    .map((Class) => executableSchema(instantiateSubgraph(Class, read)))
    .filter((schema) => schema.getQueryType()?.getFields().books !== undefined);

  it("is served by one subgraph in subgraphs/", () => {
    expect(withBooks).toHaveLength(1);
  });

  it("returns the reading list's books", async () => {
    const result = await graphql({
      schema: withBooks[0]!,
      // Inline, so the argument may be typed String or ID.
      source: `{ books(documentId: ${JSON.stringify(document.header.id)}) { title author } }`,
      contextValue: { clients: { read }, user: undefined },
    });
    expect(result.errors).toBeUndefined();
    expect(result.data?.books).toEqual([
      { title: "Dune", author: "Frank Herbert" },
      { title: "Emma", author: "Jane Austen" },
    ]);
  });
});
