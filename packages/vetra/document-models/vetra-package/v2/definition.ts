/**
 * Version 2 of the Vetra Package document model: its metadata, its state
 * types and its operations' inputs. Migrated from the stored specification by
 * ph migrate; with the modules, this file is now the model's source of truth.
 */
import { defineDocumentModel, ph } from "document-model";

export const Author = ph.object("Author", {
  description: "Author/maintainer of the Vetra Package.",
  fields: {
    name: ph.String({
      description: "Display name of the author or organization.",
    }),
    website: ph.URL({ description: "Author's website URL." }),
  },
});

export const Keyword = ph.object("Keyword", {
  description: "A single search keyword attached to the package.",
  fields: {
    id: ph.OID({
      required: true,
      description:
        "Stable identifier for the keyword entry; used to remove it.",
    }),
    label: ph.String({
      required: true,
      description: "Display label for the keyword (e.g. 'invoicing', 'defi').",
    }),
  },
});

export const VetraPackageState = ph.object("VetraPackageState", {
  description:
    "Package metadata used to publish a Vetra Reactor Package to npm and surface\nit inside Connect/Switchboard. All fields are optional so a package can be\ncreated empty and filled in incrementally during development.",
  fields: {
    name: ph.String({
      description:
        "Human-readable package name (e.g. 'Pizza Plaza'). Distinct from the npm package id.",
    }),
    description: ph.String({
      description:
        "One-paragraph summary of what the package provides. Shown on package listing pages.",
    }),
    category: ph.String({
      description:
        "Free-form category label used to group packages in directories (e.g. 'Finance', 'Productivity').",
    }),
    author: ph.ref(Author, {
      required: true,
      description:
        "Author/maintainer information surfaced in the published package metadata.",
    }),
    keywords: ph.list(ph.ref(Keyword, { required: true }), {
      required: true,
      description:
        "Search keywords associated with the package. Each keyword has a stable id so it can be removed individually.",
    }),
    githubUrl: ph.URL({
      description: "Public source code URL (typically a GitHub repository).",
    }),
    npmUrl: ph.URL({
      description:
        "Published npm package URL. Set once the package has been released.",
    }),
    appDid: ph.String({
      description:
        "The founding did:key of the app this package is. Minted once at ph init, set once, never changed.",
    }),
  },
});

export const SetPackageNameInput = ph.input("SetPackageNameInput", {
  fields: { name: ph.String({ required: true }) },
});

export const SetPackageDescriptionInput = ph.input(
  "SetPackageDescriptionInput",
  { fields: { description: ph.String({ required: true }) } },
);

export const SetPackageCategoryInput = ph.input("SetPackageCategoryInput", {
  fields: { category: ph.String({ required: true }) },
});

export const SetPackageAuthorInput = ph.input("SetPackageAuthorInput", {
  fields: { name: ph.OID(), website: ph.URL() },
});

export const SetPackageAuthorNameInput = ph.input("SetPackageAuthorNameInput", {
  fields: { name: ph.String({ required: true }) },
});

export const SetPackageAuthorWebsiteInput = ph.input(
  "SetPackageAuthorWebsiteInput",
  { fields: { website: ph.URL({ required: true }) } },
);

export const AddPackageKeywordInput = ph.input("AddPackageKeywordInput", {
  fields: {
    id: ph.String({ required: true }),
    label: ph.String({ required: true }),
  },
});

export const RemovePackageKeywordInput = ph.input("RemovePackageKeywordInput", {
  fields: { id: ph.String({ required: true }) },
});

export const SetPackageGithubUrlInput = ph.input("SetPackageGithubUrlInput", {
  fields: { url: ph.URL({ required: true }) },
});

export const SetPackageNpmUrlInput = ph.input("SetPackageNpmUrlInput", {
  fields: { url: ph.URL({ required: true }) },
});

export const SetAppDidInput = ph.input("SetAppDidInput", {
  fields: { appDid: ph.String({ required: true }) },
});

export const vetraPackageModel = defineDocumentModel({
  id: "powerhouse/package",
  name: "Vetra Package",
  description:
    "Manifest for a Vetra Reactor Package: bundles the metadata (name, description, category, author, keywords, source links) used to publish and discover the package in the Powerhouse ecosystem. Create one Vetra Package document per project; the document models, editors, processors, and subgraphs you add to the project are registered against this package at build time.",
  extension: ".pkg",
  version: 2,
  author: { name: "Powerhouse", website: "https://powerhouse.inc" },

  scopes: {
    global: {
      schema: VetraPackageState,
      initialValue: {
        name: null,
        description: null,
        category: null,
        author: {
          name: null,
          website: null,
        },
        keywords: [],
        githubUrl: null,
        npmUrl: null,
        appDid: null,
      },
    },
  },
});
