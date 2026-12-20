import { describe, expect, it } from "vitest";
import { Connection } from "../../index.js";

describe("connection scenarios", () => {
  it("configures a connection end to end", () => {
    let document = Connection.utils.createDocument();
    document = Connection.reducer(
      document,
      Connection.actions.setConnectionName({ name: "Ops Gotify" }),
    );
    document = Connection.reducer(
      document,
      Connection.actions.setConnector({
        connectorId: "@activepieces/piece-gotify#gotify",
        authType: "CUSTOM_AUTH",
      }),
    );
    document = Connection.reducer(
      document,
      Connection.actions.setConfig({
        config: { base_url: "https://gotify.example" },
      }),
    );
    document = Connection.reducer(
      document,
      Connection.actions.setSecretRef({
        id: "sr-1",
        name: "app_token",
        ref: "vault://ops/gotify",
      }),
    );
    document = Connection.reducer(
      document,
      Connection.actions.setAccountLabel({ accountLabel: "ops@example.com" }),
    );
    document = Connection.reducer(
      document,
      Connection.actions.recordCheckResult({
        status: "OK",
        checkedAt: "2026-09-01T12:00:00.000Z",
      }),
    );

    const state = document.state.global;
    expect(state.name).toBe("Ops Gotify");
    expect(state.connectorId).toBe("@activepieces/piece-gotify#gotify");
    expect(state.authType).toBe("CUSTOM_AUTH");
    expect(state.config).toEqual({ base_url: "https://gotify.example" });
    expect(state.secretRefs).toEqual([
      { id: "sr-1", name: "app_token", ref: "vault://ops/gotify" },
    ]);
    expect(state.accountLabel).toBe("ops@example.com");
    expect(state.status).toBe("OK");
    expect(state.lastCheckedAt).toBe("2026-09-01T12:00:00.000Z");
    expect(state.lastError).toBeNull();
    expect(document.operations.global.every((op) => !op.error)).toBe(true);
  });

  it("resets status when the connector binding changes", () => {
    let document = Connection.utils.createDocument();
    document = Connection.reducer(
      document,
      Connection.actions.setConnector({
        connectorId: "a#x",
        authType: "SECRET_TEXT",
      }),
    );
    document = Connection.reducer(
      document,
      Connection.actions.recordCheckResult({
        status: "OK",
        checkedAt: "2026-09-01T12:00:00.000Z",
      }),
    );
    document = Connection.reducer(
      document,
      Connection.actions.setConnector({
        connectorId: "b#y",
        authType: "OAUTH2",
      }),
    );
    expect(document.state.global.status).toBe("UNCONFIGURED");
    expect(document.state.global.authType).toBe("OAUTH2");
  });

  it("clears the old connector's config, secrets and health on rebind", () => {
    let document = Connection.utils.createDocument();
    document = Connection.reducer(
      document,
      Connection.actions.setConnector({
        connectorId: "a#x",
        authType: "SECRET_TEXT",
      }),
    );
    document = Connection.reducer(
      document,
      Connection.actions.setConfig({ config: { host: "a.example" } }),
    );
    document = Connection.reducer(
      document,
      Connection.actions.setSecretRef({
        id: "sr-1",
        name: "token",
        ref: "vault://a",
      }),
    );
    document = Connection.reducer(
      document,
      Connection.actions.setAccountLabel({ accountLabel: "a@example.com" }),
    );
    document = Connection.reducer(
      document,
      Connection.actions.recordCheckResult({
        status: "OK",
        checkedAt: "2026-09-01T12:00:00.000Z",
      }),
    );

    document = Connection.reducer(
      document,
      Connection.actions.setConnector({
        connectorId: "b#y",
        authType: "OAUTH2",
      }),
    );

    const state = document.state.global;
    expect(state.connectorId).toBe("b#y");
    expect(state.status).toBe("UNCONFIGURED");
    expect(state.config).toEqual({});
    expect(state.secretRefs).toEqual([]);
    expect(state.accountLabel).toBeNull();
    expect(state.lastCheckedAt).toBeNull();
    expect(state.lastError).toBeNull();
  });

  it("leaves config and secrets untouched when the connector is unchanged", () => {
    let document = Connection.utils.createDocument();
    document = Connection.reducer(
      document,
      Connection.actions.setConnector({
        connectorId: "a#x",
        authType: "SECRET_TEXT",
      }),
    );
    document = Connection.reducer(
      document,
      Connection.actions.setConfig({ config: { host: "a.example" } }),
    );
    document = Connection.reducer(
      document,
      Connection.actions.setSecretRef({
        id: "sr-1",
        name: "token",
        ref: "vault://a",
      }),
    );

    // Same connectorId, e.g. a form re-submitting the same picker choice.
    document = Connection.reducer(
      document,
      Connection.actions.setConnector({
        connectorId: "a#x",
        authType: "SECRET_TEXT",
      }),
    );

    const state = document.state.global;
    expect(state.config).toEqual({ host: "a.example" });
    expect(state.secretRefs).toEqual([
      { id: "sr-1", name: "token", ref: "vault://a" },
    ]);
  });

  it("upserts secret refs by name and removes them by id", () => {
    let document = Connection.utils.createDocument();
    document = Connection.reducer(
      document,
      Connection.actions.setSecretRef({
        id: "sr-1",
        name: "token",
        ref: "vault://a",
      }),
    );
    document = Connection.reducer(
      document,
      Connection.actions.setSecretRef({
        id: "sr-2",
        name: "token",
        ref: "vault://b",
      }),
    );
    let state = document.state.global;
    expect(state.secretRefs).toEqual([
      { id: "sr-1", name: "token", ref: "vault://b" },
    ]);

    document = Connection.reducer(
      document,
      Connection.actions.setSecretRef({
        id: "sr-3",
        name: "password",
        ref: "vault://c",
      }),
    );
    expect(document.state.global.secretRefs).toHaveLength(2);

    document = Connection.reducer(
      document,
      Connection.actions.removeSecretRef({ id: "sr-1" }),
    );
    state = document.state.global;
    expect(state.secretRefs.map((secretRef) => secretRef.name)).toEqual([
      "password",
    ]);

    document = Connection.reducer(
      document,
      Connection.actions.removeSecretRef({ id: "sr-1" }),
    );
    expect(document.operations.global[4].error).toBe("Secret ref not found");
    expect(document.state.global.secretRefs).toHaveLength(1);
  });

  it("records failed checks and clears the label and error", () => {
    let document = Connection.utils.createDocument();
    document = Connection.reducer(
      document,
      Connection.actions.recordCheckResult({
        status: "ERROR",
        checkedAt: "2026-09-01T12:00:00.000Z",
        error: "401 unauthorized",
      }),
    );
    expect(document.state.global.status).toBe("ERROR");
    expect(document.state.global.lastError).toBe("401 unauthorized");

    document = Connection.reducer(
      document,
      Connection.actions.recordCheckResult({
        status: "OK",
        checkedAt: "2026-09-01T13:00:00.000Z",
      }),
    );
    expect(document.state.global.lastError).toBeNull();

    document = Connection.reducer(
      document,
      Connection.actions.setAccountLabel({ accountLabel: "user@example.com" }),
    );
    document = Connection.reducer(
      document,
      Connection.actions.setAccountLabel({}),
    );
    expect(document.state.global.accountLabel).toBeNull();
  });
});
