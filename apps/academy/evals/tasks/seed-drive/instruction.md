My Powerhouse project in `/app/project` has a Reading List document model in `document-models/reading-list`. Its `ADD_BOOK` operation adds a book with an `id`, a `title` and an `author`.

I want to seed a drive with a starter reading list. Add `scripts/seed.ts`, which exports an async function `seed(client, driveId)`. `client` is an `IReactorClient` from `@powerhousedao/reactor`, and `driveId` is the id of a drive that already exists. `seed` adds a reading list named Summer to that drive, so that it shows in the drive as a file named Summer. The list holds two books: Dune by Frank Herbert, and Emma by Jane Austen. When the promise that `seed` returns resolves, the file and both books must be there.

When you finish, `pnpm run tsc` and `pnpm test` must pass in the project.
