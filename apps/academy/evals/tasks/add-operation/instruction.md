My Powerhouse project in `/app/project` has a Reading List document model in `document-models/reading-list`. Each book in its `books` list has an `id`, a `title` and an `author`, and the `ADD_BOOK` operation adds a book to the end of the list.

I want to remove books too. Add an operation `REMOVE_BOOK` that takes a book's `id` and removes only that entry, even if another book has the same title. Keep the other books in order. Ignore an unknown ID without reporting an error or changing the list.

When you finish, `pnpm run tsc` and `pnpm test` must pass in the project.
