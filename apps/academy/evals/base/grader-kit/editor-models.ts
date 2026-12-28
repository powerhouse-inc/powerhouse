import {
  bindPHStoreToWindow,
  type PHStore,
} from "@powerhousedao/reactor-browser";

export type EditorModel = {
  documentModel: { global: { id: string } };
};

// Typed editor hooks consult the package registry even inside the document
// provider. A fixed set of models needs no live package updates.
export function bindEditorModels(
  store: PHStore,
  documentModels: readonly EditorModel[],
) {
  Object.assign(store, {
    vetraPackageManager: {
      packages: [{ documentModels, editors: [] }],
      subscribe: () => () => {},
    },
  });
  bindPHStoreToWindow(store);
}
