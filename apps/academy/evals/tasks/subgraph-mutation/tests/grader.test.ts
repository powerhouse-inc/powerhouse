// Hidden grader: test.sh copies it into the project and runs it with the
// project's Vitest. It finds the agent's subgraph classes as the host does and
// builds each with the stub host (grader-kit/stub-host.ts), then runs the
// `addBook` mutation with the read and write clients of an in-memory reactor
// (grader-kit/reactor.ts), as Switchboard puts them on a mutation's request,
// and reads the reading list back from that reactor.
import { extractSubgraphs } from "@powerhousedao/reactor-api";
import { graphql, parse, type DocumentNode } from "graphql";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { ReadingList } from "../document-models/reading-list/index.js";
import * as subgraphs from "../subgraphs/index.js";
import {
  legacyDocument,
  startReactor,
  stopReactor,
} from "./grader-kit/reactor.js";
import {
  executableSchema,
  instantiateSubgraph,
} from "./grader-kit/stub-host.js";

const dune = { id: "dune", title: "Dune", author: "Frank Herbert" };
const emma = { id: "emma", title: "Emma", author: "Jane Austen" };

/**
 * The typeDefs with a Query type. A subgraph with only mutations has none,
 * which Switchboard's federation build adds and `graphql()` requires.
 */
function withQuery(typeDefs: unknown): DocumentNode {
  const document = (
    typeof typeDefs === "string" ? parse(typeDefs) : typeDefs
  ) as DocumentNode;
  const hasQuery = document.definitions.some(
    (node) => "name" in node && node.name?.value === "Query",
  );
  return hasQuery
    ? document
    : {
        ...document,
        definitions: [
          ...document.definitions,
          ...parse("type Query { graderPlaceholder: Boolean }").definitions,
        ],
      };
}

let built: Awaited<ReturnType<typeof startReactor>>;
let listId: string;

beforeAll(async () => {
  built = await startReactor();
  const drive = await built.client.drives.create({
    global: { name: "Drive" },
  } as never);
  const file = await built.client.drives.addFile(
    drive.header.id,
    legacyDocument(ReadingList.utils.createDocument()),
  );
  listId = file.header.id;
  const write = await built.write.execute(listId, "main", [
    ReadingList.actions.addBook(dune),
  ]);
  await write.document();
}, 60_000);

afterAll(() => {
  if (built) stopReactor(built);
});

describe("the addBook mutation", () => {
  const withAddBook = () =>
    extractSubgraphs(subgraphs)
      .map((Class) => instantiateSubgraph(Class, built.read))
      .map((subgraph) =>
        executableSchema({
          ...subgraph,
          typeDefs: withQuery(subgraph.typeDefs),
        }),
      )
      .filter(
        (schema) => schema.getMutationType()?.getFields().addBook !== undefined,
      );

  it("is served by one subgraph in subgraphs/", () => {
    expect(withAddBook()).toHaveLength(1);
  });

  it("adds the book to the end of the reading list", async () => {
    const result = await graphql({
      schema: withAddBook()[0]!,
      // Inline, so the arguments may be typed String, ID or OID.
      source: `mutation { addBook(documentId: ${JSON.stringify(listId)}, id: "emma", title: "Emma", author: "Jane Austen") }`,
      contextValue: {
        clients: { read: built.read, write: built.write },
        user: undefined,
      },
    });
    expect(result.errors).toBeUndefined();
    expect(result.data?.addBook).toBe(true);
    const document = await built.read.get(listId);
    expect(
      (document.state as { global: { books: unknown } }).global.books,
    ).toEqual([dune, emma]);
  });
});
