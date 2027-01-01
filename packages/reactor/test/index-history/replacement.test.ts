import { afterEach, describe, expect, it } from "vitest";
import type { InProcessReactorClientModule } from "../../src/core/types.js";
import { installGeneration } from "../../src/indexes/generations.js";
import {
  advanceHistoryPurge,
  advanceHistoryRetirement,
  canSwapHistoryReplacement,
  settleHistoryReplacement,
} from "../../src/indexes/history/index.js";
import { modelIndexStore } from "../../src/indexes/read-model.js";
import {
  activity,
  create,
  fixture,
  post,
  purge,
  readDirect,
} from "./fixture.js";

let host: InProcessReactorClientModule;
afterEach(async () => {
  await host.reactorModule?.shutdown();
});

describe("history continuity and retirement", () => {
  it("restores verified physical events, catches later changes and rejects a stale release", async () => {
    host = await fixture([activity]);
    const store = modelIndexStore(host.documentView)!;
    const plan = store.identify(activity);
    const db = host.reactorModule!.database;
    const id = await create(host);
    await post(host, id, "approved");
    const before = await readDirect(host, activity);
    const prior = await store.serving(plan);
    const next = await installGeneration(db, plan, prior.generation);
    const settle = () =>
      settleHistoryReplacement(db, plan, prior.generation, next.generation);
    const swap = () =>
      db
        .transaction()
        .execute((trx) =>
          canSwapHistoryReplacement(
            trx,
            plan,
            prior.generation,
            next.generation,
          ),
        );
    expect(await swap()).toBe(false);
    expect(await settle()).toBe("progress");
    expect(await settle()).toBe("ready");
    expect(await swap()).toBe(true);
    const copy = await db
      .selectFrom("IndexHistoryStream")
      .selectAll()
      .where("generation", "=", next.generation)
      .executeTakeFirstOrThrow();
    const original = await db
      .selectFrom("IndexHistoryStream")
      .selectAll()
      .where("generation", "=", prior.generation)
      .executeTakeFirstOrThrow();
    expect(copy.receipt).toBe(original.receipt);
    expect(copy.id).not.toBe(original.id);
    await db
      .updateTable("IndexHistoryEvent")
      .set({ projected: "{}" })
      .where("stream", "=", original.id)
      .execute();
    expect(await swap()).toBe(false);
    expect(await settle()).toBe("waiting");
    expect((await store.serving(plan)).generation).toBe(prior.generation);
    expect((await readDirect(host, activity)).rows).toEqual(before.rows);
    expect(await settle()).toBe("progress");
    expect(await swap()).toBe(true);
    const target = () =>
      db
        .selectFrom("IndexHistoryEvent as e")
        .innerJoin("IndexHistoryStream as s", "s.id", "e.stream")
        .select(["e.stream", "e.projected", "s.branch"])
        .where("s.generation", "=", next.generation)
        .executeTakeFirstOrThrow();
    await db
      .updateTable("IndexHistoryStream")
      .set({ branch: "moved" })
      .where("generation", "=", next.generation)
      .execute();
    expect(await swap()).toBe(false);
    expect(await settle()).toBe("progress");
    const verified = await target();
    expect(verified.branch).toBe("main");
    expect(verified.projected).toContain("approved");
    await db
      .updateTable("IndexHistoryEvent")
      .set({ projected: "{}" })
      .where("stream", "=", verified.stream)
      .execute();
    expect(await swap()).toBe(false);
    await store.flush();
    expect((await store.serving(plan)).generation).toBe(next.generation);
    expect(await before.revalidate()).toBe(false);
    expect((await target()).projected).toEqual(verified.projected);
    expect((await readDirect(host, activity)).rows).toEqual(before.rows);
  });

  it.each(["purge", "retirement"] as const)(
    "deletes at most one 128-event page per step of %s",
    async (mode) => {
      host = await fixture([activity]);
      const db = host.reactorModule!.database;
      const id = await create(host);
      await post(host, id, "record");
      await readDirect(host, activity);
      const stream = await db
        .selectFrom("IndexHistoryStream")
        .selectAll()
        .executeTakeFirstOrThrow();
      const event = await db
        .selectFrom("IndexHistoryEvent")
        .selectAll()
        .executeTakeFirstOrThrow();
      await db
        .insertInto("IndexHistoryEvent")
        .values(
          Array.from({ length: 259 }, (_, i) => ({
            ...event,
            position: i + 1,
            occurrence: "event-" + i,
          })),
        )
        .execute();
      const remaining = () =>
        db
          .selectFrom("IndexHistoryEvent")
          .select("position")
          .where("stream", "=", stream.id)
          .execute();
      if (mode === "purge") {
        await purge(host, id);
        expect(await remaining()).toHaveLength(132);
        expect(
          await db
            .selectFrom("IndexHistoryCleanup")
            .select("documentId")
            .execute(),
        ).toEqual([{ documentId: id }]);
        expect(await advanceHistoryPurge(db, id)).toBe(true);
        expect(await remaining()).toHaveLength(4);
        expect(await advanceHistoryPurge(db, id)).toBe(false);
        expect(
          await db
            .selectFrom("IndexHistoryCleanup")
            .select("documentId")
            .execute(),
        ).toEqual([]);
        expect((await readDirect(host, activity)).rows.e).toEqual([]);
      } else {
        await db
          .updateTable("IndexCatalog")
          .set({ status: "retired" })
          .where("generation", "=", stream.generation)
          .execute();
        await expect(
          db
            .deleteFrom("IndexCatalog")
            .where("generation", "=", stream.generation)
            .execute(),
        ).rejects.toThrow();
        expect(await remaining()).toHaveLength(260);
        expect(await advanceHistoryRetirement(db, stream.generation)).toBe(
          true,
        );
        expect(await remaining()).toHaveLength(132);
        expect(await advanceHistoryRetirement(db, stream.generation)).toBe(
          true,
        );
        expect(await remaining()).toHaveLength(4);
        expect(await advanceHistoryRetirement(db, stream.generation)).toBe(
          false,
        );
      }
      expect(await remaining()).toEqual([]);
      expect(
        await db.selectFrom("IndexHistoryStream").select("id").execute(),
      ).toEqual([]);
    },
  );
});
