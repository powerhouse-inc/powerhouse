import { spawn, type ChildProcess } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type Server,
} from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fetchWithBearer } from "@powerhousedao/reactor-browser/graphql-client";
import { listCredentialRecords } from "@powerhousedao/shared/clis/credential-records";
import { bearerAudiences } from "@renown/sdk/bearer-audience";
import {
  buildAndSignCredential,
  enrolCredential,
  verifyAuthBearerToken,
  verifyAuthCredential,
} from "@renown/sdk/node";
import { testCaller, type TestCaller } from "@renown/sdk/testing";
import { createClient } from "graphql-ws";
import { privateKeyToAccount } from "viem/accounts";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { WebSocket } from "ws";
import { SWITCHBOARD_COMMAND } from "./switchboard-bin.js";

// F3g on a real switchboard: a bearer names the host it is for. A host H a
// caller talks to relays this host's enrolment challenge and replays the
// caller's bearer here: both are refused. A 6.3 client's bearer (no marker,
// no aud) still reads. Without PUBLIC_URL the host takes the Host a request
// gives; with it, it does not. Temporary data folders and identity homes, a
// stub Renown: never the person's, never a real one.

// Well-known Anvil dev key #3: a pseudonym that enrols over HTTP.
const ENROLLER = privateKeyToAccount(
  "0x7c852118294e51e653712a81e05800f419141751be58f605c371e15141b007a6",
);

const QUERY = JSON.stringify({ query: "{ __typename }" });

// The gateway answers `__typename` itself; this one it fetches from the
// reactor subgraph, over a sub-request of its own to this host.
const DOCUMENTS_QUERY = JSON.stringify({
  query:
    '{ findDocuments(search: { type: "powerhouse/document-drive" }) { items { id } hasNextPage } }',
});

type Body = {
  reason?: string;
  /** What an `audience-mismatch` refusal says the host takes. */
  publicUrl?: string;
  expected?: string;
  data?: unknown;
  errors?: { message?: string; extensions?: { reason?: string } }[];
};
type Answer = {
  status: number;
  headers: IncomingMessage["headers"];
  body: Body;
};

/** A GraphQL POST to `port` over loopback, with the Host a client would send. */
function post(
  port: number,
  token: string,
  host?: string,
  query = QUERY,
): Promise<Answer> {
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
          ...(host ? { host } : {}),
        },
      },
      (res) => {
        let text = "";
        res.on("data", (chunk: Buffer) => (text += chunk.toString()));
        res.on("end", () => {
          let body: Body = {};
          try {
            body = JSON.parse(text) as Body;
          } catch {
            // Not JSON: nothing to read.
          }
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body });
        });
      },
    );
    r.on("error", reject);
    r.end(query);
  });
}

/** A bearer's claims, read without verifying it. */
function claimsOf(jwt: string): {
  aud?: unknown;
  phAud?: unknown;
  /** Its only time claim: did-jwt-vc writes no `iat`. */
  exp: number;
} {
  return JSON.parse(
    Buffer.from(jwt.split(".")[1]!, "base64url").toString("utf8"),
  ) as { aud?: unknown; phAud?: unknown; exp: number };
}

/** What a query that reaches a subgraph answered: its data, and no error. */
function expectDocuments(answer: Answer): void {
  expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  expect(answer.body.errors, JSON.stringify(answer.body)).toBeUndefined();
  expect(answer.body.data).toMatchObject({
    findDocuments: { items: expect.any(Array) as unknown },
  });
}

/**
 * A proxy on 127.0.0.1 in front of `port`, as clint's Studio proxy is: it
 * rewrites `Host` to the upstream's and names its own in `X-Forwarded-Host`.
 */
async function rewritingProxy(
  port: number,
): Promise<{ server: Server; url: string }> {
  const server = createServer((req, res) => {
    const upstream = httpRequest(
      {
        host: "127.0.0.1",
        port,
        path: req.url,
        method: req.method,
        headers: {
          ...req.headers,
          host: `127.0.0.1:${port}`,
          "x-forwarded-host": req.headers.host,
          "x-forwarded-for": req.socket.remoteAddress,
          "x-forwarded-proto": "http",
        },
      },
      (answer) => {
        res.writeHead(answer.statusCode ?? 502, answer.headers);
        answer.pipe(res);
      },
    );
    upstream.on("error", () => {
      res.writeHead(502);
      res.end();
    });
    req.pipe(upstream);
  });
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  const proxyPort = (server.address() as { port: number }).port;
  return { server, url: `http://127.0.0.1:${proxyPort}` };
}

/** A listening stub on 127.0.0.1; `handle` answers its requests. */
async function stub(
  handle: (req: IncomingMessage, body: string) => Promise<[number, string]>,
): Promise<{ server: Server; url: string; port: number }> {
  const server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk: Buffer) => (body += chunk.toString()));
    req.on("end", () => {
      void handle(req, body).then(([status, text]) => {
        res.writeHead(status, { "content-type": "application/json" });
        res.end(text);
      });
    });
  });
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  const port = (server.address() as { port: number }).port;
  return { server, url: `http://127.0.0.1:${port}`, port };
}

const close = (server: Server) =>
  new Promise<void>((resolve) => server.close(() => resolve()));

type Booted = {
  root: string;
  store: string;
  port: number;
  origin: string;
  logs: () => string;
  /** What it wrote to stderr: warnings and errors. */
  warnings: () => string;
  stop(): Promise<void>;
};

async function boot(
  port: number,
  renownUrl: string,
  publicUrl?: string,
  env: Record<string, string> = {},
): Promise<Booted> {
  const root = mkdtempSync(join(tmpdir(), "switchboard-bearer-audience-"));
  const store = join(root, "store");
  writeFileSync(
    join(root, "powerhouse.config.json"),
    JSON.stringify({ logLevel: "info" }),
  );
  let logs = "";
  // Warnings and errors: the logger writes them to stderr.
  let stderr = "";
  // Neither public URL comes from the shell: a developer's exported one
  // would make a host of neither an audience-URL host. A test sets its own.
  const inherited: NodeJS.ProcessEnv = { ...process.env };
  delete inherited.PUBLIC_URL;
  delete inherited.PH_SWITCHBOARD_PUBLIC_URL;
  const proc: ChildProcess = spawn(...SWITCHBOARD_COMMAND, {
    cwd: root,
    env: {
      ...inherited,
      PH_SWITCHBOARD_PORT: String(port),
      PH_USER_DATA_DIR: store,
      PH_IDENTITY_HOME: join(root, "switchboard-home"),
      RENOWN_URL: renownUrl,
      PH_REGISTRY_URL: renownUrl,
      AUTH_ENABLED: "false",
      BROWSER: "none",
      ...(publicUrl ? { PUBLIC_URL: publicUrl } : { PUBLIC_URL: "" }),
      ...env,
    },
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true,
  });
  proc.stdout?.on("data", (chunk: Buffer) => (logs += chunk.toString()));
  proc.stderr?.on("data", (chunk: Buffer) => {
    logs += chunk.toString();
    stderr += chunk.toString();
  });
  const origin = `http://localhost:${port}`;
  const start = Date.now();
  for (;;) {
    const ready = await fetch(`${origin}/ready`)
      .then((r) => r.status === 200)
      .catch(() => false);
    if (ready) break;
    if (Date.now() - start > 120_000 || proc.exitCode !== null) {
      // Nothing of a failed boot stays: its process, nor its folder.
      if (proc.exitCode === null) {
        await new Promise<void>((done) => {
          proc.once("close", () => done());
          proc.kill();
          setTimeout(() => done(), 10_000).unref();
        });
      }
      rmSync(root, { recursive: true, force: true });
      throw new Error(`The switchboard was not ready. Logs:\n${logs}`);
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  return {
    root,
    store,
    port,
    origin,
    logs: () => logs,
    warnings: () => stderr,
    async stop() {
      if (proc.exitCode === null) {
        await new Promise<void>((done) => {
          proc.once("close", () => done());
          proc.kill();
          setTimeout(() => {
            proc.kill("SIGKILL");
            done();
          }, 10_000).unref();
        });
      }
      rmSync(root, { recursive: true, force: true });
    },
  };
}

let renown: { server: Server; url: string };
const homes: string[] = [];

beforeAll(async () => {
  // The stub Renown knows nobody: every caller here is known by its record.
  renown = await stub(() => Promise.resolve([404, "{}"]));
});

afterAll(async () => {
  await close(renown.server);
  for (const home of homes) rmSync(home, { recursive: true, force: true });
});

describe("a host with PUBLIC_URL", () => {
  const PORT = 4027;
  let sb: Booted;
  let caller: TestCaller;

  beforeAll(async () => {
    sb = await boot(PORT, renown.url, "https://sb.f3g.test", {
      PUBLIC_URL_ALIASES: "https://www.sb.f3g.test,sb.f3g.example:8443",
    });
    caller = await testCaller({ dataDir: sb.store, url: sb.origin });
    homes.push(caller.home);
  }, 180_000);
  afterAll(async () => {
    // Unset when its boot failed.
    await (sb as Booted | undefined)?.stop();
  }, 30_000);

  it("takes a bearer that names it: its PUBLIC_URL, or a loopback name from this computer", async () => {
    for (const aud of [
      "https://sb.f3g.test",
      `localhost:${PORT}`,
      `127.0.0.1:${PORT}`,
    ]) {
      const answer = await post(PORT, await caller.bearer({ aud }));
      expect(answer.status, `${aud}: ${JSON.stringify(answer.body)}`).toBe(200);
    }
    // Its own default: the URL it was given.
    expect((await post(PORT, await caller.bearer())).status).toBe(200);
  });

  it("takes a bearer that names one of the other names it answers under (PUBLIC_URL_ALIASES)", async () => {
    for (const aud of ["https://www.sb.f3g.test", "sb.f3g.example:8443"]) {
      expectDocuments(
        await post(
          PORT,
          await caller.bearer({ aud }),
          "www.sb.f3g.test",
          DOCUMENTS_QUERY,
        ),
      );
    }
    const other = await post(
      PORT,
      await caller.bearer({ aud: "sb.f3g.example" }),
      "sb.f3g.example",
    );
    expect(other.body.reason).toBe("audience-mismatch");
  });

  it("serves a query that reaches a subgraph to a bearer that names its PUBLIC_URL", async () => {
    expectDocuments(
      await post(
        PORT,
        await caller.bearer({ aud: "https://sb.f3g.test" }),
        undefined,
        DOCUMENTS_QUERY,
      ),
    );
  });

  it("refuses a bearer a host it was sent to relays here", async () => {
    // H answers the caller and replays what it was sent at this host.
    const h = await stub(async (req) => {
      const replayed = await post(
        PORT,
        String(req.headers.authorization).split(" ")[1]!,
      );
      return [replayed.status, JSON.stringify(replayed.body)];
    });
    try {
      const forH = await caller.bearer({ aud: h.url });
      const answer = await fetch(`${h.url}/graphql`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${forH}`,
        },
        body: QUERY,
      });
      expect(answer.status).toBe(401);
      expect(await answer.json()).toMatchObject({
        reason: "audience-mismatch",
        errors: [{ extensions: { reason: "audience-mismatch" } }],
      });
      // The reason is in the challenge too.
      const direct = await post(PORT, forH);
      expect(direct.headers["www-authenticate"]).toBe(
        'Bearer error="invalid_token", error_description="audience-mismatch"',
      );
    } finally {
      await close(h.server);
    }
  });

  it("refuses a bearer a service on this computer relays under its own loopback name", async () => {
    // H listens on 127.0.0.1 too, and relays what it was sent with its own
    // Host and no forwarding header: from here it looks like a local client.
    let hPort = 0;
    const h = await stub(async (req) => {
      const replayed = await post(
        PORT,
        String(req.headers.authorization).split(" ")[1]!,
        `127.0.0.1:${hPort}`,
      );
      return [replayed.status, JSON.stringify(replayed.body)];
    });
    hPort = h.port;
    try {
      const answer = await fetch(`${h.url}/graphql`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${await caller.bearer({ aud: h.url })}`,
        },
        body: QUERY,
      });
      expect(answer.status).toBe(401);
      expect(await answer.json()).toMatchObject({
        reason: "audience-mismatch",
      });
    } finally {
      await close(h.server);
    }
  });

  it("refuses an enrolment a host relays here from its own challenge", async () => {
    // H fetches this host's challenge for the client, then posts the signed
    // request on: the client signed H's origin.
    const h = await stub(async (req, body) => {
      const answer = await fetch(`${sb.origin}${req.url}`, {
        method: req.method,
        headers: { "content-type": "application/json" },
        ...(req.method === "POST" ? { body } : {}),
      });
      return [answer.status, await answer.text()];
    });
    try {
      const credential = await buildAndSignCredential({
        signTypedData: (args) =>
          ENROLLER.signTypedData(
            args as unknown as Parameters<typeof ENROLLER.signTypedData>[0],
          ),
        address: ENROLLER.address,
        chainId: 1,
        app: "relayed",
        appId: "did:key:zRelayedBrowser",
      });
      const signTypedData = (args: unknown) =>
        ENROLLER.signTypedData(
          args as Parameters<typeof ENROLLER.signTypedData>[0],
        );
      await expect(
        enrolCredential({ hostUrl: h.url, credential, signTypedData }),
      ).rejects.toThrow(/signed for 127\.0\.0\.1:\d+, not this host/);
      expect(
        listCredentialRecords({ dataDir: sb.store }).filter(
          (r) => r.address === ENROLLER.address.toLowerCase(),
        ),
      ).toEqual([]);
      // Asked of this host at its own URL, it is kept.
      await expect(
        enrolCredential({ hostUrl: sb.origin, credential, signTypedData }),
      ).resolves.toMatchObject({ expiresAt: credential.expirationDate });
    } finally {
      await close(h.server);
    }
  });

  it("a host that answers as pre-F3g gets one retry, whose bearer is refused here and by the registry's check and lives a minute", async () => {
    // H verifies as a 6.3 host does: did-jwt without an audience, which
    // refuses any `aud`, with a 401 that names no reason.
    const sent: string[] = [];
    const h = await stub(async (req) => {
      const token = String(req.headers.authorization).split(" ")[1]!;
      sent.push(token);
      return (await verifyAuthBearerToken(token))
        ? [200, JSON.stringify({ data: { __typename: "Query" } })]
        : [401, JSON.stringify({ error: "Verification failed" })];
    });
    try {
      const url = `${h.url}/graphql`;
      const { response } = await fetchWithBearer(
        url,
        (target) => caller.bearer(target ? { aud: target.aud } : {}),
        (token) =>
          fetch(url, {
            method: "POST",
            headers: {
              "content-type": "application/json",
              ...(token ? { authorization: `Bearer ${token}` } : {}),
            },
            body: QUERY,
          }),
      );
      expect(response.status).toBe(200);
      // Once named, once more without: no third request.
      expect(sent).toHaveLength(2);
      expect(claimsOf(sent[0]!).aud).toBe(new URL(h.url).host);
      const retry = claimsOf(sent[1]!);
      expect(retry.aud).toBeUndefined();
      expect(retry.phAud).toBe(1);
      // It holds for a minute at most from when it was minted, just now.
      const left = retry.exp - Date.now() / 1000;
      expect(left).toBeGreaterThan(0);
      expect(left).toBeLessThanOrEqual(60);
      // Replayed here, it is refused: it names no host.
      const replayed = await post(PORT, sent[1]!);
      expect(replayed.status).toBe(401);
      expect(replayed.body.reason).toBe("audience-missing");
      // The registry checks by its audience set: refused before any lookup.
      expect(
        await verifyAuthCredential(sent[1]!, {
          audiences: ["registry.f3g.test"],
        }),
      ).toBeUndefined();
    } finally {
      await close(h.server);
      bearerAudiences.clear();
    }
  });

  it("refuses a marked bearer that names no host", async () => {
    const answer = await post(PORT, await caller.bearer({ aud: false }));
    expect(answer.status).toBe(401);
    expect(answer.body.reason).toBe("audience-missing");
  });

  it("still reads a 6.3 client's bearer (no marker, no aud)", async () => {
    const answer = await post(PORT, await caller.legacyBearer());
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
    expect(answer.body.data).toEqual({ __typename: "Query" });
  });

  it("does not take the Host a request gives, and names its PUBLIC_URL refusing it", async () => {
    const answer = await post(
      PORT,
      await caller.bearer({ aud: "sb.lan:4027" }),
      "sb.lan:4027",
    );
    expect(answer.status).toBe(401);
    expect(answer.body.reason).toBe("audience-mismatch");
    expect(answer.body.publicUrl).toBe("https://sb.f3g.test");
  });

  it("is an OAuth issuer on a network: registration and the device grant off loopback are read", async () => {
    // Empty requests: refused for what they lack, not for want of an issuer.
    const [register, device] = await Promise.all(
      OAUTH_STARTS.map(([path, type, body]) =>
        throughProxy(PORT, path, type, body),
      ),
    );
    expect(register).toMatchObject({
      status: 400,
      body: { error: "invalid_redirect_uri" },
    });
    expect(device).toMatchObject({
      status: 400,
      body: { error: "invalid_request" },
    });
  });

  it("closes a WebSocket whose bearer is for another host, naming why", async () => {
    const reasonOf = (token: string) =>
      new Promise<string>((resolve) => {
        const client = createClient({
          url: `ws://localhost:${PORT}/graphql/subscriptions`,
          webSocketImpl: WebSocket,
          retryAttempts: 0,
          lazy: true,
          connectionParams: { authorization: `Bearer ${token}` },
        });
        const done = (outcome: string) => {
          void client.dispose();
          resolve(outcome);
        };
        const timer = setTimeout(() => done("open"), 5_000);
        client.on("connected", () => {
          clearTimeout(timer);
          done("open");
        });
        client.subscribe(
          { query: "subscription { __typename }" },
          {
            next: () => undefined,
            error: (error: unknown) => {
              clearTimeout(timer);
              done((error as { reason?: string } | null)?.reason || "error");
            },
            complete: () => undefined,
          },
        );
      });
    expect(await reasonOf(await caller.bearer({ aud: "h.example.net" }))).toBe(
      "audience-mismatch",
    );
    expect(await reasonOf(await caller.bearer())).toBe("open");
  });
});

describe("a host without PUBLIC_URL", () => {
  const PORT = 4028;
  let sb: Booted;
  let caller: TestCaller;

  beforeAll(async () => {
    sb = await boot(PORT, renown.url);
    caller = await testCaller({ dataDir: sb.store, url: sb.origin });
    homes.push(caller.home);
  }, 180_000);
  afterAll(async () => {
    // Unset when its boot failed.
    await (sb as Booted | undefined)?.stop();
  }, 30_000);

  it("warns at boot that a host on a network should set PUBLIC_URL", () => {
    // It listens on every interface: a warning, which a LOG_LEVEL of warn shows.
    expect(sb.warnings()).toContain(
      "without PUBLIC_URL this host takes the name each request gives",
    );
  });

  it("takes a bearer that names the Host a request gives", async () => {
    const answer = await post(
      PORT,
      await caller.bearer({ aud: `sb.lan:${PORT}` }),
      `sb.lan:${PORT}`,
    );
    expect(answer.status, JSON.stringify(answer.body)).toBe(200);
  });

  it("serves a query that reaches a subgraph to a bearer that names the Host a request gives", async () => {
    // The supergraph's sub-request comes over loopback, as `localhost`: the
    // front request's verdict decides it, not that name.
    expectDocuments(
      await post(
        PORT,
        await caller.bearer({ aud: `sb.lan:${PORT}` }),
        `sb.lan:${PORT}`,
        DOCUMENTS_QUERY,
      ),
    );
  });

  it("serves it through a proxy that rewrites Host and names its own in X-Forwarded-Host", async () => {
    const proxy = await rewritingProxy(PORT);
    try {
      const answer = await fetch(`${proxy.url}/graphql`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${await caller.bearer({ aud: proxy.url })}`,
        },
        body: DOCUMENTS_QUERY,
      });
      expectDocuments({
        status: answer.status,
        headers: {},
        body: (await answer.json()) as Body,
      });
    } finally {
      await close(proxy.server);
    }
  });

  it("does not take a verdict a caller hands in: the handle header is no bearer", async () => {
    const answer = await new Promise<Answer>((resolve, reject) => {
      const r = httpRequest(
        {
          host: "127.0.0.1",
          port: PORT,
          path: "/graphql/r",
          method: "POST",
          headers: {
            "content-type": "application/json",
            "x-powerhouse-handed-auth": "x".repeat(43),
            authorization: "Bearer not-a-bearer",
          },
        },
        (res) => {
          let text = "";
          res.on("data", (chunk: Buffer) => (text += chunk.toString()));
          res.on("end", () =>
            resolve({
              status: res.statusCode ?? 0,
              headers: res.headers,
              body: JSON.parse(text) as Body,
            }),
          );
        },
      );
      r.on("error", reject);
      r.end(DOCUMENTS_QUERY);
    });
    expect(answer.status).toBe(401);
    expect(answer.body.reason).toBe("bad-bearer");
  });

  it("still refuses a bearer for another host, naming no name of its own", async () => {
    const answer = await post(
      PORT,
      await caller.bearer({ aud: "h.example.net" }),
      `sb.lan:${PORT}`,
    );
    expect(answer.status).toBe(401);
    expect(answer.body.reason).toBe("audience-mismatch");
    // The name a request came under (a proxy's upstream, often) is not
    // handed back: it has neither PUBLIC_URL nor an audience URL.
    expect(answer.body.expected).toBeUndefined();
    expect(answer.body.publicUrl).toBeUndefined();
  });
});

describe("a switchboard with PH_SWITCHBOARD_PUBLIC_URL and no PUBLIC_URL", () => {
  const PORT = 4029;
  let sb: Booted;
  let caller: TestCaller;

  beforeAll(async () => {
    sb = await boot(PORT, renown.url, undefined, {
      PH_SWITCHBOARD_PUBLIC_URL: "https://sb.f3g.test",
    });
    caller = await testCaller({ dataDir: sb.store, url: sb.origin });
    homes.push(caller.home);
  }, 180_000);
  afterAll(async () => {
    // Unset when its boot failed.
    await (sb as Booted | undefined)?.stop();
  }, 30_000);

  it("warns at boot naming it, and that what only PUBLIC_URL turns on stays off", () => {
    expect(sb.warnings()).toContain(
      "Bearers and enrolments must name https://sb.f3g.test (PH_SWITCHBOARD_PUBLIC_URL)",
    );
    expect(sb.warnings()).toContain(
      "Set PUBLIC_URL to the URL its clients use",
    );
    expect(sb.logs()).not.toContain(
      "without PUBLIC_URL this host takes the name each request gives",
    );
  });

  it("takes a bearer that names it, and refuses one for another host or for the Host a request gives", async () => {
    expectDocuments(
      await post(
        PORT,
        await caller.bearer({ aud: "https://sb.f3g.test" }),
        "sb.f3g.test",
        DOCUMENTS_QUERY,
      ),
    );
    for (const [aud, host] of [
      ["h.example.net", "sb.f3g.test"],
      [`sb.lan:${PORT}`, `sb.lan:${PORT}`],
    ]) {
      const refused = await post(PORT, await caller.bearer({ aud }), host);
      expect(refused.status, aud).toBe(401);
      expect(refused.body.reason, aud).toBe("audience-mismatch");
      // What it takes, which is not a PUBLIC_URL.
      expect(refused.body.expected, aud).toBe("https://sb.f3g.test");
      expect(refused.body.publicUrl, aud).toBeUndefined();
    }
  });

  it("refuses client registration and the device grant off loopback, as before F3g", async () => {
    for (const [path, type, body] of OAUTH_STARTS) {
      const answer = await throughProxy(PORT, path, type, body);
      expect(answer.status, path).toBe(503);
      expect(answer.body.error, path).toBe("temporarily_unavailable");
    }
    const metadata = await fetch(
      `http://127.0.0.1:${PORT}/.well-known/oauth-authorization-server`,
      { headers: { "x-forwarded-for": "203.0.113.7" } },
    );
    expect(metadata.status).toBe(404);
  });
});

describe("a switchboard whose PUBLIC_URL_ALIASES lists what is no origin", () => {
  it("does not start, naming the entry", async () => {
    const failed = await boot(4030, renown.url, "https://sb.f3g.test", {
      PUBLIC_URL_ALIASES: "https://www.sb.f3g.test,*.sb.f3g.test",
    }).then(
      async (sb) => {
        await sb.stop();
        return "";
      },
      (error: unknown) => String(error),
    );
    expect(failed).toContain(
      'PUBLIC_URL_ALIASES: "*.sb.f3g.test" is a wildcard',
    );
  }, 180_000);
});

/** The two requests an OAuth client starts with: an empty registration and device grant. */
const OAUTH_STARTS: [string, string, string][] = [
  ["/oauth/register", "application/json", "{}"],
  ["/oauth/device_authorization", "application/x-www-form-urlencoded", ""],
];

/** A POST from beyond this computer, as a proxy in front forwards it. */
async function throughProxy(
  port: number,
  path: string,
  type: string,
  body: string,
): Promise<{ status: number; body: { error?: string } }> {
  const answer = await fetch(`http://127.0.0.1:${port}${path}`, {
    method: "POST",
    headers: {
      "content-type": type,
      "x-forwarded-for": "203.0.113.7",
      "x-forwarded-proto": "https",
    },
    body,
  });
  return {
    status: answer.status,
    body: (await answer.json().catch(() => ({}))) as { error?: string },
  };
}
