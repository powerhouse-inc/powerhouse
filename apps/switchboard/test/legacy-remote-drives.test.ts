import {
  DriveCollectionId,
  type ISyncInspector,
  type ISyncManager,
  type RemoteSyncInspection,
  type Remote as SyncRemote,
} from "@powerhousedao/reactor";
import type { ILogger } from "document-model";
import { describe, expect, it, vi } from "vitest";
import {
  isLegacyRemoteDrive,
  removeLegacyRemoteDrives,
} from "../src/legacy-remote-drives.mjs";

const UUID = "0b5c1f0e-7a2d-4c3b-9e8f-1a2b3c4d5e6f";
const OTHER_UUID = "9f8e7d6c-5b4a-4321-8fed-cba987654321";

function gql(driveId: string, name: string) {
  return {
    name,
    collectionId: DriveCollectionId.forDrive(driveId).key,
    channelType: "gql",
  };
}

function quietLogger(): ILogger {
  const logger = {
    verbose: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: vi.fn(),
  };
  logger.child.mockReturnValue(logger);
  return logger as unknown as ILogger;
}

describe("isLegacyRemoteDrive", () => {
  it("matches a gql remote named remote-drive-<driveId>-<uuid> for that drive", () => {
    expect(
      isLegacyRemoteDrive(gql("drive-1", `remote-drive-drive-1-${UUID}`)),
    ).toBe(true);
    expect(
      isLegacyRemoteDrive(gql(UUID, `remote-drive-${UUID}-${OTHER_UUID}`)),
    ).toBe(true);
  });

  it("leaves today's names, other drives and other channel types alone", () => {
    expect(isLegacyRemoteDrive(gql("drive-1", "remote-drive-drive-1"))).toBe(
      false,
    );
    expect(isLegacyRemoteDrive(gql("drive-1", "remote-drive-drive-1-2"))).toBe(
      false,
    );
    // A drive whose id ends in a uuid, under today's name.
    expect(
      isLegacyRemoteDrive(
        gql(`drive-1-${UUID}`, `remote-drive-drive-1-${UUID}`),
      ),
    ).toBe(false);
    // The name of one drive, the collection of another.
    expect(
      isLegacyRemoteDrive(gql("drive-2", `remote-drive-drive-1-${UUID}`)),
    ).toBe(false);
    expect(
      isLegacyRemoteDrive({
        ...gql("drive-1", `remote-drive-drive-1-${UUID}`),
        channelType: "polling",
      }),
    ).toBe(false);
  });
});

describe("removeLegacyRemoteDrives", () => {
  it("removes the legacy remotes, connected or not, and nothing else", async () => {
    const connected = (driveId: string, name: string, type = "gql") =>
      ({
        meta: {
          name,
          collectionId: DriveCollectionId.forDrive(driveId),
          channelConfig: { type, parameters: {} },
        },
      }) as unknown as SyncRemote;
    const remove = vi.fn((_name: string) => Promise.resolve());
    const syncManager = {
      list: () => [
        connected("drive-1", `remote-drive-drive-1-${UUID}`),
        connected("drive-1", "remote-drive-drive-1"),
        connected("drive-1", `remote-drive-drive-1-${OTHER_UUID}`, "polling"),
      ],
      remove,
    } as unknown as ISyncManager;
    const unconnected = (driveId: string, name: string) =>
      ({
        remoteName: name,
        unconnected: {
          collectionId: DriveCollectionId.forDrive(driveId).key,
          channelType: "gql",
          error: "unreachable",
        },
      }) as unknown as RemoteSyncInspection;
    const inspector = {
      inspectRemotes: () =>
        Promise.resolve([
          { remoteName: "remote-drive-drive-1" } as RemoteSyncInspection,
          unconnected("gone", `remote-drive-gone-${OTHER_UUID}`),
        ]),
    } as unknown as ISyncInspector;

    const removed = await removeLegacyRemoteDrives(
      syncManager,
      inspector,
      quietLogger(),
    );

    const expected = [
      `remote-drive-drive-1-${UUID}`,
      `remote-drive-gone-${OTHER_UUID}`,
    ];
    expect(removed).toEqual(expected);
    expect(remove.mock.calls.map(([name]) => name)).toEqual(expected);
  });

  it("goes on past a remote it cannot remove", async () => {
    const remove = vi
      .fn((_name: string) => Promise.resolve())
      .mockRejectedValueOnce(new Error("busy"));
    const syncManager = {
      list: () =>
        [`remote-drive-d-${UUID}`, `remote-drive-d-${OTHER_UUID}`].map(
          (name) =>
            ({
              meta: {
                name,
                collectionId: DriveCollectionId.forDrive("d"),
                channelConfig: { type: "gql", parameters: {} },
              },
            }) as unknown as SyncRemote,
        ),
      remove,
    } as unknown as ISyncManager;
    const logger = quietLogger();

    const removed = await removeLegacyRemoteDrives(
      syncManager,
      undefined,
      logger,
    );

    expect(removed).toEqual([`remote-drive-d-${OTHER_UUID}`]);
    expect(logger.warn).toHaveBeenCalledTimes(1);
  });
});
