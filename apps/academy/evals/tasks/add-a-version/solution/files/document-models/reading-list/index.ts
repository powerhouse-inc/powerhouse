/**
 * The Reading List document model. Each version is a named export, and
 * `ReadingList` is the latest one.
 */
import { defineDocumentModelFamily, materialize } from "document-model";
import { readingListUpgradeManifest as declaredUpgradeManifest } from "./upgrades/index.js";
import { readingListV1 } from "./v1/index.js";
import { readingListV2 } from "./v2/index.js";

const family = materialize(
  defineDocumentModelFamily({
    versions: [readingListV1, readingListV2],
    upgradeManifest: declaredUpgradeManifest,
  }),
);

export const ReadingListV1 = family.at(1);

export const ReadingListV2 = family.at(2);

export const ReadingList = ReadingListV2;

export const readingListUpgradeManifest = family.upgradeManifest;
