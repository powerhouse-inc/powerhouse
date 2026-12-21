/**
 * The Feature document model. Each version is a named export, and
 * `Feature` is the latest one.
 */
import { defineDocumentModelFamily, materialize } from "document-model";
import { featureUpgradeManifest as declaredUpgradeManifest } from "./upgrades/index.js";
import { featureV1 } from "./v1/index.js";

const family = materialize(
  defineDocumentModelFamily({
    versions: [featureV1],
    upgradeManifest: declaredUpgradeManifest,
  }),
);

export const FeatureV1 = family.at(1);

export const Feature = FeatureV1;

export const featureUpgradeManifest = family.upgradeManifest;
