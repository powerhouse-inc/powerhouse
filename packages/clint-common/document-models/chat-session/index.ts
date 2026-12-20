/**
 * The ChatSession document model. Each version is a named export, and
 * `ChatSession` is the latest one.
 */
import { defineDocumentModelFamily, materialize } from "document-model";
import { chatSessionUpgradeManifest as declaredUpgradeManifest } from "./upgrades/index.js";
import { chatSessionV1 } from "./v1/index.js";

const family = materialize(
  defineDocumentModelFamily({
    versions: [chatSessionV1],
    upgradeManifest: declaredUpgradeManifest,
  }),
);

export const ChatSessionV1 = family.at(1);

export const ChatSession = ChatSessionV1;

export const chatSessionUpgradeManifest = family.upgradeManifest;

export { hasMessageContent, isFailedTurn } from "./v1/messages.js";
