// Prints the books of a reading list as JSON, read from Switchboard.
// Usage: node scripts/list-books.ts <graphql-url> <document-id>
const [url, documentId] = process.argv.slice(2);
if (!url || !documentId) {
  throw new Error(
    "Usage: node scripts/list-books.ts <graphql-url> <document-id>",
  );
}

const response = await fetch(url, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({
    query: `query ($id: String!) { document(idOrSlug: $id) { document { state } } }`,
    variables: { id: documentId },
  }),
});
const body = (await response.json()) as {
  data: {
    document: {
      document: {
        state: { global: { books: { title: string; author: string }[] } };
      };
    };
  };
};
const books = body.data.document.document.state.global.books;
console.log(
  JSON.stringify(books.map(({ title, author }) => ({ title, author }))),
);
