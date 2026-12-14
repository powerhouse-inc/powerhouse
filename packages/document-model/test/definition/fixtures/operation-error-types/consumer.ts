// A consumer's errors file and model. Its declaration emit is checked, and
// use.ts type-checks against that emit on TypeScript 7 and 5.9.
import { defineDocumentModel, materialize, ph } from "document-model";

export const ItemNotFound = ph.error("ItemNotFound", {
  description: "No item has the given id.",
});
export const ItemExists = ph.error("ItemExists", { code: "DUPLICATE_ITEM" });
export const LegacyItemError = ph.error("LegacyItemError", {
  code: "LEGACY_ITEM",
});
export const notAnError = "ITEM_NOT_FOUND";
export function helper(): number {
  return 1;
}

const items = defineDocumentModel({
  id: "consumer/items",
  name: "Items",
  description: "",
  extension: "itm",
  version: 1,
  author: { name: "Consumer" },
  scopes: {
    global: {
      schema: ph.object("ItemsState", {
        fields: {
          ids: ph.list(ph.String({ required: true }), { required: true }),
        },
      }),
      initialValue: { ids: [] },
    },
  },
});

export const itemsModule = items.module("items", {
  operations: ({ global }) => ({
    deleteItem: global({
      input: ph.input({ fields: { id: ph.String({ required: true }) } }),
      errors: [
        ItemNotFound.describe("No item to delete has the given id."),
        ItemExists,
      ],
      reduce(state, input, { errors }) {
        if (!state.ids.includes(input.id)) {
          throw new errors.ItemNotFound(`No item ${input.id}`);
        }
        state.ids.splice(state.ids.indexOf(input.id), 1);
      },
    }),
  }),
});

export const Items = materialize(items.version({ modules: [itemsModule] }));
