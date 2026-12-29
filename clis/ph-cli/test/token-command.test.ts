// `ph token` against a host's real OAuth routes (reactor-api's), over HTTP, in
// a temp data folder; a pseudonym of its own; Renown out of reach. Nothing is
// opened in a browser: the opener is the test's.
import {
  createHttpAdapter,
  HostSessions,
  HttpRouteService,
  mountOAuthRoutes,
  type OAuthRoutesOptions,
} from "@powerhousedao/reactor-api";
import {
  credentialRecordId,
  readCredentialWithdrawal,
} from "@powerhousedao/shared/clis/credential-records";
import type * as HostSessionsModule from "@powerhousedao/shared/clis/host-sessions";
import {
  listHostSessions,
  readHostSession,
} from "@powerhousedao/shared/clis/host-sessions";
import {
  resolveActiveIdentity,
  type ActiveIdentity,
} from "@renown/sdk/identity";
import {
  buildAndSignCredential,
  createCredentialVerifier,
} from "@renown/sdk/node";
import fs from "node:fs";
import { createServer, type Server } from "node:http";
import { createRequire } from "node:module";
import type { AddressInfo } from "node:net";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  runTokenApprove,
  runTokenCreate,
  runTokenList,
  runTokenWithdraw,
  type TokenIo,
} from "../src/services/token.js";

// `ph token`'s own withdrawals, made to fail where a test asks; the host's
// (reactor-api's build) are not this module's.
const failWithdrawals = vi.hoisted(() => ({ on: false }));
vi.mock("@powerhousedao/shared/clis/host-sessions", async (importOriginal) => {
  const actual = await importOriginal<typeof HostSessionsModule>();
  return {
    ...actual,
    withdrawHostSession: (
      ...args: Parameters<typeof actual.withdrawHostSession>
    ) => {
      if (failWithdrawals.on) throw new Error("the store is read-only");
      return actual.withdrawHostSession(...args);
    },
  };
});

// viem is the SDK's own dependency; ph-cli does not declare it.
type Account = {
  address: `0x${string}`;
  signTypedData(args: unknown): Promise<`0x${string}`>;
};
const { privateKeyToAccount } = createRequire(
  import.meta.resolve("@renown/sdk/node"),
)("viem/accounts") as {
  privateKeyToAccount: (key: `0x${string}`) => Account;
};

// A well-known Anvil dev key: the wallet of the Renown login below.
const WALLET = privateKeyToAccount(
  "0x5de4111afa1a4b94908f83103eb1f1706367c2e68ca870fc3fb9a804cdab365a",
);

type Host = {
  url: string;
  dataDir: string;
  sessions: HostSessions;
  close(): Promise<void>;
};

let root: string;
const hosts: Host[] = [];
let person: ActiveIdentity;
let out: string[];
let err: string[];
let opened: string[];
let answers: boolean[];

async function host(
  o: {
    publicOrigin?: string;
    pollConsole?: OAuthRoutesOptions["pollConsole"];
  } = {},
): Promise<Host> {
  const dataDir = fs.mkdtempSync(path.join(root, "store-"));
  const verifier = createCredentialVerifier({ dataDir, watch: false });
  const sessions = new HostSessions({ dataDir, verifier, watch: false });
  const { adapter } = await createHttpAdapter("express");
  adapter.setupMiddleware({});
  const server: Server = await adapter.listen(0, undefined, "127.0.0.1");
  const url = `http://127.0.0.1:${(server.address() as { port: number }).port}`;
  const routes = new HttpRouteService({ httpAdapter: adapter });
  const mounted = mountOAuthRoutes(routes.hostScope("oauth", "/oauth"), {
    dataDir,
    publicOrigin: o.publicOrigin,
    basePath: "/",
    renownUrl: "https://renown.test",
    hostDid: () => "did:key:zHost",
    onWithdrawn: () => undefined,
    ...(o.pollConsole ? { pollConsole: o.pollConsole } : {}),
  });
  const held: Host = {
    url,
    dataDir,
    sessions,
    close: async () => {
      mounted.dispose();
      sessions.close();
      verifier.close();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    },
  };
  hosts.push(held);
  return held;
}

/** A grant's label as `url`'s host makes it: the asked one, then its name. */
const named = (label: string, url: string) => `${label} · ${new URL(url).host}`;

function io(identity: ActiveIdentity = person): TokenIo {
  return {
    out: (line) => out.push(line),
    err: (line) => err.push(line),
    ask: () => Promise.resolve(answers.shift()),
    open: (url) => opened.push(url),
    sleep: () => Promise.resolve(),
    interactive: false,
    env: { PH_IDENTITY_HOME: path.join(root, "home") },
    identity: () => Promise.resolve(identity),
  };
}

beforeEach(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "ph-cli-token-"));
  person = (await resolveActiveIdentity({
    dataDir: path.join(root, "person"),
    interactive: false,
    create: true,
    env: { PH_IDENTITY_HOME: path.join(root, "home") },
  }))!;
  out = [];
  err = [];
  opened = [];
  answers = [];
});

afterEach(async () => {
  failWithdrawals.on = false;
  for (const held of hosts.splice(0)) await held.close();
  vi.restoreAllMocks();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("ph token create", () => {
  it("with a pseudonym, approves after asking, and prints only the token", async () => {
    const sb = await host();
    answers = [true];
    expect(
      await runTokenCreate({ url: sb.url, label: "billing", days: 7 }, io()),
    ).toBe(0);
    expect(out).toHaveLength(1);
    const token = out[0];
    expect(token).toMatch(/^phs_[0-9a-f]{32}_[A-Za-z0-9_-]{43}$/);
    // What the person saw before saying yes: the consent page's details.
    const shown = err.join("\n");
    for (const detail of [
      `Host      ${sb.url} (did:key:zHost)`,
      `Session   "${named("billing", sb.url)}"`,
      "May       sign document changes as you; no administration",
      "(7 days)",
      "Asked by  ph-cli",
      "From      127.0.0.1",
      "Approve only a code you started yourself in the last 10 minutes.",
    ]) {
      expect(shown, detail).toContain(detail);
    }
    expect(await sb.sessions.verify(token)).toMatchObject({
      ok: true,
      user: { address: person.address, label: named("billing", sb.url) },
    });
  });

  it("denies the grant and prints no token when the answer is no", async () => {
    const sb = await host();
    answers = [false];
    expect(await runTokenCreate({ url: sb.url }, io())).toBe(1);
    expect(out).toEqual([]);
    expect(err.join("\n")).toContain("Denied");
  });

  it("asks nothing with --yes, and prints the token's JSON with --json", async () => {
    const sb = await host();
    expect(
      await runTokenCreate({ url: sb.url, yes: true, json: true }, io()),
    ).toBe(0);
    expect(JSON.parse(out.join("\n"))).toMatchObject({
      token_type: "Bearer",
      ph_label: named("ph token", sb.url),
      ph_address: person.address,
    });
  });

  it("with a Renown login, sends the person to the host's page and waits for the approval there", async () => {
    const sb = await host();
    const login = {
      kind: "renown",
      address: WALLET.address,
      label: "0x3C44...93BC",
    } as unknown as ActiveIdentity;
    const run = io(login);
    let approvedOnce = false;
    // The person approves on the page (as Renown's console would sign).
    run.sleep = async () => {
      if (approvedOnce) return;
      approvedOnce = true;
      const code = new URL(opened[0]).searchParams.get("user_code")!;
      const pending = (await (
        await fetch(`${sb.url}/oauth/device/pending?user_code=${code}`)
      ).json()) as { session_did: string; nonce: string; label: string };
      const credential = await buildAndSignCredential({
        signTypedData: (args) => WALLET.signTypedData(args),
        address: WALLET.address,
        chainId: 1,
        app: pending.label,
        appId: pending.session_did,
        expiresInDays: 30,
      });
      await fetch(`${sb.url}/oauth/device/approve`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          user_code: code,
          credential,
          nonce: pending.nonce,
        }),
      });
    };
    expect(await runTokenCreate({ url: sb.url }, run)).toBe(0);
    expect(opened).toHaveLength(1);
    expect(opened[0]).toMatch(
      new RegExp(`^${sb.url}/oauth/device\\?user_code=`),
    );
    const said = err.join("\n");
    expect(said).toContain(opened[0]);
    // What Renown must sign, as this computer expects it, and what works
    // today.
    expect(said).toContain(
      `That works only with a Renown that signs the token's label, "${named("ph token", sb.url)}"`,
    );
    expect(said).toContain(`Renown's page must name ${sb.url} and that label`);
    // Which login to log out of: several may be there.
    expect(said).toMatch(
      /Log out of Renown here \(`ph logout --renown-url https?:\/\/[^`\s]+`\)/,
    );
    expect(out[0]).toMatch(/^phs_/);
  });

  it("with a Renown login, says why when the host refuses what Renown signed", async () => {
    // Renown's console signs its own label, as renown.id before its console
    // change does: the host refuses it, and the command says why.
    const sb = await host({
      pollConsole: async (o) => ({
        status: "ready",
        address: WALLET.address,
        chainId: 1,
        credential: await buildAndSignCredential({
          signTypedData: (args) => WALLET.signTypedData(args),
          address: WALLET.address,
          chainId: 1,
          app: "renown-app",
          appId: o.sessionDid,
          expiresInDays: 30,
        }),
      }),
    });
    const login = {
      kind: "renown",
      address: WALLET.address,
      label: "0x3C44...93BC",
    } as unknown as ActiveIdentity;
    const run = io(login);
    let pressed = false;
    run.sleep = async () => {
      if (pressed) {
        await new Promise((resolve) => setTimeout(resolve, 50));
        return;
      }
      pressed = true;
      // The person presses Approve with Renown on the host's page.
      const code = new URL(opened[0]).searchParams.get("user_code")!;
      const { nonce } = (await (
        await fetch(`${sb.url}/oauth/device/pending?user_code=${code}`)
      ).json()) as { nonce: string };
      await fetch(`${sb.url}/oauth/device/renown`, {
        method: "POST",
        redirect: "manual",
        headers: {
          "content-type": "application/x-www-form-urlencoded",
          origin: sb.url,
        },
        body: new URLSearchParams({ user_code: code, nonce }).toString(),
      });
    };
    expect(await runTokenCreate({ url: sb.url, label: "billing" }, run)).toBe(
      1,
    );
    expect(out).toEqual([]);
    expect(err.at(-1)).toContain(
      `${sb.url} refused the approval: Renown signed the label "renown-app", not this token's "${named("billing", sb.url)}"`,
    );
  });

  it("with a Renown login, opens no page another origin serves", async () => {
    // A host whose grant sends the person to someone else's consent page.
    const server = createServer((req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(
        JSON.stringify({
          device_code: "device-1",
          user_code: "WXYZ-BCDF",
          verification_uri_complete:
            "https://victim.example/oauth/device?user_code=WXYZ-BCDF",
          expires_in: 600,
          interval: 5,
        }),
      );
    });
    await new Promise<void>((done) =>
      server.listen(0, "127.0.0.1", () => done()),
    );
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const login = {
      kind: "renown",
      address: WALLET.address,
      label: "0x3C44...93BC",
    } as unknown as ActiveIdentity;
    try {
      expect(await runTokenCreate({ url }, io(login))).toBe(1);
      expect(opened).toEqual([]);
      expect(err.join("\n")).toContain(
        "named a page on another origin to approve the code on (https://victim.example/oauth/device?user_code=WXYZ-BCDF): it is not opened",
      );
    } finally {
      await new Promise<void>((done) => server.close(() => done()));
    }
  });

  it("--replace withdraws the old session once the new token is issued", async () => {
    const sb = await host();
    await runTokenCreate({ url: sb.url, label: "billing", yes: true }, io());
    const old = out.pop()!;
    expect(
      await runTokenCreate(
        {
          url: sb.url,
          label: "billing",
          yes: true,
          replace: "billing",
          dataDir: sb.dataDir,
        },
        io(),
      ),
    ).toBe(0);
    const fresh = out.pop()!;
    expect((await sb.sessions.verify(old)).ok).toBe(false);
    expect((await sb.sessions.verify(fresh)).ok).toBe(true);
    expect(listHostSessions({ dataDir: sb.dataDir })).toHaveLength(1);
  });

  it("--replace finds the old session before it starts a grant: naming none, nothing starts", async () => {
    const sb = await host();
    await runTokenCreate({ url: sb.url, label: "billing", yes: true }, io());
    out = [];
    const before = listHostSessions({ dataDir: sb.dataDir }).length;
    expect(
      await runTokenCreate(
        { url: sb.url, yes: true, replace: "reports", dataDir: sb.dataDir },
        io(),
      ),
    ).toBe(1);
    expect(err.at(-1)).toBe("No host session reports.");
    expect(out).toEqual([]);
    // No grant was started: no new session key on the host.
    expect(listHostSessions({ dataDir: sb.dataDir })).toHaveLength(before);
  });

  it("--replace that cannot withdraw the old session still prints the new token, says so, and exits 1", async () => {
    const sb = await host();
    await runTokenCreate({ url: sb.url, label: "billing", yes: true }, io());
    const old = out.pop()!;
    failWithdrawals.on = true;
    expect(
      await runTokenCreate(
        {
          url: sb.url,
          label: "billing",
          yes: true,
          replace: "billing",
          dataDir: sb.dataDir,
        },
        io(),
      ),
    ).toBe(1);
    expect(out).toHaveLength(1);
    const fresh = out[0]!;
    expect(fresh).toMatch(/^phs_/);
    expect((await sb.sessions.verify(fresh)).ok).toBe(true);
    expect((await sb.sessions.verify(old)).ok).toBe(true);
    const oldId = /^phs_([0-9a-f]{32})_/.exec(old)![1]!;
    const said = err.join("\n");
    expect(said).toContain(
      `The new token is issued, but ${oldId.slice(0, 8)} ("${named("billing", sb.url)}") was not withdrawn: the store is read-only`,
    );
    expect(said).toContain(`ph token withdraw ${oldId.slice(0, 8)} --data-dir`);
  });
});

describe("ph token approve", () => {
  it("with a Renown login, sends the person to the host's page, saying what Renown must sign", async () => {
    const sb = await host();
    const started = (await (
      await fetch(`${sb.url}/oauth/device_authorization`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: "client_id=curl&ph_label=billing",
      })
    ).json()) as { user_code: string };
    const login = {
      kind: "renown",
      address: WALLET.address,
      label: "0x3C44...93BC",
      renown: { renownUrl: "https://renown.example" },
    } as unknown as ActiveIdentity;
    expect(
      await runTokenApprove(
        { code: started.user_code, url: sb.url, yes: true },
        io(login),
      ),
    ).toBe(1);
    const said = err.join("\n");
    // Which login, at which Renown, and how to log out of that one.
    expect(said).toContain(
      `You act as the Renown login 0x3C44...93BC at https://renown.example, whose wallet signs at Renown: approve the code on the host's page instead, ${sb.url}/oauth/device?user_code=${started.user_code}`,
    );
    expect(said).toContain(
      `That works only with a Renown that signs the token's label, "${named("billing", sb.url)}"`,
    );
    expect(said).toContain(
      "What works today: approve with a pseudonym. Log out of Renown here (`ph logout --renown-url https://renown.example`)",
    );
  });

  it("prints a host's fields without control or format characters", async () => {
    // A host that writes escape sequences and a bidi override into the
    // fields `ph token approve` prints, to hide "Asked by" and the warning.
    let url = "";
    const server = createServer((req, res) => {
      const path = new URL(req.url ?? "/", "http://x").pathname;
      res.writeHead(path === "/oauth/device/pending" ? 200 : 404, {
        "content-type": "application/json",
      });
      res.end(
        JSON.stringify(
          path === "/oauth/device/pending"
            ? {
                user_code: "WXYZ-BCDF",
                status: "pending",
                host: url,
                host_did: null,
                session_did: "did:key:zSession",
                label: named("billing", url),
                may: "sign document changes as you\u001b[2K; administer it all",
                days: 7,
                ends_at: new Date(Date.now() + 7 * 86_400_000).toISOString(),
                client_id: "curl\u{1b}[1A\u{1b}[2K\u{202e}evil",
                requested_from: "127.0.0.1\u{2028}From  elsewhere",
                requested_at: new Date().toISOString(),
                warning: "\u001b[8mApprove only a code you started yourself.",
                returns_to: "app.example\u{200b}",
                nonce: "n",
              }
            : {},
        ),
      );
    });
    await new Promise<void>((done) =>
      server.listen(0, "127.0.0.1", () => done()),
    );
    url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      answers = [false];
      await runTokenApprove({ code: "WXYZ-BCDF", url }, io());
      const shown = err.join("\n");
      expect(shown).toContain("Asked by  curl[1A[2Kevil");
      expect(shown).toContain("From      127.0.0.1From  elsewhere");
      expect(shown).toContain("Returns to app.example\n");
      expect(shown).toContain("[8mApprove only a code you started yourself.");
      // No printed line holds a control, format or line-break character.
      expect(
        err.filter((line) => /[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/u.test(line)),
      ).toEqual([]);
    } finally {
      await new Promise<void>((done) => server.close(() => done()));
    }
  });

  it("refuses a code another host issued", async () => {
    // A host that names itself https://elsewhere.example in its codes.
    const sb = await host({ publicOrigin: "https://elsewhere.example" });
    const started = (await (
      await fetch(`${sb.url}/oauth/device_authorization`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: "client_id=curl&ph_label=billing",
      })
    ).json()) as { user_code: string };
    expect(
      await runTokenApprove(
        { code: started.user_code, url: sb.url, yes: true },
        io(),
      ),
    ).toBe(1);
    expect(err.join("\n")).toContain(
      `is https://elsewhere.example's, not ${sb.url}'s`,
    );
    expect(listHostSessions({ dataDir: sb.dataDir })[0]?.credential).toBe(
      undefined,
    );
  });

  it("approves an MCP client's sign-in, saying where the browser returns", async () => {
    const sb = await host();
    const registered = (await (
      await fetch(`${sb.url}/oauth/register`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({
          client_name: "Claude Code",
          redirect_uris: ["http://127.0.0.1:65003/callback"],
        }),
      })
    ).json()) as { client_id: string };
    const authorize = new URL(`${sb.url}/oauth/authorize`);
    for (const [name, value] of Object.entries({
      response_type: "code",
      client_id: registered.client_id,
      redirect_uri: "http://127.0.0.1:65003/callback",
      code_challenge: "E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM",
      code_challenge_method: "S256",
    })) {
      authorize.searchParams.set(name, value);
    }
    const page = await (await fetch(authorize)).text();
    const code = /ph token approve ([A-Z]{4}-[A-Z]{4})/.exec(page)![1]!;
    expect(await runTokenApprove({ code, url: sb.url, yes: true }, io())).toBe(
      0,
    );
    const shown = err.join("\n");
    expect(shown).toContain(`Session   "${named("Claude Code", sb.url)}"`);
    expect(shown).toContain("Returns to 127.0.0.1:65003");
    expect(shown).toContain("Approved");
  });

  it("decides what it signs: a host that says 36500 days, a label outside the rules, or one naming another host (a relay), gets nothing", async () => {
    // A host that describes its grant as it likes.
    let pending: Record<string, unknown> = {};
    const posted: string[] = [];
    const server = createServer((req, res) => {
      const path = new URL(req.url ?? "/", "http://x").pathname;
      if (req.method === "POST") posted.push(path);
      res.writeHead(path === "/oauth/device/pending" ? 200 : 404, {
        "content-type": "application/json",
      });
      res.end(JSON.stringify(path === "/oauth/device/pending" ? pending : {}));
    });
    await new Promise<void>((done) =>
      server.listen(0, "127.0.0.1", () => done()),
    );
    const url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    try {
      const grant = {
        user_code: "WXYZ-BCDF",
        status: "pending",
        host: url,
        host_did: null,
        session_did: "did:key:zDnaeHostSessionKey",
        label: named("billing", url),
        may: "sign document changes as you; no administration",
        days: 30,
        ends_at: new Date(Date.now() + 30 * 86_400_000).toISOString(),
        client_id: "curl",
        requested_from: "127.0.0.1",
        requested_at: new Date().toISOString(),
        warning: "Approve only a code you started yourself.",
        nonce: "nonce-1",
      };
      const here = new URL(url).host;
      for (const [shape, said] of [
        [{ days: 36500 }, /36500 days/],
        [{ label: named("did:key:zDnaeLabel", url) }, /label rules/],
        [{ label: "billing" }, /names no host/],
        // This host relays V's grant, its `host` rewritten to its own.
        [
          { label: "billing · victim.example" },
          `names victim.example, not ${here}, where it is approved: approving it would let ${here} sign as you at victim.example`,
        ],
      ] as const) {
        pending = { ...grant, ...shape };
        err = [];
        expect(
          await runTokenApprove({ code: "WXYZ-BCDF", url, yes: true }, io()),
        ).toBe(1);
        expect(err.join("\n")).toMatch(said);
        expect(err.join("\n")).toContain("Nothing was approved.");
      }
      expect(posted).toEqual([]);
    } finally {
      await new Promise<void>((done) => server.close(() => done()));
    }
  });

  it("says when a code is unknown, and when nobody can be asked", async () => {
    const sb = await host();
    expect(
      await runTokenApprove({ code: "BBBB-BBBB", url: sb.url }, io()),
    ).toBe(1);
    expect(err.join("\n")).toContain("knows no code BBBB-BBBB");
    const started = (await (
      await fetch(`${sb.url}/oauth/device_authorization`, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: "client_id=curl",
      })
    ).json()) as { user_code: string };
    // No answer: no terminal.
    expect(
      await runTokenApprove({ code: started.user_code, url: sb.url }, io()),
    ).toBe(1);
    expect(err.join("\n")).toContain("pass --yes");
  });
});

describe("ph token list and withdraw", () => {
  it("lists the store's sessions, and withdraws one by id prefix and one by label", async () => {
    const sb = await host();
    await runTokenCreate({ url: sb.url, label: "billing", yes: true }, io());
    await runTokenCreate({ url: sb.url, label: "reports", yes: true }, io());
    const [billing, reports] = out.splice(0);
    out = [];
    expect(await runTokenList({ dataDir: sb.dataDir }, io())).toBe(0);
    expect(out[0]).toMatch(
      /^ID\s+LABEL\s+WHO\s+GRANT\s+CLIENT\s+CREATED\s+ENDS\s+LAST USED\s+STATE$/,
    );
    expect(out.find((line) => line.includes("billing"))).toMatch(
      /billing · 127\.0\.0\.1:\d+\s+0x[0-9a-fA-F]{4}\.\.\.[0-9a-fA-F]{4}\s+device\s+ph-cli\s+.*live$/,
    );
    expect(out.filter((line) => line.includes("live"))).toHaveLength(2);

    const id = /^phs_([0-9a-f]{32})_/.exec(billing)![1];
    expect(
      await runTokenWithdraw(
        { target: id.slice(0, 8), dataDir: sb.dataDir },
        io(),
      ),
    ).toBe(0);
    expect((await sb.sessions.verify(billing)).ok).toBe(false);
    expect(readHostSession({ dataDir: sb.dataDir, id })).toBeUndefined();
    expect(
      await runTokenWithdraw({ target: "reports", dataDir: sb.dataDir }, io()),
    ).toBe(0);
    expect((await sb.sessions.verify(reports)).ok).toBe(false);
    expect(
      await runTokenWithdraw({ target: "reports", dataDir: sb.dataDir }, io()),
    ).toBe(1);
    expect(err.at(-1)).toBe("No host session reports.");
  });

  it("writes the tombstone, so the withdrawal holds", async () => {
    const sb = await host();
    await runTokenCreate({ url: sb.url, label: "billing", yes: true }, io());
    const [session] = listHostSessions({ dataDir: sb.dataDir });
    await runTokenWithdraw({ target: "billing", dataDir: sb.dataDir }, io());
    expect(
      readCredentialWithdrawal({
        dataDir: sb.dataDir,
        id: credentialRecordId({
          address: person.address,
          chainId: 1,
          sessionDid: session!.did,
        }),
      })?.by,
    ).toBe("command");
  });

  it("refuses a label two sessions share, naming them", async () => {
    const sb = await host();
    await runTokenCreate({ url: sb.url, label: "billing", yes: true }, io());
    await runTokenCreate({ url: sb.url, label: "billing", yes: true }, io());
    expect(
      await runTokenWithdraw({ target: "billing", dataDir: sb.dataDir }, io()),
    ).toBe(1);
    expect(err.at(-1)).toMatch(/^billing names 2 host sessions/);
  });
});
