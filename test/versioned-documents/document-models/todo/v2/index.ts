/**
 * Version 2 of the Todo model. ../index.ts materializes it as TodoV2.
 */
import { todoModel } from "./definition.js";
import { todoOperations } from "./modules/todo-operations.js";

export const todoV2 = todoModel.version({ modules: [todoOperations] });
