import { DriveCollectionId, type ISyncManager } from "@powerhousedao/reactor";
import { describe, expect, it, vi } from "vitest";
import {
  removeLegacyRemotes,
  RemoteDriveError,
  syncRemoteDrive,
  unsyncRemoteDrive,
} from "../src/sync-remote-drive.mjs";

const ENDPOINT = "http://labs.test/graphql/r";

type StubRemote = { name: string; driveId: string; url: string; type?: string };

/** A sync manager holding `remotes`; `add` and `remove` change it. */
function stubSyncManager(remotes: StubRemote[] = []) {
  const held = [...remotes];
  const manager = {
    list: () =>
      held.map((remote) => ({
        meta: {
          name: remote.name,
          collectionId: DriveCollectionId.forDrive(remote.driveId),
          channelConfig: {
            type: remote.type ?? "gql",
            parameters: { url: remote.url },
          },
        },
      })),
    add: vi.fn(
      (
        name: string,
        collectionId: DriveCollectionId,
        config: { parameters: { url: string } },
      ) => {
        held.push({
          name,
          driveId: collectionId.driveId,
          url: config.parameters.url,
        });
        return Promise.resolve();
      },
    ),
    remove: vi.fn((name: string) => {
      held.splice(
        held.findIndex((remote) => remote.name === name),
        1,
      );
      return Promise.resolve();
    }),
  };
  return { manager: manager as unknown as ISyncManager, held, spies: manager };
}

/** This switchboard holds `local`: id or slug → canonical id. */
function holding(local: Record<string, string>) {
  return {
    get: (identifier: string) =>
      identifier in local
        ? Promise.resolve({ header: { id: local[identifier]! } })
        : Promise.reject(new Error("Document not found")),
  };
}

const answering = (body: unknown, status = 200) =>
  vi.fn(() =>
    Promise.resolve(
      new Response(JSON.stringify(body), {
        status,
        headers: { "content-type": "application/json" },
      }),
    ),
  );

describe("which drive a URL binds", () => {
  it("refuses an answer for another drive than the URL names", async () => {
    const { manager, held } = stubSyncManager();

    const attempt = syncRemoteDrive(
      {
        syncManager: manager,
        client: holding({ mine: "mine" }),
        fetchFn: answering({ id: "mine", slug: "mine-too" }),
      },
      "http://labs.test/d/shared",
    );

    await expect(attempt).rejects.toBeInstanceOf(RemoteDriveError);
    await expect(attempt).rejects.toThrow('not the drive "shared"');
    expect(held).toEqual([]);
  });

  it("refuses to push a local drive the URL names only by slug", async () => {
    const { manager, held } = stubSyncManager();

    const attempt = syncRemoteDrive(
      {
        syncManager: manager,
        client: holding({ "drive-1": "drive-1" }),
        fetchFn: answering({ id: "drive-1", slug: "shared" }),
      },
      "http://labs.test/d/shared",
    );

    await expect(attempt).rejects.toThrow("http://labs.test/d/drive-1");
    expect(held).toEqual([]);
  });

  it("keeps syncing by slug through the remote it already has", async () => {
    const { manager } = stubSyncManager([
      { name: "remote-drive-drive-1", driveId: "drive-1", url: ENDPOINT },
    ]);

    const synced = await syncRemoteDrive(
      {
        syncManager: manager,
        client: holding({ "drive-1": "drive-1" }),
        fetchFn: answering({ id: "drive-1", slug: "shared" }),
      },
      "http://labs.test/d/shared",
    );

    expect(synced).toEqual({
      driveId: "drive-1",
      direction: "both",
      remoteName: "remote-drive-drive-1",
    });
  });

  it("gives up on a remote that does not answer in time, and says it may answer later", async () => {
    const { manager } = stubSyncManager();
    const stalled = vi.fn(
      (_url: string, init?: RequestInit) =>
        new Promise<Response>((_resolve, reject) => {
          // As fetch rejects when its timeout signal fires.
          init?.signal?.addEventListener("abort", () =>
            reject(
              Object.assign(new Error("timed out"), { name: "TimeoutError" }),
            ),
          );
        }),
    );

    const attempt = syncRemoteDrive(
      {
        syncManager: manager,
        client: holding({}),
        fetchFn: stalled as unknown as typeof fetch,
        requestTimeoutMs: 50,
      },
      "http://labs.test/d/drive-1",
    );

    await expect(attempt).rejects.toThrow("did not answer within");
    await expect(attempt).rejects.toMatchObject({ retryable: true });
  });
});

describe("unbinding a drive", () => {
  it("removes the drive's remote, so it can be bound elsewhere", async () => {
    const { manager, held } = stubSyncManager([
      { name: "remote-drive-drive-1", driveId: "drive-1", url: ENDPOINT },
      { name: "remote-drive-drive-2", driveId: "drive-2", url: ENDPOINT },
    ]);

    expect(await unsyncRemoteDrive(manager, "drive-1")).toBe(true);
    expect(await unsyncRemoteDrive(manager, "drive-1")).toBe(false);

    expect(held.map((remote) => remote.name)).toEqual(["remote-drive-drive-2"]);
  });
});

describe("remotes earlier starts left", () => {
  it("removes the client remotes named with a random suffix, and keeps the rest", async () => {
    const uuid = "0b9c3f5e-2d1a-4c8b-9e7f-6a5b4c3d2e1f";
    const { manager, held } = stubSyncManager([
      {
        name: `remote-drive-drive-1-${uuid}`,
        driveId: "drive-1",
        url: ENDPOINT,
      },
      {
        name: `remote-drive-drive-1-${uuid.replace("0b", "1c")}`,
        driveId: "drive-1",
        url: ENDPOINT,
      },
      { name: "remote-drive-drive-1", driveId: "drive-1", url: ENDPOINT },
      // A passive channel a client opened here, whatever its name.
      {
        name: `remote-drive-drive-2-${uuid}`,
        driveId: "drive-2",
        url: ENDPOINT,
        type: "polling",
      },
    ]);

    const removed = await removeLegacyRemotes(manager);

    expect(removed).toHaveLength(2);
    expect(held.map((remote) => remote.name)).toEqual([
      "remote-drive-drive-1",
      `remote-drive-drive-2-${uuid}`,
    ]);
  });
});
