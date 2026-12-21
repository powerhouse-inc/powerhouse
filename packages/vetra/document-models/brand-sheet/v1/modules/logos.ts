import {
  AddLogoInput,
  brandSheetModel,
  ClearLogoAssetInput,
  RemoveLogoInput,
  ReorderLogosInput,
  SetLogoAssetInput,
  UpdateLogoInput,
} from "../definition.js";
import { DuplicateLogoIdError, LogoNotFoundError } from "../errors.js";

import { insertItem, reorderById } from "../reorder.js";

export const brandSheetLogos = brandSheetModel.module("logos", {
  description: "Manage logo variants and their inline base64 assets.",
  operations: (scopes) => ({
    addLogo: scopes.global({
      description: "Add a logo variant, optionally before another.",
      input: AddLogoInput,
      errors: [DuplicateLogoIdError],
      reduce(state, input) {
        if (state.logos.some((l) => l.id === input.id)) {
          throw new DuplicateLogoIdError(`Logo ${input.id} already exists.`);
        }
        insertItem(
          state.logos,
          {
            id: input.id,
            description: input.description,
            markType: input.markType,
            assetData: null,
            assetMediaType: null,
            assetFilename: null,
            assetUrl: null,
          },
          input.insertBefore ?? null,
        );
      },
    }),
    updateLogo: scopes.global({
      description: "Update a logo's description or mark type.",
      input: UpdateLogoInput,
      errors: [LogoNotFoundError],
      reduce(state, input) {
        const logo = state.logos.find((l) => l.id === input.id);
        if (!logo) throw new LogoNotFoundError(`Logo ${input.id} not found.`);
        if (input.description) logo.description = input.description;
        if (input.markType) logo.markType = input.markType;
      },
    }),
    setLogoAsset: scopes.global({
      description: "Set a logo's inline asset (base64 data and/or URL).",
      input: SetLogoAssetInput,
      reduce(state, input) {
        const logo = state.logos.find((l) => l.id === input.logoId);
        if (!logo) {
          throw new LogoNotFoundError(`Logo ${input.logoId} not found.`);
        }
        if (input.data) logo.assetData = input.data;
        if (input.mediaType) logo.assetMediaType = input.mediaType;
        if (input.filename) logo.assetFilename = input.filename;
        if (input.url) logo.assetUrl = input.url;
      },
    }),
    clearLogoAsset: scopes.global({
      description: "Clear a logo's asset.",
      input: ClearLogoAssetInput,
      reduce(state, input) {
        const logo = state.logos.find((l) => l.id === input.logoId);
        if (!logo) {
          throw new LogoNotFoundError(`Logo ${input.logoId} not found.`);
        }
        logo.assetData = null;
        logo.assetMediaType = null;
        logo.assetFilename = null;
        logo.assetUrl = null;
      },
    }),
    removeLogo: scopes.global({
      description: "Remove a logo variant.",
      input: RemoveLogoInput,
      reduce(state, input) {
        const index = state.logos.findIndex((l) => l.id === input.id);
        if (index === -1) {
          throw new LogoNotFoundError(`Logo ${input.id} not found.`);
        }
        state.logos.splice(index, 1);
      },
    }),
    reorderLogos: scopes.global({
      description:
        "Reorder logos by moving the given ids before an anchor (or to the end when null).",
      input: ReorderLogosInput,
      reduce(state, input) {
        for (const id of input.ids) {
          if (!state.logos.some((l) => l.id === id)) {
            throw new LogoNotFoundError(`Logo ${id} not found.`);
          }
        }
        reorderById(state.logos, input.ids, input.insertBefore ?? null);
      },
    }),
  }),
});
