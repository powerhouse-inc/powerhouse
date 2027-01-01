import { defineDocumentModel, materialize, ph } from "document-model";
import { it, expect } from "vitest";
import { ReactorBuilder } from "../../../src/core/reactor-builder.js";
import { ReactorClientBuilder } from "../../../src/core/reactor-client-builder.js";
import { bindModelIndexes } from "../../../src/indexes/client.js";
import { modelIndexStore } from "../../../src/indexes/read-model.js";
import { TestP256Signer } from "../../utils/p256-signer.js";

const fields = {
  id: ph.String({ required: true }),
  title: ph.String({ required: true }),
};
const card = ph.object("Card", { fields });
const board = defineDocumentModel({
  id: "test/board",
  name: "Board",
  version: 1,
  description: "",
  author: { name: "Test" },
  extension: "board",
  scopes: {
    global: {
      schema: ph.object("BoardState", {
        fields: {
          cards: ph.list(ph.ref(card, { required: true }), { required: true }),
        },
      }),
      initialValue: { cards: [] },
    },
  },
});
const cards = board.module("cards", {
  operations: ({ global }) => ({
    put: global({
      input: fields,
      reduce(state, input) {
        state.cards.push({ id: input.id, title: input.title });
      },
    }),
    removeLast: global({
      input: { id: fields.id },
      reduce(state, input) {
        if (state.cards.at(-1)?.id === input.id) state.cards.pop();
      },
    }),
  }),
});
const Board = materialize(
  board.version({
    modules: [cards],
    indexes: ({ doc, index }) => ({
      byTitle: index.each(doc.state.global.cards, (c) => ({
        id: c.id,
        key: [c.title],
      })),
    }),
  }),
);
const { byTitle } = Board.indexes;

it("follows a duplicate item through its receipt, a pinned explanation and a repair during the last authorization check", async ({
  onTestFinished,
}) => {
  const signer = (await TestP256Signer.create()).asISigner();
  const host = await new ReactorClientBuilder()
    .withSigner(signer)
    .withReactorBuilder(new ReactorBuilder().withDocumentModelSources([Board]))
    .buildModule();
  onTestFinished(() => host.reactorModule?.shutdown());
  const store = modelIndexStore(host.documentView)!;
  const { write, read } = host;
  const { documentId } = await (
    await write.create(Board.utils.createDocument())
  ).readable;
  const add = async (id: string, title: string) =>
    (
      await write.execute(documentId, "main", [
        Board.actions.put({ id, title }),
      ])
    ).readable;
  await add("first", "A");
  await add("second", "B");
  await store.flush();
  const first = await read.queryIndex(byTitle, { snapshot: true, limit: 1 });
  expect(first.nextCursor).toBeDefined();
  const { token } = await add("first", "duplicate");
  await store.flush();
  const probe = { documentId };
  const { generation } = await store.serving(store.identify(byTitle));
  const markPending = () =>
    store.database
      .updateTable("IndexInput")
      .set({
        outcome: "pending",
        failure: null,
        version: null,
        documentType: null,
      })
      .where("generation", "=", generation)
      .where("documentId", "=", documentId)
      .execute();
  await markPending();
  const pending = await read.explainIndex(
    byTitle,
    { consistencyToken: token },
    probe,
  );
  expect(pending.failure).toEqual({
    code: "PH-DM-INDEX-IDENTITY",
    repair: "correctInput",
  });
  expect(
    (
      await bindModelIndexes(read, {
        subject: {},
        binding: "withheld",
        admit: () => true,
        audience: () => true,
        authorize: () => false,
      }).explainIndex(byTitle, {}, probe)
    ).failure,
  ).toBeNull();
  await expect(
    read.queryIndex(byTitle, {
      consistencyToken: token,
      failOnProjectionError: true,
    }),
  ).rejects.toMatchObject({ code: "INDEX_INCOMPLETE" });
  await store.flush();
  const failure = await read.explainIndex(
    byTitle,
    { consistencyToken: token },
    probe,
  );
  expect(failure.failure).toEqual({
    code: "PH-DM-INDEX-IDENTITY",
    repair: "correctInput",
  });
  expect(JSON.stringify(failure)).not.toContain(documentId);
  const pinned = { snapshot: true, limit: 1, cursor: first.nextCursor };
  expect((await read.explainIndex(byTitle, pinned, probe)).failure).toBeNull();
  await expect(
    read.explainIndex(byTitle, { ...pinned, consistencyToken: token }, probe),
  ).rejects.toMatchObject({ code: "INDEX_CURSOR_STALE" });
  expect((await first.next!()).results[0].key).toEqual(["B"]);
  let checks = 0;
  const reader = bindModelIndexes(read, {
    subject: {},
    binding: "admitted",
    admit: () => true,
    audience: () => true,
    async authorize() {
      if (++checks === 2) {
        const repair = await write.execute(documentId, "main", [
          Board.actions.removeLast({ id: "first" }),
        ]);
        await repair.readable;
        await store.flush();
      }
      return true;
    },
  });
  expect((await reader.explainIndex(byTitle, {}, probe)).failure).toBeNull();
  expect(checks).toBeGreaterThanOrEqual(2);
  expect(
    (
      await read.queryIndex(byTitle, {
        consistency: "complete",
        failOnProjectionError: true,
      })
    ).results.map((entry) => entry.key),
  ).toEqual([["A"], ["B"]]);
});
