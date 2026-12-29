/**
 * The Work Breakdown Structure document model. Each version is a named export, and
 * `WorkBreakdownStructure` is the latest one.
 */
import { defineDocumentModelFamily, materialize } from "document-model";
import { workBreakdownStructureUpgradeManifest as declaredUpgradeManifest } from "./upgrades/index.js";
import { workBreakdownStructureV1 } from "./v1/index.js";

const family = materialize(
  defineDocumentModelFamily({
    versions: [workBreakdownStructureV1],
    upgradeManifest: declaredUpgradeManifest,
  }),
);

export const WorkBreakdownStructureV1 = family.at(1);

export const WorkBreakdownStructure = WorkBreakdownStructureV1;

export const workBreakdownStructureUpgradeManifest = family.upgradeManifest;
