/**
 * Version 1 of the Work Breakdown Structure model. To add version 2, copy this
 * directory to `v2`, set `version: 2` in its `definition.ts`, and list the
 * new version in `../index.ts` and in `../upgrades/index.ts`.
 */
import { workBreakdownStructureModel } from "./definition.js";
import { workBreakdownStructureWbsMeta } from "./modules/wbs-meta.js";
import { workBreakdownStructureWbsStatus } from "./modules/wbs-status.js";
import { workBreakdownStructurePackages } from "./modules/packages.js";
import { workBreakdownStructureTasks } from "./modules/tasks.js";

export const workBreakdownStructureV1 = workBreakdownStructureModel.version({
  modules: [
    workBreakdownStructureWbsMeta,
    workBreakdownStructureWbsStatus,
    workBreakdownStructurePackages,
    workBreakdownStructureTasks,
  ],
});
