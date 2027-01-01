import { describe, expect, it } from "vitest";
import {
  defineIndex,
  effectiveIndexLimits,
  encodeIndexKey,
  normalizeIndexQuery,
  sealIndexPlan,
  type IndexLimits,
} from "@powerhousedao/shared/definition";
import {
  evaluatePackageIndex,
  projectIndexSource,
  validatePackageIndex,
} from "@powerhousedao/shared/definition/compiler/indexes/relations/index";
import {
  Customer,
  Invoice,
  Line,
  customer,
  invoice,
  line,
  rows,
} from "./fixtures.js";

function ordered(limits: Partial<IndexLimits>) {
  return defineIndex({
    name: "statuses",
    sources: { i: Invoice },
    query: ({ db }) => db.selectFrom("i").select("i.status"),
    key: ["status"],
    limits,
  });
}

const constrained = {
  items: 20,
  rows: 10,
  bytes: 256,
  keyBytes: 32,
  maxRows: 40,
  maxGroups: 15,
  maxCombinations: 200,
  defaultPageSize: 9,
  maxPageSize: 4,
  maxTimeoutMs: 990,
  maxQueryBytes: 1024,
  snapshotLifetimeMs: 0,
  maxCursors: 10,
  maxPinnedSnapshots: 0,
  maxCursorBytes: 2048,
} satisfies IndexLimits;

describe("package query limits", () => {
  it("retains all declared limits in the plan and applies the lower page and timeout defaults", () => {
    const index = ordered(constrained);
    expect(index.limits).toEqual(constrained);
    const copy: unknown = JSON.parse(JSON.stringify(index));
    validatePackageIndex(copy, [Invoice]);
    for (const name of Object.keys(constrained)) {
      const modified = {
        ...constrained,
        [name]: constrained[name as keyof IndexLimits] + 1,
      };
      expect(ordered(modified).planDigest).not.toBe(index.planDigest);
    }
    expect(normalizeIndexQuery(index)).toMatchObject({
      limit: 4,
      timeoutMs: 990,
    });
    const host = {
      maxPageSize: 3,
      maxTimeoutMs: 250,
      maxCursors: 4,
      maxCursorBytes: 1000,
    };
    expect(normalizeIndexQuery(index, {}, host)).toMatchObject({
      limit: 3,
      timeoutMs: 250,
    });
    expect(effectiveIndexLimits(index, host)).toEqual({
      ...constrained,
      ...host,
      defaultPageSize: 3,
    });
    expect(() => normalizeIndexQuery(index, { limit: 5 })).toThrow(
      expect.objectContaining({ code: "INDEX_INVALID_QUERY" }),
    );
    expect(() => normalizeIndexQuery(index, { timeoutMs: 251 }, host)).toThrow(
      expect.objectContaining({ code: "INDEX_INVALID_QUERY" }),
    );
    expect(() =>
      normalizeIndexQuery(index, { eq: ["X".repeat(1024)] }),
    ).toThrow(expect.objectContaining({ code: "INDEX_LIMIT" }));
    for (const option of [
      { snapshotLifetimeMs: 0 },
      { maxPinnedSnapshots: 0 },
    ]) {
      const disabled = ordered(option);
      expect(normalizeIndexQuery(disabled).snapshot).toBe(false);
      expect(() => normalizeIndexQuery(disabled, { snapshot: true })).toThrow(
        expect.objectContaining({ code: "INDEX_CAPABILITY_MISSING" }),
      );
    }
  });
  it("rejects unknown limits, invalid numbers and zero outside snapshot controls on declaration and admission", () => {
    const index = ordered(constrained);
    for (const name of [...Object.keys(constrained), "maxBadKey"]) {
      for (const value of [-1, 0, 1.5, Number.MAX_SAFE_INTEGER + 1]) {
        if (
          value === 0 &&
          (name === "snapshotLifetimeMs" || name === "maxPinnedSnapshots")
        )
          continue;
        const limits = { ...constrained, [name]: value };
        expect(() => ordered(limits)).toThrow(/PH-DM-INDEX-LIMIT/);
        const tampered = sealIndexPlan({ ...index, limits });
        expect(() => validatePackageIndex(tampered)).toThrow(
          /PH-DM-INDEX-LIMIT/,
        );
      }
    }
  });
  it("bounds output by the complete encoded key size and total authorized rows", async () => {
    const value = "𝄞é";
    const input = await rows(ordered(constrained), {
      i: [invoice("a", 2, { status: value }), invoice("b", 1)],
    });
    const keyBytes = encodeIndexKey(ordered(constrained).key, [value]).length;
    const report = ordered({ keyBytes, maxRows: 2 });
    expect(evaluatePackageIndex(report, input)).toHaveLength(2);
    expect(() =>
      evaluatePackageIndex(report, input, {}, undefined, {
        keyBytes: keyBytes - 1,
      }),
    ).toThrow(expect.objectContaining({ code: "INDEX_LIMIT" }));
    expect(() =>
      evaluatePackageIndex(
        ordered({ keyBytes: keyBytes - 1 }),
        input,
        {},
        undefined,
        { keyBytes: 256 },
      ),
    ).toThrow(expect.objectContaining({ code: "INDEX_LIMIT" }));
    expect(() =>
      evaluatePackageIndex(report, input, {}, undefined, { maxRows: 1 }),
    ).toThrow(expect.objectContaining({ code: "INDEX_LIMIT" }));
  });
  it("keeps the default source byte ceiling offline and when a host offers a larger allowance", async () => {
    const index = ordered({ maxRows: 2 });
    const document = invoice("oversized", 0, { status: "é".repeat(524_288) });
    for (const options of [undefined, { limits: { bytes: 2_097_152 } }])
      await expect(
        projectIndexSource(index, "i", document, options),
      ).rejects.toMatchObject({ code: "INDEX_LIMIT" });
  });
  it("honors host group and combination limits even when the declaration allows more", async () => {
    const report = defineIndex({
      name: "summary",
      sources: { i: Invoice, l: Line, c: Customer },
      query: ({ db }) =>
        db
          .selectFrom("i")
          .innerJoin("l", "l.invoiceId", "i.$id")
          .innerJoin("c", "i.customerId", "c.$id")
          .select(["c.name"])
          .select((eb) => eb.fn.countAll().as("n"))
          .groupBy("c.name"),
      key: ["name"],
      grain: ["i.$id", "l.$id"],
      limits: { maxGroups: 5, maxCombinations: 10 },
    });
    const input = await rows(report, {
      i: [
        invoice("a", 1, { customerId: "x" }),
        invoice("b", 2, { customerId: "y" }),
      ],
      c: [customer("x", "X"), customer("y", "Y")],
      l: [line("a1", 1, true, "a"), line("b1", 1, true, "b")],
    });
    expect(
      evaluatePackageIndex(report, input, {}, undefined, {
        maxGroups: 2,
        maxCombinations: 4,
      }),
    ).toHaveLength(2);
    for (const host of [{ maxGroups: 1 }, { maxCombinations: 3 }])
      expect(() =>
        evaluatePackageIndex(report, input, {}, undefined, host),
      ).toThrow(expect.objectContaining({ code: "INDEX_LIMIT" }));
  });
});
