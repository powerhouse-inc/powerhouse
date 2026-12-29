I want to keep a reading list in my Powerhouse project, in `/app/project`.

Add a document model called Reading List (`reading-list`) with `defineDocumentModel`. Export `ReadingList` from `document-models/reading-list`. Its state starts with an empty list called `books`. Each book has a `title` and an `author`, both strings. It needs one operation, `ADD_BOOK`, which takes a `title` and an `author` and appends that book in the order I submit it.

Write reducer tests under `document-models/reading-list/`. They should fail if an addition is lost or the reducer swaps the title and author. When you finish, `pnpm run tsc` and `pnpm test` must pass in the project.
