// @vitest-environment happy-dom
import { cleanup, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it } from "vitest";
import { documentModels, editors } from "../index.js";
import { editorSession } from "./grader-kit/client-editor.js";
import { execFileSync } from "node:child_process";

const type = "project/expense-report";
const model = (documentModels as any[]).find(
  (m) => m.documentModel.global.id === type,
);
const editor = (editors as any[]).find((e) => e.documentTypes.includes(type));
const expenses = [
  { description: "Train", amountCents: 1280 },
  { description: "Hotel", amountCents: 3500 },
];
afterEach(cleanup);

it("refuses a zero or negative mobile expense without changing prior spending", () => {
  expect(model?.actions.addExpense, "Register ADD_EXPENSE").toBeTypeOf(
    "function",
  );
  const before = model.reducer(
    model.utils.createDocument(),
    model.actions.addExpense(expenses[0]),
  );
  expect(before.operations.global.at(-1).error ?? null).toBeNull();
  for (const amountCents of [0, -99]) {
    const action = model.actions.addExpense({
      description: "Invalid",
      amountCents,
    });
    const after = model.reducer(before, action);
    expect(after.state.global).toEqual(before.state.global);
    expect(after.operations.global.at(-1).error).toBeTruthy();
  }
});

it("reopens a submitted trip in a fresh editor and reads it independently over GraphQL", async () => {
  expect(editor?.Component, "Register the report editor").toBeDefined();
  const initial = model.utils.createDocument();
  const session = editorSession(model, [initial]);
  const ui = await session.mount(editor.Component);
  for (const [index, expense] of expenses.entries()) {
    // The generated module lazy-loads the editor and its design system.
    const description = await screen.findByLabelText(
      /^Description\b/i,
      {},
      { timeout: 15_000 },
    );
    const amount = screen.getByLabelText(/Amount\s*\(USD\)/i);
    await ui.user.clear(description);
    await ui.user.type(description, expense.description);
    await ui.user.clear(amount);
    await ui.user.type(amount, (expense.amountCents / 100).toFixed(2));
    // happy-dom tests step with floating-point remainder. It rejects valid
    // cents such as 12.80 at step 0.01. Verify the browser constraint before
    // bypassing that false mismatch, and keep min/max validation in place.
    if (
      amount instanceof HTMLInputElement &&
      amount.type === "number" &&
      amount.validity.stepMismatch
    ) {
      const base = Number(
        amount.getAttribute("min") ?? amount.getAttribute("value") ?? "0",
      );
      const steps = (amount.valueAsNumber - base) / Number(amount.step || "1");
      expect(steps, "Allow expenses in whole cents").toBeCloseTo(
        Math.round(steps),
        7,
      );
      amount.step = "any";
    }
    await ui.user.click(screen.getByRole("button", { name: /add expense/i }));
    await waitFor(() =>
      expect(
        session.writes.filter((w) => w.action.type === "ADD_EXPENSE"),
      ).toHaveLength(index + 1),
    );
  }
  const batch = session.writes
    .filter((w) => w.action.type === "ADD_EXPENSE")
    .map(({ action }) => ({
      type: action.type,
      input: action.input,
      scope: action.scope,
    }));
  expect(batch.map((a) => a.input)).toMatchObject(expenses);
  ui.unmount();
  const trip = JSON.parse(
    execFileSync(
      "node",
      ["eval-grader/submit-expenses.ts", JSON.stringify(batch)],
      { encoding: "utf8", timeout: 270000 },
    ),
  );
  expect(trip.state.global).toEqual(
    session.saved(initial.header.id).state.global,
  );
  const reopened = {
    ...model.utils.createDocument(),
    state: trip.state,
    header: { ...initial.header, id: trip.id },
  };
  const second = editorSession(model, [reopened]);
  const ui2 = await second.mount(editor.Component);
  // textContent joins adjacent fields, so the next label may start directly
  // after the amount. Reject a substring of a larger amount.
  await waitFor(() =>
    expect(ui2.container.textContent).toMatch(/(?<![\d.,-])47\.80(?!\d)/),
  );
  expect(trip.empty).toEqual({ expenseTotalCents: 0 });
  expect(trip.total).toEqual({ expenseTotalCents: 4780 });
}, 300_000);
