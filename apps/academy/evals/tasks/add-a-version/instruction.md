My Powerhouse project in `/app/project` has a Reading List document model in `document-models/reading-list`. Each book in its `books` list has an `id`, a `title` and an `author`, and the `ADD_BOOK` operation adds a book with those three fields.

People already keep reading lists made with this model, so I can't change it in place. Add version 2 of the model and keep version 1 as it is:

- In version 2, every book has a `year`, a whole number that is required. `ADD_BOOK` requires a `year` and stores it on the book.
- An existing version 1 list must upgrade to version 2. Each book it already holds gets `year: 0`.
- New reading lists start at version 2, with no books.

When you finish, `pnpm run tsc` and `pnpm test` must pass in the project.
