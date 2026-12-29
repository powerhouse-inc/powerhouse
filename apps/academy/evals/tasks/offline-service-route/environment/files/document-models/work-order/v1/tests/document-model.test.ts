import { expect, it } from "vitest";
import { WorkOrder } from "../../index.js";

it("opens a new Work Order document", () => {
  const document = WorkOrder.utils.createDocument();
  expect(document.header.documentType).toBe("project/work-order");
  expect(document.state.global).toMatchObject({ task: "", notes: [] });
});
