/**
 * Version 2 of the Todo document model: version 1 with a list title.
 */
import { defineDocumentModel, ph } from "document-model";

const TodoItem = ph.object("TodoItem", {
  fields: {
    id: ph.String({ required: true }),
    title: ph.String({ required: true }),
    completed: ph.Boolean({ required: true }),
  },
});

const TodoState = ph.object("TodoState", {
  fields: {
    title: ph.String(),
    todos: ph.list(ph.ref(TodoItem, { required: true }), { required: true }),
  },
});

export const todoModel = defineDocumentModel({
  id: "test/todo",
  name: "Todo",
  description: "A versioned todo document model for testing codegen",
  extension: "todo",
  version: 2,
  author: { name: "Powerhouse", website: "https://powerhouse.inc" },
  scopes: {
    global: { schema: TodoState, initialValue: { todos: [], title: "" } },
  },
});
