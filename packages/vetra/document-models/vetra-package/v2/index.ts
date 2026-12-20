/**
 * Version 2 of the Vetra Package model. To add version 3, copy this
 * directory to `v3`, set `version: 3` in its `definition.ts`, and list the
 * new version in `../index.ts` and in `../upgrades/index.ts`.
 */
import { vetraPackageModel } from "./definition.js";
import { vetraPackageBaseOperations } from "./modules/base-operations.js";

export const vetraPackageV2 = vetraPackageModel.version({
  modules: [vetraPackageBaseOperations],
});
