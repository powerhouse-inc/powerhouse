/**
 * Version 1 of the Releases document: what a package has published. One per
 * app drive, filed under `build`. Labs records each version, the images its
 * workflow pushed and the installers it uploaded; it never holds a secret.
 */
import { defineDocumentModel, ph } from "document-model";

export const ReleasesImage = ph.object("Image", {
  fields: {
    repository: ph.String({ required: true }),
    tag: ph.String({ required: true }),
    digest: ph.String({ required: true }),
    sizeBytes: ph.Int(),
    pushedAt: ph.DateTime({ required: true }),
  },
});

export const ReleasesInstaller = ph.object("Installer", {
  fields: {
    name: ph.String({ required: true }),
    os: ph.String({ required: true }),
    arch: ph.String({ required: true }),
    kind: ph.String({ required: true }),
    sizeBytes: ph.Int({ required: true }),
    sha256: ph.String({ required: true }),
    uploadedAt: ph.DateTime({ required: true }),
    updater: ph.Boolean({ required: true }),
  },
});

export const ReleasesVersion = ph.object("Version", {
  fields: {
    version: ph.String({ required: true }),
    publishedAt: ph.DateTime({ required: true }),
    commit: ph.String(),
    removedAt: ph.DateTime(),
    images: ph.list(ph.ref(ReleasesImage, { required: true }), {
      required: true,
    }),
    installers: ph.list(ph.ref(ReleasesInstaller, { required: true }), {
      required: true,
    }),
  },
});

export const releasesModel = defineDocumentModel({
  id: "vetra-labs/releases",
  name: "Releases",
  description:
    "The versions a package has published, with the images and installers of each.",
  extension: ".releases",
  version: 1,
  author: {
    name: "vetra-labs",
    website: null,
  },
  scopes: {
    global: {
      schema: ph.object("ReleasesState", {
        fields: {
          package: ph.String({
            description: "Null until the first version is recorded.",
          }),
          versions: ph.list(ph.ref(ReleasesVersion, { required: true }), {
            required: true,
            description: "Newest `publishedAt` first.",
          }),
        },
      }),
      initialValue: { package: null, versions: [] },
    },
  },
});
