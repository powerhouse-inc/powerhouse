import { defineDocumentModel, ph } from "document-model";

export const line = {
  description: ph.String({ required: true }),
  amountCents: ph.Int({ required: true }),
};
const Expense = ph.object("Expense", { fields: line });
export const expenseReportModel = defineDocumentModel({
  id: "project/expense-report",
  name: "Expense Report",
  description: "One report per trip.",
  extension: ".expense-report",
  version: 1,
  author: { name: "project", website: null },
  scopes: {
    global: {
      schema: ph.object("ExpenseReportState", {
        fields: {
          expenses: ph.list(ph.ref(Expense, { required: true }), {
            required: true,
          }),
          totalCents: ph.Int({ required: true }),
        },
      }),
      initialValue: { expenses: [], totalCents: 0 },
    },
  },
});
