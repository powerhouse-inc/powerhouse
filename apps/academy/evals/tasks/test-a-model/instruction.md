My Powerhouse project in `/app/project` has a Reading List document model in `document-models/reading-list`. It has three operations: `ADD_BOOK`, `REMOVE_BOOK` and `RENAME_BOOK`, and their reducers are done, but the model has no tests.

Write tests for the three operations in `document-models/reading-list/v1/tests/`. Don't change the model's code. Use assertions that fail when a reducer does nothing, changes the wrong book, mixes up a book's fields, accepts a duplicate ID or lets me remove or rename a missing book.

Keep reducer coverage at 95% for lines, branches, functions and statements. `pnpm run test:coverage` must pass without changing `vitest.config.ts`. When you finish, `pnpm run tsc` and `pnpm test` must pass in the project too.
