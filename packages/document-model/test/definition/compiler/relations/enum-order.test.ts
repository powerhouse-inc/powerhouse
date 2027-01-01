import { describe, expect, it } from "vitest";
import {
  defineDocumentModel,
  defineIndex,
  from,
  materialize,
  ph,
} from "@powerhousedao/shared/definition";
import {
  evaluatePackageIndex,
  validatePackageIndex,
} from "@powerhousedao/shared/definition/internal";
import { doc, rows } from "./fixtures.js";

const Priority = ph.enum("Priority", { values: ["HIGH", "MID", "LOW"] });
const order = ["LOW", "MID", "HIGH"] as const;
const Queue = materialize(
  defineDocumentModel({
    id: "test/queue",
    name: "Queue",
    extension: "queue",
    description: "",
    author: { name: "Powerhouse" },
    version: 1,
    scopes: {
      global: {
        schema: ph.object("QueueState", {
          fields: { priority: ph.ref(Priority, { required: true }) },
        }),
        initialValue: { priority: "LOW" },
      },
    },
  }).version({
    modules: [],
    indexes: ({ doc, index }) => ({
      byRank: index([
        doc.state.global.priority,
        doc.state.global.priority,
      ]).order([{ enumOrder: order }, { enumOrder: ["MID", "HIGH", "LOW"] }]),
    }),
  }),
);
const records = order.map((priority) => doc(priority, { priority }));
const ranked = from(Queue.indexes.byRank, (hit) => ({
  level: hit.key[0],
  other: hit.key[1],
}));

describe("package enum operands", () => {
  it("uses the input order for each occurrence of a typed bound, including the left operand", async () => {
    const report = defineIndex({
      name: "window",
      sources: { ranked },
      parameters: {
        minimum: Priority,
        allowed: { list: Priority, maxItems: 3 },
      },
      query: ({ db, params }) =>
        db
          .selectFrom("ranked")
          .where("ranked.level", ">=", params.minimum)
          .where((eb) => eb(params.minimum, "<=", eb.ref("ranked.other")))
          .where("ranked.level", "in", params.allowed)
          .select(["ranked.level", "ranked.other"]),
      key: ["level", "other"],
      result: { level: Priority, other: Priority },
    });
    validatePackageIndex(structuredClone(report), [Queue]);
    const input = await rows(report, { ranked: records });
    const all = { allowed: order };
    const keys = (minimum: string) =>
      evaluatePackageIndex(report, input, { params: { ...all, minimum } }).map(
        (hit) => hit.key,
      );
    expect(keys("MID")).toEqual([
      ["MID", "MID"],
      ["HIGH", "HIGH"],
    ]);
    expect(keys("LOW")).toEqual([["LOW", "LOW"]]);
    expect(keys("HIGH")).toEqual([["HIGH", "HIGH"]]);
    expect(() => keys("OTHER")).toThrow(
      expect.objectContaining({ code: "INDEX_INVALID_QUERY" }),
    );
  });

  it("retains the input permutation through an aggregate in HAVING", async () => {
    const plan = defineIndex({
      name: "maximum",
      sources: { ranked },
      parameters: { threshold: Priority },
      query: ({ db, params }) =>
        db
          .selectFrom("ranked")
          .select((eb) => [
            eb.fn.max("ranked.level").as("peak"),
            eb.fn.countAll().as("count"),
          ])
          .having((eb) =>
            eb(eb.fn.max("ranked.level"), ">=", params.threshold),
          ),
      key: [],
    });
    validatePackageIndex(structuredClone(plan), [Queue]);
    const input = await rows(plan, { ranked: records });
    expect(
      evaluatePackageIndex(plan, input, { params: { threshold: "MID" } }),
    ).toEqual([{ key: [], value: { peak: "HIGH", count: "3" } }]);
  });

  it.each([true, false])(
    "resolves raw and ordered fields independently (raw declared first %s)",
    async (rawFirst) => {
      const sources = rawFirst
        ? { raw: Queue, ranked }
        : { ranked, raw: Queue };
      const report = defineIndex({
        name: "both",
        sources,
        parameters: { floor: Priority },
        query: ({ db, params }) =>
          db
            .selectFrom("ranked")
            .innerJoin("raw", "raw.$id", "ranked.$id")
            .where("ranked.level", ">=", params.floor)
            .where("raw.priority", ">=", params.floor)
            .whereRef("ranked.level", "=", "raw.priority")
            .select(["ranked.level", "raw.priority"]),
        key: ["level", "priority"],
        result: { level: Priority, priority: Priority },
      });
      validatePackageIndex(structuredClone(report), [Queue]);
      expect(report.key.map((k) => k.enumOrder)).toEqual([
        order,
        ["HIGH", "LOW", "MID"],
      ]);
      const input = await rows(report, { ranked: records, raw: records });
      expect(
        evaluatePackageIndex(report, input, { params: { floor: "MID" } }).map(
          (x) => x.key,
        ),
      ).toEqual([["MID", "MID"]]);
      expect(() =>
        defineIndex({
          name: "ambiguous",
          sources,
          query: ({ db }) =>
            db
              .selectFrom("ranked")
              .innerJoin("raw", "raw.$id", "ranked.$id")
              .whereRef("ranked.level", ">=", "raw.priority")
              .select("ranked.level"),
          key: ["level"],
        }),
      ).toThrow(/PH-DM-INDEX-EXPRESSION/);
    },
  );
});
