/**
 * The Brand Sheet document model. Each version is a named export, and
 * `BrandSheet` is the latest one.
 */
import { defineDocumentModelFamily, materialize } from "document-model";
import { brandSheetUpgradeManifest as declaredUpgradeManifest } from "./upgrades/index.js";
import { brandSheetV1 } from "./v1/index.js";

const family = materialize(
  defineDocumentModelFamily({
    versions: [brandSheetV1],
    upgradeManifest: declaredUpgradeManifest,
  }),
);

export const BrandSheetV1 = family.at(1);

export const BrandSheet = BrandSheetV1;

export const brandSheetUpgradeManifest = family.upgradeManifest;
