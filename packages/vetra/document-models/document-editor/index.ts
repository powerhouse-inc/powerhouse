/**
 * The Document Editor document model. Each version is a named export, and
 * `DocumentEditor` is the latest one.
 */
import { defineDocumentModelFamily, materialize } from "document-model";
import { documentEditorUpgradeManifest as declaredUpgradeManifest } from "./upgrades/index.js";
import { documentEditorV1 } from "./v1/index.js";

const family = materialize(
  defineDocumentModelFamily({
    versions: [documentEditorV1],
    upgradeManifest: declaredUpgradeManifest,
  }),
);

export const DocumentEditorV1 = family.at(1);

export const DocumentEditor = DocumentEditorV1;

export const documentEditorUpgradeManifest = family.upgradeManifest;
