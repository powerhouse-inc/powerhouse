// @vitest-environment happy-dom
// Hidden grader: test.sh copies it into the project and runs it with the
// project's Vitest. It renders the agent's editor with the UI harness
// (grader-kit/ui.ts), as Connect does, on a reading list with two books. It
// finds the books by the list item role and the form by the labels and the
// button name the instruction gives, so any element structure passes.
import { cleanup } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";
import { ReadingList } from "../document-models/reading-list/index.js";
import Editor from "../editors/reading-list-editor/editor.js";
import { apply } from "./grader-kit/model.js";
import { renderEditor, screen, waitFor } from "./grader-kit/ui.js";

afterEach(cleanup);

const middlemarch = {
  id: "middlemarch",
  title: "Middlemarch",
  author: "George Eliot",
};
const beloved = { id: "beloved", title: "Beloved", author: "Toni Morrison" };
const list = apply(ReadingList, [
  ReadingList.actions.addBook(middlemarch),
  ReadingList.actions.addBook(beloved),
]);

/** The text of each list item that names a book title, in document order. */
function bookItems(titles: string[]): string[] {
  return screen
    .queryAllByRole("listitem")
    .map((item) => item.textContent ?? "")
    .filter((text) => titles.some((title) => text.includes(title)));
}

function expectListed(books: { title: string; author: string }[]) {
  const items = bookItems(books.map((book) => book.title));
  expect(items).toHaveLength(books.length);
  for (const book of books) {
    const item = items.find((text) => text.includes(book.title));
    expect(item).toContain(book.author);
  }
}

describe("the reading list editor", () => {
  it("shows each book as a list item with its title and author", async () => {
    await renderEditor(Editor, list, ReadingList.reducer);
    expectListed([middlemarch, beloved]);
  });

  it("adds two independently addressable books and lists both", async () => {
    const ui = await renderEditor(Editor, list, ReadingList.reducer);
    const additions = [
      { title: "The Leopard", author: "Giuseppe Tomasi di Lampedusa" },
      { title: "Kindred", author: "Octavia Butler" },
    ];
    const expected = [middlemarch, beloved];
    for (const [index, book] of additions.entries()) {
      const title = screen.getByLabelText(/book title/i);
      const author = screen.getByLabelText(/author name/i);
      await ui.user.clear(title);
      await ui.user.type(title, book.title);
      await ui.user.clear(author);
      await ui.user.type(author, book.author);
      await ui.user.click(screen.getByRole("button", { name: /add to list/i }));

      const added = ui.dispatched.filter(
        (action) => action.type === "ADD_BOOK",
      );
      expect(added).toHaveLength(index + 1);
      const input = added.at(-1)!.input;
      expect(input).toMatchObject({ ...book, id: expect.stringMatching(/\S/) });
      const books = ui.document().state.global.books;
      const id = books.at(-1)!.id;
      expect(input).toMatchObject({ id });
      expected.push({ id, ...book });
      expect(books).toEqual(expected);
      expect(books.filter((entry) => entry.id === id)).toEqual([
        { id, ...book },
      ]);
      await waitFor(() => expectListed(expected));
    }
  });
});
