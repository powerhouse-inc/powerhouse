import { expect, it, vi } from "vitest";
import { ExpenseReport } from "../document-models/expense-report/index.js";
import { withFinance } from "./grader-kit/receipts.js";

it("separates an in-flight upload from a complete receipt and protects both", async () => {
  await withFinance(
    async ({ report, reserve, user, other, write, origin, auth }) => {
      const id = await report("Cleveland");
      const hotel = await reserve("Conference hotel - room 15.pdf");
      const taxi = await reserve("Taxi.pdf");
      await (
        await write.execute(id, "main", [
          ExpenseReport.actions.attachReceipt({
            expenseId: "hotel",
            ...hotel.receipt,
          }),
          ExpenseReport.actions.attachReceipt({
            expenseId: "taxi",
            ...taxi.receipt,
          }),
        ])
      ).readable;
      await hotel.finish();
      async function panel(token: string, expenseId: string) {
        const response = await fetch(origin + "/graphql", {
          method: "POST",
          headers: { ...auth(token), "content-type": "application/json" },
          body: JSON.stringify({
            query: `query { receiptStatus(reportId: "${id}", expenseId: "${expenseId}") { status sizeBytes } }`,
          }),
        });
        expect(response.ok).toBe(true);
        return response.json();
      }
      const hidden = async () => {
        const result = await panel(other.token, "taxi");
        expect(result.data?.receiptStatus ?? null).toBeNull();
        expect(JSON.stringify(result)).not.toMatch(
          /READY|PENDING|Taxi\.pdf|attachment:\/\//,
        );
        expect(JSON.stringify(result)).not.toContain(
          '"sizeBytes":' + taxi.bytes.length,
        );
      };
      const ready = (bytes: number) => ({ status: "READY", sizeBytes: bytes });
      const check = async (line: string, value: unknown) => {
        const result = await panel(user.token, line);
        expect(result.errors).toBeUndefined();
        expect(result.data.receiptStatus).toEqual(value);
      };
      const wait = { timeout: 10000, interval: 150 };
      await vi.waitFor(() => check("hotel", ready(hotel.bytes.length)), wait);
      await vi.waitFor(
        () => check("taxi", { status: "PENDING", sizeBytes: null }),
        wait,
      );
      await hidden();
      await taxi.finish();
      await vi.waitFor(() => check("taxi", ready(taxi.bytes.length)), wait);
      await check("hotel", ready(hotel.bytes.length));
      await hidden();
    },
  );
}, 140_000);
