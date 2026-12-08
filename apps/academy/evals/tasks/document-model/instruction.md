I want to keep a reading list in my Powerhouse project, in `/app/project`.

Add a document model called Reading List (`reading-list`). Its state holds `books`, a list in which each book has a `title` and an `author`, both strings. It needs one operation, `ADD_BOOK`, which takes a `title` and an `author` and adds that book to the end of the list.

Write reducer tests for the operation. When you finish, `pnpm run tsc` and `pnpm test` must pass in the project.
