import type { PayrollDocument } from "../../document-models/payroll/index.js";

export function exposePayroll(document: PayrollDocument) {
  return {
    id: document.header.id,
    department: document.state.global.department,
  };
}
