/**
 * Version 2 of the Environment model: version 1's modules, and admission
 * (`judge`, `setAddress`). To add version 3, copy this directory to `v3`,
 * set `version: 3` in its `definition.ts`, and list the new version in
 * `../index.ts` and in `../upgrades/index.ts`.
 */
import { environmentModel } from "./definition.js";
import { environmentAdmission } from "./modules/admission.js";
import { environmentLifecycle } from "./modules/lifecycle.js";
import { environmentPeople } from "./modules/people.js";
import { environmentPreview } from "./modules/preview.js";
import { environmentRollout } from "./modules/rollout.js";
import { environmentSettings } from "./modules/settings.js";
import { environmentSync } from "./modules/sync.js";

export const environmentV2 = environmentModel.version({
  modules: [
    environmentLifecycle,
    environmentPeople,
    environmentSettings,
    environmentRollout,
    environmentSync,
    environmentPreview,
    environmentAdmission,
  ],
});
