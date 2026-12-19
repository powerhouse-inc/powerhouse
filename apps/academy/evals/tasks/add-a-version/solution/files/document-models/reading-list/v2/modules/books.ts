import { ph } from "document-model";
import { readingListModel } from "../definition.js";

export const readingListBooks = readingListModel.module("books", {
  operations: ({ global }) => ({
    addBook: global({
      input: ph.input({
        fields: {
          id: ph.OID({ required: true }),
          title: ph.String({ required: true }),
          author: ph.String({ required: true }),
          year: ph.Int({ required: true }),
        },
      }),
      reduce(state, input) {
        state.books.push({
          id: input.id,
          title: input.title,
          author: input.author,
          year: input.year,
        });
      },
    }),
  }),
});
