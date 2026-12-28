My Powerhouse project in `/app/project` has a Reading List document model in `document-models/reading-list`. Its state holds `books`, each with an `id`, a `title` and an `author`, and its `ADD_BOOK` operation adds one. `editors/reading-list-editor` is the editor that `ph generate` made for it, and so far it only shows the document's raw state.

When I open a reading list in Connect, I want to see its books as a list, one list item per book with the book's title and author. Under the list, add a form with a text field labelled `Book title`, a text field labelled `Author name`, and an `Add to list` button.

Each click should dispatch one `ADD_BOOK` with the title and author I typed and show the new book in the list. Give each book a unique ID so I can add several books in a row and refer to each one separately.

When you finish, `pnpm run tsc` and `pnpm test` must pass in the project.
