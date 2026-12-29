import {
  defineDocumentModel,
  defineDocumentModelFamily,
  materialize,
  ph,
} from "document-model";

const fields = {
  shipmentId: ph.String({ required: true }),
  arrivedAt: ph.String({ required: true }),
};
const Arrival = ph.object("ShipmentArrival", { fields });
const model = defineDocumentModel({
  id: "depot/work-order",
  name: "Work Order",
  description: "Incoming parts.",
  extension: ".work-order",
  version: 1,
  author: { name: "Depot", website: null },
  scopes: {
    global: {
      schema: ph.object("WorkOrderState", {
        fields: {
          arrivals: ph.list(ph.ref(Arrival, { required: true }), {
            required: true,
          }),
        },
      }),
      initialValue: { arrivals: [] },
    },
  },
});
const deliveries = model.module("deliveries", {
  operations: ({ global }) => ({
    recordArrival: global({
      input: fields,
      reduce(state, input) {
        state.arrivals.push({ ...input });
      },
    }),
  }),
});
export const WorkOrder = materialize(
  defineDocumentModelFamily({
    versions: [model.version({ modules: [deliveries] })],
    upgradeManifest: {
      documentType: "depot/work-order",
      latestVersion: 1,
      supportedVersions: [1] as const,
      upgrades: {},
    },
  }),
).at(1);
