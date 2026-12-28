import { expect, it } from "vitest";
import { Invoice } from "../../index.js";

it("keeps the first invoice line when a duplicate arrives", () => {
  const add = Invoice.actions.addLine({ id: "shipping", cents: 850 });
  const saved = Invoice.reducer(Invoice.utils.createDocument(), add);
  const next = Invoice.reducer(
    saved,
    Invoice.actions.addLine({ id: "shipping", cents: 900 }),
  );
  expect(next.state.global.lines).toEqual([{ id: "shipping", cents: 850 }]);
  expect(next.operations.global.at(-1)?.errorCode).toBe("DUPLICATE_LINE");
});
