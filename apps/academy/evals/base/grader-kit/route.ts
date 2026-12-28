import { graphql } from "./graphql.js";

export type Stop = { id: string; address: string; window: string };
type Operation = {
  index: number;
  error: string | null;
  action: {
    type: string;
    input: Stop;
    context?: { signer?: { user: { address: string }; app: { name: string } } };
  };
};

// Read persisted history independently of the CLI's or MCP server's receipt.
// A duplicate dispatch can leave the visible itinerary unchanged.
export async function history(url: string, id: string): Promise<Operation[]> {
  const data = await graphql(
    url + "/r",
    `
      query ($id: String!) {
        document(idOrSlug: $id) {
          document {
            operations(paging: { limit: 100 }) {
              hasNextPage
              items {
                index
                error
                action {
                  type
                  input
                  context {
                    signer {
                      user {
                        address
                      }
                      app {
                        name
                      }
                    }
                  }
                }
              }
            }
          }
        }
      }
    `,
    { id },
  );
  const ops = data.document.document.operations;
  if (ops.hasNextPage) throw new Error("Unexpected extra route history");
  return ops.items;
}
