import { defineDocumentModel, ph } from "document-model";

const fields = {
  file: ph.AttachmentRef({ required: true }),
  fileName: ph.String({ required: true }),
  mimeType: ph.String({ required: true }),
};
const receipt = ph.object("Receipt", { fields });
const line = ph.object("Expense", {
  fields: {
    id: ph.OID({ required: true }),
    label: ph.String({ required: true }),
    receipt: ph.ref(receipt),
  },
});
const model = defineDocumentModel({
  id: "project/expense-report",
  name: "Expense Report",
  description: "A trip report with one receipt per expense.",
  extension: ".expense-report",
  version: 1,
  author: { name: "project", website: null },
  scopes: {
    global: {
      schema: ph.object("ExpenseReportState", {
        fields: {
          expenses: ph.list(ph.ref(line, { required: true }), {
            required: true,
          }),
        },
      }),
      initialValue: { expenses: [] },
    },
  },
});

const expenses = model.module("expenses", {
  operations: ({ global }) => ({
    addExpense: global({
      input: { id: line.fields.id, label: line.fields.label },
      reduce(state, input) {
        state.expenses.push({ ...input, receipt: null });
      },
    }),
    attachReceipt: global({
      input: { expenseId: line.fields.id, ...fields },
      reduce(state, { expenseId, ...photo }) {
        const expense = state.expenses.find((entry) => entry.id === expenseId);
        if (expense) expense.receipt = photo;
      },
    }),
  }),
});

export const expenseReportV1 = model.version({ modules: [expenses] });
