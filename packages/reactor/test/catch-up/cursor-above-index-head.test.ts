import { PGlite } from "@electric-sql/pglite";
import { driveDocumentModelModule } from "@powerhousedao/shared/document-drive";
import {
  withSignaturePolicy,
  type DocumentModelModule,
  type OperationWithContext,
} from "@powerhousedao/shared/document-model";
import type { IProcessor } from "@powerhousedao/shared/processors";
import { documentModelDocumentModelModule } from "document-model";
import { Kysely, sql } from "kysely";
import { PGliteDialect } from "kysely-pglite-dialect";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReactorBuilder } from "../../src/core/reactor-builder.js";
import type { Database, InProcessReactorModule } from "../../src/core/types.js";
import { SKIPPED_DOCUMENT_MARKER } from "../../src/read-models/types.js";
import { JobStatus } from "../../src/shared/types.js";
import { createDocModelDocument } from "../factories.js";
import { DroppingEventBus } from "./helpers.js";

const INDEX_TABLE = "reactor.operation_index_operations";

type Deployment = { module: InProcessReactorModule; bus: DroppingEventBus };

type Cursors = {
  views: Record<string, number>;
  processors: Record<string, number>;
};

function recordingProcessor(): IProcessor & {
  received: OperationWithContext[];
} {
  const processor = {
    received: [] as OperationWithContext[],
    onOperations: (ops: OperationWithContext[]) => {
      processor.received.push(...ops);
      return Promise.resolve();
    },
    onDisconnect: () => Promise.resolve(),
  };
  return processor;
}

function receivedIds(processor: { received: OperationWithContext[] }) {
  return new Set(processor.received.map((op) => op.context.documentId));
}

describe("a cursor above the highest ordinal in the operation index", () => {
  let database: Kysely<Database>;
  let started: InProcessReactorModule[];

  beforeEach(() => {
    database = new Kysely<Database>({
      dialect: new PGliteDialect(new PGlite()),
    });
    started = [];
  });

  afterEach(async () => {
    for (const module of started) {
      await module.reactor.kill().completed;
    }
    await database.destroy();
  });

  async function deploy(): Promise<Deployment> {
    const bus = new DroppingEventBus();
    const module = await new ReactorBuilder()
      .withKysely(database)
      .withEventBus(bus)
      .withCatchUp({ intervalMs: 3_600_000 })
      .withDocumentModelSources([
        documentModelDocumentModelModule as unknown as DocumentModelModule,
        driveDocumentModelModule as unknown as DocumentModelModule,
      ])
      .buildModule();
    started.push(module);
    return { module, bus };
  }

  async function stop(previous: Deployment): Promise<void> {
    await previous.module.reactor.kill().completed;
    started = started.filter((module) => module !== previous.module);
  }

  async function settled(
    module: InProcessReactorModule,
    jobId: string,
  ): Promise<void> {
    await vi.waitUntil(
      async () => {
        const status = await module.reactor.getJobStatus(jobId);
        if (status.status === JobStatus.FAILED) {
          throw new Error(`Job failed: ${status.error?.message}`);
        }
        return status.status === JobStatus.READ_READY;
      },
      { timeout: 5000 },
    );
  }

  async function createLive(
    { module }: Deployment,
    documentId: string,
  ): Promise<void> {
    const job = await module.reactor.create(
      createDocModelDocument({ id: documentId }),
    );
    await settled(module, job.id);
  }

  /** Stored, never projected: the live path never sees it and no sweep runs. */
  async function createUnprojected(
    { module, bus }: Deployment,
    documentId: string,
  ): Promise<void> {
    const dropped = bus.dropWriteReadyFor(documentId);
    await module.reactor.create(createDocModelDocument({ id: documentId }));
    await dropped;
  }

  async function addProcessor(
    deployment: Deployment,
    processor: IProcessor,
  ): Promise<void> {
    await deployment.module.processorManager.registerFactory("pkg", () => [
      { processor, filter: { documentType: ["powerhouse/document-model"] } },
    ]);
  }

  async function createDrive(deployment: Deployment): Promise<void> {
    const drive = withSignaturePolicy(
      driveDocumentModelModule.utils.createDocument(),
      "legacy",
    );
    const job = await deployment.module.reactor.create(drive);
    await settled(deployment.module, job.id);
  }

  async function highestOrdinal(): Promise<number> {
    const result = await sql<{
      highest: string | number | null;
    }>`select max(ordinal) as highest from ${sql.raw(INDEX_TABLE)}`.execute(
      database,
    );
    return Number(result.rows[0]?.highest ?? 0);
  }

  /** Sets the ordinal sequence's last value, as a failover or restore can. */
  async function setOrdinalSequence(lastValue: number): Promise<void> {
    await sql`select setval(pg_get_serial_sequence(${INDEX_TABLE}, 'ordinal'), ${lastValue})`.execute(
      database,
    );
  }

  /** Takes ordinals no row will ever hold, as aborted writes leave them. */
  async function abortOrdinals(count: number): Promise<void> {
    for (let i = 0; i < count; i++) {
      await sql`select nextval(pg_get_serial_sequence(${INDEX_TABLE}, 'ordinal'))`.execute(
        database,
      );
    }
  }

  async function readCursors(): Promise<Cursors> {
    const views = await sql<{
      readModelId: string;
      lastOrdinal: string | number;
    }>`select "readModelId", "lastOrdinal" from reactor."ViewState"
       where position(${SKIPPED_DOCUMENT_MARKER} in "readModelId") = 0`.execute(
      database,
    );
    const processors = await sql<{
      processorId: string;
      lastOrdinal: string | number;
    }>`select "processorId", "lastOrdinal" from reactor."ProcessorCursor"`.execute(
      database,
    );
    return {
      views: Object.fromEntries(
        views.rows.map((row) => [row.readModelId, Number(row.lastOrdinal)]),
      ),
      processors: Object.fromEntries(
        processors.rows.map((row) => [
          row.processorId,
          Number(row.lastOrdinal),
        ]),
      ),
    };
  }

  /** Writes every stored cursor, as a start-up that read a sequence ahead of its rows did. */
  async function storeCursors(
    lastOrdinal: number,
    writtenAt: string,
  ): Promise<void> {
    await sql`update reactor."ViewState"
              set "lastOrdinal" = ${lastOrdinal},
                  "lastOperationTimestamp" = now() - ${writtenAt}::interval
              where position(${SKIPPED_DOCUMENT_MARKER} in "readModelId") = 0`.execute(
      database,
    );
    await sql`update reactor."ProcessorCursor" set "lastOrdinal" = ${lastOrdinal}`.execute(
      database,
    );
  }

  /** Processor cursor writes are queued, so this waits for them. */
  async function expectNoCursorAbove(highest: number): Promise<void> {
    await vi.waitFor(
      async () => {
        const { views, processors } = await readCursors();
        expect(Object.keys(views).length).toBeGreaterThan(0);
        expect(Object.keys(processors).length).toBeGreaterThan(0);
        const above = Object.entries({ ...views, ...processors }).filter(
          ([, lastOrdinal]) => lastOrdinal > highest,
        );
        expect(above).toEqual([]);
      },
      { timeout: 2000 },
    );
  }

  it("projects operations whose ordinals a switchback reissued below the cursors", async () => {
    const deployment = await deploy();
    const processor = recordingProcessor();
    await addProcessor(deployment, processor);
    await createDrive(deployment);
    await createLive(deployment, "doc-a");
    await deployment.module.catchUp.sweepNow();
    const head = await highestOrdinal();

    // A promoted standby holds the sequence page as WAL logged it: up to 32
    // values ahead of what the old primary handed out, with no rows behind them.
    await setOrdinalSequence(head + 30);
    await deployment.module.catchUp.sweepNow();
    // Switching back to the old primary resumes the sequence at its real value.
    await setOrdinalSequence(head);

    await createLive(deployment, "doc-b");
    await deployment.module.catchUp.sweepNow();

    await expect(
      deployment.module.documentView.get("doc-b"),
    ).resolves.toMatchObject({ header: { id: "doc-b" } });
    await vi.waitUntil(() => receivedIds(processor).has("doc-b"), {
      timeout: 2000,
    });
    await expectNoCursorAbove(await highestOrdinal());
  });

  it("settles gaps below the head and stops at the highest ordinal present", async () => {
    const deployment = await deploy();
    await addProcessor(deployment, recordingProcessor());
    await createDrive(deployment);
    await createLive(deployment, "doc-a");
    await abortOrdinals(5);
    await createLive(deployment, "doc-b");

    await deployment.module.catchUp.sweepNow();
    const head = await highestOrdinal();
    const { views } = await readCursors();
    expect(views["document-view"]).toBe(head);
    expect(views["processor-manager"]).toBe(head);

    await abortOrdinals(5);
    await deployment.module.catchUp.sweepNow();

    expect(await highestOrdinal()).toBe(head);
    await expectNoCursorAbove(head);

    await createLive(deployment, "doc-c");
    await deployment.module.catchUp.sweepNow();
    const after = await readCursors();
    expect(after.views["document-view"]).toBe(await highestOrdinal());
  });

  it("rewinds stored cursors above the head at start-up and applies what landed below them", async () => {
    const first = await deploy();
    await addProcessor(first, recordingProcessor());
    await createDrive(first);
    await createLive(first, "doc-a");
    await first.module.catchUp.sweepNow();
    const head = await highestOrdinal();
    // Rows the stored cursors were written after.
    await sql`update ${sql.raw(INDEX_TABLE)}
              set "writeTimestampUtcMs" = now() - interval '1 hour'
              where ordinal <= ${head}`.execute(database);

    // Stored but never projected: it landed below the cursors written next.
    await createUnprojected(first, "doc-c");
    await stop(first);
    await storeCursors(head + 30, "10 minutes");
    expect(await highestOrdinal()).toBeLessThan(head + 30);

    const second = await deploy();
    const processor = recordingProcessor();
    await addProcessor(second, processor);

    await expect(
      second.module.documentView.get("doc-c"),
    ).resolves.toMatchObject({ header: { id: "doc-c" } });
    await vi.waitUntil(() => receivedIds(processor).has("doc-c"), {
      timeout: 2000,
    });
    // It resumed where the stored cursor's rows end, not from the start.
    expect(receivedIds(processor).has("doc-a")).toBe(false);

    await createLive(second, "doc-d");
    await second.module.catchUp.sweepNow();
    await expect(
      second.module.documentView.get("doc-d"),
    ).resolves.toMatchObject({ header: { id: "doc-d" } });
    await vi.waitUntil(() => receivedIds(processor).has("doc-d"), {
      timeout: 2000,
    });
    await expectNoCursorAbove(await highestOrdinal());
  });

  it("rewinds, on a catch-up tick, a cursor the index fell below while running", async () => {
    const deployment = await deploy();
    const processor = recordingProcessor();
    await addProcessor(deployment, processor);
    await createDrive(deployment);
    await createLive(deployment, "doc-a");
    await deployment.module.catchUp.sweepNow();
    const head = await highestOrdinal();
    await createLive(deployment, "doc-lost-1");
    await createLive(deployment, "doc-lost-2");
    await createLive(deployment, "doc-lost-3");
    await deployment.module.catchUp.sweepNow();
    expect((await readCursors()).views["document-view"]).toBeGreaterThan(
      head + 4,
    );

    // A restore to an earlier point: the rows above `head` are gone, and the
    // sequence hands their numbers out again.
    await sql`delete from ${sql.raw(INDEX_TABLE)} where ordinal > ${head}`.execute(
      database,
    );
    await setOrdinalSequence(head);

    await createLive(deployment, "doc-c");
    expect(await highestOrdinal()).toBeLessThanOrEqual(head + 4);
    await deployment.module.catchUp.sweepNow();

    await expect(
      deployment.module.documentView.get("doc-c"),
    ).resolves.toMatchObject({ header: { id: "doc-c" } });
    await vi.waitUntil(() => receivedIds(processor).has("doc-c"), {
      timeout: 2000,
    });
    await expectNoCursorAbove(await highestOrdinal());
  });
});
