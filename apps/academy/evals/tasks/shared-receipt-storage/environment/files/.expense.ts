import { defineDocumentModel, ph } from "document-model";

const expense = defineDocumentModel({
  id: "expenses/report",
  name: "Expense Report",
  description: "Receipts submitted for review.",
  extension: ".expense",
  version: 1,
  author: { name: "Finance", website: null },
  scopes: {
    global: {
      schema: ph.object("ExpenseReportState", {
        fields: {
          receipts: ph.list(ph.AttachmentRef({ required: true }), {
            required: true,
          }),
        },
      }),
      initialValue: { receipts: [] },
    },
  },
});

const receipts = expense.module("receipts", {
  operations: ({ global }) => ({
    attachReceipt: global({
      input: ph.input({
        fields: { file: ph.AttachmentRef({ required: true }) },
      }),
      reduce(state, { file }) {
        state.receipts.push(file);
      },
    }),
  }),
});

export const expenseReportV1 = expense.version({ modules: [receipts] });
