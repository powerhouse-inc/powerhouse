/**
 * The Agent document model, `powerhouse/agent`. Each version is a named
 * export, and `Agent` is the latest one. The document and action types are
 * `DocumentOf<typeof Agent>` and `ActionOf<typeof Agent>` from `document-model`.
 */
import { defineDocumentModelFamily, materialize } from "document-model";
import { agentUpgradeManifest as declaredUpgradeManifest } from "./upgrades/index.js";
import { agentV1 } from "./v1/index.js";

const family = materialize(
  defineDocumentModelFamily({
    versions: [agentV1],
    upgradeManifest: declaredUpgradeManifest,
  }),
);

export const AgentV1 = family.at(1);

export const Agent = AgentV1;

export const agentUpgradeManifest = family.upgradeManifest;

export { AGENT_ID_PATTERN } from "./v1/definition.js";
export { missingForConfirm } from "./v1/modules/base-operations.js";
