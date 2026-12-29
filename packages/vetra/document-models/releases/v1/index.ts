/**
 * Version 1 of the Releases model. To add version 2, copy this directory to
 * `v2`, set `version: 2` in its `definition.ts`, and list the new version in
 * `../index.ts` and in `../upgrades/index.ts`.
 */
import { releasesModel } from "./definition.js";
import { releasesReports } from "./modules/reports.js";

export const releasesV1 = releasesModel.version({
  modules: [releasesReports],
});
