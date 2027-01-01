import { PGlite } from "@electric-sql/pglite";
import {
  deriveOperationId,
  garbageCollect,
  retract,
  withSignaturePolicy,
  type Action,
  type Operation,
} from "@powerhousedao/shared/document-model";
import {
  defineDocumentModel,
  defineIndex,
  materialize,
  operations,
  ph,
} from "document-model";
import { Kysely } from "kysely";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ReactorBuilder } from "../../src/core/reactor-builder.js";
import type {
  Database,
  InProcessReactorClientModule,
} from "../../src/core/types.js";
import { JobStatus, type JobInfo } from "../../src/shared/types.js";
import { HardenedPGliteDialect } from "../../src/storage/kysely/pglite-dialect.js";
import {
  ledgerV1,
  ledgerV2,
  upgradeManifest,
} from "../core/fixtures/declared-ledger.js";
import { undoV3Flags } from "../factories.js";
import { Assignment } from "../indexes/fixture.js";
import {
  activity,
  audit,
  create,
  cut,
  fixture,
  policyFor,
  post,
  readDirect,
} from "./fixture.js";

let host: InProcessReactorClientModule | undefined;
afterEach(async () => {
  await host?.reactorModule?.shutdown();
  host = undefined;
});

async function boot(pg = new PGlite()) {
  const db = new Kysely<Database>({ dialect: new HardenedPGliteDialect(pg) });
  const builder = new ReactorBuilder()
    .withKysely(db)
    .withExecutorConfig({ featureFlags: undoV3Flags() });
  return fixture([activity, audit], policyFor([activity, audit]), builder);
}

async function settle(module: InProcessReactorClientModule, job: JobInfo) {
  await vi.waitUntil(
    async () => {
      const status = await module.reactor.getJobStatus(job.id);
      if (status.status === JobStatus.FAILED)
        throw new Error(status.error?.message ?? "Job failed");
      return status.status === JobStatus.READ_READY;
    },
    { timeout: 10_000, interval: 5 },
  );
}

async function createLegacy(module: InProcessReactorClientModule) {
  const document = withSignaturePolicy(
    Assignment.utils.createDocument(),
    "legacy",
    { protocolVersions: { "base-reducer": 3 } },
  );
  await settle(module, await module.reactor.create(document));
  return document.header.id;
}

function positioned(id: string, action: Action, index: number): Operation {
  return {
    id: deriveOperationId(id, action.scope, "main", action.id),
    index,
    skip: 0,
    hash: "",
    timestampUtcMs: action.timestampUtcMs,
    action,
  };
}
function at(action: Action, time: number) {
  return { ...action, timestampUtcMs: new Date(time).toISOString() };
}
function task(label: string, time: number) {
  return at(Assignment.actions.updateTask({ label, priority: 1 }), time);
}

describe("operation capture, restart and reconciliation", () => {
  it.each([
    { local: "A", recorded: ["A0", "A1", "B0", "A0", "A1", "B1"] },
    { local: "B", recorded: ["B0", "B1", "A0", "A1", "B1"] },
  ])(
    "reproduces the $local reshuffle with Reactor loads, redelivery and a fresh PGlite session",
    async ({ local, recorded }) => {
      const pg = new PGlite();
      host = await boot(pg);
      const id = await createLegacy(host);
      const base = Date.now() + 60_000;
      const a = [task("A0", base + 10), task("A1", base + 20)];
      const b = [task("B0", base), task("B1", base + 30)];
      for (const action of local === "A" ? a : b)
        await settle(host, await host.reactor.execute(id, "main", [action]));
      expect((await readDirect(host, activity)).rows.e).toHaveLength(2);
      const peer = (local === "A" ? b : a).map((action, i) =>
        positioned(id, action, i),
      );
      await settle(host, await host.reactor.load(id, "main", peer));
      const stored = await host.reactor.getOperations(id, {
        branch: "main",
        scopes: ["global"],
      });
      const expected = ["B0", "A0", "A1", "B1"];
      expect(
        garbageCollect(stored.global.results).map(
          (row) => (row.action.input as { label: string }).label,
        ),
      ).toEqual(expected);
      const effective = await readDirect(host, activity);
      expect(effective.rows.e.map((row) => row.columns.label)).toEqual(
        expected,
      );
      const first = await host.read.queryIndex(audit, { cut });
      expect(first.results.map((row) => row.value.label)).toEqual(recorded);
      expect(new Set(first.results.map((row) => row.itemId)).size).toBe(
        recorded.length,
      );
      expect(
        new Set(first.results.map((row) => row.value.logicalId)).size,
      ).toBe(4);
      await settle(
        host,
        await host.reactor.load(id, "main", structuredClone(peer)),
      );
      expect((await readDirect(host, activity)).rows).toEqual(effective.rows);
      expect((await host.read.queryIndex(audit, { cut })).results).toEqual(
        first.results,
      );
      const copy = await pg.dumpDataDir();
      await host.reactorModule!.shutdown();
      host = await boot(new PGlite({ loadDataDir: copy }));
      expect((await readDirect(host, activity)).rows).toEqual(effective.rows);
      expect((await host.read.queryIndex(audit, { cut })).results).toEqual(
        first.results,
      );
      const events = await host
        .reactorModule!.database.selectFrom("IndexHistoryEvent")
        .select("stream")
        .execute();
      expect(events).toHaveLength(2 * recorded.length);
    },
    60_000,
  );

  it("replays RETRACT and undo/redo before event filtering and recomputes the earlier cut", async () => {
    host = await boot();
    const id = await createLegacy(host);
    const base = Date.now() - 60_000;
    const x = task("x", base);
    await settle(
      host,
      await host.reactor.load(id, "main", [positioned(id, x, 0)]),
    );
    await settle(
      host,
      await host.reactor.execute(id, "main", [task("w", base + 20)]),
    );
    const { read } = host;
    expect(
      (await read.queryIndex(activity, { cut })).results.map((hit) => hit.key),
    ).toEqual([["w"], ["x"]]);
    await settle(
      host,
      await host.reactor.load(id, "main", [
        positioned(id, at(retract(x.id), base + 10), 1),
      ]),
    );
    expect(
      (await read.queryIndex(activity, { cut })).results.map((hit) => hit.key),
    ).toEqual([["w"]]);
    const before = {
      kind: "streams",
      streams: [
        {
          source: "e",
          documentId: id,
          scope: "global",
          branch: "main",
          through: 1,
          evidence: "certified",
        },
      ],
    } as const;
    expect(
      (await read.queryIndex(activity, { cut: before })).results.map(
        (hit) => hit.key,
      ),
    ).toEqual([["w"], ["x"]]);
    const records = await read.queryIndex(audit, { cut });
    expect(records.results.map((hit) => hit.value.disposition)).toEqual([
      "retracted",
      "superseded",
      "correction",
      "applied",
    ]);
    expect(records.results[0].value.correctedBy).toBe(
      records.results[2].itemId,
    );
    await (
      await host.write.undo(id)
    ).readable;
    expect((await read.queryIndex(activity, { cut })).results).toEqual([]);
    await (
      await host.write.redo(id)
    ).readable;
    expect(
      (await read.queryIndex(activity, { cut })).results.map((hit) => hit.key),
    ).toEqual([["w"]]);
  });

  it("recomputes reducer failures after a RETRACT changes the state seen by a later row", async () => {
    const model = defineDocumentModel({
      name: "Measurement",
      id: "test/measurements",
      version: 1,
      description: "",
      author: { name: "Test" },
      extension: "msr",
      scopes: {
        global: {
          schema: ph.object("MeasurementState", {
            fields: {
              enabled: ph.Boolean({ required: true }),
              total: ph.Int({ required: true }),
            },
          }),
          initialValue: { enabled: false, total: 0 },
        },
      },
    });
    const ledger = model.module("ledger", {
      operations: ({ global }) => ({
        setEnabled: global({
          input: { enabled: ph.Boolean({ required: true }) },
          reduce(state, input) {
            state.enabled = input.enabled;
          },
        }),
        addMeasurement: global({
          input: { amount: ph.Int({ required: true }) },
          reduce(state, input) {
            if (!state.enabled) throw new Error("Measurements are disabled");
            state.total += input.amount;
          },
        }),
      }),
    });
    const Meter = materialize(model.version({ modules: [ledger] }));
    const amounts = defineIndex({
      name: "measurements",
      sources: {
        e: operations({
          source: "operations",
          model: Meter,
          scope: "global",
          history: "effective",
          events: { ADD_MEASUREMENT: ["amount"] },
          time: "timestampUtcMs",
          purpose: "usage",
          audience: "staff",
          membership: "current",
          correction: "replay",
        }),
      },
      query: ({ db }) => db.selectFrom("e").select("e.amount"),
      key: ["amount"],
    });
    const policy = policyFor([amounts], {
      approvals: [
        {
          planDigest: amounts.planDigest,
          revision: "1",
          source: "e",
          purpose: "usage",
          audience: "staff",
          mode: "effective",
          fields: ["$id", "$itemId", "eventType", "eventTime", "amount"],
        },
      ],
    });
    const builder = new ReactorBuilder()
      .withDocumentModelSources([Meter])
      .withExecutorConfig({ featureFlags: undoV3Flags() });
    host = await fixture([amounts], policy, builder);
    const { reactor, read } = host;
    const document = withSignaturePolicy(
      Meter.utils.createDocument(),
      "legacy",
      { protocolVersions: { "base-reducer": 3 } },
    );
    const id = document.header.id;
    await settle(host, await reactor.create(document));
    const enabled = Meter.actions.setEnabled({ enabled: true });
    const measurement = Meter.actions.addMeasurement({ amount: 4 });
    const disable = retract(enabled.id);
    await settle(
      host,
      await reactor.execute(id, "main", [enabled, measurement]),
    );
    expect(
      (await read.queryIndex(amounts, { cut })).results.map((row) => row.key),
    ).toEqual([[4]]);
    await settle(host, await reactor.execute(id, "main", [disable]));
    expect((await read.queryIndex(amounts, { cut })).results).toEqual([]);
    await settle(
      host,
      await reactor.execute(id, "main", [retract(disable.id)]),
    );
    expect(
      (await read.queryIndex(amounts, { cut })).results.map((row) => row.key),
    ).toEqual([[4]]);
    const blocked = Meter.actions.setEnabled({ enabled: false });
    await settle(host, await reactor.execute(id, "main", [blocked]));
    await settle(
      host,
      await reactor.execute(id, "main", [
        Meter.actions.addMeasurement({ amount: 9 }),
      ]),
    );
    expect(
      (await read.queryIndex(amounts, { cut })).results.map((row) => row.key),
    ).toEqual([[4]]);
    await settle(
      host,
      await reactor.execute(id, "main", [retract(blocked.id)]),
    );
    expect(
      (await read.queryIndex(amounts, { cut })).results.map((row) => row.key),
    ).toEqual([[4], [9]]);
  });

  it("keeps the original event version after a live model upgrade", async () => {
    const declaration = {
      source: "operations",
      scope: "global",
      history: "effective",
      time: "timestampUtcMs",
      events: { ADD_AMOUNT: ["amount"] },
      correction: "replay",
      membership: "current",
      purpose: "ledger",
      audience: "staff",
    } as const;
    const before = defineIndex({
      name: "amountsV1",
      sources: { e: operations({ ...declaration, model: ledgerV1 }) },
      query: ({ db }) => db.selectFrom("e").select("e.amount"),
      key: ["amount"],
    });
    const after = defineIndex({
      name: "amountsV2",
      sources: { e: operations({ ...declaration, model: ledgerV2 }) },
      query: ({ db }) => db.selectFrom("e").select("e.amount"),
      key: ["amount"],
    });
    const handles = [before, after];
    const policy = policyFor(handles, {
      approvals: handles.map((handle) => ({
        planDigest: handle.planDigest,
        revision: "1",
        source: "e",
        purpose: "ledger",
        audience: "staff",
        mode: "effective",
        fields: ["$id", "$itemId", "eventType", "eventTime", "amount"],
      })),
    });
    const builder = new ReactorBuilder()
      .withDocumentModelSources([ledgerV1, ledgerV2])
      .withUpgradeManifests([upgradeManifest]);
    host = await fixture(handles, policy, builder);
    const { read, client } = host;
    const {
      header: { id },
    } = await client.createEmpty("test/ledger", { documentModelVersion: 1 });
    await client.execute(id, "main", [
      ledgerV1.actions.addAmount({ amount: 5 }),
    ]);
    expect(
      (await read.queryIndex(before, { cut })).results.map((row) => row.key),
    ).toEqual([[5]]);
    expect((await read.queryIndex(after, { cut })).results).toEqual([]);
    await client.upgradeDocument(id, 2);
    await client.execute(id, "main", [
      ledgerV2.actions.addAmount({ amount: 9 }),
    ]);
    expect(
      (await read.queryIndex(before, { cut })).results.map((row) => row.key),
    ).toEqual([[5]]);
    expect(
      (await read.queryIndex(after, { cut })).results.map((row) => row.key),
    ).toEqual([[9]]);
  });

  it("refuses an unjustified cut, compacted history, a conflicting occurrence and a regressed origin", async () => {
    host = await fixture([activity]);
    const id = await create(host);
    await post(host, id, "v1");
    await post(host, id, "v2");
    const { read } = host;
    const db = host.reactorModule!.database;
    expect((await read.queryIndex(activity, { cut })).results).toHaveLength(2);
    const entry = {
      source: "e",
      documentId: id,
      scope: "global",
      branch: "main",
      through: 1,
      evidence: "certified",
    } as const;
    for (const stream of [
      { ...entry, evidence: "old" },
      { ...entry, through: 2 },
      { ...entry, documentId: "another" },
    ]) {
      await expect(
        read.queryIndex(activity, {
          cut: { kind: "streams", streams: [stream] },
        }),
      ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
    }
    const initial = await db
      .selectFrom("IndexHistoryEvent")
      .selectAll()
      .where("position", "=", 0)
      .executeTakeFirstOrThrow();
    await db
      .updateTable("IndexHistoryEvent")
      .set({ projected: "broken", links: "broken" })
      .where("position", "=", 0)
      .execute();
    await db
      .deleteFrom("IndexHistoryEvent")
      .where("position", "=", 1)
      .execute();
    expect(
      (await read.queryIndex(activity, { cut })).results.map((row) => row.key),
    ).toEqual([["v1"], ["v2"]]);
    expect(
      await db
        .selectFrom("IndexHistoryEvent")
        .selectAll()
        .where("position", "=", 0)
        .executeTakeFirst(),
    ).toEqual(initial);
    expect(
      await db
        .selectFrom("IndexHistoryEvent")
        .select("position")
        .orderBy("position")
        .execute(),
    ).toEqual([{ position: 0 }, { position: 1 }]);
    await db
      .updateTable("IndexHistoryEvent")
      .set({ content: "conflict" })
      .where("position", "=", 0)
      .execute();
    await expect(read.queryIndex(activity, { cut })).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
    await db
      .updateTable("IndexHistoryEvent")
      .set({ content: initial.content })
      .where("position", "=", 0)
      .execute();
    const origin = await db
      .selectFrom("IndexBarrierOrigin")
      .selectAll()
      .where("tenant", "=", "tenant")
      .executeTakeFirstOrThrow();
    await db
      .updateTable("IndexBarrierOrigin")
      .set({ logIncarnation: "reset" })
      .where("tenant", "=", "tenant")
      .execute();
    await expect(read.queryIndex(activity, { cut })).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
    await db
      .updateTable("IndexBarrierOrigin")
      .set({ logIncarnation: origin.logIncarnation })
      .where("tenant", "=", "tenant")
      .execute();
    const removed = await db
      .deleteFrom("Operation")
      .where("documentId", "=", id)
      .where("scope", "=", "global")
      .where("index", "=", 0)
      .returningAll()
      .executeTakeFirstOrThrow();
    await expect(read.queryIndex(activity, { cut })).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
    await db.insertInto("Operation").values(removed).execute();
    await db
      .deleteFrom("Operation")
      .where("documentId", "=", id)
      .where("scope", "=", "document")
      .where("index", "=", 1)
      .execute();
    await expect(read.queryIndex(activity, { cut })).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
  });
});
