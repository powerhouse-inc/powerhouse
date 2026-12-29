/**
 * Version 1 of the Processor Module model. To add version 2, copy this
 * directory to `v2`, set `version: 2` in its `definition.ts`, and list the
 * new version in `../index.ts` and in `../upgrades/index.ts`.
 */
import { processorModuleModel } from "./definition.js";
import { processorModuleBaseOperations } from "./modules/base-operations.js";

export const processorModuleV1 = processorModuleModel.version({
  modules: [processorModuleBaseOperations],
});
