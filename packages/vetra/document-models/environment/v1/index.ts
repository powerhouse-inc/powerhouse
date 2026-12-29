/**
 * Version 1 of the Environment model. To add version 2, copy this
 * directory to `v2`, set `version: 2` in its `definition.ts`, and list the
 * new version in `../index.ts` and in `../upgrades/index.ts`.
 */
import { environmentModel } from "./definition.js";
import { environmentLifecycle } from "./modules/lifecycle.js";
import { environmentPeople } from "./modules/people.js";
import { environmentPreview } from "./modules/preview.js";
import { environmentRollout } from "./modules/rollout.js";
import { environmentSettings } from "./modules/settings.js";
import { environmentSync } from "./modules/sync.js";

export const environmentV1 = environmentModel.version({
  modules: [
    environmentLifecycle,
    environmentPeople,
    environmentSettings,
    environmentRollout,
    environmentSync,
    environmentPreview,
  ],
});
