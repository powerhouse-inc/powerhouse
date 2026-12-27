/**
 * Before 6.3.13 a push refused for an expired token, or for being signed out,
 * was dead-lettered and its document quarantined for good. After startup() such a
 * document goes out again from the first refused operation on, and the row goes
 * once the remote has it.
 */
import type { OperationWithContext } from "@powerhousedao/shared/document-model";
import { deriveOperationId } from "@powerhousedao/shared/document-model";
import { ConsoleLogger } from "document-model";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { KyselyOperationIndex } from "../../../src/cache/kysely-operation-index.js";
import { DriveCollectionId } from "../../../src/cache/operation-index-types.js";
import { DEFAULT_DRIVE_CONTAINER_TYPES } from "../../../src/core/drive-container-types.js";
import type { IReactor } from "../../../src/core/types.js";
import { EventBus } from "../../../src/events/event-bus.js";
import type { IQueue } from "../../../src/queue/interfaces.js";
import type {
  DeadLetterRecord,
  ISyncCursorStorage,
} from "../../../src/storage/interfaces.js";
import { KyselySyncHoldStorage } from "../../../src/storage/kysely/sync-hold-storage.js";
import { GqlRequestChannel } from "../../../src/sync/channels/gql-req-channel.js";
import { IntervalPollTimer } from "../../../src/sync/channels/interval-poll-timer.js";
import type { IChannelFactory } from "../../../src/sync/interfaces.js";
import { SyncManager } from "../../../src/sync/sync-manager.js";
import { ChannelErrorSource } from "../../../src/sync/types.js";
import { settledAtHead } from "../../catch-up/helpers.js";
import {
  createMockLogger,
  testSyncStorageBackends,
  type TestSyncStorage,
} from "../../factories.js";

const COLLECTION = DriveCollectionId.forDrive("drive-1");
const FILTER = { documentId: [], scope: [], branch: "main" };
const REMOTE = "remote-1";
const DOC = "doc-1";

const EXPIRED = "GraphQL request failed: 401 Unauthorized";
const FORBIDDEN =
  'GraphQL errors: [{"message":"Forbidden: insufficient permissions to write to this document"}]';

/** The switchboard: what it was sent, and how it answers a push. */
class Switchboard {
  pushAnswer: "ok" | "unauthorized" | "forbidden" = "ok";
  readonly taken: string[] = [];
  readonly pushSizes: number[] = [];
  pushes = 0;
  /** Runs as a push is taken, before it is answered. */
  onPush: () => Promise<void> = () => Promise.resolve();

  readonly fetch = async (_url: string, init: RequestInit) => {
    const { query, variables } = JSON.parse(String(init.body)) as {
      query: string;
      variables: { envelopes?: { operations: OperationWithContext[] }[] };
    };
    if (query.includes("mutation TouchChannel")) {
      return this.answer({ touchChannel: { success: true, ackOrdinal: 0 } });
    }
    if (!query.includes("mutation PushSyncEnvelopes")) {
      return this.answer({
        pollSyncEnvelopes: {
          envelopes: [],
          ackOrdinal: this.taken.length > 0 ? 1_000_000 : 0,
          deadLetters: [],
          hasMore: false,
        },
      });
    }
    this.pushes++;
    if (this.pushAnswer === "unauthorized") {
      return Promise.resolve({
        ok: false,
        status: 401,
        statusText: "Unauthorized",
      });
    }
    if (this.pushAnswer === "forbidden") {
      return Promise.resolve({
        ok: true,
        json: () =>
          Promise.resolve({
            errors: [
              {
                message:
                  "Forbidden: insufficient permissions to write to this document",
              },
            ],
          }),
      });
    }
    const operations = (variables.envelopes ?? []).flatMap(
      (envelope) => envelope.operations,
    );
    this.pushSizes.push(operations.length);
    this.taken.push(...operations.map(({ operation }) => operation.action.id));
    await this.onPush();
    return this.answer({ pushSyncEnvelopes: true });
  };

  private answer(data: unknown) {
    return Promise.resolve({ ok: true, json: () => Promise.resolve({ data }) });
  }
}

describe.each(testSyncStorageBackends)(
  "pushes given up for an auth refusal, at startup ($name)",
  ({ create }) => {
    let storage: TestSyncStorage;
    let switchboard: Switchboard;
    const managers: SyncManager[] = [];

    async function start(): Promise<SyncManager> {
      const index = new KyselyOperationIndex(storage.db);
      const queue = {
        totalSize: () => Promise.resolve(0),
      } as unknown as IQueue;
      const factory = {
        instance: (
          remoteId: string,
          remoteName: string,
          _config: unknown,
          cursorStorage: ISyncCursorStorage,
        ) =>
          new GqlRequestChannel(
            createMockLogger(),
            remoteId,
            remoteName,
            cursorStorage,
            {
              url: "http://switchboard/graphql",
              fetchFn: switchboard.fetch as unknown as typeof fetch,
              jwtHandler: () => Promise.resolve("token"),
              collectionId: COLLECTION,
              filter: FILTER,
              retryBaseDelayMs: 10,
              retryMaxDelayMs: 20,
            },
            index,
            new IntervalPollTimer(queue, { intervalMs: 10 }),
          ),
      } as unknown as IChannelFactory;
      const manager = new SyncManager(
        createMockLogger(),
        storage.syncRemoteStorage,
        storage.syncCursorStorage,
        storage.syncDeadLetterStorage,
        factory,
        index,
        {
          load: vi.fn(),
          getJobStatus: vi.fn(),
          loadBatch: vi.fn().mockResolvedValue({ jobs: {} }),
        } as unknown as IReactor,
        new EventBus(),
        DEFAULT_DRIVE_CONTAINER_TYPES,
        settledAtHead(),
        {},
        undefined,
        new KyselySyncHoldStorage(storage.db),
      );
      managers.push(manager);
      await manager.startup();
      return manager;
    }

    async function stop(): Promise<void> {
      for (const manager of managers.splice(0)) {
        await manager.shutdown().completed;
      }
    }

    const entry = (documentId: string, index: number) => {
      const id = `${documentId}-action-${index}`;
      const scope = index === 0 ? "document" : "global";
      const at = new Date(Date.UTC(2026, 11, 1) + index * 1000).toISOString();
      return {
        id: deriveOperationId(documentId, scope, "main", id),
        index: index === 0 ? 0 : index - 1,
        skip: 0,
        hash: `h${index}`,
        timestampUtcMs: at,
        action: {
          id,
          type: index === 0 ? "CREATE_DOCUMENT" : "EDIT",
          scope,
          timestampUtcMs: at,
          input:
            index === 0 ? { documentId, model: "test/doc" } : { value: index },
        },
        documentId,
        documentType: "test/doc",
        branch: "main",
        scope,
        sourceRemote: "",
      };
    };

    const upTo = (count: number) => Array.from({ length: count }, (_, i) => i);

    /** A document's operations: its creation, at 0, and edits. */
    async function indexDocument(
      documentId: string,
      indexes: number[] = upTo(4),
    ): Promise<void> {
      const index = new KyselyOperationIndex(storage.db);
      const txn = index.start();
      txn.write(indexes.map((i) => entry(documentId, i)));
      txn.createCollection(COLLECTION.key);
      txn.addToCollection(COLLECTION.key, documentId);
      await index.commit(txn);
    }

    /** The row an older version left: it gave up on the second edit. */
    async function givenUp(
      id: string,
      overrides: Partial<DeadLetterRecord> = {},
    ): Promise<void> {
      const documentId = overrides.documentId ?? DOC;
      const {
        id: opId,
        index,
        skip,
        hash,
        timestampUtcMs,
        action,
      } = entry(documentId, 2);
      const indexed = await new KyselyOperationIndex(storage.db).get(
        documentId,
        undefined,
        { cursor: "0", limit: 1000 },
      );
      const ordinal = indexed.results.find((row) => row.id === opId)!.ordinal;
      await storage.syncDeadLetterStorage.add({
        id,
        jobId: `job-${id}`,
        jobDependencies: [],
        remoteName: REMOTE,
        documentId,
        scopes: ["global"],
        branch: "main",
        operations: [
          {
            operation: { id: opId, index, skip, hash, timestampUtcMs, action },
            context: {
              documentId,
              documentType: "test/doc",
              scope: "global",
              branch: "main",
              ordinal,
            },
          },
        ] as unknown as OperationWithContext[],
        errorSource: ChannelErrorSource.Outbox,
        errorMessage: EXPIRED,
        errorType: "UNCLASSIFIED",
        ...overrides,
      });
    }

    const rows = async () =>
      (await storage.syncDeadLetterStorage.list(REMOTE)).results;

    /** The refused edit and the one made after it, not what came before. */
    const refusedOn = (documentId: string) =>
      [2, 3].map((i) => `${documentId}-action-${i}`);

    /** Each part waits in the outbox buffer, for up to half a second. */
    const untilRepaired = () =>
      vi.waitFor(async () => expect(await rows()).toEqual([]), 20_000);

    /** Several polls, for what must not happen. */
    const settle = () => new Promise((resolve) => setTimeout(resolve, 800));

    beforeEach(async () => {
      storage = await create();
      switchboard = new Switchboard();
      await storage.syncRemoteStorage.upsert({
        id: "channel-1",
        name: REMOTE,
        collectionId: COLLECTION,
        channelConfig: { type: "gql", parameters: {} },
        filter: FILTER,
        options: { sinceTimestampUtcMs: "0" },
        status: {
          push: { state: "idle", failureCount: 0 },
          pull: { state: "idle", failureCount: 0 },
        },
      });
      await indexDocument(DOC);
    });

    afterEach(async () => {
      await stop();
      await storage.cleanup();
    });

    it("sends the refused operation and what followed, and drops the row once the remote has it", async () => {
      await givenUp("dl-1");
      const manager = await start();

      await untilRepaired();

      expect(switchboard.taken).toEqual(refusedOn(DOC));
      expect(manager.getByName(REMOTE).channel.deadLetter.items).toEqual([]);
    });

    it("sends a long history a part at a time, in order", async () => {
      await indexDocument("long", upTo(1203));
      await givenUp("dl-1", { documentId: "long" });
      await start();

      await untilRepaired();

      expect(switchboard.pushSizes).toEqual([500, 500, 201]);
      expect(switchboard.taken).toEqual(
        upTo(1203)
          .slice(2)
          .map((i) => `long-action-${i}`),
      );
    });

    it("sends an edit made meanwhile too", async () => {
      await givenUp("dl-1");
      let edited = false;
      switchboard.onPush = async () => {
        if (edited) return;
        edited = true;
        await indexDocument(DOC, [4]);
      };
      await start();

      await untilRepaired();

      expect(switchboard.taken).toEqual([...refusedOn(DOC), `${DOC}-action-4`]);
    });

    it("sends the whole document when the refused operation is not where the row says", async () => {
      await givenUp("dl-1");
      const [row] = await rows();
      await storage.syncDeadLetterStorage.remove("dl-1");
      row.operations[0].context.ordinal += 1;
      await storage.syncDeadLetterStorage.add(row);
      await start();

      await untilRepaired();

      expect(switchboard.taken).toEqual(
        upTo(4).map((i) => `${DOC}-action-${i}`),
      );
    });

    it("does so once", async () => {
      await givenUp("dl-1");
      await start();
      await untilRepaired();
      await stop();
      const { pushes } = switchboard;

      await start();
      await settle();

      expect(switchboard.pushes).toBe(pushes);
    });

    it("keeps the row until the remote took it, and tries again at the next start", async () => {
      await givenUp("dl-1");
      switchboard.pushAnswer = "unauthorized";
      await start();
      await vi.waitFor(() => expect(switchboard.pushes).toBeGreaterThan(1));
      await stop();
      expect((await rows()).map((row) => row.id)).toEqual(["dl-1"]);

      switchboard.pushAnswer = "ok";
      await start();
      await untilRepaired();
      expect(switchboard.taken).toEqual(refusedOn(DOC));
    });

    it("sends one refused as Forbidden, which may only have been signed out", async () => {
      await givenUp("dl-1", { errorMessage: FORBIDDEN });
      await start();
      await untilRepaired();
      expect(switchboard.taken).toEqual(refusedOn(DOC));
    });

    it("gives up for good when a signed-in caller is refused again", async () => {
      await givenUp("dl-1", { errorMessage: FORBIDDEN });
      switchboard.pushAnswer = "forbidden";
      await start();
      await vi.waitFor(async () => {
        const kept = await rows();
        expect(kept.length).toBeGreaterThan(0);
        expect(kept.map((row) => row.id)).not.toContain("dl-1");
        expect(kept.map((row) => row.errorType)).toEqual(
          kept.map(() => "WRITE_REFUSED"),
        );
      });
      await stop();
      const { pushes } = switchboard;

      await start();
      await settle();

      expect(switchboard.pushes).toBe(pushes);
    });

    it("handles several rows and documents", async () => {
      await indexDocument("doc-2");
      await givenUp("dl-1");
      await givenUp("dl-2");
      await givenUp("dl-3", { documentId: "doc-2" });
      await start();

      await untilRepaired();

      expect([...switchboard.taken].sort()).toEqual(
        [...refusedOn(DOC), ...refusedOn("doc-2")].sort(),
      );
    });

    it.each<[string, Partial<DeadLetterRecord>]>([
      [
        "a push that failed for another reason",
        { errorMessage: 'GraphQL errors: [{"message":"Validation failed"}]' },
      ],
      [
        "an operation that failed here",
        { errorSource: ChannelErrorSource.Inbox },
      ],
      [
        "a failure the remote reported, which carries no operations",
        { operations: [] },
      ],
      [
        "a write refused for good",
        { errorMessage: FORBIDDEN, errorType: "WRITE_REFUSED" },
      ],
    ])("leaves %s alone", async (_name, overrides) => {
      await givenUp("dl-1", overrides);
      await start();
      await settle();

      expect(switchboard.pushes).toBe(0);
      expect((await rows()).map((row) => row.id)).toEqual(["dl-1"]);
    });

    it("leaves a document that another failure quarantines", async () => {
      await givenUp("dl-1");
      await givenUp("dl-2", { errorSource: ChannelErrorSource.Inbox });
      await start();
      await settle();

      expect(switchboard.pushes).toBe(0);
      expect((await rows()).map((row) => row.id).sort()).toEqual([
        "dl-1",
        "dl-2",
      ]);
    });
  },
);
