/**
 * The Releases document model, `vetra-labs/releases`. Each version is a named
 * export, and `Releases` is the latest one.
 */
import { defineDocumentModelFamily, materialize } from "document-model";
import { releasesUpgradeManifest as declaredUpgradeManifest } from "./upgrades/index.js";
import { releasesV1 } from "./v1/index.js";

const family = materialize(
  defineDocumentModelFamily({
    versions: [releasesV1],
    upgradeManifest: declaredUpgradeManifest,
  }),
);

export const ReleasesV1 = family.at(1);

export const Releases = ReleasesV1;

export const releasesUpgradeManifest = family.upgradeManifest;

export const RELEASES_DOCUMENT_TYPE = "vetra-labs/releases";

export const { recordVersion, addImage, addInstaller, markVersionRemoved } =
  Releases.actions;

/** The global state of the latest version of the Releases document. */
export type ReleasesState = ReturnType<
  typeof Releases.utils.createDocument
>["state"]["global"];
export type ReleaseVersion = ReleasesState["versions"][number];
export type ReleaseImage = ReleaseVersion["images"][number];
export type ReleaseInstaller = ReleaseVersion["installers"][number];
