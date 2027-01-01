import { describe, expect, expectTypeOf, it } from "vitest";
import {
  defineIndex,
  externalFacts,
  normalizeHistoryCut,
  normalizeIndexQuery,
  ph,
  type HistoryCut,
  type IndexArgsOf,
  type IndexHitOf,
} from "document-model";
import { explainIndex, previewIndex } from "document-model/tooling";
import {
  evaluatePackageIndex,
  projectIndexSource,
  validatePackageIndex,
} from "@powerhousedao/shared/definition/internal";
import { Invoice, invoice } from "./fixtures.js";

const facts = externalFacts({
  source: "external",
  adapter: "payroll",
  version: 3,
  model: Invoice,
  purpose: "review",
  audience: "audit",
  fields: {
    quantity: ph.Int({ required: true }),
    category: ph.String({ required: true }),
  },
});
const events = defineIndex({
  name: "events",
  sources: { f: facts, i: Invoice },
  query: ({ db }) =>
    db
      .selectFrom("f")
      .innerJoin("i", "i.$id", "f.$id")
      .select(["i.currency", "f.category", "f.quantity"]),
  key: ["category"],
});

describe("history bindings in a package select", () => {
  it("requires a cut at the type boundary and retains event identities through a document join", async () => {
    expectTypeOf<
      IndexArgsOf<typeof events>["cut"]
    >().toEqualTypeOf<HistoryCut>();
    expectTypeOf<IndexHitOf<typeof events>["itemId"]>().toEqualTypeOf<string>();
    expectTypeOf<IndexHitOf<typeof events>["value"]>().toEqualTypeOf<{
      currency: string;
      quantity: number;
    }>();
    expect(events.requiresComplete).toBe(true);
    expect(events.requiresStrict).toBe(true);
    expect(events.dependencies[0]).toMatchObject({
      alias: "f",
      kind: "external",
      audiences: ["audit"],
    });
    validatePackageIndex(structuredClone(events), [Invoice]);
    const cut = { kind: "snapshot", snapshot: "authorized-cut" } as const;
    expect(() => normalizeHistoryCut(events, undefined)).toThrow(
      expect.objectContaining({ code: "INDEX_UNAVAILABLE" }),
    );
    const sources = {
      i: await projectIndexSource(events, "i", invoice("i", 100)),
      f: ["second", "first"].map((itemId) => ({
        itemId,
        documentId: "i",
        branch: "main",
        columns: { quantity: 5, category: "billable" },
      })),
    };
    const request = normalizeIndexQuery(events, { branch: "main", cut });
    expect(request.cut).toEqual(cut);
    expect(() => evaluatePackageIndex(events, sources)).toThrow(
      expect.objectContaining({ code: "INDEX_UNAVAILABLE" }),
    );
    expect(
      evaluatePackageIndex(events, sources, request).map((hit) => hit.itemId),
    ).toEqual(["first", "second"]);
    await expect(
      projectIndexSource(events, "f", invoice("i", 100)),
    ).rejects.toThrow(
      expect.objectContaining({ code: "INDEX_CAPABILITY_MISSING" }),
    );
    const report = await previewIndex(
      events,
      {
        sources: { f: [], i: [] },
        grants: { subject: "viewer", drives: [], documents: [] },
        membership: [],
      },
      { cut: { kind: "snapshot", snapshot: "ordinary-snapshot" } },
    );
    expect(report.status).toBe("unsupported");
  });

  it("redacts snapshot tokens and stream entitlement evidence in offline explanations", async () => {
    const cuts: HistoryCut[] = [
      { kind: "snapshot", snapshot: "private-coordinated-token" },
      {
        kind: "streams",
        streams: [
          {
            source: "f",
            documentId: "i",
            branch: "main",
            scope: "global",
            through: 2,
            evidence: "private-proof",
          },
        ],
      },
    ];
    for (const cut of cuts) {
      const report = await explainIndex(events, { cut });
      expect(report).toMatchObject({
        status: "ok",
        normalized: { cut: { kind: cut.kind } },
      });
      expect(JSON.stringify(report)).not.toContain("private-");
    }
  });

  it("requires an explicit grain on expanding event joins", () => {
    const report = (grain?: readonly string[]) =>
      defineIndex({
        name: "eventCount",
        sources: { i: Invoice, f: facts },
        grain,
        query: ({ db }) =>
          db
            .selectFrom("i")
            .innerJoin("f", "i.$id", "f.$id")
            .select((eb) => eb.fn.countAll().as("n")),
        key: [],
      });
    expect(() => report()).toThrow(/multiply contributions/);
    expect(() => report(["f.$id"])).toThrow(/complete identity/);
    expect(() => report(["f.$id", "f.$itemId"])).not.toThrow();
  });
});
