import { cursorProtectedLoadMeta } from "../../../src/shared/types.js";
import { settledAtHead } from "../../catch-up/helpers.js";
import type { OperationWithContext } from "@powerhousedao/shared/document-model";
import { ConsoleLogger } from "document-model";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { IOperationIndex } from "../../../src/cache/operation-index-types.js";
import { DriveCollectionId } from "../../../src/cache/operation-index-types.js";
import { DEFAULT_DRIVE_CONTAINER_TYPES } from "../../../src/core/drive-container-types.js";
import type { IReactor } from "../../../src/core/types.js";
import type { IEventBus } from "../../../src/events/interfaces.js";
import { ReactorEventTypes } from "../../../src/events/types.js";
import { JobStatus } from "../../../src/shared/types.js";
import type {
  DeadLetterRecord,
  ISyncCursorStorage,
  ISyncDeadLetterStorage,
  ISyncRemoteStorage,
} from "../../../src/storage/interfaces.js";
import { GraphQLRequestError } from "../../../src/sync/errors.js";
import type {
  IChannel,
  IChannelFactory,
} from "../../../src/sync/interfaces.js";
import { SyncManager } from "../../../src/sync/sync-manager.js";
import { SyncOperation } from "../../../src/sync/sync-operation.js";
import {
  ChannelErrorSource,
  RemotePersistence,
  SyncOperationStatus,
  type ChannelConfig,
  type RemoteRecord,
} from "../../../src/sync/types.js";
import {
  quarantinesDocument,
  syncOperationErrorType,
} from "../../../src/sync/utils.js";

/** A stored remote record with every field the rehydration path reads. */
function storedRemote(name: string): RemoteRecord {
  return {
    id: `ch-${name}`,
    name,
    collectionId: DriveCollectionId.forDrive("col1"),
    channelConfig: { type: "internal", parameters: {} },
    filter: { documentId: [], scope: [], branch: "main" },
    options: { sinceTimestampUtcMs: "0" },
    status: {
      push: { state: "idle", failureCount: 0 },
      pull: { state: "idle", failureCount: 0 },
    },
  };
}

describe("SyncManager - Unit Tests", () => {
  // A silent peer lacks document-purge, so gating reads creation versions.
  function backfillReads(): unknown[][] {
    const get = mockOperationIndex.get as unknown as {
      mock: { calls: unknown[][] };
    };
    return get.mock.calls.filter(
      ([, view, paging]) =>
        JSON.stringify(view) !==
          JSON.stringify({ branch: "main", scopes: ["document"] }) ||
        JSON.stringify(paging) !== JSON.stringify({ cursor: "0", limit: 10 }),
    );
  }

  let syncManager: SyncManager;
  let mockRemoteStorage: ISyncRemoteStorage;
  let mockCursorStorage: ISyncCursorStorage;
  let mockDeadLetterStorage: ISyncDeadLetterStorage;
  let mockChannelFactory: IChannelFactory;
  let mockOperationIndex: IOperationIndex;
  let mockReactor: IReactor;
  let mockEventBus: IEventBus;
  let mockChannel: IChannel;
  let eventSubscribers: Map<
    number,
    Array<(type: number, data: any) => void | Promise<void>>
  >;

  function createMockMailbox() {
    let _latestOrdinal = 0;
    let _ackOrdinal = 0;
    const _items: SyncOperation[] = [];

    return {
      get items() {
        return _items;
      },
      get latestOrdinal() {
        return _latestOrdinal;
      },
      get ackOrdinal() {
        return _ackOrdinal;
      },
      init: vi.fn((ordinal: number) => {
        _ackOrdinal = _latestOrdinal = ordinal;
      }),
      add: vi.fn((...items: SyncOperation[]) => {
        for (const item of items) {
          _items.push(item);
          for (const op of item.operations) {
            _latestOrdinal = Math.max(_latestOrdinal, op.context.ordinal);
          }
        }
      }),
      advanceOrdinal: vi.fn((ordinal: number) => {
        _latestOrdinal = Math.max(_latestOrdinal, ordinal);
      }),
      remove: vi.fn(),
      get: vi.fn(),
      onAdded: vi.fn(),
      onRemoved: vi.fn(),
      pause: vi.fn(),
      resume: vi.fn(),
      isPaused: vi.fn().mockReturnValue(false),
      flush: vi.fn(),
    };
  }

  function createTestChannel() {
    return {
      inbox: createMockMailbox(),
      outbox: createMockMailbox(),
      deadLetter: createMockMailbox(),
      init: vi.fn().mockResolvedValue(undefined),
      shutdown: vi.fn(),
      getConnectionState: vi.fn().mockReturnValue({
        state: "connected",
        failureCount: 0,
        lastSuccessUtcMs: 0,
        lastFailureUtcMs: 0,
        pushBlocked: false,
        pushFailureCount: 0,
        receivingPages: false,
      }),
      onConnectionStateChange: vi.fn().mockReturnValue(() => {}),
      setLocalManifest: vi.fn(),
      onPeerManifest: vi.fn().mockReturnValue(() => {}),
      triggerPull: vi.fn(),
    };
  }

  function createFindResult(
    entries: Array<{
      id: string;
      documentId: string;
      scope: string;
      branch: string;
      ordinal: number;
      action?: any;
    }>,
    nextPage?: () => Promise<ReturnType<typeof createFindResult>>,
  ) {
    return {
      results: entries.map((e) => ({
        id: e.id,
        index: 0,
        skip: 0,
        hash: `hash-${e.id}`,
        timestampUtcMs: String(e.ordinal * 1000),
        action: e.action ?? {
          id: `action-${e.id}`,
          type: "CREATE",
          scope: e.scope,
          timestampUtcMs: String(e.ordinal * 1000),
          input: {},
        },
        documentId: e.documentId,
        documentType: "test",
        scope: e.scope,
        branch: e.branch,
        sourceRemote: "",
        ordinal: e.ordinal,
      })),
      options: { cursor: "0", limit: 500 },
      next: nextPage,
    };
  }

  function getTotalSubscriberCount(): number {
    let count = 0;
    for (const subs of eventSubscribers.values()) {
      count += subs.length;
    }
    return count;
  }

  beforeEach(() => {
    eventSubscribers = new Map();

    const inbox = createMockMailbox();
    const outbox = createMockMailbox();
    const deadLetter = createMockMailbox();

    mockChannel = {
      inbox,
      outbox,
      deadLetter,
      init: vi.fn().mockResolvedValue(undefined),
      shutdown: vi.fn(),
      getConnectionState: vi.fn().mockReturnValue({
        state: "connected",
        failureCount: 0,
        lastSuccessUtcMs: 0,
        lastFailureUtcMs: 0,
        pushBlocked: false,
        pushFailureCount: 0,
        receivingPages: false,
      }),
      onConnectionStateChange: vi.fn().mockReturnValue(() => {}),
      setLocalManifest: vi.fn(),
      onPeerManifest: vi.fn().mockReturnValue(() => {}),
      triggerPull: vi.fn(),
    } as any;

    mockRemoteStorage = {
      list: vi.fn().mockResolvedValue([]),
      get: vi.fn().mockResolvedValue(null),
      upsert: vi.fn().mockResolvedValue(undefined),
      remove: vi.fn().mockResolvedValue(undefined),
    };

    mockCursorStorage = {
      list: vi.fn().mockResolvedValue([]),
      get: vi.fn().mockResolvedValue({
        remoteName: "",
        cursorType: "outbox",
        cursorOrdinal: 0,
      }),
      upsert: vi.fn().mockResolvedValue(undefined),
      remove: vi.fn().mockResolvedValue(undefined),
    };

    mockDeadLetterStorage = {
      list: vi.fn().mockResolvedValue({
        results: [],
        options: { cursor: "0", limit: 100 },
      }),
      add: vi.fn().mockResolvedValue(undefined),
      remove: vi.fn().mockResolvedValue(undefined),
      removeByRemote: vi.fn().mockResolvedValue(undefined),
      listQuarantinedDocumentIds: vi.fn().mockResolvedValue([]),
    };

    mockChannelFactory = {
      instance: vi.fn().mockReturnValue(mockChannel),
    };

    mockOperationIndex = {
      start: vi.fn(),
      commit: vi.fn().mockResolvedValue([]),
      find: vi.fn().mockResolvedValue({
        results: [],
        options: { cursor: "0", limit: 500 },
      }),
      get: vi.fn().mockResolvedValue({
        results: [],
        options: { cursor: "0", limit: 100 },
      }),
      getSinceOrdinal: vi.fn().mockResolvedValue({
        results: [],
        options: { cursor: "0", limit: 100 },
        nextCursor: undefined,
      }),
      getLatestTimestampForCollection: vi.fn().mockResolvedValue(null),
      getCollectionsForDocuments: vi.fn().mockResolvedValue({}),
      getGroupReferencers: vi.fn().mockResolvedValue([]),
      getOrdinalsByOpIds: vi.fn().mockResolvedValue(new Map()),
      getCollectionsInRange: vi.fn().mockResolvedValue([]),
      getOrdinalsInRange: vi.fn().mockResolvedValue([]),
      getByOrdinals: vi.fn().mockResolvedValue([]),
      getStreamAfter: vi.fn().mockResolvedValue([]),
    };

    mockReactor = {
      load: vi
        .fn()
        .mockResolvedValue({ id: "default-job-id", status: "READ_READY" }),
      getJobStatus: vi.fn().mockResolvedValue({ id: "", status: "READ_READY" }),
      loadBatch: vi.fn().mockResolvedValue({ jobs: {} }),
    } as any;

    mockEventBus = {
      subscribe: vi.fn(
        (
          type: number,
          callback: (type: number, data: any) => void | Promise<void>,
        ) => {
          if (!eventSubscribers.has(type)) {
            eventSubscribers.set(type, []);
          }
          eventSubscribers.get(type)!.push(callback);
          return () => {
            const subs = eventSubscribers.get(type);
            if (subs) {
              const idx = subs.indexOf(callback);
              if (idx !== -1) {
                subs.splice(idx, 1);
              }
            }
          };
        },
      ),
      emit: vi.fn(async (type: number, data: any) => {
        const subs = eventSubscribers.get(type);
        if (subs) {
          for (const sub of [...subs]) {
            await sub(type, data);
          }
        }
      }),
    };

    syncManager = new SyncManager(
      new ConsoleLogger(["SyncManager"]),
      mockRemoteStorage,
      mockCursorStorage,
      mockDeadLetterStorage,
      mockChannelFactory,
      mockOperationIndex,
      mockReactor,
      mockEventBus,
      DEFAULT_DRIVE_CONTAINER_TYPES,
      settledAtHead(),
    );
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  const emitWriteReady = async (data: any): Promise<void> => {
    await mockEventBus.emit(ReactorEventTypes.JOB_WRITE_READY, data);
    await new Promise((resolve) => setTimeout(resolve, 10));
  };

  const emitJobFailed = async (data: any): Promise<void> => {
    await mockEventBus.emit(ReactorEventTypes.JOB_FAILED, data);
    await new Promise((resolve) => setTimeout(resolve, 10));
  };

  describe("startup", () => {
    it("should load remotes from storage and recreate channels", async () => {
      const remoteRecords: RemoteRecord[] = [
        {
          id: "channel1",
          name: "remote1",
          collectionId: DriveCollectionId.forDrive("collection1"),
          channelConfig: {
            type: "internal",
            parameters: {},
          },
          filter: { documentId: [], scope: [], branch: "main" },
          options: { sinceTimestampUtcMs: "0" },
          status: {
            push: { state: "idle", failureCount: 0 },
            pull: { state: "idle", failureCount: 0 },
          },
        },
      ];

      vi.mocked(mockRemoteStorage.list).mockResolvedValue(remoteRecords);

      await syncManager.startup();

      expect(mockRemoteStorage.list).toHaveBeenCalled();
      expect(mockChannelFactory.instance).toHaveBeenCalledWith(
        remoteRecords[0].id,
        remoteRecords[0].name,
        remoteRecords[0].channelConfig,
        mockCursorStorage,
        remoteRecords[0].collectionId,
        remoteRecords[0].filter,
        mockOperationIndex,
        remoteRecords[0].options,
      );
      expect(mockEventBus.subscribe).toHaveBeenCalledWith(
        ReactorEventTypes.JOB_WRITE_READY,
        expect.any(Function),
      );
    });

    it("should wire up channel callbacks for each remote", async () => {
      const remoteRecords: RemoteRecord[] = [
        {
          id: "channel1",
          name: "remote1",
          collectionId: DriveCollectionId.forDrive("collection1"),
          channelConfig: {
            type: "internal",
            parameters: {},
          },
          filter: { documentId: [], scope: [], branch: "main" },
          options: { sinceTimestampUtcMs: "0" },
          status: {
            push: { state: "idle", failureCount: 0 },
            pull: { state: "idle", failureCount: 0 },
          },
        },
      ];

      vi.mocked(mockRemoteStorage.list).mockResolvedValue(remoteRecords);

      await syncManager.startup();

      expect(mockChannel.inbox.onAdded).toHaveBeenCalled();
      expect(mockChannel.outbox.onAdded).toHaveBeenCalled();
    });

    it("should throw error if already shutdown", async () => {
      syncManager.shutdown();

      await expect(syncManager.startup()).rejects.toThrow(
        "SyncManager is already shutdown and cannot be started",
      );
    });

    it("should boot the remaining remotes when one record's factory throws", async () => {
      const okChannel = createTestChannel();
      vi.mocked(mockChannelFactory.instance).mockImplementation(
        (_id, name): any => {
          if (name === "remote-broken") {
            throw new Error("no transport for peer 'gone'");
          }
          return okChannel;
        },
      );

      vi.mocked(mockRemoteStorage.list).mockResolvedValue([
        storedRemote("remote-broken"),
        storedRemote("remote-ok"),
      ]);

      await expect(syncManager.startup()).resolves.toBeUndefined();

      const remotes = syncManager.list();
      expect(remotes).toHaveLength(1);
      expect(remotes[0].meta.name).toBe("remote-ok");
      expect(() => syncManager.getByName("remote-broken")).toThrow(
        "Remote with name 'remote-broken' does not exist",
      );
    });

    it("should drop the record of a remote whose config the factory rejects", async () => {
      vi.mocked(mockChannelFactory.instance).mockImplementation((): any => {
        throw new Error("no channel factory for 'local' channels");
      });

      vi.mocked(mockRemoteStorage.list).mockResolvedValue([
        storedRemote("remote-broken"),
      ]);

      await syncManager.startup();

      expect(syncManager.list()).toHaveLength(0);
      expect(mockRemoteStorage.remove).toHaveBeenCalledWith("remote-broken");
    });

    it("should keep the record of a remote whose factory failed on credentials", async () => {
      vi.mocked(mockChannelFactory.instance).mockImplementation((): any => {
        throw new GraphQLRequestError("offline", "network");
      });

      vi.mocked(mockRemoteStorage.list).mockResolvedValue([
        storedRemote("remote-offline"),
      ]);

      await syncManager.startup();

      expect(syncManager.list()).toHaveLength(0);
      expect(mockRemoteStorage.remove).not.toHaveBeenCalled();
    });

    it("should not register remote when channel.init() fails", async () => {
      const failChannel = createTestChannel();
      failChannel.init.mockRejectedValue(new Error("init boom"));

      const okChannel = createTestChannel();

      vi.mocked(mockChannelFactory.instance)
        .mockReturnValueOnce(failChannel as any)
        .mockReturnValueOnce(okChannel as any);

      const remoteRecords: RemoteRecord[] = [
        {
          id: "ch-fail",
          name: "remote-fail",
          collectionId: DriveCollectionId.forDrive("col1"),
          channelConfig: { type: "internal", parameters: {} },
          filter: { documentId: [], scope: [], branch: "main" },
          options: { sinceTimestampUtcMs: "0" },
          status: {
            push: { state: "idle", failureCount: 0 },
            pull: { state: "idle", failureCount: 0 },
          },
        },
        {
          id: "ch-ok",
          name: "remote-ok",
          collectionId: DriveCollectionId.forDrive("col1"),
          channelConfig: { type: "internal", parameters: {} },
          filter: { documentId: [], scope: [], branch: "main" },
          options: { sinceTimestampUtcMs: "0" },
          status: {
            push: { state: "idle", failureCount: 0 },
            pull: { state: "idle", failureCount: 0 },
          },
        },
      ];

      vi.mocked(mockRemoteStorage.list).mockResolvedValue(remoteRecords);

      await syncManager.startup();

      const remotes = syncManager.list();
      expect(remotes).toHaveLength(1);
      expect(remotes[0].meta.name).toBe("remote-ok");

      expect(() => syncManager.getByName("remote-fail")).toThrow(
        "Remote with name 'remote-fail' does not exist",
      );
    });

    it("should release channel and tracker resources when startup init fails", async () => {
      const failChannel = createTestChannel();
      failChannel.init.mockRejectedValue(new Error("init boom"));
      const unsubscribe = vi.fn();
      failChannel.onConnectionStateChange.mockReturnValue(unsubscribe);
      vi.mocked(mockChannelFactory.instance).mockReturnValue(
        failChannel as any,
      );

      const untrackRemote = vi.spyOn(
        (syncManager as any).syncStatusTracker,
        "untrackRemote",
      );

      vi.mocked(mockRemoteStorage.list).mockResolvedValue([
        {
          id: "ch-fail",
          name: "remote-fail",
          collectionId: DriveCollectionId.forDrive("col1"),
          channelConfig: { type: "internal", parameters: {} },
          filter: { documentId: [], scope: [], branch: "main" },
          options: { sinceTimestampUtcMs: "0" },
          status: {
            push: { state: "idle", failureCount: 0 },
            pull: { state: "idle", failureCount: 0 },
          },
        },
      ] as RemoteRecord[]);

      await syncManager.startup();

      expect(failChannel.shutdown).toHaveBeenCalled();
      expect(untrackRemote).toHaveBeenCalledWith("remote-fail");
      expect(unsubscribe).toHaveBeenCalled();
      expect(syncManager.list()).toHaveLength(0);

      // startup never touches the remote's storage record
      expect(mockRemoteStorage.remove).not.toHaveBeenCalled();
    });

    it("should backfill outbox from ackOrdinal on startup", async () => {
      const startupChannel = createTestChannel();
      startupChannel.outbox.init(5);
      vi.mocked(mockChannelFactory.instance).mockReturnValue(
        startupChannel as any,
      );

      const remoteRecord: RemoteRecord = {
        id: "channel1",
        name: "remote1",
        collectionId: DriveCollectionId.forDrive("collection1"),
        channelConfig: { type: "internal", parameters: {} },
        filter: { documentId: [], scope: [], branch: "main" },
        options: { sinceTimestampUtcMs: "0" },
        status: {
          push: { state: "idle", failureCount: 0 },
          pull: { state: "idle", failureCount: 0 },
        },
      };

      vi.mocked(mockRemoteStorage.list).mockResolvedValue([remoteRecord]);
      vi.mocked(mockOperationIndex.find).mockResolvedValueOnce(
        createFindResult([
          {
            id: "op6",
            documentId: "doc1",
            scope: "global",
            branch: "main",
            ordinal: 6,
          },
        ]),
      );

      await syncManager.startup();

      // backfill runs asynchronously after startup returns
      await vi.waitFor(() => {
        expect(startupChannel.outbox.add).toHaveBeenCalled();
      });
      expect(mockOperationIndex.find).toHaveBeenCalledWith(
        "drive.main.collection1",
        5,
        { excludeSourceRemote: "remote1", throughOrdinal: 2_147_483_647 },
        undefined,
        expect.any(AbortSignal),
      );
    });

    it("should not block startup on backfill", async () => {
      const startupChannel = createTestChannel();
      startupChannel.outbox.init(5);
      vi.mocked(mockChannelFactory.instance).mockReturnValue(
        startupChannel as any,
      );

      let resolveFind!: (value: any) => void;
      const findPromise = new Promise((resolve) => {
        resolveFind = resolve;
      });
      vi.mocked(mockOperationIndex.find).mockReturnValue(findPromise as any);

      const remoteRecord: RemoteRecord = {
        id: "channel1",
        name: "remote1",
        collectionId: DriveCollectionId.forDrive("collection1"),
        channelConfig: { type: "internal", parameters: {} },
        filter: { documentId: [], scope: [], branch: "main" },
        options: { sinceTimestampUtcMs: "0" },
        status: {
          push: { state: "idle", failureCount: 0 },
          pull: { state: "idle", failureCount: 0 },
        },
      };

      vi.mocked(mockRemoteStorage.list).mockResolvedValue([remoteRecord]);

      await syncManager.startup();

      expect(mockEventBus.subscribe).toHaveBeenCalledWith(
        ReactorEventTypes.JOB_WRITE_READY,
        expect.any(Function),
      );

      resolveFind(createFindResult([]));
      await new Promise((r) => setTimeout(r, 10));
    });
  });

  describe("shutdown", () => {
    it("should shutdown all channels and clear remotes", async () => {
      const remoteRecords: RemoteRecord[] = [
        {
          id: "channel1",
          name: "remote1",
          collectionId: DriveCollectionId.forDrive("collection1"),
          channelConfig: {
            type: "internal",
            parameters: {},
          },
          filter: { documentId: [], scope: [], branch: "main" },
          options: { sinceTimestampUtcMs: "0" },
          status: {
            push: { state: "idle", failureCount: 0 },
            pull: { state: "idle", failureCount: 0 },
          },
        },
      ];

      vi.mocked(mockRemoteStorage.list).mockResolvedValue(remoteRecords);
      await syncManager.startup();

      const status = syncManager.shutdown();

      expect(status.isShutdown).toBe(true);
      expect(mockChannel.shutdown).toHaveBeenCalled();
      expect(syncManager.list()).toHaveLength(0);
    });

    it("should unsubscribe from event bus", async () => {
      await syncManager.startup();

      expect(getTotalSubscriberCount()).toBe(7);

      syncManager.shutdown();

      expect(getTotalSubscriberCount()).toBe(0);
    });
  });

  describe("add", () => {
    it("should create a new remote and persist to storage", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      const remote = await syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
        { documentId: [], scope: [], branch: "main" },
        { sinceTimestampUtcMs: "0" },
      );

      expect(remote.meta.name).toBe("remote1");
      expect(remote.meta.collectionId.toString()).toBe(
        "drive.main.collection1",
      );
      expect(mockRemoteStorage.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "remote1",
          collectionId: DriveCollectionId.forDrive("collection1"),
          channelConfig,
        }),
      );
      expect(mockChannelFactory.instance).toHaveBeenCalledWith(
        expect.any(String),
        "remote1",
        channelConfig,
        mockCursorStorage,
        DriveCollectionId.forDrive("collection1"),
        { documentId: [], scope: [], branch: "main" },
        mockOperationIndex,
        { sinceTimestampUtcMs: "0" },
      );
    });

    it("should throw error if remote name already exists", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      await syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
      );

      await expect(
        syncManager.add(
          "remote1",
          DriveCollectionId.forDrive("collection2"),
          channelConfig,
        ),
      ).rejects.toThrow("Remote with name 'remote1' already exists");
    });

    /** Suspends the next record write until the returned release is called. */
    function suspendUpsert(): () => void {
      let release!: () => void;
      vi.mocked(mockRemoteStorage.upsert).mockReturnValueOnce(
        new Promise<void>((resolve) => {
          release = resolve;
        }),
      );
      return () => release();
    }

    it("claims the name before writing the record, so a concurrent add of it is refused", async () => {
      await syncManager.startup();
      const channelConfig: ChannelConfig = { type: "internal", parameters: {} };
      const releaseUpsert = suspendUpsert();

      const first = syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
      );
      const second = syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
      );

      await expect(second).rejects.toThrow(
        "Remote with name 'remote1' already exists",
      );
      releaseUpsert();
      await first;
      expect(syncManager.list()).toHaveLength(1);
      expect(mockRemoteStorage.upsert).toHaveBeenCalledTimes(1);
      expect(mockChannelFactory.instance).toHaveBeenCalledTimes(1);
    });

    it("refuses a remove while the record is being written, and the add completes", async () => {
      await syncManager.startup();
      const channelConfig: ChannelConfig = { type: "internal", parameters: {} };
      const releaseUpsert = suspendUpsert();

      const adding = syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
      );
      await vi.waitFor(() =>
        expect(mockRemoteStorage.upsert).toHaveBeenCalledTimes(1),
      );

      await expect(syncManager.remove("remote1")).rejects.toThrow(
        "Remote with name 'remote1' is being added",
      );
      expect(mockRemoteStorage.remove).not.toHaveBeenCalled();

      releaseUpsert();
      await adding;
      expect(syncManager.list().map((remote) => remote.meta.name)).toEqual([
        "remote1",
      ]);
      await syncManager.remove("remote1");
      expect(syncManager.list()).toHaveLength(0);
    });

    it("frees the name when the record cannot be written", async () => {
      await syncManager.startup();
      const channelConfig: ChannelConfig = { type: "internal", parameters: {} };
      vi.mocked(mockRemoteStorage.upsert).mockRejectedValueOnce(
        new Error("storage down"),
      );

      await expect(
        syncManager.add(
          "remote1",
          DriveCollectionId.forDrive("collection1"),
          channelConfig,
        ),
      ).rejects.toThrow("storage down");

      await syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
      );
      expect(syncManager.list()).toHaveLength(1);
    });

    it("should throw error if manager is shutdown", async () => {
      await syncManager.startup();
      syncManager.shutdown();

      await expect(
        syncManager.add("remote1", DriveCollectionId.forDrive("collection1"), {
          type: "internal",

          parameters: {},
        }),
      ).rejects.toThrow("SyncManager is shutdown and cannot add remotes");
    });

    it("should clean up on channel.init() failure for a non-credential reason", async () => {
      await syncManager.startup();

      const failChannel = createTestChannel();
      failChannel.init.mockRejectedValue(new Error("init failed"));
      vi.mocked(mockChannelFactory.instance).mockReturnValue(
        failChannel as any,
      );

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      await expect(
        syncManager.add(
          "remote-init-fail",
          DriveCollectionId.forDrive("col1"),
          channelConfig,
        ),
      ).rejects.toThrow("init failed");

      expect(syncManager.list()).toHaveLength(0);
      expect(mockRemoteStorage.remove).toHaveBeenCalledWith("remote-init-fail");
    });

    it("should drop the record when init fails with a permanent GraphQL category", async () => {
      await syncManager.startup();

      const failChannel = createTestChannel();
      failChannel.init.mockRejectedValue(
        new GraphQLRequestError(
          "GraphQL response carried no data",
          "missing-data",
        ),
      );
      vi.mocked(mockChannelFactory.instance).mockReturnValue(
        failChannel as any,
      );

      await expect(
        syncManager.add(
          "remote-missing-data",
          DriveCollectionId.forDrive("col1"),
          { type: "internal", parameters: {} },
        ),
      ).rejects.toThrow("GraphQL response carried no data");

      expect(mockRemoteStorage.remove).toHaveBeenCalledWith(
        "remote-missing-data",
      );
    });

    it("should keep the stored record when init is refused for credentials", async () => {
      await syncManager.startup();

      const authError = new GraphQLRequestError(
        "GraphQL request failed: 401 Unauthorized",
        "http",
        401,
      );
      const failChannel = createTestChannel();
      failChannel.init.mockRejectedValue(authError);
      vi.mocked(mockChannelFactory.instance).mockReturnValue(
        failChannel as any,
      );

      // the login modal keys off the rethrown error, so it must still reject
      await expect(
        syncManager.add("remote-auth", DriveCollectionId.forDrive("col1"), {
          type: "internal",
          parameters: {},
        }),
      ).rejects.toBe(authError);

      expect(mockRemoteStorage.upsert).toHaveBeenCalled();
      expect(mockRemoteStorage.remove).not.toHaveBeenCalled();

      // the remote must not stay registered, or a retry after sign-in would be
      // rejected as a duplicate
      expect(syncManager.list()).toHaveLength(0);
    });

    it("should keep the stored record when the remote is unreachable", async () => {
      await syncManager.startup();

      const networkError = new GraphQLRequestError("fetch failed", "network");
      const failChannel = createTestChannel();
      failChannel.init.mockRejectedValue(networkError);
      vi.mocked(mockChannelFactory.instance).mockReturnValue(
        failChannel as any,
      );

      await expect(
        syncManager.add("remote-offline", DriveCollectionId.forDrive("col1"), {
          type: "internal",
          parameters: {},
        }),
      ).rejects.toBe(networkError);

      expect(mockRemoteStorage.remove).not.toHaveBeenCalled();
      expect(syncManager.list()).toHaveLength(0);
    });

    it("should allow re-adding a remote whose init was refused for credentials", async () => {
      await syncManager.startup();

      const failChannel = createTestChannel();
      failChannel.init.mockRejectedValue(
        new GraphQLRequestError(
          "GraphQL request failed: 403 Forbidden",
          "http",
          403,
        ),
      );
      const okChannel = createTestChannel();
      vi.mocked(mockChannelFactory.instance)
        .mockReturnValueOnce(failChannel as any)
        .mockReturnValueOnce(okChannel as any);

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      await expect(
        syncManager.add(
          "remote-retry",
          DriveCollectionId.forDrive("col1"),
          channelConfig,
        ),
      ).rejects.toThrow("403 Forbidden");

      const remote = await syncManager.add(
        "remote-retry",
        DriveCollectionId.forDrive("col1"),
        channelConfig,
      );

      expect(remote.meta.name).toBe("remote-retry");
      expect(syncManager.list()).toHaveLength(1);
    });

    it("should release channel and tracker resources when add init fails", async () => {
      await syncManager.startup();

      const failChannel = createTestChannel();
      failChannel.init.mockRejectedValue(new Error("init failed"));
      const unsubscribe = vi.fn();
      failChannel.onConnectionStateChange.mockReturnValue(unsubscribe);
      vi.mocked(mockChannelFactory.instance).mockReturnValue(
        failChannel as any,
      );

      const untrackRemote = vi.spyOn(
        (syncManager as any).syncStatusTracker,
        "untrackRemote",
      );

      await expect(
        syncManager.add("remote-leak", DriveCollectionId.forDrive("col1"), {
          type: "internal",
          parameters: {},
        }),
      ).rejects.toThrow("init failed");

      expect(failChannel.shutdown).toHaveBeenCalled();
      expect(untrackRemote).toHaveBeenCalledWith("remote-leak");
      expect(unsubscribe).toHaveBeenCalled();
      expect(syncManager.list()).toHaveLength(0);
    });

    it("should use default filter and options if not provided", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      const remote = await syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
      );

      expect(remote.meta.filter).toEqual({
        documentId: [],
        scope: [],
        branch: "",
      });
      expect(remote.meta.options).toEqual({ sinceTimestampUtcMs: "0" });
    });
  });

  describe("remove", () => {
    it("should shutdown channel and remove from storage", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      await syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
      );

      await syncManager.remove("remote1");

      expect(mockChannel.shutdown).toHaveBeenCalled();
      expect(mockRemoteStorage.remove).toHaveBeenCalledWith("remote1");
      expect(mockCursorStorage.remove).toHaveBeenCalledWith("remote1");
      expect(syncManager.list()).toHaveLength(0);
    });

    it("should throw error if remote does not exist", async () => {
      await syncManager.startup();

      await expect(syncManager.remove("nonexistent")).rejects.toThrow(
        "Remote with name 'nonexistent' does not exist",
      );
    });

    it("holds the registry slot until the storage record is gone", async () => {
      await syncManager.startup();
      const channelConfig: ChannelConfig = { type: "internal", parameters: {} };
      await syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
      );

      // Suspend the storage delete mid-remove and check that the name is still
      // taken. Releasing the slot any earlier would let a concurrent add write
      // a record that this pending delete then destroys.
      let releaseStorageRemove!: () => void;
      vi.mocked(mockRemoteStorage.remove).mockReturnValueOnce(
        new Promise<void>((resolve) => {
          releaseStorageRemove = resolve;
        }),
      );

      const removal = syncManager.remove("remote1");
      await vi.waitFor(() =>
        expect(mockRemoteStorage.remove).toHaveBeenCalledWith("remote1"),
      );

      await expect(
        syncManager.add(
          "remote1",
          DriveCollectionId.forDrive("collection1"),
          channelConfig,
        ),
      ).rejects.toThrow("Remote with name 'remote1' already exists");

      releaseStorageRemove();
      await removal;
      expect(syncManager.list()).toHaveLength(0);
    });

    it("holds the slot while it deletes an unconnected remote's rows", async () => {
      await syncManager.startup();
      const channelConfig: ChannelConfig = { type: "internal", parameters: {} };
      // First contact fails on the network: the record stays, no channel.
      vi.mocked(mockChannel.init).mockRejectedValueOnce(
        new GraphQLRequestError("fetch failed", "network"),
      );
      await expect(
        syncManager.add(
          "remote1",
          DriveCollectionId.forDrive("collection1"),
          channelConfig,
        ),
      ).rejects.toThrow("fetch failed");
      expect(syncManager.list()).toHaveLength(0);

      let releaseStorageRemove!: () => void;
      vi.mocked(mockRemoteStorage.remove).mockReturnValueOnce(
        new Promise<void>((resolve) => {
          releaseStorageRemove = resolve;
        }),
      );
      const removal = syncManager.remove("remote1");
      await vi.waitFor(() =>
        expect(mockRemoteStorage.remove).toHaveBeenCalledWith("remote1"),
      );

      await expect(
        syncManager.add(
          "remote1",
          DriveCollectionId.forDrive("collection1"),
          channelConfig,
        ),
      ).rejects.toThrow("Remote with name 'remote1' already exists");
      await expect(syncManager.remove("remote1")).rejects.toThrow(
        "Remote with name 'remote1' is being removed",
      );

      releaseStorageRemove();
      await removal;
      expect(mockCursorStorage.remove).toHaveBeenCalledWith("remote1");
      await expect(syncManager.remove("remote1")).rejects.toThrow(
        "Remote with name 'remote1' does not exist",
      );
      await syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
      );
      expect(syncManager.list()).toHaveLength(1);
    });

    it("releases the registry slot even if the storage delete throws", async () => {
      await syncManager.startup();
      const channelConfig: ChannelConfig = { type: "internal", parameters: {} };
      await syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
      );

      vi.mocked(mockRemoteStorage.remove).mockRejectedValueOnce(
        new Error("storage down"),
      );

      await expect(syncManager.remove("remote1")).rejects.toThrow(
        "storage down",
      );
      expect(syncManager.list()).toHaveLength(0);
    });

    it("should cancel in-flight backfill when removing a remote", async () => {
      await syncManager.startup();

      let resolveFind!: (value: any) => void;
      const findPromise = new Promise((resolve) => {
        resolveFind = resolve;
      });
      vi.mocked(mockOperationIndex.find).mockReturnValue(findPromise as any);

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      await syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
      );

      await syncManager.remove("remote1");

      resolveFind(
        createFindResult([
          {
            id: "op1",
            documentId: "doc1",
            scope: "global",
            branch: "main",
            ordinal: 1,
          },
        ]),
      );

      await new Promise((r) => setTimeout(r, 20));

      expect(mockChannel.outbox.add).not.toHaveBeenCalled();
    });
  });

  describe("get", () => {
    it("should return remote by name", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      await syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
      );

      const remote = syncManager.getByName("remote1");

      expect(remote.meta.name).toBe("remote1");
      expect(remote.meta.collectionId.toString()).toBe(
        "drive.main.collection1",
      );
    });

    it("should throw error if remote does not exist", async () => {
      await syncManager.startup();

      expect(() => syncManager.getByName("nonexistent")).toThrow(
        "Remote with name 'nonexistent' does not exist",
      );
    });
  });

  describe("triggerPull", () => {
    it("delegates to the named remote's channel", async () => {
      await syncManager.startup();

      await syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        {
          type: "internal",
          parameters: {},
        },
      );

      syncManager.triggerPull("remote1");

      expect(mockChannel.triggerPull).toHaveBeenCalledTimes(1);
    });

    it("throws when the remote does not exist", async () => {
      await syncManager.startup();

      expect(() => syncManager.triggerPull("nonexistent")).toThrow(
        "Remote with name 'nonexistent' does not exist",
      );
    });
  });

  describe("list", () => {
    it("should return all remotes", async () => {
      await syncManager.startup();

      const config1: ChannelConfig = {
        type: "internal",

        parameters: {},
      };

      const config2: ChannelConfig = {
        type: "internal",

        parameters: {},
      };

      await syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        config1,
      );
      await syncManager.add(
        "remote2",
        DriveCollectionId.forDrive("collection2"),
        config2,
      );

      const remotes = syncManager.list();

      expect(remotes).toHaveLength(2);
      expect(remotes[0].meta.name).toBe("remote1");
      expect(remotes[1].meta.name).toBe("remote2");
    });

    it("should return empty array when no remotes exist", async () => {
      await syncManager.startup();

      const remotes = syncManager.list();

      expect(remotes).toHaveLength(0);
    });
  });

  describe("operation routing", () => {
    it("should route operations to matching remotes on OPERATION_WRITTEN event", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      await syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
        {
          documentId: ["doc1"],
          scope: ["global"],
          branch: "main",
        },
      );

      vi.mocked(mockOperationIndex.find).mockResolvedValueOnce(
        createFindResult([
          {
            id: "op1",
            documentId: "doc1",
            scope: "global",
            branch: "main",
            ordinal: 1,
          },
        ]),
      );

      const operations: OperationWithContext[] = [
        {
          operation: {
            id: "op1",
            index: 0,
            skip: 0,
            hash: "hash1",
            timestampUtcMs: "2023-01-01T00:00:00.000Z",
            action: { type: "CREATE", scope: "global" } as any,
          },
          context: {
            documentId: "doc1",
            documentType: "test",
            scope: "global",
            branch: "main",
            ordinal: 1,
          },
        },
      ];

      await emitWriteReady({
        jobId: "auto-job-1",
        operations,
        collectionMemberships: { doc1: ["drive.main.collection1"] },
        jobMeta: { batchId: "auto-1", batchJobIds: ["auto-job-1"] },
      });

      expect(mockChannel.outbox.add).toHaveBeenCalled();
    });

    it("should query index for affected remotes and enqueue indexed operations", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      await syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
        {
          documentId: ["doc1", "doc2"],
          scope: ["global"],
          branch: "main",
        },
      );

      vi.mocked(mockOperationIndex.find).mockClear();
      vi.mocked(mockCursorStorage.get).mockClear();
      vi.mocked(mockCursorStorage.upsert).mockClear();
      vi.mocked(mockChannel.outbox.add).mockClear();

      vi.mocked(mockOperationIndex.find).mockResolvedValueOnce({
        results: [
          {
            id: "index-missed-op",
            index: 0,
            skip: 0,
            hash: "hash-index-missed",
            timestampUtcMs: "1000",
            action: {
              id: "action-index-missed",
              type: "CREATE",
              scope: "global",
              timestampUtcMs: "1000",
              input: {},
            },
            documentId: "doc1",
            documentType: "test",
            scope: "global",
            sourceRemote: "",
            branch: "main",
            ordinal: 1,
          },
          {
            id: "index-trigger-op",
            index: 1,
            skip: 0,
            hash: "hash-index-trigger",
            timestampUtcMs: "2000",
            action: {
              id: "action-index-trigger",
              type: "UPDATE",
              scope: "global",
              timestampUtcMs: "2000",
              input: {},
            },
            documentId: "doc2",
            documentType: "test",
            scope: "global",
            sourceRemote: "",
            branch: "main",
            ordinal: 2,
          },
        ],
        options: { cursor: "0", limit: 500 },
      });

      await emitWriteReady({
        jobId: "job-index-enqueue",
        operations: [
          {
            operation: {
              id: "payload-only-op",
              index: 0,
              skip: 0,
              hash: "hash-payload-only",
              timestampUtcMs: "2000",
              action: { type: "UPDATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc2",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 2,
            },
          },
        ],
        collectionMemberships: { doc2: ["drive.main.collection1"] },
        jobMeta: {
          batchId: "auto-job-index-enqueue",
          batchJobIds: ["job-index-enqueue"],
        },
      });

      expect(mockOperationIndex.find).toHaveBeenCalledWith(
        "drive.main.collection1",
        0,
        { excludeSourceRemote: "remote1", throughOrdinal: 2_147_483_647 },
        undefined,
        expect.any(AbortSignal),
      );

      const enqueuedOperationIds = vi
        .mocked(mockChannel.outbox.add)
        .mock.calls.flatMap((args) =>
          args.flatMap((syncOp) =>
            (syncOp as any).operations.map(
              (operation: OperationWithContext) => operation.operation.id,
            ),
          ),
        );

      expect(enqueuedOperationIds).toContain("index-missed-op");
      expect(enqueuedOperationIds).toContain("index-trigger-op");
      expect(enqueuedOperationIds).not.toContain("payload-only-op");
    });

    it("should anchor index query from max persisted cursor and outbox tail", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      await syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
        {
          documentId: ["doc1"],
          scope: ["global"],
          branch: "main",
        },
      );

      // Pre-populate outbox with a SyncOperation at ordinal 9
      const tailSyncOp = new SyncOperation(
        "tail-syncop",
        "tail-job",
        [],
        "remote1",
        "doc1",
        ["global"],
        "main",
        [
          {
            operation: {
              id: "tail-op",
              index: 0,
              skip: 0,
              hash: "tail-hash",
              timestampUtcMs: "9000",
              action: { type: "CREATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc1",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 9,
            },
          },
        ],
      );
      mockChannel.outbox.add(tailSyncOp);
      vi.mocked(mockChannel.outbox.add).mockClear();

      vi.mocked(mockOperationIndex.find).mockClear();

      vi.mocked(mockOperationIndex.find).mockResolvedValueOnce({
        results: [
          {
            id: "index-op-10",
            index: 0,
            skip: 0,
            hash: "hash-index-10",
            timestampUtcMs: "10000",
            action: {
              id: "action-index-10",
              type: "UPDATE",
              scope: "global",
              timestampUtcMs: "10000",
              input: {},
            },
            documentId: "doc1",
            documentType: "test",
            scope: "global",
            sourceRemote: "",
            branch: "main",
            ordinal: 10,
          },
        ],
        options: { cursor: "0", limit: 500 },
      });

      await emitWriteReady({
        jobId: "job-checkpoint-max",
        operations: [
          {
            operation: {
              id: "event-op-10",
              index: 0,
              skip: 0,
              hash: "hash-event-10",
              timestampUtcMs: "10000",
              action: { type: "UPDATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc1",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 10,
            },
          },
        ],
        collectionMemberships: { doc1: ["drive.main.collection1"] },
        jobMeta: {
          batchId: "auto-job-checkpoint-max",
          batchJobIds: ["job-checkpoint-max"],
        },
      });

      expect(mockOperationIndex.find).toHaveBeenCalledWith(
        "drive.main.collection1",
        9,
        { excludeSourceRemote: "remote1", throughOrdinal: 2_147_483_647 },
        undefined,
        expect.any(AbortSignal),
      );
    });

    it("should not route operations that do not match filter", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      await syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
        {
          documentId: ["doc1"],
          scope: ["global"],
          branch: "main",
        },
      );

      vi.mocked(mockOperationIndex.find).mockResolvedValueOnce(
        createFindResult([
          {
            id: "op-wrong-doc",
            documentId: "doc2",
            scope: "global",
            branch: "main",
            ordinal: 1,
          },
        ]),
      );

      const operations: OperationWithContext[] = [
        {
          operation: {
            id: "op-wrong-doc",
            index: 0,
            skip: 0,
            hash: "hash1",
            timestampUtcMs: "1000",
            action: { type: "CREATE", scope: "global" } as any,
          },
          context: {
            documentId: "doc2",
            documentType: "test",
            scope: "global",
            branch: "main",
            ordinal: 1,
          },
        },
      ];

      await emitWriteReady({
        jobId: "auto-job-1",
        operations,
        collectionMemberships: { doc2: ["drive.main.collection1"] },
        jobMeta: { batchId: "auto-1", batchJobIds: ["auto-job-1"] },
      });

      expect(mockOperationIndex.find).toHaveBeenCalled();
      expect(mockChannel.outbox.add).not.toHaveBeenCalled();
    });

    it("should not route operations when shutdown", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      await syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
      );

      syncManager.shutdown();

      const operations: OperationWithContext[] = [
        {
          operation: {
            id: "op1",
            index: 0,
            skip: 0,
            hash: "hash1",
            timestampUtcMs: "2023-01-01T00:00:00.000Z",
            action: { type: "CREATE", scope: "global" } as any,
          },
          context: {
            documentId: "doc1",
            documentType: "test",
            scope: "global",
            branch: "main",
            ordinal: 1,
          },
        },
      ];

      await emitWriteReady({
        jobId: "auto-job-1",
        operations,
        jobMeta: { batchId: "auto-1", batchJobIds: ["auto-job-1"] },
      });

      expect(mockChannel.outbox.add).not.toHaveBeenCalled();
    });

    it("should call find with excludeSourceRemote matching remote name", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      await syncManager.add(
        "my-remote",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
        { documentId: [], scope: [], branch: "main" },
        { sinceTimestampUtcMs: "0" },
      );

      vi.mocked(mockOperationIndex.find).mockClear();
      vi.mocked(mockOperationIndex.find).mockResolvedValueOnce(
        createFindResult([
          {
            id: "op1",
            documentId: "doc1",
            scope: "global",
            branch: "main",
            ordinal: 1,
          },
        ]),
      );

      await emitWriteReady({
        jobId: "job-exclude",
        operations: [
          {
            operation: {
              id: "op1",
              index: 0,
              skip: 0,
              hash: "hash1",
              timestampUtcMs: "1000",
              action: { type: "CREATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc1",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 1,
            },
          },
        ],
        collectionMemberships: { doc1: ["drive.main.collection1"] },
        jobMeta: {
          batchId: "auto-job-exclude",
          batchJobIds: ["job-exclude"],
        },
      });

      expect(mockOperationIndex.find).toHaveBeenCalledWith(
        "drive.main.collection1",
        0,
        { excludeSourceRemote: "my-remote", throughOrdinal: 2_147_483_647 },
        undefined,
        expect.any(AbortSignal),
      );
    });

    it("should ack inbox items matching batch jobIds via trimMailboxFromBatch", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      await syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
        {
          documentId: [],
          scope: [],
          branch: "main",
        },
      );

      const inboxSyncOp = new SyncOperation(
        "inbox-s1",
        "j1",
        [],
        "remote1",
        "doc1",
        ["global"],
        "main",
        [
          {
            operation: {
              id: "inbox-op1",
              index: 0,
              skip: 0,
              hash: "h-inbox",
              timestampUtcMs: "1000",
              action: { type: "CREATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc1",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 1,
            },
          },
        ],
      );
      mockChannel.inbox.add(inboxSyncOp);

      vi.mocked(mockOperationIndex.find).mockResolvedValueOnce(
        createFindResult([
          {
            id: "idx-op1",
            documentId: "doc1",
            scope: "global",
            branch: "main",
            ordinal: 1,
          },
        ]),
      );

      await emitWriteReady({
        jobId: "j1",
        operations: [
          {
            operation: {
              id: "idx-op1",
              index: 0,
              skip: 0,
              hash: "hash1",
              timestampUtcMs: "1000",
              action: { type: "CREATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc1",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 1,
            },
          },
        ],
        collectionMemberships: { doc1: ["drive.main.collection1"] },
        jobMeta: { batchId: "auto-1", batchJobIds: ["j1"] },
      });

      expect(inboxSyncOp.status).toBe(SyncOperationStatus.Applied);
      expect(mockChannel.inbox.remove).toHaveBeenCalledWith(inboxSyncOp);
    });

    it("should use outbox.latestOrdinal as anchor for index query", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      await syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
        { documentId: [], scope: [], branch: "main" },
        { sinceTimestampUtcMs: "0" },
      );

      // Pre-populate outbox to ordinal 5
      const preSyncOp = new SyncOperation(
        "pre-syncop",
        "pre-job",
        [],
        "remote1",
        "doc1",
        ["global"],
        "main",
        [
          {
            operation: {
              id: "pre-op",
              index: 0,
              skip: 0,
              hash: "pre-hash",
              timestampUtcMs: "5000",
              action: { type: "CREATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc1",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 5,
            },
          },
        ],
      );
      mockChannel.outbox.add(preSyncOp);

      vi.mocked(mockOperationIndex.find).mockClear();
      vi.mocked(mockChannel.outbox.add).mockClear();
      vi.mocked(mockOperationIndex.find).mockResolvedValueOnce(
        createFindResult([
          {
            id: "op6",
            documentId: "doc1",
            scope: "global",
            branch: "main",
            ordinal: 6,
          },
        ]),
      );

      await emitWriteReady({
        jobId: "job-anchor",
        operations: [
          {
            operation: {
              id: "op6",
              index: 0,
              skip: 0,
              hash: "hash6",
              timestampUtcMs: "6000",
              action: { type: "UPDATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc1",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 6,
            },
          },
        ],
        collectionMemberships: { doc1: ["drive.main.collection1"] },
        jobMeta: {
          batchId: "auto-job-anchor",
          batchJobIds: ["job-anchor"],
        },
      });

      expect(mockOperationIndex.find).toHaveBeenCalledWith(
        "drive.main.collection1",
        5,
        { excludeSourceRemote: "remote1", throughOrdinal: 2_147_483_647 },
        undefined,
        expect.any(AbortSignal),
      );
    });

    it("should fan out to multiple remotes sharing the same collection", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      const ch1 = createTestChannel();
      const ch2 = createTestChannel();
      vi.mocked(mockChannelFactory.instance)
        .mockReturnValueOnce(ch1 as any)
        .mockReturnValueOnce(ch2 as any);

      await syncManager.add(
        "remote-a",
        DriveCollectionId.forDrive("shared-col"),
        channelConfig,
        {
          documentId: [],
          scope: [],
          branch: "main",
        },
      );
      await syncManager.add(
        "remote-b",
        DriveCollectionId.forDrive("shared-col"),
        channelConfig,
        {
          documentId: [],
          scope: [],
          branch: "main",
        },
      );

      vi.mocked(mockOperationIndex.find).mockClear();
      vi.mocked(mockOperationIndex.find)
        .mockResolvedValueOnce(
          createFindResult([
            {
              id: "op1",
              documentId: "doc1",
              scope: "global",
              branch: "main",
              ordinal: 1,
            },
          ]),
        )
        .mockResolvedValueOnce(
          createFindResult([
            {
              id: "op1",
              documentId: "doc1",
              scope: "global",
              branch: "main",
              ordinal: 1,
            },
          ]),
        );

      await emitWriteReady({
        jobId: "j1",
        operations: [
          {
            operation: {
              id: "op1",
              index: 0,
              skip: 0,
              hash: "hash1",
              timestampUtcMs: "1000",
              action: { type: "CREATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc1",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 1,
            },
          },
        ],
        collectionMemberships: { doc1: ["drive.main.shared-col"] },
        jobMeta: { batchId: "auto-1", batchJobIds: ["j1"] },
      });

      expect(mockOperationIndex.find).toHaveBeenCalledTimes(2);
      expect(mockOperationIndex.find).toHaveBeenCalledWith(
        "drive.main.shared-col",
        0,
        { excludeSourceRemote: "remote-a", throughOrdinal: 2_147_483_647 },
        undefined,
        expect.any(AbortSignal),
      );
      expect(mockOperationIndex.find).toHaveBeenCalledWith(
        "drive.main.shared-col",
        0,
        { excludeSourceRemote: "remote-b", throughOrdinal: 2_147_483_647 },
        undefined,
        expect.any(AbortSignal),
      );
      expect(ch1.outbox.add).toHaveBeenCalled();
      expect(ch2.outbox.add).toHaveBeenCalled();
    });
  });

  describe("ADD_RELATIONSHIP membership derivation", () => {
    it("should derive collection membership from ADD_RELATIONSHIP and route ops", async () => {
      await syncManager.startup();

      const driveId = "drive-1";
      const targetDocId = "new-doc-1";
      const collectionId = DriveCollectionId.forDrive(driveId);

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      await syncManager.add(
        "remote1",
        collectionId,
        channelConfig,
        { documentId: [], scope: [], branch: "main" },
        { sinceTimestampUtcMs: "0" },
      );

      vi.mocked(mockOperationIndex.find).mockResolvedValueOnce(
        createFindResult([
          {
            id: "op-create",
            documentId: targetDocId,
            scope: "document",
            branch: "main",
            ordinal: 1,
          },
          {
            id: "op-add-rel",
            documentId: driveId,
            scope: "document",
            branch: "main",
            ordinal: 2,
          },
        ]),
      );

      const batchId = "batch-membership";
      const batchJobIds = ["j1", "j2"];

      // Event 1: CREATE_DOCUMENT for the target doc
      const event1Operations: OperationWithContext[] = [
        {
          operation: {
            id: "op-create",
            index: 0,
            skip: 0,
            hash: "hash-create",
            timestampUtcMs: "1000",
            action: {
              id: "action-create",
              type: "CREATE_DOCUMENT",
              scope: "document",
              timestampUtcMs: "1000",
              input: { protocolVersions: { "base-reducer": 2 } },
            } as any,
          },
          context: {
            documentId: targetDocId,
            documentType: "powerhouse/document-model",
            scope: "document",
            branch: "main",
            ordinal: 1,
          },
        },
      ];

      // Event 2: ADD_RELATIONSHIP on the drive (establishes membership)
      const event2Operations: OperationWithContext[] = [
        {
          operation: {
            id: "op-add-rel",
            index: 0,
            skip: 0,
            hash: "hash-rel",
            timestampUtcMs: "2000",
            action: {
              id: "action-add-rel",
              type: "ADD_RELATIONSHIP",
              scope: "document",
              timestampUtcMs: "2000",
              input: {
                sourceId: driveId,
                targetId: targetDocId,
                relationshipType: "child",
              },
            } as any,
          },
          context: {
            documentId: driveId,
            documentType: "powerhouse/document-drive",
            scope: "document",
            branch: "main",
            ordinal: 2,
          },
        },
      ];

      await emitWriteReady({
        jobId: "j1",
        operations: event1Operations,
        jobMeta: { batchId, batchJobIds },
        collectionMemberships: { [targetDocId]: [collectionId.key] },
      });

      await emitWriteReady({
        jobId: "j2",
        operations: event2Operations,
        jobMeta: { batchId, batchJobIds },
        collectionMemberships: { [driveId]: [collectionId.key] },
      });

      await new Promise((resolve) => setTimeout(resolve, 20));

      // No backfill should occur
      expect(backfillReads()).toEqual([]);

      // Both events should be routed (membership derived from ADD_RELATIONSHIP in pre-pass)
      expect(mockChannel.outbox.add).toHaveBeenCalled();
    });

    it("should not route operations to non-matching collections", async () => {
      await syncManager.startup();

      const driveId = "drive-3";
      const targetDocId = "new-doc-3";
      const collectionId = DriveCollectionId.forDrive(driveId);

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      await syncManager.add(
        "remote-other-collection",
        DriveCollectionId.forDrive("other-collection"),
        channelConfig,
        { documentId: [], scope: [], branch: "main" },
        { sinceTimestampUtcMs: "0" },
      );

      vi.mocked(mockChannel.outbox.add).mockClear();

      const addRelationshipOps: OperationWithContext[] = [
        {
          operation: {
            id: "op-add-rel",
            index: 0,
            skip: 0,
            hash: "hash-2",
            timestampUtcMs: "1704067201000",
            action: {
              id: "action-add-rel",
              type: "ADD_RELATIONSHIP",
              scope: "document",
              timestampUtcMs: "1704067201000",
              input: {
                sourceId: driveId,
                targetId: targetDocId,
                relationshipType: "child",
              },
            } as any,
          },
          context: {
            documentId: driveId,
            documentType: "powerhouse/document-drive",
            scope: "document",
            branch: "main",
            ordinal: 2,
          },
        },
      ];

      await emitWriteReady({
        jobId: "test-job",
        operations: addRelationshipOps,
        jobMeta: { batchId: "auto-test-job", batchJobIds: ["test-job"] },
        collectionMemberships: { [driveId]: [collectionId.key] },
      });

      await new Promise((resolve) => setTimeout(resolve, 10));

      const outboxCalls = vi.mocked(mockChannel.outbox.add).mock.calls;
      const retroactiveSyncCalls = outboxCalls.filter((call) => {
        return call.some((syncOp: any) => syncOp.documentId === targetDocId);
      });
      expect(retroactiveSyncCalls).toHaveLength(0);
    });
  });

  describe("serial event processing", () => {
    it("should process events serially, one at a time", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      await syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
        {
          documentId: ["doc1"],
          scope: ["global"],
          branch: "main",
        },
      );

      vi.mocked(mockOperationIndex.find).mockResolvedValueOnce(
        createFindResult([
          {
            id: "op1",
            documentId: "doc1",
            scope: "global",
            branch: "main",
            ordinal: 1,
          },
        ]),
      );
      vi.mocked(mockOperationIndex.find).mockResolvedValueOnce(
        createFindResult([
          {
            id: "op2",
            documentId: "doc1",
            scope: "global",
            branch: "main",
            ordinal: 2,
          },
        ]),
      );

      const event1Operations: OperationWithContext[] = [
        {
          operation: {
            id: "op1",
            index: 0,
            skip: 0,
            hash: "hash1",
            timestampUtcMs: "1000",
            action: { type: "CREATE", scope: "global" } as any,
          },
          context: {
            documentId: "doc1",
            documentType: "test",
            scope: "global",
            branch: "main",
            ordinal: 1,
          },
        },
      ];

      const event2Operations: OperationWithContext[] = [
        {
          operation: {
            id: "op2",
            index: 0,
            skip: 0,
            hash: "hash2",
            timestampUtcMs: "2000",
            action: { type: "UPDATE", scope: "global" } as any,
          },
          context: {
            documentId: "doc1",
            documentType: "test",
            scope: "global",
            branch: "main",
            ordinal: 2,
          },
        },
      ];

      // Emit both events quickly
      await emitWriteReady({
        jobId: "job1",
        operations: event1Operations,
        collectionMemberships: { doc1: ["drive.main.collection1"] },
        jobMeta: { batchId: "auto-job1", batchJobIds: ["job1"] },
      });
      await emitWriteReady({
        jobId: "job2",
        operations: event2Operations,
        collectionMemberships: { doc1: ["drive.main.collection1"] },
        jobMeta: { batchId: "auto-job2", batchJobIds: ["job2"] },
      });

      // Wait for processing
      await new Promise((resolve) => setTimeout(resolve, 20));

      // Both events should have been processed
      expect(mockChannel.outbox.add).toHaveBeenCalledTimes(2);
    });

    it("should clear queue on shutdown and not process remaining events", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      await syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
        {
          documentId: ["doc1"],
          scope: ["global"],
          branch: "main",
        },
      );

      const operations: OperationWithContext[] = [
        {
          operation: {
            id: "op1",
            index: 0,
            skip: 0,
            hash: "hash1",
            timestampUtcMs: "1000",
            action: { type: "CREATE", scope: "global" } as any,
          },
          context: {
            documentId: "doc1",
            documentType: "test",
            scope: "global",
            branch: "main",
            ordinal: 1,
          },
        },
      ];

      // Shutdown immediately after emitting event
      // Shutdown first, then emit - the event should not be processed
      syncManager.shutdown();

      // Clear the mock to track only post-shutdown calls
      vi.mocked(mockChannel.outbox.add).mockClear();

      // This event should not be processed since we're shutdown
      await emitWriteReady({
        jobId: "post-shutdown-job",
        operations,
        jobMeta: {
          batchId: "auto-post-shutdown-job",
          batchJobIds: ["post-shutdown-job"],
        },
      });

      await new Promise((resolve) => setTimeout(resolve, 20));

      // No operations should have been added after shutdown
      expect(mockChannel.outbox.add).not.toHaveBeenCalled();
    });
  });

  describe("batch-aware processing", () => {
    it("should buffer first event and process on batch completion", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      await syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
        {
          documentId: ["doc1"],
          scope: ["global"],
          branch: "main",
        },
      );

      vi.mocked(mockOperationIndex.find).mockResolvedValueOnce(
        createFindResult([
          {
            id: "op1",
            documentId: "doc1",
            scope: "global",
            branch: "main",
            ordinal: 1,
          },
          {
            id: "op2",
            documentId: "doc1",
            scope: "global",
            branch: "main",
            ordinal: 2,
          },
        ]),
      );

      const batchId = "batch-1";
      const batchJobIds = ["j1", "j2"];

      const event1Operations: OperationWithContext[] = [
        {
          operation: {
            id: "op1",
            index: 0,
            skip: 0,
            hash: "hash1",
            timestampUtcMs: "1000",
            action: { type: "CREATE", scope: "global" } as any,
          },
          context: {
            documentId: "doc1",
            documentType: "test",
            scope: "global",
            branch: "main",
            ordinal: 1,
          },
        },
      ];

      const event2Operations: OperationWithContext[] = [
        {
          operation: {
            id: "op2",
            index: 1,
            skip: 0,
            hash: "hash2",
            timestampUtcMs: "2000",
            action: { type: "UPDATE", scope: "global" } as any,
          },
          context: {
            documentId: "doc1",
            documentType: "test",
            scope: "global",
            branch: "main",
            ordinal: 2,
          },
        },
      ];

      await emitWriteReady({
        jobId: "j1",
        operations: event1Operations,
        collectionMemberships: { doc1: ["drive.main.collection1"] },
        jobMeta: { batchId, batchJobIds },
      });

      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(mockChannel.outbox.add).not.toHaveBeenCalled();

      await emitWriteReady({
        jobId: "j2",
        operations: event2Operations,
        collectionMemberships: { doc1: ["drive.main.collection1"] },
        jobMeta: { batchId, batchJobIds },
      });

      await new Promise((resolve) => setTimeout(resolve, 10));
      // updateOutbox calls outbox.add once with all SyncOps spread
      expect(mockChannel.outbox.add).toHaveBeenCalledTimes(1);
    });

    it("should treat single-job batch as non-batch", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      await syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
        {
          documentId: ["doc1"],
          scope: ["global"],
          branch: "main",
        },
      );

      vi.mocked(mockOperationIndex.find).mockResolvedValueOnce(
        createFindResult([
          {
            id: "op1",
            documentId: "doc1",
            scope: "global",
            branch: "main",
            ordinal: 1,
          },
        ]),
      );

      const operations: OperationWithContext[] = [
        {
          operation: {
            id: "op1",
            index: 0,
            skip: 0,
            hash: "hash1",
            timestampUtcMs: "1000",
            action: { type: "CREATE", scope: "global" } as any,
          },
          context: {
            documentId: "doc1",
            documentType: "test",
            scope: "global",
            branch: "main",
            ordinal: 1,
          },
        },
      ];

      await emitWriteReady({
        jobId: "j1",
        operations,
        collectionMemberships: { doc1: ["drive.main.collection1"] },
        jobMeta: { batchId: "batch-single", batchJobIds: ["j1"] },
      });

      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(mockChannel.outbox.add).toHaveBeenCalledTimes(1);
    });

    it("should treat single-job batchJobIds as non-batch", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      await syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
        {
          documentId: ["doc1"],
          scope: ["global"],
          branch: "main",
        },
      );

      vi.mocked(mockOperationIndex.find).mockResolvedValueOnce(
        createFindResult([
          {
            id: "op1",
            documentId: "doc1",
            scope: "global",
            branch: "main",
            ordinal: 1,
          },
        ]),
      );

      const operations: OperationWithContext[] = [
        {
          operation: {
            id: "op1",
            index: 0,
            skip: 0,
            hash: "hash1",
            timestampUtcMs: "1000",
            action: { type: "CREATE", scope: "global" } as any,
          },
          context: {
            documentId: "doc1",
            documentType: "test",
            scope: "global",
            branch: "main",
            ordinal: 1,
          },
        },
      ];

      await emitWriteReady({
        jobId: "j1",
        operations,
        collectionMemberships: { doc1: ["drive.main.collection1"] },
        jobMeta: { batchId: "auto-1", batchJobIds: ["j1"] },
      });

      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(mockChannel.outbox.add).toHaveBeenCalledTimes(1);
    });

    it("should clear pending batches on shutdown", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      await syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
        {
          documentId: ["doc1"],
          scope: ["global"],
          branch: "main",
        },
      );

      const batchId = "batch-incomplete";
      const batchJobIds = ["j1", "j2"];

      const operations: OperationWithContext[] = [
        {
          operation: {
            id: "op1",
            index: 0,
            skip: 0,
            hash: "hash1",
            timestampUtcMs: "1000",
            action: { type: "CREATE", scope: "global" } as any,
          },
          context: {
            documentId: "doc1",
            documentType: "test",
            scope: "global",
            branch: "main",
            ordinal: 1,
          },
        },
      ];

      await emitWriteReady({
        jobId: "j1",
        operations,
        jobMeta: { batchId, batchJobIds },
      });

      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(mockChannel.outbox.add).not.toHaveBeenCalled();

      syncManager.shutdown();

      // After shutdown, the second event should not trigger processing
      // (the subscriber is removed, and even if called, isShutdown prevents processing)
    });

    it("should skip backfill when target document ops are in the batch", async () => {
      await syncManager.startup();

      const driveId = "drive-batch";
      const targetDocId = "new-doc-batch";
      const collectionId = DriveCollectionId.forDrive(driveId);

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      await syncManager.add(
        "remote1",
        collectionId,
        channelConfig,
        { documentId: [], scope: [], branch: "main" },
        { sinceTimestampUtcMs: "0" },
      );

      vi.mocked(mockOperationIndex.find).mockResolvedValueOnce(
        createFindResult([
          {
            id: "op-create",
            documentId: targetDocId,
            scope: "document",
            branch: "main",
            ordinal: 1,
          },
          {
            id: "op-add-rel",
            documentId: driveId,
            scope: "document",
            branch: "main",
            ordinal: 2,
          },
        ]),
      );

      const batchId = "batch-with-create";
      const batchJobIds = ["j1", "j2"];

      // Event 1: CREATE_DOCUMENT for the target doc
      const event1Operations: OperationWithContext[] = [
        {
          operation: {
            id: "op-create",
            index: 0,
            skip: 0,
            hash: "hash-create",
            timestampUtcMs: "1000",
            action: {
              id: "action-create",
              type: "CREATE_DOCUMENT",
              scope: "document",
              timestampUtcMs: "1000",
              input: { protocolVersions: { "base-reducer": 2 } },
            } as any,
          },
          context: {
            documentId: targetDocId,
            documentType: "powerhouse/document-model",
            scope: "document",
            branch: "main",
            ordinal: 1,
          },
        },
      ];

      // Event 2: ADD_RELATIONSHIP on the drive
      const event2Operations: OperationWithContext[] = [
        {
          operation: {
            id: "op-add-rel",
            index: 0,
            skip: 0,
            hash: "hash-rel",
            timestampUtcMs: "2000",
            action: {
              id: "action-add-rel",
              type: "ADD_RELATIONSHIP",
              scope: "document",
              timestampUtcMs: "2000",
              input: {
                sourceId: driveId,
                targetId: targetDocId,
                relationshipType: "child",
              },
            } as any,
          },
          context: {
            documentId: driveId,
            documentType: "powerhouse/document-drive",
            scope: "document",
            branch: "main",
            ordinal: 2,
          },
        },
      ];

      await emitWriteReady({
        jobId: "j1",
        operations: event1Operations,
        jobMeta: { batchId, batchJobIds },
        collectionMemberships: { [targetDocId]: [collectionId.key] },
      });

      await emitWriteReady({
        jobId: "j2",
        operations: event2Operations,
        jobMeta: { batchId, batchJobIds },
        collectionMemberships: { [driveId]: [collectionId.key] },
      });

      await new Promise((resolve) => setTimeout(resolve, 20));

      // operationIndex.get should NOT be called because backfill is skipped
      expect(backfillReads()).toEqual([]);

      // Both events' operations should be in the outbox
      expect(mockChannel.outbox.add).toHaveBeenCalled();
    });

    it("should merge collection memberships from all batch events", async () => {
      await syncManager.startup();

      const collectionId = DriveCollectionId.forDrive("merged-collection");
      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      await syncManager.add(
        "remote1",
        collectionId,
        channelConfig,
        { documentId: [], scope: [], branch: "main" },
        { sinceTimestampUtcMs: "0" },
      );

      vi.mocked(mockOperationIndex.find).mockResolvedValueOnce(
        createFindResult([
          {
            id: "op1",
            documentId: "doc-a",
            scope: "global",
            branch: "main",
            ordinal: 1,
          },
          {
            id: "op2",
            documentId: "doc-b",
            scope: "global",
            branch: "main",
            ordinal: 2,
          },
        ]),
      );

      const batchId = "batch-merge";
      const batchJobIds = ["j1", "j2"];

      // Event 1: doc-a is in collection
      const event1Operations: OperationWithContext[] = [
        {
          operation: {
            id: "op1",
            index: 0,
            skip: 0,
            hash: "hash1",
            timestampUtcMs: "1000",
            action: { type: "CREATE", scope: "global" } as any,
          },
          context: {
            documentId: "doc-a",
            documentType: "test",
            scope: "global",
            branch: "main",
            ordinal: 1,
          },
        },
      ];

      // Event 2: doc-b is in collection
      const event2Operations: OperationWithContext[] = [
        {
          operation: {
            id: "op2",
            index: 0,
            skip: 0,
            hash: "hash2",
            timestampUtcMs: "2000",
            action: { type: "CREATE", scope: "global" } as any,
          },
          context: {
            documentId: "doc-b",
            documentType: "test",
            scope: "global",
            branch: "main",
            ordinal: 2,
          },
        },
      ];

      // Event 1 only knows about doc-a's membership
      await emitWriteReady({
        jobId: "j1",
        operations: event1Operations,
        jobMeta: { batchId, batchJobIds },
        collectionMemberships: { "doc-a": [collectionId.key] },
      });

      // Event 2 only knows about doc-b's membership
      await emitWriteReady({
        jobId: "j2",
        operations: event2Operations,
        jobMeta: { batchId, batchJobIds },
        collectionMemberships: { "doc-b": [collectionId.key] },
      });

      await new Promise((resolve) => setTimeout(resolve, 20));

      // updateOutbox calls outbox.add once with all SyncOps (2 documents = 2 SyncOps)
      expect(mockChannel.outbox.add).toHaveBeenCalledTimes(1);
      const args = vi.mocked(mockChannel.outbox.add).mock.calls[0];
      expect(args).toHaveLength(2);
    });

    it("should populate jobDependencies for SyncOps from later batch events", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      await syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
        { documentId: [], scope: [], branch: "main" },
        { sinceTimestampUtcMs: "0" },
      );

      // Return 2 operations for different documents so batchOperationsByDocument
      // produces 2 SyncOps with chained dependencies
      vi.mocked(mockOperationIndex.find).mockResolvedValueOnce(
        createFindResult([
          {
            id: "op1",
            documentId: "doc1",
            scope: "global",
            branch: "main",
            ordinal: 1,
          },
          {
            id: "op2",
            documentId: "doc2",
            scope: "global",
            branch: "main",
            ordinal: 2,
          },
        ]),
      );

      const batchId = "batch-deps";
      const batchJobIds = ["j1", "j2"];

      const event1Operations: OperationWithContext[] = [
        {
          operation: {
            id: "op1",
            index: 0,
            skip: 0,
            hash: "hash1",
            timestampUtcMs: "1000",
            action: { type: "CREATE", scope: "global" } as any,
          },
          context: {
            documentId: "doc1",
            documentType: "test",
            scope: "global",
            branch: "main",
            ordinal: 1,
          },
        },
      ];

      const event2Operations: OperationWithContext[] = [
        {
          operation: {
            id: "op2",
            index: 0,
            skip: 0,
            hash: "hash2",
            timestampUtcMs: "2000",
            action: { type: "CREATE", scope: "global" } as any,
          },
          context: {
            documentId: "doc2",
            documentType: "test",
            scope: "global",
            branch: "main",
            ordinal: 2,
          },
        },
      ];

      const addedSyncOps: any[] = [];
      vi.mocked(mockChannel.outbox.add).mockImplementation(
        (...syncOps: any[]) => {
          addedSyncOps.push(...syncOps);
        },
      );

      await emitWriteReady({
        jobId: "j1",
        operations: event1Operations,
        collectionMemberships: { doc1: ["drive.main.collection1"] },
        jobMeta: { batchId, batchJobIds },
      });

      await emitWriteReady({
        jobId: "j2",
        operations: event2Operations,
        collectionMemberships: { doc2: ["drive.main.collection1"] },
        jobMeta: { batchId, batchJobIds },
      });

      await new Promise((resolve) => setTimeout(resolve, 20));

      expect(addedSyncOps).toHaveLength(2);
      // First SyncOp has no dependencies
      expect(addedSyncOps[0].jobDependencies).toEqual([]);
      // Second SyncOp depends on the first via batch dependency chain
      // (linkBatchDependencies adds cross-document deps for batch integrity)
      expect(addedSyncOps[1].jobDependencies).toEqual([addedSyncOps[0].jobId]);
    });

    it("should flush partial batch on JOB_FAILED", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      await syncManager.add(
        "remote1",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
        {
          documentId: ["doc1"],
          scope: ["global"],
          branch: "main",
        },
      );

      vi.mocked(mockOperationIndex.find).mockResolvedValueOnce(
        createFindResult([
          {
            id: "op1",
            documentId: "doc1",
            scope: "global",
            branch: "main",
            ordinal: 1,
          },
        ]),
      );

      const batchId = "batch-fail";
      const batchJobIds = ["j1", "j2"];

      const event1Operations: OperationWithContext[] = [
        {
          operation: {
            id: "op1",
            index: 0,
            skip: 0,
            hash: "hash1",
            timestampUtcMs: "1000",
            action: { type: "CREATE", scope: "global" } as any,
          },
          context: {
            documentId: "doc1",
            documentType: "test",
            scope: "global",
            branch: "main",
            ordinal: 1,
          },
        },
      ];

      // Send first event of the batch
      await emitWriteReady({
        jobId: "j1",
        operations: event1Operations,
        collectionMemberships: { doc1: ["drive.main.collection1"] },
        jobMeta: { batchId, batchJobIds },
      });

      await new Promise((resolve) => setTimeout(resolve, 10));
      expect(mockChannel.outbox.add).not.toHaveBeenCalled();

      // Simulate JOB_FAILED for the second job
      await emitJobFailed({
        jobId: "j2",
        error: new Error("Job failed"),
        job: { meta: { batchId, batchJobIds } },
      });

      await new Promise((resolve) => setTimeout(resolve, 20));

      // The partial batch should have been flushed with the one event we had
      expect(mockChannel.outbox.add).toHaveBeenCalledTimes(1);
    });
  });

  describe("inbox batch processing", () => {
    it("should call reactor.loadBatch for keyed SyncOps", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      const mockChannel2 = {
        inbox: {
          items: [] as any[],
          add: vi.fn(),
          remove: vi.fn(),
          get: vi.fn(),
          onAdded: vi.fn(),
          onRemoved: vi.fn(),
          pause: vi.fn(),
          resume: vi.fn(),
          isPaused: vi.fn().mockReturnValue(false),
          flush: vi.fn(),
          advanceOrdinal: vi.fn(),
        },
        outbox: {
          items: [] as any[],
          add: vi.fn(),
          remove: vi.fn(),
          get: vi.fn(),
          onAdded: vi.fn(),
          onRemoved: vi.fn(),
          pause: vi.fn(),
          resume: vi.fn(),
          isPaused: vi.fn().mockReturnValue(false),
          flush: vi.fn(),
          advanceOrdinal: vi.fn(),
        },
        deadLetter: {
          items: [] as any[],
          add: vi.fn(),
          remove: vi.fn(),
          get: vi.fn(),
          onAdded: vi.fn(),
          onRemoved: vi.fn(),
          pause: vi.fn(),
          resume: vi.fn(),
          isPaused: vi.fn().mockReturnValue(false),
          flush: vi.fn(),
          advanceOrdinal: vi.fn(),
        },
        init: vi.fn().mockResolvedValue(undefined),
        shutdown: vi.fn(),
        updateCursor: vi.fn(),
        getConnectionState: vi.fn().mockReturnValue({
          state: "connected",
          failureCount: 0,
          lastSuccessUtcMs: 0,
          lastFailureUtcMs: 0,
          pushBlocked: false,
          pushFailureCount: 0,
        }),
        onConnectionStateChange: vi.fn().mockReturnValue(() => {}),
        setLocalManifest: vi.fn(),
        onPeerManifest: vi.fn().mockReturnValue(() => {}),
        poller: {} as any,
        config: {} as any,
      } as any;

      vi.mocked(mockChannelFactory.instance).mockReturnValue(mockChannel2);

      await syncManager.add(
        "remote-inbox",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
        {
          documentId: ["doc1"],
          scope: ["global"],
          branch: "main",
        },
      );

      const { SyncOperation: SyncOp } =
        await import("../../../src/sync/sync-operation.js");

      const syncOp1 = new SyncOp(
        "syncop-1",
        "key-0",
        [],
        "remote-inbox",
        "doc1",
        ["global"],
        "main",
        [
          {
            operation: {
              id: "op1",
              index: 0,
              skip: 0,
              hash: "h1",
              timestampUtcMs: "1000",
              action: { type: "CREATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc1",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 1,
            },
          },
        ],
      );

      const syncOp2 = new SyncOp(
        "syncop-2",
        "key-1",
        ["key-0"],
        "remote-inbox",
        "doc1",
        ["global"],
        "main",
        [
          {
            operation: {
              id: "op2",
              index: 1,
              skip: 0,
              hash: "h2",
              timestampUtcMs: "2000",
              action: { type: "UPDATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc1",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 2,
            },
          },
        ],
      );

      vi.mocked(mockReactor as any).loadBatch = vi.fn().mockResolvedValue({
        jobs: {
          "key-0": { id: "reactor-job-0", status: "PENDING" },
          "key-1": { id: "reactor-job-1", status: "PENDING" },
        },
      });

      // Get the inbox onAdded callback
      const inboxCallback = vi.mocked(mockChannel2.inbox.onAdded).mock
        .calls[0][0];

      // Simulate batch arrival (multiple items at once)
      inboxCallback([syncOp1, syncOp2]);

      await new Promise((resolve) => setTimeout(resolve, 20));

      expect((mockReactor as any).loadBatch).toHaveBeenCalledWith(
        {
          jobs: [
            expect.objectContaining({
              key: "key-0",
              documentId: "doc1",
              dependsOn: [],
            }),
            expect.objectContaining({
              key: "key-1",
              documentId: "doc1",
              dependsOn: ["key-0"],
            }),
          ],
        },
        expect.any(AbortSignal),
        cursorProtectedLoadMeta("remote-inbox"),
      );
    });

    it("should call reactor.load for non-keyed SyncOps individually", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      const mockChannel2 = {
        inbox: {
          items: [] as any[],
          add: vi.fn(),
          remove: vi.fn(),
          get: vi.fn(),
          onAdded: vi.fn(),
          onRemoved: vi.fn(),
          pause: vi.fn(),
          resume: vi.fn(),
          isPaused: vi.fn().mockReturnValue(false),
          flush: vi.fn(),
          advanceOrdinal: vi.fn(),
        },
        outbox: {
          items: [] as any[],
          add: vi.fn(),
          remove: vi.fn(),
          get: vi.fn(),
          onAdded: vi.fn(),
          onRemoved: vi.fn(),
          pause: vi.fn(),
          resume: vi.fn(),
          isPaused: vi.fn().mockReturnValue(false),
          flush: vi.fn(),
          advanceOrdinal: vi.fn(),
        },
        deadLetter: {
          items: [] as any[],
          add: vi.fn(),
          remove: vi.fn(),
          get: vi.fn(),
          onAdded: vi.fn(),
          onRemoved: vi.fn(),
          pause: vi.fn(),
          resume: vi.fn(),
          isPaused: vi.fn().mockReturnValue(false),
          flush: vi.fn(),
          advanceOrdinal: vi.fn(),
        },
        init: vi.fn().mockResolvedValue(undefined),
        shutdown: vi.fn(),
        updateCursor: vi.fn(),
        getConnectionState: vi.fn().mockReturnValue({
          state: "connected",
          failureCount: 0,
          lastSuccessUtcMs: 0,
          lastFailureUtcMs: 0,
          pushBlocked: false,
          pushFailureCount: 0,
        }),
        onConnectionStateChange: vi.fn().mockReturnValue(() => {}),
        setLocalManifest: vi.fn(),
        onPeerManifest: vi.fn().mockReturnValue(() => {}),
        poller: {} as any,
        config: {} as any,
      } as any;

      vi.mocked(mockChannelFactory.instance).mockReturnValue(mockChannel2);

      await syncManager.add(
        "remote-inbox2",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
        {
          documentId: ["doc1"],
          scope: ["global"],
          branch: "main",
        },
      );

      const { SyncOperation: SyncOp } =
        await import("../../../src/sync/sync-operation.js");

      // Non-keyed SyncOp (empty jobId)
      const syncOp = new SyncOp(
        "syncop-1",
        "",
        [],
        "remote-inbox2",
        "doc1",
        ["global"],
        "main",
        [
          {
            operation: {
              id: "op1",
              index: 0,
              skip: 0,
              hash: "h1",
              timestampUtcMs: "1000",
              action: { type: "CREATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc1",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 1,
            },
          },
        ],
      );

      // Get the inbox onAdded callback
      const inboxCallback = vi.mocked(mockChannel2.inbox.onAdded).mock
        .calls[0][0];

      // Simulate single non-keyed item arrival
      inboxCallback([syncOp]);

      await new Promise((resolve) => setTimeout(resolve, 20));

      // Should call reactor.load (not loadBatch)
      expect(mockReactor.load).toHaveBeenCalledWith(
        "doc1",
        "main",
        expect.any(Array),
        expect.any(AbortSignal),
        cursorProtectedLoadMeta("remote-inbox2"),
      );
    });

    it("should move non-keyed SyncOp to dead-letter when job status is FAILED", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      const ch = createTestChannel();
      vi.mocked(mockChannelFactory.instance).mockReturnValue(ch as any);

      await syncManager.add(
        "remote-fail",
        DriveCollectionId.forDrive("col1"),
        channelConfig,
        {
          documentId: [],
          scope: [],
          branch: "main",
        },
      );

      vi.mocked(mockReactor.load).mockResolvedValueOnce({
        id: "reactor-job-fail",
      } as any);
      vi.mocked(mockReactor.getJobStatus).mockResolvedValueOnce({
        id: "reactor-job-fail",
        status: JobStatus.FAILED,
        error: { message: "Reducer threw" },
      } as any);

      const syncOp = new SyncOperation(
        "s1",
        "",
        [],
        "remote-fail",
        "doc1",
        ["global"],
        "main",
        [
          {
            operation: {
              id: "op1",
              index: 0,
              skip: 0,
              hash: "h1",
              timestampUtcMs: "1000",
              action: { type: "CREATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc1",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 1,
            },
          },
        ],
      );

      const inboxCb = vi.mocked(ch.inbox.onAdded).mock.calls[0][0];
      inboxCb([syncOp]);
      await new Promise((r) => setTimeout(r, 20));

      expect(syncOp.status).toBe(SyncOperationStatus.Error);
      expect(ch.deadLetter.add).toHaveBeenCalledWith(syncOp);
      expect(ch.inbox.remove).toHaveBeenCalledWith(syncOp);
    });

    /**
     * Drives a real failed load job rather than handing the manager a
     * ChannelError built by the test. The wrapper the manager constructs
     * carries the failure's message, not the failure, so the classification has
     * to come off the job result; a test that supplies the typed error itself
     * never exercises that.
     */
    it("classifies a failed inbox job from the job result, not the wrapper", async () => {
      await syncManager.startup();

      const ch = createTestChannel();
      vi.mocked(mockChannelFactory.instance).mockReturnValue(ch as any);

      await syncManager.add(
        "remote-classify",
        DriveCollectionId.forDrive("col1"),
        { type: "internal", parameters: {} } as ChannelConfig,
        { documentId: [], scope: [], branch: "main" },
      );

      vi.mocked(mockReactor.load).mockResolvedValueOnce({
        id: "reactor-job-monotonic",
      } as any);
      vi.mocked(mockReactor.getJobStatus).mockResolvedValueOnce({
        id: "reactor-job-monotonic",
        status: JobStatus.FAILED,
        error: {
          name: "AuthTimestampNotMonotonicError",
          message:
            "Auth operation at 2026-01-01T00:00:01.000Z does not exceed 2026-01-01T00:00:02.000Z",
          stack: "",
        },
      } as any);

      const syncOp = new SyncOperation(
        "s-classify",
        "",
        [],
        "remote-classify",
        "held-doc",
        ["auth"],
        "main",
        [
          {
            operation: {
              id: "op-auth",
              index: 0,
              skip: 0,
              hash: "h1",
              timestampUtcMs: "1000",
              action: { type: "SET_GRANT", scope: "auth" } as any,
            },
            context: {
              documentId: "held-doc",
              documentType: "test",
              scope: "auth",
              branch: "main",
              ordinal: 1,
            },
          },
        ],
      );

      const inboxCb = vi.mocked(ch.inbox.onAdded).mock.calls[0][0];
      inboxCb([syncOp]);
      await new Promise((r) => setTimeout(r, 20));

      expect(syncOp.status).toBe(SyncOperationStatus.Error);
      expect(syncOp.error?.errorType).toBe("AUTH_TIMESTAMP_NOT_MONOTONIC");
      expect(quarantinesDocument(syncOperationErrorType(syncOp.error))).toBe(
        false,
      );
    });

    it("classifies an unrecognized inbox failure as unclassified", async () => {
      await syncManager.startup();

      const ch = createTestChannel();
      vi.mocked(mockChannelFactory.instance).mockReturnValue(ch as any);

      await syncManager.add(
        "remote-plain",
        DriveCollectionId.forDrive("col1"),
        { type: "internal", parameters: {} } as ChannelConfig,
        { documentId: [], scope: [], branch: "main" },
      );

      vi.mocked(mockReactor.load).mockResolvedValueOnce({
        id: "reactor-job-plain",
      } as any);
      vi.mocked(mockReactor.getJobStatus).mockResolvedValueOnce({
        id: "reactor-job-plain",
        status: JobStatus.FAILED,
        error: { name: "Error", message: "Reducer threw", stack: "" },
      } as any);

      const syncOp = new SyncOperation(
        "s-plain",
        "",
        [],
        "remote-plain",
        "doc-plain",
        ["global"],
        "main",
        [
          {
            operation: {
              id: "op-plain",
              index: 0,
              skip: 0,
              hash: "h1",
              timestampUtcMs: "1000",
              action: { type: "CREATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc-plain",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 1,
            },
          },
        ],
      );

      const inboxCb = vi.mocked(ch.inbox.onAdded).mock.calls[0][0];
      inboxCb([syncOp]);
      await new Promise((r) => setTimeout(r, 20));

      expect(syncOp.error?.errorType).toBe("UNCLASSIFIED");
      expect(quarantinesDocument(syncOperationErrorType(syncOp.error))).toBe(
        true,
      );
    });

    it("should dead-letter SyncOps missing from batch load result", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      const ch = createTestChannel();
      vi.mocked(mockChannelFactory.instance).mockReturnValue(ch as any);

      await syncManager.add(
        "remote-partial",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
        {
          documentId: [],
          scope: [],
          branch: "main",
        },
      );

      const syncOp0 = new SyncOperation(
        "syncop-0",
        "key-0",
        [],
        "remote-partial",
        "doc1",
        ["global"],
        "main",
        [
          {
            operation: {
              id: "op0",
              index: 0,
              skip: 0,
              hash: "h0",
              timestampUtcMs: "1000",
              action: { type: "CREATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc1",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 1,
            },
          },
        ],
      );

      const syncOp1 = new SyncOperation(
        "syncop-1",
        "key-1",
        ["key-0"],
        "remote-partial",
        "doc1",
        ["global"],
        "main",
        [
          {
            operation: {
              id: "op1",
              index: 1,
              skip: 0,
              hash: "h1",
              timestampUtcMs: "2000",
              action: { type: "UPDATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc1",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 2,
            },
          },
        ],
      );

      vi.mocked(mockReactor as any).loadBatch = vi.fn().mockResolvedValue({
        jobs: {
          "key-0": { id: "reactor-job-0", status: "PENDING" },
        },
      });

      const inboxCb = vi.mocked(ch.inbox.onAdded).mock.calls[0][0];
      inboxCb([syncOp0, syncOp1]);
      await new Promise((r) => setTimeout(r, 20));

      expect(syncOp1.status).toBe(SyncOperationStatus.Error);
      expect(ch.deadLetter.add).toHaveBeenCalledWith(syncOp1);
      expect(ch.inbox.remove).toHaveBeenCalledWith(syncOp1);

      expect(syncOp0.status).toBe(SyncOperationStatus.Applied);
      expect(ch.inbox.remove).toHaveBeenCalledWith(syncOp0);
    });

    it("should route mixed keyed and non-keyed inbox items correctly", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      const ch = createTestChannel();
      vi.mocked(mockChannelFactory.instance).mockReturnValue(ch as any);

      await syncManager.add(
        "remote-mixed",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
        {
          documentId: [],
          scope: [],
          branch: "main",
        },
      );

      const nonKeyedSyncOp = new SyncOperation(
        "syncop-nk",
        "",
        [],
        "remote-mixed",
        "doc1",
        ["global"],
        "main",
        [
          {
            operation: {
              id: "op-nk",
              index: 0,
              skip: 0,
              hash: "h-nk",
              timestampUtcMs: "1000",
              action: { type: "CREATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc1",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 1,
            },
          },
        ],
      );

      const keyedSyncOp1 = new SyncOperation(
        "syncop-k1",
        "key-1",
        [],
        "remote-mixed",
        "doc2",
        ["global"],
        "main",
        [
          {
            operation: {
              id: "op-k1",
              index: 0,
              skip: 0,
              hash: "h-k1",
              timestampUtcMs: "2000",
              action: { type: "CREATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc2",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 2,
            },
          },
        ],
      );

      const keyedSyncOp2 = new SyncOperation(
        "syncop-k2",
        "key-2",
        ["key-1"],
        "remote-mixed",
        "doc2",
        ["global"],
        "main",
        [
          {
            operation: {
              id: "op-k2",
              index: 1,
              skip: 0,
              hash: "h-k2",
              timestampUtcMs: "3000",
              action: { type: "UPDATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc2",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 3,
            },
          },
        ],
      );

      vi.mocked(mockReactor.load).mockResolvedValueOnce({
        id: "reactor-nk-job",
        status: "READ_READY",
      } as any);

      vi.mocked(mockReactor as any).loadBatch = vi.fn().mockResolvedValue({
        jobs: {
          "key-1": { id: "reactor-k1-job", status: "PENDING" },
          "key-2": { id: "reactor-k2-job", status: "PENDING" },
        },
      });

      const inboxCb = vi.mocked(ch.inbox.onAdded).mock.calls[0][0];
      inboxCb([nonKeyedSyncOp, keyedSyncOp1, keyedSyncOp2]);
      await new Promise((r) => setTimeout(r, 20));

      expect(mockReactor.load).toHaveBeenCalledTimes(1);
      expect(mockReactor.load).toHaveBeenCalledWith(
        "doc1",
        "main",
        expect.any(Array),
        expect.any(AbortSignal),
        cursorProtectedLoadMeta("remote-mixed"),
      );

      expect((mockReactor as any).loadBatch).toHaveBeenCalledTimes(1);
      expect((mockReactor as any).loadBatch).toHaveBeenCalledWith(
        {
          jobs: [
            expect.objectContaining({ key: "key-1", documentId: "doc2" }),
            expect.objectContaining({ key: "key-2", documentId: "doc2" }),
          ],
        },
        expect.any(AbortSignal),
        cursorProtectedLoadMeta("remote-mixed"),
      );
    });

    it("should handle loadBatch failure by marking all SyncOps as failed", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      const mockChannel2 = {
        inbox: {
          items: [] as any[],
          add: vi.fn(),
          remove: vi.fn(),
          get: vi.fn(),
          onAdded: vi.fn(),
          onRemoved: vi.fn(),
          pause: vi.fn(),
          resume: vi.fn(),
          isPaused: vi.fn().mockReturnValue(false),
          flush: vi.fn(),
          advanceOrdinal: vi.fn(),
        },
        outbox: {
          items: [] as any[],
          add: vi.fn(),
          remove: vi.fn(),
          get: vi.fn(),
          onAdded: vi.fn(),
          onRemoved: vi.fn(),
          pause: vi.fn(),
          resume: vi.fn(),
          isPaused: vi.fn().mockReturnValue(false),
          flush: vi.fn(),
          advanceOrdinal: vi.fn(),
        },
        deadLetter: {
          items: [] as any[],
          add: vi.fn(),
          remove: vi.fn(),
          get: vi.fn(),
          onAdded: vi.fn(),
          onRemoved: vi.fn(),
          pause: vi.fn(),
          resume: vi.fn(),
          isPaused: vi.fn().mockReturnValue(false),
          flush: vi.fn(),
          advanceOrdinal: vi.fn(),
        },
        init: vi.fn().mockResolvedValue(undefined),
        shutdown: vi.fn(),
        updateCursor: vi.fn(),
        getConnectionState: vi.fn().mockReturnValue({
          state: "connected",
          failureCount: 0,
          lastSuccessUtcMs: 0,
          lastFailureUtcMs: 0,
          pushBlocked: false,
          pushFailureCount: 0,
        }),
        onConnectionStateChange: vi.fn().mockReturnValue(() => {}),
        setLocalManifest: vi.fn(),
        onPeerManifest: vi.fn().mockReturnValue(() => {}),
        poller: {} as any,
        config: {} as any,
      } as any;

      vi.mocked(mockChannelFactory.instance).mockReturnValue(mockChannel2);

      await syncManager.add(
        "remote-inbox3",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
        {
          documentId: ["doc1"],
          scope: ["global"],
          branch: "main",
        },
      );

      const { SyncOperation: SyncOp } =
        await import("../../../src/sync/sync-operation.js");

      const syncOp1 = new SyncOp(
        "syncop-1",
        "key-0",
        [],
        "remote-inbox3",
        "doc1",
        ["global"],
        "main",
        [
          {
            operation: {
              id: "op1",
              index: 0,
              skip: 0,
              hash: "h1",
              timestampUtcMs: "1000",
              action: { type: "CREATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc1",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 1,
            },
          },
        ],
      );

      const syncOp2 = new SyncOp(
        "syncop-2",
        "key-1",
        ["key-0"],
        "remote-inbox3",
        "doc1",
        ["global"],
        "main",
        [
          {
            operation: {
              id: "op2",
              index: 1,
              skip: 0,
              hash: "h2",
              timestampUtcMs: "2000",
              action: { type: "UPDATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc1",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 2,
            },
          },
        ],
      );

      vi.mocked(mockReactor as any).loadBatch = vi
        .fn()
        .mockRejectedValue(new Error("Batch load failed"));

      const inboxCallback = vi.mocked(mockChannel2.inbox.onAdded).mock
        .calls[0][0];

      inboxCallback([syncOp1, syncOp2]);

      await new Promise((resolve) => setTimeout(resolve, 20));

      // Both SyncOps should be moved to dead letter
      expect(mockChannel2.deadLetter.add).toHaveBeenCalledTimes(2);
      expect(mockChannel2.inbox.remove).toHaveBeenCalledTimes(2);

      // Both SyncOps should be in error state
      const { SyncOperationStatus } =
        await import("../../../src/sync/types.js");
      expect(syncOp1.status).toBe(SyncOperationStatus.Error);
      expect(syncOp2.status).toBe(SyncOperationStatus.Error);
    });

    it("should not dead-letter keyed SyncOps with empty-string dependencies", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      const ch = createTestChannel();
      vi.mocked(mockChannelFactory.instance).mockReturnValue(ch as any);

      await syncManager.add(
        "remote-empty-dep",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
        {
          documentId: [],
          scope: [],
          branch: "main",
        },
      );

      const syncOp = new SyncOperation(
        "syncop-ed",
        "key-0",
        [""],
        "remote-empty-dep",
        "doc1",
        ["global"],
        "main",
        [
          {
            operation: {
              id: "op1",
              index: 0,
              skip: 0,
              hash: "h1",
              timestampUtcMs: "1000",
              action: { type: "CREATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc1",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 1,
            },
          },
        ],
      );

      vi.mocked(mockReactor as any).loadBatch = vi.fn().mockResolvedValue({
        jobs: {
          "key-0": { id: "reactor-job-0", status: "PENDING" },
        },
      });

      const inboxCb = vi.mocked(ch.inbox.onAdded).mock.calls[0][0];
      inboxCb([syncOp]);
      await new Promise((r) => setTimeout(r, 20));

      expect((mockReactor as any).loadBatch).toHaveBeenCalledWith(
        {
          jobs: [
            expect.objectContaining({
              key: "key-0",
              documentId: "doc1",
              dependsOn: [],
            }),
          ],
        },
        expect.any(AbortSignal),
        cursorProtectedLoadMeta("remote-empty-dep"),
      );

      expect(ch.deadLetter.add).not.toHaveBeenCalled();
    });

    it("should inject FIFO external dep linking successive load jobs for the same (doc, scope, branch) across inbox batches", async () => {
      await syncManager.startup();

      const ch = createTestChannel();
      vi.mocked(mockChannelFactory.instance).mockReturnValue(ch as any);

      await syncManager.add(
        "remote-fifo",
        DriveCollectionId.forDrive("collection1"),
        { type: "internal", parameters: {} },
        {
          documentId: ["doc1"],
          scope: ["global"],
          branch: "main",
        },
      );

      const syncOpA = new SyncOperation(
        "syncop-A",
        "key-A",
        [],
        "remote-fifo",
        "doc1",
        ["global"],
        "main",
        [
          {
            operation: {
              id: "op1",
              index: 0,
              skip: 0,
              hash: "h1",
              timestampUtcMs: "1000",
              action: { type: "CREATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc1",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 1,
            },
          },
        ],
      );

      const syncOpB = new SyncOperation(
        "syncop-B",
        "key-B",
        [],
        "remote-fifo",
        "doc1",
        ["global"],
        "main",
        [
          {
            operation: {
              id: "op2",
              index: 1,
              skip: 0,
              hash: "h2",
              timestampUtcMs: "2000",
              action: { type: "UPDATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc1",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 2,
            },
          },
        ],
      );

      vi.mocked(mockReactor as any).loadBatch = vi
        .fn()
        .mockResolvedValueOnce({
          jobs: { "key-A": { id: "uuid-A", status: "PENDING" } },
        })
        .mockResolvedValueOnce({
          jobs: { "key-B": { id: "uuid-B", status: "PENDING" } },
        });

      const inboxCb = vi.mocked(ch.inbox.onAdded).mock.calls[0][0];
      inboxCb([syncOpA]);
      await new Promise((r) => setTimeout(r, 20));
      inboxCb([syncOpB]);
      await new Promise((r) => setTimeout(r, 20));

      expect((mockReactor as any).loadBatch).toHaveBeenCalledTimes(2);
      expect((mockReactor as any).loadBatch).toHaveBeenNthCalledWith(
        1,
        {
          jobs: [
            expect.objectContaining({
              key: "key-A",
              externalDeps: [],
            }),
          ],
        },
        expect.any(AbortSignal),
        cursorProtectedLoadMeta("remote-fifo"),
      );
      expect((mockReactor as any).loadBatch).toHaveBeenNthCalledWith(
        2,
        {
          jobs: [
            expect.objectContaining({
              key: "key-B",
              externalDeps: ["uuid-A"],
            }),
          ],
        },
        expect.any(AbortSignal),
        cursorProtectedLoadMeta("remote-fifo"),
      );
    });

    it("should preserve cross-batch sender deps by translating plan key to UUID via planKeyToJobUuid", async () => {
      await syncManager.startup();

      const ch = createTestChannel();
      vi.mocked(mockChannelFactory.instance).mockReturnValue(ch as any);

      await syncManager.add(
        "remote-xdoc",
        DriveCollectionId.forDrive("collection1"),
        { type: "internal", parameters: {} },
        {
          documentId: ["docA", "docB"],
          scope: ["global"],
          branch: "main",
        },
      );

      const syncOpA = new SyncOperation(
        "syncop-A",
        "key-A",
        [],
        "remote-xdoc",
        "docA",
        ["global"],
        "main",
        [
          {
            operation: {
              id: "opA",
              index: 0,
              skip: 0,
              hash: "hA",
              timestampUtcMs: "1000",
              action: { type: "CREATE", scope: "global" } as any,
            },
            context: {
              documentId: "docA",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 1,
            },
          },
        ],
      );

      // Batch 2: docB depends on key-A from batch 1 (cross-batch, cross-doc).
      const syncOpB = new SyncOperation(
        "syncop-B",
        "key-B",
        ["key-A"],
        "remote-xdoc",
        "docB",
        ["global"],
        "main",
        [
          {
            operation: {
              id: "opB",
              index: 0,
              skip: 0,
              hash: "hB",
              timestampUtcMs: "2000",
              action: { type: "CREATE", scope: "global" } as any,
            },
            context: {
              documentId: "docB",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 1,
            },
          },
        ],
      );

      vi.mocked(mockReactor as any).loadBatch = vi
        .fn()
        .mockResolvedValueOnce({
          jobs: { "key-A": { id: "uuid-A", status: "PENDING" } },
        })
        .mockResolvedValueOnce({
          jobs: { "key-B": { id: "uuid-B", status: "PENDING" } },
        });

      const inboxCb = vi.mocked(ch.inbox.onAdded).mock.calls[0][0];
      inboxCb([syncOpA]);
      await new Promise((r) => setTimeout(r, 20));
      inboxCb([syncOpB]);
      await new Promise((r) => setTimeout(r, 20));

      // Batch 2's externalDeps should include uuid-A (resolved from key-A
      // via planKeyToJobUuid). dependsOn stays empty because key-A is not
      // in batch 2's chunkKeys.
      expect((mockReactor as any).loadBatch).toHaveBeenNthCalledWith(
        2,
        {
          jobs: [
            expect.objectContaining({
              key: "key-B",
              dependsOn: [],
              externalDeps: ["uuid-A"],
            }),
          ],
        },
        expect.any(AbortSignal),
        cursorProtectedLoadMeta("remote-xdoc"),
      );
    });

    it("should drop cross-batch sender deps with no recorded plan-key mapping", async () => {
      await syncManager.startup();

      const ch = createTestChannel();
      vi.mocked(mockChannelFactory.instance).mockReturnValue(ch as any);

      await syncManager.add(
        "remote-stale",
        DriveCollectionId.forDrive("collection1"),
        { type: "internal", parameters: {} },
        {
          documentId: ["doc1"],
          scope: ["global"],
          branch: "main",
        },
      );

      // Single envelope referencing a plan key the SyncManager has never seen.
      const syncOp = new SyncOperation(
        "syncop-stale",
        "key-now",
        ["key-from-prehistory"],
        "remote-stale",
        "doc1",
        ["global"],
        "main",
        [
          {
            operation: {
              id: "op1",
              index: 0,
              skip: 0,
              hash: "h1",
              timestampUtcMs: "1000",
              action: { type: "CREATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc1",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 1,
            },
          },
        ],
      );

      vi.mocked(mockReactor as any).loadBatch = vi.fn().mockResolvedValue({
        jobs: { "key-now": { id: "uuid-now", status: "PENDING" } },
      });

      const inboxCb = vi.mocked(ch.inbox.onAdded).mock.calls[0][0];
      inboxCb([syncOp]);
      await new Promise((r) => setTimeout(r, 20));

      expect((mockReactor as any).loadBatch).toHaveBeenCalledWith(
        {
          jobs: [
            expect.objectContaining({
              key: "key-now",
              dependsOn: [],
              externalDeps: [],
            }),
          ],
        },
        expect.any(AbortSignal),
        cursorProtectedLoadMeta("remote-stale"),
      );
    });

    it("should serialize concurrent inbox-added invocations so the second batch sees the first batch's FIFO mapping", async () => {
      await syncManager.startup();

      const ch = createTestChannel();
      vi.mocked(mockChannelFactory.instance).mockReturnValue(ch as any);

      await syncManager.add(
        "remote-concurrent",
        DriveCollectionId.forDrive("collection1"),
        { type: "internal", parameters: {} },
        {
          documentId: ["doc1"],
          scope: ["global"],
          branch: "main",
        },
      );

      const syncOpA = new SyncOperation(
        "syncop-cA",
        "key-cA",
        [],
        "remote-concurrent",
        "doc1",
        ["global"],
        "main",
        [
          {
            operation: {
              id: "cop1",
              index: 0,
              skip: 0,
              hash: "ch1",
              timestampUtcMs: "1000",
              action: { type: "CREATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc1",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 1,
            },
          },
        ],
      );

      const syncOpB = new SyncOperation(
        "syncop-cB",
        "key-cB",
        [],
        "remote-concurrent",
        "doc1",
        ["global"],
        "main",
        [
          {
            operation: {
              id: "cop2",
              index: 1,
              skip: 0,
              hash: "ch2",
              timestampUtcMs: "2000",
              action: { type: "UPDATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc1",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 2,
            },
          },
        ],
      );

      let resolveBatch1!: (value: unknown) => void;
      const batch1Pending = new Promise((resolve) => {
        resolveBatch1 = resolve;
      });

      vi.mocked(mockReactor as any).loadBatch = vi
        .fn()
        .mockImplementationOnce(async () => {
          await batch1Pending;
          return { jobs: { "key-cA": { id: "uuid-cA", status: "PENDING" } } };
        })
        .mockResolvedValueOnce({
          jobs: { "key-cB": { id: "uuid-cB", status: "PENDING" } },
        });

      const inboxCb = vi.mocked(ch.inbox.onAdded).mock.calls[0][0];
      inboxCb([syncOpA]);
      inboxCb([syncOpB]);

      await vi.waitFor(() => {
        expect((mockReactor as any).loadBatch).toHaveBeenCalledTimes(1);
      });

      await Promise.resolve();
      await Promise.resolve();
      expect((mockReactor as any).loadBatch).toHaveBeenCalledTimes(1);

      resolveBatch1({});

      await vi.waitFor(() => {
        expect((mockReactor as any).loadBatch).toHaveBeenCalledTimes(2);
      });

      expect((mockReactor as any).loadBatch).toHaveBeenNthCalledWith(
        2,
        {
          jobs: [
            expect.objectContaining({
              key: "key-cB",
              externalDeps: ["uuid-cA"],
            }),
          ],
        },
        expect.any(AbortSignal),
        cursorProtectedLoadMeta("remote-concurrent"),
      );
    });
  });

  describe("dead letter persistence", () => {
    it("should persist dead letters via deadLetterStorage.add when onAdded fires", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      const ch = createTestChannel();
      vi.mocked(mockChannelFactory.instance).mockReturnValue(ch as any);

      await syncManager.add(
        "remote-dl",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
        {
          documentId: [],
          scope: [],
          branch: "main",
        },
      );

      const syncOp = new SyncOperation(
        "dl-syncop-1",
        "dl-job-1",
        ["dep-1"],
        "remote-dl",
        "doc1",
        ["global"],
        "main",
        [
          {
            operation: {
              id: "dl-op1",
              index: 0,
              skip: 0,
              hash: "dl-hash",
              timestampUtcMs: "1000",
              action: { type: "CREATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc1",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 1,
            },
          },
        ],
      );

      const { ChannelError } = await import("../../../src/sync/errors.js");
      syncOp.failed(
        new ChannelError(ChannelErrorSource.Inbox, new Error("test error")),
      );

      const onAddedCalls = vi.mocked(ch.deadLetter.onAdded).mock.calls;
      const deadLetterCb = onAddedCalls[onAddedCalls.length - 1][0];
      deadLetterCb([syncOp]);

      await new Promise((r) => setTimeout(r, 10));

      expect(mockDeadLetterStorage.add).toHaveBeenCalledWith(
        expect.objectContaining({
          id: "dl-syncop-1",
          jobId: "dl-job-1",
          jobDependencies: ["dep-1"],
          remoteName: "remote-dl",
          documentId: "doc1",
          scopes: ["global"],
          branch: "main",
          errorSource: ChannelErrorSource.Inbox,
          errorMessage: "test error",
        }),
      );
    });

    it("should load persisted dead letters into channel on startup", async () => {
      const persistedRecords: DeadLetterRecord[] = [
        {
          id: "persisted-dl-1",
          jobId: "persisted-job-1",
          jobDependencies: [],
          remoteName: "remote1",
          documentId: "doc1",
          scopes: ["global"],
          branch: "main",
          operations: [],
          errorSource: ChannelErrorSource.Inbox,
          errorMessage: "persisted error",
          errorType: "UNCLASSIFIED",
        },
      ];

      vi.mocked(mockDeadLetterStorage.list).mockResolvedValue({
        results: persistedRecords,
        options: { cursor: "0", limit: 100 },
      });

      const remoteRecords: RemoteRecord[] = [
        {
          id: "channel1",
          name: "remote1",
          collectionId: DriveCollectionId.forDrive("collection1"),
          channelConfig: {
            type: "internal",
            parameters: {},
          },
          filter: { documentId: [], scope: [], branch: "main" },
          options: { sinceTimestampUtcMs: "0" },
          status: {
            push: { state: "idle", failureCount: 0 },
            pull: { state: "idle", failureCount: 0 },
          },
        },
      ];

      vi.mocked(mockRemoteStorage.list).mockResolvedValue(remoteRecords);

      await syncManager.startup();

      expect(mockDeadLetterStorage.list).toHaveBeenCalledWith("remote1", {
        cursor: "0",
        limit: 100,
      });
      expect(mockChannel.deadLetter.add).toHaveBeenCalledWith(
        expect.objectContaining({
          id: "persisted-dl-1",
          jobId: "persisted-job-1",
          documentId: "doc1",
          status: SyncOperationStatus.Error,
        }),
      );
    });

    /**
     * Only the message is persisted, so a rebuilt Error carries no name to
     * classify by. A restart that loses the stored classification serves peers
     * UNCLASSIFIED and freezes documents the origin is deliberately still
     * syncing.
     */
    it("keeps the persisted classification when rehydrating a dead letter", async () => {
      vi.mocked(mockDeadLetterStorage.list).mockResolvedValue({
        results: [
          {
            id: "persisted-dl-held",
            jobId: "persisted-job-held",
            jobDependencies: [],
            remoteName: "remote1",
            documentId: "held-doc",
            scopes: ["auth"],
            branch: "main",
            operations: [],
            errorSource: ChannelErrorSource.Inbox,
            errorMessage: "Failed to apply operations: not monotonic",
            errorType: "AUTH_TIMESTAMP_NOT_MONOTONIC",
          },
        ],
        options: { cursor: "0", limit: 100 },
      });

      vi.mocked(mockRemoteStorage.list).mockResolvedValue([
        {
          id: "channel1",
          name: "remote1",
          collectionId: DriveCollectionId.forDrive("collection1"),
          channelConfig: { type: "internal", parameters: {} },
          filter: { documentId: [], scope: [], branch: "main" },
          options: { sinceTimestampUtcMs: "0" },
          status: {
            push: { state: "idle", failureCount: 0 },
            pull: { state: "idle", failureCount: 0 },
          },
        },
      ] as RemoteRecord[]);

      await syncManager.startup();

      const rehydrated = vi.mocked(mockChannel.deadLetter.add).mock
        .calls[0][0] as unknown as SyncOperation;
      expect(rehydrated.error?.errorType).toBe("AUTH_TIMESTAMP_NOT_MONOTONIC");
      expect(
        quarantinesDocument(syncOperationErrorType(rehydrated.error)),
      ).toBe(false);
    });

    it("should load dead letters with Error status", async () => {
      const persistedRecords: DeadLetterRecord[] = [
        {
          id: "persisted-dl-2",
          jobId: "persisted-job-2",
          jobDependencies: ["dep-a"],
          remoteName: "remote1",
          documentId: "doc2",
          scopes: ["global"],
          branch: "main",
          operations: [],
          errorSource: ChannelErrorSource.Channel,
          errorMessage: "channel error",
          errorType: "UNCLASSIFIED",
        },
      ];

      vi.mocked(mockDeadLetterStorage.list).mockResolvedValue({
        results: persistedRecords,
        options: { cursor: "0", limit: 100 },
      });

      const remoteRecords: RemoteRecord[] = [
        {
          id: "channel1",
          name: "remote1",
          collectionId: DriveCollectionId.forDrive("collection1"),
          channelConfig: {
            type: "internal",
            parameters: {},
          },
          filter: { documentId: [], scope: [], branch: "main" },
          options: { sinceTimestampUtcMs: "0" },
          status: {
            push: { state: "idle", failureCount: 0 },
            pull: { state: "idle", failureCount: 0 },
          },
        },
      ];

      vi.mocked(mockRemoteStorage.list).mockResolvedValue(remoteRecords);

      await syncManager.startup();

      const addedSyncOp = vi.mocked(mockChannel.deadLetter.add).mock
        .calls[0][0];
      expect(addedSyncOp.status).toBe(SyncOperationStatus.Error);
      expect(addedSyncOp.error).toBeDefined();
      expect(addedSyncOp.error!.source).toBe(ChannelErrorSource.Channel);
    });
  });

  describe("dead letter eviction", () => {
    it("should evict oldest dead letters when exceeding maxDeadLettersPerRemote", async () => {
      const maxLimit = 3;
      const limitedSyncManager = new SyncManager(
        new ConsoleLogger(["SyncManager"]),
        mockRemoteStorage,
        mockCursorStorage,
        mockDeadLetterStorage,
        mockChannelFactory,
        mockOperationIndex,
        mockReactor,
        mockEventBus,
        DEFAULT_DRIVE_CONTAINER_TYPES,
        settledAtHead(),
        { maxDeadLettersPerRemote: maxLimit },
      );

      const ch = createTestChannel();
      vi.mocked(mockChannelFactory.instance).mockReturnValue(ch as any);
      vi.mocked(mockRemoteStorage.list).mockResolvedValue([]);

      await limitedSyncManager.startup();

      await limitedSyncManager.add(
        "remote-evict",
        DriveCollectionId.forDrive("collection1"),
        {
          type: "internal",
          parameters: {},
        },
      );

      // Grab the onAdded callback
      const onAddedCalls = vi.mocked(ch.deadLetter.onAdded).mock.calls;
      const deadLetterCb = onAddedCalls[onAddedCalls.length - 1][0];

      // Simulate 5 dead letters being added (exceeding limit of 3)
      const syncOps: SyncOperation[] = [];
      for (let i = 0; i < 5; i++) {
        const syncOp = new SyncOperation(
          `dl-${i}`,
          `job-${i}`,
          [],
          "remote-evict",
          `doc-${i}`,
          ["global"],
          "main",
          [],
        );
        const { ChannelError } = await import("../../../src/sync/errors.js");
        syncOp.failed(
          new ChannelError(ChannelErrorSource.Inbox, new Error(`error-${i}`)),
        );
        syncOps.push(syncOp);
      }

      // Mock items to return these 5 items
      Object.defineProperty(ch.deadLetter, "items", {
        get: () => syncOps,
        configurable: true,
      });

      deadLetterCb(syncOps);
      await new Promise((r) => setTimeout(r, 10));

      // Should evict oldest 2 items (5 - 3 = 2)
      expect(ch.deadLetter.remove).toHaveBeenCalledWith(syncOps[0], syncOps[1]);
    });

    it("should not touch storage during eviction (memory-only)", async () => {
      const maxLimit = 2;
      const limitedSyncManager = new SyncManager(
        new ConsoleLogger(["SyncManager"]),
        mockRemoteStorage,
        mockCursorStorage,
        mockDeadLetterStorage,
        mockChannelFactory,
        mockOperationIndex,
        mockReactor,
        mockEventBus,
        DEFAULT_DRIVE_CONTAINER_TYPES,
        settledAtHead(),
        { maxDeadLettersPerRemote: maxLimit },
      );

      const ch = createTestChannel();
      vi.mocked(mockChannelFactory.instance).mockReturnValue(ch as any);
      vi.mocked(mockRemoteStorage.list).mockResolvedValue([]);

      await limitedSyncManager.startup();

      await limitedSyncManager.add(
        "remote-evict-2",
        DriveCollectionId.forDrive("collection1"),
        {
          type: "internal",
          parameters: {},
        },
      );

      const onAddedCalls = vi.mocked(ch.deadLetter.onAdded).mock.calls;
      const deadLetterCb = onAddedCalls[onAddedCalls.length - 1][0];

      const syncOps: SyncOperation[] = [];
      for (let i = 0; i < 4; i++) {
        const syncOp = new SyncOperation(
          `dl-${i}`,
          `job-${i}`,
          [],
          "remote-evict-2",
          `doc-${i}`,
          ["global"],
          "main",
          [],
        );
        const { ChannelError } = await import("../../../src/sync/errors.js");
        syncOp.failed(
          new ChannelError(ChannelErrorSource.Inbox, new Error(`error-${i}`)),
        );
        syncOps.push(syncOp);
      }

      Object.defineProperty(ch.deadLetter, "items", {
        get: () => syncOps,
        configurable: true,
      });

      // Clear mock call counts before triggering callback
      vi.mocked(mockDeadLetterStorage.remove).mockClear();

      deadLetterCb(syncOps);
      await new Promise((r) => setTimeout(r, 10));

      // Storage remove should NOT be called - eviction is memory-only
      expect(mockDeadLetterStorage.remove).not.toHaveBeenCalled();
    });

    it("should not evict when dead letters are within limit", async () => {
      const maxLimit = 5;
      const limitedSyncManager = new SyncManager(
        new ConsoleLogger(["SyncManager"]),
        mockRemoteStorage,
        mockCursorStorage,
        mockDeadLetterStorage,
        mockChannelFactory,
        mockOperationIndex,
        mockReactor,
        mockEventBus,
        DEFAULT_DRIVE_CONTAINER_TYPES,
        settledAtHead(),
        { maxDeadLettersPerRemote: maxLimit },
      );

      const ch = createTestChannel();
      vi.mocked(mockChannelFactory.instance).mockReturnValue(ch as any);
      vi.mocked(mockRemoteStorage.list).mockResolvedValue([]);

      await limitedSyncManager.startup();

      await limitedSyncManager.add(
        "remote-no-evict",
        DriveCollectionId.forDrive("collection1"),
        {
          type: "internal",
          parameters: {},
        },
      );

      const onAddedCalls = vi.mocked(ch.deadLetter.onAdded).mock.calls;
      const deadLetterCb = onAddedCalls[onAddedCalls.length - 1][0];

      const syncOps: SyncOperation[] = [];
      for (let i = 0; i < 3; i++) {
        const syncOp = new SyncOperation(
          `dl-${i}`,
          `job-${i}`,
          [],
          "remote-no-evict",
          `doc-${i}`,
          ["global"],
          "main",
          [],
        );
        const { ChannelError } = await import("../../../src/sync/errors.js");
        syncOp.failed(
          new ChannelError(ChannelErrorSource.Inbox, new Error(`error-${i}`)),
        );
        syncOps.push(syncOp);
      }

      Object.defineProperty(ch.deadLetter, "items", {
        get: () => syncOps,
        configurable: true,
      });

      deadLetterCb(syncOps);
      await new Promise((r) => setTimeout(r, 10));

      // Should NOT call remove since 3 < 5
      expect(ch.deadLetter.remove).not.toHaveBeenCalled();
    });
  });

  describe("dead letter storage error resilience", () => {
    it("should swallow deadLetterStorage.add errors and continue", async () => {
      vi.mocked(mockDeadLetterStorage.add).mockRejectedValue(
        new Error("DB write failed"),
      );

      await syncManager.startup();

      const ch = createTestChannel();
      vi.mocked(mockChannelFactory.instance).mockReturnValue(ch as any);

      await syncManager.add(
        "remote-add-fail",
        DriveCollectionId.forDrive("collection1"),
        {
          type: "internal",
          parameters: {},
        },
      );

      const syncOp = new SyncOperation(
        "dl-add-fail-1",
        "dl-job-1",
        [],
        "remote-add-fail",
        "doc1",
        ["global"],
        "main",
        [
          {
            operation: {
              id: "op1",
              index: 0,
              skip: 0,
              hash: "h",
              timestampUtcMs: "1000",
              action: { type: "CREATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc1",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 1,
            },
          },
        ],
      );

      const { ChannelError } = await import("../../../src/sync/errors.js");
      syncOp.failed(
        new ChannelError(ChannelErrorSource.Inbox, new Error("test error")),
      );

      const onAddedCalls = vi.mocked(ch.deadLetter.onAdded).mock.calls;
      const deadLetterCb = onAddedCalls[onAddedCalls.length - 1][0];

      // Should not throw even though storage.add rejects
      deadLetterCb([syncOp]);
      await new Promise((r) => setTimeout(r, 50));

      expect(mockDeadLetterStorage.add).toHaveBeenCalled();
    });

    it("should continue startup when deadLetterStorage.list throws", async () => {
      vi.mocked(mockDeadLetterStorage.list).mockRejectedValue(
        new Error("DB read failed"),
      );

      const remoteRecords: RemoteRecord[] = [
        {
          id: "channel1",
          name: "remote1",
          collectionId: DriveCollectionId.forDrive("collection1"),
          channelConfig: { type: "internal", parameters: {} },
          filter: { documentId: [], scope: [], branch: "main" },
          options: { sinceTimestampUtcMs: "0" },
          status: {
            push: { state: "idle", failureCount: 0 },
            pull: { state: "idle", failureCount: 0 },
          },
        },
      ];

      vi.mocked(mockRemoteStorage.list).mockResolvedValue(remoteRecords);

      const ch = createTestChannel();
      vi.mocked(mockChannelFactory.instance).mockReturnValue(ch as any);

      // startup should not throw even though list fails
      await expect(syncManager.startup()).resolves.not.toThrow();

      // The dead letter mailbox should still be empty (no items loaded)
      expect(ch.deadLetter.add).not.toHaveBeenCalled();
    });

    it("should move failed inbox items to dead letter on reactor.load error", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      const loadFailChannel = {
        inbox: {
          items: [] as any[],
          add: vi.fn(),
          remove: vi.fn(),
          get: vi.fn(),
          onAdded: vi.fn(),
          onRemoved: vi.fn(),
          pause: vi.fn(),
          resume: vi.fn(),
          isPaused: vi.fn().mockReturnValue(false),
          flush: vi.fn(),
          advanceOrdinal: vi.fn(),
        },
        outbox: {
          items: [] as any[],
          add: vi.fn(),
          remove: vi.fn(),
          get: vi.fn(),
          onAdded: vi.fn(),
          onRemoved: vi.fn(),
          pause: vi.fn(),
          resume: vi.fn(),
          isPaused: vi.fn().mockReturnValue(false),
          flush: vi.fn(),
          advanceOrdinal: vi.fn(),
        },
        deadLetter: {
          items: [] as any[],
          add: vi.fn(),
          remove: vi.fn(),
          get: vi.fn(),
          onAdded: vi.fn(),
          onRemoved: vi.fn(),
          pause: vi.fn(),
          resume: vi.fn(),
          isPaused: vi.fn().mockReturnValue(false),
          flush: vi.fn(),
          advanceOrdinal: vi.fn(),
        },
        init: vi.fn().mockResolvedValue(undefined),
        shutdown: vi.fn(),
        updateCursor: vi.fn(),
        getConnectionState: vi.fn().mockReturnValue({
          state: "connected",
          failureCount: 0,
          lastSuccessUtcMs: 0,
          lastFailureUtcMs: 0,
          pushBlocked: false,
          pushFailureCount: 0,
        }),
        onConnectionStateChange: vi.fn().mockReturnValue(() => {}),
        setLocalManifest: vi.fn(),
        onPeerManifest: vi.fn().mockReturnValue(() => {}),
        poller: {} as any,
        config: {} as any,
      } as any;

      vi.mocked(mockChannelFactory.instance).mockReturnValue(loadFailChannel);

      await syncManager.add(
        "remote-load-fail",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
        {
          documentId: [],
          scope: [],
          branch: "main",
        },
      );

      vi.mocked(mockReactor.load).mockRejectedValueOnce(
        new Error("Reactor load failed"),
      );

      const syncOp = new SyncOperation(
        "inbox-fail-1",
        "",
        [],
        "remote-load-fail",
        "doc1",
        ["global"],
        "main",
        [
          {
            operation: {
              id: "op1",
              index: 0,
              skip: 0,
              hash: "h",
              timestampUtcMs: "1000",
              action: { type: "CREATE", scope: "global" } as any,
            },
            context: {
              documentId: "doc1",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 1,
            },
          },
        ],
      );

      const inboxCb = vi.mocked(loadFailChannel.inbox.onAdded).mock.calls[0][0];
      inboxCb([syncOp]);

      await new Promise((r) => setTimeout(r, 100));

      expect(loadFailChannel.deadLetter.add).toHaveBeenCalledWith(syncOp);
      expect(loadFailChannel.inbox.remove).toHaveBeenCalledWith(syncOp);
    });
  });

  describe("per-document quarantine", () => {
    it("should quarantine document IDs when dead letters are added", async () => {
      await syncManager.startup();

      const remote = await syncManager.add(
        "remote-quarantine",
        DriveCollectionId.forDrive("col1"),
        {
          type: "internal",
          parameters: {},
        } as ChannelConfig,
      );

      const ch = remote.channel;
      const onAddedCalls = vi.mocked(ch.deadLetter.onAdded).mock.calls;
      const deadLetterCb = onAddedCalls[onAddedCalls.length - 1][0];

      const syncOp = new SyncOperation(
        "dl-1",
        "job-1",
        [],
        "remote-quarantine",
        "quarantined-doc",
        ["global"],
        "main",
        [],
      );
      syncOp.failed(
        new (await import("../../../src/sync/errors.js")).ChannelError(
          ChannelErrorSource.Inbox,
          new Error("test error"),
        ),
      );

      deadLetterCb([syncOp]);

      // Now set up outbox: operations for the quarantined doc should be filtered
      vi.mocked(mockOperationIndex.find).mockResolvedValueOnce(
        createFindResult([
          {
            id: "op-1",
            documentId: "quarantined-doc",
            scope: "global",
            branch: "main",
            ordinal: 10,
          },
          {
            id: "op-2",
            documentId: "healthy-doc",
            scope: "global",
            branch: "main",
            ordinal: 11,
          },
        ]),
      );

      vi.mocked(
        mockOperationIndex.getCollectionsForDocuments,
      ).mockResolvedValue({
        "quarantined-doc": ["drive.main.col1"],
        "healthy-doc": ["drive.main.col1"],
      });

      // Trigger updateOutbox via a write-ready event
      await emitWriteReady({
        jobId: "j1",
        operations: [
          {
            operation: {
              index: 0,
              skip: 0,
              id: "op-2",
              hash: "h",
              timestampUtcMs: "1000",
              action: { type: "CREATE", scope: "global" },
            },
            context: {
              documentId: "healthy-doc",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 11,
            },
          },
        ],
        collectionMemberships: {
          "healthy-doc": ["drive.main.col1"],
          "quarantined-doc": ["drive.main.col1"],
        },
        jobMeta: { batchId: "batch-1", batchJobIds: ["j1"] },
      });

      // Only healthy-doc should be in outbox (quarantined-doc filtered out)
      const addedOps = vi.mocked(ch.outbox.add).mock.calls.flat();
      const outboxDocIds = addedOps.map((op: SyncOperation) => op.documentId);
      expect(outboxDocIds).toContain("healthy-doc");
      expect(outboxDocIds).not.toContain("quarantined-doc");
    });

    /**
     * A held auth operation is deliberately not a quarantine: reconciling the two
     * policies needs the traffic one would stop, and nothing ever clears one.
     */
    it("does not quarantine a document whose dead letter is a held auth operation", async () => {
      await syncManager.startup();

      const remote = await syncManager.add(
        "remote-held-auth",
        DriveCollectionId.forDrive("col1"),
        {
          type: "internal",
          parameters: {},
        } as ChannelConfig,
      );

      const ch = remote.channel;
      const onAddedCalls = vi.mocked(ch.deadLetter.onAdded).mock.calls;
      const deadLetterCb = onAddedCalls[onAddedCalls.length - 1][0];

      const syncOp = new SyncOperation(
        "dl-held",
        "job-held",
        [],
        "remote-held-auth",
        "held-doc",
        ["auth"],
        "main",
        [],
      );
      const { AuthTimestampNotMonotonicError } =
        await import("../../../src/shared/errors.js");
      syncOp.failed(
        new (await import("../../../src/sync/errors.js")).ChannelError(
          ChannelErrorSource.Inbox,
          new AuthTimestampNotMonotonicError(
            "held-doc",
            "main",
            "2026-01-01T00:00:01.000Z",
            "2026-01-01T00:00:02.000Z",
          ),
        ),
      );

      deadLetterCb([syncOp]);

      vi.mocked(mockOperationIndex.find).mockResolvedValueOnce(
        createFindResult([
          {
            id: "op-held",
            documentId: "held-doc",
            scope: "global",
            branch: "main",
            ordinal: 20,
          },
        ]),
      );
      vi.mocked(
        mockOperationIndex.getCollectionsForDocuments,
      ).mockResolvedValue({ "held-doc": ["drive.main.col1"] });

      await emitWriteReady({
        jobId: "j-held",
        operations: [
          {
            operation: {
              index: 0,
              skip: 0,
              id: "op-held",
              hash: "h",
              timestampUtcMs: "1000",
              action: { type: "CREATE", scope: "global" },
            },
            context: {
              documentId: "held-doc",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 20,
            },
          },
        ],
        collectionMemberships: { "held-doc": ["drive.main.col1"] },
        jobMeta: { batchId: "batch-held", batchJobIds: ["j-held"] },
      });

      // Keeps syncing, so the held policy can be reconciled.
      const addedOps = vi.mocked(ch.outbox.add).mock.calls.flat();
      expect(addedOps.map((op: SyncOperation) => op.documentId)).toContain(
        "held-doc",
      );
    });

    it("records the classification on the persisted dead letter", async () => {
      await syncManager.startup();

      const remote = await syncManager.add(
        "remote-classified",
        DriveCollectionId.forDrive("col1"),
        { type: "internal", parameters: {} } as ChannelConfig,
      );

      const onAddedCalls = vi.mocked(remote.channel.deadLetter.onAdded).mock
        .calls;
      const deadLetterCb = onAddedCalls[onAddedCalls.length - 1][0];

      const syncOp = new SyncOperation(
        "dl-classified",
        "job-classified",
        [],
        "remote-classified",
        "classified-doc",
        ["auth"],
        "main",
        [],
      );
      const { AuthTimestampNotMonotonicError } =
        await import("../../../src/shared/errors.js");
      syncOp.failed(
        new (await import("../../../src/sync/errors.js")).ChannelError(
          ChannelErrorSource.Inbox,
          new AuthTimestampNotMonotonicError(
            "classified-doc",
            "main",
            "2026-01-01T00:00:01.000Z",
            "2026-01-01T00:00:02.000Z",
          ),
        ),
      );

      deadLetterCb([syncOp]);
      await vi.waitFor(() =>
        expect(mockDeadLetterStorage.add).toHaveBeenCalled(),
      );

      expect(mockDeadLetterStorage.add).toHaveBeenCalledWith(
        expect.objectContaining({
          documentId: "classified-doc",
          errorType: "AUTH_TIMESTAMP_NOT_MONOTONIC",
        }),
      );
    });

    it("should filter quarantined docs in handleInboxAdded", async () => {
      await syncManager.startup();

      const remote = await syncManager.add(
        "remote-inbox-quarantine",
        DriveCollectionId.forDrive("col1"),
        {
          type: "internal",
          parameters: {},
        } as ChannelConfig,
      );

      const ch = remote.channel;

      // First, add a dead letter to quarantine "quarantined-doc"
      const onAddedCalls = vi.mocked(ch.deadLetter.onAdded).mock.calls;
      const deadLetterCb = onAddedCalls[onAddedCalls.length - 1][0];

      const dlOp = new SyncOperation(
        "dl-1",
        "job-1",
        [],
        "remote-inbox-quarantine",
        "quarantined-doc",
        ["global"],
        "main",
        [],
      );
      dlOp.failed(
        new (await import("../../../src/sync/errors.js")).ChannelError(
          ChannelErrorSource.Inbox,
          new Error("test error"),
        ),
      );
      deadLetterCb([dlOp]);

      // Now trigger inbox with a quarantined and a healthy doc
      const inboxCb = vi.mocked(ch.inbox.onAdded).mock.calls[0][0];

      const quarantinedInbox = new SyncOperation(
        "inbox-1",
        "",
        [],
        "remote-inbox-quarantine",
        "quarantined-doc",
        ["global"],
        "main",
        [
          {
            operation: {
              index: 0,
              skip: 0,
              id: "op-q",
              hash: "h",
              timestampUtcMs: "1000",
              action: { type: "CREATE", scope: "global" } as any,
            },
            context: {
              documentId: "quarantined-doc",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 1,
            },
          },
        ],
      );

      const healthyInbox = new SyncOperation(
        "inbox-2",
        "",
        [],
        "remote-inbox-quarantine",
        "healthy-doc",
        ["global"],
        "main",
        [
          {
            operation: {
              index: 0,
              skip: 0,
              id: "op-h",
              hash: "h",
              timestampUtcMs: "1000",
              action: { type: "CREATE", scope: "global" } as any,
            },
            context: {
              documentId: "healthy-doc",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 1,
            },
          },
        ],
      );

      inboxCb([quarantinedInbox, healthyInbox]);

      await new Promise((r) => setTimeout(r, 100));

      // Only the healthy doc should have been loaded
      expect(mockReactor.load).toHaveBeenCalledTimes(1);
      expect(mockReactor.load).toHaveBeenCalledWith(
        "healthy-doc",
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.anything(),
      );
    });

    it("should share quarantine across all remotes", async () => {
      await syncManager.startup();

      const remote1 = await syncManager.add(
        "remote-share-1",
        DriveCollectionId.forDrive("col1"),
        {
          type: "internal",
          parameters: {},
        } as ChannelConfig,
      );

      // Create a second channel mock for the second remote
      const channel2 = createTestChannel();
      vi.mocked(mockChannelFactory.instance).mockReturnValueOnce(
        channel2 as any,
      );

      const remote2 = await syncManager.add(
        "remote-share-2",
        DriveCollectionId.forDrive("col1"),
        {
          type: "internal",
          parameters: {},
        } as ChannelConfig,
      );

      // Quarantine a doc via remote1's dead letter
      const ch1 = remote1.channel;
      const dlCb1 = vi.mocked(ch1.deadLetter.onAdded).mock.calls[
        vi.mocked(ch1.deadLetter.onAdded).mock.calls.length - 1
      ][0];

      const dlOp = new SyncOperation(
        "dl-shared",
        "job-shared",
        [],
        "remote-share-1",
        "shared-quarantine-doc",
        ["global"],
        "main",
        [],
      );
      dlOp.failed(
        new (await import("../../../src/sync/errors.js")).ChannelError(
          ChannelErrorSource.Inbox,
          new Error("test error"),
        ),
      );
      dlCb1([dlOp]);

      // Now trigger inbox on remote2 with the quarantined doc
      const ch2 = remote2.channel;
      const inboxCb2 = vi.mocked(ch2.inbox.onAdded).mock.calls[0][0];

      const quarantinedInbox = new SyncOperation(
        "inbox-shared",
        "",
        [],
        "remote-share-2",
        "shared-quarantine-doc",
        ["global"],
        "main",
        [
          {
            operation: {
              index: 0,
              skip: 0,
              id: "op-shared",
              hash: "h",
              timestampUtcMs: "1000",
              action: { type: "CREATE", scope: "global" } as any,
            },
            context: {
              documentId: "shared-quarantine-doc",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 1,
            },
          },
        ],
      );

      inboxCb2([quarantinedInbox]);
      await new Promise((r) => setTimeout(r, 100));

      // Should NOT have loaded the quarantined doc
      expect(mockReactor.load).not.toHaveBeenCalledWith(
        "shared-quarantine-doc",
        expect.anything(),
        expect.anything(),
        expect.anything(),
        expect.anything(),
      );
    });

    it("should populate quarantine set from storage on startup", async () => {
      vi.mocked(
        mockDeadLetterStorage.listQuarantinedDocumentIds,
      ).mockResolvedValue(["persisted-quarantine-doc"]);

      await syncManager.startup();

      const remote = await syncManager.add(
        "remote-startup-q",
        DriveCollectionId.forDrive("col1"),
        {
          type: "internal",
          parameters: {},
        } as ChannelConfig,
      );

      // Trigger inbox with the quarantined doc
      const ch = remote.channel;
      const inboxCb = vi.mocked(ch.inbox.onAdded).mock.calls[0][0];

      const quarantinedInbox = new SyncOperation(
        "inbox-startup",
        "",
        [],
        "remote-startup-q",
        "persisted-quarantine-doc",
        ["global"],
        "main",
        [
          {
            operation: {
              index: 0,
              skip: 0,
              id: "op-startup",
              hash: "h",
              timestampUtcMs: "1000",
              action: { type: "CREATE", scope: "global" } as any,
            },
            context: {
              documentId: "persisted-quarantine-doc",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 1,
            },
          },
        ],
      );

      inboxCb([quarantinedInbox]);
      await new Promise((r) => setTimeout(r, 100));

      // Should NOT have loaded the quarantined doc
      expect(mockReactor.load).not.toHaveBeenCalled();
    });

    it("should advance outbox ordinal past quarantined-only operations", async () => {
      await syncManager.startup();

      const remote = await syncManager.add(
        "remote-advance",
        DriveCollectionId.forDrive("col1"),
        {
          type: "internal",
          parameters: {},
        } as ChannelConfig,
      );

      const ch = remote.channel;

      // Quarantine a doc
      const dlCb = vi.mocked(ch.deadLetter.onAdded).mock.calls[
        vi.mocked(ch.deadLetter.onAdded).mock.calls.length - 1
      ][0];

      const dlOp = new SyncOperation(
        "dl-adv",
        "job-adv",
        [],
        "remote-advance",
        "quarantined-doc",
        ["global"],
        "main",
        [],
      );
      dlOp.failed(
        new (await import("../../../src/sync/errors.js")).ChannelError(
          ChannelErrorSource.Inbox,
          new Error("test error"),
        ),
      );
      dlCb([dlOp]);

      // Mock index to return only quarantined-doc ops at ordinal 15
      vi.mocked(mockOperationIndex.find).mockResolvedValueOnce(
        createFindResult([
          {
            id: "op-q1",
            documentId: "quarantined-doc",
            scope: "global",
            branch: "main",
            ordinal: 15,
          },
        ]),
      );

      vi.mocked(
        mockOperationIndex.getCollectionsForDocuments,
      ).mockResolvedValue({
        "quarantined-doc": ["drive.main.col1"],
      });

      // Clear any prior outbox.add calls from backfill
      vi.mocked(ch.outbox.add).mockClear();

      await emitWriteReady({
        jobId: "j-adv",
        operations: [
          {
            operation: {
              index: 0,
              skip: 0,
              id: "op-q1",
              hash: "h",
              timestampUtcMs: "1000",
              action: { type: "CREATE", scope: "global" },
            },
            context: {
              documentId: "quarantined-doc",
              documentType: "test",
              scope: "global",
              branch: "main",
              ordinal: 15,
            },
          },
        ],
        collectionMemberships: { "quarantined-doc": ["drive.main.col1"] },
        jobMeta: { batchId: "batch-adv", batchJobIds: ["j-adv"] },
      });

      // outbox.add should NOT have been called (all ops quarantined)
      expect(ch.outbox.add).not.toHaveBeenCalled();
      // But latestOrdinal should have advanced past the quarantined ops
      expect(ch.outbox.latestOrdinal).toBe(15);
    });
  });

  describe("paginated backfill", () => {
    it("should fetch all pages when backfilling operations", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      const page2 = createFindResult([
        {
          id: "op3",
          documentId: "doc2",
          scope: "global",
          branch: "main",
          ordinal: 3,
        },
      ]);

      const page1 = createFindResult(
        [
          {
            id: "op1",
            documentId: "doc1",
            scope: "global",
            branch: "main",
            ordinal: 1,
          },
          {
            id: "op2",
            documentId: "doc1",
            scope: "global",
            branch: "main",
            ordinal: 2,
          },
        ],
        () => Promise.resolve(page2),
      );

      vi.mocked(mockOperationIndex.find).mockResolvedValueOnce(page1);

      await syncManager.add(
        "remote-paged",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
        {
          documentId: [],
          scope: [],
          branch: "main",
        },
      );

      // backfill runs asynchronously after add() returns
      await vi.waitFor(() => {
        expect(mockChannel.outbox.add).toHaveBeenCalledTimes(2);
      });

      // All 3 operations should reach the outbox
      const allSyncOps = vi
        .mocked(mockChannel.outbox.add)
        .mock.calls.flatMap((args) => args);
      const allOpIds = allSyncOps.flatMap((syncOp: any) =>
        syncOp.operations.map((op: OperationWithContext) => op.operation.id),
      );
      expect(allOpIds).toContain("op1");
      expect(allOpIds).toContain("op2");
      expect(allOpIds).toContain("op3");
    });

    it("should maintain dependency chain across pages for separate-scope batches on the same doc", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      // page1 has a doc1/global op, page2 has a doc1/document op. The outbox
      // carry pattern prepends page1's tail onto page2 before batching, so
      // both ops batch together in one emit, producing two SyncOps (one per
      // scope) whose dependency chain links them.
      const page2 = createFindResult([
        {
          id: "op2",
          documentId: "doc1",
          scope: "document",
          branch: "main",
          ordinal: 2,
        },
      ]);

      const page1 = createFindResult(
        [
          {
            id: "op1",
            documentId: "doc1",
            scope: "global",
            branch: "main",
            ordinal: 1,
          },
        ],
        () => Promise.resolve(page2),
      );

      vi.mocked(mockOperationIndex.find).mockResolvedValueOnce(page1);

      const addedSyncOps: any[] = [];
      vi.mocked(mockChannel.outbox.add).mockImplementation(
        (...syncOps: any[]) => {
          addedSyncOps.push(...syncOps);
        },
      );

      await syncManager.add(
        "remote-deps",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
        {
          documentId: [],
          scope: [],
          branch: "main",
        },
      );

      // backfill runs asynchronously after add() returns
      await vi.waitFor(() => {
        expect(addedSyncOps).toHaveLength(2);
      });
      // First SyncOp has no dependencies; second SyncOp (same doc) depends on it.
      expect(addedSyncOps[0].jobDependencies).toEqual([]);
      expect(addedSyncOps[1].jobDependencies).toEqual([addedSyncOps[0].jobId]);
    });

    it("should track maxOrdinal across all pages", async () => {
      await syncManager.startup();

      const channelConfig: ChannelConfig = {
        type: "internal",
        parameters: {},
      };

      const page2 = createFindResult([
        {
          id: "op3",
          documentId: "doc2",
          scope: "global",
          branch: "main",
          ordinal: 30,
        },
      ]);

      const page1 = createFindResult(
        [
          {
            id: "op1",
            documentId: "doc1",
            scope: "global",
            branch: "main",
            ordinal: 10,
          },
          {
            id: "op2",
            documentId: "doc1",
            scope: "global",
            branch: "main",
            ordinal: 20,
          },
        ],
        () => Promise.resolve(page2),
      );

      vi.mocked(mockOperationIndex.find).mockResolvedValueOnce(page1);

      await syncManager.add(
        "remote-ordinal",
        DriveCollectionId.forDrive("collection1"),
        channelConfig,
        {
          documentId: [],
          scope: [],
          branch: "main",
        },
      );

      // backfill runs asynchronously after add() returns
      await vi.waitFor(() => {
        expect(mockChannel.outbox.advanceOrdinal).toHaveBeenCalledWith(30);
      });
    });
  });

  describe("remote persistence", () => {
    const sessionOptions = {
      sinceTimestampUtcMs: "0",
      persistence: RemotePersistence.Session,
    };

    it("should write a session-scoped remote so its rows have a parent", async () => {
      await syncManager.add(
        "local:peer-b:drive-1",
        DriveCollectionId.forDrive("drive-1"),
        { type: "local", parameters: { peerId: "peer-b" } },
        { documentId: [], scope: [], branch: "" },
        sessionOptions,
      );

      expect(mockRemoteStorage.upsert).toHaveBeenCalledWith(
        expect.objectContaining({
          name: "local:peer-b:drive-1",
          options: expect.objectContaining({
            persistence: RemotePersistence.Session,
          }),
        }),
      );
    });

    it("should remove a session-scoped remote at the next startup instead of rehydrating it", async () => {
      const stored = new Map<string, RemoteRecord>();
      vi.mocked(mockRemoteStorage.upsert).mockImplementation((record) => {
        stored.set(record.name, record);
        return Promise.resolve();
      });
      vi.mocked(mockRemoteStorage.list).mockImplementation(() =>
        Promise.resolve([...stored.values()]),
      );
      vi.mocked(mockRemoteStorage.remove).mockImplementation((name) => {
        stored.delete(name);
        return Promise.resolve();
      });

      await syncManager.add(
        "local:peer-b:drive-1",
        DriveCollectionId.forDrive("drive-1"),
        { type: "local", parameters: { peerId: "peer-b" } },
        { documentId: [], scope: [], branch: "" },
        sessionOptions,
      );
      await syncManager.add(
        "durable-remote",
        DriveCollectionId.forDrive("drive-1"),
        { type: "internal", parameters: {} },
      );

      const instance = vi.fn<IChannelFactory["instance"]>(() => mockChannel);
      const restarted = new SyncManager(
        new ConsoleLogger(["SyncManager"]),
        mockRemoteStorage,
        mockCursorStorage,
        mockDeadLetterStorage,
        { instance },
        mockOperationIndex,
        mockReactor,
        mockEventBus,
        DEFAULT_DRIVE_CONTAINER_TYPES,
        settledAtHead(),
      );

      await expect(restarted.startup()).resolves.toBeUndefined();
      expect(restarted.list().map((r) => r.meta.name)).toEqual([
        "durable-remote",
      ]);
      expect(instance.mock.calls.map((call) => call[1])).toEqual([
        "durable-remote",
      ]);
      expect([...stored.keys()]).toEqual(["durable-remote"]);
      expect(mockCursorStorage.remove).toHaveBeenCalledWith(
        "local:peer-b:drive-1",
      );
      restarted.shutdown();
    });

    it("should not quarantine a document whose only dead letter was a purged session remote's", async () => {
      const stored = new Map<string, RemoteRecord>();
      const deadLetters = new Map<string, string[]>([
        ["local:peer-b:drive-1", ["session-quarantined-doc"]],
      ]);
      vi.mocked(mockRemoteStorage.upsert).mockImplementation((record) => {
        stored.set(record.name, record);
        return Promise.resolve();
      });
      vi.mocked(mockRemoteStorage.list).mockImplementation(() =>
        Promise.resolve([...stored.values()]),
      );
      // sync_dead_letters cascades from sync_remotes.
      vi.mocked(mockRemoteStorage.remove).mockImplementation((name) => {
        stored.delete(name);
        deadLetters.delete(name);
        return Promise.resolve();
      });
      vi.mocked(
        mockDeadLetterStorage.listQuarantinedDocumentIds,
      ).mockImplementation(() =>
        Promise.resolve([...new Set([...deadLetters.values()].flat())]),
      );

      await syncManager.add(
        "local:peer-b:drive-1",
        DriveCollectionId.forDrive("drive-1"),
        { type: "local", parameters: { peerId: "peer-b" } },
        { documentId: [], scope: [], branch: "" },
        sessionOptions,
      );
      await syncManager.add(
        "durable-remote",
        DriveCollectionId.forDrive("drive-1"),
        { type: "internal", parameters: {} },
      );

      const channel = {
        ...mockChannel,
        inbox: createMockMailbox(),
        outbox: createMockMailbox(),
        deadLetter: createMockMailbox(),
      } as IChannel;
      const restarted = new SyncManager(
        new ConsoleLogger(["SyncManager"]),
        mockRemoteStorage,
        mockCursorStorage,
        mockDeadLetterStorage,
        { instance: () => channel },
        mockOperationIndex,
        mockReactor,
        mockEventBus,
        DEFAULT_DRIVE_CONTAINER_TYPES,
        settledAtHead(),
      );
      await restarted.startup();
      vi.mocked(mockReactor.load).mockClear();

      const inboxCb = vi.mocked(channel.inbox.onAdded).mock.calls[0][0];
      inboxCb([
        new SyncOperation(
          "inbox-after-restart",
          "",
          [],
          "durable-remote",
          "session-quarantined-doc",
          ["global"],
          "main",
          [
            {
              operation: {
                index: 0,
                skip: 0,
                id: "op-after-restart",
                hash: "h",
                timestampUtcMs: "1000",
                action: { type: "CREATE", scope: "global" } as any,
              },
              context: {
                documentId: "session-quarantined-doc",
                documentType: "test",
                scope: "global",
                branch: "main",
                ordinal: 1,
              },
            },
          ],
        ),
      ]);

      await vi.waitFor(() => {
        expect(mockReactor.load).toHaveBeenCalledWith(
          "session-quarantined-doc",
          expect.anything(),
          expect.anything(),
          expect.anything(),
          expect.anything(),
        );
      });
      restarted.shutdown();
    });

    it("should persist a remote by default", async () => {
      await syncManager.add(
        "durable-remote",
        DriveCollectionId.forDrive("drive-1"),
        { type: "internal", parameters: {} },
      );

      expect(mockRemoteStorage.upsert).toHaveBeenCalledWith(
        expect.objectContaining({ name: "durable-remote" }),
      );
    });

    it("should leave no record when the factory rejects the config", async () => {
      vi.mocked(mockChannelFactory.instance).mockImplementation((): any => {
        throw new Error('This reactor has no "gql" channel factory');
      });

      await expect(
        syncManager.add("bad-remote", DriveCollectionId.forDrive("drive-1"), {
          type: "gql",
          parameters: { url: "https://example.test/graphql" },
        }),
      ).rejects.toThrow('This reactor has no "gql" channel factory');

      expect(mockRemoteStorage.upsert).not.toHaveBeenCalled();
      expect(syncManager.list()).toHaveLength(0);
    });
  });
});
