My Powerhouse project in `/app/project` has a Reading List document model in `document-models/reading-list`. Each book in its `books` list has an `id`, a `title` and an `author`, and the `ADD_BOOK` operation adds a book with those three fields.

Right now `ADD_BOOK` accepts a book whose title is an empty string. Make it refuse one with an operation error named `EmptyTitle`, with the code `EMPTY_TITLE`. A refused `ADD_BOOK` must leave the books as they were.

When you finish, `pnpm run tsc` and `pnpm test` must pass in the project.
