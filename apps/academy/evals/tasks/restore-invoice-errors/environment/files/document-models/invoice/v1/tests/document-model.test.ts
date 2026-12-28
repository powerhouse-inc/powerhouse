import { expect, it } from "vitest";
import {
  canSkipDuplicate,
  invoiceErrors,
} from "../../../../scripts/importer.js";

it("only skips duplicate lines during import", () => {
  expect(canSkipDuplicate(invoiceErrors.addLine)).toBe(true);
  expect(canSkipDuplicate(invoiceErrors.removeLine)).toBe(false);
});
