import { ph } from "document-model";
import { readingListModel } from "../definition.js";
import { BookNotFound, DuplicateBook } from "../errors.js";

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
      errors: [DuplicateBook],
      reduce(state, input, { errors }) {
        if (state.books.some((book) => book.id === input.id)) {
          throw new errors.DuplicateBook(
            `A book with id ${input.id} is already in the list.`,
          );
        }
        state.books.push({
          id: input.id,
          title: input.title,
          author: input.author,
        });
      },
    }),
    removeBook: global({
      input: ph.input({ fields: { id: ph.OID({ required: true }) } }),
      errors: [BookNotFound],
      reduce(state, input, { errors }) {
        const index = state.books.findIndex((book) => book.id === input.id);
        if (index === -1) {
          throw new errors.BookNotFound(`No book has id ${input.id}.`);
        }
        state.books.splice(index, 1);
      },
    }),
    renameBook: global({
      input: ph.input({
        fields: {
          id: ph.OID({ required: true }),
          title: ph.String({ required: true }),
        },
      }),
      errors: [BookNotFound],
      reduce(state, input, { errors }) {
        const book = state.books.find((book) => book.id === input.id);
        if (book === undefined) {
          throw new errors.BookNotFound(`No book has id ${input.id}.`);
        }
        book.title = input.title;
      },
    }),
  }),
});
