import { Kysely, PostgresDialect } from "kysely";
import { Pool } from "pg";
import { expect, it, vi } from "vitest";
import { ReactorBuilder } from "../../../src/core/reactor-builder.js";
import type {
  Database,
  InProcessReactorClientModule,
} from "../../../src/core/types.js";
import { modelIndexStore } from "../../../src/indexes/read-model.js";
import {
  bindModelIndexes,
  queryIndexForDelivery,
} from "../../../src/indexes/client.js";
import * as authority from "../../../src/indexes/authority.js";
import { openIndexPartition } from "../../../src/indexes/partition.js";
import { watchRetention } from "../../../src/indexes/cursors.js";
import { PgDatabase, PG_URL } from "../../purge/e2e/harness.js";
import { Assignment, build } from "../fixture.js";

it.runIf(process.env.REACTOR_TEST_PG_URL)(
  "joins peer cursor invalidation into purge completion across independently running hosts",
  async () => {
    const database = await PgDatabase.create(
      "index_retention_" + crypto.randomUUID().replaceAll("-", ""),
    );
    const url = new URL(PG_URL);
    url.pathname = "/" + database.name;
    const hosts: InProcessReactorClientModule[] = [];
    const pools: Pool[] = [];
    async function start() {
      const pool = new Pool({ connectionString: url.toString() });
      pools.push(pool);
      const db = new Kysely<Database>({
        dialect: new PostgresDialect({ pool }),
      });
      const host = await build(new ReactorBuilder().withKysely(db));
      hosts.push(host);
      const store = modelIndexStore(host.documentView)!;
      await store.flush();
      return { host, store };
    }
    try {
      const a = await start();
      const b = await start();
      for (let i = 0; i < 4; i++)
        await (
          await a.host.write.create(Assignment.utils.createDocument())
        ).readable;
      await a.store.flush();
      const { byLabel } = Assignment.indexes;
      const reader = bindModelIndexes(b.host.read, {
        subject: {},
        binding: "terminal",
        authorize: () => true,
        admit: () => true,
        audience: () => false,
      });
      const terminal = await queryIndexForDelivery(reader, byLabel, {
        snapshot: true,
        limit: 4,
      });
      expect(terminal.page.results).toHaveLength(4);
      expect(terminal.page.nextCursor).toBeUndefined();
      expect(
        await a.store.database
          .selectFrom("IndexRetentionHost")
          .select("host")
          .execute(),
      ).toHaveLength(1);
      const page = await b.host.read.queryIndex(byLabel, {
        snapshot: true,
        limit: 1,
      });
      const unaffected = await b.host.read.queryIndex(byLabel, {
        limit: 1,
        consistency: "complete",
        direction: "desc",
      });
      const plan = b.store.identify(byLabel);
      const { documentId } = page.results[0];
      const notices = vi.fn();
      const unsubscribe = watchRetention(b.store, plan.binding, notices);
      const paused = vi
        .spyOn(b.store.retention, "drain")
        .mockResolvedValue(false);
      const held = vi
        .spyOn(b.store.retention, "release")
        .mockResolvedValue(false);
      const service = a.host.reactorModule!.documentPurgeService;
      const { database: db } = a.store;
      const debts = () =>
        db
          .selectFrom("IndexRetentionHold")
          .select("host")
          .where("subject", "=", documentId)
          .execute();
      await (
        await a.host.write.deleteDocument(documentId)
      ).readable;
      await service.enqueuePurge([documentId], "peer-cut");
      await vi.waitFor(
        async () => {
          expect(await service.erasureComplete(documentId)).toBe(false);
          expect(await debts()).toHaveLength(1);
        },
        { timeout: 8000 },
      );
      expect(notices).not.toHaveBeenCalled();
      expect(await service.erasureComplete(documentId)).toBe(false);
      paused.mockRestore();
      held.mockRestore();
      b.store.wake();
      await vi.waitFor(
        async () => {
          expect(notices).toHaveBeenCalledWith({ kind: "purge", documentId });
          expect(await service.erasureComplete(documentId)).toBe(true);
        },
        { timeout: 8000 },
      );
      expect(await debts()).toHaveLength(0);
      expect(terminal.finish?.status()).toBe("restart");
      await expect(terminal.check()).rejects.toMatchObject({
        code: "INDEX_CURSOR_STALE",
      });
      terminal.finish!(false);
      await expect(page.next!()).rejects.toMatchObject({
        code: "INDEX_CURSOR_STALE",
      });
      expect((await unaffected.next!()).results).toHaveLength(1);
      unsubscribe();
    } finally {
      vi.restoreAllMocks();
      for (const host of hosts) await host.reactorModule!.shutdown();
      for (const pool of pools) if (!pool.ending) await pool.end();
      await database.destroy({ requireDisconnected: true });
    }
  },
  60_000,
);

it("freezes the original expiry even when an unreachable host later renews", async () => {
  const host = await build();
  try {
    const store = modelIndexStore(host.documentView)!;
    const { database: db } = store;
    const { documentId } = await (
      await host.write.create(Assignment.utils.createDocument())
    ).readable;
    const service = host.reactorModule!.documentPurgeService;
    const expiresAt = new Date(Date.now() + 60_000);
    await db
      .insertInto("IndexRetentionHost")
      .values({ tenant: "default", host: "away", expiresAt })
      .execute();
    await (
      await host.write.deleteDocument(documentId)
    ).readable;
    await service.enqueuePurge([documentId], "expired-peer");
    const holds = db
      .selectFrom("IndexRetentionHold")
      .select("expiresAt")
      .where("subject", "=", documentId);
    await vi.waitFor(
      async () => {
        expect(await service.erasureComplete(documentId)).toBe(false);
        expect(await holds.executeTakeFirst()).toEqual({ expiresAt });
      },
      { timeout: 8000 },
    );
    await db
      .updateTable("IndexRetentionHost")
      .set({ expiresAt: new Date(Date.now() + 120_000) })
      .where("host", "=", "away")
      .execute();
    expect(await service.erasureComplete(documentId)).toBe(false);
    expect(await holds.executeTakeFirstOrThrow()).toEqual({ expiresAt });
    await db
      .updateTable("IndexRetentionHold")
      .set({ expiresAt: new Date(0) })
      .where("host", "=", "away")
      .execute();
    await vi.waitUntil(() => service.erasureComplete(documentId), {
      timeout: 8000,
    });
    expect(await holds.execute()).toEqual([]);
  } finally {
    await host.reactorModule!.shutdown();
  }
}, 30_000);

it.each(["local", "partition"])(
  "rejects a %s continuation if its host shut down during the last release check",
  async (mode) => {
    const host = await build();
    try {
      const store = modelIndexStore(host.documentView)!;
      for (let i = 0; i < 2; i++)
        await (
          await host.write.create(Assignment.utils.createDocument())
        ).readable;
      await store.flush();
      const { byLabel } = Assignment.indexes;
      const options = { snapshot: true, limit: 1 };
      const finish = authority.finishRelease;
      vi.spyOn(authority, "finishRelease").mockImplementationOnce(
        async (...args) => {
          const ready = await finish(...args);
          await store.retention.close();
          return ready;
        },
      );
      const reader = bindModelIndexes(host.read, {
        binding: "test",
        subject: {},
        admit: () => true,
        audience: () => false,
        authorize: () => true,
      });
      const result =
        mode === "local"
          ? host.read.queryIndex(byLabel, options)
          : (await openIndexPartition(reader, byLabel, options)).read(
              [],
              () => true,
            );
      await expect(result).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
      expect(
        await store.database
          .selectFrom("IndexRetentionHost")
          .select("host")
          .execute(),
      ).toEqual([]);
    } finally {
      vi.restoreAllMocks();
      await host.reactorModule!.shutdown();
    }
  },
);

it("releases peer holds even when recording another withdrawal has stalled", async () => {
  let start!: () => void, resume!: () => void;
  const started = new Promise<void>((resolve) => {
    start = resolve;
  });
  const paused = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const host = await build(
    new ReactorBuilder().withIndexPolicy({
      tenant: "example",
      revision: "v1",
      storageJournal: {
        record() {
          start();
          return paused;
        },
        confirm: async () => {},
      },
    }),
  );
  try {
    const store = modelIndexStore(host.documentView)!;
    const db = store.database;
    for (let i = 0; i < 2; i++)
      await (
        await host.write.create(Assignment.utils.createDocument())
      ).readable;
    await store.flush();
    const page = await host.read.queryIndex(Assignment.indexes.byLabel, {
      limit: 1,
      snapshot: true,
    });
    const { host: id, expiresAt } = await db
      .selectFrom("IndexRetentionHost")
      .selectAll()
      .executeTakeFirstOrThrow();
    await db
      .insertInto("IndexWithdrawal")
      .values({
        authority: "other",
        tenant: "example",
        policyRevision: "v0",
        bindings: ["retired"],
        generations: [],
        journalRequired: true,
        recordedAt: null,
        completedAt: null,
        attemptedAt: null,
      })
      .execute();
    store.wake();
    await started;
    await db
      .insertInto("IndexRetentionHold")
      .values({
        kind: "purge",
        subject: page.results[0].documentId,
        host: id,
        expiresAt,
      })
      .execute();
    store.wake();
    await vi.waitFor(
      async () => {
        expect(
          await db.selectFrom("IndexRetentionHold").select("host").execute(),
        ).toEqual([]);
      },
      { timeout: 2000 },
    );
    await expect(page.next!()).rejects.toMatchObject({
      code: "INDEX_CURSOR_STALE",
    });
  } finally {
    resume();
    await host.reactorModule!.shutdown();
  }
}, 20000);

it("retries a tardy journal write without acknowledging an expired attempt", async () => {
  let finish!: () => void;
  const paused = new Promise<void>((resolve) => {
    finish = resolve;
  });
  let seen: AbortSignal | undefined;
  let ready = false;
  const confirm = vi.fn(async () => {});
  const host = await build(
    new ReactorBuilder().withIndexPolicy({
      tenant: "example",
      revision: "v1",
      storageJournal: {
        timeoutMs: 60,
        record(_row, signal) {
          if (ready) return Promise.resolve();
          seen = signal;
          return paused;
        },
        confirm,
      },
    }),
  );
  try {
    const store = modelIndexStore(host.documentView)!;
    const db = store.database;
    await store.flush();
    await db
      .insertInto("IndexWithdrawal")
      .values({
        authority: "retired",
        tenant: "example",
        policyRevision: "v0",
        bindings: ["retired"],
        generations: [],
        journalRequired: true,
        recordedAt: null,
        completedAt: null,
        attemptedAt: null,
      })
      .execute();
    store.wake();
    await vi.waitFor(() => expect(seen?.aborted).toBe(true), {
      timeout: 3000,
      interval: 10,
    });
    const record = db
      .selectFrom("IndexWithdrawal")
      .selectAll()
      .where("authority", "=", "retired");
    expect(await record.executeTakeFirst()).toMatchObject({
      recordedAt: null,
      completedAt: null,
    });
    expect(confirm).not.toHaveBeenCalled();
    ready = true;
    store.wake();
    await vi.waitFor(
      async () =>
        expect((await record.executeTakeFirst())?.completedAt).toBeInstanceOf(
          Date,
        ),
      { timeout: 3000 },
    );
    expect(confirm).toHaveBeenCalled();
  } finally {
    finish();
    await host.reactorModule!.shutdown();
  }
}, 15000);

it("invalidates local cuts and notifies every peer even when a retention observer throws", async () => {
  const host = await build();
  try {
    const store = modelIndexStore(host.documentView)!;
    for (let i = 0; i < 2; i++)
      await (
        await host.write.create(Assignment.utils.createDocument())
      ).readable;
    await store.flush();
    const { byLabel } = Assignment.indexes;
    const binding = store.identify(byLabel).binding;
    const first = await host.read.queryIndex(byLabel, {
      limit: 1,
      snapshot: true,
    });
    const target = first.results[0].documentId;
    const observers = vi.fn();
    watchRetention(store, binding, () => {
      throw new Error("listener stopped");
    });
    watchRetention(store, binding, observers);
    const { database: db } = store;
    const { host: id, expiresAt } = await db
      .selectFrom("IndexRetentionHost")
      .selectAll()
      .executeTakeFirstOrThrow();
    const insert = (subject: string) => ({
      kind: "purge" as const,
      subject,
      host: id,
      expiresAt,
    });
    await db
      .insertInto("IndexRetentionHold")
      .values([insert(target), insert("two"), insert("three")])
      .execute();
    await store.retention.drain();
    expect(observers).toHaveBeenCalledWith({
      kind: "purge",
      documentId: target,
    });
    await expect(first.next!()).rejects.toMatchObject({
      code: "INDEX_CURSOR_STALE",
    });
    expect(
      await db.selectFrom("IndexRetentionHold").select("subject").execute(),
    ).toEqual([]);
    await store.retention.close();
    expect(observers).toHaveBeenCalledWith({ kind: "reset" });
    expect(
      await db.selectFrom("IndexRetentionHost").select("host").execute(),
    ).toEqual([]);
  } finally {
    await host.reactorModule!.shutdown();
  }
}, 20000);

it("opens each local retention claim while an earlier storage journal callback is paused", async () => {
  let start!: () => void, resume!: () => void;
  const started = new Promise<void>((resolve) => {
    start = resolve;
  });
  const paused = new Promise<void>((resolve) => {
    resume = resolve;
  });
  const host = await build(
    new ReactorBuilder().withIndexPolicy({
      tenant: "example",
      revision: "v1",
      storageJournal: {
        record() {
          start();
          return paused;
        },
        confirm: async () => {},
      },
    }),
  );
  try {
    const store = modelIndexStore(host.documentView)!;
    const db = store.database;
    await store.flush();
    const withdrawal = (authority: string) => ({
      authority,
      tenant: "example",
      policyRevision: "old",
      bindings: [authority],
      generations: [],
      journalRequired: true,
      recordedAt: null,
      completedAt: null,
      attemptedAt: null,
    });
    await db
      .insertInto("IndexWithdrawal")
      .values([withdrawal("first"), withdrawal("second")])
      .execute();
    store.wake();
    await started;
    await db
      .insertInto("IndexWithdrawal")
      .values(withdrawal("third"))
      .execute();
    await db
      .insertInto("document_purges")
      .values({
        documentId: "other",
        requestId: crypto.randomUUID(),
        ordinal: 1,
        removedRows: "{}",
        purgedAtUtc: new Date(),
      })
      .execute();
    store.wake();
    await vi.waitFor(
      async () => {
        expect(
          await db
            .selectFrom("IndexWithdrawal")
            .select("authority")
            .where("retentionStarted", "=", true)
            .execute(),
        ).toHaveLength(3);
        expect(
          await db
            .selectFrom("IndexErasure")
            .select("retentionStarted")
            .where("documentId", "=", "other")
            .executeTakeFirst(),
        ).toEqual({ retentionStarted: true });
      },
      { timeout: 2000 },
    );
  } finally {
    resume();
    await host.reactorModule!.shutdown();
  }
}, 20000);
