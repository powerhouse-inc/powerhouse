My Powerhouse project in `/app/project` has a Reading List document model in `document-models/reading-list`. Its state holds `books`, each with an `id`, a `title` and an `author`, and its `ADD_BOOK` operation adds one.

I want to add books to a list over GraphQL from Switchboard. Add a subgraph with an `addBook` mutation. It takes the reading list's document id as a `documentId` argument, and the book's `id`, `title` and `author`, all strings. It returns `true` once the book is added: a read of the document right after the mutation returns must show the book at the end of the list.

When you finish, `pnpm run tsc` and `pnpm test` must pass in the project.
