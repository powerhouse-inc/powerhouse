import { afterAll, afterEach, describe, expect, it, vi } from "vitest";
import {
  Kysely,
  PostgresDialect,
  sql,
  type Migration,
  type Transaction,
} from "kysely";
import { Pool } from "pg";
import type { Database } from "../../src/core/types.js";
import { lockIndexRoutes } from "../../src/indexes/generations.js";
import {
  advanceProviderRetirement,
  canSwapProviderReplacement,
  settleProviderReplacement,
} from "../../src/indexes/providers/index.js";
import * as replacement from "../../src/storage/migrations/042_create_index_extension_replacement.js";
import {
  ProviderDatabases,
  lookup,
  requests,
  type Fixture,
} from "./fixture.js";

const databases = new ProviderDatabases();
const connectionString = process.env.REACTOR_TEST_PG_URL;
let f: Fixture;
afterEach(async () => {
  await f.host.shutdown();
  vi.restoreAllMocks();
});
afterAll(() => databases.close());

async function begin() {
  const current = await f.db
    .selectFrom("IndexCatalog")
    .selectAll()
    .where("generation", "=", f.generation)
    .executeTakeFirstOrThrow();
  const generation = crypto.randomUUID();
  await f.db
    .insertInto("IndexCatalog")
    .values({
      ...current,
      generation,
      status: "building",
      replaces: f.generation,
      scanAfter: "",
    })
    .execute();
  return {
    generation,
    settle: () =>
      settleProviderReplacement(f.db, f.plan, f.generation, generation, f.host),
    check: () =>
      f.db
        .transaction()
        .execute((trx) =>
          canSwapProviderReplacement(trx, f.plan, f.generation, generation),
        ),
    swap: () =>
      f.db.transaction().execute(async (trx) => {
        await lockIndexRoutes(trx);
        await trx
          .selectFrom("IndexCatalog")
          .select("generation")
          .orderBy("generation")
          .forUpdate()
          .execute();
        expect(
          await canSwapProviderReplacement(
            trx,
            f.plan,
            f.generation,
            generation,
          ),
        ).toBe(true);
        await trx
          .updateTable("IndexCatalog")
          .set({ status: "retired" })
          .where("generation", "=", f.generation)
          .execute();
        await trx
          .updateTable("IndexCatalog")
          .set({ status: "active" })
          .where("generation", "=", generation)
          .execute();
        await trx
          .deleteFrom("IndexExtensionScan")
          .where("generation", "=", generation)
          .execute();
      }),
    project: (id: string, label: string) =>
      f.db
        .transaction()
        .execute((trx) =>
          f.project(trx, id, label, crypto.randomUUID(), generation),
        ),
  };
}

describe("provider generation replacement", () => {
  it.runIf(connectionString)(
    "serializes provider publication and the final swap across PostgreSQL connections",
    async ({ onTestFinished }) => {
      const pg = new Kysely<Database>({
        dialect: new PostgresDialect({
          pool: new Pool({ connectionString, max: 3 }),
        }),
      });
      const schema = "provider_swap_" + crypto.randomUUID().replaceAll("-", "");
      onTestFinished(async () => {
        await pg.schema.dropSchema(schema).ifExists().cascade().execute();
        await pg.destroy();
      });
      f = await databases.environment(undefined, pg, schema);
      await f.provision();
      await f.write("d", "notes");
      const build = await begin();
      expect(await build.settle()).toBe("ready");
      const publish = (trx: Transaction<Database>) =>
        trx
          .updateTable("IndexProviderOutbox")
          .set({ status: "applied", receipt: "unverified" })
          .where("generation", "=", f.generation)
          .execute();
      const blocked = (
        work: (trx: Transaction<Database>) => Promise<unknown>,
      ) =>
        expect(
          f.db.transaction().execute(async (trx) => {
            await sql`set local lock_timeout='100ms'`.execute(trx);
            await work(trx);
          }),
        ).rejects.toMatchObject({ code: "55P03" });
      await f.db.transaction().execute(async (trx) => {
        await publish(trx);
        await blocked(lockIndexRoutes);
      });
      expect(await build.check()).toBe(false);
      await build.project("d", "notes");
      await f.host.reconcile();
      expect(await build.settle()).toBe("ready");
      await f.db.transaction().execute(async (trx) => {
        await lockIndexRoutes(trx);
        await blocked(publish);
      });
      await build.swap();
      await expect(
        f.read(lookup("notes", requests.name)),
      ).rejects.toMatchObject({
        code: "INDEX_UNAVAILABLE",
      });
    },
  );

  it("keeps G1 serving if G2 loses a delivery acknowledgement and recovers after restart", async () => {
    f = await databases.fixture();
    await f.write("d", "notes");
    await f.host.dispatch();
    const build = await begin();
    expect(await build.check()).toBe(false);
    await build.project("d", "notes");
    expect(await build.settle()).toBe("waiting");
    const apply = f.adapter.apply.bind(f.adapter);
    vi.spyOn(f.adapter, "apply").mockImplementationOnce(
      async (mutation, signal) => {
        await apply(mutation, signal);
        throw new Error("connection interrupted after application");
      },
    );
    expect(await f.host.dispatch()).toBe(false);
    expect(await build.check()).toBe(false);
    const search = vi.spyOn(f.adapter, "search");
    expect(await f.read(lookup("notes", requests.name))).toHaveLength(1);
    expect(search).toHaveBeenCalledTimes(1);
    await f.restart();
    expect(await build.settle()).toBe("ready");
    expect(await build.check()).toBe(true);
    const copies = await f.outbox();
    expect(copies).toHaveLength(2);
    expect(copies[0].resource).not.toBe(copies[1].resource);
    await f.db
      .updateTable("IndexProviderOutbox")
      .set({ receipt: "stale" })
      .where("generation", "=", build.generation)
      .execute();
    expect(await build.check()).toBe(false);
    expect(await build.settle()).toBe("waiting");
    await f.host.reconcile();
    expect(await build.settle()).toBe("ready");
    await build.swap();
    expect((await f.outbox()).every((row) => row.status === "applied")).toBe(
      true,
    );
    await expect(f.read(lookup("notes", requests.name))).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
    expect(await advanceProviderRetirement(f.db, f.generation)).toBe(false);
    await f.host.dispatch();
    expect(await f.outbox()).toMatchObject([
      { generation: build.generation, status: "applied" },
    ]);
  });

  it("preserves the serving replica when a caller aborts an in-flight G2 upload", async () => {
    f = await databases.fixture();
    await f.write("d", "notes");
    await f.host.dispatch();
    const build = await begin();
    await build.project("d", "notes");
    const entered = Promise.withResolvers<void>();
    vi.spyOn(f.adapter, "apply").mockImplementationOnce(async (_, signal) => {
      entered.resolve();
      await new Promise<void>((resolve) =>
        signal.addEventListener("abort", () => resolve(), { once: true }),
      );
      throw new Error("upload interrupted");
    });
    const controller = new AbortController();
    const dispatch = f.host.dispatch(controller.signal);
    await entered.promise;
    controller.abort();
    await expect(dispatch).rejects.toMatchObject({ code: "INDEX_TIMEOUT" });
    expect(
      (await f.outbox()).find((row) => row.generation === build.generation),
    ).toMatchObject({ status: "pending" });
    const search = vi.spyOn(f.adapter, "search");
    expect(await f.read(lookup("notes", requests.name))).toHaveLength(1);
    expect(search).toHaveBeenCalledTimes(1);
    expect(await build.settle()).toBe("waiting");
    expect(await f.host.dispatch()).toBe(true);
    expect(await build.settle()).toBe("ready");
  });

  it("keeps all outstanding comparisons when the host stops during inspection", async () => {
    f = await databases.fixture();
    await f.write("a", "notes");
    await f.write("b", "tasks");
    const build = await begin();
    await build.project("a", "notes");
    await build.project("b", "tasks");
    await f.host.dispatch();
    const entered = Promise.withResolvers<void>();
    vi.spyOn(f.adapter, "inspect").mockImplementationOnce(async (_, signal) => {
      entered.resolve();
      await new Promise<void>((resolve) =>
        signal.addEventListener("abort", () => resolve(), { once: true }),
      );
      throw new Error("verification interrupted");
    });
    const verification = build.settle();
    await entered.promise;
    await f.host.shutdown();
    expect(await verification).toBe("waiting");
    expect(await build.check()).toBe(false);
    await f.restart();
    expect(await build.settle()).toBe("ready");
    expect(await build.check()).toBe(true);
  });

  it("rejects a G1 response if the serving generation changes during provider search", async () => {
    f = await databases.fixture();
    await f.write("d", "notes");
    const build = await begin();
    await build.project("d", "notes");
    await f.host.dispatch();
    expect(await build.settle()).toBe("ready");
    const search = f.adapter.search.bind(f.adapter);
    vi.spyOn(f.adapter, "search").mockImplementationOnce(
      async (query, signal) => {
        const result = await search(query, signal);
        await build.swap();
        return result;
      },
    );
    await expect(f.read(lookup("notes", requests.name))).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
  });

  it("withdraws a G1 upload acknowledged after the swap without losing the serving G2 resource", async () => {
    f = await databases.fixture();
    await f.write("d", "notes");
    const build = await begin();
    await build.project("d", "notes");
    await f.host.dispatch();
    const old = await f.db
      .updateTable("IndexProviderOutbox")
      .set({ status: "pending", receipt: null })
      .where("generation", "=", f.generation)
      .returning("resource")
      .executeTakeFirstOrThrow();
    expect(await build.settle()).toBe("ready");
    const apply = f.adapter.apply.bind(f.adapter);
    vi.spyOn(f.adapter, "apply").mockImplementationOnce(
      async (command, signal) => {
        const result = await apply(command, signal);
        await build.swap();
        return result;
      },
    );
    expect(await f.host.dispatch()).toBe(true);
    expect(await f.outbox()).toMatchObject([
      { generation: build.generation, status: "applied" },
    ]);
    expect(
      (await f.remoteRows()).find((r) => r.resource === old.resource)?.payload,
    ).toBeNull();
    const search = vi.spyOn(f.adapter, "search");
    expect(
      await f.read(
        lookup("notes", requests.name),
        undefined,
        undefined,
        build.generation,
      ),
    ).toHaveLength(1);
    expect(search).toHaveBeenCalledTimes(1);
  });

  it("reopens comparison for a late G1 publication and clears the tombstoned obligation", async () => {
    f = await databases.fixture();
    const build = await begin();
    expect(await build.settle()).toBe("ready");
    await f.write("late", "needed");
    expect(await build.settle()).toBe("ready");
    expect(await build.check()).toBe(true);
    await f.host.dispatch();
    expect(await build.check()).toBe(false);
    expect(await build.settle()).toBe("waiting");
    await f.tombstone("late", "purge");
    expect(await build.check()).toBe(true);
    expect(await f.outbox()).toMatchObject([{ status: "deleting" }]);
  });

  it("leaves a new comparison revision when a resource changes during provider inspection", async () => {
    f = await databases.fixture();
    await f.write("d", "notes");
    const build = await begin();
    await build.project("d", "notes");
    await f.host.dispatch();
    const inspect = f.adapter.inspect.bind(f.adapter);
    vi.spyOn(f.adapter, "inspect").mockImplementationOnce(
      async (resources, signal) => {
        const observed = await inspect(resources, signal);
        await f.write("d", "changed");
        return observed;
      },
    );
    expect(await build.settle()).not.toBe("ready");
    expect(await build.check()).toBe(false);
    await f.host.dispatch();
    expect(await build.settle()).toBe("waiting");
    await build.project("d", "changed");
    await f.host.dispatch();
    expect(await build.settle()).toBe("ready");
  });

  it("closes a retired generation without rewriting every outbox row and drains in pages", async () => {
    f = await databases.fixture();
    await f.write("d", "notes");
    const [row] = await f.outbox();
    await f.db
      .insertInto("IndexProviderOutbox")
      .values(
        Array.from({ length: 129 }, (_, n) => ({
          ...row,
          input: "input-" + n,
          resource: "resource-" + n,
        })),
      )
      .execute();
    await f.db
      .updateTable("IndexCatalog")
      .set({ status: "retired" })
      .where("generation", "=", f.generation)
      .execute();
    expect(
      (await f.outbox()).filter((o) => o.status === "pending"),
    ).toHaveLength(130);
    expect(await advanceProviderRetirement(f.db, f.generation)).toBe(true);
    expect(
      (await f.outbox()).filter((o) => o.status === "pending"),
    ).toHaveLength(2);
    expect(await advanceProviderRetirement(f.db, f.generation)).toBe(false);
    expect(
      (await f.outbox()).every(
        (row) => row.status === "deleting" && row.revision === 2,
      ),
    ).toBe(true);
  });

  it("restores the former generation trigger on migration rollback and upgrades an existing build", async () => {
    f = await databases.fixture();
    const migration: Migration = replacement;
    if (!migration.down) throw new Error("A reversible migration is required.");
    await migration.down(f.db);
    await f.write("d", "notes");
    const build = await begin();
    await migration.up(f.db);
    expect(await build.check()).toBe(false);
    await f.host.dispatch();
    expect(await build.settle()).toBe("waiting");
    await migration.down(f.db);
    await f.db
      .updateTable("IndexCatalog")
      .set({ status: "retired" })
      .where("generation", "=", f.generation)
      .execute();
    expect(await f.outbox()).toMatchObject([{ status: "deleting" }]);
  });
});
