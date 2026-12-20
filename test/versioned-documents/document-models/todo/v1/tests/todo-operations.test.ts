import { describe, expect, it } from "vitest";
import { TodoV1 } from "../../index.js";

const { actions, reducer, utils } = TodoV1;

describe("Todo v1 operations", () => {
  it("adds, updates and removes todos", () => {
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
    expect(document.operations.global.map(({ action }) => action.type)).toEqual(
      ["ADD_TODO", "ADD_TODO", "UPDATE_TODO", "REMOVE_TODO"],
    );
    expect(utils.isDocumentOfType(document)).toBe(true);
  });

  it("keeps a field an update leaves out or sets to null", () => {
    let document = reducer(
      utils.createDocument(),
      actions.addTodo({ id: "a", title: "Buy milk", completed: false }),
    );
    document = reducer(
      document,
      actions.updateTodo({ id: "a", title: null, completed: true }),
    );
    expect(document.state.global.todos).toStrictEqual([
      { id: "a", title: "Buy milk", completed: true },
    ]);
  });

  it("ignores an update or removal of a missing todo", () => {
    let document = utils.createDocument();
    document = reducer(document, actions.updateTodo({ id: "x", title: "y" }));
    document = reducer(document, actions.removeTodo({ id: "x" }));
    expect(document.state.global.todos).toStrictEqual([]);
    expect(document.operations.global.map(({ error }) => error)).toEqual([
      undefined,
      undefined,
    ]);
  });

  it("has no title operation", () => {
    expect(actions).not.toHaveProperty("editTitle");
  });

  it("refuses an input the declaration does not allow", () => {
    expect(() =>
      actions.addTodo({
        id: "a",
        title: "Refused",
        completed: "yes" as unknown as boolean,
      }),
    ).toThrow();
  });

  it("refuses an input without a required field", () => {
    expect(() =>
      actions.addTodo({ id: "a", title: "Refused" } as Parameters<
        typeof actions.addTodo
      >[0]),
    ).toThrow();
    expect(() =>
      actions.updateTodo({ title: "Refused" } as Parameters<
        typeof actions.updateTodo
      >[0]),
    ).toThrow();
  });
});
