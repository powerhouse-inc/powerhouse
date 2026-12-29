import {
  defineDocumentModel,
  defineDocumentModelFamily,
  materialize,
  ph,
} from "document-model";

const fields = {
  proposalId: ph.PHID({ required: true }),
  number: ph.String({ required: true }),
  submittedAt: ph.String({ required: true }),
};
const Entry = ph.object("RegisterEntry", { fields });
const model = defineDocumentModel({
  id: "grants/board-register",
  name: "Board Register",
  description: "Proposal submissions and agendas.",
  extension: ".board-register",
  version: 1,
  author: { name: "Board", website: null },
  scopes: {
    global: {
      schema: ph.object("BoardRegisterState", {
        fields: {
          entries: ph.list(ph.ref(Entry, { required: true }), {
            required: true,
          }),
          lastAgenda: ph.String(),
        },
      }),
      initialValue: { entries: [], lastAgenda: null },
    },
  },
});
const entries = model.module("entries", {
  operations: ({ global }) => ({
    appendEntry: global({
      input: fields,
      reduce(state, entry) {
        state.entries.push({ ...entry });
      },
    }),
    submit: global({
      input: { number: ph.String({ required: true }) },
      reduce(state, { number }) {
        state.lastAgenda = number;
      },
    }),
  }),
});
export const BoardRegister = materialize(
  defineDocumentModelFamily({
    versions: [model.version({ modules: [entries] })],
    upgradeManifest: {
      documentType: "grants/board-register",
      latestVersion: 1,
      supportedVersions: [1] as const,
      upgrades: {},
    },
  }),
).at(1);
