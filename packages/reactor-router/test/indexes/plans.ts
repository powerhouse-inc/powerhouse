import {
  bindPackageIndex,
  defineDocumentModel,
  defineIndex,
  materialize,
  ph,
} from "document-model";

const text = ph.String({ required: true });
const integer = ph.Int({ required: true });
const float = ph.Float({ required: true });
const fields = {
  label: text,
  tag: text,
  link: text,
  currency: text,
  amount: integer,
  x: float,
  y: float,
};
const invoice = defineDocumentModel({
  name: "Invoice",
  id: "router/invoice",
  description: "",
  author: { name: "Powerhouse" },
  version: 1,
  extension: "invoice",
  scopes: {
    global: {
      schema: ph.object("InvoiceState", { fields }),
      initialValue: {
        label: "",
        tag: "",
        link: "",
        currency: "USD",
        amount: 0,
        x: 1,
        y: 1,
      },
    },
  },
});
const operations = invoice.module("invoice", {
  operations: ({ global }) => ({
    update: global({
      input: fields,
      reduce(state, input) {
        Object.assign(state, input);
      },
    }),
  }),
});
export const Invoice = materialize(
  invoice.version({
    modules: [operations],
    indexes: ({ doc, index }) => ({
      byLabel: index(doc.state.global.label).include({
        amount: doc.state.global.amount,
      }),
      byTag: index([doc.state.global.amount, doc.state.global.label]).order([
        "desc",
        "asc",
      ]),
      privateLabel: index(doc.state.global.label).access({
        audience: "finance",
      }),
      byDrive: index(doc.state.global.label).access({
        scope: "drive",
        require: "read",
      }),
    }),
  }),
);
export const { byLabel, byTag, privateLabel, byDrive } = Invoice.indexes;
const packageName = "@test/route";
export const revenue = bindPackageIndex(
  packageName,
  defineIndex({
    name: "revenue",
    sources: { i: Invoice },
    query: ({ db }) =>
      db
        .selectFrom("i")
        .select("i.currency")
        .select((eb) => [
          eb.fn.sum("i.amount").as("total"),
          eb.fn.count("i.tag").distinct().as("tags"),
        ])
        .groupBy("i.currency")
        .having((eb) => eb(eb.fn.sum("i.amount"), ">=", 100)),
    key: ["currency"],
    measures: { total: { unit: "currency" } },
  }),
);
export const totals = bindPackageIndex(
  packageName,
  defineIndex({
    name: "totals",
    sources: { i: Invoice },
    query: ({ db }) =>
      db
        .selectFrom("i")
        .select((eb) => [
          eb.fn.countAll().as("rows"),
          eb.fn.sum("i.amount").as("total"),
          eb.fn.count("i.tag").distinct().as("tags"),
        ]),
    key: [],
    measures: { total: { encoding: "int32" } },
  }),
);
export const joined = bindPackageIndex(
  packageName,
  defineIndex({
    name: "joined",
    sources: { l: Invoice, r: Invoice },
    query: ({ db }) =>
      db.selectFrom("l").innerJoin("r", "r.tag", "l.link").select("l.label"),
    key: ["label"],
  }),
);
export const fallback = bindPackageIndex(
  packageName,
  defineIndex({
    name: "fallback",
    sources: { l: Invoice, r: Invoice },
    query: ({ db }) =>
      db
        .selectFrom("l")
        .leftJoin("r", "r.tag", "l.link")
        .select(["l.label", "r.tag"]),
    key: ["label"],
  }),
);
export const arms = bindPackageIndex(
  packageName,
  defineIndex({
    name: "arms",
    sources: { l: Invoice, r: Invoice },
    query: ({ db }) =>
      db
        .selectFrom("l")
        .select((eb) => eb.fn.countAll().as("count"))
        .unionAll(
          db.selectFrom("r").select((eb) => eb.fn.countAll().as("count")),
        ),
    key: [],
  }),
);
export const search = bindPackageIndex(
  packageName,
  defineIndex({
    name: "search",
    kind: "text",
    sources: { i: Invoice },
    query: ({ db }) => db.selectFrom("i").select(["i.label", "i.tag"]),
    fields: ["label", "tag"],
    analyzer: "english-v1",
  }),
);
export const vectors = bindPackageIndex(
  "@test/route",
  defineIndex({
    name: "vectors",
    kind: "vector",
    sources: { i: Invoice },
    query: ({ db }) => db.selectFrom("i").select(["i.x", "i.y"]),
    fields: ["x", "y"],
    model: "tiny",
    dimensions: 2,
    normalization: "l2",
    metric: "cosine",
    revision: "v1",
  }),
);
export const reports = {
  revenue,
  totals,
  joined,
  fallback,
  arms,
  search,
  vectors,
};
export const indexPackage = { packageName, indexes: reports };
export const owners = ["east", "west"];
export const plans = [
  byLabel,
  byTag,
  privateLabel,
  byDrive,
  ...Object.values(reports),
].map((handle) => ({
  handle,
  owners,
  publication: "billing-v1",
}));
export function invoiceValues(
  label: string,
  amount = 0,
  tag = label,
  link = "none",
) {
  return { label, amount, tag, link, currency: "USD", x: 1, y: 1 };
}
