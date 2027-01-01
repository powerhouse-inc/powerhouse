import { describe, expect, it } from "vitest";
import { label, route } from "./host.js";
import { byLabel, byTag } from "./plans.js";

const words = [
  "b",
  "a",
  "é",
  "e\u0301",
  "～",
  "😀",
  "a\u0000b",
  "aa",
  "ab",
  "a0",
  "a",
];

function utf8(a: string, b: string): number {
  return Buffer.compare(Buffer.from(a), Buffer.from(b));
}

describe("stress on distributed keysets", () => {
  it("matches a bytewise reference in both directions over thousands of mixed fields and equal keys", async () => {
    const { read, east, west, hidden } = route(byTag);
    const oracle: { id: string; label: string; amount: number }[] = [];
    const count = 3072;
    for (let i = 0; i < count; i++) {
      const id = (i % 2 ? "w" : "e") + i;
      const label = words[(i * 47) % words.length];
      const amount = ((i * 53) % 17) - 8;
      const owner = i % 2 ? west : east;
      owner.inputs.push({
        documentId: id,
        dependency: byTag.dependencies[0],
        hit: { documentId: id, branch: "main", key: [amount, label] },
      });
      if (i % 5 === 0) hidden.add(id);
      else oracle.push({ id, amount, label });
    }
    oracle.sort(
      (a, b) =>
        b.amount - a.amount || utf8(a.label, b.label) || utf8(a.id, b.id),
    );
    for (const direction of ["asc", "desc"] as const) {
      let page = await read.queryIndex(byTag, {
        limit: 127,
        direction,
        consistency: "complete",
      });
      const actual: string[] = [];
      const cursors = new Set<string>();
      for (;;) {
        expect(page.coverage).toBe("complete");
        expect(page.partial).toBe(false);
        for (const hit of page.results) actual.push(hit.documentId);
        if (!page.next) break;
        expect(page.nextCursor).toBeTruthy();
        expect(cursors.has(page.nextCursor!)).toBe(false);
        cursors.add(page.nextCursor!);
        expect(page.results).toHaveLength(127);
        west.inputs.reverse();
        east.inputs.reverse();
        page = await page.next();
      }
      expect(actual).toEqual(
        (direction === "asc" ? oracle : oracle.toReversed()).map(
          (item) => item.id,
        ),
      );
      expect(new Set(actual).size).toBe(oracle.length);
    }
  });

  it("fills and exhausts a live page beyond a large hidden prefix with no skipped heads", async () => {
    const { read, east, west, hidden } = route();
    for (let i = 0; i < 12000; i++) {
      const id = (i % 2 ? "w" : "e") + i;
      (i % 2 ? west : east).inputs.push(label(id, "A"));
      hidden.add(id);
    }
    east.inputs.push(label("ea", "B"), label("ec", "D"));
    west.inputs.push(label("wb", "C"), label("wd", "E"));
    const first = await read.queryIndex(byLabel, { limit: 2 });
    expect(first.results.map((row) => row.documentId)).toEqual(["ea", "wb"]);
    east.inputs.push(label("extra", "AA"));
    west.inputs.push(label("wc", "CC"));
    const second = await first.next!();
    expect(second.results.map((row) => row.documentId)).toEqual(["wc", "ec"]);
    const last = await second.next!();
    expect(last.results.map((row) => row.documentId)).toEqual(["wd"]);
    expect(last.nextCursor).toBeUndefined();
    expect(last.next).toBeUndefined();
  });
});
