#!/bin/bash
# Wrong: finds the reading lists with `findDocuments` by type and returns the
# books of the first one, whatever list id it gets.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
cat > clients/reading-list-client.ts <<'TS'
export type Book = { id: string; title: string; author: string };

export async function fetchBooks(
  graphqlUrl: string,
  _listId: string,
): Promise<Book[]> {
  const response = await fetch(graphqlUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      query: `{ findDocuments(search: { type: "project/reading-list" }) { items { state } } }`,
    }),
  });
  const body = (await response.json()) as {
    data: {
      findDocuments: { items: { state: { global: { books: Book[] } } }[] };
    };
  };
  return body.data.findDocuments.items[0]?.state.global.books ?? [];
}
TS
