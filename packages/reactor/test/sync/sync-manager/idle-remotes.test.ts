import type { Operation } from "@powerhousedao/shared/document-model";
import { ConsoleLogger } from "document-model";
import type { Kysely } from "kysely";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KyselyOperationIndex } from "../../../src/cache/kysely-operation-index.js";
import type { IOperationIndex } from "../../../src/cache/operation-index-types.js";
import { DriveCollectionId } from "../../../src/cache/operation-index-types.js";
import { DEFAULT_DRIVE_CONTAINER_TYPES } from "../../../src/core/drive-container-types.js";
import type { IReactor } from "../../../src/core/types.js";
import { EventBus } from "../../../src/events/event-bus.js";
import { ReactorEventTypes } from "../../../src/events/types.js";
import type { ISyncCursorStorage } from "../../../src/storage/interfaces.js";
import type { Database } from "../../../src/storage/kysely/types.js";
import { GqlResponseChannel } from "../../../src/sync/channels/gql-res-channel.js";
import type {
  IChannel,
  IChannelFactory,
} from "../../../src/sync/interfaces.js";
import type { SyncManagerConfig } from "../../../src/sync/sync-manager.js";
import { SyncManager } from "../../../src/sync/sync-manager.js";
import { settledAtHead } from "../../catch-up/helpers.js";
import { createTestSyncStorage } from "../../factories.js";

const COLLECTION = DriveCollectionId.forDrive("drive-idle");
const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const START = Date.parse("2026-06-01T00:00:00.000Z");

/** Polls a remote itself, so it reports no holder. */
class HolderlessChannel extends GqlResponseChannel {
  override lastHolderPollUtcMs(): number | undefined {
    return undefined;
  }
}

describe("served remotes nobody polls", () => {
  let db: Kysely<Database>;
  let storage: Awaited<ReturnType<typeof createTestSyncStorage>>;
  let index: IOperationIndex;
  let eventBus: EventBus;
  let manager: SyncManager;
  let now: number;
  let collectionCreated: boolean;
  let holdInit: Promise<void> | undefined;

  const factory = {
    instance(
      id: string,
      name: string,
      _config: unknown,
      cursors: ISyncCursorStorage,
    ): IChannel {
      const Channel = name.startsWith("client-")
        ? HolderlessChannel
        : GqlResponseChannel;
      const channel = new Channel(new ConsoleLogger(["ch"]), id, name, cursors);
      if (holdInit) {
        const held = holdInit;
        const init = channel.init.bind(channel);
        channel.init = async () => {
          await held;
          await init();
        };
      }
      return channel;
    },
  } as unknown as IChannelFactory;

  function build(config: Partial<SyncManagerConfig> = {}): SyncManager {
    return new SyncManager(
      new ConsoleLogger(["SyncManager"]),
      storage.syncRemoteStorage,
      storage.syncCursorStorage,
      storage.syncDeadLetterStorage,
      factory,
      index,
      { getJobStatus: vi.fn() } as unknown as IReactor,
      eventBus,
      DEFAULT_DRIVE_CONTAINER_TYPES,
      settledAtHead(),
      config,
    );
  }

  async function restart(config?: Partial<SyncManagerConfig>): Promise<void> {
    await manager.shutdown().completed;
    manager = build(config);
    await manager.startup();
  }

  function operationOf(n: number): Operation {
    const timestampUtcMs = new Date(START + n * 1000).toISOString();
    return {
      id: `op-${n}`,
      index: 0,
      skip: 0,
      hash: "",
      timestampUtcMs,
      action: {
        type: "CREATE_DOCUMENT",
        scope: "global",
        id: `action-${n}`,
        timestampUtcMs,
        input: { protocolVersions: { "base-reducer": 2 } },
      },
    };
  }

  async function write(n: number): Promise<void> {
    const documentId = `doc-${n}`;
    const txn = index.start();
    txn.write([
      {
        ...operationOf(n),
        documentId,
        documentType: "powerhouse/document-model",
        branch: "main",
        scope: "global",
        sourceRemote: "",
      },
    ]);
    if (!collectionCreated) {
      txn.createCollection(COLLECTION.key);
      collectionCreated = true;
    }
    txn.addToCollection(COLLECTION.key, documentId);
    await index.commit(txn);
  }

  async function writeAndAnnounce(n: number): Promise<void> {
    await write(n);
    const jobId = `job-${n}`;
    await eventBus.emit(ReactorEventTypes.JOB_WRITE_READY, {
      jobId,
      operations: [
        {
          operation: operationOf(n),
          context: {
            documentId: `doc-${n}`,
            documentType: "powerhouse/document-model",
            scope: "global",
            branch: "main",
            ordinal: n,
          },
        },
      ],
      jobMeta: { batchId: `batch-${n}`, batchJobIds: [jobId] },
      collectionMemberships: { [`doc-${n}`]: [COLLECTION.key] },
    });
  }

  const add = (name: string) =>
    manager.add(name, COLLECTION, { type: "gql", parameters: {} });

  /** Every queued document, so a doubled one shows. */
  const queued = (name: string): string[] =>
    manager
      .getByName(name)
      .channel.outbox.items.map((item) => item.documentId)
      .sort();

  /** What an acknowledging poll does to the outbox. */
  function acknowledge(name: string, documentId?: string): void {
    const { outbox } = manager.getByName(name).channel;
    const items = outbox.items.filter(
      (item) => documentId === undefined || item.documentId === documentId,
    );
    for (const item of items) item.executed();
    outbox.remove(...items);
  }

  const docs = (from: number, to: number): string[] =>
    Array.from({ length: to - from + 1 }, (_, i) => `doc-${from + i}`).sort();

  const settle = () => new Promise((resolve) => setTimeout(resolve, 60));

  /** Reads made to fill one remote's outbox. */
  const readsFor = (find: { mock: { calls: unknown[][] } }, name: string) =>
    find.mock.calls.filter(
      (call) =>
        (call[2] as { excludeSourceRemote?: string } | undefined)
          ?.excludeSourceRemote === name,
    ).length;

  beforeEach(async () => {
    now = START;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    collectionCreated = false;
    holdInit = undefined;
    storage = await createTestSyncStorage();
    db = storage.db as unknown as Kysely<Database>;
    index = new KyselyOperationIndex(db);
    eventBus = new EventBus();
    manager = build();
    await manager.startup();
  });

  afterEach(async () => {
    vi.restoreAllMocks();
    manager.shutdown();
    await db.destroy();
  });

  it("reads nothing for one at startup or on later writes, and keeps its row and cursor", async () => {
    for (let n = 1; n <= 3; n++) await write(n);
    await add("gone");
    await vi.waitFor(() => expect(queued("gone")).toEqual(docs(1, 3)));
    acknowledge("gone", "doc-1");
    await settle();

    now += HOUR;
    const find = vi.spyOn(index, "find");
    await restart();
    await add("live");
    await vi.waitFor(() => expect(queued("live")).toEqual(docs(1, 3)));
    await writeAndAnnounce(4);
    await vi.waitFor(() => expect(queued("live")).toEqual(docs(1, 4)));

    expect(readsFor(find, "gone")).toBe(0);
    expect(queued("gone")).toEqual([]);
    const cursor = await storage.syncCursorStorage.get("gone", "outbox");
    expect(cursor.cursorOrdinal).toBe(1);
  });

  it("serves everything past the cursor once, when the holder polls after a restart", async () => {
    for (let n = 1; n <= 3; n++) await write(n);
    await add("back");
    await vi.waitFor(() => expect(queued("back")).toEqual(docs(1, 3)));
    acknowledge("back", "doc-1");
    await settle();

    now += HOUR;
    await restart();
    await writeAndAnnounce(4);
    await settle();
    expect(queued("back")).toEqual([]);

    manager.getByName("back").channel.notePoll();
    await vi.waitFor(() => expect(queued("back")).toEqual(docs(2, 4)));
    await writeAndAnnounce(5);
    await vi.waitFor(() => expect(queued("back")).toEqual(docs(2, 5)));
    await settle();
    expect(queued("back")).toEqual(docs(2, 5));
  });

  it("serves a holder that never acknowledged anything", async () => {
    for (let n = 1; n <= 3; n++) await write(n);
    await add("new");
    await vi.waitFor(() => expect(queued("new")).toEqual(docs(1, 3)));

    now += HOUR;
    await restart();
    await settle();
    expect(queued("new")).toEqual([]);
    manager.getByName("new").channel.notePoll();
    await vi.waitFor(() => expect(queued("new")).toEqual(docs(1, 3)));
  });

  it("hears a poll that lands while the manager starts", async () => {
    for (let n = 1; n <= 3; n++) await write(n);
    await add("early");
    await vi.waitFor(() => expect(queued("early")).toEqual(docs(1, 3)));

    now += HOUR;
    await manager.shutdown().completed;
    let release!: () => void;
    holdInit = new Promise((resolve) => (release = resolve));
    manager = build();
    const started = manager.startup();
    await vi.waitFor(() => manager.getByName("early"));
    manager.getByName("early").channel.notePoll();
    release();
    await started;

    await writeAndAnnounce(4);
    await vi.waitFor(() => expect(queued("early")).toEqual(docs(1, 4)));
    await settle();
    expect(queued("early")).toEqual(docs(1, 4));
  });

  it("never takes a holder polling once a minute for idle", async () => {
    await write(1);
    await add("hidden-tab");
    for (let n = 2; n <= 30; n++) {
      now += MINUTE;
      manager.getByName("hidden-tab").channel.notePoll();
      now += MINUTE - 1;
      await writeAndAnnounce(n);
      await vi.waitFor(() =>
        expect(queued("hidden-tab")).toContain(`doc-${n}`),
      );
      now += 1;
    }
    expect(queued("hidden-tab")).toEqual(docs(1, 30));
  });

  it("goes idle while running and returns without a gap or a repeat", async () => {
    await write(1);
    await add("frozen");
    await vi.waitFor(() => expect(queued("frozen")).toEqual(["doc-1"]));

    now += 5 * HOUR;
    const find = vi.spyOn(index, "find");
    for (let n = 2; n <= 5; n++) await writeAndAnnounce(n);
    await settle();
    expect(readsFor(find, "frozen")).toBe(0);
    expect(queued("frozen")).toEqual(["doc-1"]);

    // A write lands beside the poll that wakes it.
    manager.getByName("frozen").channel.notePoll();
    await writeAndAnnounce(6);
    await vi.waitFor(() => expect(queued("frozen")).toEqual(docs(1, 6)));
    await settle();
    expect(queued("frozen")).toEqual(docs(1, 6));
  });

  it("hands over a backlog past the outbox bound in order, a part at a time", async () => {
    const config = { maxHeldOperationsPerRemote: 3 };
    await restart(config);
    await write(1);
    await add("behind");
    now += HOUR;
    for (let n = 2; n <= 9; n++) await writeAndAnnounce(n);
    await restart(config);

    const served: string[] = [];
    manager.getByName("behind").channel.notePoll();
    for (let next = 10; served.length < 9 && next < 40; next++) {
      await settle();
      served.push(...queued("behind"));
      acknowledge("behind");
      manager.getByName("behind").channel.notePoll();
      await writeAndAnnounce(next);
    }
    expect(served.slice(0, 9)).toEqual(docs(1, 9));
    expect(new Set(served).size).toBe(served.length);
  });

  it("remembers the last poll over a restart, written at most once a minute", async () => {
    const recordPoll = vi.spyOn(storage.syncRemoteStorage, "recordPoll");
    await write(1);
    await add("steady");
    const poll = () => manager.getByName("steady").channel.notePoll();
    for (let s = 0; s < 180; s += 2) {
      now += 2_000;
      poll();
    }
    await settle();
    expect(recordPoll.mock.calls.length).toBeLessThanOrEqual(4);
    expect(recordPoll.mock.calls.length).toBeGreaterThanOrEqual(2);

    // Another write of the row leaves the poll time alone.
    await manager.bindRemote(manager.getByName("steady").meta.id, "0xabc");
    const record = await storage.syncRemoteStorage.get("steady");
    expect(record.lastPolledAtUtcMs).toBeGreaterThanOrEqual(now - MINUTE);

    now += 5 * MINUTE;
    await restart();
    await writeAndAnnounce(2);
    await vi.waitFor(() => expect(queued("steady")).toEqual(docs(1, 2)));
    expect(
      manager.getByName("steady").channel.lastHolderPollUtcMs(),
    ).toBeLessThan(now);
  });

  it("leaves channels without a holder alone", async () => {
    await write(1);
    await add("client-a");
    await vi.waitFor(() => expect(queued("client-a")).toEqual(["doc-1"]));
    acknowledge("client-a");
    await settle();
    now += 48 * HOUR;
    await restart();
    await writeAndAnnounce(2);
    await vi.waitFor(() => expect(queued("client-a")).toEqual(["doc-2"]));
  });

  it("is off at a window of 0", async () => {
    await write(1);
    await add("gone");
    now += HOUR;
    await restart({ idleRemoteWindowMs: 0 });
    await writeAndAnnounce(2);
    await vi.waitFor(() => expect(queued("gone")).toEqual(docs(1, 2)));
  });
});
