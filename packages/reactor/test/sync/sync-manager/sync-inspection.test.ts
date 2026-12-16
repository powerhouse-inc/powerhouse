import { afterEach, describe, expect, it } from "vitest";
import { DriveCollectionId } from "../../../src/cache/operation-index-types.js";
import { ReactorBuilder } from "../../../src/core/reactor-builder.js";
import type { InProcessReactorModule } from "../../../src/core/types.js";
import type { ISyncCursorStorage } from "../../../src/storage/interfaces.js";
import type { IChannelFactory } from "../../../src/sync/interfaces.js";
import {
  GraphQLRequestError,
  InvalidDeadLetterCursorError,
} from "../../../src/sync/errors.js";
import { SyncBuilder } from "../../../src/sync/sync-builder.js";
import {
  ChannelErrorSource,
  type ChannelConfig,
} from "../../../src/sync/types.js";
import { TestChannel } from "../channels/test-channel.js";

describe("sync inspection", () => {
  let module: InProcessReactorModule | undefined;

  afterEach(() => {
    module?.reactor.kill();
    module = undefined;
  });

  async function build(
    maxDeadLetters?: number,
  ): Promise<InProcessReactorModule> {
    const channelFactory: IChannelFactory = {
      instance: (
        remoteId: string,
        remoteName: string,
        _config: ChannelConfig,
        cursorStorage: ISyncCursorStorage,
      ) => new TestChannel(remoteId, remoteName, cursorStorage, () => {}),
    };
    module = await new ReactorBuilder()
      .withSync(
        maxDeadLetters === undefined
          ? new SyncBuilder().withChannelFactory(channelFactory)
          : new SyncBuilder()
              .withChannelFactory(channelFactory)
              .withMaxDeadLettersPerRemote(maxDeadLetters),
      )
      .buildModule();
    return module;
  }

  it("exposes the in-process sync manager as the module's sync inspector", async () => {
    const built = await build();
    expect(built.syncModule?.syncInspector).toBe(built.syncModule?.syncManager);
  });

  it("inspects a remote's cursors, depths and connection health", async () => {
    const built = await build();
    const sync = built.syncModule!;
    await sync.syncManager.add("peer", DriveCollectionId.forDrive("drive-1"), {
      type: "test",
      parameters: {},
    });
    await sync.cursorStorage.upsert({
      remoteName: "peer",
      cursorType: "inbox",
      cursorOrdinal: 7,
      lastSyncedAtUtcMs: 1000,
    });

    const inspection = await sync.syncInspector!.inspectRemote("peer");
    expect(inspection).toMatchObject({
      remoteName: "peer",
      inboxCursor: {
        cursorType: "inbox",
        cursorOrdinal: 7,
        lastSyncedAtUtcMs: 1000,
      },
      outboxCursor: { cursorType: "outbox", cursorOrdinal: 0 },
      mailboxDepths: { inbox: 0, outbox: 0, deadLetter: 0 },
      connection: { neverSucceeded: true, stalenessMs: undefined },
    });
    expect(await sync.syncInspector!.inspectRemotes()).toHaveLength(1);
    await expect(sync.syncInspector!.inspectRemote("nope")).rejects.toThrow();
  });

  it("pages a remote's dead letters", async () => {
    const built = await build();
    const sync = built.syncModule!;
    await sync.syncManager.add("peer", DriveCollectionId.forDrive("drive-1"), {
      type: "test",
      parameters: {},
    });
    for (const id of ["a", "b", "c"]) {
      await sync.deadLetterStorage.add({
        id,
        jobId: `job-${id}`,
        jobDependencies: [],
        remoteName: "peer",
        documentId: "doc",
        scopes: ["global"],
        branch: "main",
        operations: [],
        errorSource: ChannelErrorSource.Inbox,
        errorMessage: "failed",
        errorType: "LIBRARY_ERROR",
      });
    }

    const first = await sync.syncInspector!.listDeadLetters(
      "peer",
      undefined,
      2,
    );
    expect(first.results).toHaveLength(2);
    expect(first.nextCursor).toBeDefined();
    const rest = await sync.syncInspector!.listDeadLetters(
      "peer",
      first.nextCursor,
      2,
    );
    expect(rest.results).toHaveLength(1);
    expect(rest.nextCursor).toBeUndefined();
  });

  async function withDeadLetters(count: number, maxDeadLetters?: number) {
    const built = await build(maxDeadLetters);
    const sync = built.syncModule!;
    await sync.syncManager.add("peer", DriveCollectionId.forDrive("drive-1"), {
      type: "test",
      parameters: {},
    });
    for (let i = 0; i < count; i++) {
      await sync.deadLetterStorage.add({
        id: `dl-${i}`,
        jobId: `job-${i}`,
        jobDependencies: [],
        remoteName: "peer",
        documentId: "doc",
        scopes: ["global"],
        branch: "main",
        operations: [],
        errorSource: ChannelErrorSource.Inbox,
        errorMessage: "failed",
        errorType: "LIBRARY_ERROR",
      });
    }
    return sync.syncInspector!;
  }

  it.each([0, -5])(
    "clamps a dead-letter limit of %i to one row, still pageable",
    async (limit) => {
      const inspector = await withDeadLetters(3);
      const page = await inspector.listDeadLetters("peer", undefined, limit);
      expect(page.results).toHaveLength(1);
      expect(page.nextCursor).toBe("1");
    },
  );

  it("clamps a dead-letter limit above the per-remote maximum", async () => {
    const inspector = await withDeadLetters(3, 2);
    const page = await inspector.listDeadLetters("peer", undefined, 1e9);
    expect(page.results).toHaveLength(2);
    expect(page.nextCursor).toBe("2");
  });

  it("reads an empty dead-letter cursor as the first page", async () => {
    const inspector = await withDeadLetters(3);
    const page = await inspector.listDeadLetters("peer", "", 2);
    expect(page.results).toHaveLength(2);
    expect(page.nextCursor).toBe("2");
  });

  it.each(["abc", "-1", "1.5", "100000000000000000000000"])(
    "rejects the dead-letter cursor %j",
    async (cursor) => {
      const inspector = await withDeadLetters(1);
      await expect(
        inspector.listDeadLetters("peer", cursor, 10),
      ).rejects.toThrow(InvalidDeadLetterCursorError);
    },
  );
});

describe("sync inspection of remotes that did not connect", () => {
  let module: InProcessReactorModule | undefined;
  /** By remote name: what that remote's channel init rejects with. */
  const failures = new Map<string, Error>();
  const gql = (url: string): ChannelConfig => ({
    type: "gql",
    parameters: { url },
  });

  afterEach(() => {
    module?.reactor.kill();
    module = undefined;
    failures.clear();
  });

  async function build(): Promise<InProcessReactorModule> {
    const channelFactory: IChannelFactory = {
      instance: (
        remoteId: string,
        remoteName: string,
        _config: ChannelConfig,
        cursorStorage: ISyncCursorStorage,
      ) => {
        const channel = new TestChannel(
          remoteId,
          remoteName,
          cursorStorage,
          () => {},
        );
        const failure = failures.get(remoteName);
        if (failure) channel.init = () => Promise.reject(failure);
        return channel;
      },
    };
    module = await new ReactorBuilder()
      .withSync(new SyncBuilder().withChannelFactory(channelFactory))
      .buildModule();
    return module;
  }

  it("lists a remote refused at its first contact as an error that requires auth", async () => {
    const sync = (await build()).syncModule!;
    failures.set("refused", new GraphQLRequestError("HTTP 401", "http", 401));

    await expect(
      sync.syncManager.add(
        "refused",
        DriveCollectionId.forDrive("drive-1"),
        gql("http://peer/graphql/r"),
      ),
    ).rejects.toThrow("HTTP 401");

    expect(sync.syncManager.list()).toEqual([]);
    const [inspection] = await sync.syncInspector!.inspectRemotes();
    expect(inspection).toMatchObject({
      remoteName: "refused",
      mailboxDepths: { inbox: 0, outbox: 0, deadLetter: 0 },
      connection: { snapshot: { state: "error", requiresAuth: true } },
      unconnected: {
        collectionId: DriveCollectionId.forDrive("drive-1").key,
        channelType: "gql",
        url: "http://peer/graphql/r",
        error: "HTTP 401",
      },
    });
    expect(await sync.syncInspector!.inspectRemote("refused")).toEqual(
      inspection,
    );
  });

  it("lists an unreachable remote as an error that does not require auth", async () => {
    const sync = (await build()).syncModule!;
    failures.set("away", new GraphQLRequestError("fetch failed", "network"));

    await expect(
      sync.syncManager.add(
        "away",
        DriveCollectionId.forDrive("drive-1"),
        gql("http://away/graphql/r"),
      ),
    ).rejects.toThrow("fetch failed");

    expect(await sync.syncInspector!.inspectRemote("away")).toMatchObject({
      connection: { snapshot: { state: "error", requiresAuth: false } },
      unconnected: { error: "fetch failed" },
    });
  });

  it("clears the entry when a re-add connects", async () => {
    const sync = (await build()).syncModule!;
    failures.set("peer", new GraphQLRequestError("HTTP 403", "http", 403));
    await expect(
      sync.syncManager.add(
        "peer",
        DriveCollectionId.forDrive("drive-1"),
        gql("http://peer/graphql/r"),
      ),
    ).rejects.toThrow();
    failures.delete("peer");

    await sync.syncManager.add(
      "peer",
      DriveCollectionId.forDrive("drive-1"),
      gql("http://peer/graphql/r"),
    );

    const inspections = await sync.syncInspector!.inspectRemotes();
    expect(inspections).toHaveLength(1);
    expect(inspections[0]?.unconnected).toBeUndefined();
    expect(sync.syncManager.list().map((r) => r.meta.name)).toEqual(["peer"]);
  });

  it("removes an unconnected remote and its stored record", async () => {
    const sync = (await build()).syncModule!;
    failures.set("refused", new GraphQLRequestError("HTTP 401", "http", 401));
    await expect(
      sync.syncManager.add(
        "refused",
        DriveCollectionId.forDrive("drive-1"),
        gql("http://peer/graphql/r"),
      ),
    ).rejects.toThrow();
    expect((await sync.remoteStorage.list()).map((r) => r.name)).toEqual([
      "refused",
    ]);

    await sync.syncManager.remove("refused");

    expect(await sync.remoteStorage.list()).toEqual([]);
    expect(await sync.syncInspector!.inspectRemotes()).toEqual([]);
    await expect(sync.syncManager.remove("refused")).rejects.toThrow(
      "Remote with name 'refused' does not exist",
    );
  });

  it("does not list a remote whose failure drops its record", async () => {
    const sync = (await build()).syncModule!;
    failures.set("broken", new Error("unusable config"));

    await expect(
      sync.syncManager.add(
        "broken",
        DriveCollectionId.forDrive("drive-1"),
        gql("http://peer/graphql/r"),
      ),
    ).rejects.toThrow("unusable config");

    expect(await sync.remoteStorage.list()).toEqual([]);
    expect(await sync.syncInspector!.inspectRemotes()).toEqual([]);
  });
});
