import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { KyselySyncRemoteStorage } from "../../../src/storage/kysely/sync-remote-storage.js";
import { DriveCollectionId } from "../../../src/cache/operation-index-types.js";
import {
  RemotePersistence,
  type RemoteRecord,
} from "../../../src/sync/types.js";
import { testSyncStorageBackends } from "../../factories.js";

describe.each(testSyncStorageBackends)(
  "KyselySyncRemoteStorage [$name]",
  ({ create }) => {
    let storage: KyselySyncRemoteStorage;
    let cleanup: () => Promise<void> = async () => {};

    beforeEach(async () => {
      const setup = await create();
      storage = setup.syncRemoteStorage;
      cleanup = setup.cleanup;
    });

    afterEach(async () => {
      await cleanup();
    });

    describe("list", () => {
      it("should return empty array when no remotes exist", async () => {
        const remotes = await storage.list();
        expect(remotes).toEqual([]);
      });

      it("should return all remotes", async () => {
        const remote1: RemoteRecord = {
          id: "test-id",
          name: "remote-1",
          collectionId: DriveCollectionId.forDrive("collection-1"),
          channelConfig: {
            type: "gql",
            parameters: { url: "https://api.example.com/graphql" },
          },
          filter: {
            documentId: [],
            scope: [],
            branch: "main",
          },
          options: { sinceTimestampUtcMs: "0" },
          status: {
            push: { state: "idle", failureCount: 0 },
            pull: { state: "idle", failureCount: 0 },
          },
        };

        const remote2: RemoteRecord = {
          id: "test-id",
          name: "remote-2",
          collectionId: DriveCollectionId.forDrive("collection-2"),
          channelConfig: {
            type: "internal",
            parameters: {},
          },
          filter: {
            documentId: ["doc-1", "doc-2"],
            scope: ["global"],
            branch: "develop",
          },
          options: { sinceTimestampUtcMs: "0" },
          status: {
            push: { state: "running", failureCount: 0 },
            pull: { state: "error", failureCount: 3 },
          },
        };

        await storage.upsert(remote1);
        await storage.upsert(remote2);

        const remotes = await storage.list();
        expect(remotes).toHaveLength(2);
        expect(remotes.map((r) => r.name)).toEqual(
          expect.arrayContaining(["remote-1", "remote-2"]),
        );
      });

      it("should handle abort signal", async () => {
        const controller = new AbortController();
        controller.abort();

        await expect(storage.list(controller.signal)).rejects.toThrow(
          "Operation aborted",
        );
      });
    });

    describe("get", () => {
      it("should throw error when remote does not exist", async () => {
        await expect(storage.get("non-existent")).rejects.toThrow(
          "Remote not found: non-existent",
        );
      });

      it("should retrieve existing remote", async () => {
        const remote: RemoteRecord = {
          id: "test-id",
          name: "test-remote",
          collectionId: DriveCollectionId.forDrive("drive-123"),
          channelConfig: {
            type: "gql",
            parameters: {
              url: "https://api.example.com/graphql",
              token: "secret-token",
            },
          },
          filter: {
            documentId: ["doc-1"],
            scope: ["public", "protected"],
            branch: "main",
          },
          options: { sinceTimestampUtcMs: "0" },
          status: {
            push: {
              state: "idle",
              lastSuccessUtcMs: 1234567890,
              failureCount: 0,
            },
            pull: {
              state: "error",
              lastFailureUtcMs: 9876543210,
              failureCount: 5,
            },
          },
        };

        await storage.upsert(remote);

        const retrieved = await storage.get("test-remote");
        expect(retrieved).toMatchObject({
          name: "test-remote",
          collectionId: DriveCollectionId.forDrive("drive-123"),
          channelConfig: {
            type: "gql",
            parameters: {
              url: "https://api.example.com/graphql",
              token: "secret-token",
            },
          },
          filter: {
            documentId: ["doc-1"],
            scope: ["public", "protected"],
            branch: "main",
          },
          status: {
            push: {
              state: "idle",
              lastSuccessUtcMs: 1234567890,
              failureCount: 0,
            },
            pull: {
              state: "error",
              lastFailureUtcMs: 9876543210,
              failureCount: 5,
            },
          },
        });
      });

      it("should handle abort signal", async () => {
        const controller = new AbortController();
        controller.abort();

        await expect(
          storage.get("test-remote", controller.signal),
        ).rejects.toThrow("Operation aborted");
      });
    });

    describe("upsert", () => {
      it("should insert new remote", async () => {
        const remote: RemoteRecord = {
          id: "test-id",
          name: "new-remote",
          collectionId: DriveCollectionId.forDrive("collection-1"),
          channelConfig: {
            type: "gql",
            parameters: { url: "https://api.example.com" },
          },
          filter: {
            documentId: [],
            scope: [],
            branch: "main",
          },
          options: { sinceTimestampUtcMs: "0" },
          status: {
            push: { state: "idle", failureCount: 0 },
            pull: { state: "idle", failureCount: 0 },
          },
        };

        await storage.upsert(remote);

        const retrieved = await storage.get("new-remote");
        expect(retrieved.name).toBe("new-remote");
        expect(retrieved.collectionId.toString()).toBe(
          "drive.main.collection-1",
        );
      });

      it("should update existing remote", async () => {
        const remote: RemoteRecord = {
          id: "test-id",
          name: "update-remote",
          collectionId: DriveCollectionId.forDrive("collection-1"),
          channelConfig: {
            type: "gql",
            parameters: { url: "https://api.example.com" },
          },
          filter: {
            documentId: [],
            scope: [],
            branch: "main",
          },
          options: { sinceTimestampUtcMs: "0" },
          status: {
            push: { state: "idle", failureCount: 0 },
            pull: { state: "idle", failureCount: 0 },
          },
        };

        await storage.upsert(remote);

        const updated: RemoteRecord = {
          ...remote,
          collectionId: DriveCollectionId.forDrive("collection-2"),
          status: {
            push: { state: "running", failureCount: 0 },
            pull: { state: "error", failureCount: 3 },
          },
        };

        await storage.upsert(updated);

        const retrieved = await storage.get("update-remote");
        expect(retrieved.collectionId.toString()).toBe(
          "drive.main.collection-2",
        );
        expect(retrieved.status.push.state).toBe("running");
        expect(retrieved.status.pull.state).toBe("error");
        expect(retrieved.status.pull.failureCount).toBe(3);
      });

      it("should handle empty arrays in filter", async () => {
        const remote: RemoteRecord = {
          id: "test-id",
          name: "empty-filter-remote",
          collectionId: DriveCollectionId.forDrive("collection-1"),
          channelConfig: {
            type: "internal",
            parameters: {},
          },
          filter: {
            documentId: [],
            scope: [],
            branch: "main",
          },
          options: { sinceTimestampUtcMs: "0" },
          status: {
            push: { state: "idle", failureCount: 0 },
            pull: { state: "idle", failureCount: 0 },
          },
        };

        await storage.upsert(remote);

        const retrieved = await storage.get("empty-filter-remote");
        expect(retrieved.filter.documentId).toEqual([]);
        expect(retrieved.filter.scope).toEqual([]);
      });

      it("should handle a non-empty documentId filter", async () => {
        const remote: RemoteRecord = {
          id: "test-id",
          name: "doc-filter-remote",
          collectionId: DriveCollectionId.forDrive("collection-1"),
          channelConfig: {
            type: "internal",
            parameters: {},
          },
          filter: {
            documentId: ["doc-1", "doc-2"],
            scope: [],
            branch: "main",
          },
          options: { sinceTimestampUtcMs: "0" },
          status: {
            push: { state: "idle", failureCount: 0 },
            pull: { state: "idle", failureCount: 0 },
          },
        };

        await storage.upsert(remote);

        const retrieved = await storage.get("doc-filter-remote");
        expect(retrieved.filter.documentId).toEqual(["doc-1", "doc-2"]);
      });

      it("should handle a wildcard documentId filter", async () => {
        const remote: RemoteRecord = {
          id: "test-id",
          name: "wildcard-filter-remote",
          collectionId: DriveCollectionId.forDrive("collection-1"),
          channelConfig: {
            type: "internal",
            parameters: {},
          },
          filter: {
            documentId: ["*"],
            scope: [],
            branch: "main",
          },
          options: { sinceTimestampUtcMs: "0" },
          status: {
            push: { state: "idle", failureCount: 0 },
            pull: { state: "idle", failureCount: 0 },
          },
        };

        await storage.upsert(remote);

        const retrieved = await storage.get("wildcard-filter-remote");
        expect(retrieved.filter.documentId).toEqual(["*"]);
      });

      it("should handle a non-empty scope filter", async () => {
        const remote: RemoteRecord = {
          id: "test-id",
          name: "scope-filter-remote",
          collectionId: DriveCollectionId.forDrive("collection-1"),
          channelConfig: {
            type: "internal",
            parameters: {},
          },
          filter: {
            documentId: [],
            scope: ["global", "local"],
            branch: "main",
          },
          options: { sinceTimestampUtcMs: "0" },
          status: {
            push: { state: "idle", failureCount: 0 },
            pull: { state: "idle", failureCount: 0 },
          },
        };

        await storage.upsert(remote);

        const retrieved = await storage.get("scope-filter-remote");
        expect(retrieved.filter.scope).toEqual(["global", "local"]);
      });

      it("should handle JSONB parameters correctly", async () => {
        const remote: RemoteRecord = {
          id: "test-id",
          name: "jsonb-remote",
          collectionId: DriveCollectionId.forDrive("collection-1"),
          channelConfig: {
            type: "gql",
            parameters: {
              url: "https://api.example.com",
              headers: {
                "Content-Type": "application/json",
                Authorization: "Bearer token",
              },
              timeout: 5000,
              retries: 3,
            },
          },
          filter: {
            documentId: [],
            scope: [],
            branch: "main",
          },
          options: { sinceTimestampUtcMs: "0" },
          status: {
            push: { state: "idle", failureCount: 0 },
            pull: { state: "idle", failureCount: 0 },
          },
        };

        await storage.upsert(remote);

        const retrieved = await storage.get("jsonb-remote");
        expect(retrieved.channelConfig.parameters).toEqual({
          url: "https://api.example.com",
          headers: {
            "Content-Type": "application/json",
            Authorization: "Bearer token",
          },
          timeout: 5000,
          retries: 3,
        });
      });

      it("should handle bigint timestamp conversions", async () => {
        const now = Date.now();
        const remote: RemoteRecord = {
          id: "test-id",
          name: "timestamp-remote",
          collectionId: DriveCollectionId.forDrive("collection-1"),
          channelConfig: {
            type: "internal",
            parameters: {},
          },
          filter: {
            documentId: [],
            scope: [],
            branch: "main",
          },
          options: { sinceTimestampUtcMs: "0" },
          status: {
            push: {
              state: "idle",
              lastSuccessUtcMs: now,
              lastFailureUtcMs: now - 1000,
              failureCount: 2,
            },
            pull: {
              state: "error",
              lastSuccessUtcMs: now - 2000,
              lastFailureUtcMs: now - 500,
              failureCount: 5,
            },
          },
        };

        await storage.upsert(remote);

        const retrieved = await storage.get("timestamp-remote");
        expect(retrieved.status.push.lastSuccessUtcMs).toBe(now);
        expect(retrieved.status.push.lastFailureUtcMs).toBe(now - 1000);
        expect(retrieved.status.pull.lastSuccessUtcMs).toBe(now - 2000);
        expect(retrieved.status.pull.lastFailureUtcMs).toBe(now - 500);
      });

      it("should handle abort signal", async () => {
        const controller = new AbortController();
        controller.abort();

        const remote: RemoteRecord = {
          id: "test-id",
          name: "abort-remote",
          collectionId: DriveCollectionId.forDrive("collection-1"),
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
        };

        await expect(storage.upsert(remote, controller.signal)).rejects.toThrow(
          "Operation aborted",
        );
      });
    });

    describe("remove", () => {
      it("should remove existing remote", async () => {
        const remote: RemoteRecord = {
          id: "test-id",
          name: "remove-remote",
          collectionId: DriveCollectionId.forDrive("collection-1"),
          channelConfig: {
            type: "internal",
            parameters: {},
          },
          filter: {
            documentId: [],
            scope: [],
            branch: "main",
          },
          options: { sinceTimestampUtcMs: "0" },
          status: {
            push: { state: "idle", failureCount: 0 },
            pull: { state: "idle", failureCount: 0 },
          },
        };

        await storage.upsert(remote);
        expect(await storage.get("remove-remote")).toBeDefined();

        await storage.remove("remove-remote");

        await expect(storage.get("remove-remote")).rejects.toThrow(
          "Remote not found",
        );
      });

      it("should not throw error when removing non-existent remote", async () => {
        await expect(storage.remove("non-existent")).resolves.not.toThrow();
      });

      it("should handle abort signal", async () => {
        const controller = new AbortController();
        controller.abort();

        await expect(
          storage.remove("test-remote", controller.signal),
        ).rejects.toThrow("Operation aborted");
      });
    });

    describe("transaction behavior", () => {
      it("should handle concurrent upserts correctly", async () => {
        const remote: RemoteRecord = {
          id: "test-id",
          name: "concurrent-remote",
          collectionId: DriveCollectionId.forDrive("collection-1"),
          channelConfig: {
            type: "internal",
            parameters: {},
          },
          filter: {
            documentId: [],
            scope: [],
            branch: "main",
          },
          options: { sinceTimestampUtcMs: "0" },
          status: {
            push: { state: "idle", failureCount: 0 },
            pull: { state: "idle", failureCount: 0 },
          },
        };

        await Promise.all([storage.upsert(remote), storage.upsert(remote)]);

        const remotes = await storage.list();
        expect(remotes).toHaveLength(1);
        expect(remotes[0].name).toBe("concurrent-remote");
      });
    });

    /**
     * The address a channel belongs to has to survive a restart, or every
     * channel would come back unbound and adoptable by whoever polls first.
     */
    describe("the address a channel is bound to", () => {
      const record = (boundAddress?: string): RemoteRecord => ({
        id: "bound-id",
        name: "bound-remote",
        collectionId: DriveCollectionId.forDrive("collection-bound"),
        channelConfig: { type: "internal", parameters: {} },
        filter: { documentId: [], scope: [], branch: "main" },
        options: { sinceTimestampUtcMs: "0", boundAddress },
        status: {
          push: { state: "idle", failureCount: 0 },
          pull: { state: "idle", failureCount: 0 },
        },
      });

      it("round-trips through storage", async () => {
        await storage.upsert(record("0xowner"));

        const stored = await storage.get("bound-remote");
        expect(stored.options.boundAddress).toBe("0xowner");
      });

      it("reads back as unbound when nothing claimed the channel", async () => {
        await storage.upsert(record());

        const stored = await storage.get("bound-remote");
        expect(stored.options.boundAddress).toBeUndefined();
      });

      it("takes the binding an upsert adds to an unbound channel", async () => {
        await storage.upsert(record());
        await storage.upsert(record("0xadopter"));

        const stored = await storage.get("bound-remote");
        expect(stored.options.boundAddress).toBe("0xadopter");
      });
    });

    describe("the remote's persistence", () => {
      const record = (persistence?: RemotePersistence): RemoteRecord => ({
        id: "persistence-id",
        name: "persistence-remote",
        collectionId: DriveCollectionId.forDrive("collection-persistence"),
        channelConfig: { type: "local", parameters: {} },
        filter: { documentId: [], scope: [], branch: "main" },
        options: { sinceTimestampUtcMs: "0", persistence },
        status: {
          push: { state: "idle", failureCount: 0 },
          pull: { state: "idle", failureCount: 0 },
        },
      });

      it("round-trips a session remote", async () => {
        await storage.upsert(record(RemotePersistence.Session));

        const stored = await storage.get("persistence-remote");
        expect(stored.options.persistence).toBe(RemotePersistence.Session);
      });

      it("reads a durable remote back without the option", async () => {
        await storage.upsert(record());

        const stored = await storage.get("persistence-remote");
        expect(stored.options.persistence).toBeUndefined();
      });
    });

    describe("the holder's last poll", () => {
      const record: RemoteRecord = {
        id: "poll-id",
        name: "poll-remote",
        collectionId: DriveCollectionId.forDrive("collection-poll"),
        channelConfig: { type: "polling", parameters: {} },
        filter: { documentId: [], scope: [], branch: "main" },
        options: { sinceTimestampUtcMs: "0" },
        status: {
          push: { state: "idle", failureCount: 0 },
          pull: { state: "idle", failureCount: 0 },
        },
      };

      it("starts at the time the remote is stored", async () => {
        const before = Date.now();
        await storage.upsert(record);

        const { lastPolledAtUtcMs } = await storage.get("poll-remote");
        expect(Math.abs(lastPolledAtUtcMs! - before)).toBeLessThan(60_000);
      });

      it("keeps a recorded poll when the remote is stored again", async () => {
        await storage.upsert(record);
        const polledAt = Date.parse("2026-01-02T03:04:05.678Z");
        await storage.recordPoll("poll-remote", polledAt);
        await storage.upsert({ ...record, filter: { ...record.filter } });

        const [stored] = await storage.list();
        expect(stored.lastPolledAtUtcMs).toBe(polledAt);
      });

      it("ignores a poll of a remote that is gone", async () => {
        await storage.recordPoll("poll-remote", Date.now());
        expect(await storage.list()).toEqual([]);
      });
    });
  },
);
