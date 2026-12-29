/**
 * The Workflow document model. Each version is a named export, and
 * `Workflow` is the latest one.
 */
import { defineDocumentModelFamily, materialize } from "document-model";
import { workflowUpgradeManifest as declaredUpgradeManifest } from "./upgrades/index.js";
import { workflowV1 } from "./v1/index.js";

const family = materialize(
  defineDocumentModelFamily({
    versions: [workflowV1],
    upgradeManifest: declaredUpgradeManifest,
  }),
);

export const WorkflowV1 = family.at(1);

export const Workflow = WorkflowV1;

export const workflowUpgradeManifest = family.upgradeManifest;
