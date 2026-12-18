#!/bin/bash
# Wrong: reads the list with the reactor subgraph's `document` query, then
# takes `books` from `state` itself instead of from its `global` scope. The
# fallback to an empty array hides the mistake, so it returns no books.
set -euo pipefail
bash /solution/oracle.sh
cd /app/project
cat > clients/reading-list-client.ts <<'TS'
export type Book = { id: string; title: string; author: string };

export async function fetchBooks(
  graphqlUrl: string,
  listId: string,
): Promise<Book[]> {
  const response = await fetch(`${graphqlUrl}/r`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      query: `query ($id: String!) { document(idOrSlug: $id) { document { state } } }`,
      variables: { id: listId },
    }),
  });
  const body = (await response.json()) as {
    data: { document: { document: { state: { books?: Book[] } } } };
  };
  return body.data.document.document.state.books ?? [];
}
TS
