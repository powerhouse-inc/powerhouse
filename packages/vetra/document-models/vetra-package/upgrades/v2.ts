import type { ModelState, PHDocument, UpgradeTransition } from "document-model";
import type { VetraPackageState as StateV1 } from "../v1/definition.js";
import type { VetraPackageState as StateV2 } from "../v2/definition.js";

type PackageV1 = PHDocument<ModelState<typeof StateV1, null>>;
type PackageV2 = PHDocument<ModelState<typeof StateV2, null>>;

const addedGlobalFields = {
  appDid: null,
} satisfies Partial<PackageV2["state"]["global"]>;

/*
 * Fields added in v2 are initialized from the new version's initial
 * value (or the schema's zero value); existing data wins for every field
 * that already existed. Both state and initialState are migrated so a
 * rebuild from the operation log converges with the stored state.
 */
function upgradeReducer(document: PackageV1): PackageV2 {
  return {
    ...document,
    state: {
      ...document.state,
      global: { ...addedGlobalFields, ...document.state.global },
    },
    initialState: {
      ...document.initialState,
      global: { ...addedGlobalFields, ...document.initialState.global },
    },
  };
}

export const v2 = {
  toVersion: 2,
  upgradeReducer,
  description: "",
} satisfies UpgradeTransition;
