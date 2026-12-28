import { defineDocumentModel, ph } from "document-model";

const fields = {
  id: ph.OID({ required: true }),
  miles: ph.Int({ required: true }),
};
const trip = ph.object("MileageTrip", { fields });
const log = defineDocumentModel({
  id: "fleet/mileage-log",
  name: "Mileage Log",
  extension: ".mileage",
  description: "Travel for expense reimbursement.",
  version: 1,
  author: { name: "Fleet", website: null },
  scopes: {
    global: {
      schema: ph.object("MileageLogState", {
        fields: {
          trips: ph.list(ph.ref(trip, { required: true }), { required: true }),
        },
      }),
      initialValue: { trips: [] },
    },
  },
});

const trips = log.module("trips", {
  operations: ({ global }) => ({
    recordTrip: global({
      input: ph.input({ fields }),
      reduce(state, { id, miles }) {
        state.trips.push({ id, miles });
      },
    }),
  }),
});

export const mileageLogV1 = log.version({ modules: [trips] });
