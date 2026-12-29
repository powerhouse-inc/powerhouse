/**
 * Version 1 of the Todo model. ../index.ts materializes it as TodoV1.
 */
import { todoModel } from "./definition.js";
import { todoOperations } from "./modules/todo-operations.js";

export const todoV1 = todoModel.version({ modules: [todoOperations] });
