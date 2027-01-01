import { PGlite } from "@electric-sql/pglite";
import { Kysely } from "kysely";
import { PGliteDialect } from "kysely-pglite-dialect";
import {
  defineDocumentModel,
  markModelIndexSelector,
  materialize,
  ph,
  sealIndexSelectorProgram,
} from "document-model";
import { describe, expect, expectTypeOf, it, vi } from "vitest";
import { ReactorBuilder } from "../../src/core/reactor-builder.js";
import type { Database } from "../../src/core/types.js";
import { createIndexAdmin } from "../../src/indexes/admin.js";
import { bindModelIndexes } from "../../src/indexes/client.js";
import { modelIndexStore } from "../../src/indexes/read-model.js";
import { acceptIndexSelectorRevisions } from "../../src/indexes/selector-revisions.js";
import {
  REACTOR_SCHEMA,
  runMigrations,
} from "../../src/storage/migrations/migrator.js";
import { build } from "./fixture.js";

const program = sealIndexSelectorProgram({
  id: ["test/review", 1, "byRisk", "select"],
  revision: 1,
  toolchain: "test",
  body: [
    "array",
    [
      [
        "if",
        [
          "binary",
          ">",
          ["get", ["slot", 0], ["literal", "score"]],
          ["literal", 80],
        ],
        ["literal", "HIGHER"],
        ["literal", "LOW"],
      ],
    ],
  ],
});
const declaration = vi.fn(
  ({ score }: { score: number }): readonly ["HIGHER" | "LOW"] => [
    score > 80 ? "HIGHER" : "LOW",
  ],
);
const review = defineDocumentModel({
  name: "Review",
  id: program.id[0],
  description: "",
  extension: "review",
  version: 1,
  author: { name: "Test" },
  scopes: {
    global: {
      schema: ph.object("ReviewState", {
        fields: { score: ph.Int({ required: true }) },
      }),
      initialValue: { score: 80 },
    },
  },
});
const scores = review.module("scores", {
  operations: ({ global }) => ({
    setScore: global({
      input: { score: ph.Int({ required: true }) },
      reduce(state, { score }) {
        state.score = score;
      },
    }),
  }),
});
const Review = materialize(
  review.version({
    modules: [scores],
    indexes: ({ doc, index }) => ({
      byScore: index(doc.state.global.score),
      byRisk: index.compute({
        revision: 1,
        key: [ph.enum("Risk", { values: ["HIGHER", "LOW"] })],
        inputs: { score: doc.state.global.score },
        select: markModelIndexSelector(declaration, program.programDigest),
      }),
    }),
  }),
);
function builder() {
  return new ReactorBuilder()
    .withDocumentModelSources([Review])
    .withModelIndexes({
      packageName: "review",
      indexSelectorPrograms: [program],
    });
}

function revised(
  newer = sealIndexSelectorProgram({
    ...program,
    revision: 2,
    body: ["array", [["literal", "HIGHER"]]],
  }),
) {
  const updated = materialize(
    review.version({
      modules: [scores],
      indexes: ({ doc, index }) => ({
        byScore: index(doc.state.global.score),
        byRisk: index.compute({
          revision: newer.revision,
          key: [ph.enum("Risk", { values: ["HIGHER", "LOW"] })],
          inputs: { score: doc.state.global.score },
          select: markModelIndexSelector(
            () => ["HIGHER"] as const,
            newer.programDigest,
          ),
        }),
      }),
    }),
  );
  return { newer, updated };
}

describe("isolated installed selector runtime", () => {
  it.each(["startup", "replacement"])(
    "isolates a stored revision conflict during %s and recovers on a new revision",
    async (phase) => {
      const db = new Kysely<Database>({
        dialect: new PGliteDialect(new PGlite()),
      });
      const { newer, updated } = revised();
      const approved = sealIndexSelectorProgram({
        ...program,
        body: ["array", [["literal", "LOW"]]],
      });
      const scoped = db.withSchema(REACTOR_SCHEMA);
      expect((await runMigrations(db)).success).toBe(true);
      await acceptIndexSelectorRevisions(scoped, "default", [approved]);
      const config =
        phase === "startup"
          ? builder().withIndexPolicy({
              tenant: "default",
              revision: "1",
              selectorRevisionConflict: "isolate",
            })
          : new ReactorBuilder().withDocumentModelSources([Review]);
      const active = await build(config.withKysely(db));
      const store = modelIndexStore(active.documentView)!;
      try {
        const gone = vi.fn(() => {
          throw new Error("tab closed");
        });
        const atRefusal: Promise<unknown>[] = [];
        const observed = vi.fn(() => {
          for (const consistency of ["complete", "eventual"] as const) {
            atRefusal.push(
              active.read
                .queryIndex(Review.indexes.byRisk, { consistency })
                .catch((error: unknown) => error),
            );
          }
        });
        const accepted = vi.fn();
        const stopApprovals =
          store.registry.selectorApprovals.subscribe(accepted);
        const stopGone = store.registry.selectorRefusals.subscribe(gone);
        const stop = store.registry.selectorRefusals.subscribe(observed);
        if (phase === "replacement")
          store.registry.registerIndexPackages({
            packageName: "review",
            indexSelectorPrograms: [program],
          });
        await store.flush();
        const { token } = await (
          await active.write.create(Review.utils.createDocument())
        ).readable;
        await store.flush();
        for (const consistency of ["complete", "eventual"] as const) {
          await expect(
            active.read.queryIndex(Review.indexes.byRisk, { consistency }),
          ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
        }
        const good = await active.read.queryIndex(Review.indexes.byScore, {
          consistency: "complete",
          consistencyToken: token,
        });
        expect(good.results.map((row) => row.key)).toEqual([[80]]);
        const admin = createIndexAdmin(active.documentView, () => ({
          kind: "operator",
          actor: "owner",
          tenant: "default",
          listedAdmin: true,
          hostSession: false,
          permits: () => true,
        }));
        expect(await admin.status(Review.indexes.byRisk)).toMatchObject({
          generations: [],
          blockedBy: [
            { code: "PH-DM-INDEX-REVISION", nextAction: "restoreDependency" },
          ],
        });
        expect(
          await scoped
            .selectFrom("IndexSelectorRevision")
            .select("artifactDigest")
            .execute(),
        ).toEqual([{ artifactDigest: approved.artifactDigest }]);
        expect(gone).toHaveBeenCalledOnce();
        expect(accepted).not.toHaveBeenCalled();
        expect(observed).toHaveBeenCalledExactlyOnceWith(
          program.artifactDigest,
        );
        expect(await Promise.all(atRefusal)).toMatchObject([
          { code: "INDEX_UNAVAILABLE" },
          { code: "INDEX_UNAVAILABLE" },
        ]);
        stopGone();
        stop();
        // A fresh loader first saw the refused body. Restore the approved
        // artifact at the same revision without restarting the host.
        const restored = revised(approved).updated;
        store.registry.replaceIndexPackages(store.registry.getIndexPackages(), [
          { packageName: "review", indexSelectorPrograms: [approved] },
        ]);
        store.registry.unregisterModules(program.id[0]);
        store.registry.registerModules(restored);
        await store.flush();
        const fixed = await active.read.queryIndex(restored.indexes.byRisk, {
          consistency: "complete",
        });
        expect(fixed.results.map((row) => row.key)).toEqual([["LOW"]]);
        expect(accepted).toHaveBeenCalledExactlyOnceWith(
          approved.artifactDigest,
        );
        stopApprovals();
        expect(() =>
          store.registry.replaceIndexPackages(
            store.registry.getIndexPackages(),
            [{ packageName: "review", indexSelectorPrograms: [program] }],
          ),
        ).toThrow(/revision/);
        store.registry.replaceIndexPackages(store.registry.getIndexPackages(), [
          { packageName: "review", indexSelectorPrograms: [newer] },
        ]);
        store.registry.unregisterModules(program.id[0]);
        store.registry.registerModules(updated);
        await store.flush();
        expect(
          (
            await active.read.queryIndex(updated.indexes.byRisk, {
              consistency: "complete",
            })
          ).results.map((row) => row.key),
        ).toEqual([["HIGHER"]]);
        expect(
          (await admin.status(updated.indexes.byRisk)).blockedBy,
        ).toBeUndefined();
      } finally {
        await active.reactorModule!.shutdown();
      }
    },
  );

  it("keeps catalog transitions distinct from permission denials during a selector upgrade", async () => {
    const { newer, updated } = revised();
    const active = await build(builder());
    try {
      const { read, write } = active;
      const store = modelIndexStore(active.documentView)!;
      const created = await write.create(Review.utils.createDocument());
      const { token } = await created.written;
      await store.flush();
      const old = await read.queryIndex(Review.indexes.byRisk, {
        consistencyToken: token,
      });
      expect(old.results.map((row) => row.key)).toEqual([["LOW"]]);
      await store.flush();
      const denied = bindModelIndexes(read, {
        subject: {},
        binding: "restricted",
        admit: () => false,
        authorize: () => false,
        audience: () => false,
      });
      const inFlight = store.flush();
      store.registry.replaceIndexPackages(store.registry.getIndexPackages(), [
        { packageName: "review", indexSelectorPrograms: [newer] },
      ]);
      store.registry.unregisterModules(program.id[0]);
      store.registry.registerModules(updated);
      const reads = await Promise.allSettled([
        read.queryIndex(updated.indexes.byRisk),
        read.queryIndex(updated.indexes.byScore),
        read.queryIndex(Review.indexes.byRisk),
        read.queryIndex({ ...updated.indexes.byRisk, name: "unknown" }),
        denied.queryIndex(updated.indexes.byRisk),
        denied.queryIndex(Review.indexes.byRisk),
      ]);
      await inFlight;
      const outcomes = reads.map((result) =>
        result.status === "fulfilled"
          ? "ok"
          : (result.reason as Error & { code: string }).code,
      );
      expect(outcomes.slice(3)).toEqual([
        "INDEX_DENIED",
        "INDEX_DENIED",
        "INDEX_DENIED",
      ]);
      expect(outcomes[2]).toBe("INDEX_PLAN_MISMATCH");
      for (const outcome of outcomes.slice(0, 2))
        expect(["ok", "INDEX_BUILDING"]).toContain(outcome);
      await store.flush();
      expect(
        (await read.queryIndex(updated.indexes.byRisk)).results.map(
          (row) => row.key,
        ),
      ).toEqual([["HIGHER"]]);
    } finally {
      await active.reactorModule!.shutdown();
    }
  }, 30_000);
  it.for(["startup", "projection"] as const)(
    "resumes a selector lost during %s without persisting a failed input",
    { timeout: 30_000 },
    async (failure) => {
      let unavailable = failure === "startup";
      let losses = 0;
      const active = await build(
        builder().withIndexPolicy({
          tenant: "test",
          revision: "1",
          selectorWorker(receive, lost) {
            const fail = () => {
              losses++;
              lost();
            };
            queueMicrotask(() =>
              unavailable ? fail() : receive({ ready: true }),
            );
            return {
              send({ program, encoded }) {
                const input = JSON.parse(encoded) as { score: number };
                if (unavailable) queueMicrotask(fail);
                else
                  queueMicrotask(() =>
                    receive({
                      ok: true,
                      value:
                        program.id[0] === "powerhouse/selector-probe"
                          ? ["2", "10", "title", "\uE000", "\u{10000}"]
                          : [input.score > 80 ? "HIGHER" : "LOW"],
                    }),
                  );
              },
              close: () => Promise.resolve(),
            };
          },
        }),
      );
      try {
        const { read, write } = active;
        const store = modelIndexStore(active.documentView)!;
        await store.flush();
        if (failure === "projection")
          await vi.waitFor(() => read.queryIndex(Review.indexes.byRisk), {
            timeout: 5_000,
          });
        unavailable = true;
        const created = await write.create(Review.utils.createDocument());
        const { token } = await created.written;
        await vi.waitFor(() => expect(losses).toBeGreaterThan(0), {
          timeout: 5_000,
        });
        const other = await read.queryIndex(Review.indexes.byScore, {
          consistencyToken: token,
          timeoutMs: 5000,
        });
        expect(other.results.map((row) => row.key)).toEqual([[80]]);
        const rejected = await store.database
          .selectFrom("IndexInput")
          .select("outcome")
          .where("outcome", "=", "failed")
          .execute();
        expect(rejected).toEqual([]);
        unavailable = false;
        await vi.waitFor(
          async () => {
            const results = await read.queryIndex(Review.indexes.byRisk, {
              consistencyToken: token,
              failOnProjectionError: true,
              timeoutMs: 500,
            });
            expect(results.results.map((row) => row.key)).toEqual([["LOW"]]);
          },
          { timeout: 12_000, interval: 150 },
        );
      } finally {
        await active.reactorModule!.shutdown();
      }
    },
  );

  it("refuses an unapproved rollback during startup before installing any generation", async () => {
    const db = new Kysely<Database>({
      dialect: new PGliteDialect(new PGlite()),
    });
    try {
      const migration = await runMigrations(db, REACTOR_SCHEMA);
      expect(migration.error).toBeUndefined();
      const store = db.withSchema(REACTOR_SCHEMA);
      const newer = sealIndexSelectorProgram({ ...program, revision: 2 });
      await acceptIndexSelectorRevisions(store, "default", [newer]);
      await expect(build(builder().withKysely(db))).rejects.toMatchObject({
        code: "PH-DM-INDEX-REVISION",
      });
      expect(
        await store.selectFrom("IndexCatalog").selectAll().execute(),
      ).toEqual([]);
      expect(
        await store
          .selectFrom("IndexSelectorRevision")
          .select("artifactDigest")
          .execute(),
      ).toEqual([{ artifactDigest: newer.artifactDigest }]);
    } finally {
      await db.destroy();
    }
  });

  it("publishes typed rows through the public client, invalidates a changed page and fences unsupported plans", async () => {
    const active = await build(builder());
    const handle = Review.indexes.byRisk;
    try {
      const { read, write } = active;
      const store = modelIndexStore(active.documentView)!;
      const records = () =>
        store.database
          .selectFrom("IndexSelectorRevision")
          .select("artifactDigest")
          .execute();
      expect(await records()).toEqual([
        { artifactDigest: program.artifactDigest },
      ]);
      await vi.waitFor(() => read.queryIndex(handle), { timeout: 10_000 });
      const created = await write.create(Review.utils.createDocument());
      const { token } = await created.written;
      const invalidate = vi.fn();
      const error = vi.fn();
      const watch = await read.subscribeIndex(
        handle,
        { consistencyToken: token },
        { invalidate, error },
      );
      expectTypeOf(watch.page.results[0].key).toEqualTypeOf<
        readonly ["HIGHER" | "LOW"]
      >();
      expect(watch.page.results.map((row) => row.key)).toEqual([["LOW"]]);
      expect(
        (await read.explainIndex(handle, {})).modes.isolatedSelectors,
      ).toBe(true);
      const changed = await write.execute(created.documentId, "main", [
        Review.actions.setScore({ score: 81 }),
      ]);
      const page = await read.queryIndex(handle, {
        consistencyToken: (await changed.written).token,
      });
      expect(page.results.map((row) => row.key)).toEqual([["HIGHER"]]);
      await vi.waitFor(() => expect(invalidate).toHaveBeenCalledTimes(1), {
        timeout: 5_000,
      });
      watch.unsubscribe();
      expect(error).not.toHaveBeenCalled();
      expect(declaration).not.toHaveBeenCalled();
      const retire = () => {
        store.registry.unregisterIndexPackages("review");
        store.registry.unregisterModules(program.id[0]);
      };
      const changedProgram = sealIndexSelectorProgram({
        ...program,
        body: ["array", [["literal", "LOW"]]],
      });
      const candidate = {
        packageName: "review",
        indexSelectorPrograms: [changedProgram],
      };
      const catalogChanged = vi.fn();
      const unsubscribe = store.registry.onCatalogChanged(catalogChanged);
      expect(() =>
        store.registry.replaceIndexPackages(store.registry.getIndexPackages(), [
          candidate,
        ]),
      ).toThrow(/revision/);
      expect(catalogChanged).not.toHaveBeenCalled();
      unsubscribe();
      expect(
        (await read.queryIndex(handle)).results.map((row) => row.key),
      ).toEqual([["HIGHER"]]);
      retire();
      await store.flush();
      expect(() => store.registry.registerIndexPackages(candidate)).toThrow(
        /revision/,
      );
      expect(store.registry.getIndexPackages()).toEqual([]);
      await expect(
        acceptIndexSelectorRevisions(store.database, "default", [
          changedProgram,
        ]),
      ).rejects.toMatchObject({
        code: "PH-DM-INDEX-REVISION",
      });
      expect(await records()).toEqual([
        { artifactDigest: program.artifactDigest },
      ]);
      store.registry.registerIndexPackages({
        packageName: "review",
        indexSelectorPrograms: [program],
      });
      store.registry.registerModules(Review);
      await store.flush();
      expect(
        (await read.queryIndex(handle)).results.map((row) => row.key),
      ).toEqual([["HIGHER"]]);
    } finally {
      await active.reactorModule!.shutdown();
    }
    const disabled = await build(
      builder().withIndexPolicy({
        revision: "1",
        tenant: "test",
        selectors: false,
      }),
    );
    try {
      expect(
        await disabled
          .reactorModule!.database.selectFrom("IndexSelectorRevision")
          .selectAll()
          .execute(),
      ).toEqual([]);
      await expect(disabled.read.queryIndex(handle)).rejects.toMatchObject({
        code: "INDEX_CAPABILITY_MISSING",
      });
    } finally {
      await disabled.reactorModule!.shutdown();
    }
  });
});
