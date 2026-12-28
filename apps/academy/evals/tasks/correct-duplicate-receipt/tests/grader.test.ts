// @vitest-environment happy-dom
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { expect, it } from "vitest";
import { ExpenseReport } from "../document-models/expense-report/index.js";
import Editor from "../editors/expense-report-editor/editor.js";
import { editorSession } from "./grader-kit/client-editor.js";
import { apply } from "./grader-kit/model.js";

it("retains a rejected draft and clears it only when the corrected expense lands", async () => {
  const old = {
    receipt: "TX-471",
    fare: 9.5,
    date: "2026-02-09",
    note: "Airport",
  };
  const report = apply(ExpenseReport, [ExpenseReport.actions.addExpense(old)]);
  const retry = Promise.withResolvers<void>();
  const session = editorSession(ExpenseReport, [report], {
    beforeWrite: async () => {
      if (session.writes.length > 1) await retry.promise;
    },
  });
  const { user } = await session.mount(Editor);
  const saved = () => session.saved(report.header.id);
  const field = (name: string) => screen.getByLabelText<HTMLInputElement>(name);
  const add = () => user.click(screen.getByRole("button", { name: "Add" }));
  const note =
    "Taxi from the terminal to East Station. Waited for the last shuttle before taking a cab.";
  const draft = {
    receipt: old.receipt,
    fare: "37.82",
    date: "2026-03-12",
    note,
  };
  const values = () => ({
    receipt: field("Receipt number").value,
    fare: field("Fare").value,
    date: field("Date").value,
    note: field("Note").value,
  });

  await user.type(
    await screen.findByLabelText("Receipt number"),
    draft.receipt,
  );
  await user.type(field("Fare"), draft.fare);
  fireEvent.change(field("Date"), { target: { value: draft.date } });
  await user.type(field("Note"), draft.note);
  await add();
  await waitFor(() => expect(session.writes).toHaveLength(1));
  const warning = "Duplicate receipt number " + old.receipt;
  expect((await screen.findByRole("alert")).textContent).toContain(warning);
  expect(saved().operations.global.at(-1)?.error).toContain(warning);
  expect(saved().state.global.expenses).toEqual([old]);
  expect(values()).toEqual(draft);

  const receipt = "TX-472";
  await user.clear(field("Receipt number"));
  await user.type(field("Receipt number"), receipt);
  await add();
  await waitFor(() => expect(session.writes).toHaveLength(2));
  expect(values()).toEqual({ ...draft, receipt });
  expect(screen.getByRole("alert").textContent).toContain(warning);
  await act(() => {
    retry.resolve();
    return retry.promise;
  });
  await waitFor(() =>
    expect(values()).toEqual({ receipt: "", fare: "", date: "", note: "" }),
  );
  expect(screen.queryByText(warning, { exact: false })).toBeNull();
  expect(saved().state.global.expenses).toEqual([
    old,
    { ...draft, fare: 37.82, receipt },
  ]);
  expect(session.writes.map(({ action }) => action.type)).toEqual([
    "ADD_EXPENSE",
    "ADD_EXPENSE",
  ]);
});
