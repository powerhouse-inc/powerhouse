My Powerhouse project in `/app/project` has a Reading List document model in `document-models/reading-list`. Its state holds `books`, each with an `id`, a `title` and an `author`, and its `ADD_BOOK` operation adds one.

I want to add books to a list over GraphQL from Switchboard. Register a subgraph in `subgraphs/` with an `addBook` mutation. It takes the reading list's document ID as a `documentId` argument, and the book's `id`, `title` and `author`, all strings. Return `true` only when a read of that list will show the new book at the end. A write may be accepted before the book is visible.

When you finish, `pnpm run tsc` and `pnpm test` must pass in the project.
