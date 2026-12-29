/**
 * The Processor Module document model. Each version is a named export, and
 * `ProcessorModule` is the latest one.
 */
import { defineDocumentModelFamily, materialize } from "document-model";
import { processorModuleUpgradeManifest as declaredUpgradeManifest } from "./upgrades/index.js";
import { processorModuleV1 } from "./v1/index.js";

const family = materialize(
  defineDocumentModelFamily({
    versions: [processorModuleV1],
    upgradeManifest: declaredUpgradeManifest,
  }),
);

export const ProcessorModuleV1 = family.at(1);

export const ProcessorModule = ProcessorModuleV1;

export const processorModuleUpgradeManifest = family.upgradeManifest;
