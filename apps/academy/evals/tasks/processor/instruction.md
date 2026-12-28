My Powerhouse project in `/app/project` has a Reading List document model in `document-models/reading-list`. Its `ADD_BOOK` operation adds a book with an `id`, a `title` and an `author`.

I want to know how many books each drive holds. Add a relational processor named Book Counts that runs on reading lists in Switchboard. In each drive's processor namespace, keep a table `book_counts` with exactly one row for that drive. The two columns are `drive_id`, the drive's ID, and `books`, the number of successful `ADD_BOOK` operations across its reading lists.

Start an empty drive at zero. Count each addition once, even when Switchboard delivers the same operations again. Additions to other drives must leave this drive's total alone.

When you finish, `pnpm run tsc` and `pnpm test` must pass in the project.
