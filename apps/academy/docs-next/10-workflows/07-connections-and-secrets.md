---
title: Connections and secrets
description: Declare what a piece signs in with, check a connection with `validate` and `getConnectionIdentifier`, read the credentials in an action, and create connection documents and secrets in Workflow Studio or through the API. Read it when a piece signs in to a service, or when a workflow needs credentials.
---

# Connections and secrets

A piece declares its sign-in as `auth`. A person fills in that form once, in a connection: a `powerhouse/connection` document. Each step that uses the piece names the connection. The runtime stores the secret fields encrypted, outside the document, and hands the piece the full value when a step runs.

## Declare the sign-in

`lib/auth.ts`, from `ph generate piece`, holds the declaration. `--auth custom` writes a form, and `--auth secret` writes one secret field:

```ts
// pieces/crm/lib/auth.ts
import { PieceAuth, Property } from "@powerhousedao/pieces-framework";

export const crmAuth = PieceAuth.CustomAuth({
  description: "An API token from Settings, Developer, in the CRM",
  required: true,
  props: {
    baseUrl: Property.ShortText({ displayName: "Base URL", required: true }),
    apiKey: PieceAuth.SecretText({ displayName: "API key", required: true }),
  },
});
```

- A secret field is `PieceAuth.SecretText`. Other fields use `Property`.
- Write the `description` for the person who fills in the form: where the value comes from, and what access it needs.
- The runtime runs `PieceAuth.SecretText`, `PieceAuth.CustomAuth`, `PieceAuth.BasicAuth`, and `PieceAuth.OAuth2` with the authorization code flow. It doesn't run OIDC, OAuth 2.0 client credentials, or a `CustomAuth` with `refresh`.

## Read the credentials

The value of `context.auth` in an action or a trigger depends on the auth type:

| Auth | `context.auth` |
| --- | --- |
| `CustomAuth` | `{ type: "CUSTOM_AUTH", props: { baseUrl, apiKey } }` |
| `SecretText` | `{ type: "SECRET_TEXT", secret_text: "..." }` |
| `BasicAuth` | `{ type: "BASIC_AUTH", username, password }` |
| `PieceAuth.None()` | `undefined` |

## Check a connection

Add `validate` and `getConnectionIdentifier` to the auth. The scaffold has both, commented out. Both receive the flat value: for `CustomAuth`, the props themselves; for `SecretText`, the string.

```ts
// pieces/crm/lib/auth.ts, in PieceAuth.CustomAuth({ ... })
validate: async ({ auth }) => {
  try {
    await ping(auth.baseUrl, auth.apiKey);
    return { valid: true };
  } catch (error) {
    return { valid: false, error: String(error) };
  }
},
getConnectionIdentifier: async ({ auth }) => (await me(auth.baseUrl, auth.apiKey)).email,
```

`ping` and `me` stand for your own calls to the service. A check runs `validate` and stores the result on the connection: `status` `OK` or `ERROR`, and `lastError`. When the check passes, it runs `getConnectionIdentifier` and stores the string as `accountLabel`, which Connect shows. A thrown error or `undefined` keeps the old label. Without `validate`, a check passes once the credentials resolve.

## Create a connection in Workflow Studio

1. In Workflow Studio, click **New connection**, or choose to create one from a step's connection field.
2. Choose the piece, when the step's field hasn't chosen it, and fill in the form.
3. Check the connection.

Studio stores the secret fields as secrets and writes their references into the document.

## Create a connection with the API

A connection document holds:

| Field | Value |
| --- | --- |
| `connectorId` | The piece id, such as `@acme/piece-crm`. A step of another piece can't use the connection. |
| `authType` | `CUSTOM_AUTH`, `SECRET_TEXT`, `BASIC_AUTH`, `OAUTH2` or `NONE`. `REACTOR` makes a reactor connection. |
| `config` | The fields that aren't secret, by field name. |
| `secretRefs` | One `{ id, name, ref }` for each secret field. |

To build one:

1. Create the `powerhouse/connection` document.
2. Dispatch `SET_CONNECTION_NAME`, then `SET_CONNECTOR` with `connectorId` and `authType`, then `SET_CONFIG` with `config`.
3. For each secret field, call the `createSecret` mutation with the value and the connection's id as `documentId`. It returns a `ref`.
4. Dispatch `SET_SECRET_REF` with an `id` you choose, the field's `name` and the `ref`.
5. Call `checkConnection(connectionId)`.

`name` in a secret reference must equal the field name in the piece's auth, such as `apiKey`. The runtime merges `config` and the secrets by name into `context.auth.props`. A name that matches no field is missing at run time, and the step fails to sign in.

```graphql
mutation {
  workflowRuntime {
    createSecret(value: "sk-...", label: "CRM production", documentId: "<connection id>") {
      ref
    }
  }
}
```

A secret belongs to the document you created it for. Another document can't use its `ref`. No API returns the value. `rotateSecret` replaces the value behind a `ref`, and `deleteSecret` destroys it. Only the user who created a secret can rotate or delete it, while that user can still write the document. A workflow variable of the type `SECRET` holds a `ref` too, created with the workflow's id.

## Sign in with OAuth 2.0

For an `OAuth2` piece, register the URL that the `oauthRedirectUri` query returns with the provider. The connection's `config` holds `client_id`, and its secret references hold `client_secret`. Workflow Studio opens the sign-in. Through the API, `startOAuth(connectionId)` returns the provider's `authorizationUrl`. The runtime stores the tokens as a secret on the connection and refreshes them before they expire.

The runtime encrypts secrets with `PH_WORKFLOWS_SECRETS_MASTER_KEY`. See [Turn on workflows](02-turn-on-workflows.md#settings-for-a-deployment).
