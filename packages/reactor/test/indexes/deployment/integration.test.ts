import { Kysely, PostgresDialect } from "kysely";
import { Pool } from "pg";
import { expect, it, onTestFinished, vi } from "vitest";
import { ReactorBuilder } from "../../../src/core/reactor-builder.js";
import type {
  Database,
  InProcessReactorClientModule,
} from "../../../src/core/types.js";
import { modelIndexStore } from "../../../src/indexes/read-model.js";
import { PgDatabase, PG_URL } from "../../purge/e2e/harness.js";
import { Assignment, build } from "../fixture.js";

async function deployment() {
  const database = await PgDatabase.create(
    "test_index_deployment_" + crypto.randomUUID().replaceAll("-", ""),
  );
  const url = new URL(PG_URL);
  url.pathname = "/" + database.name;
  const hosts: InProcessReactorClientModule[] = [];
  const pools: Pool[] = [];
  onTestFinished(async () => {
    for (const host of hosts) await host.reactorModule!.shutdown();
    for (const pool of pools) if (!pool.ending) await pool.end();
    await database.destroy({ requireDisconnected: true });
  });
  return async (revision: string) => {
    const pool = new Pool({ connectionString: url.toString() });
    pools.push(pool);
    const db = new Kysely<Database>({
      dialect: new PostgresDialect({ pool }),
    });
    const host = await build(
      new ReactorBuilder()
        .withKysely(db)
        .withIndexPolicy({ tenant: "test", revision }),
    );
    hosts.push(host);
    const store = modelIndexStore(host.documentView)!;
    await store.flush();
    return { host, store };
  };
}

it.runIf(process.env.REACTOR_TEST_PG_URL)(
  "keeps the serving generation through a second host unloading, a restart and a policy roll",
  async () => {
    const open = await deployment();
    async function start(revision: string) {
      const { host, store } = await open(revision);
      const plan = store.identify(Assignment.indexes.byLabel);
      const { generation } = await store.serving(plan);
      return { host, plan, store, generation };
    }
    const a = await start("1");
    const { byLabel } = Assignment.indexes;
    for (let i = 0; i < 2; i++)
      await (
        await a.host.write.create(Assignment.utils.createDocument())
      ).readable;
    await a.store.flush();
    const b = await start("1");
    expect(b.generation).toBe(a.generation);
    const db = b.store.database;
    const leases = () =>
      db
        .selectFrom("IndexHostLease")
        .select("host")
        .where("binding", "=", b.plan.binding)
        .execute();
    expect(await leases()).toHaveLength(2);
    const page = await b.host.read.queryIndex(byLabel, {
      snapshot: true,
      limit: 1,
    });
    a.store.registry.unregisterModules(Assignment.documentModel.global.id);
    await a.store.flush();
    expect(await leases()).toHaveLength(1);
    await expect(a.host.read.queryIndex(byLabel)).rejects.toMatchObject({
      code: "INDEX_DENIED",
    });
    const c = await start("2");
    expect(c.generation).not.toBe(b.generation);
    expect((await page.next!()).results).toHaveLength(1);
    expect((await b.host.read.queryIndex(byLabel)).results).toHaveLength(2);
    await b.host.reactorModule!.shutdown();
    const d = await start("1");
    expect(d.generation).toBe(b.generation);
    expect((await d.host.read.queryIndex(byLabel)).results).toHaveLength(2);
    d.store.registry.unregisterModules(Assignment.documentModel.global.id);
    await d.store.flush();
    expect((await c.host.read.queryIndex(byLabel)).results).toHaveLength(2);
    await vi.waitFor(
      async () => {
        const retired = await c.store.database
          .selectFrom("IndexCatalog")
          .select("generation")
          .where("generation", "=", d.generation)
          .executeTakeFirst();
        expect(retired).toBeUndefined();
      },
      { timeout: 10000 },
    );
    for (const table of [
      "IndexEntry",
      "IndexInput",
      "IndexRoute",
      "IndexComparison",
    ] as const) {
      expect(
        await c.store.database
          .selectFrom(table)
          .select("generation")
          .where("generation", "=", b.generation)
          .execute(),
      ).toEqual([]);
    }
  },
  60000,
);

it.runIf(process.env.REACTOR_TEST_PG_URL)(
  "fences a peer's deployment even when the host adding a restriction has no matching plan",
  async () => {
    const open = await deployment();
    const { byLabel } = Assignment.indexes;
    const reader = await open("one");
    for (let i = 0; i < 2; i++)
      await (
        await reader.host.write.create(Assignment.utils.createDocument())
      ).readable;
    await reader.store.flush();
    const page = await reader.host.read.queryIndex(byLabel, {
      limit: 1,
      snapshot: true,
    });
    expect(page.results).toHaveLength(1);
    const other = await open("one");
    other.store.registry.unregisterModules("test/assignment");
    await other.store.flush();
    other.store.registry.registerIndexPackages({
      packageName: "restrictions",
      indexRestrictions: [
        {
          documentType: "test/assignment",
          version: 1,
          deny: [["state", "global", "priority"]],
        },
      ],
    });
    await other.store.flush();
    await expect(reader.host.read.queryIndex(byLabel)).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
    await expect(page.next!()).rejects.toMatchObject({
      code: expect.stringMatching(/^INDEX_(CURSOR_STALE|UNAVAILABLE)$/),
    });
    await other.host.reactorModule!.shutdown();
    await reader.host.reactorModule!.shutdown();
    const reopened = await open("one");
    expect(reopened.store.identify(byLabel).blocked).toBe("ACCESS");
    await expect(reopened.host.read.queryIndex(byLabel)).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
    const approved = await open("two");
    expect((await approved.host.read.queryIndex(byLabel)).results).toHaveLength(
      2,
    );
  },
  60000,
);
