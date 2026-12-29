import {
  defineDocumentModel,
  defineDocumentModelFamily,
  materialize,
  ph,
} from "document-model";

const model = defineDocumentModel({
  id: "grants/proposal",
  name: "Proposal",
  description: "An application for a grant.",
  extension: ".proposal",
  version: 1,
  author: { name: "Board", website: null },
  scopes: {
    global: {
      schema: ph.object("ProposalState", {
        fields: { title: ph.String(), number: ph.String() },
      }),
      initialValue: { title: null, number: null },
    },
    local: {
      schema: ph.object("ProposalLocalState", {
        fields: { bookmark: ph.String() },
      }),
      initialValue: { bookmark: null },
    },
  },
});
const review = model.module("review", {
  operations: ({ global, local }) => ({
    editDraft: global({
      input: { title: ph.String({ required: true }) },
      reduce(state, { title }) {
        state.title = title;
      },
    }),
    submit: global({
      input: { number: ph.String({ required: true }) },
      reduce(state, { number }) {
        state.number = number;
      },
    }),
    bookmark: local({
      input: { section: ph.String({ required: true }) },
      reduce(state, { section }) {
        state.bookmark = section;
      },
    }),
  }),
});
export const Proposal = materialize(
  defineDocumentModelFamily({
    versions: [model.version({ modules: [review] })],
    upgradeManifest: {
      documentType: "grants/proposal",
      latestVersion: 1,
      supportedVersions: [1] as const,
      upgrades: {},
    },
  }),
).at(1);
