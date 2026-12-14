/**
 * The Environment document model. Each version is a named export, and
 * `Environment` is the latest one.
 */
import { defineDocumentModelFamily, materialize } from "document-model";
import { environmentUpgradeManifest as declaredUpgradeManifest } from "./upgrades/index.js";
import { environmentV1 } from "./v1/index.js";

const family = materialize(
  defineDocumentModelFamily({
    versions: [environmentV1],
    upgradeManifest: declaredUpgradeManifest,
  }),
);

export const EnvironmentV1 = family.at(1);

export const Environment = EnvironmentV1;

export const environmentUpgradeManifest = family.upgradeManifest;

export {
  statusOf,
  type EnvironmentState,
  type EnvironmentStatus,
} from "./status.js";
export * from "./patterns.js";
