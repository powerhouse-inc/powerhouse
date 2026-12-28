import { expect, it } from "vitest";
import { ExpenseReport } from "../../index.js";

const { actions, reducer, utils } = ExpenseReport;
const add = (amountCents: number) =>
  actions.addExpense({ description: "Taxi", amountCents });

it("adds cents exactly", () => {
  const first = reducer(utils.createDocument(), add(1305));
  const second = reducer(first, add(420));
  expect(second.state.global.totalCents).toBe(1725);
});
it.each([0, -20])("rejects %i cents", (amount) => {
  const before = reducer(utils.createDocument(), add(715));
  const after = reducer(before, add(amount));
  expect(after.operations.global.at(-1)?.error).toBeTruthy();
  expect(after.state.global).toEqual(before.state.global);
});
