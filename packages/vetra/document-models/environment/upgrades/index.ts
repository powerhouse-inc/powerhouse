/**
 * Every version the Environment model publishes, and the upgrade into
 * each version after the first. Version N adds `vN.ts` beside this file with
 * the transition from version N-1, lists N in `supportedVersions`, and keys
 * the transition here as `vN`.
 */
import { latestVersionOf, type UpgradeManifest } from "document-model";

const supportedVersions = [1] as const;

export const environmentUpgradeManifest: UpgradeManifest<
  typeof supportedVersions
> = {
  documentType: "vetra-labs/environment",
  latestVersion: latestVersionOf(supportedVersions),
  supportedVersions,
  upgrades: {},
};
