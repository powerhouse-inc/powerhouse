import { ph } from "document-model";
import { workOrderModel, DeliveryLineInput } from "../definition.js";
import { isPartCode } from "../../../../parts.js";
import { InvalidPartCode } from "../errors.js";

export const workOrderSupplies = workOrderModel.module("supplies", {
  operations: ({ global }) => ({
    assignTechnician: global({
      input: { name: ph.String({ required: true }) },
      reduce(state, { name }) {
        state.technician = name;
      },
    }),
    receiveDelivery: global({
      input: {
        number: ph.String({ required: true }),
        lines: ph.list(ph.ref(DeliveryLineInput, { required: true }), {
          required: true,
        }),
      },
      errors: [InvalidPartCode],
      reduce(state, input, { errors }) {
        if (input.lines.some((line) => !isPartCode(line.partCode))) {
          throw new errors.InvalidPartCode("Expected P- and five digits.");
        }
        state.deliveries.push({ number: input.number, lines: input.lines });
      },
    }),
  }),
});
