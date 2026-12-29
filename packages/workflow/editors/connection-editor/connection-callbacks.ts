// The document side of ConnectionForm: form callbacks mapped onto connection
// actions. Shared by this editor and the workflow editor's create modal.
import type { DocumentDispatch } from "@powerhousedao/reactor-browser";
import { generateId } from "document-model";
import {
  defaultReactorConnectionConfig,
  parseReactorConnectionConfig,
  REACTOR_CONNECTOR_ID,
  Connection,
} from "document-models/connection";
import type { ConnectionCallbacks } from "./connection-form.js";
import {
  connectorIdForPiece,
  planFromAuth,
  UNKNOWN_AUTH,
} from "./piece-auth.js";
import type { ActionOf, GlobalStateOf } from "document-model";

type ConnectionAction = ActionOf<typeof Connection>;
type ConnectionState = GlobalStateOf<typeof Connection>;

export function connectionCallbacks(
  state: ConnectionState,
  dispatch: DocumentDispatch<ConnectionAction>,
): ConnectionCallbacks {
  return {
    setName: (name) => {
      dispatch(Connection.actions.setConnectionName({ name }));
      dispatch(Connection.actions.setName(name));
    },
    pickPiece: (piece) => {
      const plan = planFromAuth(piece.auth);
      // An auth type this runtime doesn't know is never stored as another.
      if (plan.authType === UNKNOWN_AUTH) return;
      dispatch(
        Connection.actions.setConnector({
          connectorId: connectorIdForPiece(piece.name),
          authType: plan.authType,
        }),
      );
    },
    // Same connector, another sign-in method: only the fields the new method
    // asks for survive, so a SECRET_TEXT never carries a CUSTOM_AUTH token.
    setAuthType: (authType, keep) => {
      dispatch(
        Connection.actions.setConnector({
          connectorId: state.connectorId,
          authType,
        }),
      );
      for (const name of Object.keys(configFields(state.config))) {
        if (!keep.config.includes(name)) {
          dispatch(Connection.actions.removeConfigValue({ name }));
        }
      }
      for (const ref of state.secretRefs) {
        if (!keep.secrets.includes(ref.name)) {
          dispatch(Connection.actions.removeSecretRef({ id: ref.id }));
        }
      }
    },
    // One field per write, so a second edit before the echo keeps the first.
    setConfigValue: (name, value) => {
      dispatch(
        value === undefined
          ? Connection.actions.removeConfigValue({ name })
          : Connection.actions.setConfigValue({ name, value }),
      );
    },
    setSecretRef: (name, ref) => {
      const existing = state.secretRefs.find((entry) => entry.name === name);
      dispatch(
        Connection.actions.setSecretRef({
          id: existing?.id ?? generateId(),
          name,
          ref,
        }),
      );
    },
    removeSecretRef: (name) => {
      const existing = state.secretRefs.find((entry) => entry.name === name);
      if (existing)
        dispatch(Connection.actions.removeSecretRef({ id: existing.id }));
    },
    setStatus: (status) => {
      dispatch(
        Connection.actions.recordCheckResult({
          status,
          checkedAt: new Date().toISOString(),
        }),
      );
    },
    // Nothing to fill in, so it is ready once picked.
    pickReactor: () => {
      dispatch(
        Connection.actions.setConnector({
          connectorId: REACTOR_CONNECTOR_ID,
          authType: "REACTOR",
        }),
      );
      dispatch(
        Connection.actions.setConfig({
          config: defaultReactorConnectionConfig(),
        }),
      );
      dispatch(
        Connection.actions.recordCheckResult({
          status: "OK",
          checkedAt: new Date().toISOString(),
        }),
      );
    },
    setReactorAccess: (access) => {
      if (parseReactorConnectionConfig(state.config).ok) {
        dispatch(
          access === "read"
            ? Connection.actions.setConfigValue({
                name: "access",
                value: "read",
              })
            : Connection.actions.removeConfigValue({ name: "access" }),
        );
      } else {
        // An invalid config can't take one field; replace it whole.
        dispatch(
          Connection.actions.setConfig({
            config: {
              ...defaultReactorConnectionConfig(),
              ...(access === "read" ? { access } : {}),
            },
          }),
        );
      }
      if (state.status === "UNCONFIGURED") {
        dispatch(
          Connection.actions.recordCheckResult({
            status: "OK",
            checkedAt: new Date().toISOString(),
          }),
        );
      }
    },
  };
}

function configFields(config: unknown): Record<string, unknown> {
  return config !== null && typeof config === "object" && !Array.isArray(config)
    ? (config as Record<string, unknown>)
    : {};
}
