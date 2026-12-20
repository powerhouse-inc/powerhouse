/**
 * The Problem Sheet document model. Each version is a named export, and
 * `ProblemSheet` is the latest one.
 */
import { defineDocumentModelFamily, materialize } from "document-model";
import { problemSheetUpgradeManifest as declaredUpgradeManifest } from "./upgrades/index.js";
import { problemSheetV1 } from "./v1/index.js";

const family = materialize(
  defineDocumentModelFamily({
    versions: [problemSheetV1],
    upgradeManifest: declaredUpgradeManifest,
  }),
);

export const ProblemSheetV1 = family.at(1);

export const ProblemSheet = ProblemSheetV1;

export const problemSheetUpgradeManifest = family.upgradeManifest;
