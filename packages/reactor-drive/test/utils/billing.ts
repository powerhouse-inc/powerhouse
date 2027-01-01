import {
  type IndexAccess,
  defineDocumentModel,
  defineIndex,
  from,
  materialize,
  ph,
} from "document-model";
const common = {
  author: { name: "Accounts" },
  description: "",
  extension: "billing",
  version: 1,
} as const;
const name = ph.String({ required: true });
const customer = defineDocumentModel({
  ...common,
  name: "Customer",
  id: "accounts/customer",
  scopes: {
    global: {
      schema: ph.object("CustomerState", { fields: { name } }),
      initialValue: { name: "City Books" },
    },
  },
});
const names = customer.module("names", {
  operations: ({ global }) => ({
    rename: global({
      input: { name },
      reduce(state, input) {
        state.name = input.name;
      },
    }),
  }),
});
export const CustomerV1 = materialize(customer.version({ modules: [names] }));
const fields = {
  customerId: ph.String({ required: true }),
  currency: ph.String({ required: true }),
  totalMinor: ph.Int({ required: true }),
  status: ph.ref(ph.enum("InvoiceStatus", { values: ["OPEN", "PAID"] }), {
    required: true,
  }),
};
const invoice = defineDocumentModel({
  ...common,
  name: "Invoice",
  id: "accounts/invoice",
  scopes: {
    global: {
      schema: ph.object("InvoiceState", { fields }),
      initialValue: {
        customerId: "unassigned",
        currency: "USD",
        status: "OPEN",
        totalMinor: 0,
      },
    },
  },
});
const payments = invoice.module("payments", {
  operations: ({ global }) => ({
    issue: global({
      input: fields,
      reduce(state, input) {
        Object.assign(state, input);
      },
    }),
  }),
});
export const InvoiceV1 = materialize(invoice.version({ modules: [payments] }));

function report<const A extends IndexAccess>(
  name: string,
  access: A,
  execution: "query" | "materialized" = "query",
) {
  return defineIndex({
    name,
    execution,
    sources: {
      invoice: InvoiceV1,
      customer: from(CustomerV1, ({ doc }) => ({
        displayName: doc.state.global.name,
      })),
    },
    access,
    query: ({ db }) =>
      db
        .selectFrom("invoice")
        .innerJoin("customer", "customer.$id", "invoice.customerId")
        .select([
          "invoice.customerId",
          "invoice.currency",
          "customer.displayName",
        ])
        .select((eb) => [
          eb.fn.sum("invoice.totalMinor").as("totalMinor"),
          eb.fn.countAll().as("invoices"),
          eb.fn.avg("invoice.totalMinor").as("averageMinor"),
        ])
        .where("invoice.status", "=", "OPEN")
        .groupBy([
          "invoice.customerId",
          "invoice.currency",
          "customer.displayName",
        ]),
    key: ["customerId", "currency", "displayName"],
    measures: {
      totalMinor: { unit: "currency" },
      averageMinor: { unit: "currency", scale: 2, rounding: "halfEven" },
    },
  });
}
const scope = { scope: "drive", require: "read" } as const;
const descendants = { ...scope, traversal: "descendants" } as const;
export const revenue = report("revenue", descendants);
export const storedRevenue = report(
  "storedRevenue",
  descendants,
  "materialized",
);
export const directRevenue = report("directRevenue", scope);
export const crossRevenue = report("crossRevenue", {
  ...descendants,
  sources: {
    customer: { drive: "customerDriveId", folder: "customerFolderId" },
  },
});
