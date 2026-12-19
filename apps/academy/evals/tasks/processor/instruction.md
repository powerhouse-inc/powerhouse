My Powerhouse project in `/app/project` has a Reading List document model in `document-models/reading-list`. Its `ADD_BOOK` operation adds a book with an `id`, a `title` and an `author`.

I want to know how many books each drive holds. Add a relational processor named Book Counts that runs on reading lists in Switchboard. It keeps a table `book_counts` with one row per drive and two columns: `drive_id`, the drive's id, and `books`, the number of books added with `ADD_BOOK` to the reading lists in that drive.

When you finish, `pnpm run tsc` and `pnpm test` must pass in the project.
