My Powerhouse project in `/app/project` has a Reading List document model in `document-models/reading-list`. Each book in its `books` list has an `id`, a `title` and an `author`, and the `ADD_BOOK` operation adds a book with those three fields.

I also want to record the year a book came out. Give each book an optional `year`, a whole number. `ADD_BOOK` should take a `year` and store it on the book, and still work without one: a book added without a year gets `year: null`. A new reading list must still start with no books.

When you finish, `pnpm run tsc` and `pnpm test` must pass in the project.
