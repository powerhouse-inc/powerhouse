import type { Action, DocumentOf, UpgradeTransition } from "document-model";
import type { TodoV1, TodoV2 } from "../index.js";

function upgradeReducer(
  document: DocumentOf<typeof TodoV1>,
  _action: Action,
): DocumentOf<typeof TodoV2> {
  return {
    ...document,
    state: {
      ...document.state,
      global: { ...document.state.global, title: "" },
    },
    initialState: {
      ...document.initialState,
      global: { ...document.initialState.global, title: "" },
    },
  };
}

export const v2: UpgradeTransition = {
  toVersion: 2,
  upgradeReducer,
  description: "",
};
