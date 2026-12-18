My Powerhouse project in `/app/project` has a Reading List document model in `document-models/reading-list`. Each book in its `books` list has an `id`, a `title` and an `author`, and the `ADD_BOOK` operation adds a book to the end of the list.

I want to remove books too. Add an operation `REMOVE_BOOK` that takes a book's `id` and removes that book from `books`. The other books must stay in the order they were in.

When you finish, `pnpm run tsc` and `pnpm test` must pass in the project.
