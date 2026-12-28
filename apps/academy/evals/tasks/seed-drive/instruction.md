My Powerhouse project in `/app/project` has a Reading List document model in `document-models/reading-list`. Its `ADD_BOOK` operation adds a book with an `id`, a `title` and an `author`.

I want to seed a drive with a starter reading list. Add `scripts/seed.ts`, which exports an async function `seed(client, driveId)`. The `client` is an `IReactorClient` from `@powerhousedao/reactor`, and `driveId` identifies an existing drive.

Create a reading list named Summer and make it appear as a file named Summer in the specified drive. Leave other drives untouched. Add Dune by Frank Herbert and Emma by Jane Austen. When the promise resolves, the file and both books must be there.

When you finish, `pnpm run tsc` and `pnpm test` must pass in the project.
