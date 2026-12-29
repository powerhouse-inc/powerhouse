/**
 * The Reactor Group document model. Each version is a named export, and
 * `ReactorGroup` is the latest one.
 */
import { defineDocumentModelFamily, materialize } from "document-model";
import { reactorGroupUpgradeManifest as declaredUpgradeManifest } from "./upgrades/index.js";
import { reactorGroupV1 } from "./v1/index.js";

const family = materialize(
  defineDocumentModelFamily({
    versions: [reactorGroupV1],
    upgradeManifest: declaredUpgradeManifest,
  }),
);

export const ReactorGroupV1 = family.at(1);

export const ReactorGroup = ReactorGroupV1;

export const reactorGroupUpgradeManifest = family.upgradeManifest;
