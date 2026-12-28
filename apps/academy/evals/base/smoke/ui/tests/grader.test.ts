// @vitest-environment happy-dom
// Smoke grader of the UI harness (grader-kit/ui.ts): renders the editor with a
// list of two books, checks that both show, then adds a third through the form.
import { cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ReadingList } from "../document-models/reading-list/index.js";
import Editor from "../editors/reading-list-editor/editor.js";
import { apply } from "./grader-kit/model.js";
import { renderEditor, screen } from "./grader-kit/ui.js";

afterEach(cleanup);

const list = apply(ReadingList, [
  ReadingList.actions.addBook({
    id: "dune",
    title: "Dune",
    author: "Frank Herbert",
  }),
  ReadingList.actions.addBook({
    id: "emma",
    title: "Emma",
    author: "Jane Austen",
  }),
]);

describe("the reading list editor", () => {
  it("lists each book's title and author", async () => {
    await renderEditor(Editor, list, ReadingList.reducer);
    for (const text of ["Dune", "Frank Herbert", "Emma", "Jane Austen"])
      expect(screen.getByText(new RegExp(text))).toBeTruthy();
  });

  it("adds the typed book from the form", async () => {
    const ui = await renderEditor(Editor, list, ReadingList.reducer);
    await ui.user.type(screen.getByLabelText("Title"), "Ulysses");
    await ui.user.type(screen.getByLabelText("Author"), "James Joyce");
    await ui.user.click(screen.getByRole("button", { name: "Add book" }));

    expect(ui.dispatched.map((action) => action.type)).toEqual(["ADD_BOOK"]);
    expect(ui.dispatched[0]!.input).toMatchObject({
      title: "Ulysses",
      author: "James Joyce",
    });
    const books = ui.document().state.global.books;
    expect(books.map(({ title, author }) => ({ title, author }))).toEqual([
      { title: "Dune", author: "Frank Herbert" },
      { title: "Emma", author: "Jane Austen" },
      { title: "Ulysses", author: "James Joyce" },
    ]);
    expect(await screen.findByText(/James Joyce/)).toBeTruthy();
  });
});
