import { ph } from "document-model";
import { connectionModel, ConnectionStatus } from "../definition.js";

export const connectionHealth = connectionModel.module("health", {
  description: "Connection health, written by connector checks.",
  operations: ({ global }) => ({
    recordCheckResult: global({
      description:
        "Records the outcome of a connection check, including revocation.",
      input: {
        status: ph.ref(ConnectionStatus, { required: true }),
        checkedAt: ph.DateTime({ required: true }),
        error: ph.String(),
      },
      reduce(state, input) {
        state.status = input.status;
        state.lastCheckedAt = input.checkedAt;
        state.lastError = input.error || null;
      },
    }),
  }),
});
