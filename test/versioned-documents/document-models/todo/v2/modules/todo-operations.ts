import { ph } from "document-model";
import { todoModel } from "../definition.js";

export const todoOperations = todoModel.module("todo_operations", {
  operations: ({ global }) => ({
    addTodo: global({
      input: ph.input({
        fields: {
          id: ph.String({ required: true }),
          title: ph.String({ required: true }),
          completed: ph.Boolean({ required: true }),
        },
      }),
      reduce(state, input) {
        state.todos.push({
          id: input.id,
          title: input.title,
          completed: input.completed,
        });
      },
    }),
    removeTodo: global({
      input: ph.input({ fields: { id: ph.String({ required: true }) } }),
      reduce(state, input) {
        const index = state.todos.findIndex((todo) => todo.id === input.id);
        if (index !== -1) state.todos.splice(index, 1);
      },
    }),
    updateTodo: global({
      input: ph.input({
        fields: {
          id: ph.String({ required: true }),
          title: ph.String(),
          completed: ph.Boolean(),
        },
      }),
      reduce(state, input) {
        const todo = state.todos.find((candidate) => candidate.id === input.id);
        if (todo === undefined) return;
        if (input.title != null) todo.title = input.title;
        if (input.completed != null) todo.completed = input.completed;
      },
    }),
    editTitle: global({
      input: ph.input({ fields: { title: ph.String() } }),
      reduce(state, input) {
        state.title = input.title || null;
      },
    }),
  }),
});
