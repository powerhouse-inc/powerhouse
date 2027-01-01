import { PGlite } from "@electric-sql/pglite";
import {
  ConsistencyTracker,
  EventBus,
  isPurgeMarker,
  JobStatus,
  REACTOR_SCHEMA,
  ReactorBuilder,
  ReactorClientBuilder,
  ReactorEventTypes,
  type Database,
  type IReactor,
  type JobWriteReadyEvent,
} from "@powerhousedao/reactor";
import type { PHDocument } from "@powerhousedao/shared/document-model";
import { documentModelDocumentModelModule } from "document-model";
import { Kysely, PostgresDialect } from "kysely";
import { PGliteDialect } from "kysely-pglite-dialect";
import { Pool } from "pg";
import { afterEach, expect, vi } from "vitest";
import { ReactorDriveClient } from "../../src/client/reactor-drive-client.js";
import { reactorDriveDocumentModelModule } from "../../src/module.js";
import { NodeProcessor } from "../../src/processors/node-processor.js";
import { DriveNodeView } from "../../src/read-model/drive-node-view.js";
import type { ReactorDriveDatabase } from "../../src/schema/tables.js";
import { createP256Signer } from "./p256-signer.js";

const PG_TEST_URL =
  process.env.REACTOR_TEST_PG_URL ??
  "postgres://postgres:postgres@localhost:5433/reactor";

type DropRule = {
  matches: (event: JobWriteReadyEvent) => boolean;
  resolve: (event: JobWriteReadyEvent) => void;
};

/** Drops one matching JOB_WRITE_READY before any subscriber sees it. */
class DroppingEventBus extends EventBus {
  private readonly rules: DropRule[] = [];

  dropWriteReady(
    matches: (event: JobWriteReadyEvent) => boolean,
  ): Promise<JobWriteReadyEvent> {
    return new Promise((resolve) => {
      this.rules.push({ matches, resolve });
    });
  }

  dropWriteReadyFor(documentId: string): Promise<JobWriteReadyEvent> {
    return this.dropWriteReady((event) =>
      event.operations.some((op) => op.context.documentId === documentId),
    );
  }

  dropMarkerFor(documentId: string): Promise<JobWriteReadyEvent> {
    return this.dropWriteReady((event) =>
      event.operations.some(
        (op) =>
          isPurgeMarker(op.operation) && op.context.documentId === documentId,
      ),
    );
  }

  override async emit(type: number, data: unknown): Promise<void> {
    if (type === ReactorEventTypes.JOB_WRITE_READY) {
      const event = data as JobWriteReadyEvent;
      const index = this.rules.findIndex((rule) => rule.matches(event));
      if (index !== -1) {
        const [rule] = this.rules.splice(index, 1);
        rule!.resolve(event);
        return;
      }
    }
    return super.emit(type, data);
  }
}

type Backend = {
  db: Kysely<unknown>;
  close(): Promise<void>;
};

let databaseCount = 0;

function pgliteBackend(): Promise<Backend> {
  const pg = new PGlite();
  const db = new Kysely<unknown>({ dialect: new PGliteDialect(pg) });
  return Promise.resolve({
    db,
    async close() {
      await db.destroy();
      await pg.close();
    },
  });
}

async function postgresBackend(): Promise<Backend> {
  const name = `reactor_drive_test_${process.pid}_${databaseCount++}`;
  const admin = new Pool({ connectionString: PG_TEST_URL });
  await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
  await admin.query(`CREATE DATABASE "${name}"`);
  const url = new URL(PG_TEST_URL);
  url.pathname = `/${name}`;
  const pool = new Pool({ connectionString: url.toString(), max: 10 });
  pool.on("error", (error: Error & { code?: string }) => {
    if (error.code !== "57P01") throw error;
  });
  const db = new Kysely<unknown>({ dialect: new PostgresDialect({ pool }) });
  return {
    db,
    async close() {
      try {
        await db.destroy();
      } finally {
        await admin.query(`DROP DATABASE IF EXISTS "${name}" WITH (FORCE)`);
        await admin.end();
      }
    },
  };
}

type Tables<T> = { [K in keyof T]: T[K] };

async function startHarness(
  db: Kysely<unknown>,
  configure?: (builder: ReactorBuilder) => void,
) {
  const bus = new DroppingEventBus();
  const reactorBuilder = new ReactorBuilder()
    .withKysely(db.withTables<Tables<Database>>())
    .withEventBus(bus)
    .withCatchUp({ intervalMs: 3_600_000 })
    .withDocumentModelSources([
      reactorDriveDocumentModelModule,
      documentModelDocumentModelModule,
    ])
    .withReadModelFactory(async ({ operationIndex, writeCache }) => {
      const processor = new NodeProcessor(
        db,
        REACTOR_SCHEMA,
        operationIndex,
        writeCache,
        new ConsistencyTracker(),
      );
      await processor.init();
      return processor;
    });
  const signer = await createP256Signer();
  const view = db
    .withTables<Tables<ReactorDriveDatabase>>()
    .withSchema(REACTOR_SCHEMA);
  const clientBuilder = new ReactorClientBuilder()
    .withReactorBuilder(reactorBuilder)
    .withSigner(signer);
  const nodeView = new DriveNodeView(view);
  if (configure) {
    configure(reactorBuilder);
    clientBuilder.withDriveNodeSource(nodeView);
  }
  const built = await clientBuilder.buildModule();
  const module = built.reactorModule!;
  return {
    module,
    db,
    read: built.read,
    write: built.write,
    reactor: module.reactor,
    client: built.client,
    signer,
    bus,
    drives: new ReactorDriveClient({
      read: built.read,
      write: built.write,
      readModel: nodeView,
    }),
    nodeView,
    view,
    async kill() {
      await module.reactor.kill().completed;
    },
  };
}

export async function succeeded(
  reactor: IReactor,
  jobId: string,
): Promise<void> {
  await vi.waitUntil(
    async () => {
      const info = await reactor.getJobStatus(jobId);
      if (info.status === JobStatus.FAILED) {
        throw new Error(
          `job ${jobId} failed: ${info.error?.name}: ${info.error?.message}`,
        );
      }
      return info.status === JobStatus.READ_READY;
    },
    { timeout: 20_000, interval: 20 },
  );
}

export function childDocument(name: string): PHDocument {
  const doc = documentModelDocumentModelModule.utils.createDocument();
  doc.header.name = name;
  return doc;
}

// An open xid anywhere in the cluster holds the watermark below the head.
export async function sweepSettled(h: DriveHarness): Promise<void> {
  const watermark = h.module.settledWatermark;
  await watermark.refresh();
  const { head } = watermark.status();
  await vi.waitFor(
    async () => expect(await watermark.refresh()).toBeGreaterThanOrEqual(head),
    { timeout: 10_000 },
  );
  await h.module.catchUp.sweepNow();
}

export const driveBackends = [
  ["PGlite", pgliteBackend],
  ["Postgres", postgresBackend],
] as const;
export type DriveHarness = Awaited<ReturnType<typeof startHarness>>;

export function driveFixture(open: () => Promise<Backend>) {
  let backend: Backend | undefined;
  let harness: DriveHarness | undefined;
  afterEach(async () => {
    try {
      await harness?.kill();
    } finally {
      await backend?.close();
      backend = undefined;
      harness = undefined;
    }
  });
  async function database() {
    backend ??= await open();
    return backend.db;
  }
  async function start(configure?: (builder: ReactorBuilder) => void) {
    harness = await startHarness(await database(), configure);
    return harness;
  }
  return { database, start };
}
