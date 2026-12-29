import {
  mintSignInCode,
  newSignInSecret,
  type LocalSignInIssuer,
} from "@powerhousedao/shared/clis/local-sign-in";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import {
  createServer,
  request,
  type IncomingMessage,
  type ServerResponse,
} from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runConnectServer } from "../src/services/connect-server.js";
import { localSignInStep } from "../src/services/local-sign-in.js";
import type { ConnectPreviewArgs } from "../src/services/service-args.js";

/**
 * The sign-in endpoint of a served Connect (F3d), through a real server: what
 * it lets through, and what the code allows. The issuer is a stand-in that
 * records what it was asked; renown's own tests cover the credentials.
 */

const SESSION = "did:key:zDnaePageSessionKeyForTheTestOnly0000000";
const secret = newSignInSecret();
const asked: { method: string; args: Record<string, unknown> }[] = [];
/** What the server printed: one line per approval. */
const logged: string[] = [];
/** The server's clock, where a test sets it; else the real one. */
let clock: number | undefined;
let lockedUntilPassword = false;
/** How long the issuer's renew takes (a key's scrypt), where a test sets it. */
let renewDelayMs = 0;

const issued = (sessionDid: string) => ({
  ok: true as const,
  credential: { credentialSubject: { id: sessionDid, app: "connect" } },
  identity: {
    kind: "pseudonym" as const,
    address: "0xabc",
    label: "Anonymous 0xabc",
  },
  expiresAt: "2026-12-24T00:00:00.000Z",
  renewFrom: "2026-12-17T00:00:00.000Z",
  sessions: [],
});

const issuer: LocalSignInIssuer = {
  signIn: async (args) => {
    asked.push({ method: "signIn", args });
    if (renewDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, renewDelayMs));
    }
    if (lockedUntilPassword && args.password === undefined) {
      return { ok: false, status: 423, reason: "password-required" } as const;
    }
    if (lockedUntilPassword && args.password !== "pw") {
      return { ok: false, status: 401, reason: "wrong-password" } as const;
    }
    return issued(args.sessionDid);
  },
  renew: async (args) => {
    asked.push({ method: "renew", args });
    // A key's scrypt takes a while, where a test says so.
    if (renewDelayMs > 0) {
      await new Promise((resolve) => setTimeout(resolve, renewDelayMs));
    }
    // A key locked with "pw": any other password is a wrong one.
    if (args.password !== undefined && args.password !== "pw") {
      return { ok: false, status: 401, reason: "wrong-password" } as const;
    }
    return issued(SESSION);
  },
  unlock: (args) => {
    asked.push({ method: "unlock", args });
    return Promise.resolve({
      ok: true as const,
      sessions: [{ label: "agent", expiresAt: "x" }],
    });
  },
  renewSessions: () => Promise.resolve([]),
  // Signs for the grant's key once the bearer is a page's signed in here.
  hostSessionCredential: async ({ grant, ...args }) => {
    asked.push({ method: "hostSessionCredential", args });
    if (args.bearer !== "page.jwt") {
      return { ok: false, status: 401, reason: "not-issued-here" } as const;
    }
    const read = await grant();
    if (!read.ok) return read;
    return {
      ok: true as const,
      credential: {
        signedFor: read.sessionDid,
        label: read.label,
        days: read.days,
      },
    };
  },
};

/**
 * A switchboard's OAuth consent routes, as `__ph/approve` reads and posts
 * them: a few user codes, each a case.
 */
const switchboardAsked: { path: string; body?: unknown }[] = [];
let switchboardUrl: string;
let refuseApproval = false;
/** The grant's label as the switchboard makes it: the asked one, then its name. */
const labelled = (label: string) =>
  `${label} · ${new URL(switchboardUrl).host}`;
const switchboard = createServer((req, res) => {
  const url = new URL(req.url ?? "/", "http://x");
  const chunks: Buffer[] = [];
  req.on("data", (chunk: Buffer) => chunks.push(chunk));
  req.on("end", () => {
    const text = Buffer.concat(chunks).toString("utf8");
    switchboardAsked.push({
      path: `${url.pathname}${url.search}`,
      ...(text ? { body: JSON.parse(text) as unknown } : {}),
    });
    const reply = (status: number, body: unknown) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };
    if (url.pathname === "/oauth/device/pending") {
      const code = url.searchParams.get("user_code");
      const grant = {
        user_code: code,
        status: "pending",
        host: switchboardUrl,
        session_did: "did:key:zDnaeHostSessionKeyForTheTestOnly000000000",
        label: labelled("billing"),
        days: 7,
        client_id: "connect",
        nonce: "nonce-1",
      };
      const cases: Record<string, unknown> = {
        "WXYZ-BCDF": grant,
        "OTHR-CLNT": { ...grant, client_id: "ph-cli" },
        "DONE-DONE": { ...grant, status: "approved" },
        "SAID-NONO": { ...grant, status: "denied" },
        "ELSE-WHER": { ...grant, host: "http://elsewhere.example" },
        // A switchboard that showed the page one thing and answers another.
        "LONG-LIFE": { ...grant, days: 36500 },
        "SWAP-LABL": { ...grant, label: labelled("billing (all drives)") },
        "SWAP-KEYS": { ...grant, session_did: "did:key:zDnaeAnotherKey00000" },
        "BAD-LABEL": { ...grant, label: labelled("did:key:zDnaeLabel") },
        // This switchboard (H) relays V's grant, its host rewritten to H's.
        "RELA-YEDV": { ...grant, label: "billing · victim.example" },
      };
      if (code === "MOVE-AWAY") {
        res.writeHead(302, { location: `${switchboardUrl}/elsewhere` });
        res.end();
        return;
      }
      if (code === "HUGE-BODY") {
        reply(200, { ...grant, padding: "x".repeat(70 * 1024) });
        return;
      }
      if (code && cases[code]) reply(200, cases[code]);
      else reply(404, { error: "invalid_grant" });
      return;
    }
    if (url.pathname === "/oauth/device/approve" && req.method === "POST") {
      if (refuseApproval) {
        reply(400, {
          error: "invalid_request",
          error_description: "The credential has expired.",
        });
        return;
      }
      reply(200, {
        status: "approved",
        session: "3f9c1a2b",
        address: "0xabc",
        expires_at: "2026-12-04T00:00:00.000Z",
      });
      return;
    }
    reply(404, {});
  });
});

let dist: string;
let port: number;
let close: () => Promise<void>;

beforeAll(async () => {
  await new Promise<void>((done) =>
    switchboard.listen(0, "127.0.0.1", () => done()),
  );
  switchboardUrl = `http://127.0.0.1:${(switchboard.address() as AddressInfo).port}`;
  dist = mkdtempSync(join(tmpdir(), "ph-local-sign-in-"));
  writeFileSync(join(dist, "index.html"), "<!doctype html><title>app</title>");
  // The page's config names the switchboard: `__ph/approve` approves for it.
  writeFileSync(
    join(dist, "powerhouse.config.json"),
    JSON.stringify({
      connect: {
        instance: {
          remoteBackends: [
            { name: "sb", url: `${switchboardUrl}/d/powerhouse` },
          ],
        },
      },
    }),
  );
  const server = await runConnectServer(
    {
      outDir: dist,
      port: 0,
      host: "127.0.0.1",
      strictPort: true,
    } as ConnectPreviewArgs,
    undefined,
    dist,
    {
      localSignIn: {
        secret,
        issuer: () => Promise.resolve(issuer),
        log: (line) => logged.push(line),
        now: () => clock ?? Date.now(),
      },
    },
  );
  port = Number(new URL(server.resolvedUrls.local[0]!).port);
  close = () => server.close();
});

afterAll(async () => {
  await close();
  await new Promise<void>((done) => switchboard.close(() => done()));
  rmSync(dist, { recursive: true, force: true });
});

beforeEach(() => {
  asked.length = 0;
  logged.length = 0;
  clock = undefined;
  switchboardAsked.length = 0;
  lockedUntilPassword = false;
  refuseApproval = false;
  renewDelayMs = 0;
});

type Answer = {
  status: number;
  headers: IncomingMessage["headers"];
  body: Record<string, unknown>;
};

/** A request to this server, with the headers given as they are. */
function send(
  method: string,
  route: string,
  o: { headers?: Record<string, string>; body?: unknown } = {},
): Promise<Answer> {
  const host = `localhost:${port}`;
  const headers: Record<string, string> = {
    host,
    ...(method === "POST"
      ? { origin: `http://${host}`, "content-type": "application/json" }
      : {}),
    ...o.headers,
  };
  return new Promise((done, fail) => {
    const req = request(
      { host: "127.0.0.1", port, method, path: route, headers },
      (res) => {
        const chunks: Buffer[] = [];
        res.on("data", (chunk: Buffer) => chunks.push(chunk));
        res.on("end", () => {
          const text = Buffer.concat(chunks).toString("utf8");
          let body: Record<string, unknown>;
          try {
            body = JSON.parse(text) as Record<string, unknown>;
          } catch {
            body = { text };
          }
          done({ status: res.statusCode ?? 0, headers: res.headers, body });
        });
      },
    );
    req.on("error", fail);
    if (o.body !== undefined) req.write(JSON.stringify(o.body));
    req.end();
  });
}

const codeFor = (origin = `http://localhost:${port}`, now?: number) =>
  mintSignInCode(secret, origin, now === undefined ? {} : { now });

const signIn = (
  code: string,
  more: Record<string, unknown> = {},
  headers = {},
) =>
  send("POST", "/__ph/sign-in", {
    body: { code, sessionDid: SESSION, ...more },
    headers,
  });

describe("the sign-in endpoint", () => {
  it("says it is there, and gives a credential once for a code", async () => {
    expect((await send("GET", "/__ph/sign-in")).body).toEqual({
      available: true,
    });
    const code = codeFor();
    const first = await signIn(code);
    expect(first.status).toBe(200);
    expect(first.body).toMatchObject({
      ok: true,
      identity: { kind: "pseudonym" },
    });
    expect(first.headers["cache-control"]).toBe("no-store");
    expect(first.headers["access-control-allow-origin"]).toBeUndefined();
    expect(asked).toEqual([
      { method: "signIn", args: { sessionDid: SESSION } },
    ]);
    const again = await signIn(code);
    expect(again).toMatchObject({ status: 401, body: { reason: "used-code" } });
    expect(asked).toHaveLength(1);
  });

  it("refuses a code of another origin, another secret, or past its time", async () => {
    expect(await signIn(codeFor(`http://localhost:${port + 1}`))).toMatchObject(
      {
        status: 401,
        body: { reason: "bad-code" },
      },
    );
    expect(
      await signIn(
        mintSignInCode(newSignInSecret(), `http://localhost:${port}`),
      ),
    ).toMatchObject({ status: 401, body: { reason: "bad-code" } });
    expect(
      await signIn(codeFor(undefined, Date.now() - 11 * 60_000)),
    ).toMatchObject({ status: 401, body: { reason: "expired-code" } });
    expect(asked).toEqual([]);
  });

  it("answers only this computer's own pages", async () => {
    const code = codeFor();
    const cases: [Record<string, string>, string][] = [
      [{ origin: "http://evil.example" }, "bad-origin"],
      [{ origin: "null" }, "bad-origin"],
      [{ origin: `http://127.0.0.1:${port}` }, "bad-origin"],
      [{ host: "evil.example", origin: "http://evil.example" }, "bad-host"],
      [
        {
          host: `localhost:${port + 1}`,
          origin: `http://localhost:${port + 1}`,
        },
        "bad-host",
      ],
      [{ "x-forwarded-for": "192.168.1.5" }, "not-local"],
      [{ "sec-fetch-site": "cross-site" }, "bad-origin"],
    ];
    for (const [headers, reason] of cases) {
      const answer = await signIn(code, {}, headers);
      expect(answer, JSON.stringify(headers)).toMatchObject({
        status: 403,
        body: { reason },
      });
      expect(answer.headers["access-control-allow-origin"]).toBeUndefined();
    }
    // A POST with no Origin is no page of this server's.
    const bare = await send("POST", "/__ph/sign-in", {
      headers: { origin: "" },
      body: { code, sessionDid: SESSION },
    });
    expect(bare.status).toBe(403);
    // A cross-origin preflight gets no CORS answer.
    const preflight = await send("OPTIONS", "/__ph/sign-in", {
      headers: {
        origin: "http://evil.example",
        "access-control-request-method": "POST",
      },
    });
    expect(preflight.status).toBe(403);
    expect(preflight.headers["access-control-allow-origin"]).toBeUndefined();
    expect(asked).toEqual([]);
    // The rest of the app keeps its open CORS.
    const page = await send("GET", "/index.html");
    expect(page.headers["access-control-allow-origin"]).toBe("*");
  });

  it("refuses a request from another machine", () => {
    const step = localSignInStep({
      secret,
      issuer: () => Promise.resolve(issuer),
      port: () => port,
    });
    let status = 0;
    let body = "";
    const res = {
      headersSent: false,
      writeHead: (code: number) => {
        status = code;
        return res;
      },
      end: (text: string) => {
        body = text;
      },
    } as unknown as ServerResponse;
    step(
      {
        url: "/__ph/sign-in",
        method: "GET",
        headers: { host: `localhost:${port}` },
        socket: { remoteAddress: "192.168.1.5" },
      } as unknown as IncomingMessage,
      res,
      () => {
        throw new Error("passed on");
      },
    );
    step.dispose();
    expect(status).toBe(403);
    expect(JSON.parse(body)).toEqual({ reason: "not-local" });
  });

  it("keeps a code while it asks the password, and burns it after five wrong ones", async () => {
    lockedUntilPassword = true;
    const code = codeFor();
    expect(await signIn(code)).toMatchObject({
      status: 423,
      body: { reason: "password-required" },
    });
    for (let left = 4; left >= 0; left--) {
      expect(await signIn(code, { password: "no" })).toMatchObject({
        status: 401,
        body: { reason: "wrong-password", triesLeft: left },
      });
    }
    expect(await signIn(code, { password: "pw" })).toMatchObject({
      status: 401,
      body: { reason: "used-code" },
    });
    const fresh = codeFor();
    expect((await signIn(fresh, { password: "pw" })).status).toBe(200);
  });

  it("renews and unlocks for a page's bearer, and asks for one", async () => {
    expect(await send("POST", "/__ph/renew", { body: {} })).toMatchObject({
      status: 401,
      body: { reason: "bad-bearer" },
    });
    const renewed = await send("POST", "/__ph/renew", {
      headers: { authorization: "Bearer page.jwt" },
      body: {},
    });
    expect(renewed.status).toBe(200);
    const unlocked = await send("POST", "/__ph/unlock", {
      headers: { authorization: "Bearer page.jwt" },
      body: { password: "pw", sessions: ["agent"] },
    });
    expect(unlocked).toMatchObject({ status: 200, body: { ok: true } });
    expect(
      await send("POST", "/__ph/unlock", {
        headers: { authorization: "Bearer page.jwt" },
        body: { sessions: ["agent"] },
      }),
    ).toMatchObject({ status: 400, body: { reason: "bad-request" } });
    // The page's bearer must name the endpoint as the page reached it (F3g).
    const audiences = [`localhost:${port}`];
    expect(asked).toEqual([
      { method: "renew", args: { bearer: "page.jwt", audiences } },
      {
        method: "unlock",
        args: {
          bearer: "page.jwt",
          password: "pw",
          sessions: ["agent"],
          audiences,
        },
      },
    ]);
    expect(await send("GET", "/__ph/renew")).toMatchObject({
      status: 405,
      body: { reason: "bad-method" },
    });
  });

  it("counts and slows wrong passwords on a page's bearer, five at most, until a sign-in by link", async () => {
    // A page's bearer: its signer is the page's session key.
    const payload = Buffer.from(JSON.stringify({ iss: SESSION })).toString(
      "base64url",
    );
    const bearer = { authorization: `Bearer e30.${payload}.sig` };
    const renew = (password: string) =>
      send("POST", "/__ph/renew", { headers: bearer, body: { password } });
    clock = Date.now();
    expect(await renew("no")).toMatchObject({
      status: 401,
      body: { reason: "wrong-password", triesLeft: 4 },
    });
    // At once again: slowed, and the issuer is not asked.
    const asks = asked.length;
    expect(await renew("no")).toMatchObject({
      status: 429,
      body: { reason: "slow-down", retryAfterMs: 1000 },
    });
    expect(asked).toHaveLength(asks);
    for (const [wait, left] of [
      [1000, 3],
      [2000, 2],
      [4000, 1],
      [8000, 0],
    ] as const) {
      clock += wait;
      expect(await renew("no")).toMatchObject({
        status: 401,
        body: { reason: "wrong-password", triesLeft: left },
      });
    }
    // Five: no more tries, the right password included, on any route.
    clock += 60_000;
    expect(await renew("pw")).toMatchObject({
      status: 429,
      body: { reason: "too-many-tries" },
    });
    expect(
      await send("POST", "/__ph/unlock", {
        headers: bearer,
        body: { password: "pw", sessions: ["agent"] },
      }),
    ).toMatchObject({ status: 429, body: { reason: "too-many-tries" } });
    // A sign-in by link is the person's own: the page tries afresh.
    expect((await signIn(codeFor(undefined, clock))).status).toBe(200);
    expect((await renew("pw")).status).toBe(200);
  });

  it("counts password tries while they run: of many sent at once, at most five reach the key", async () => {
    // A page session of its own, whose code fires wrong passwords at once.
    const payload = Buffer.from(
      JSON.stringify({ iss: "did:key:zDnaeParallelPageKeyForTheTestOnly0000" }),
    ).toString("base64url");
    const bearer = { authorization: `Bearer e30.${payload}.sig` };
    renewDelayMs = 300;
    const answers = await Promise.all(
      Array.from({ length: 40 }, (_, i) =>
        send("POST", "/__ph/renew", {
          headers: bearer,
          body: { password: `guess-${i}` },
        }),
      ),
    );
    const tried = asked.filter(
      (each) => each.method === "renew" && each.args.password !== undefined,
    );
    expect(tried.length).toBeGreaterThan(0);
    expect(tried.length).toBeLessThanOrEqual(5);
    expect(answers.filter((each) => each.status === 401)).toHaveLength(
      tried.length,
    );
    expect(answers.filter((each) => each.status === 429)).toHaveLength(
      40 - tried.length,
    );
    // Five wrong ones counted: no more tries on any route, the right one
    // included, until a sign-in by link.
    if (tried.length === 5) {
      expect(
        await send("POST", "/__ph/renew", {
          headers: bearer,
          body: { password: "pw" },
        }),
      ).toMatchObject({ status: 429, body: { reason: "too-many-tries" } });
    }
  });

  it("counts a code's password tries while they run", async () => {
    lockedUntilPassword = true;
    renewDelayMs = 300;
    const code = codeFor();
    const answers = await Promise.all(
      Array.from({ length: 20 }, (_, i) =>
        signIn(code, { password: `guess-${i}` }),
      ),
    );
    const tried = asked.filter(
      (each) => each.method === "signIn" && each.args.password !== undefined,
    );
    expect(tried.length).toBeGreaterThan(0);
    expect(tried.length).toBeLessThanOrEqual(5);
    expect(
      answers.filter((each) => each.body.reason === "wrong-password"),
    ).toHaveLength(tried.length);
    expect(
      answers.every((each) =>
        ["wrong-password", "slow-down", "used-code"].includes(
          String(each.body.reason),
        ),
      ),
    ).toBe(true);
  });

  it("takes JSON only", async () => {
    const answer = await send("POST", "/__ph/sign-in", {
      headers: { "content-type": "text/plain" },
      body: { code: codeFor(), sessionDid: SESSION },
    });
    expect(answer).toMatchObject({
      status: 400,
      body: { reason: "bad-request" },
    });
  });
});

describe("approving a host session (__ph/approve)", () => {
  /** What the page showed the person: the switchboard's first answer. */
  const shown = () => ({
    sessionDid: "did:key:zDnaeHostSessionKeyForTheTestOnly000000000",
    label: labelled("billing"),
    days: 7,
  });
  const approve = (
    body: Record<string, unknown>,
    headers: Record<string, string> = { authorization: "Bearer page.jwt" },
  ) =>
    send("POST", "/__ph/approve", { headers, body: { ...shown(), ...body } });

  it("approves a grant the page asked its configured switchboard for, as the person", async () => {
    const answer = await approve({
      hostUrl: `${switchboardUrl}/`,
      userCode: "WXYZ-BCDF",
    });
    expect(answer).toMatchObject({
      status: 200,
      body: {
        ok: true,
        session: "3f9c1a2b",
        address: "0xabc",
        expiresAt: "2026-12-04T00:00:00.000Z",
      },
    });
    expect(answer.headers["access-control-allow-origin"]).toBeUndefined();
    // The page's bearer names this endpoint (F3g), as for renew.
    expect(asked).toEqual([
      {
        method: "hostSessionCredential",
        args: { bearer: "page.jwt", audiences: [`localhost:${port}`] },
      },
    ]);
    // The grant was read from the switchboard, and the credential for its
    // key posted back with the page's nonce.
    expect(switchboardAsked).toEqual([
      { path: "/oauth/device/pending?user_code=WXYZ-BCDF" },
      {
        path: "/oauth/device/approve",
        body: {
          user_code: "WXYZ-BCDF",
          nonce: "nonce-1",
          credential: {
            signedFor: "did:key:zDnaeHostSessionKeyForTheTestOnly000000000",
            label: labelled("billing"),
            days: 7,
          },
        },
      },
    ]);
    // The sign outside the page: a line in the terminal as it signs, then
    // the outcome.
    expect(logged).toEqual([
      `Signing access token "${labelled("billing")}" for ${switchboardUrl} (7 days)`,
      `Approved access token "${labelled("billing")}" for ${switchboardUrl}`,
    ]);
  });

  it("approves nothing for a switchboard this Connect is not configured for, and never asks it", async () => {
    for (const hostUrl of [
      "http://127.0.0.1:1",
      `${switchboardUrl}/other`,
      "file:///etc/passwd",
    ]) {
      const answer = await approve({ hostUrl, userCode: "WXYZ-BCDF" });
      expect(answer.status, hostUrl).toBeGreaterThanOrEqual(400);
      expect(answer.body.reason, hostUrl).toMatch(
        /^(unconfigured-host|bad-request)$/,
      );
    }
    expect(switchboardAsked).toEqual([]);
  });

  it("approves only a pending code of this switchboard's that this Connect asked for", async () => {
    const cases: [string, number, string][] = [
      ["OTHR-CLNT", 403, "other-client"],
      ["ELSE-WHER", 409, "other-host"],
      ["DONE-DONE", 409, "already-approved"],
      ["SAID-NONO", 409, "not-pending"],
      ["NONE-SUCH", 404, "unknown-code"],
    ];
    for (const [userCode, status, reason] of cases) {
      const answer = await approve({ hostUrl: switchboardUrl, userCode });
      expect(answer, userCode).toMatchObject({ status, body: { reason } });
      expect(typeof answer.body.error, userCode).toBe("string");
    }
    // Nothing was approved.
    expect(
      switchboardAsked.filter((call) => call.path === "/oauth/device/approve"),
    ).toEqual([]);
  });

  it("signs only what the page showed: a switchboard that showed 30 days and answers 36500 gets nothing", async () => {
    const changed: [Record<string, unknown>, RegExp][] = [
      // The page showed 30 days; the switchboard now says 36500.
      [{ userCode: "LONG-LIFE", days: 30 }, /its days \(36500, shown 30\)/],
      [{ userCode: "SWAP-LABL" }, /its label \("billing \(all drives\) · /],
      [{ userCode: "SWAP-KEYS" }, /its key/],
    ];
    for (const [body, error] of changed) {
      const answer = await approve({ hostUrl: switchboardUrl, ...body });
      expect(answer, String(body.userCode)).toMatchObject({
        status: 409,
        body: { reason: "grant-changed" },
      });
      expect(String(answer.body.error)).toMatch(error);
    }
    // Shown as it is, a grant outside the rules is still not signed.
    const outside: Record<string, unknown>[] = [
      { userCode: "LONG-LIFE", days: 36500 },
      { userCode: "BAD-LABEL", label: labelled("did:key:zDnaeLabel") },
    ];
    for (const body of outside) {
      const answer = await approve({ hostUrl: switchboardUrl, ...body });
      expect(answer, String(body.userCode)).toMatchObject({
        status: 409,
        body: { reason: "bad-grant" },
      });
    }
    expect(
      switchboardAsked.filter((call) => call.path === "/oauth/device/approve"),
    ).toEqual([]);
    // Without what the page showed, nothing is asked at all.
    const bare = await send("POST", "/__ph/approve", {
      headers: { authorization: "Bearer page.jwt" },
      body: { hostUrl: switchboardUrl, userCode: "WXYZ-BCDF" },
    });
    expect(bare).toMatchObject({
      status: 400,
      body: { reason: "bad-request" },
    });
  });

  it("signs nothing for a grant whose label names another host: the relay of V's grant by H", async () => {
    // H (this switchboard) shows V's grant as its own: `host` is H's, the
    // label V's. The page showed it as it is; nothing is signed.
    const host = new URL(switchboardUrl).host;
    const answer = await approve({
      hostUrl: switchboardUrl,
      userCode: "RELA-YEDV",
      label: "billing · victim.example",
    });
    expect(answer).toMatchObject({
      status: 409,
      body: { reason: "bad-grant" },
    });
    expect(String(answer.body.error)).toContain(
      `names victim.example, not ${host}, where it is approved: approving it would let ${host} sign as you at victim.example`,
    );
    expect(
      switchboardAsked.filter((call) => call.path === "/oauth/device/approve"),
    ).toEqual([]);
    // The grant H made itself, under its own name, is approved.
    expect(
      (await approve({ hostUrl: switchboardUrl, userCode: "WXYZ-BCDF" }))
        .status,
    ).toBe(200);
  });

  it("asks nothing of the switchboard for a page not signed in here", async () => {
    const answer = await approve(
      { hostUrl: switchboardUrl, userCode: "WXYZ-BCDF" },
      { authorization: "Bearer stranger.jwt" },
    );
    expect(answer).toMatchObject({
      status: 401,
      body: { reason: "not-issued-here" },
    });
    expect(switchboardAsked).toEqual([]);
    expect(
      await approve({ hostUrl: switchboardUrl, userCode: "WXYZ-BCDF" }, {}),
    ).toMatchObject({ status: 401, body: { reason: "bad-bearer" } });
    expect(await approve({ hostUrl: switchboardUrl })).toMatchObject({
      status: 400,
      body: { reason: "bad-request" },
    });
  });

  it("follows no redirect of the switchboard's, and reads no answer past 64 KB", async () => {
    const moved = await approve({
      hostUrl: switchboardUrl,
      userCode: "MOVE-AWAY",
    });
    expect(moved).toMatchObject({
      status: 502,
      body: { reason: "host-unreachable" },
    });
    expect(String(moved.body.error)).toContain("no redirect is followed");
    expect(
      switchboardAsked.filter((call) => call.path.startsWith("/elsewhere")),
    ).toEqual([]);
    const huge = await approve({
      hostUrl: switchboardUrl,
      userCode: "HUGE-BODY",
    });
    expect(huge).toMatchObject({
      status: 409,
      body: { reason: "host-refused" },
    });
    expect(String(huge.body.error)).toContain("answered more than 64 KB");
  });

  it("says what the switchboard answered when it refuses the approval", async () => {
    refuseApproval = true;
    expect(
      await approve({ hostUrl: switchboardUrl, userCode: "WXYZ-BCDF" }),
    ).toMatchObject({
      status: 409,
      body: { reason: "host-refused", error: "The credential has expired." },
    });
    // Signed before the switchboard answered: the line shows at signing,
    // then the outcome. A switchboard that keeps the credential and answers
    // an error is seen too.
    expect(logged).toEqual([
      `Signing access token "${labelled("billing")}" for ${switchboardUrl} (7 days)`,
      `Not approved: access token "${labelled("billing")}" for ${switchboardUrl}: The credential has expired.`,
    ]);
  });

  it("answers only this computer's own pages", async () => {
    const answer = await approve(
      { hostUrl: switchboardUrl, userCode: "WXYZ-BCDF" },
      { authorization: "Bearer page.jwt", origin: "http://evil.example" },
    );
    expect(answer).toMatchObject({
      status: 403,
      body: { reason: "bad-origin" },
    });
    expect(asked).toEqual([]);
    expect(switchboardAsked).toEqual([]);
  });
});
