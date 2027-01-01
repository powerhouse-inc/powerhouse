import { expect, it, vi } from "vitest";
import { createIndexAdmin, ReactorBuilder } from "../../../index.js";
import { modelIndexStore } from "../../../src/indexes/read-model.js";
import { build } from "../fixture.js";
import { direct } from "./fixture.js";

it("includes outstanding reverse invalidations and pending feed inputs in operator progress", async () => {
  const host = await build(
    new ReactorBuilder().withModelIndexes({
      packageName: "app",
      indexes: { byTarget: direct },
    }),
  );
  const store = modelIndexStore(host.documentView)!;
  const db = store.database;
  const admin = createIndexAdmin(host.documentView, () => ({
    actor: "operator",
    tenant: "default",
    kind: "operator",
    hostSession: false,
    listedAdmin: true,
    permits: () => true,
  }));
  const status = async () => (await admin.status(direct)).generations[0];
  try {
    await store.flush();
    const pause = vi.spyOn(store, "wake").mockImplementation(() => {});
    try {
      const { generation } = await status();
      const queuedAt = new Date(Date.now() - 10000);
      await db
        .insertInto("IndexCandidateProbe")
        .values({
          generation,
          branch: "main",
          id: "probe",
          binding: "watch",
          lookup: "private lookup",
          targetAlias: "t",
        })
        .execute();
      await db
        .insertInto("IndexCandidateInvalidation")
        .values({
          generation,
          probe: "probe",
          revision: "1",
          queuedAt,
        })
        .execute();
      const reverse = await status();
      expect(reverse).toMatchObject({
        coverage: "partial",
        pending: 1,
        nextAction: "wait",
      });
      expect(reverse.oldestPendingMs).toBeGreaterThanOrEqual(9900);
      expect(JSON.stringify(reverse)).not.toContain("private lookup");
      const feed = await db
        .insertInto("IndexCandidateInput")
        .values({
          generation,
          alias: "r",
          documentId: "hidden",
          branch: "main",
          kind: "operations",
        })
        .returning(["id", "revision"])
        .executeTakeFirstOrThrow();
      expect(await status()).toMatchObject({ coverage: "partial", pending: 2 });
      await db
        .deleteFrom("IndexCandidateProbe")
        .where("id", "=", "probe")
        .execute();
      expect(await status()).toMatchObject({ coverage: "partial", pending: 1 });
      await db
        .updateTable("IndexCandidateInput")
        .set({ pending: false })
        .where("id", "=", feed.id)
        .execute();
      await db
        .insertInto("IndexCandidateFence")
        .values({
          input: feed.id,
          generation,
          revision: feed.revision,
          branch: "main",
        })
        .execute();
      const unavailable = await status();
      expect(unavailable).toMatchObject({
        coverage: "partial",
        pending: 0,
        nextAction: "restoreDependency",
        failures: [{ code: "PH-DM-INDEX-SOURCE" }],
      });
      expect(JSON.stringify(unavailable)).not.toContain("hidden");
      await db
        .insertInto("IndexCandidateRoute")
        .values({
          generation,
          alias: "folder",
          kind: "drive-folder",
          scanAfter: "hidden",
        })
        .execute();
      const scanning = await status();
      expect(scanning).toMatchObject({
        coverage: "scanning",
        scanPosition: expect.any(String),
      });
      expect(JSON.stringify(scanning)).not.toContain("hidden");
      await db
        .deleteFrom("IndexCandidateRoute")
        .where("generation", "=", generation)
        .execute();
      await db
        .deleteFrom("IndexCandidateInput")
        .where("generation", "=", generation)
        .execute();
      expect(await status()).toMatchObject({
        coverage: "complete",
        pending: 0,
        oldestPendingMs: null,
      });
    } finally {
      pause.mockRestore();
    }
  } finally {
    await host.reactorModule!.shutdown();
  }
}, 30000);
