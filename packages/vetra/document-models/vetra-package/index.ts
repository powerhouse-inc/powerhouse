/**
 * The Vetra Package document model. Each version is a named export, and
 * `VetraPackage` is the latest one.
 */
import { defineDocumentModelFamily, materialize } from "document-model";
import { vetraPackageUpgradeManifest as declaredUpgradeManifest } from "./upgrades/index.js";
import { vetraPackageV1 } from "./v1/index.js";
import { vetraPackageV2 } from "./v2/index.js";

const family = materialize(
  defineDocumentModelFamily({
    versions: [vetraPackageV1, vetraPackageV2],
    upgradeManifest: declaredUpgradeManifest,
  }),
);

export const VetraPackageV1 = family.at(1);

export const VetraPackageV2 = family.at(2);

export const VetraPackage = VetraPackageV2;

export const vetraPackageUpgradeManifest = family.upgradeManifest;
