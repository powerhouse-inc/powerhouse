import { defineDocumentModel, materialize, ph } from "document-model";

const text = ph.String({ required: true });
const score = ph.Int({ required: true });
const RiskLevel = ph.enum("RiskLevel", { values: ["HIGHER", { name: "LOW" }] });
const Item = ph.object("InvoiceItem", {
  fields: { id: text, title: text, quantity: score },
});
const invoiceModel = defineDocumentModel({
  id: "billing/invoice",
  name: "Invoice",
  description: "",
  extension: "invoice",
  version: 1,
  author: { name: "Powerhouse" },
  scopes: {
    global: {
      schema: ph.object("InvoiceState", {
        fields: {
          riskScore: score,
          items: ph.list(ph.ref(Item, { required: true }), { required: true }),
          note: ph.String(),
        },
      }),
      initialValue: { riskScore: 0, items: [], note: null },
    },
    local: {
      schema: ph.object("InvoiceLocalState", {
        fields: { favorite: ph.Boolean({ required: true }) },
      }),
      initialValue: { favorite: false },
    },
  },
});

const invoiceV1 = invoiceModel.version({
  modules: [],
  indexes: ({ doc, index }) => ({
    byScore: index(doc.state.global.riskScore),
    byRiskLevel: index.compute({
      key: [RiskLevel],
      inputs: { score: doc.state.global.riskScore },
      revision: 1,
      select: ({ score }) => [score > 80 ? "HIGHER" : "LOW"],
    }),
    byReview: index
      .compute({
        key: [ph.ref(RiskLevel, { required: true })],
        reads: ["header", "state.global"],
        revision: 1,
        select: (doc) => {
          const flagged = doc.header.name.startsWith("Review ");
          return [
            flagged || doc.state.global.riskScore > 80 ? "HIGHER" : "LOW",
          ];
        },
      })
      .order([{ enumOrder: ["LOW", "HIGHER"] }]),
    byItem: index.computeMany({
      key: [text],
      id: text,
      include: { quantity: score, fields: text },
      inputs: { items: doc.state.global.items },
      revision: 3,
      select: ({ items }) =>
        items
          .filter((item) => item.quantity > 0)
          .map((item) => ({
            id: item.id,
            key: [item.title] as const,
            value: {
              quantity: item.quantity,
              fields: Object.keys(item).join(","),
            },
          })),
    }),
    byNote: index
      .compute({
        key: [ph.String()],
        inputs: { note: doc.state.global.note },
        revision: 1,
        select: ({ note }) => [note],
      })
      .order([{ nulls: "first" }]),
    byFavorite: index.compute({
      key: [score],
      reads: ["state.local", "state.global"],
      revision: 1,
      select: ({ state }) => {
        if (!state.local.favorite) return null;
        return [state.global.riskScore];
      },
    }),
  }),
});

export const Invoice = materialize(invoiceV1);
