/**
 * The Subgraph Module document model. Each version is a named export, and
 * `SubgraphModule` is the latest one.
 */
import { defineDocumentModelFamily, materialize } from "document-model";
import { subgraphModuleUpgradeManifest as declaredUpgradeManifest } from "./upgrades/index.js";
import { subgraphModuleV1 } from "./v1/index.js";

const family = materialize(
  defineDocumentModelFamily({
    versions: [subgraphModuleV1],
    upgradeManifest: declaredUpgradeManifest,
  }),
);

export const SubgraphModuleV1 = family.at(1);

export const SubgraphModule = SubgraphModuleV1;

export const subgraphModuleUpgradeManifest = family.upgradeManifest;
