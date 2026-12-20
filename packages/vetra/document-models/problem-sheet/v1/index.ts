/**
 * Version 1 of the Problem Sheet model. To add version 2, copy this
 * directory to `v2`, set `version: 2` in its `definition.ts`, and list the
 * new version in `../index.ts` and in `../upgrades/index.ts`.
 */
import { problemSheetModel } from "./definition.js";
import { problemSheetContext } from "./modules/context.js";
import { problemSheetCoreJob } from "./modules/core-job.js";
import { problemSheetJobSteps } from "./modules/job-steps.js";
import { problemSheetRoles } from "./modules/roles.js";
import { problemSheetOutcomes } from "./modules/outcomes.js";
import { problemSheetConstraints } from "./modules/constraints.js";
import { problemSheetAgentFeedback } from "./modules/agent-feedback.js";

export const problemSheetV1 = problemSheetModel.version({
  modules: [
    problemSheetContext,
    problemSheetCoreJob,
    problemSheetJobSteps,
    problemSheetRoles,
    problemSheetOutcomes,
    problemSheetConstraints,
    problemSheetAgentFeedback,
  ],
});
