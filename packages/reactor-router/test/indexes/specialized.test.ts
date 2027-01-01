import {
  bindPackageIndex,
  defineIndex,
  externalFacts,
  operations,
  ph,
  type IndexHandle,
} from "document-model";
import { describe, expect, it } from "vitest";
import { route, source } from "./host.js";
import { Invoice, search, vectors } from "./plans.js";

const places = bindPackageIndex(
  "@test/route",
  defineIndex({
    name: "places",
    kind: "spatial",
    sources: { i: Invoice },
    query: ({ db }) => db.selectFrom("i").select(["i.x", "i.y"]),
    fields: ["x", "y"],
    system: "WGS84",
    units: "kilometers",
  }),
);
function hybrid<const R extends "exact" | "bounded">(
  ranking: R,
  budget: number,
) {
  return bindPackageIndex(
    "@test/route",
    defineIndex({
      name: "hybrid",
      kind: "hybrid",
      sources: { i: Invoice },
      query: ({ db }) =>
        db.selectFrom("i").select(["i.label", "i.tag", "i.x", "i.y"]),
      channels: [
        {
          kind: "text",
          analyzer: "english-v1",
          fields: ["label"],
          weight: 1,
          budget,
        },
        {
          kind: "text",
          analyzer: "english-v1",
          fields: ["tag"],
          weight: 1,
          budget,
        },
        {
          kind: "vector",
          model: "tiny",
          dimensions: 2,
          normalization: "none",
          metric: "dot",
          revision: "v1",
          fields: ["x", "y"],
          weight: 1,
          budget,
        },
      ],
      fusion: "rrf-v1",
      constant: 60,
      ranking,
    }),
  );
}
const text = { text: "word", mode: "terms" as const };

describe("routed scoring, providers and historical cuts", () => {
  it("uses a globally comparable visible corpus and preserves a cursor when an owner changes scan order", async () => {
    const { read, east, west, hidden } = route(search);
    east.inputs = [
      source(search, "eA", { label: "Word", tag: "" }),
      source(search, "eB", { label: "word word", tag: "word" }),
    ];
    west.inputs = [
      source(search, "wC", { label: "word word", tag: "" }),
      source(search, "w-hidden", {
        label: "word word word word word",
        tag: "",
      }),
    ];
    hidden.add("w-hidden");
    const page = await read.queryIndex(search, { search: text, limit: 1 });
    expect(page).toMatchObject({
      coverage: "complete",
      partial: false,
      results: [{ documentId: "eB", score: 3 }],
    });
    east.inputs.reverse();
    west.inputs.pop();
    const second = await page.next!();
    expect(second.results).toMatchObject([{ documentId: "wC", score: 2 }]);
    expect((await second.next!()).results).toMatchObject([
      { documentId: "eA", score: 1 },
    ]);
    hidden.add("wC");
    await expect(page.next!()).rejects.toMatchObject({
      code: "INDEX_CURSOR_STALE",
    });
  });

  it("sends an optional provider request only under one common disclosure and approval", async () => {
    const { read, east, west } = route(search);
    const disclosure = {
      name: "common",
      destination: "Checked search",
      purpose: "text match",
      inputFields: ["text", "mode"],
    };
    for (const owner of [east, west]) {
      owner.entry = {
        ...owner.entry,
        externalProcessing: ["common"],
        disclosures: [disclosure],
      };
    }
    east.approval = "policy one";
    west.approval = "policy two";
    const explicit = { search: { ...text, externalProcessing: "common" } };
    const entry = async () => (await read.inspectIndexes()).entries[0];
    expect((await entry()).externalProcessing).toEqual([]);
    await expect(read.queryIndex(search, explicit)).rejects.toMatchObject({
      code: "INDEX_INVALID_QUERY",
    });
    expect(east.tokens).toHaveLength(0);
    west.approval = east.approval;
    expect(await entry()).toMatchObject({
      externalProcessing: ["common"],
      disclosures: [disclosure],
    });
    await read.queryIndex(search, { search: text });
    expect(
      east.requests.filter(
        (request) => request.query?.search?.externalProcessing,
      ),
    ).toHaveLength(0);
    await read.queryIndex(search, explicit);
    expect(
      west.requests.some(
        (request) => request.query?.search?.externalProcessing === "common",
      ),
    ).toBe(true);
    const changed = { ...disclosure, destination: "Unexpected destination" };
    west.entry = { ...west.entry, disclosures: [changed] };
    expect((await entry()).externalProcessing).toEqual([]);
    east.entry = { ...east.entry, disclosures: [changed] };
    expect((await entry()).externalProcessing).toEqual([]);
    await expect(read.queryIndex(search, explicit)).rejects.toMatchObject({
      code: "INDEX_INVALID_QUERY",
    });
  });

  it.each(["placement", "validation"] as const)(
    "rechecks provider approval after %s",
    async (phase) => {
      const { read, east, west, options } = route(search);
      const disclosure = {
        name: "common",
        destination: "Checked search",
        purpose: "text match",
        inputFields: ["text", "mode"],
      };
      for (const host of [east, west]) {
        host.entry = {
          ...host.entry,
          externalProcessing: ["common"],
          disclosures: [disclosure],
        };
        host.approval = "v1";
      }
      options.owners.east.authorizationRevision = () =>
        east.approval || "removed";
      if (phase === "placement") {
        const capture = options.placement.capture.bind(options.placement);
        options.placement.capture = (...args) => {
          east.approval = false;
          return capture(...args);
        };
      } else {
        west.validate = () => {
          east.approval = false;
          return true;
        };
      }
      await expect(
        read.queryIndex(search, {
          search: { ...text, externalProcessing: "common" },
        }),
      ).rejects.toMatchObject({ code: "INDEX_INVALID_QUERY" });
      expect(east.approval).toBe(false);
      if (phase === "placement") {
        expect(east.tokens).toHaveLength(0);
        expect(west.tokens).toHaveLength(0);
      }
    },
  );

  it("checks cross-dateline containment and recomputes vector order after filtering a hidden nearest input", async () => {
    const spatial = route(places);
    spatial.east.inputs = [
      source(places, "ea", { x: 179, y: 1 }),
      source(places, "ec", { x: 0, y: 0 }),
    ];
    spatial.west.inputs = [source(places, "wb", { x: -179, y: -1 })];
    const bounds = await spatial.read.queryIndex(places, {
      search: { box: [179, -1, -179, 1] },
    });
    expect(bounds.results.map((hit) => hit.documentId)).toEqual(["ea", "wb"]);
    const vector = route(vectors);
    vector.east.inputs = [
      source(vectors, "ea", { x: 0, y: 1 }),
      source(vectors, "ec", { x: 1, y: 0 }),
    ];
    vector.west.inputs = [source(vectors, "wb", { x: 1, y: 1 })];
    vector.hidden.add("ec");
    const page = await vector.read.queryIndex(vectors, {
      search: { vector: [1, 0] },
      limit: 1,
    });
    expect(page.results[0].documentId).toBe("wb");
    expect((await page.next!()).results[0].documentId).toBe("ea");
    await expect(
      vector.read.queryIndex(vectors, { search: { vector: [0, 0] } }),
    ).rejects.toMatchObject({ code: "INDEX_INVALID_QUERY" });
  });

  it("fuses all eligible inputs across owners before any channel budget or result limit", async () => {
    function populate(handle: IndexHandle) {
      const { east, west, read } = route(handle);
      east.inputs = [
        source(handle, "eA", {
          label: "word word word",
          tag: "word",
          x: 0,
          y: 1,
        }),
        source(handle, "eB", {
          label: "word word",
          tag: "word word",
          x: 2,
          y: 1,
        }),
      ];
      west.inputs = [
        source(handle, "wC", {
          label: "word",
          tag: "word word word",
          x: 0,
          y: 1,
        }),
        source(handle, "wD", { label: "", tag: "", x: 3, y: 1 }),
        source(handle, "wE", { label: "", tag: "", x: 1, y: 1 }),
      ];
      return read;
    }
    const exact = hybrid("exact", 5);
    const channels: [typeof text, typeof text, { vector: number[] }] = [
      text,
      text,
      { vector: [1, 0] },
    ];
    const first = await populate(exact).queryIndex(exact, {
      search: { channels },
      limit: 1,
    });
    expect(first.results[0].documentId).toBe("eB");
    expect(first.ranking).toEqual({
      guarantee: "exact",
      fusion: "rrf-v1",
      depths: [3, 3, 5],
    });
    const limited = hybrid("exact", 1);
    await expect(
      populate(limited).queryIndex(limited, { search: { channels } }),
    ).rejects.toMatchObject({ code: "INDEX_LIMIT" });
    const bounded = hybrid("bounded", 1);
    const read = populate(bounded);
    const unchecked = { search: { channels } };
    await expect(
      read.queryIndex<IndexHandle>(bounded, unchecked),
    ).rejects.toMatchObject({ code: "INDEX_INVALID_QUERY" });
    const partial = await read.queryIndex(bounded, {
      search: { channels, bounded: true },
    });
    expect(partial.ranking).toEqual({
      guarantee: "bounded",
      fusion: "rrf-v1",
      depths: [1, 1, 1],
    });
    expect(partial.partial).toBe(false);
  });

  it("keeps repeated effective events distinct and includes historical evidence in the cursor binding", async () => {
    const events = bindPackageIndex(
      "@test/route",
      defineIndex({
        name: "events",
        sources: {
          e: operations({
            source: "operations",
            model: Invoice,
            scope: "global",
            history: "effective",
            membership: "current",
            purpose: "report",
            audience: "finance",
            correction: "replay",
            time: "timestampUtcMs",
            events: { UPDATE: ["amount"] },
          }),
        },
        query: ({ db }) => db.selectFrom("e").select("e.amount"),
        key: ["amount"],
      }),
    );
    const { read, east, west } = route(events);
    east.inputs = [
      source(events, "ea", { amount: 7 }, "e", "b"),
      source(events, "ea", { amount: 7 }, "e", "a"),
    ];
    west.inputs = [
      source(events, "ea", { amount: 7 }, "e", "b"),
      source(events, "wb", { amount: 7 }, "e", "c"),
    ];
    const cut = { kind: "snapshot", snapshot: "historical-proof" } as const;
    const first = await read.queryIndex(events, { cut, limit: 1 });
    expect(first.results).toEqual([
      { documentId: "ea", branch: "main", itemId: "a", key: [7] },
    ]);
    const second = await first.next!();
    expect(second.results[0].itemId).toBe("b");
    expect((await second.next!()).results[0].itemId).toBe("c");
    expect(east.requests.find((request) => request.query)?.query?.cut).toEqual(
      cut,
    );
    await expect(
      read.queryIndex(events, {
        cut: { ...cut, snapshot: "other" },
        limit: 1,
        cursor: first.nextCursor,
      }),
    ).rejects.toMatchObject({ code: "INDEX_CURSOR_STALE" });
    expect(
      JSON.stringify(await read.explainIndex(events, { cut })),
    ).not.toContain(cut.snapshot);
  });

  it("authorizes the declared audience of an external source before opening either actor", async () => {
    const external = bindPackageIndex(
      "@test/route",
      defineIndex({
        name: "rates",
        sources: {
          e: externalFacts({
            source: "external",
            model: Invoice,
            adapter: "rates",
            purpose: "report",
            audience: "finance",
            version: 1,
            fields: { rate: ph.Int({ required: true }) },
          }),
        },
        query: ({ db }) => db.selectFrom("e").select("e.rate"),
        key: ["rate"],
      }),
    );
    const cut = { kind: "snapshot", snapshot: "rates" } as const;
    const { east, read, options } = route(external);
    east.inputs = [source(external, "ea", { rate: 2 }, "e", "a")];
    expect((await read.queryIndex(external, { cut })).results[0]).toMatchObject(
      { key: [2], itemId: "a" },
    );
    const denied = route(external, {
      caller: () => ({ ...options.caller()!, audience: () => false }),
    });
    await expect(
      denied.read.queryIndex(external, { cut }),
    ).rejects.toMatchObject({ code: "INDEX_DENIED" });
    expect(denied.east.requests).toHaveLength(0);
  });
});
