// The actions that turn a new powerhouse/connection document into a REACTOR
// connection, read-only for a block that only reads.
import { Connection, REACTOR_CONNECTOR_ID } from "document-models/connection";

export function newReactorConnectionActions(
  name: string,
  requireReactor: "read" | "write",
) {
  return [
    Connection.actions.setConnectionName({ name }),
    Connection.actions.setName(name),
    Connection.actions.setConnector({
      connectorId: REACTOR_CONNECTOR_ID,
      authType: "REACTOR",
    }),
    Connection.actions.setConfig({
      config:
        requireReactor === "read"
          ? { endpoint: "local", access: "read" }
          : { endpoint: "local" },
    }),
    // Nothing to fill in, so it is ready as made.
    Connection.actions.recordCheckResult({
      status: "OK",
      checkedAt: new Date().toISOString(),
    }),
  ];
}
