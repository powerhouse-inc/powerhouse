import { todoModel } from "./definition.js";
import { todoTodos } from "./modules/todos.js";

export const todoV1 = todoModel.version({
  modules: [todoTodos],
});
