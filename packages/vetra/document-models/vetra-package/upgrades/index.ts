/**
 * Every version the Vetra Package model publishes, and the upgrade into
 * each version after the first. Version N adds `vN.ts` beside this file with
 * the transition from version N-1, lists N in `supportedVersions`, and keys
 * the transition here as `vN`.
 */
import { latestVersionOf, type UpgradeManifest } from "document-model";
import { v2 } from "./v2.js";

const supportedVersions = [1, 2] as const;

export const vetraPackageUpgradeManifest: UpgradeManifest<
  typeof supportedVersions
> = {
  documentType: "powerhouse/package",
  latestVersion: latestVersionOf(supportedVersions),
  supportedVersions,
  upgrades: { v2 },
};

export { v2 };
export { supportedVersions };
export const latestVersion = latestVersionOf(supportedVersions);
