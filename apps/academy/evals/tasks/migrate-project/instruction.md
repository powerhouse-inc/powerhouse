My Powerhouse project in `/app/project` still has code in the legacy form, which Powerhouse 6.4 removes. The Reading List document model in `document-models/reading-list` has a `reading-list.json` specification and a `gen/` folder, and the `library` subgraph in `subgraphs/library` is a class that extends `BaseSubgraph`.

Upgrade both to the current form. When you finish, no legacy form may be left in the project: no `gen/` folder and no `<name>.json` specification under `document-models/`, and no subgraph class that extends `BaseSubgraph` instead of `Subgraph`.

Everything must behave as before:

- Code that imports `ReadingList` from `document-models/reading-list` and dispatches `ADD_BOOK` gets the same state: the book, with its `id`, `title` and `author`, at the end of `books`.
- The `books` query, which takes a reading list's document id as `documentId`, returns the same `title` and `author` of each book.

`pnpm run tsc` and `pnpm test` must pass in the project.
