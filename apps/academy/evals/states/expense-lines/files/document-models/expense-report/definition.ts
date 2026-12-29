import { defineDocumentModel, ph } from "document-model";

export const lineFields = {
  id: ph.OID({ required: true }),
  description: ph.String({ required: true }),
  cents: ph.Int({ required: true }),
};
const Receipt = ph.object("ExpenseReceipt", {
  fields: {
    file: ph.AttachmentRef({ required: true }),
    fileName: ph.String({ required: true }),
    mimeType: ph.String({ required: true }),
  },
});
const Line = ph.object("ExpenseLine", {
  fields: { ...lineFields, receipt: ph.ref(Receipt) },
});
export const report = defineDocumentModel({
  id: "project/expense-report",
  name: "Expense Report",
  version: 1,
  description: "An employee's travel expenses.",
  extension: ".expense-report",
  author: { name: "Travel", website: null },
  scopes: {
    global: {
      schema: ph.object("ExpenseReportState", {
        fields: {
          expenses: ph.list(ph.ref(Line, { required: true }), {
            required: true,
          }),
        },
      }),
      initialValue: { expenses: [] },
    },
  },
});
export const expenses = report.module("expenses", {
  operations: ({ global }) => ({
    addExpense: global({
      input: lineFields,
      reduce(state, input) {
        state.expenses.push({ ...input, receipt: null });
      },
    }),
  }),
});
