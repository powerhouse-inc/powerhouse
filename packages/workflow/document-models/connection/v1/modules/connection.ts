import { ph } from "document-model";
import { connectionModel, ConnectionAuthType } from "../definition.js";
import { ReservedConnectorError } from "../errors.js";
import {
  defaultReactorConnectionConfig,
  isReactorConnectorId,
} from "../reactor-connection.js";

export const connectionConnection = connectionModel.module("connection", {
  description: "Connection identity and connector binding.",
  operations: ({ global }) => ({
    setConnectionName: global({
      description: "Sets the connection's display name.",
      input: { name: ph.String({ required: true }) },
      reduce(state, input) {
        state.name = input.name;
      },
    }),
    setConnector: global({
      description:
        "Binds the connection to a connector and auth kind; resets status to UNCONFIGURED. REACTOR goes only with the reserved reactor connector id.",
      input: {
        connectorId: ph.String({ required: true }),
        authType: ph.ref(ConnectionAuthType, { required: true }),
      },
      errors: [ReservedConnectorError],
      reduce(state, input) {
        const reactor = input.authType === "REACTOR";
        if (reactor !== isReactorConnectorId(input.connectorId)) {
          throw new ReservedConnectorError(
            "The reactor connector id goes only with authType REACTOR",
          );
        }
        const rebinding = input.connectorId !== state.connectorId;
        state.connectorId = input.connectorId;
        state.authType = input.authType;
        state.status = "UNCONFIGURED";
        // A different connector invalidates the old one's config/secrets/health;
        // a same-connector call (e.g. re-declaring authType) leaves them alone.
        if (rebinding) {
          state.config = reactor ? defaultReactorConnectionConfig() : {};
          state.secretRefs = [];
          state.accountLabel = null;
          state.lastCheckedAt = null;
          state.lastError = null;
        }
      },
    }),
    setAccountLabel: global({
      description: "Sets or clears the display-only account label.",
      input: { accountLabel: ph.String() },
      reduce(state, input) {
        state.accountLabel = input.accountLabel || null;
      },
    }),
  }),
});
