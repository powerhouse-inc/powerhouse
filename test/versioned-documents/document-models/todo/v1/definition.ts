/**
 * Version 1 of the Todo document model: its metadata, state types and initial
 * state.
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
    todos: ph.list(ph.ref(TodoItem, { required: true }), { required: true }),
  },
});

export const todoModel = defineDocumentModel({
  id: "test/todo",
  name: "Todo",
  description: "A versioned todo document model for testing codegen",
  extension: "todo",
  version: 1,
  author: { name: "Powerhouse", website: "https://powerhouse.inc" },
  scopes: {
    global: { schema: TodoState, initialValue: { todos: [] } },
  },
});
