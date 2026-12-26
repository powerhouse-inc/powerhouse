import { ph } from "document-model";
import { todoModel } from "../definition.js";

export const todoTodos = todoModel.module("todos", {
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

    updateTodo: global({
      input: ph.input({
        fields: {
          id: ph.String({ required: true }),
          title: ph.String(),
          completed: ph.Boolean(),
        },
      }),
      reduce(state, input) {
        const todo = state.todos.find(({ id }) => id === input.id);
        if (todo === undefined) return;
        if (input.title != null) todo.title = input.title;
        if (input.completed != null) todo.completed = input.completed;
      },
    }),

    removeTodo: global({
      input: ph.input({
        fields: { id: ph.String({ required: true }) },
      }),
      reduce(state, input) {
        const index = state.todos.findIndex(({ id }) => id === input.id);
        if (index !== -1) state.todos.splice(index, 1);
      },
    }),
  }),
});
