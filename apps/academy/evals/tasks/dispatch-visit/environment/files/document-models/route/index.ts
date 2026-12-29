import {
  defineDocumentModel,
  defineDocumentModelFamily,
  materialize,
  ph,
} from "document-model";

const fields = {
  jobId: ph.String({ required: true }),
  address: ph.String({ required: true }),
  window: ph.String({ required: true }),
};
const Stop = ph.object("RouteStop", { fields });
const model = defineDocumentModel({
  id: "dispatch/route",
  name: "Route",
  description: "Stops in visit order.",
  extension: ".route",
  version: 1,
  author: { name: "Dispatch", website: null },
  scopes: {
    global: {
      schema: ph.object("RouteState", {
        fields: {
          stops: ph.list(ph.ref(Stop, { required: true }), { required: true }),
        },
      }),
      initialValue: { stops: [] },
    },
  },
});
const stops = model.module("stops", {
  operations: ({ global }) => ({
    addStop: global({
      input: fields,
      reduce(state, input) {
        state.stops.push({ ...input });
      },
    }),
  }),
});
export const Route = materialize(
  defineDocumentModelFamily({
    versions: [model.version({ modules: [stops] })],
    upgradeManifest: {
      documentType: "dispatch/route",
      latestVersion: 1,
      supportedVersions: [1] as const,
      upgrades: {},
    },
  }),
).at(1);
