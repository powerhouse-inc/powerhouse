import { ph } from "document-model";

export const LibraryBook = ph.object("LibraryBook", {
  fields: {
    title: ph.String({ required: true }),
    author: ph.String({ required: true }),
  },
});
