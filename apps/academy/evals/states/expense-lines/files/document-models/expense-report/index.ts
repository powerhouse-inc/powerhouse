import { materialize } from "document-model";
import { expenses, report } from "./definition.js";
export const ExpenseReport = materialize(
  report.version({ modules: [expenses] }),
);
