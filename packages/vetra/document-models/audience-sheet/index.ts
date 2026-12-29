/**
 * The Audience Sheet document model. Each version is a named export, and
 * `AudienceSheet` is the latest one.
 */
import { defineDocumentModelFamily, materialize } from "document-model";
import { audienceSheetUpgradeManifest as declaredUpgradeManifest } from "./upgrades/index.js";
import { audienceSheetV1 } from "./v1/index.js";

const family = materialize(
  defineDocumentModelFamily({
    versions: [audienceSheetV1],
    upgradeManifest: declaredUpgradeManifest,
  }),
);

export const AudienceSheetV1 = family.at(1);

export const AudienceSheet = AudienceSheetV1;

export const audienceSheetUpgradeManifest = family.upgradeManifest;
