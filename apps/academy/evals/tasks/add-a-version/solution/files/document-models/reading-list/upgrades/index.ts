/**
 * Every version the Reading List model publishes, and the upgrade into
 * each version after the first. Version N adds `vN.ts` beside this file with
 * the transition from version N-1, lists N in `supportedVersions`, and keys
 * the transition here as `vN`.
 */
import { latestVersionOf, type UpgradeManifest } from "document-model";
import { v2 } from "./v2.js";

const supportedVersions = [1, 2] as const;

export const readingListUpgradeManifest: UpgradeManifest<
  typeof supportedVersions
> = {
  documentType: "project/reading-list",
  latestVersion: latestVersionOf(supportedVersions),
  supportedVersions,
  upgrades: { v2 },
};
