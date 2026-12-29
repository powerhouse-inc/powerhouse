/**
 * The Connection document model. Each version is a named export, and
 * `Connection` is the latest one.
 */
import { defineDocumentModelFamily, materialize } from "document-model";
import { connectionUpgradeManifest as declaredUpgradeManifest } from "./upgrades/index.js";
import { connectionV1 } from "./v1/index.js";

const family = materialize(
  defineDocumentModelFamily({
    versions: [connectionV1],
    upgradeManifest: declaredUpgradeManifest,
  }),
);

export const ConnectionV1 = family.at(1);

export const Connection = ConnectionV1;

export const connectionUpgradeManifest = family.upgradeManifest;

export * from "./v1/reactor-connection.js";
