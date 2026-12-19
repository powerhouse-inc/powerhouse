My Powerhouse project in `/app/project` has a Reading List document model in `document-models/reading-list`. It has three operations: `ADD_BOOK`, `REMOVE_BOOK` and `RENAME_BOOK`, and their reducers are done, but the model has no tests.

Write tests for the three operations in `document-models/reading-list/v1/tests/`. Don't change the model's code. I want the tests to catch a broken reducer: one that doesn't change the list, changes the wrong book, mixes up a book's fields, or accepts an action it should reject.

Keep reducer coverage at 95%: `pnpm run test:coverage` must pass without changing `vitest.config.ts`. When you finish, `pnpm run tsc` and `pnpm test` must pass in the project too.
