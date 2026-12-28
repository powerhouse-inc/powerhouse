import { defineDocumentModel, ph } from "document-model";

const fields = {
  receipt: ph.String({ required: true }),
  fare: ph.Float({ required: true }),
  date: ph.String({ required: true }),
  note: ph.String({ required: true }),
};
const expense = ph.object("Expense", { fields });
const model = defineDocumentModel({
  id: "project/expense-report",
  name: "Expense Report",
  description: "Trip expenses and their receipt numbers.",
  extension: ".expense-report",
  version: 1,
  author: { name: "project", website: null },
  scopes: {
    global: {
      schema: ph.object("ExpenseReportState", {
        fields: {
          expenses: ph.list(ph.ref(expense, { required: true }), {
            required: true,
          }),
        },
      }),
      initialValue: { expenses: [] },
    },
  },
});

const DuplicateReceipt = ph.error("DuplicateReceipt", {
  description: "This receipt number is already on the report.",
});
const expenses = model.module("expenses", {
  operations: ({ global }) => ({
    addExpense: global({
      input: ph.input({ fields }),
      errors: [DuplicateReceipt],
      reduce(state, input, { errors }) {
        if (state.expenses.some((item) => item.receipt === input.receipt)) {
          throw new errors.DuplicateReceipt(
            "Duplicate receipt number " + input.receipt,
          );
        }
        state.expenses.push({ ...input });
      },
    }),
  }),
});

export const expenseReportV1 = model.version({ modules: [expenses] });
