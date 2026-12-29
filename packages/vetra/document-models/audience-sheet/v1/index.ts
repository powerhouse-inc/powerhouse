/**
 * Version 1 of the Audience Sheet model. To add version 2, copy this
 * directory to `v2`, set `version: 2` in its `definition.ts`, and list the
 * new version in `../index.ts` and in `../upgrades/index.ts`.
 */
import { audienceSheetModel } from "./definition.js";
import { audienceSheetSegments } from "./modules/segments.js";
import { audienceSheetAgentFeedback } from "./modules/agent-feedback.js";

export const audienceSheetV1 = audienceSheetModel.version({
  modules: [audienceSheetSegments, audienceSheetAgentFeedback],
});
