/**
 * Every version the Work Breakdown Structure model publishes, and the upgrade into
 * each version after the first. Version N adds `vN.ts` beside this file with
 * the transition from version N-1, lists N in `supportedVersions`, and keys
 * the transition here as `vN`.
 */
import { latestVersionOf, type UpgradeManifest } from "document-model";

const supportedVersions = [1] as const;

export const workBreakdownStructureUpgradeManifest: UpgradeManifest<
  typeof supportedVersions
> = {
  documentType: "powerhouse/work-breakdown-structure",
  latestVersion: latestVersionOf(supportedVersions),
  supportedVersions,
  upgrades: {},
};

export { supportedVersions };
export const latestVersion = latestVersionOf(supportedVersions);
