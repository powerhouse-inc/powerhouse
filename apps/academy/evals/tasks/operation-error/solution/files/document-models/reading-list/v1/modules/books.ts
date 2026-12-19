import { ph } from "document-model";
import { readingListModel } from "../definition.js";
import { EmptyTitle } from "../errors.js";

export const readingListBooks = readingListModel.module("books", {
  operations: ({ global }) => ({
    addBook: global({
      input: ph.input({
        fields: {
          id: ph.OID({ required: true }),
          title: ph.String({ required: true }),
          author: ph.String({ required: true }),
        },
      }),
      errors: [EmptyTitle],
      reduce(state, input, { errors }) {
        if (input.title === "") {
          throw new errors.EmptyTitle("A book needs a title.");
        }
        state.books.push({
          id: input.id,
          title: input.title,
          author: input.author,
        });
      },
    }),
  }),
});
