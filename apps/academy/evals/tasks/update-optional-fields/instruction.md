My Powerhouse project in `/app/project` has a Reading List document model in `document-models/reading-list`. Each book in its `books` list has an `id`, a `title` and an `author`, and the `ADD_BOOK` operation adds a book with those three fields.

I want to fix mistakes in books I've added. Add an operation `UPDATE_BOOK` that takes a book's `id` and an optional `title` and `author`, and changes the fields it's given on that book. A field that I leave out, or send as `null`, keeps its current value.

When you finish, `pnpm run tsc` and `pnpm test` must pass in the project.
