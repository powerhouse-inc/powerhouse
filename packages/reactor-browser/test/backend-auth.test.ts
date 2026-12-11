import { ORIGIN_PLACEHOLDER } from "@powerhousedao/shared/connect/origin-placeholder";
import { afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { setCredentialRefusalHandler } from "../src/graphql-client/auth.js";
import {
  addBackendAuthEventHandler,
  backendAuthStatusOf,
  handleSyncRefusal,
  isOwnBackend,
  isBackendAuthError,
  recordBackendAuthError,
  setBackendAuth,
} from "../src/hooks/backend-auth.js";
import { getPHStore } from "../src/hooks/ph-store.js";

describe("backendAuthStatusOf", () => {
  it("reads graphql-request's ClientError: response.status and the message code", () => {
    expect(
      backendAuthStatusOf({ response: { status: 401 }, message: "x" }),
    ).toBe(401);
    expect(backendAuthStatusOf({ response: { status: 403 } })).toBe(403);
    expect(
      backendAuthStatusOf(
        new Error('GraphQL Error (Code: 401): {"response":{"status":401}}'),
      ),
    ).toBe(401);
  });

  it("reads the sync layer's DriveRequestError statusCode", () => {
    expect(backendAuthStatusOf({ statusCode: 403 })).toBe(403);
    expect(backendAuthStatusOf({ statusCode: 404 })).toBeNull();
  });

  it("looks inside the router's partial-failure error", () => {
    const wrapped = Object.assign(
      new Error("find could not be answered by every backend"),
      {
        failures: [
          { backend: "local", error: new Error("ECONNREFUSED") },
          {
            backend: "switchboard-remote",
            error: { response: { status: 401 } },
          },
        ],
      },
    );
    expect(backendAuthStatusOf(wrapped)).toBe(401);
    expect(isBackendAuthError(wrapped)).toBe(true);
  });

  it("is null for anything else", () => {
    expect(backendAuthStatusOf(new Error("network down"))).toBeNull();
    expect(backendAuthStatusOf(undefined)).toBeNull();
    expect(backendAuthStatusOf("401")).toBeNull();
    expect(backendAuthStatusOf({ response: { status: 500 } })).toBeNull();
    expect(isBackendAuthError({ failures: [{ error: new Error("x") }] })).toBe(
      false,
    );
  });
});

describe("recordBackendAuthError", () => {
  beforeAll(() => {
    addBackendAuthEventHandler();
  });
  beforeEach(() => {
    window.ph = {};
  });
  afterEach(() => {
    setBackendAuth(undefined);
    window.ph = {};
  });

  it("stores the refusal with its status and backend, and leaves other errors alone", () => {
    expect(recordBackendAuthError(new Error("boom"), "sb")).toBe(false);
    expect(getPHStore()?.backendAuth).toBeUndefined();
    expect(
      recordBackendAuthError(
        { response: { status: 401 } },
        "switchboard-remote",
      ),
    ).toBe(true);
    expect(getPHStore()?.backendAuth).toMatchObject({
      requiresAuth: true,
      status: 401,
      backend: "switchboard-remote",
    });
    setBackendAuth(undefined);
    expect(getPHStore()?.backendAuth).toBeUndefined();
  });
});

describe("handleSyncRefusal", () => {
  beforeAll(() => {
    addBackendAuthEventHandler();
  });
  beforeEach(() => {
    window.ph = {};
  });
  afterEach(() => {
    setCredentialRefusalHandler(undefined);
    setBackendAuth(undefined);
    window.ph = {};
  });

  it("hands a refused credential to the app's refusal handler and records the refusal for the gate", async () => {
    const answered: unknown[] = [];
    setCredentialRefusalHandler((refusal) => {
      answered.push(refusal);
      return Promise.resolve("anonymous");
    });
    handleSyncRefusal(
      "http://sb.test/graphql/r",
      { status: 401, reason: "expired" },
      "http://sb.test/d/powerhouse",
    );
    await Promise.resolve();
    expect(answered).toEqual([
      { reason: "expired", url: "http://sb.test/graphql/r" },
    ]);
    expect(getPHStore()?.backendAuth).toMatchObject({
      requiresAuth: true,
      status: 401,
      backend: "http://sb.test/graphql/r",
    });
  });

  it("records the reason a refusal names, for the gate to tell a wrong name from a sign-in", () => {
    handleSyncRefusal(
      "http://sb.test/graphql/r",
      { status: 401, reason: "audience-mismatch" },
      "http://sb.test/graphql",
    );
    expect(getPHStore()?.backendAuth).toMatchObject({
      status: 401,
      reason: "audience-mismatch",
    });
    recordBackendAuthError(
      {
        response: {
          status: 401,
          body: JSON.stringify({ reason: "audience-mismatch" }),
        },
      },
      "http://sb.test/graphql",
    );
    expect(getPHStore()?.backendAuth).toMatchObject({
      reason: "audience-mismatch",
    });
  });

  it("records what the backend takes bearers for, and keeps it through a sync refusal for the same reason", () => {
    const backend = "http://sb.test/graphql";
    recordBackendAuthError(
      {
        response: {
          status: 401,
          body: JSON.stringify({
            reason: "audience-mismatch",
            publicUrl: "https://sb.example.com",
          }),
        },
      },
      backend,
    );
    expect(getPHStore()?.backendAuth).toMatchObject({
      reason: "audience-mismatch",
      publicUrl: "https://sb.example.com",
    });
    // A sync channel's refusal names only its reason.
    handleSyncRefusal(
      "http://sb.test/graphql/r",
      { status: 401, reason: "audience-mismatch" },
      backend,
    );
    expect(getPHStore()?.backendAuth).toMatchObject({
      reason: "audience-mismatch",
      publicUrl: "https://sb.example.com",
    });
    // Another reason drops it.
    handleSyncRefusal(
      "http://sb.test/graphql/r",
      { status: 401, reason: "expired" },
      backend,
    );
    expect(getPHStore()?.backendAuth?.publicUrl).toBeUndefined();
    recordBackendAuthError(
      {
        response: {
          status: 401,
          body: JSON.stringify({
            reason: "audience-mismatch",
            expected: "sb.lan:4001",
          }),
        },
      },
      backend,
    );
    expect(getPHStore()?.backendAuth).toMatchObject({
      expected: "sb.lan:4001",
    });
    expect(getPHStore()?.backendAuth?.publicUrl).toBeUndefined();
  });

  it("records a refusal that names no reason without asking the handler", () => {
    const answered: unknown[] = [];
    setCredentialRefusalHandler((refusal) => {
      answered.push(refusal);
      return Promise.resolve(undefined);
    });
    handleSyncRefusal(
      "http://sb.test/graphql/r",
      { status: 403 },
      "http://sb.test/graphql",
    );
    expect(answered).toEqual([]);
    expect(getPHStore()?.backendAuth).toMatchObject({ status: 403 });
  });

  it("opens the gate only for the app's own backend", async () => {
    const answered: unknown[] = [];
    setCredentialRefusalHandler((refusal) => {
      answered.push(refusal);
      return Promise.resolve("anonymous");
    });
    handleSyncRefusal(
      "http://other.test/graphql/r",
      { status: 401, reason: "expired" },
      "http://sb.test/d/powerhouse",
    );
    handleSyncRefusal("http://sb.test/graphql/r", { status: 403 });
    await Promise.resolve();
    // The credential is still answered for the other switchboard.
    expect(answered).toEqual([
      { reason: "expired", url: "http://other.test/graphql/r" },
    ]);
    expect(getPHStore()?.backendAuth).toBeUndefined();
  });

  it("knows the own backend by its drive address, endpoint or page origin", () => {
    expect(
      isOwnBackend(
        "http://sb.test/api/graphql/r",
        "http://SB.test/api/d/powerhouse",
      ),
    ).toBe(true);
    expect(
      isOwnBackend("http://sb.test/graphql/r", "http://sb.test/graphql/"),
    ).toBe(true);
    expect(
      isOwnBackend(
        `${location.origin}/graphql/r`,
        `${ORIGIN_PLACEHOLDER}/d/powerhouse`,
      ),
    ).toBe(true);
    expect(
      isOwnBackend("http://sb.test:4002/graphql/r", "http://sb.test/d/x"),
    ).toBe(false);
    expect(isOwnBackend("http://sb.test/graphql/r", undefined)).toBe(false);
  });
});

describe("backendAuthStatusOf: GraphQL refusals without a status", () => {
  it("maps the switchboard's Forbidden messages", () => {
    expect(
      backendAuthStatusOf(new Error("Forbidden: insufficient permissions")),
    ).toBe(403);
    expect(
      backendAuthStatusOf(new Error("Forbidden: authentication required")),
    ).toBe(401);
    expect(backendAuthStatusOf(new Error("Authentication required"))).toBe(401);
  });
});
