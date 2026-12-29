import { appModuleModel, SetDragAndDropEnabledInput } from "../definition.js";

export const appModuleDndOperations = appModuleModel.module("dnd_operations", {
  description: "Toggle drag-and-drop file handling for the app surface.",
  operations: (scopes) => ({
    setDragAndDropEnabled: scopes.global({
      description:
        "Enable or disable drag-and-drop file handling on the app surface.",
      input: SetDragAndDropEnabledInput,
      reduce(state, input) {
        state.isDragAndDropEnabled = input.enabled;
      },
    }),
  }),
});
