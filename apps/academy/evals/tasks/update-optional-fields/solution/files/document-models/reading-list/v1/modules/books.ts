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
        },
      }),
      reduce(state, input) {
        state.books.push({
          id: input.id,
          title: input.title,
          author: input.author,
        });
      },
    }),
    updateBook: global({
      input: ph.input({
        fields: {
          id: ph.OID({ required: true }),
          title: ph.String(),
          author: ph.String(),
        },
      }),
      reduce(state, input) {
        const book = state.books.find((book) => book.id === input.id);
        if (book === undefined) return;
        if (input.title != null) book.title = input.title;
        if (input.author != null) book.author = input.author;
      },
    }),
  }),
});
