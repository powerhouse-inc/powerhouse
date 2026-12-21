/**
 * Version 1 of the Brand Sheet model. To add version 2, copy this
 * directory to `v2`, set `version: 2` in its `definition.ts`, and list the
 * new version in `../index.ts` and in `../upgrades/index.ts`.
 */
import { brandSheetModel } from "./definition.js";
import { brandSheetIdentity } from "./modules/identity.js";
import { brandSheetLogos } from "./modules/logos.js";
import { brandSheetColors } from "./modules/colors.js";
import { brandSheetTypography } from "./modules/typography.js";
import { brandSheetVoice } from "./modules/voice.js";
import { brandSheetImagery } from "./modules/imagery.js";
import { brandSheetAgentFeedback } from "./modules/agent-feedback.js";

export const brandSheetV1 = brandSheetModel.version({
  modules: [
    brandSheetIdentity,
    brandSheetLogos,
    brandSheetColors,
    brandSheetTypography,
    brandSheetVoice,
    brandSheetImagery,
    brandSheetAgentFeedback,
  ],
});
