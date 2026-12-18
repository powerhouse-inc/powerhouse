import type { Action, DocumentOf, UpgradeTransition } from "document-model";
import type { ReadingListV1, ReadingListV2 } from "../index.js";

type GlobalV1 = DocumentOf<typeof ReadingListV1>["state"]["global"];
type GlobalV2 = DocumentOf<typeof ReadingListV2>["state"]["global"];

const withYear = (global: GlobalV1): GlobalV2 => ({
  ...global,
  books: global.books.map((book) => ({ ...book, year: 0 })),
});

function upgradeReducer(
  document: DocumentOf<typeof ReadingListV1>,
  _action: Action,
): DocumentOf<typeof ReadingListV2> {
  return {
    ...document,
    state: { ...document.state, global: withYear(document.state.global) },
    initialState: {
      ...document.initialState,
      global: withYear(document.initialState.global),
    },
  };
}

export const v2: UpgradeTransition = {
  toVersion: 2,
  upgradeReducer,
  description: "Give every book a year, 0 when it has none.",
};
