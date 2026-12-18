import { defineDocumentModel, ph } from "document-model";

export const ReadingListBook = ph.object("ReadingListBook", {
  fields: {
    id: ph.OID({ required: true }),
    title: ph.String({ required: true }),
    author: ph.String({ required: true }),
    year: ph.Int({ required: true }),
  },
});

export const readingListModel = defineDocumentModel({
  id: "project/reading-list",
  name: "Reading List",
  description: "Books to read.",
  extension: ".reading-list",
  version: 2,
  author: {
    name: "project",
    website: null,
  },
  scopes: {
    global: {
      schema: ph.object("ReadingListState", {
        fields: {
          books: ph.list(ph.ref(ReadingListBook, { required: true }), {
            required: true,
          }),
        },
      }),
      initialValue: { books: [] },
    },
  },
});
