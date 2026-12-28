import { createReactorHostModuleBase } from "@powerhousedao/reactor";
import { createTestRelationalDb } from "@powerhousedao/shared/processors/testing";
import type { OperationWithContext } from "document-model";
import { expect, it, vi } from "vitest";
import { ReadingList } from "../document-models/reading-list/index.js";
import { processorFactoryBuilders } from "../processors/switchboard.js";
import {
  addFile,
  createDrive,
  startDriveReactor,
} from "./grader-kit/drive-fixture.js";
import { matchesFilter } from "./grader-kit/processor-host.js";
import { unavailable } from "./grader-kit/stub-host.js";

it("keeps one total per drive, even for empty drives and repeated batches", async () => {
  const { client, reactor, reactorModule } = await startDriveReactor();
  const db = createTestRelationalDb();
  try {
    if (!reactorModule) throw new Error("Expected an in-process reactor");
    const drives = [
      await createDrive(client, "North"),
      await createDrive(client, "South"),
      await createDrive(client, "West"),
    ] as const;
    const batches: OperationWithContext[][] = [];
    // The drive receives both ADD_RELATIONSHIP and ADD_FILE. Capture the
    // reactor's own deliveries so processors may use either membership signal.
    await reactorModule.processorManager.registerFactory("record", (drive) =>
      drive.id === drives[0]
        ? [
            {
              filter: { documentId: ["*"] },
              processor: {
                onOperations(batch) {
                  batches.push(structuredClone(batch));
                  return Promise.resolve();
                },
                async onDisconnect() {},
              },
            },
          ]
        : [],
    );

    async function list(drive: string, name: string, titles: string[]) {
      const id = await addFile(client, drive, "project/reading-list", name);
      const change = await client.write.execute(
        id,
        "main",
        titles.map((title) =>
          ReadingList.actions.addBook({
            id: title.toLowerCase(),
            title,
            author: name,
          }),
        ),
      );
      await change.readable;
    }
    await list(drives[0], "Classics", ["Dune", "Emma"]);
    await list(drives[0], "Club", ["Ulysses"]);
    await list(drives[1], "Favorites", ["Beloved"]);
    await vi.waitFor(
      () => {
        const types = batches.flat().map((op) => op.operation.action.type);
        expect(types.filter((t) => t === "ADD_BOOK")).toHaveLength(4);
        expect(types.filter((t) => t === "ADD_RELATIONSHIP")).toHaveLength(3);
        expect(types.filter((t) => t === "ADD_FILE")).toHaveLength(3);
      },
      { timeout: 20000 },
    );

    const host = {
      ...createReactorHostModuleBase({
        client,
        readModels: [reactorModule.documentIndexer, reactorModule.documentView],
        relationalDb: db,
        config: new Map(),
        processorApp: "switchboard",
        analyticsStore: unavailable("analyticsStore"),
      }),
      attachments: unavailable("attachments"),
    };
    const namespaces = new Map<string, string>();
    const deliveries: (() => Promise<void>)[] = [];
    for (const build of processorFactoryBuilders) {
      const factory = await build(host);
      for (const id of drives) {
        const drive = await client.read.get(id);
        for (const { processor, filter } of await factory(drive.header)) {
          if (
            "namespace" in processor &&
            typeof processor.namespace === "string"
          )
            namespaces.set(id, processor.namespace);
          for (const batch of batches) {
            const matching = batch.filter((op) =>
              matchesFilter(filter, op.context),
            );
            if (matching.length)
              deliveries.push(() =>
                processor.onOperations(structuredClone(matching)),
              );
          }
        }
      }
    }
    for (const stage of ["first delivery", "after replay"]) {
      for (const deliver of deliveries) await deliver();
      for (const [id, books] of [
        [drives[0], 3],
        [drives[1], 1],
        [drives[2], 0],
      ] as const) {
        const namespace = namespaces.get(id);
        expect(
          namespace,
          "missing Switchboard processor for " + id,
        ).toBeDefined();
        const rows = await db
          .queryNamespace<{
            book_counts: { drive_id: string; books: number | string };
          }>(namespace!)
          .selectFrom("book_counts")
          .selectAll()
          .execute();
        expect(rows, stage + " in " + namespace).toHaveLength(1);
        expect(rows[0]!.drive_id).toBe(id);
        expect(rows[0]!.books).not.toBeNull();
        expect(Number(rows[0]!.books), stage + " in " + namespace).toBe(books);
      }
    }
    expect(deliveries.length).toBeGreaterThan(0);
  } finally {
    reactor.kill();
    await db.destroy();
  }
});
