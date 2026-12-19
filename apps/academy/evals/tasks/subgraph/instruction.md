My Powerhouse project in `/app/project` has a Reading List document model in `document-models/reading-list`. Its state holds `books`, each with an `id`, a `title` and an `author`.

I want to read a list's books over GraphQL from Switchboard. Add a subgraph with a `books` query. It takes the reading list's document id as a `documentId` argument and returns that list's books, each with `title` and `author`.

When you finish, `pnpm run tsc` and `pnpm test` must pass in the project.
