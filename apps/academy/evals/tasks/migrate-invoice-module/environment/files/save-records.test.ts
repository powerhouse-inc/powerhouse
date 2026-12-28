import { createZip } from "document-model";
import { mkdirSync, writeFileSync } from "node:fs";
import { expect, it } from "vitest";
import { Invoice } from "./document-models/invoice/index.js";
import { Payroll } from "./document-models/payroll/index.js";

it("saves the customer's records with the original models", async () => {
  mkdirSync("fixtures", { recursive: true });
  const invoice = Invoice.reducer(
    Invoice.utils.createDocument(),
    Invoice.actions.setReference({ reference: "PO-2025-04" }),
  );
  const payroll = Payroll.reducer(
    Payroll.utils.createDocument(),
    Payroll.actions.setDepartment({ department: "Plant services" }),
  );
  expect(invoice.state.global.reference).toBe("PO-2025-04");
  expect(payroll.state.global.department).toBe("Plant services");
  writeFileSync("fixtures/april.invoice.phd", await createZip(invoice));
  writeFileSync("fixtures/april.payroll.phd", await createZip(payroll));
});
