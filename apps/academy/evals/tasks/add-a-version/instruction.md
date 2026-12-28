My Powerhouse project in `/app/project` has a Reading List document model in `document-models/reading-list`. Each book in its `books` list has an `id`, a `title` and an `author`, and the `ADD_BOOK` operation adds a book with those three fields.

People already keep reading lists made with this model. Add version 2 of the model and keep version 1 as it is.

- Register both versions and the upgrade in the project exports. New reading lists start at version 2 with no books.
- In version 2, declare `year` as a required whole number (`Int`) on both the book and the `ADD_BOOK` input. The action creator must reject a missing year. Store the supplied year on the book.
- Upgrade existing version 1 lists to version 2. Keep the books in order, give each one `year: 0`, and let me add more books after the upgrade.

When you finish, `pnpm run tsc` and `pnpm test` must pass in the project.
