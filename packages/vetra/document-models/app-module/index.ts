/**
 * The App Module document model. Each version is a named export, and
 * `AppModule` is the latest one.
 */
import { defineDocumentModelFamily, materialize } from "document-model";
import { appModuleUpgradeManifest as declaredUpgradeManifest } from "./upgrades/index.js";
import { appModuleV1 } from "./v1/index.js";

const family = materialize(
  defineDocumentModelFamily({
    versions: [appModuleV1],
    upgradeManifest: declaredUpgradeManifest,
  }),
);

export const AppModuleV1 = family.at(1);

export const AppModule = AppModuleV1;

export const appModuleUpgradeManifest = family.upgradeManifest;
