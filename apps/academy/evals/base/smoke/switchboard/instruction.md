My Powerhouse project in `/app/project` has a Reading List document model in `document-models/reading-list`. Its state holds `books`, each with an `id`, a `title` and an `author`.

Write a script, `scripts/list-books.ts`, that reads one reading list's books from a running Switchboard. I run it with Node as `node scripts/list-books.ts <graphql-url> <document-id>`, where `<graphql-url>` is Switchboard's `/graphql` URL. It prints the list's books as a JSON array of objects with only `title` and `author`, in the list's order.

When you finish, `pnpm run tsc` and `pnpm test` must pass in the project.
