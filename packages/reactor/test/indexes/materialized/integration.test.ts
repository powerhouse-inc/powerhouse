import {
  defineDocumentModel,
  defineIndex,
  from,
  materialize,
  ph,
} from "document-model";
import { afterEach, describe, expect, it } from "vitest";
import { ReactorBuilder } from "../../../src/core/reactor-builder.js";
import type { InProcessReactorClientModule } from "../../../src/core/types.js";
import { modelIndexStore } from "../../../src/indexes/read-model.js";
import { Assignment, build } from "../fixture.js";
import { direct } from "./fixture.js";

let host: InProcessReactorClientModule | undefined;
afterEach(async () => {
  await host?.reactorModule?.shutdown();
  host = undefined;
});

describe("materialized pair groups in Reactor", () => {
  it("retains converted Amount units through edits, scoped failures, and authorization", async () => {
    const payment = defineDocumentModel({
      name: "Payment",
      id: "test/payment",
      description: "",
      author: { name: "Test" },
      extension: "test",
      version: 1,
      scopes: {
        global: {
          schema: ph.object("PaymentState", {
            fields: { gross: ph.Amount({ required: true }) },
          }),
          initialValue: { gross: { unit: "USD", value: 0 } },
        },
      },
    });
    const entries = payment.module("payment", {
      operations: ({ global }) => ({
        pay: global({
          input: {
            unit: ph.String({ required: true }),
            value: ph.Float({ required: true }),
          },
          reduce(state, input) {
            state.gross = { unit: input.unit, value: input.value };
          },
        }),
      }),
    });
    const Payment = materialize(payment.version({ modules: [entries] }));
    const totals = defineIndex({
      name: "totals",
      execution: "materialized",
      sources: {
        p: from(Payment, ({ doc, amount }) => {
          const gross = amount(doc.state.global.gross, { scale: 2 });
          return { qty: gross.minor, unit: gross.unit };
        }),
      },
      query: ({ db }) =>
        db
          .selectFrom("p")
          .select("p.unit")
          .select((eb) => eb.fn.sum("p.qty").as("total"))
          .groupBy("p.unit"),
      key: ["unit"],
      measures: { total: { unit: "unit" } },
    });
    const hidden = new Set<string>();
    host = await build(
      new ReactorBuilder()
        .withDocumentModelSources([Payment])
        .withModelIndexes({ packageName: "payments", indexes: { totals } })
        .withIndexPolicy({
          tenant: "payments",
          revision: "one",
          canRead: (_, id) => !hidden.has(id),
        }),
    );
    const { write, read, documentView } = host;
    const store = modelIndexStore(documentView)!;
    const create = async () =>
      (await (await write.create(Payment.utils.createDocument())).readable)
        .documentId;
    const pay = async (id: string, value: number, unit: string) => {
      await (
        await write.execute(id, "main", [Payment.actions.pay({ unit, value })])
      ).readable;
      await store.flush();
    };
    const group = async () =>
      (await read.queryIndex(totals)).results.map((hit) => [
        hit.key[0],
        hit.value.total,
      ]);
    const [a, b] = [await create(), await create()];
    await pay(a, 1.25, "USD");
    await pay(b, 0.01, "USD");
    expect(await group()).toEqual([["USD", "126"]]);
    await pay(b, -0.05, "EUR");
    expect(await group()).toEqual([
      ["EUR", "-5"],
      ["USD", "125"],
    ]);
    hidden.add(b);
    await pay(b, 0.001, "USD");
    expect(await group()).toEqual([["USD", "125"]]);
    hidden.clear();
    await expect(group()).rejects.toMatchObject({ code: "INDEX_INCOMPLETE" });
    await pay(b, 1.75, "USD");
    expect(await group()).toEqual([["USD", "300"]]);
  });

  it("commits watches, hides revoked targets and recovers missing dependencies through the public client", async () => {
    const withheld = new Set<string>();
    host = await build(
      new ReactorBuilder()
        .withModelIndexes({
          packageName: "test-fixture",
          indexes: { byTarget: direct },
        })
        .withIndexPolicy({
          revision: "one",
          tenant: "tests",
          canRead: (_, id) => !withheld.has(id),
        }),
    );
    const { write, read, documentView } = host;
    const db = host.reactorModule!.database;
    const store = modelIndexStore(documentView)!;
    const create = async () =>
      (await (await write.create(Assignment.utils.createDocument())).readable)
        .documentId;
    const edit = async (id: string, label: string, priority: number) => {
      await (
        await write.execute(id, "main", [
          Assignment.actions.updateTask({ label, priority }),
        ])
      ).readable;
      await store.flush();
    };
    const lookup = async () =>
      (await read.queryIndex(direct)).results.map((row) => row.value.matched);
    const dependent = await create();
    const first = await create();
    const second = await create();
    await edit(first, "one", 7);
    await edit(second, "two", 8);
    await edit(dependent, first, 1);
    expect(await lookup()).toEqual([7]);
    const watch = () =>
      db
        .selectFrom("IndexCandidateWatch as w")
        .innerJoin("IndexInput as i", "w.input", "i.id")
        .innerJoin("IndexCandidateProbe as p", "w.probe", "p.id")
        .select(["p.targetId", "w.positive", "p.revision", "w.observed"])
        .where("i.documentId", "=", dependent)
        .executeTakeFirstOrThrow();
    expect(await watch()).toMatchObject({ targetId: first, positive: true });
    withheld.add(first);
    expect(await lookup()).toEqual([null]);
    withheld.clear();
    expect(await lookup()).toEqual([7]);
    await edit(dependent, second, 1);
    expect(await watch()).toMatchObject({ targetId: second, positive: true });
    await edit(first, "moved", 9);
    expect(await lookup()).toEqual([8]);
    await (
      await write.deleteDocument(second)
    ).readable;
    await store.flush();
    expect(await lookup()).toEqual([null]);
    const missing = await watch();
    expect(missing).toMatchObject({
      targetId: second,
      positive: false,
      observed: missing.revision,
    });
  });
});
