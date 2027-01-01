import {
  defineDocumentModel,
  materialize,
  ph,
  type IndexRange,
} from "document-model";
import { expect, it } from "vitest";
import { ReactorBuilder } from "../../../src/core/reactor-builder.js";
import { ReactorClientBuilder } from "../../../src/core/reactor-client-builder.js";
import { modelIndexStore } from "../../../src/indexes/read-model.js";
import { TestP256Signer } from "../../utils/p256-signer.js";

const fields = { rank: ph.Int(), group: ph.String({ required: true }) };
const item = defineDocumentModel({
  name: "RankedItem",
  id: "test/ranked-item",
  version: 1,
  extension: "rnk",
  author: { name: "Test" },
  description: "",
  scopes: {
    global: {
      schema: ph.object("RankedItemState", { fields }),
      initialValue: { rank: null, group: "A" },
    },
  },
});
const ranks = item.module("ranks", {
  operations: ({ global }) => ({
    assignRank: global({
      input: fields,
      reduce(state, input) {
        state.rank = input.rank ?? null;
        state.group = input.group;
      },
    }),
  }),
});
const RankedItem = materialize(
  item.version({
    modules: [ranks],
    indexes: ({
      doc: {
        state: { global },
      },
      index,
    }) => ({
      first: index([global.group, global.rank]).order([
        "asc",
        { direction: "desc", nulls: "first" },
      ]),
      last: index([global.group, global.rank]).order([
        "asc",
        { direction: "desc", nulls: "last" },
      ]),
    }),
  }),
);

it("preserves the null partition, equality prefix and every tie across descending range pages", async () => {
  const signer = (await TestP256Signer.create()).asISigner();
  const host = await new ReactorClientBuilder()
    .withSigner(signer)
    .withReactorBuilder(
      new ReactorBuilder().withDocumentModelSources([RankedItem]),
    )
    .buildModule();
  try {
    for (const group of ["A", "A", "B"]) {
      for (const rank of [null, 3, 2, 1]) {
        const { documentId } = await (
          await host.write.create(RankedItem.utils.createDocument())
        ).readable;
        await (
          await host.write.execute(documentId, "main", [
            RankedItem.actions.assignRank({ group, rank }),
          ])
        ).readable;
      }
    }
    await modelIndexStore(host.documentView)!.flush();
    const { first, last } = RankedItem.indexes;
    async function check(
      handle: typeof first | typeof last,
      range: IndexRange<number | null>,
      expected: (number | null)[],
    ) {
      const ids: string[] = [];
      for (const direction of ["asc", "desc"] as const) {
        let page = await host.read.queryIndex(handle, {
          prefix: ["A"],
          range,
          limit: 1,
          direction,
        });
        const keys = [];
        const seen = [];
        for (;;) {
          for (const row of page.results) {
            expect(row.key[0]).toBe("A");
            keys.push(row.key[1]);
            seen.push(row.documentId);
          }
          if (!page.next) break;
          expect(seen.length).toBeLessThan(expected.length);
          page = await page.next();
        }
        expect(keys).toEqual(
          direction === "asc" ? expected : expected.toReversed(),
        );
        expect(new Set(seen).size).toBe(seen.length);
        if (direction === "asc") ids.push(...seen);
        else expect(seen).toEqual(ids.toReversed());
      }
    }
    await check(first, { lt: 2 }, [null, null, 1, 1]);
    await check(last, { gt: 2 }, [3, 3, null, null]);
    await check(first, { gt: null, lt: 3 }, [2, 2, 1, 1]);
    await check(last, { lt: null, gte: 2 }, [3, 3, 2, 2]);
    await check(first, { lte: null }, [null, null]);
    await check(last, { gte: null }, [null, null]);
    await check(first, { lt: null }, []);
    await check(last, { gt: null }, []);
    await check(first, { gt: 2, lte: 1 }, []);
  } finally {
    await host.reactorModule!.shutdown();
  }
}, 60000);
