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
import { remoteOwesPurge } from "../../../src/storage/kysely/document-purges.js";
import type { ISyncCursorStorage } from "../../../src/storage/interfaces.js";
import type { Database } from "../../../src/storage/kysely/types.js";
import { GqlResponseChannel } from "../../../src/sync/channels/gql-res-channel.js";
import type {
  IChannel,
  IChannelFactory,
} from "../../../src/sync/interfaces.js";
import type { SyncManagerConfig } from "../../../src/sync/sync-manager.js";
import { SyncOperation } from "../../../src/sync/sync-operation.js";
import { ChannelError } from "../../../src/sync/errors.js";
import { ChannelErrorSource } from "../../../src/sync/types.js";
import { SyncManager } from "../../../src/sync/sync-manager.js";
import { settledAtHead } from "../../catch-up/helpers.js";
import { createTestSyncStorage } from "../../factories.js";

const COLLECTION = DriveCollectionId.forDrive("drive-idle");
const MINUTE = 60_000;
const DAY = 24 * 60 * MINUTE;
const RETENTION = 30 * DAY;
const START = Date.parse("2026-06-01T00:00:00.000Z");

/** Polls a remote itself, so it reports no holder. */
class HolderlessChannel extends GqlResponseChannel {
  override lastHolderPollUtcMs(): number | undefined {
    return undefined;
  }
}

describe("removing served remotes unused past the retention", () => {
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
      { unusedRemoteRetentionMs: RETENTION, ...config },
      undefined,
      undefined,
      {
        listPurged: () => Promise.resolve([]),
        owedBy: (name, collection, cursor) =>
          remoteOwesPurge(db, name, collection, cursor),
      },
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

  const names = () => manager.list().map((remote) => remote.meta.name);

  async function purge(n: number, ordinal: number): Promise<void> {
    await db
      .insertInto("document_purges")
      .values({
        documentId: `doc-${n}`,
        ordinal,
        removedRows: "{}",
        purgedAtUtc: new Date(START),
        requestId: "request",
      })
      .execute();
  }

  function received(name: string): SyncOperation {
    const [queuedOp] = manager.getByName(name).channel.outbox.items;
    return new SyncOperation(
      "received",
      "",
      [],
      name,
      "doc-1",
      ["global"],
      "main",
      queuedOp.operations,
    );
  }

  it("removes one after 30 days, with its rows, and not the day before", async () => {
    await write(1);
    await add("gone");
    await vi.waitFor(() => expect(queued("gone")).toEqual(["doc-1"]));

    now += RETENTION - DAY;
    expect(await manager.removeUnusedRemotes()).toEqual([]);
    now += DAY;
    expect(await manager.removeUnusedRemotes()).toEqual(["gone"]);
    expect(names()).toEqual([]);
    expect(await storage.syncRemoteStorage.list()).toEqual([]);
    expect(await storage.syncCursorStorage.list("gone")).toEqual([]);
  });

  it("counts the time over restarts", async () => {
    await write(1);
    await add("gone");
    now += RETENTION / 2;
    await restart();
    now += RETENTION / 2;
    await restart();
    expect(await manager.removeUnusedRemotes()).toEqual(["gone"]);
  });

  it("keeps one that polls once a minute, and channels without a holder", async () => {
    await write(1);
    await add("hidden-tab");
    await add("client-a");
    now += RETENTION * 2;
    manager.getByName("hidden-tab").channel.notePoll();
    now += MINUTE;
    expect(await manager.removeUnusedRemotes()).toEqual([]);
    expect(names().sort()).toEqual(["client-a", "hidden-tab"]);
  });

  it("keeps one whose holder polls while it is being judged", async () => {
    await write(1);
    await add("back");
    now += RETENTION;
    const sweep = manager.removeUnusedRemotes();
    manager.getByName("back").channel.notePoll();
    expect(await sweep).toEqual([]);
    expect(names()).toEqual(["back"]);
  });

  it("keeps one with received work unfinished or failed", async () => {
    await write(1);
    await add("sender");
    await vi.waitFor(() => expect(queued("sender")).toEqual(["doc-1"]));
    now += RETENTION;
    const { inbox, deadLetter } = manager.getByName("sender").channel;
    vi.spyOn(inbox, "items", "get").mockReturnValue([received("sender")]);
    expect(await manager.removeUnusedRemotes()).toEqual([]);
    vi.restoreAllMocks();
    vi.spyOn(Date, "now").mockImplementation(() => now);

    const failed = received("sender");
    failed.failed(new ChannelError(ChannelErrorSource.Inbox, new Error("no")));
    vi.spyOn(deadLetter, "items", "get").mockReturnValue([failed]);
    expect(await manager.removeUnusedRemotes()).toEqual([]);
  });

  it("keeps one that has not confirmed a purge, until it has", async () => {
    await write(1);
    await write(2);
    await add("owes");
    await vi.waitFor(() => expect(queued("owes")).toEqual(docs(1, 2)));
    acknowledge("owes", "doc-1");
    await settle();
    await purge(2, 2);

    now += RETENTION;
    expect(await manager.removeUnusedRemotes()).toEqual([]);

    acknowledge("owes");
    await settle();
    expect(await manager.removeUnusedRemotes()).toEqual(["owes"]);
  });

  it("keeps one that refused a purge", async () => {
    await write(1);
    await add("refused");
    await vi.waitFor(() => expect(queued("refused")).toEqual(["doc-1"]));
    acknowledge("refused");
    await settle();
    await db
      .insertInto("sync_purge_refusals")
      .values({
        remote_name: "refused",
        document_id: "doc-1",
        branch: "main",
        refused_at_utc_ms: START,
      })
      .execute();
    now += RETENTION;
    expect(await manager.removeUnusedRemotes()).toEqual([]);
  });

  it("keeps all at a retention of 0", async () => {
    await write(1);
    await add("gone");
    now += RETENTION * 10;
    await restart({ unusedRemoteRetentionMs: 0 });
    expect(await manager.removeUnusedRemotes()).toEqual([]);
    expect(names()).toEqual(["gone"]);
  });
});
