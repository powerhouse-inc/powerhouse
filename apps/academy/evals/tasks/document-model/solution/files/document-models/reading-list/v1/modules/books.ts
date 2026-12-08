import { ph } from "document-model";
import { readingListModel } from "../definition.js";

export const readingListBooks = readingListModel.module("books", {
  operations: ({ global }) => ({
    addBook: global({
      input: ph.input({
        fields: {
          title: ph.String({ required: true }),
          author: ph.String({ required: true }),
        },
      }),
      reduce(state, input) {
        state.books.push({ title: input.title, author: input.author });
      },
    }),
  }),
});
