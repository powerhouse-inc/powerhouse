/**
 * Version 1 of the App Module model. To add version 2, copy this
 * directory to `v2`, set `version: 2` in its `definition.ts`, and list the
 * new version in `../index.ts` and in `../upgrades/index.ts`.
 */
import { appModuleModel } from "./definition.js";
import { appModuleBaseOperations } from "./modules/base-operations.js";
import { appModuleDndOperations } from "./modules/dnd-operations.js";

export const appModuleV1 = appModuleModel.version({
  modules: [appModuleBaseOperations, appModuleDndOperations],
});
