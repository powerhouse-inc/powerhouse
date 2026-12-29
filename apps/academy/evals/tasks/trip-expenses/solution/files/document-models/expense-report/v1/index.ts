import { ph } from "document-model";
import { expenseReportModel, line } from "./definition.js";

const InvalidAmount = ph.error("InvalidAmount", {
  description: "Amount must be positive.",
});
const expenses = expenseReportModel.module("expenses", {
  operations: ({ global }) => ({
    addExpense: global({
      input: ph.input({ fields: line }),
      errors: [InvalidAmount],
      reduce(state, input, { errors }) {
        if (input.amountCents <= 0)
          throw new errors.InvalidAmount("Amount must be positive.");
        state.expenses.push({ ...input });
        state.totalCents += input.amountCents;
      },
    }),
  }),
});
export const expenseReportV1 = expenseReportModel.version({
  modules: [expenses],
});
