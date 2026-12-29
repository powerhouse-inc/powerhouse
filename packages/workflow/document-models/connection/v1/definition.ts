/**
 * Version 1 of the Connection document model: its metadata, state types and initial
 * state.
 */
import { defineDocumentModel, ph } from "document-model";

export const ConnectionAuthType = ph.enum("ConnectionAuthType", {
  values: [
    "SECRET_TEXT",
    "BASIC_AUTH",
    "CUSTOM_AUTH",
    "OAUTH2",
    "OIDC",
    "NONE",
    {
      name: "REACTOR",
      description:
        "Reactor access for a piece's ctx.reactor; any piece may bind it.",
    },
  ],
});

export const ConnectionStatus = ph.enum("ConnectionStatus", {
  values: ["UNCONFIGURED", "OK", "ERROR", "REVOKED"],
});

export const SecretRef = ph.object("SecretRef", {
  fields: {
    id: ph.OID({ required: true }),
    name: ph.String({
      required: true,
      description:
        "Matches an auth property name in the connector's config schema.",
    }),
    ref: ph.String({
      required: true,
      description:
        "Opaque handle into the host secret provider. Not the secret.",
    }),
  },
});

export const ReactorConnectionConfig = ph.object("ReactorConnectionConfig", {
  description: "Config of a REACTOR connection. It holds no secrets.",
  fields: {
    endpoint: ph.String({
      required: true,
      description:
        "Which reactor the connection reaches; 'local' is the only value.",
    }),
    access: ph.String({
      description:
        "'read' limits the connection to reads; absent allows what the step declares.",
    }),
  },
});

export const ConnectionState = ph.object("ConnectionState", {
  fields: {
    name: ph.String({ required: true }),
    connectorId: ph.String({
      required: true,
      description: "Fully-qualified connector id: '@acme/connector-imap#imap'.",
    }),
    authType: ph.ref(ConnectionAuthType, {
      required: true,
      description:
        "Activepieces auth kind, so a piece's PieceAuth maps directly.",
    }),
    config: ph.Unknown({
      required: true,
      description:
        "Non-secret configuration, validated against the connector's auth schema; a ReactorConnectionConfig for REACTOR.",
    }),
    secretRefs: ph.list(ph.ref(SecretRef, { required: true }), {
      required: true,
      description:
        "Secret handles; values never appear in state, operations, or the run journal.",
    }),
    status: ph.ref(ConnectionStatus, { required: true }),
    lastCheckedAt: ph.DateTime(),
    lastError: ph.String(),
    accountLabel: ph.String({
      description:
        "Populated by the connector's own metadata call. Display only.",
    }),
  },
});

export const connectionModel = defineDocumentModel({
  id: "powerhouse/connection",
  name: "Connection",
  description:
    "A configured connector instance: auth kind, non-secret config and secret handles, shared by many workflows.",
  extension: ".conn",
  version: 1,
  author: { name: "Powerhouse", website: "https://www.powerhouse.inc" },
  scopes: {
    auxiliaryTypes: [ReactorConnectionConfig],
    global: {
      schema: ConnectionState,
      initialValue: {
        name: "",
        connectorId: "",
        authType: "NONE",
        config: {},
        secretRefs: [],
        status: "UNCONFIGURED",
        lastCheckedAt: null,
        lastError: null,
        accountLabel: null,
      },
    },
  },
});
