My Powerhouse project in `/app/project` has a Reading List document model in `document-models/reading-list`. Its state holds `books`, each with an `id`, a `title` and an `author`. Switchboard serves the reading lists.

Another service of mine needs the books of a reading list, and it can only talk to Switchboard over GraphQL. Add a module, `clients/reading-list-client.ts`, that exports an async function `fetchBooks(graphqlUrl, listId)`. `graphqlUrl` is Switchboard's `/graphql` URL, such as `http://localhost:7478/graphql`, and `listId` is the reading list's document id. The function returns that list's books, in the list's order, as an array of objects with the book's `id`, `title` and `author`.

When you finish, `pnpm run tsc` and `pnpm test` must pass in the project.
