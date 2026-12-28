import { dispatch } from "./connection.js";

type Change = {
  documentChanges: {
    documents: { id: string; state: { global: { appointment: string } } }[];
  };
};

export function watchWorkOrder(
  id: string,
  onChange: (appointment: string) => void,
): () => void {
  return dispatch().subscribe<Change>(
    {
      query: `subscription Schedule {
        documentChanges(search: { type: "project/work-order" }) {
          documents { id state }
        }
      }`,
    },
    {
      next({ data }) {
        const order = data?.documentChanges.documents.find(
          (doc) => doc.id === id,
        );
        if (order) onChange(order.state.global.appointment);
      },
      error: console.error,
      complete() {},
    },
  );
}
