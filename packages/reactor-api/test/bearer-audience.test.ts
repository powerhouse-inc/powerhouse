// F3g: a bearer names the host it is for. The audience set a request gives,
// the host's refusals and their reasons, over a real HTTP adapter and a real
// WebSocket, and a bearer relayed from another host refused.
import {
  createCredentialVerifier,
  MemoryKeyStorage,
  RenownCryptoBuilder,
  type CredentialVerifier,
} from "@renown/sdk/node";
import { testCaller, type TestCaller } from "@renown/sdk/testing";
import { makeExecutableSchema } from "@graphql-tools/schema";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, request as httpRequest, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { WebSocket, WebSocketServer } from "ws";
import { ExpressHttpAdapter } from "../src/graphql/gateway/adapter-http-express.js";
import { FastifyHttpAdapter } from "../src/graphql/gateway/adapter-http-fastify.js";
import {
  createAuthFetchMiddleware,
  getAuthContext,
} from "../src/graphql/gateway/auth-middleware.js";
import type { IHttpAdapter } from "../src/graphql/gateway/types.js";
import { createWsAuthHandlers } from "../src/graphql/graphql-manager.js";
import { SubgraphWsRouter } from "../src/graphql/subgraph-ws-router.js";
import type { Context } from "../src/graphql/types.js";
import {
  assertPublicUrlAliases,
  bearerAudiencesOf,
  bindsBeyondLoopback,
  configuredAudiences,
  issuerOf,
  originAuthority,
} from "../src/http/oauth-metadata.js";
import { AuthService } from "../src/services/auth.service.js";
import { UNUSED_CLIENTS } from "./utils/client-halves.js";

const { createClient } = await import("graphql-ws");

type Req = Parameters<typeof bearerAudiencesOf>[0];
const req = (
  host: string | undefined,
  remoteAddress: string,
  localPort: number,
  headers: Record<string, string> = {},
): Req => ({
  headers: { ...(host ? { host } : {}), ...headers },
  socket: { remoteAddress, localPort },
});

describe("the issuer a host names", () => {
  it("is PUBLIC_URL as a URL writes it: lower case, no default port, no trailing slash", () => {
    // Connect takes a switchboard only when its issuer is the URL it reaches
    // it at (RFC 8414 3.3): one written otherwise must not be left out.
    const anyone = req("evil.test", "10.0.0.5", 4001);
    for (const publicOrigin of [
      "https://sb.example.com",
      "HTTPS://SB.Example.com:443/",
      "https://sb.example.com/",
      " https://user:pw@sb.example.com ",
    ]) {
      expect(
        issuerOf(anyone, { publicOrigin, basePath: "/" }),
        publicOrigin,
      ).toBe("https://sb.example.com");
    }
    expect(
      issuerOf(anyone, {
        publicOrigin: "http://SB.example.com:8080/base/",
        basePath: "/api",
      }),
    ).toBe("http://sb.example.com:8080/base/api");
  });
});

describe("the audience set of a request", () => {
  const sorted = (set: Set<string>) => [...set].sort();

  it("is PUBLIC_URL's authority for a request from the network", () => {
    expect(
      sorted(
        bearerAudiencesOf(req("evil.test", "10.0.0.5", 4001), {
          publicOrigin: "https://SB.example.com:443",
        }),
      ),
    ).toEqual(["sb.example.com"]);
  });

  it("adds the loopback names at its own port for a request from this computer", () => {
    expect(
      sorted(
        bearerAudiencesOf(req("sb.lan:4001", "127.0.0.1", 4001), {
          publicOrigin: "https://sb.example.com",
        }),
      ),
    ).toEqual([
      "127.0.0.1:4001",
      "[::1]:4001",
      "localhost:4001",
      "sb.example.com",
    ]);
    // A loopback name at another port (a local proxy's, Vite's) counts only
    // without PUBLIC_URL: with it, a service here that relays callers under
    // its own port is not this host.
    expect(
      bearerAudiencesOf(req("localhost:3000", "::1", 4001), {
        publicOrigin: "https://sb.example.com",
      }).has("localhost:3000"),
    ).toBe(false);
    expect(
      bearerAudiencesOf(req("localhost:3000", "::1", 4001), {
        publicOrigin: undefined,
      }).has("localhost:3000"),
    ).toBe(true);
  });

  it("drops a trailing dot from the names it reads", () => {
    expect(
      [
        ...bearerAudiencesOf(req("SB.lan.:4001", "10.0.0.5", 4001), {
          publicOrigin: undefined,
        }),
      ].sort(),
    ).toEqual(["sb.lan:4001"]);
    expect(originAuthority("https://sb.example.com.")).toBe("sb.example.com");
  });

  it("names no loopback for a request a proxy forwarded", () => {
    expect(
      sorted(
        bearerAudiencesOf(
          req("localhost:4001", "127.0.0.1", 4001, {
            "x-forwarded-for": "203.0.113.9",
          }),
          { publicOrigin: "https://sb.example.com" },
        ),
      ),
    ).toEqual(["sb.example.com"]);
  });

  it("takes the host a proxy names only without PUBLIC_URL", () => {
    const proxied = req("127.0.0.1:4001", "127.0.0.1", 4001, {
      "x-forwarded-host": "localhost:8090",
      "x-forwarded-for": "127.0.0.1",
    });
    expect(
      sorted(bearerAudiencesOf(proxied, { publicOrigin: undefined })),
    ).toEqual(["127.0.0.1:4001", "localhost:8090"]);
    expect(
      sorted(
        bearerAudiencesOf(proxied, { publicOrigin: "https://sb.example.com" }),
      ),
    ).toEqual(["sb.example.com"]);
    expect(
      bearerAudiencesOf(
        req("10.0.0.1:4001", "10.0.0.9", 4001, {
          forwarded: 'for=203.0.113.9;host="SB.lan";proto=https',
        }),
        { publicOrigin: undefined },
      ).has("sb.lan"),
    ).toBe(true);
  });

  it("takes the request's Host without PUBLIC_URL", () => {
    expect(
      sorted(
        bearerAudiencesOf(req("SB.lan:4001", "10.0.0.5", 4001), {
          publicOrigin: undefined,
        }),
      ),
    ).toEqual(["sb.lan:4001"]);
    expect(
      sorted(
        bearerAudiencesOf(req("sb.lan:443", "10.0.0.5", 443), {
          publicOrigin: undefined,
        }),
      ),
    ).toEqual(["sb.lan", "sb.lan:443"]);
  });
});

describe("the other names a host answers under (PUBLIC_URL_ALIASES)", () => {
  const sorted = (set: Iterable<string>) => [...set].sort();
  const aliases = ["https://WWW.sb.example.com:443/", "sb.example.net:8443"];

  it("join PUBLIC_URL's authority in every request's set", () => {
    expect(
      sorted(
        bearerAudiencesOf(req("evil.test", "10.0.0.5", 4001), {
          publicOrigin: "https://sb.example.com",
          aliases,
        }),
      ),
    ).toEqual(["sb.example.com", "sb.example.net:8443", "www.sb.example.com"]);
  });

  it("are the configured names, without a request", () => {
    expect(
      configuredAudiences({ publicOrigin: "https://sb.example.com", aliases }),
    ).toEqual(["sb.example.com", "www.sb.example.com", "sb.example.net:8443"]);
    expect(configuredAudiences({ publicOrigin: undefined })).toEqual([]);
    expect(originAuthority("  ")).toBeUndefined();
    expect(originAuthority("https://sb.example.com:443")).toBe(
      "sb.example.com",
    );
  });

  it("are origins, or the boot stops naming the entry", () => {
    expect(() =>
      assertPublicUrlAliases([
        ...aliases,
        "http://localhost:4001",
        " https://sb.example.org ",
      ]),
    ).not.toThrow();
    expect(() => assertPublicUrlAliases(undefined)).not.toThrow();
    for (const [entry, why] of [
      ["*.sb.example.com", "is a wildcard"],
      ["https://*.sb.example.com", "is a wildcard"],
      ["https://sb.example.com/graphql", "has a path"],
      ["sb.example.com/app", "has a path"],
      ["https://sb.example.com?x=1", "has a path, query or fragment"],
      ["https://", "does not parse as an origin"],
      ["sb example.com", "does not parse as an origin"],
      ["ftp://sb.example.com", "names the scheme ftp:"],
      ["https://user@sb.example.com", "carries user info"],
    ] as const) {
      expect(
        () => assertPublicUrlAliases(["www.sb.example.com", entry]),
        entry,
      ).toThrow(`PUBLIC_URL_ALIASES: "${entry}" ${why}`);
    }
  });
});

describe("where a host without PUBLIC_URL warns that it takes any name", () => {
  it("is a host others can reach: one bound to every interface or a network address", () => {
    for (const host of [undefined, "", "0.0.0.0", "::", "10.0.0.5", "sb.lan"]) {
      expect(bindsBeyondLoopback(host), String(host)).toBe(true);
    }
  });

  it("is not a host bound to loopback", () => {
    for (const host of [
      "localhost",
      "127.0.0.1",
      "127.0.0.2",
      "::1",
      "[::1]",
    ]) {
      expect(bindsBeyondLoopback(host), host).toBe(false);
    }
  });
});

let dataDir: string;
let verifiers: CredentialVerifier[] = [];
const homes: string[] = [];
let caller: TestCaller;

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "bearer-audience-"));
  caller = await testCaller({ dataDir });
  homes.push(caller.home);
});

afterAll(() => {
  for (const v of verifiers) v.close();
  verifiers = [];
  for (const dir of [dataDir, ...homes]) {
    rmSync(dir, { recursive: true, force: true });
  }
});

function authService(
  publicOrigin?: string,
  publicAliases?: string[],
  audienceOrigin?: string,
) {
  const verifier = createCredentialVerifier({ dataDir });
  verifiers.push(verifier);
  return new AuthService({
    enabled: false,
    resolveIdentity: true,
    admins: [],
    credentialVerificationCacheTtlMs: 0,
    ...(publicOrigin ? { publicOrigin } : {}),
    ...(publicAliases ? { publicAliases } : {}),
    ...(audienceOrigin ? { audienceOrigin } : {}),
    verifyCredential: (p) =>
      verifier.check(
        {
          address: p.address,
          chainId: p.chainId,
          networkId: p.networkId ?? "eip155",
          sessionDid: p.appId,
        },
        p.credential,
      ),
  });
}

type Host = { origin: string; port: number; close(): Promise<void> };

/** GraphQL's door on a real adapter: who the bearer named, or its refusal. */
async function host(
  adapter: IHttpAdapter,
  publicOrigin?: string,
  publicAliases?: string[],
): Promise<Host> {
  adapter.setupMiddleware({});
  const door = createAuthFetchMiddleware(
    authService(publicOrigin, publicAliases),
  );
  adapter.mount(
    "/graphql",
    door((request) =>
      Promise.resolve(
        Response.json({ user: getAuthContext(request)?.user?.address ?? null }),
      ),
    ),
  );
  const server = await adapter.listen(0, undefined, "127.0.0.1");
  const port = (server.address() as { port: number }).port;
  return {
    origin: `http://127.0.0.1:${port}`,
    port,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
}

/** A POST with the Host a client on the network would send. */
function post(
  port: number,
  token: string,
  hostHeader?: string,
): Promise<{ status: number; headers: Headers; body: any }> {
  return new Promise((resolve, reject) => {
    const r = httpRequest(
      {
        host: "127.0.0.1",
        port,
        path: "/graphql",
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${token}`,
          ...(hostHeader ? { host: hostHeader } : {}),
        },
      },
      (res) => {
        let text = "";
        res.on("data", (chunk: Buffer) => (text += chunk.toString()));
        res.on("end", () => {
          const headers = new Headers();
          for (const [k, v] of Object.entries(res.headers)) {
            if (typeof v === "string") headers.set(k, v);
          }
          resolve({
            status: res.statusCode ?? 0,
            headers,
            body: JSON.parse(text || "null"),
          });
        });
      },
    );
    r.on("error", reject);
    r.end(JSON.stringify({ query: "{ __typename }" }));
  });
}

const adapters: [string, () => IHttpAdapter][] = [
  ["express", () => new ExpressHttpAdapter()],
  ["fastify", () => new FastifyHttpAdapter()],
];

describe("a host's check without a request", () => {
  it("refuses a 6.4 bearer that names no host, also without PUBLIC_URL", async () => {
    for (const service of [
      authService(),
      authService("https://sb.example.com"),
    ]) {
      const refused = await service.verifyBearer(
        `Bearer ${await caller.bearer({ aud: false })}`,
      );
      expect(refused).toBeInstanceOf(Response);
      expect(await (refused as Response).json()).toMatchObject({
        reason: "audience-missing",
      });
      // A 6.3 client's bearer (no marker, no aud) passes as before.
      expect(
        await service.verifyBearer(`Bearer ${await caller.legacyBearer()}`),
      ).toMatchObject({ user: { address: caller.address } });
    }
  });

  it("takes a bearer that names one of its configured names, and only those", async () => {
    const service = authService("https://sb.example.com", ["sb.example.net"]);
    for (const aud of ["https://sb.example.com", "sb.example.net"]) {
      expect(
        await service.verifyBearer(`Bearer ${await caller.bearer({ aud })}`),
      ).toMatchObject({ user: { address: caller.address } });
    }
    const other = await authService().verifyBearer(
      `Bearer ${await caller.bearer({ aud: "sb.example.com" })}`,
    );
    expect(await (other as Response).json()).toMatchObject({
      reason: "audience-mismatch",
    });
  });

  it("takes the audience URL (PH_SWITCHBOARD_PUBLIC_URL) as its name without PUBLIC_URL, which wins", async () => {
    const service = authService(undefined, undefined, "https://sb.example.com");
    expect(
      await service.verifyBearer(
        `Bearer ${await caller.bearer({ aud: "https://sb.example.com" })}`,
      ),
    ).toMatchObject({ user: { address: caller.address } });
    const other = await service.verifyBearer(
      `Bearer ${await caller.bearer({ aud: "sb.example.org" })}`,
    );
    // It names the audience URL as what it takes, not as a PUBLIC_URL.
    expect(await (other as Response).json()).toMatchObject({
      reason: "audience-mismatch",
      expected: "https://sb.example.com",
    });
    const both = authService(
      "https://public.example.com",
      undefined,
      "https://sb.example.com",
    );
    const audienceOnly = await both.verifyBearer(
      `Bearer ${await caller.bearer({ aud: "sb.example.com" })}`,
    );
    expect(await (audienceOnly as Response).json()).toMatchObject({
      reason: "audience-mismatch",
    });
  });
});

describe.each(adapters)("a host's bearers (%s)", (_name, makeAdapter) => {
  let open: Host;
  let strict: Host;

  beforeAll(async () => {
    open = await host(makeAdapter());
    strict = await host(makeAdapter(), "https://sb.example.com");
  });
  afterAll(async () => {
    await open.close();
    await strict.close();
  });

  it("takes a bearer that names it", async () => {
    const token = await caller.bearer({ aud: open.origin });
    expect(await post(open.port, token)).toMatchObject({
      status: 200,
      body: { user: caller.address },
    });
  });

  it("refuses one relayed from another host, naming why", async () => {
    // What a host H was sent: a bearer for H.
    const token = await caller.bearer({ aud: "h.example.net" });
    const refused = await post(open.port, token);
    expect(refused.status).toBe(401);
    expect(refused.headers.get("www-authenticate")).toBe(
      'Bearer error="invalid_token", error_description="audience-mismatch"',
    );
    expect(refused.body).toMatchObject({
      reason: "audience-mismatch",
      errors: [{ extensions: { reason: "audience-mismatch" } }],
    });
  });

  it("names, refusing a bearer for another host, its PUBLIC_URL; without configured names, nothing", async () => {
    const token = await caller.bearer({ aud: "h.example.net" });
    const strictRefusal = await post(strict.port, token);
    expect(strictRefusal.body).toMatchObject({
      publicUrl: "https://sb.example.com",
      errors: [{ extensions: { publicUrl: "https://sb.example.com" } }],
    });
    expect(strictRefusal.body.expected).toBeUndefined();
    // The name it was reached under is a proxy's upstream as often as not
    // (127.0.0.1:4001, a cluster's service name): never handed back.
    for (const host of ["sb.lan:4001", "127.0.0.1:4001"]) {
      const openRefusal = await post(open.port, token, host);
      expect(openRefusal.body.reason, host).toBe("audience-mismatch");
      expect(openRefusal.body.expected, host).toBeUndefined();
      expect(openRefusal.body.publicUrl, host).toBeUndefined();
      expect(JSON.stringify(openRefusal.body), host).not.toContain(host);
    }
    // Other refusals name neither.
    const missing = await post(
      strict.port,
      await caller.bearer({ aud: false }),
    );
    expect(missing.body.publicUrl).toBeUndefined();
  });

  it("refuses a marked bearer that names no host", async () => {
    const refused = await post(open.port, await caller.bearer({ aud: false }));
    expect(refused.status).toBe(401);
    expect(refused.body.reason).toBe("audience-missing");
  });

  it("takes a 6.3 client's bearer (no marker, no aud) as before", async () => {
    expect(await post(open.port, await caller.legacyBearer())).toMatchObject({
      status: 200,
      body: { user: caller.address },
    });
    expect(await post(strict.port, await caller.legacyBearer())).toMatchObject({
      status: 200,
      body: { user: caller.address },
    });
  });

  it("takes the Host a request gives without PUBLIC_URL, and not with it", async () => {
    const token = await caller.bearer({ aud: "sb.lan:4001" });
    expect(await post(open.port, token, "sb.lan:4001")).toMatchObject({
      status: 200,
      body: { user: caller.address },
    });
    const refused = await post(strict.port, token, "sb.lan:4001");
    expect(refused.status).toBe(401);
    expect(refused.body.reason).toBe("audience-mismatch");
    // With PUBLIC_URL: its name, and the loopback names from this computer.
    for (const aud of ["https://sb.example.com", `localhost:${strict.port}`]) {
      expect(
        await post(strict.port, await caller.bearer({ aud }), "sb.lan:4001"),
      ).toMatchObject({ status: 200, body: { user: caller.address } });
    }
  });

  it("takes a bearer that names one of the other names it answers under", async () => {
    const aliased = await host(makeAdapter(), "https://sb.example.com", [
      "https://www.sb.example.com",
      "renown.example",
    ]);
    try {
      for (const aud of ["https://www.sb.example.com", "renown.example"]) {
        expect(
          await post(aliased.port, await caller.bearer({ aud }), "sb.lan"),
        ).toMatchObject({ status: 200, body: { user: caller.address } });
      }
      const refused = await post(
        aliased.port,
        await caller.bearer({ aud: "sb.example.org" }),
      );
      expect(refused.body.reason).toBe("audience-mismatch");
    } finally {
      await aliased.close();
    }
  });
});

describe("a WebSocket's bearer", () => {
  let server: Server;
  let router: SubgraphWsRouter<number, Context>;
  let url: string;
  let port: number;

  beforeAll(async () => {
    server = createServer();
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    port = (server.address() as { port: number }).port;
    url = `ws://127.0.0.1:${port}/graphql/subscriptions`;
    const logger = {
      level: "error" as const,
      verbose: vi.fn(),
      debug: vi.fn(),
      info: vi.fn(),
      warn: vi.fn(),
      error: vi.fn(),
      errorHandler: vi.fn(),
      child: () => logger,
    };
    router = new SubgraphWsRouter<number, Context>({
      order: (owners) => owners,
      logger,
    });
    router.attach(
      new WebSocketServer({ server, path: "/graphql/subscriptions" }),
      createWsAuthHandlers({
        authService: authService(),
        requireAuthenticatedCaller: () => false,
        logger,
        buildContext: (connectionParams, user) => ({
          headers: connectionParams as Record<string, string>,
          db: null,
          clients: UNUSED_CLIENTS,
          ...(user ? { user } : {}),
        }),
      }),
    );
    router.set(
      "/graphql/s",
      0,
      makeExecutableSchema({
        typeDefs:
          "type Query { hello: String } type Subscription { tick: Int }",
        resolvers: {
          Subscription: {
            tick: {
              subscribe: async function* () {
                await Promise.resolve();
                yield { tick: 1 };
              },
            },
          },
        },
      }),
    );
  });
  afterAll(async () => {
    await router.dispose();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  });

  const connect = (token: string) =>
    new Promise<string>((resolve) => {
      const client = createClient({
        url,
        webSocketImpl: WebSocket,
        retryAttempts: 0,
        lazy: true,
        connectionParams: { authorization: `Bearer ${token}` },
      });
      const done = (outcome: string) => {
        void client.dispose();
        resolve(outcome);
      };
      client.subscribe(
        { query: "subscription { tick }" },
        {
          next: () => done("next"),
          error: (error: unknown) =>
            done((error as { reason?: string } | null)?.reason ?? "error"),
          complete: () => done("next"),
        },
      );
    });

  it("must name the host it connects to", async () => {
    expect(await connect(await caller.bearer({ aud: url }))).toBe("next");
    expect(await connect(await caller.bearer({ aud: "h.example.net" }))).toBe(
      "audience-mismatch",
    );
    expect(await connect(await caller.bearer({ aud: false }))).toBe(
      "audience-missing",
    );
    expect(await connect(await caller.legacyBearer())).toBe("next");
    // Not a bearer at all: refused, with a reason of its own, not the
    // `bearer-rejected` a pre-F3g host gives, which a client retries.
    const stranger = await new RenownCryptoBuilder()
      .withKeyPairStorage(new MemoryKeyStorage())
      .build();
    expect(
      await connect(
        `${await stranger.getBearerToken(caller.address, { aud: url })}x`,
      ),
    ).toBe("bearer-refused");
  });
});
