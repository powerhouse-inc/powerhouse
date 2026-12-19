/**
 * The Todo document model. Each version is a named export, and `Todo` is the
 * latest one.
 */
import { defineDocumentModelFamily, materialize } from "document-model";
import { todoUpgradeManifest as declaredUpgradeManifest } from "./upgrades/index.js";
import { todoV1 } from "./v1/index.js";
import { todoV2 } from "./v2/index.js";

const family = materialize(
  defineDocumentModelFamily({
    versions: [todoV1, todoV2],
    upgradeManifest: declaredUpgradeManifest,
  }),
);

export const TodoV1 = family.at(1);

export const TodoV2 = family.at(2);

export const Todo = TodoV2;

export const todoUpgradeManifest = family.upgradeManifest;
