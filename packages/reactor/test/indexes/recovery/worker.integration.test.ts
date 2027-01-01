import type { IndexLocalWriter } from "../../../src/core/local-worker.js";
import { PGlite } from "@electric-sql/pglite";
import { driveDocumentModelModule } from "@powerhousedao/shared/document-drive";
import { Kysely } from "kysely";
import { PGliteDialect } from "kysely-pglite-dialect";
import { expect, it, vi } from "vitest";
import { authSubjectFromSigner } from "../../../src/decision/auth-subject.js";
import { resolveModelSources } from "../../../src/core/model-sources.js";
import { ReactorBuilder } from "../../../src/core/reactor-builder.js";
import { ReactorClientBuilder } from "../../../src/core/reactor-client-builder.js";
import type { Database } from "../../../src/core/types.js";
import type { IExecutorWorker } from "../../../src/executor/interfaces.js";
import {
  buildWorkerExecutor,
  type WorkerExecutorStack,
} from "../../../src/executor/worker/build-worker-executor.js";
import { WorkerExitedError } from "../../../src/executor/worker/errors.js";
import { resolveIndexBarrier } from "../../../src/indexes/barrier.js";
import { getIndexAdmission } from "../../../src/indexes/recovery/index.js";
import {
  REACTOR_SCHEMA,
  runMigrations,
} from "../../../src/storage/migrations/migrator.js";
import { createMockLogger } from "../../factories.js";
import { TestP256Signer } from "../../utils/p256-signer.js";
import { Journal } from "./authority.js";

const sources = [
  {
    packageName: "@powerhousedao/shared/document-drive",
    exportName: "driveDocumentModelModule",
  },
];

async function pool(session?: AbortController) {
  const pg = new PGlite();
  const database = new Kysely<Database>({ dialect: new PGliteDialect(pg) });
  expect((await runMigrations(database)).error).toBeUndefined();
  const scoped = database.withSchema(REACTOR_SCHEMA);
  const journal = new Journal();
  await journal.approve(scoped, 0);
  const signer = (await TestP256Signer.create()).asISigner();
  const { manifest } = await resolveModelSources(sources);
  const attempts: string[] = [];
  let loseReply = false;
  const factory = (
    index: number,
    indexLocalWriter?: IndexLocalWriter,
  ): IExecutorWorker => {
    const workerId = "worker-" + index;
    let stack: WorkerExecutorStack;
    let active: string | undefined;
    return {
      index,
      workerId,
      async start() {
        const { writer } = await scoped
          .selectFrom("IndexRecovery")
          .select("writer")
          .where("state", "=", "active")
          .executeTakeFirstOrThrow();
        stack = await buildWorkerExecutor({
          database,
          logger: createMockLogger(),
          init: {
            type: "init",
            workerId,
            correlationId: "boot",
            indexBarrierTenant: "west",
            indexRecoveryWriter: writer,
            indexLocalWriter: structuredClone(indexLocalWriter),
            poolConfig: { enabled: true, numWorkers: 1, workerType: "thread" },
            db: {
              host: "localhost",
              port: 0,
              user: "",
              password: "",
              database: "",
            },
            models: manifest,
          },
        });
      },
      async execute(job, signal) {
        active = job.id;
        attempts.push(job.id);
        try {
          const result = await stack.executor.executeJob(
            structuredClone(job),
            signal,
          );
          const writeReady = stack.takeLastWriteReady();
          if (loseReply && result.success)
            throw new WorkerExitedError(workerId, 1, job.id);
          return structuredClone({ result, ...(writeReady && { writeReady }) });
        } finally {
          active = undefined;
        }
      },
      isIdle: () => !active,
      getInFlight: () =>
        active ? { jobId: active, correlationId: active } : null,
      abort() {},
      shutdown: () => Promise.resolve(),
      evictPurged: (ids) => stack.evictPurged(ids),
      loadModel: () => Promise.resolve(),
    };
  };
  const builder = new ReactorBuilder()
    .withKysely(database)
    .withDocumentModelSources(sources)
    .withIndexPolicy({
      tenant: "west",
      revision: "1",
      recovery: journal.policy,
      ...(session && {
        local: {
          user: "alice",
          device: "pc",
          session: "a",
          incarnation: "first",
          signal: session.signal,
          ready: () => true,
          isCurrent: () => true,
        },
        storageJournal: {
          record: () => Promise.resolve(),
          confirm: () => Promise.resolve(),
        },
      }),
    })
    .withWorkerPool({ numWorkers: 1, factory });
  const host = await new ReactorClientBuilder()
    .withReactorBuilder(builder)
    .withSigner(signer)
    .buildModule();
  const module = host.reactorModule!;
  return {
    host,
    module,
    journal,
    attempts,
    subject: authSubjectFromSigner(signer),
    loseReply: () => {
      loseReply = true;
    },
    async close() {
      await module.shutdown();
      if (!pg.closed) await pg.close();
    },
  };
}

it("confirms detached worker writes and purges with a protected store and no indexes or providers", async () => {
  const active = await pool();
  try {
    const { host, module, journal, subject } = active;
    const db = module.database;
    expect(
      await db.selectFrom("IndexCatalog").select("generation").execute(),
    ).toEqual([]);
    const created = await host.write.create(
      driveDocumentModelModule.utils.createDocument(),
    );
    const { documentId, token } = await created.readable;
    expect(journal.commits).toMatchObject([{ jobId: created.jobId }]);
    expect(
      (await resolveIndexBarrier(db, token, subject)).map(
        (item) => item.ordinal,
      ),
    ).toEqual(journal.commits[0].ordinals);
    await (
      await host.write.deleteDocument(documentId)
    ).readable;
    const [job] = await module.documentPurgeService.enqueuePurge(
      [documentId],
      "worker",
    );
    await expect(
      host.read.waitForJob(job.id, AbortSignal.timeout(24_000)),
    ).resolves.toMatchObject({ status: "READ_READY" });
    expect(journal.erasures).toEqual([
      "prepare " + documentId + " worker",
      "confirm " + documentId + " worker",
    ]);
    expect(journal.commits.at(-1)).toMatchObject({ jobId: job.id });
    expect(await module.documentPurgeService.erasureConfirmed(documentId)).toBe(
      true,
    );
    expect(
      await db.selectFrom("IndexRecoveryWrite").selectAll().execute(),
    ).toEqual([]);
  } finally {
    await active.close();
  }
}, 40_000);

it("never resubmits an ambiguous commit when a protected worker exits before sending its receipt", async () => {
  const active = await pool();
  try {
    const { host, module, journal } = active;
    active.loseReply();
    const created = await host.write.create(
      driveDocumentModelModule.utils.createDocument(),
    );
    await vi.waitUntil(() => !getIndexAdmission(module.database)?.isCurrent(), {
      timeout: 5000,
    });
    await expect(created.written).rejects.toThrow("may have committed");
    expect(active.attempts).toEqual([created.jobId]);
    expect(
      await module.database
        .selectFrom("IndexRecoveryWrite")
        .select("jobId")
        .execute(),
    ).toEqual([{ jobId: created.jobId }]);
    expect(
      (await host.read.getJobStatus(created.jobId)).consistencyToken
        .indexBarrier,
    ).toBeUndefined();
    expect(journal.commits).toEqual([]);
  } finally {
    await active.close();
  }
}, 20_000);

it("stops a signed executor worker from committing a new operation after sign-out", async () => {
  const session = new AbortController();
  const active = await pool(session);
  try {
    const { host, module } = active;
    const first = await host.write.create(
      driveDocumentModelModule.utils.createDocument(),
    );
    await first.readable;
    const count = async () =>
      (
        await module.database
          .selectFrom("Operation")
          .select((eb) => eb.fn.countAll().as("count"))
          .executeTakeFirstOrThrow()
      ).count;
    const committed = await count();
    session.abort();
    const write = async () => {
      const next = await host.write.create(
        driveDocumentModelModule.utils.createDocument(),
      );
      return next.written;
    };
    await expect(write()).rejects.toBeDefined();
    expect(await count()).toBe(committed);
  } finally {
    await active.close();
  }
}, 30000);
