import { describe, expect, it } from "vitest";
import { route, source } from "./host.js";
import { fallback, revenue, totals } from "./plans.js";

describe("distributed package evaluation", () => {
  it("regroups arbitrarily partitioned inputs before distinct, having, public key filters and paging", async () => {
    const { read, east, west, placements, hidden } = route(revenue);
    const records = [
      source(revenue, "eA", { amount: 30, currency: "USD", tag: "A" }),
      source(revenue, "eB", { amount: 30, currency: "USD", tag: "B" }),
      source(revenue, "wA", { amount: 30, currency: "USD", tag: "A" }),
      source(revenue, "wC", { amount: 30, currency: "USD", tag: "C" }),
      source(revenue, "eD", { amount: 120, currency: "EUR", tag: "D" }),
    ];
    const expected = { key: ["USD"], value: { total: "120", tags: "3" } };
    for (const reversed of [false, true]) {
      const input = reversed ? records.toReversed() : records;
      east.inputs = [...input, records[0]];
      west.inputs = [...input, records[2]];
      const page = await read.queryIndex(revenue, { limit: 1 });
      expect(page).toMatchObject({
        coverage: "complete",
        partial: false,
        results: [{ key: ["EUR"], value: { total: "120", tags: "1" } }],
      });
      expect((await page.next!()).results).toEqual([expected]);
      expect((await read.queryIndex(revenue, { eq: ["USD"] })).results).toEqual(
        [expected],
      );
      hidden.add("eB");
      expect((await read.queryIndex(revenue, { eq: ["USD"] })).results).toEqual(
        [],
      );
      hidden.delete("eB");
      for (const record of records)
        placements.set(
          record.documentId,
          record.documentId.startsWith("w") ? "east" : "west",
        );
    }
  });

  it("carries exact int32 arithmetic through the final merge and refuses true overflow", async () => {
    const { read, east, west, placements } = route(totals);
    const max = 2147483647;
    const amounts = [max, 1, -1];
    for (const [i, a] of amounts.entries()) {
      const rest = amounts.filter((_, j) => i !== j);
      for (const values of [
        [a, ...rest],
        [a, ...rest.reverse()],
      ]) {
        const input = values.map((amount, j) =>
          source(totals, String(j), { amount, tag: "tag" }),
        );
        placements.set("2", "west");
        east.inputs = input.slice(0, 2);
        west.inputs = input.slice(2);
        expect((await read.queryIndex(totals)).results).toEqual([
          { key: [], value: { total: max, tags: "1", rows: "3" } },
        ]);
      }
    }
    east.inputs = [source(totals, "ea", { amount: max, tag: "one" })];
    west.inputs = [source(totals, "wb", { amount: 1, tag: "two" })];
    for (const failOnProjectionError of [true, false]) {
      await expect(
        read.queryIndex(totals, { failOnProjectionError }),
      ).rejects.toMatchObject({ code: "INDEX_OVERFLOW" });
    }
  });

  it("distinguishes withheld, failed, refused and missing outer-join evidence", async () => {
    const { read, east, west, hidden } = route(fallback);
    east.inputs = [
      source(fallback, "ea", { label: "invoice", link: "paid" }, "l"),
    ];
    west.inputs = [source(fallback, "wb", { tag: "paid" }, "r")];
    expect((await read.queryIndex(fallback)).results).toMatchObject([
      { documentId: "ea", value: { tag: "paid" } },
    ]);
    hidden.add("wb");
    expect((await read.queryIndex(fallback)).results).toMatchObject([
      { documentId: "ea", value: { tag: null } },
    ]);
    west.inputs = [
      {
        dependency: west.inputs[0].dependency,
        documentId: "wb",
        failure: "PH-DM-INDEX-INPUT",
      },
    ];
    expect((await read.queryIndex(fallback)).partial).toBe(false);
    hidden.clear();
    await expect(read.queryIndex(fallback)).rejects.toMatchObject({
      code: "INDEX_INCOMPLETE",
    });
    await expect(
      read.queryIndex(fallback, { failOnProjectionError: false }),
    ).rejects.toMatchObject({ code: "INDEX_INVALID_QUERY" });
    west.session = false;
    await expect(read.queryIndex(fallback)).rejects.toMatchObject({
      code: "INDEX_DENIED",
    });
    west.available = false;
    await expect(read.queryIndex(fallback)).rejects.toMatchObject({
      code: "INDEX_UNAVAILABLE",
    });
  });

  it("allows settled partial aggregation only for an omittable input failure", async () => {
    const { read, east, west } = route(totals);
    east.inputs = [source(totals, "ea", { tag: "A", amount: 3 })];
    west.inputs = [
      {
        documentId: "wb",
        dependency: totals.dependencies[0],
        failure: "PH-DM-INDEX-IDENTITY",
      },
    ];
    await expect(read.queryIndex(totals)).rejects.toMatchObject({
      code: "INDEX_INCOMPLETE",
    });
    expect(
      await read.queryIndex(totals, { failOnProjectionError: false }),
    ).toEqual({
      results: [{ key: [], value: { total: 3, rows: "1", tags: "1" } }],
      coverage: "complete",
      partial: true,
    });
    await expect(
      read.queryIndex(totals, {
        consistency: "eventual",
        failOnProjectionError: false,
      }),
    ).rejects.toMatchObject({ code: "INDEX_INVALID_QUERY" });
    west.available = false;
    await expect(
      read.queryIndex(totals, { failOnProjectionError: false }),
    ).rejects.toMatchObject({ code: "INDEX_UNAVAILABLE" });
  });

  it("refuses precomputed aggregate hits, extra fields and unrelated source versions", async () => {
    const { read, east } = route(totals);
    const input = source(totals, "ea", { tag: "one", amount: 4 });
    const dependency = totals.dependencies[0];
    for (const malformed of [
      {
        documentId: "ea",
        dependency,
        hit: { key: [], value: { total: 4, tags: "1", rows: "1" } },
      },
      source(totals, "ea", { tag: "one", amount: 4, other: "unapproved" }),
      { ...input, dependency: { ...dependency, version: 99 } },
      { ...input, contribution: { ...input.contribution!, branch: "another" } },
    ]) {
      east.inputs = [malformed];
      await expect(read.queryIndex(totals)).rejects.toMatchObject({
        code: "INDEX_UNAVAILABLE",
      });
    }
  });
});
