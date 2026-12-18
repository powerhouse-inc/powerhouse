#!/bin/bash
# Wrong: the script ignores the id it gets and prints the books of every
# reading list in Switchboard.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
cat > scripts/list-books.ts <<'EOF'
const [url] = process.argv.slice(2);
const response = await fetch(url!, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    query: `{ findDocuments(search: { type: "project/reading-list" }) { items { state } } }`,
  }),
});
const body = (await response.json()) as {
  data: {
    findDocuments: {
      items: { state: { global: { books: { title: string; author: string }[] } } }[];
    };
  };
};
const books = body.data.findDocuments.items.flatMap((item) => item.state.global.books);
console.log(JSON.stringify(books.map(({ title, author }) => ({ title, author }))));
EOF
