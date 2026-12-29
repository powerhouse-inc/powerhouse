import { materialize, ph } from "document-model";
import { expenses, report } from "./definition.js";

const receipts = report.module("receipts", {
  operations: ({ global }) => ({
    attachReceipt: global({
      input: {
        expenseId: ph.OID({ required: true }),
        file: ph.AttachmentRef({ required: true }),
        fileName: ph.String({ required: true }),
        mimeType: ph.String({ required: true }),
      },
      reduce(state, { expenseId, file, fileName, mimeType }) {
        const line = state.expenses.find((item) => item.id === expenseId);
        if (line) line.receipt = { file, fileName, mimeType };
      },
    }),
  }),
});
export const ExpenseReport = materialize(
  report.version({ modules: [expenses, receipts] }),
);
