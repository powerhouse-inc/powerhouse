// Hidden grader: test.sh copies it into the project and runs it with the
// project's Vitest. It finds the agent's subgraph classes as the host does and
// builds each with the stub host (grader-kit/stub-host.ts), then runs the
// `addBook` mutation with the read and write clients of an in-memory reactor
// (grader-kit/reactor.ts), as Switchboard puts them on a mutation's request,
// and reads the reading list back from that reactor.
import { setImmediate } from "node:timers/promises";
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
let driveId: string;

beforeAll(async () => {
  built = await startReactor();
  const drive = await built.client.drives.create({
    global: { name: "Drive" },
  } as never);
  driveId = drive.header.id;
}, 60_000);

async function createList() {
  const file = await built.client.drives.addFile(
    driveId,
    legacyDocument(ReadingList.utils.createDocument()),
  );
  const listId = file.header.id;
  const write = await built.write.execute(listId, "main", [
    ReadingList.actions.addBook(dune),
  ]);
  await write.document();
  return listId;
}

async function delayedReads(listId: string) {
  const previous = await built.read.get(listId);
  let visible = true;
  const read = Object.create(built.read);
  read.get = (...args: Parameters<typeof built.read.get>) =>
    args[0] === listId && !visible
      ? Promise.resolve(structuredClone(previous))
      : built.read.get(...args);

  const write = Object.create(built.write);
  write.execute = async (...args: Parameters<typeof built.write.execute>) => {
    const handle = await built.write.execute(...args);
    visible = false;
    // Give a resolver waiting only for acceptance or WRITE_READY a full turn
    // to return while the read model still has the previous state.
    const readable = (async () => {
      await handle.written;
      await setImmediate();
      const receipt = await handle.readable;
      visible = true;
      return receipt;
    })();
    return {
      jobId: handle.jobId,
      documentId: handle.documentId,
      branch: handle.branch,
      written: handle.written,
      readable,
      async document(...options: Parameters<typeof handle.document>) {
        await readable;
        return handle.document(...options);
      },
    };
  };
  return { read, write };
}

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

  it.each(["normal", "delayed"])(
    "appends before returning true with %s reads",
    async (mode) => {
      const listId = await createList();
      const clients =
        mode === "delayed"
          ? await delayedReads(listId)
          : { read: built.read, write: built.write };
      const result = await graphql({
        schema: withAddBook()[0]!,
        // Inline, so the arguments may be typed String, ID or OID.
        source: `mutation { addBook(documentId: ${JSON.stringify(listId)}, id: "emma", title: "Emma", author: "Jane Austen") }`,
        contextValue: {
          clients,
          user: undefined,
        },
      });
      expect(result.errors).toBeUndefined();
      expect(result.data?.addBook).toBe(true);
      const document = await clients.read.get(listId);
      expect(
        document.state.global.books,
        "immediate read after success",
      ).toEqual([dune, emma]);
    },
  );
});
