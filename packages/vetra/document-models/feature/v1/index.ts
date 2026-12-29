/**
 * Version 1 of the Feature model. To add version 2, copy this
 * directory to `v2`, set `version: 2` in its `definition.ts`, and list the
 * new version in `../index.ts` and in `../upgrades/index.ts`.
 */
import { featureModel } from "./definition.js";
import { featureDefinition } from "./modules/definition.js";
import { featureTargets } from "./modules/targets.js";
import { featureSegmentRefs } from "./modules/segment-refs.js";
import { featureReferences } from "./modules/references.js";
import { featureLifecycle } from "./modules/lifecycle.js";
import { featureEvidence } from "./modules/evidence.js";
import { featureAgentFeedback } from "./modules/agent-feedback.js";

export const featureV1 = featureModel.version({
  modules: [
    featureDefinition,
    featureTargets,
    featureSegmentRefs,
    featureReferences,
    featureLifecycle,
    featureEvidence,
    featureAgentFeedback,
  ],
});
