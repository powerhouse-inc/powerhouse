export type Book = { id: string; title: string; author: string };

// The Reading List model's subgraph: its fields are part of the supergraph
// at /graphql, under the model's name in Pascal case.
const BOOKS_QUERY = `
  query Books($id: String) {
    ReadingList {
      document(idOrSlug: $id) {
        document {
          state {
            global {
              books {
                id
                title
                author
              }
            }
          }
        }
      }
    }
  }
`;

type BooksResponse = {
  data?: {
    ReadingList: {
      document: { document: { state: { global: { books: Book[] } } } };
    };
  };
  errors?: { message: string }[];
};

/** The books of the reading list `listId`, read from Switchboard at `graphqlUrl`. */
export async function fetchBooks(
  graphqlUrl: string,
  listId: string,
): Promise<Book[]> {
  const response = await fetch(graphqlUrl, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ query: BOOKS_QUERY, variables: { id: listId } }),
  });
  const body = (await response.json()) as BooksResponse;
  if (body.errors?.length) {
    throw new Error(body.errors.map((error) => error.message).join("\n"));
  }
  return body.data!.ReadingList.document.document.state.global.books;
}
