import { Kysely, PostgresDialect, sql } from "kysely";
import { Pool } from "pg";
import { expect, it, vi } from "vitest";
import type { Database } from "../../../src/core/types.js";
import type { JobWriteReadyEvent } from "../../../src/events/types.js";
import {
  guardIndexWrite,
  indexBarrierCapture,
  installIndexBarriers,
} from "../../../src/indexes/barrier.js";
import { admitIndexStore } from "../../../src/indexes/recovery/index.js";
import {
  confirmRecoveryWrite,
  localRecoveryDatabase,
} from "../../../src/indexes/recovery/writes.js";
import type { Database as StorageDatabase } from "../../../src/storage/kysely/types.js";
import { runMigrations } from "../../../src/storage/migrations/migrator.js";
import { Journal } from "./authority.js";

const connectionString = process.env.REACTOR_TEST_PG_URL;

it.runIf(connectionString)(
  "fences an old PostgreSQL worker, clears its host lease and refuses competing admission and late deployment",
  async () => {
    const db = new Kysely<Database>({
      dialect: new PostgresDialect({
        pool: new Pool({ connectionString, max: 4 }),
      }),
    });
    const schema = "test_recovery_" + crypto.randomUUID().replaceAll("-", "");
    try {
      expect((await runMigrations(db, schema)).error).toBeUndefined();
      const scoped = db.withSchema(schema);
      const other = db.withSchema(schema);
      const worker = db.withSchema(schema);
      const journal = new Journal();
      await journal.approve(scoped, 1);
      const first = await admitIndexStore(scoped, "west", journal.policy);
      const old = {
        tenant: "west",
        incarnation: first.incarnation,
        binding: "old",
        deployed: false,
      };
      await scoped.insertInto("IndexDeployment").values(old).execute();
      await scoped
        .insertInto("IndexHostLease")
        .values({
          binding: "old",
          host: "stale",
          expiresAt: new Date(Date.now() + 60_000),
        })
        .execute();
      await expect(
        admitIndexStore(other, "west", journal.policy),
      ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
      await expect(admitIndexStore(other, "west")).rejects.toMatchObject({
        code: "INDEX_UNAVAILABLE",
      });
      await expect(
        installIndexBarriers(worker, { tenant: "west" }),
      ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
      await installIndexBarriers(worker, { tenant: "west" }, first.writer);
      const writes = worker as unknown as Kysely<StorageDatabase>;
      const enter = () =>
        writes.transaction().execute((trx) => guardIndexWrite(writes, trx));
      await expect(enter()).resolves.toBeUndefined();
      const jobId = crypto.randomUUID();
      const jobMeta = { batchId: jobId, batchJobIds: [jobId] };
      const documentId = "delegated";
      const context = {
        documentId,
        documentType: "test/assignment",
        scope: "global",
        branch: "main",
      };
      const timestampUtcMs = new Date().toISOString();
      const action = {
        scope: "global",
        timestampUtcMs,
        id: "a1",
        type: "UPDATE_TASK",
        input: { label: "approved" },
      };
      const operation = {
        id: "o1",
        index: 0,
        hash: "state",
        skip: 0,
        timestampUtcMs,
        action,
      };
      const payload = await writes.transaction().execute(async (trx) => {
        await guardIndexWrite(writes, trx);
        const { id, ...entry } = operation;
        const row = await trx
          .insertInto("operation_index_operations")
          .values({ ...context, ...entry, opId: id })
          .returning("ordinal")
          .executeTakeFirstOrThrow();
        const event: JobWriteReadyEvent = {
          jobId,
          jobMeta,
          operations: [
            {
              context: { ...context, ordinal: Number(row.ordinal) },
              operation,
            },
          ],
        };
        await indexBarrierCapture(writes, trx)!(
          {
            id: jobId,
            documentId,
            scope: "global",
            branch: "main",
            kind: "load",
            meta: jobMeta,
            operations: [operation],
            actions: [],
            createdAt: timestampUtcMs,
            queueHint: [],
            maxRetries: 3,
            errorHistory: [],
          },
          event,
        );
        expect(localRecoveryDatabase(event)).toBeUndefined();
        return structuredClone(event);
      });
      expect(
        await scoped.selectFrom("IndexRecoveryWrite").select("jobId").execute(),
      ).toEqual([{ jobId }]);
      expect(await confirmRecoveryWrite(scoped, payload, 3000)).toBe(true);
      expect(journal.commits).toMatchObject([
        {
          jobId,
          writer: first.writer,
          ordinals: [payload.operations[0].context.ordinal],
        },
      ]);
      expect(
        await scoped.selectFrom("IndexRecoveryWrite").selectAll().execute(),
      ).toEqual([]);
      await journal.approve(scoped, journal.latestDecision);
      const { closing } = await writes.transaction().execute(async (trx) => {
        await guardIndexWrite(writes, trx);
        const closing = first.close();
        await vi.waitUntil(
          async () => {
            const { rows } = await sql`select 1 from pg_locks
            where not granted and pg_backend_pid()=any(pg_blocking_pids(pid)) limit 1`.execute(
              trx,
            );
            return rows.length;
          },
          { timeout: 3000 },
        );
        await trx
          .withTables<Pick<Database, "IndexRecoveryWrite">>()
          .insertInto("IndexRecoveryWrite")
          .values({
            tenant: "west",
            writer: first.writer,
            jobId: "late",
            reference: "unconfirmed",
          })
          .execute();
        return { closing };
      });
      await closing;
      expect(journal.challenge).toBeUndefined();
      const second = await admitIndexStore(other, "west", journal.policy);
      try {
        expect(second.incarnation).not.toBe(first.incarnation);
        expect(
          await scoped.selectFrom("IndexDeployment").selectAll().execute(),
        ).toEqual([]);
        expect(
          await scoped.selectFrom("IndexHostLease").selectAll().execute(),
        ).toEqual([]);
        await expect(enter()).rejects.toMatchObject({
          code: "INDEX_UNAVAILABLE",
        });
        await expect(
          scoped.insertInto("IndexDeployment").values(old).execute(),
        ).rejects.toThrow("Index deployment is no longer current");
        await installIndexBarriers(worker, { tenant: "west" }, second.writer);
        await expect(enter()).resolves.toBeUndefined();
        await first.close();
        expect(second.isCurrent()).toBe(true);
      } finally {
        await second.close();
      }
    } finally {
      await db.schema.dropSchema(schema).ifExists().cascade().execute();
      await db.destroy();
    }
  },
  30_000,
);
