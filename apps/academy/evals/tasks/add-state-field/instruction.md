My Powerhouse project in `/app/project` has a Reading List document model in `document-models/reading-list`. Each book in its `books` list has an `id`, a `title` and an `author`, and the `ADD_BOOK` operation adds a book with those three fields.

I also want to record the year a book came out. Declare `year` as an optional whole number (`Int`) on both the book and the `ADD_BOOK` input. Store the supplied year, or `year: null` when the caller omits it. A new reading list must still start with no books.

When you finish, `pnpm run tsc` and `pnpm test` must pass in the project.
