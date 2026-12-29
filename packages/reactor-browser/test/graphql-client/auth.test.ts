import type { IRenown } from "@renown/sdk";
import { bearerAudiences } from "@renown/sdk/bearer-audience";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  ambientRenownTokenProvider,
  bearerRefusalOf,
  credentialRefusalOf,
  fetchWithBearer,
  makeAuthMiddleware,
  setCredentialRefusalHandler,
  warnIfBearerIgnoresTarget,
  type BearerTarget,
} from "../../src/graphql-client/auth.js";
import { GraphQLReactorClient } from "../../src/graphql-client/graphql-reactor-client.js";
import type { ReactorGraphQLClient } from "../../src/graphql/types.js";

const url = "http://switchboard.test/graphql";

const documentFields = {
  id: "doc-1",
  slug: "my-doc",
  name: "My Doc",
  documentType: "powerhouse/test",
  state: { global: { name: "hello" }, local: {} },
  createdAtUtcIso: "2026-01-01T00:00:00.000Z",
  lastModifiedAtUtcIso: "2026-01-02T00:00:00.000Z",
  revisionsList: [{ scope: "global", revision: 7 }],
};

/** Installs a renown with a logged-in user whose token is `token`. */
function installRenownUser(token: string) {
  const getBearerToken = vi.fn().mockResolvedValue(token);
  window.ph = {
    renown: {
      user: { address: "0xabc" },
      getBearerToken,
    } as unknown as IRenown,
  };
  return getBearerToken;
}

/**
 * Replaces `fetch` with a spy answering every GraphQL request from `data`, and
 * returns the captured request inits.
 */
function stubFetch(dataFor: (query: string) => unknown) {
  const calls: RequestInit[] = [];
  vi.spyOn(globalThis, "fetch").mockImplementation((_input, init) => {
    calls.push(init ?? {});
    const body = JSON.parse(String(init?.body)) as { query: string };
    return Promise.resolve(
      new Response(JSON.stringify({ data: dataFor(body.query) }), {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    );
  });
  return calls;
}

function authorizationOf(init: RequestInit): string | null {
  return new Headers(init.headers).get("authorization");
}

beforeEach(() => {
  window.ph = {};
});

afterEach(() => {
  window.ph = {};
  vi.restoreAllMocks();
});

describe("makeAuthMiddleware", () => {
  it("sends the bearer token as an authorization header", async () => {
    const action = vi.fn().mockResolvedValue("result");
    const middleware = makeAuthMiddleware(() => Promise.resolve("token-1"));

    await middleware(action, "GetDocument", "query", {});

    expect(action).toHaveBeenCalledWith({ authorization: "Bearer token-1" });
  });

  it("returns the action result untouched", async () => {
    const middleware = makeAuthMiddleware(() => Promise.resolve("token-1"));

    const result = await middleware(
      () => Promise.resolve({ document: null }),
      "GetDocument",
    );

    expect(result).toEqual({ document: null });
  });

  it("sends no header when the provider has no token", async () => {
    const action = vi.fn().mockResolvedValue("result");
    const middleware = makeAuthMiddleware(() => Promise.resolve(undefined));

    await middleware(action, "GetDocument", "query", {});

    expect(action).toHaveBeenCalledWith();
  });

  it("treats an empty token as no token", async () => {
    const action = vi.fn().mockResolvedValue("result");
    const middleware = makeAuthMiddleware(() => Promise.resolve(""));

    await middleware(action, "GetDocument", "query", {});

    expect(action).toHaveBeenCalledWith();
  });

  it("resolves the token on every request instead of caching it", async () => {
    const tokens = ["token-1", "token-2"];
    const tokenProvider = vi.fn(() => Promise.resolve(tokens.shift()));
    const action = vi.fn().mockResolvedValue("result");
    const middleware = makeAuthMiddleware(tokenProvider);

    await middleware(action, "GetDocument");
    await middleware(action, "GetDocument");

    expect(tokenProvider).toHaveBeenCalledTimes(2);
    expect(action.mock.calls).toEqual([
      [{ authorization: "Bearer token-1" }],
      [{ authorization: "Bearer token-2" }],
    ]);
  });

  it("propagates a provider failure instead of silently going anonymous", async () => {
    const action = vi.fn().mockResolvedValue("result");
    const middleware = makeAuthMiddleware(() =>
      Promise.reject(new Error("token service down")),
    );

    await expect(middleware(action, "GetDocument")).rejects.toThrow(
      "token service down",
    );
    expect(action).not.toHaveBeenCalled();
  });
});

describe("a credential the switchboard refuses", () => {
  afterEach(() => setCredentialRefusalHandler(undefined));

  /** Refuses a bearer the first time with `reason`, then answers. */
  function refuseOnce(reason: string) {
    const calls: RequestInit[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((_input, init) => {
      calls.push(init ?? {});
      if (calls.length === 1) {
        return Promise.resolve(
          new Response(
            JSON.stringify({ error: "Credentials no longer valid", reason }),
            { status: 401 },
          ),
        );
      }
      return Promise.resolve(
        Response.json({ data: { document: { document: documentFields } } }),
      );
    });
    return calls;
  }

  it("is dropped, and the request goes again anonymously", async () => {
    const calls = refuseOnce("expired");
    let signedIn = true;
    const handler = vi.fn(() => {
      signedIn = false;
      return Promise.resolve("anonymous" as const);
    });
    setCredentialRefusalHandler(handler);
    const client = new GraphQLReactorClient({
      url,
      tokenProvider: () => Promise.resolve(signedIn ? "token-1" : undefined),
    });

    await expect(client.get("doc-1")).resolves.toMatchObject({
      header: { id: "doc-1" },
    });
    expect(handler).toHaveBeenCalledWith({ reason: "expired", url });
    expect(calls.map(authorizationOf)).toEqual(["Bearer token-1", null]);
  });

  it("goes again with a fresh bearer once the tab enrolled it", async () => {
    const calls = refuseOnce("not-registered");
    const tokens = ["token-1", "token-2"];
    setCredentialRefusalHandler(() => Promise.resolve("again"));
    const client = new GraphQLReactorClient({
      url,
      tokenProvider: () => Promise.resolve(tokens.shift()),
    });

    await client.get("doc-1");

    expect(calls.map(authorizationOf)).toEqual([
      "Bearer token-1",
      "Bearer token-2",
    ]);
  });

  it("stays an error without a handler, and goes once only", async () => {
    const calls = refuseOnce("withdrawn-here");
    const client = new GraphQLReactorClient({
      url,
      tokenProvider: () => Promise.resolve("token-1"),
    });

    await expect(client.get("doc-1")).rejects.toThrow();
    expect(calls).toHaveLength(1);
  });

  it("reads the reason from graphql-request's error", () => {
    expect(
      credentialRefusalOf({
        response: { status: 401, body: '{"reason":"expired"}' },
      }),
    ).toBe("expired");
    expect(
      credentialRefusalOf({ response: { status: 403, body: "{}" } }),
    ).toBeUndefined();
    expect(credentialRefusalOf(new Error("down"))).toBeUndefined();
  });
});

describe("ambientRenownTokenProvider", () => {
  it("returns no token when renown is absent", async () => {
    await expect(ambientRenownTokenProvider()).resolves.toBeUndefined();
  });

  it("returns no token while renown is still loading", async () => {
    window.ph = { renown: null };

    await expect(ambientRenownTokenProvider()).resolves.toBeUndefined();
  });

  it("returns no token when nobody is logged in", async () => {
    const getBearerToken = vi.fn();
    window.ph = { renown: { getBearerToken } as unknown as IRenown };

    await expect(ambientRenownTokenProvider()).resolves.toBeUndefined();
    expect(getBearerToken).not.toHaveBeenCalled();
  });

  it("requests a short-lived token without an audience claim", async () => {
    const getBearerToken = installRenownUser("token-1");

    await expect(ambientRenownTokenProvider()).resolves.toBe("token-1");
    expect(getBearerToken).toHaveBeenCalledWith({ expiresIn: 600 });
    expect(getBearerToken.mock.calls[0][0]).not.toHaveProperty("aud");
  });

  it("names the host its target asks for (F3g)", async () => {
    const getBearerToken = installRenownUser("token-1");

    await ambientRenownTokenProvider({ url, aud: "switchboard.test" });
    // For a pre-F3g host: none, which the SDK mints for a minute at most.
    await ambientRenownTokenProvider({ url, aud: false });
    expect(getBearerToken.mock.calls).toEqual([
      [{ expiresIn: 600, aud: "switchboard.test" }],
      [{ expiresIn: 600, aud: false }],
    ]);
  });
});

describe("a bearer names its host (F3g)", () => {
  afterEach(() => bearerAudiences.clear());

  /** Answers the first request `first`, then every one with a document. */
  function answerFirst(first: () => Response) {
    const calls: RequestInit[] = [];
    vi.spyOn(globalThis, "fetch").mockImplementation((_input, init) => {
      calls.push(init ?? {});
      return Promise.resolve(
        calls.length === 1
          ? first()
          : Response.json({ data: { document: { document: documentFields } } }),
      );
    });
    return calls;
  }

  it("asks the provider for a bearer naming the request's host", async () => {
    stubFetch(() => ({ document: { document: documentFields } }));
    const tokenProvider = vi.fn((_target?: BearerTarget) =>
      Promise.resolve("token-1"),
    );
    await new GraphQLReactorClient({ url, tokenProvider }).get("doc-1");
    expect(tokenProvider).toHaveBeenCalledWith({
      url,
      aud: "switchboard.test",
    });
  });

  it("goes once more without aud to a pre-F3g host, and so after", async () => {
    // A pre-F3g host: did-jwt refuses the aud, and the answer names no reason.
    const calls = answerFirst(
      () =>
        new Response(JSON.stringify({ error: "Verification failed" }), {
          status: 401,
        }),
    );
    const targets: (BearerTarget | undefined)[] = [];
    const client = new GraphQLReactorClient({
      url,
      tokenProvider: (target) => {
        targets.push(target);
        return Promise.resolve(target?.aud ? "named" : "unnamed");
      },
    });

    await expect(client.get("doc-1")).resolves.toMatchObject({
      header: { id: "doc-1" },
    });
    await client.get("doc-1");
    expect(calls.map(authorizationOf)).toEqual([
      "Bearer named",
      "Bearer unnamed",
      "Bearer unnamed",
    ]);
    expect(targets.map((t) => t?.aud)).toEqual([
      "switchboard.test",
      false,
      false,
    ]);
  });

  it("does not go again when the host says the bearer is for another one", async () => {
    const calls = answerFirst(
      () =>
        new Response(
          JSON.stringify({ error: "...", reason: "audience-mismatch" }),
          {
            status: 401,
            headers: {
              "www-authenticate":
                'Bearer error="invalid_token", error_description="audience-mismatch"',
            },
          },
        ),
    );
    const client = new GraphQLReactorClient({
      url,
      tokenProvider: () => Promise.resolve("named"),
    });

    await expect(client.get("doc-1")).rejects.toThrow();
    expect(calls).toHaveLength(1);
  });

  it("reads the reason from WWW-Authenticate when the body names none", () => {
    expect(
      bearerRefusalOf({
        response: {
          status: 401,
          body: "",
          headers: new Headers({
            "www-authenticate":
              'Bearer error="invalid_token", error_description="audience-missing"',
          }),
        },
      }),
    ).toEqual({ status: 401, reason: "audience-missing" });
    expect(bearerRefusalOf({ response: { status: 401, body: "{}" } })).toEqual({
      status: 401,
    });
  });
});

/** A JWT with `claims`, unsigned: the warning decodes, it does not verify. */
function jwtWith(claims: Record<string, unknown>): string {
  const part = (value: unknown) =>
    btoa(JSON.stringify(value))
      .replace(/\+/g, "-")
      .replace(/\//g, "_")
      .replace(/=+$/, "");
  return `${part({ alg: "ES256" })}.${part(claims)}.sig`;
}

describe("a provider that ignores its target", () => {
  // First: the warning is once per process.
  it("is not what a bearer for a pre-F3g host is: its target names none", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    warnIfBearerIgnoresTarget({ url, aud: false }, jwtWith({ phAud: 1 }));
    warnIfBearerIgnoresTarget(undefined, jwtWith({ phAud: 1 }));
    expect(warn).not.toHaveBeenCalled();
  });

  it("is warned about once, naming the fix; a bearer that names its host, or none on purpose, is not", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const action = vi.fn().mockResolvedValue("result");
    const named = jwtWith({ phAud: 1, aud: "switchboard.test" });
    const legacy = jwtWith({ sub: "did:key:z6.3" });
    const unnamed = jwtWith({ phAud: 1 });

    const send = (token: string) =>
      makeAuthMiddleware(() => Promise.resolve(token), { url })(
        action,
        "GetDocument",
      );
    await send(named);
    await send(legacy);
    expect(warn).not.toHaveBeenCalled();

    await send(unnamed);
    expect(warn).toHaveBeenCalledOnce();
    expect(String(warn.mock.calls[0]![0])).toMatch(/target\.aud/);
    // Once per process: the next one, by fetch, says nothing more.
    await fetchWithBearer(
      url,
      () => Promise.resolve(unnamed),
      () => Promise.resolve(new Response("{}")),
    );
    expect(warn).toHaveBeenCalledOnce();
  });
});

describe("GraphQLReactorClient auth wiring", () => {
  it("authenticates a generated SDK call", async () => {
    const calls = stubFetch(() => ({ document: { document: documentFields } }));
    const client = new GraphQLReactorClient({
      url,
      tokenProvider: () => Promise.resolve("token-1"),
    });

    await client.get("doc-1");

    expect(calls).toHaveLength(1);
    expect(authorizationOf(calls[0])).toBe("Bearer token-1");
  });

  it("authenticates the hand-authored mutation", async () => {
    const calls = stubFetch((query) =>
      query.includes("MutateDocumentWithOperations")
        ? { mutateDocument: { ...documentFields, operations: { items: [] } } }
        : { document: { document: documentFields } },
    );
    const client = new GraphQLReactorClient({
      url,
      tokenProvider: () => Promise.resolve("token-1"),
    });

    await client.execute("doc-1", "main", []);

    expect(calls).toHaveLength(2);
    expect(calls.map(authorizationOf)).toEqual([
      "Bearer token-1",
      "Bearer token-1",
    ]);
  });

  it("reads anonymously when there is no token", async () => {
    const calls = stubFetch(() => ({ document: { document: documentFields } }));
    const client = new GraphQLReactorClient({
      url,
      tokenProvider: () => Promise.resolve(undefined),
    });

    await client.get("doc-1");

    expect(authorizationOf(calls[0])).toBeNull();
  });

  it("defaults to the ambient renown token", async () => {
    installRenownUser("ambient-token");
    const calls = stubFetch(() => ({ document: { document: documentFields } }));
    const client = new GraphQLReactorClient({ url });

    await client.get("doc-1");

    expect(authorizationOf(calls[0])).toBe("Bearer ambient-token");
  });

  it("leaves an injected graphql client alone", async () => {
    const tokenProvider = vi.fn(() => Promise.resolve("token-1"));
    const GetDocument = vi
      .fn()
      .mockResolvedValue({ document: { document: documentFields } });
    const client = new GraphQLReactorClient({
      url,
      tokenProvider,
      graphqlClient: { GetDocument } as unknown as ReactorGraphQLClient,
    });

    await client.get("doc-1");

    expect(tokenProvider).not.toHaveBeenCalled();
    expect(GetDocument).toHaveBeenCalledTimes(1);
  });
});
