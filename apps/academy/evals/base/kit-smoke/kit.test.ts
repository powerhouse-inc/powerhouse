// Smoke test of the grader kit, for its setups that no task uses yet. It runs
// in a state image, beside the kit, as the evals README describes.
import { readdirSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ReadingList } from "../document-models/reading-list/index.js";
import {
  checkProjectHost,
  loadProjectHost,
  PROJECT_ROOT,
} from "./grader-kit/host-check.js";
import { apply, operationErrors, replay } from "./grader-kit/model.js";
import { stubProcessorHost } from "./grader-kit/processor-host.js";
import { executableSchema } from "./grader-kit/stub-host.js";
import { graphql } from "graphql";
import {
  legacyDocument,
  startReactor,
  stopReactor,
} from "./grader-kit/reactor.js";

describe("host check", () => {
  it("loads and checks each project host", async () => {
    const hosts = readdirSync(path.join(PROJECT_ROOT, "hosts"), {
      withFileTypes: true,
    })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name);
    expect(hosts.length).toBeGreaterThan(0);
    for (const name of hosts) {
      expect((await loadProjectHost(name)).name).toBe(name);
      // A project as `ph init` leaves it has hosts that pass the check.
      expect((await checkProjectHost(name)).issues).toEqual([]);
    }
  });
});

describe("model", () => {
  it("applies actions", () => {
    const document = apply(ReadingList, [
      ReadingList.actions.addBook({ id: "dune", title: "Dune", author: "F" }),
    ]);
    expect(operationErrors(document)).toEqual([null]);
  });
});

describe("stub host", () => {
  // Switchboard puts its scalars before a legacy subgraph's typeDefs.
  it("serves SDL that uses a host scalar it doesn't declare", async () => {
    const schema = executableSchema({
      typeDefs:
        "type Query { books: [Book!]! } type Book { id: OID! title: String! }",
      resolvers: { Query: { books: () => [{ id: "dune", title: "Dune" }] } },
    });
    const result = await graphql({ schema, source: "{ books { id title } }" });
    expect(result.data?.books).toEqual([{ id: "dune", title: "Dune" }]);
  });
});

describe("processor host", () => {
  it("serves the drives, their nodes and documents through module.read", async () => {
    const host = stubProcessorHost();
    const list = replay(
      ReadingList.utils.createDocument(),
      ReadingList.reducer,
      [ReadingList.actions.addBook({ id: "dune", title: "Dune", author: "F" })],
    );
    const seen: unknown[] = [];
    await host.runDrives(
      [
        (module) => async (drive: { id: string }) => {
          const read = module.read;
          const driveDocument = await read.get(drive.id);
          const children = await read.getOutgoingRelationships(
            drive.id,
            "child",
          );
          const nodes = await read.drives.listNodes(drive.id);
          const node = await read.drives.getNode(drive.id, nodes.results[0].id);
          seen.push(
            driveDocument.state.global.nodes.length,
            await read.resolveIdOrSlug(node.id),
            children.results.map((d: any) => d.state.global.books.length),
          );
          return [];
        },
      ],
      { "drive-1": [list] },
    );
    expect(seen).toEqual([1, list.document.header.id, [1]]);
    await host.destroy();
  });
});

describe("in-memory reactor", () => {
  it("creates a drive, adds a reading list and a book", async () => {
    const built = await startReactor();
    try {
      const drive = await built.client.drives.create({
        global: { name: "Drive" },
      } as never);
      const file = await built.client.drives.addFile(
        drive.header.id,
        legacyDocument(ReadingList.utils.createDocument()),
      );
      const handle = await built.write.execute(file.header.id, "main", [
        ReadingList.actions.addBook({ id: "dune", title: "Dune", author: "F" }),
      ]);
      const document: any = await handle.document();
      expect(document.state.global.books).toEqual([
        { id: "dune", title: "Dune", author: "F" },
      ]);
      expect(
        await built.documentIndexer.hasRelationship(
          drive.header.id,
          file.header.id,
          ["child"],
        ),
      ).toBe(true);
    } finally {
      stopReactor(built);
    }
  }, 60_000);
});
