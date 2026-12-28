import { ph } from "document-model";
import { invoiceModel, Line } from "../definition.js";
import { LineAlreadyExists, LineNotFound } from "../errors.js";

export const invoiceLines = invoiceModel.module("lines", {
  operations: ({ global }) => ({
    addLine: global({
      input: ph.input({ fields: Line.fields }),
      errors: {
        LineAlreadyExists: {
          code: "DUPLICATE_LINE",
          description: "This line is already on the invoice.",
        },
      } as never,
      reduce(state, input) {
        if (state.lines.some((line) => line.id === input.id)) {
          throw new LineAlreadyExists("Duplicate line " + input.id);
        }
        state.lines.push({ id: input.id, cents: input.cents });
      },
    }),
    removeLine: global({
      input: ph.input({ fields: { id: ph.OID({ required: true }) } }),
      errors: {
        LineNotFound: {
          code: "UNKNOWN_LINE",
          description: "No line has that ID.",
        },
      } as never,
      reduce(state, { id }) {
        const index = state.lines.findIndex((line) => line.id === id);
        if (index < 0) throw new LineNotFound("No line " + id);
        state.lines.splice(index, 1);
      },
    }),
  }),
});
