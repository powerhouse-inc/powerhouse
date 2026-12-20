/**
 * Version 1 of the Subgraph Module model. To add version 2, copy this
 * directory to `v2`, set `version: 2` in its `definition.ts`, and list the
 * new version in `../index.ts` and in `../upgrades/index.ts`.
 */
import { subgraphModuleModel } from "./definition.js";
import { subgraphModuleBaseOperations } from "./modules/base-operations.js";

export const subgraphModuleV1 = subgraphModuleModel.version({
  modules: [subgraphModuleBaseOperations],
});
