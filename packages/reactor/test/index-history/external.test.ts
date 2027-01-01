import { afterEach, describe, expect, it } from "vitest";
import { installGeneration } from "../../src/indexes/generations.js";
import { modelIndexStore } from "../../src/indexes/read-model.js";
import type { InProcessReactorClientModule } from "../../src/core/types.js";
import {
  advanceHistoryPurge,
  advanceHistoryRetirement,
  assertHistoryBindings,
  drainIndexHistoryPurges,
  initialFactReceipt,
  nextFactReceipt,
  pendingIndexHistoryPurges,
  type ExternalFactAdapter,
  type ExternalFactAccess,
  type ExternalFactChange,
  type ExternalFactCut,
  type ExternalFactErasure,
  type ExternalFactRequest,
  type HistoryVerdict,
} from "../../src/indexes/history/index.js";
import {
  create,
  cut,
  facts,
  fixture,
  policyFor,
  purge,
  readDirect,
} from "./fixture.js";

class Hours implements ExternalFactAdapter {
  constructor(readonly name = "hours") {}
  readonly version = 1;
  readonly revision = "hours-contract-1";
  incarnation = "payroll-1";
  changes: ExternalFactChange[] = [];
  denied = "";
  valid = true;
  gap = false;
  duplicate = false;
  badAck = false;
  duringErase?: (request: ExternalFactErasure) => Promise<void> | void;
  reads = 0;
  erasures: ExternalFactErasure[] = [];

  get cut(): ExternalFactCut {
    return {
      incarnation: this.incarnation,
      through: this.changes.length,
      receipt: this.receipt(this.changes.length),
    };
  }

  put(documentId: string, factId: string, hours: number, revision = 1) {
    this.changes.push({
      documentId,
      factId,
      kind: "put",
      revision,
      sequence: this.changes.length + 1,
      fields: { hours, category: factId },
    });
  }
  remove(documentId: string, factId: string, revision: number) {
    this.changes.push({
      documentId,
      factId,
      kind: "delete",
      revision,
      sequence: this.changes.length + 1,
    });
  }

  read(request: ExternalFactRequest & { after: number; limit: number }) {
    this.reads++;
    const from =
      this.duplicate && request.after > 0 ? request.after - 1 : request.after;
    return Promise.resolve({
      incarnation: this.incarnation,
      previous: this.receipt(from),
      changes: this.changes.slice(
        this.gap ? from + 1 : from,
        request.after + request.limit,
      ),
    });
  }
  authorize(request: ExternalFactAccess): HistoryVerdict {
    return request.factId === this.denied ? "deny" : "allow";
  }
  verify(request: ExternalFactRequest) {
    return this.valid && request.cut.receipt === this.cut.receipt;
  }
  async erase(request: ExternalFactErasure) {
    this.erasures.push(request);
    await this.duringErase?.(request);
    return {
      request: this.badAck
        ? { ...request, incarnation: "wrong-copy" }
        : request,
      durable: true as const,
      replayFenced: true as const,
      receipt: "durable-deletion",
    };
  }

  private receipt(through: number) {
    let cursor = initialFactReceipt(
      "tenant",
      "main",
      this.name,
      this.version,
      this.incarnation,
    );
    for (const change of this.changes.slice(0, through))
      cursor = nextFactReceipt(cursor, change);
    return cursor;
  }
}

function registered(adapter: Hours) {
  return policyFor([facts], {
    adapters: [adapter],
    resolveCut: (request) => ({
      id: "host-cut",
      origin: request.origin,
      policyCut: "policy-cut-1",
      through: request.settledThrough,
      facts: { f: adapter.cut },
      revalidate: (signal) => !signal.aborted && adapter.valid,
    }),
  });
}
let host: InProcessReactorClientModule | undefined;
afterEach(async () => {
  await host?.reactorModule?.shutdown();
  host = undefined;
});

describe("versioned external fact capture", () => {
  it("restores the verified fact checkpoint in the replacement without requesting another adapter page", async () => {
    const adapter = new Hours();
    host = await fixture([facts], registered(adapter));
    const store = modelIndexStore(host.documentView)!;
    const plan = store.identify(facts);
    const db = host.reactorModule!.database;
    const id = await create(host);
    adapter.put(id, "billing", 4);
    const before = await readDirect(host, facts);
    const calls = adapter.reads;
    const prior = await store.serving(plan);
    const next = await installGeneration(db, plan, prior.generation);
    await store.flush();
    expect((await store.serving(plan)).generation).toBe(next.generation);
    expect(await before.revalidate()).toBe(false);
    expect((await readDirect(host, facts)).rows).toEqual(before.rows);
    expect(adapter.reads).toBe(calls);
    expect(
      await db.selectFrom("IndexHistoryCopy").select("documentId").execute(),
    ).toEqual([{ documentId: id }]);
    await purge(host, id);
    expect(await pendingIndexHistoryPurges(db, "tenant", id)).toBe(1);
  });

  it("replays a purge-invalidated checkpoint before swapping and excludes purged facts", async () => {
    const adapter = new Hours();
    host = await fixture([facts], registered(adapter));
    const store = modelIndexStore(host.documentView)!;
    const plan = store.identify(facts);
    const db = host.reactorModule!.database;
    const removed = await create(host);
    const retained = await create(host);
    adapter.put(removed, "obsolete", 1);
    adapter.put(retained, "billing", 2);
    await readDirect(host, facts);
    const calls = adapter.reads;
    const prior = await store.serving(plan);
    await purge(host, removed);
    const next = await installGeneration(db, plan, prior.generation);
    adapter.valid = false;
    await store.flush();
    expect((await store.serving(plan)).generation).toBe(prior.generation);
    adapter.valid = true;
    await store.flush();
    expect((await store.serving(plan)).generation).toBe(next.generation);
    expect(adapter.reads).toBeGreaterThan(calls);
    expect(
      await db
        .selectFrom("IndexFact")
        .innerJoin("IndexFactCursor", "IndexFactCursor.id", "IndexFact.cursor")
        .select("IndexFact.documentId")
        .where("generation", "=", next.generation)
        .execute(),
    ).toEqual([{ documentId: retained }]);
    expect((await readDirect(host, facts)).rows.f).toMatchObject([
      { documentId: retained, columns: { category: "billing", hours: 2 } },
    ]);
  });

  it("requires an approved adapter, a replayable contiguous receipt and verified deletion", () => {
    const adapter = new Hours();
    const history = registered(adapter);
    expect(() => assertHistoryBindings(facts, history)).not.toThrow();
    for (const adapters of [
      [],
      [adapter, adapter],
      [new Hours("unregistered")],
    ]) {
      expect(() =>
        assertHistoryBindings(facts, { ...history, adapters }),
      ).toThrow(expect.objectContaining({ code: "INDEX_CAPABILITY_MISSING" }));
    }
  });

  it("publishes only authorized revisions, de-duplicates redelivery and retracts deletes", async () => {
    const adapter = new Hours();
    host = await fixture([facts], registered(adapter));
    const id = await create(host);
    adapter.put(id, "design", 4);
    adapter.put(id, "payroll", 7);
    adapter.denied = "payroll";
    const { read } = host;
    const initial = await readDirect(host, facts);
    expect(initial.rows.f.map((fact) => fact.columns)).toEqual([
      { category: "design", hours: 4 },
    ]);
    expect(adapter.reads).toBe(1);
    expect(
      (await read.queryIndex(facts, { cut })).results.map((hit) => hit.key),
    ).toEqual([["design"]]);
    expect(adapter.reads).toBe(1);
    adapter.duplicate = true;
    adapter.put(id, "design", 6, 2);
    adapter.remove(id, "payroll", 2);
    adapter.denied = "";
    const revised = await read.queryIndex(facts, { cut });
    expect(revised.results).toMatchObject([
      {
        itemId: initial.rows.f[0].itemId,
        key: ["design"],
        value: { hours: 6 },
      },
    ]);
    expect(adapter.reads).toBe(2);
    expect(await initial.revalidate()).toBe(false);
    adapter.remove(id, "design", 3);
    expect((await read.queryIndex(facts, { cut })).results).toEqual([]);
    const entry = {
      source: "f",
      documentId: id,
      scope: "global",
      branch: "main",
      through: 4,
      evidence: "certified",
    } as const;
    await expect(
      read.queryIndex(facts, { cut: { kind: "streams", streams: [entry] } }),
    ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
    expect(
      (
        await read.queryIndex(facts, {
          cut: { kind: "streams", streams: [{ ...entry, through: 5 }] },
        })
      ).results,
    ).toEqual([]);
  });

  it("holds the last verified checkpoint across holes, conflicting content, rollback and stale revisions", async () => {
    const adapter = new Hours();
    host = await fixture([facts], registered(adapter));
    const id = await create(host);
    const { read } = host;
    adapter.put(id, "testing", 2);
    const db = host.reactorModule!.database;
    const cursor = () =>
      db
        .selectFrom("IndexFactCursor")
        .select(["receipt", "through"])
        .executeTakeFirstOrThrow();
    await read.queryIndex(facts, { cut });
    const previous = await cursor();
    adapter.gap = true;
    adapter.put(id, "review", 1);
    await expect(read.queryIndex(facts, { cut })).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
    expect(await cursor()).toEqual(previous);
    adapter.gap = false;
    adapter.changes.length = 0;
    await expect(read.queryIndex(facts, { cut })).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
    adapter.put(id, "testing", 5);
    await expect(read.queryIndex(facts, { cut })).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
    adapter.changes.length = 0;
    adapter.put(id, "testing", 2);
    adapter.put(id, "testing", 3);
    await expect(read.queryIndex(facts, { cut })).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
    expect(await cursor()).toEqual(previous);
    adapter.changes.pop();
    adapter.put(id, "testing", 3, 2);
    adapter.valid = false;
    await expect(read.queryIndex(facts, { cut })).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
    adapter.valid = true;
    expect((await read.queryIndex(facts, { cut })).results[0].value.hours).toBe(
      3,
    );
    await db.deleteFrom("IndexFact").where("documentId", "=", id).execute();
    expect((await read.queryIndex(facts, { cut })).results[0].value.hours).toBe(
      3,
    );
    expect(await db.selectFrom("IndexFact").select("factId").execute()).toEqual(
      [{ factId: "testing" }],
    );
  });

  it("does not convert a malformed, visible fact to successful absence or expose a denied failure", async () => {
    const adapter = new Hours();
    host = await fixture([facts], registered(adapter));
    const id = await create(host);
    adapter.put(id, "hidden", 0.1);
    adapter.put(id, "visible", 5);
    adapter.denied = "hidden";
    expect(
      (await host.read.queryIndex(facts, { cut })).results.map(
        (row) => row.key,
      ),
    ).toEqual([["visible"]]);
    adapter.denied = "";
    await expect(host.read.queryIndex(facts, { cut })).rejects.toMatchObject({
      code: "INDEX_INCOMPLETE",
    });
  });

  it("preserves adapter inventory after the last local generation retires", async () => {
    const adapter = new Hours();
    const policy = registered(adapter);
    host = await fixture([facts], policy);
    const id = await create(host);
    const db = host.reactorModule!.database;
    for (let i = 0; i < 260; i++) adapter.put(id, "retiring-" + i, 1);
    await host.read.queryIndex(facts, { cut });
    const cursor = await db
      .selectFrom("IndexFactCursor")
      .select("generation")
      .executeTakeFirstOrThrow();
    await db
      .updateTable("IndexCatalog")
      .set({ status: "retired" })
      .where("generation", "=", cursor.generation)
      .execute();
    const remaining = () =>
      db.selectFrom("IndexFact").select("factId").execute();
    expect(await advanceHistoryRetirement(db, cursor.generation)).toBe(true);
    expect(await remaining()).toHaveLength(132);
    expect(await advanceHistoryRetirement(db, cursor.generation)).toBe(true);
    expect(await remaining()).toHaveLength(4);
    expect(await advanceHistoryRetirement(db, cursor.generation)).toBe(false);
    await db
      .deleteFrom("IndexCatalog")
      .where("generation", "=", cursor.generation)
      .execute();
    expect(await db.selectFrom("IndexFact").selectAll().execute()).toEqual([]);
    await purge(host, id);
    expect(await pendingIndexHistoryPurges(db, "tenant", id)).toBe(1);
    const retired = { ...policy, adapters: [], retiredAdapters: [adapter] };
    expect(() => assertHistoryBindings(facts, retired)).toThrow();
    expect(
      await drainIndexHistoryPurges(
        db,
        "tenant",
        retired,
        new AbortController().signal,
      ),
    ).toBe(1);
    expect(await pendingIndexHistoryPurges(db, "tenant", id)).toBe(0);
  });

  it("drains large fact inventories in restartable pages and retains each adapter incarnation for erasure", async () => {
    const adapter = new Hours();
    host = await fixture([facts], registered(adapter));
    const id = await create(host);
    const db = host.reactorModule!.database;
    for (let i = 0; i < 260; i++) adapter.put(id, "retiring-" + i, 1);
    const before = await readDirect(host, facts);
    const copy = await db
      .selectFrom("IndexHistoryCopy")
      .selectAll()
      .executeTakeFirstOrThrow();
    await db
      .insertInto("IndexHistoryCopy")
      .values(
        Array.from({ length: 259 }, (_, i) => ({
          ...copy,
          incarnation: "previous-" + i,
        })),
      )
      .execute();
    const remaining = () =>
      db.selectFrom("IndexFact").select("factId").execute();
    await purge(host, id);
    expect(await remaining()).toHaveLength(132);
    expect(await pendingIndexHistoryPurges(db, "tenant", id)).toBe(128);
    expect(await advanceHistoryPurge(db, id)).toBe(true);
    expect(await remaining()).toHaveLength(4);
    expect(await pendingIndexHistoryPurges(db, "tenant", id)).toBe(256);
    expect(await advanceHistoryPurge(db, id)).toBe(false);
    expect(await remaining()).toHaveLength(0);
    expect(await pendingIndexHistoryPurges(db, "tenant", id)).toBe(260);
    expect(await advanceHistoryPurge(db, id)).toBe(false);
    expect(await before.revalidate()).toBe(false);
    expect((await readDirect(host, facts)).rows.f).toEqual([]);
    expect(await pendingIndexHistoryPurges(db, "tenant", id)).toBe(260);
  });

  it("rotates a failed deletion behind the next request and blocks completion only for the outstanding copy", async () => {
    const adapter = new Hours();
    const policy = registered(adapter);
    host = await fixture([facts], policy);
    const db = host.reactorModule!.database;
    const store = modelIndexStore(host.documentView)!;
    const [a, b] = [await create(host), await create(host)].sort();
    adapter.put(a, "failed", 1);
    adapter.put(b, "healthy", 2);
    await host.read.queryIndex(facts, { cut });
    adapter.duringErase = (request) => {
      if (request.documentId === a) throw new Error("temporary adapter outage");
    };
    await purge(host, a);
    await purge(host, b);
    const drain = () =>
      drainIndexHistoryPurges(
        db,
        "tenant",
        policy,
        new AbortController().signal,
        1,
      );
    await expect(drain()).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
    expect(await store.erasureComplete(a)).toBe(false);
    expect(await drain()).toBe(1);
    expect(await store.erasureComplete(b)).toBe(true);
    expect(await pendingIndexHistoryPurges(db, "tenant", a)).toBe(1);
    adapter.duringErase = undefined;
    expect(await drain()).toBe(1);
    expect(await store.erasureComplete(a)).toBe(true);
  });

  it("does not discharge a late delivery with an earlier in-flight acknowledgement", async () => {
    const adapter = new Hours();
    const policy = registered(adapter);
    host = await fixture([facts], policy);
    const id = await create(host);
    const db = host.reactorModule!.database;
    const { read } = host;
    adapter.put(id, "late", 1);
    await read.queryIndex(facts, { cut });
    await purge(host, id);
    adapter.duringErase = async () => {
      adapter.put(id, "late", 2, 2);
      expect((await read.queryIndex(facts, { cut })).results).toEqual([]);
    };
    const drain = () =>
      drainIndexHistoryPurges(
        db,
        "tenant",
        policy,
        new AbortController().signal,
      );
    expect(await drain()).toBe(0);
    expect(await pendingIndexHistoryPurges(db, "tenant", id)).toBe(1);
    adapter.duringErase = undefined;
    expect(await drain()).toBe(1);
    expect(adapter.erasures[0].reference).not.toBe(
      adapter.erasures[1].reference,
    );
  });

  it("keeps deletion debt until the exact acknowledgement and blocks late replay after erasure", async () => {
    const adapter = new Hours();
    const policy = registered(adapter);
    host = await fixture([facts], policy);
    const id = await create(host);
    const other = await create(host);
    const db = host.reactorModule!.database;
    adapter.put(id, "A", 4);
    adapter.put(other, "B", 7);
    const first = await readDirect(host, facts);
    expect(first.rows.f).toHaveLength(2);
    await purge(host, id);
    expect(
      await db.selectFrom("IndexFact").select("documentId").execute(),
    ).toEqual([{ documentId: other }]);
    expect(await first.revalidate()).toBe(false);
    const remaining = () => pendingIndexHistoryPurges(db, "tenant", id);
    const drain = () =>
      drainIndexHistoryPurges(
        db,
        "tenant",
        policy,
        new AbortController().signal,
      );
    expect(await remaining()).toBe(1);
    adapter.badAck = true;
    await expect(drain()).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
    expect(await remaining()).toBe(1);
    adapter.badAck = false;
    expect(await drain()).toBe(1);
    expect(await remaining()).toBe(0);
    expect(await drain()).toBe(0);
    adapter.put(id, "A", 99, 2);
    expect(
      (await host.read.queryIndex(facts, { cut })).results.map(
        (hit) => hit.documentId,
      ),
    ).toEqual([other]);
    expect(await remaining()).toBe(1);
    expect(await drain()).toBe(1);
    expect(
      await db.selectFrom("IndexFact").select("documentId").execute(),
    ).toEqual([{ documentId: other }]);
  });
});
