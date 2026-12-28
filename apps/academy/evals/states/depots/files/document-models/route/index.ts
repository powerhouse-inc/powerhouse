import {
  defineDocumentModel,
  defineDocumentModelFamily,
  materialize,
  ph,
} from "document-model";

const fields = {
  id: ph.OID({ required: true }),
  address: ph.String({ required: true }),
  window: ph.String({ required: true }),
};
const Stop = ph.object("RouteStop", { fields });
const model = defineDocumentModel({
  id: "dispatch/route",
  name: "Route",
  version: 1,
  description: "Stops in visit order.",
  extension: ".route",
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
const InvalidStop = ph.error("InvalidStop", {
  description: "Missing address or duplicate job.",
});
const stops = model.module("stops", {
  operations: ({ global }) => ({
    addStop: global({
      input: fields,
      errors: [InvalidStop],
      reduce(state, input, { errors }) {
        if (!input.address.trim())
          throw new errors.InvalidStop("Supply a street address.");
        if (state.stops.some((stop) => stop.id === input.id))
          throw new errors.InvalidStop("Stop already scheduled.");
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
