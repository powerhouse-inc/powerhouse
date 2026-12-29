/**
 * Every version the Todo model publishes, and the upgrade into each version
 * after the first.
 */
import { latestVersionOf, type UpgradeManifest } from "document-model";
import { v2 } from "./v2.js";

const supportedVersions = [1, 2] as const;

export const todoUpgradeManifest: UpgradeManifest<typeof supportedVersions> = {
  documentType: "test/todo",
  latestVersion: latestVersionOf(supportedVersions),
  supportedVersions,
  upgrades: { v2 },
};
