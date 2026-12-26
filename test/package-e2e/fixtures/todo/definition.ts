import { defineDocumentModel, ph } from "document-model";

export const TodoItem = ph.object("TodoItem", {
  fields: {
    id: ph.String({ required: true }),
    title: ph.String({ required: true }),
    completed: ph.Boolean({ required: true }),
  },
});

export const todoModel = defineDocumentModel({
  id: "test/todo",
  name: "Todo",
  description: "",
  extension: "todo",
  version: 1,
  author: { name: "Powerhouse", website: "https://powerhouse.inc" },
  scopes: {
    global: {
      schema: ph.object("TodoState", {
        fields: {
          todos: ph.list(ph.ref(TodoItem, { required: true }), {
            required: true,
          }),
        },
      }),
      initialValue: { todos: [] },
    },
  },
});
