import { ph } from "document-model";
import { workOrderModel } from "../definition.js";

export const workOrderSupplies = workOrderModel.module("supplies", {
  operations: ({ global }) => ({
    assignTechnician: global({
      input: { name: ph.String({ required: true }) },
      reduce(state, { name }) {
        state.technician = name;
      },
    }),
  }),
});
