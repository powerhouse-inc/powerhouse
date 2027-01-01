import {
  defineDocumentModel,
  materialize,
  ph,
  type IndexHandle,
  type IndexSourceDocument,
} from "@powerhousedao/shared/definition";
import {
  defineIndex,
  from,
  projectIndexSource,
} from "@powerhousedao/shared/definition/compiler/indexes/relations/index";

const text = ph.String({ required: true });
const integer = ph.Int({ required: true });
const date = ph.Date({ required: true });
const float = ph.Float({ required: true });
const author = { name: "Powerhouse" };
const metadata = {
  version: 1,
  author,
  description: "",
  extension: "test",
} as const;
const invoiceModel = defineDocumentModel({
  ...metadata,
  id: "test/invoice",
  name: "Invoice",
  scopes: {
    global: {
      schema: ph.object("InvoiceState", {
        fields: {
          id: text,
          customerId: text,
          currency: text,
          status: text,
          dueDate: date,
          totalMinor: integer,
          qty: ph.Int(),
          total: integer,
          ratio: float,
          active: ph.Boolean({ required: true }),
        },
      }),
      initialValue: {
        id: "",
        customerId: "",
        currency: "USD",
        status: "OPEN",
        dueDate: "2024-01-10T00:00:00Z",
        totalMinor: 0,
        qty: null,
        total: 0,
        ratio: 0,
        active: false,
      },
    },
  },
});
export const Invoice = materialize(invoiceModel.version({ modules: [] }));
const customerModel = defineDocumentModel({
  ...metadata,
  id: "test/customer",
  name: "Customer",
  scopes: {
    global: {
      schema: ph.object("CustomerState", {
        fields: { id: text, name: text, country: text },
      }),
      initialValue: { id: "", name: "", country: "DE" },
    },
  },
});
export const Customer = materialize(customerModel.version({ modules: [] }));
const lineModel = defineDocumentModel({
  ...metadata,
  id: "test/line",
  name: "Line",
  scopes: {
    global: {
      schema: ph.object("LineState", {
        fields: {
          invoiceId: text,
          currency: text,
          amountMinor: integer,
          active: ph.Boolean({ required: true }),
        },
      }),
      initialValue: {
        invoiceId: "",
        currency: "USD",
        amountMinor: 0,
        active: false,
      },
    },
  },
});
export const Line = materialize(lineModel.version({ modules: [] }));
const noteModel = defineDocumentModel({
  ...metadata,
  id: "test/note",
  name: "Note",
  scopes: {
    global: {
      schema: ph.object("NoteState", {
        fields: { title: text, body: text, x: float, y: float },
      }),
      initialValue: { title: "", body: "", x: 0, y: 0 },
    },
  },
});
export const Note = materialize(noteModel.version({ modules: [] }));

export function doc(
  id: string,
  global: unknown,
  version = 1,
): IndexSourceDocument {
  return {
    header: { id, branch: "main", name: id },
    state: { document: { version }, global },
  };
}
export function invoice(id: string, totalMinor: number, extra: object = {}) {
  return doc(id, {
    id: "business-id",
    customerId: "c",
    currency: "USD",
    status: "OPEN",
    dueDate: "2024-01-10T00:00:00Z",
    totalMinor,
    total: totalMinor,
    qty: null,
    ratio: totalMinor,
    active: true,
    ...extra,
  });
}
export function customer(id: string, name: string, country = "DE") {
  return doc(id, { id: "coincidence", name, country });
}
export function line(
  id: string,
  amountMinor: number,
  active: boolean,
  invoiceId = "i",
) {
  return doc(id, { invoiceId, amountMinor, currency: "USD", active });
}

export async function rows(
  handle: IndexHandle,
  documents: Record<string, readonly IndexSourceDocument[]>,
) {
  return Object.fromEntries(
    await Promise.all(
      Object.entries(documents).map(async ([alias, sources]) => {
        const projected = await Promise.all(
          sources.map((source) => projectIndexSource(handle, alias, source)),
        );
        return [alias, projected.flat()] as const;
      }),
    ),
  );
}

export const revenue = defineIndex({
  name: "revenue",
  sources: {
    invoice: Invoice,
    customer: from(Customer, ({ doc }) => ({
      displayName: doc.state.global.name,
    })),
  },
  access: { scope: "drive", require: "read", traversal: "descendants" },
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
