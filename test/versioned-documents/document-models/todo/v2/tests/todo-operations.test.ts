import { describe, expect, it } from "vitest";
import { TodoV2 } from "../../index.js";

const { actions, reducer, utils } = TodoV2;

describe("Todo v2 operations", () => {
  it("keeps the version 1 operations", () => {
    let document = utils.createDocument();
    document = reducer(
      document,
      actions.addTodo({ id: "a", title: "Buy milk", completed: false }),
    );
    document = reducer(
      document,
      actions.addTodo({ id: "b", title: "Walk the dog", completed: false }),
    );
    document = reducer(
      document,
      actions.updateTodo({ id: "a", title: "Buy oat milk", completed: true }),
    );
    document = reducer(document, actions.removeTodo({ id: "b" }));
    expect(document.state.global.todos).toStrictEqual([
      { id: "a", title: "Buy oat milk", completed: true },
    ]);
    expect(utils.isDocumentOfType(document)).toBe(true);
  });

  it("edits the title", () => {
    const document = reducer(
      utils.createDocument(),
      actions.editTitle({ title: "Groceries" }),
    );
    expect(document.state.global.title).toBe("Groceries");
  });

  it("clears the title to null when it is empty or left out", () => {
    let document = reducer(
      utils.createDocument(),
      actions.editTitle({ title: "" }),
    );
    expect(document.state.global.title).toBeNull();
    document = reducer(
      reducer(document, actions.editTitle({ title: "Groceries" })),
      actions.editTitle({}),
    );
    expect(document.state.global.title).toBeNull();
  });

  it("refuses an input without a required field", () => {
    expect(() =>
      actions.addTodo({ id: "a", title: "Refused" } as Parameters<
        typeof actions.addTodo
      >[0]),
    ).toThrow();
    expect(() =>
      actions.editTitle({ title: 1 as unknown as string }),
    ).toThrow();
  });
});
