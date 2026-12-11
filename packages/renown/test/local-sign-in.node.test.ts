import {
  listCredentialRecords,
  withdrawCredentialRecords,
  writeCredentialRecord,
  type CredentialLike,
} from "@powerhousedao/shared/clis/credential-records";
import {
  ensurePseudonym,
  loginPaths,
  loginPathsAt,
  readActiveIdentity,
} from "@powerhousedao/shared/clis/identity";
import type {
  LocalSignInIssued,
  LocalSignInIssuer,
} from "@powerhousedao/shared/clis/local-sign-in";
import {
  readSessionFile,
  sessionFilePath,
  writeSessionFile,
} from "@powerhousedao/shared/clis/sessions";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  buildAndSignCredential,
  verifyCredentialSignature,
} from "../src/credential.js";
import { MemoryKeyStorage } from "../src/crypto/memory-key-storage.js";
import { RenownCryptoBuilder } from "../src/crypto/renown-crypto-builder.js";
import { resolveActiveIdentity } from "../src/identity.js";
import { createLocalSignInIssuer } from "../src/local-sign-in.js";
import type { PowerhouseVerifiableCredential } from "../src/types.js";

const AGENT = "vetra agent vetra-agent";
const CHEAP_KDF = { n: 1024, r: 8, p: 1, dklen: 32 };
const DAY = 86_400_000;

let root: string;
let dataDir: string;
let env: Record<string, string | undefined>;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "renown-local-sign-in-"));
  dataDir = path.join(root, "store");
  env = { PH_IDENTITY_HOME: path.join(root, "home") };
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

/** A page: its session key, and bearers that carry its credential. */
async function page() {
  const crypto = await new RenownCryptoBuilder()
    .withKeyPairStorage(new MemoryKeyStorage())
    .build();
  return {
    did: crypto.did,
    bearer: (issued: { credential: unknown }) =>
      crypto.getBearerToken(
        (issued.credential as PowerhouseVerifiableCredential).issuer
          .ethereumAddress,
        {
          expiresIn: 600,
          credential: issued.credential as PowerhouseVerifiableCredential,
        },
      ),
  };
}

function issued(result: unknown): LocalSignInIssued {
  expect(result).toMatchObject({ ok: true });
  return result as LocalSignInIssued;
}

function agentFile() {
  return sessionFilePath({
    place: "data-folder",
    label: AGENT,
    address: "",
    dataDir,
    env,
  });
}

async function locked(): Promise<LocalSignInIssuer> {
  await ensurePseudonym({ dataDir, env, password: "pw", kdf: CHEAP_KDF });
  return createLocalSignInIssuer({ dataDir, sessions: [AGENT], env });
}

describe("createLocalSignInIssuer", () => {
  it("issues a 30-day connect credential for the page's key, recorded as the browser's", async () => {
    const issuer = createLocalSignInIssuer({ dataDir, env });
    const { did } = await page();
    const result = issued(await issuer.signIn({ sessionDid: did }));
    // Nobody logged in and no pseudonym: it is made at this signature.
    const person = readActiveIdentity({ dataDir, env })!;
    expect(person.kind).toBe("pseudonym");
    const credential = result.credential as PowerhouseVerifiableCredential;
    expect(credential.credentialSubject).toEqual({ id: did, app: "connect" });
    expect(credential.issuer.ethereumAddress).toBe(person.address);
    expect(await verifyCredentialSignature(credential)).toBe(true);
    const lifetime = Date.parse(result.expiresAt) - Date.now();
    expect(lifetime).toBeGreaterThan(29 * DAY);
    expect(lifetime).toBeLessThanOrEqual(30 * DAY);
    expect(Date.parse(result.expiresAt) - Date.parse(result.renewFrom)).toBe(
      7 * DAY,
    );
    expect(result.identity).toEqual({
      kind: "pseudonym",
      address: person.address,
      label: expect.stringMatching(/^Anonymous 0x/) as string,
    });
    expect(listCredentialRecords({ dataDir })).toMatchObject([
      { sessionDid: did, label: "connect", source: "browser" },
    ]);
    // A plain key leaves the declared sessions to issue their own.
    expect(result.sessions).toEqual([]);
  });

  it("refuses a session key that is no did:key", async () => {
    const issuer = createLocalSignInIssuer({ dataDir, env });
    expect(await issuer.signIn({ sessionDid: "did:pkh:eip155:1:0x1" })).toEqual(
      { ok: false, status: 400, reason: "bad-session" },
    );
  });

  it("asks a locked key's password, refuses a wrong one, and unlocks once", async () => {
    const issuer = await locked();
    const { did } = await page();
    expect(await issuer.signIn({ sessionDid: did })).toEqual({
      ok: false,
      status: 423,
      reason: "password-required",
    });
    expect(await issuer.signIn({ sessionDid: did, password: "no" })).toEqual({
      ok: false,
      status: 401,
      reason: "wrong-password",
    });
    const result = issued(
      await issuer.signIn({ sessionDid: did, password: "pw" }),
    );
    // The declared session that cannot ask got its credential too.
    expect(result.sessions).toEqual([
      { label: AGENT, expiresAt: expect.any(String) as string },
    ]);
    const agent = readSessionFile(agentFile())!;
    expect(agent.credential?.credentialSubject).toEqual({
      id: agent.did,
      app: AGENT,
    });
    expect(
      listCredentialRecords({ dataDir }).map((r) => [r.label, r.source]),
    ).toEqual(
      expect.arrayContaining([
        ["connect", "browser"],
        [AGENT, "cli"],
      ]),
    );
    // Kept unlocked in memory: no password again while the process runs.
    const other = await page();
    issued(await issuer.signIn({ sessionDid: other.did }));
  });

  it("renews for a bearer that names the endpoint, given its names (F3g)", async () => {
    const issuer = createLocalSignInIssuer({ dataDir, env });
    const crypto = await new RenownCryptoBuilder()
      .withKeyPairStorage(new MemoryKeyStorage())
      .build();
    const first = issued(await issuer.signIn({ sessionDid: crypto.did }));
    const credential = first.credential as PowerhouseVerifiableCredential;
    const bearer = (aud?: string) =>
      crypto.getBearerToken(credential.issuer.ethereumAddress, {
        expiresIn: 600,
        credential,
        ...(aud ? { aud } : {}),
      });
    const audiences = ["localhost:3000"];
    expect(
      await issuer.renew({ bearer: await bearer("localhost:4000"), audiences }),
    ).toEqual({ ok: false, status: 401, reason: "audience-mismatch" });
    expect(await issuer.renew({ bearer: await bearer(), audiences })).toEqual({
      ok: false,
      status: 401,
      reason: "audience-missing",
    });
    issued(
      await issuer.renew({ bearer: await bearer("localhost:3000"), audiences }),
    );
  });

  it("renews for a bearer that carries a credential it issued, and nothing else", async () => {
    const issuer = createLocalSignInIssuer({ dataDir, env });
    const tab = await page();
    const first = issued(await issuer.signIn({ sessionDid: tab.did }));
    const renewed = issued(
      await issuer.renew({ bearer: await tab.bearer(first) }),
    );
    const credential = renewed.credential as PowerhouseVerifiableCredential;
    expect(credential.id).not.toBe(
      (first.credential as PowerhouseVerifiableCredential).id,
    );
    expect(credential.credentialSubject.id).toBe(tab.did);

    // A credential another key signed is no credential of this computer's.
    const stranger = await page();
    const elsewhere = createLocalSignInIssuer({
      dataDir: path.join(root, "elsewhere"),
      env: { PH_IDENTITY_HOME: path.join(root, "home-2") },
    });
    const foreign = issued(
      await elsewhere.signIn({ sessionDid: stranger.did }),
    );
    expect(
      await issuer.renew({ bearer: await stranger.bearer(foreign) }),
    ).toEqual({ ok: false, status: 401, reason: "not-issued-here" });
    expect(await issuer.renew({ bearer: "not a jwt" })).toEqual({
      ok: false,
      status: 401,
      reason: "bad-bearer",
    });

    // Withdrawn in the store: renewal refuses, and says why.
    const ids = listCredentialRecords({ dataDir }).map((r) => r.id);
    withdrawCredentialRecords({ dataDir, ids, by: "command" });
    expect(await issuer.renew({ bearer: await tab.bearer(renewed) })).toEqual({
      ok: false,
      status: 401,
      reason: "withdrawn",
    });
  });

  it("refuses to renew a credential past its date", async () => {
    const issuer = createLocalSignInIssuer({ dataDir, env });
    const tab = await page();
    const person = await resolveActiveIdentity({
      dataDir,
      interactive: false,
      create: true,
      env,
    });
    // Ended a day ago: the pseudonym's own key signs it, past the rules its
    // `issueSessionCredential` keeps.
    const credential = await buildAndSignCredential({
      signTypedData: person!.signTypedData!,
      address: person!.address as `0x${string}`,
      chainId: 1,
      app: "connect",
      appId: tab.did,
      expiresInDays: -1,
    });
    writeCredentialRecord({
      dataDir,
      credential: credential as CredentialLike,
      source: "browser",
    });
    expect(
      await issuer.renew({ bearer: await tab.bearer({ credential }) }),
    ).toEqual({ ok: false, status: 401, reason: "expired" });
  });

  it("leaves the login of the host's Renown to the page, and not another's", async () => {
    const A = "https://renown.acme.test";
    const paths = loginPathsAt(A, env);
    fs.mkdirSync(paths.dir, { recursive: true });
    fs.writeFileSync(
      paths.file,
      JSON.stringify({
        renownUrl: A,
        user: {
          address: "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed",
          chainId: 1,
          networkId: "eip155",
          did: "did:pkh:eip155:1:0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed",
          credential: {
            id: "urn:uuid:login-a",
            expirationDate: new Date(Date.now() + DAY).toISOString(),
          },
        },
      }),
    );
    const atA = createLocalSignInIssuer({ dataDir, env, renownUrl: A });
    const { did } = await page();
    expect(await atA.signIn({ sessionDid: did })).toMatchObject({
      ok: false,
      status: 409,
      reason: "renown-login",
    });
    // A host of another Renown signs in as the pseudonym instead.
    const atB = createLocalSignInIssuer({
      dataDir,
      env,
      renownUrl: "https://renown.beta.test",
    });
    expect(await atB.signIn({ sessionDid: did })).not.toMatchObject({
      reason: "renown-login",
    });
  });

  it("leaves a Renown login to the page's own sign-in", async () => {
    const paths = loginPaths(env);
    fs.mkdirSync(paths.dir, { recursive: true });
    fs.writeFileSync(
      paths.file,
      JSON.stringify({
        user: {
          address: "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed",
          chainId: 1,
          networkId: "eip155",
          did: "did:pkh:eip155:1:0x5aaeb6053f3e94c9b9a09f33669435e7ef1beaed",
          credential: {
            id: "urn:uuid:login-1",
            expirationDate: new Date(Date.now() + DAY).toISOString(),
          },
        },
      }),
    );
    const issuer = createLocalSignInIssuer({ dataDir, env });
    const { did } = await page();
    expect(await issuer.signIn({ sessionDid: did })).toMatchObject({
      ok: false,
      status: 409,
      reason: "renown-login",
      label: expect.any(String) as string,
    });
  });

  it("unlocks the declared sessions for a signed-in page, and no other", async () => {
    const issuer = await locked();
    const tab = await page();
    const first = issued(
      await issuer.signIn({ sessionDid: tab.did, password: "pw" }),
    );
    const bearer = await tab.bearer(first);
    expect(
      await issuer.unlock({ bearer, password: "pw", sessions: ["mcp other"] }),
    ).toEqual({ ok: false, status: 403, reason: "undeclared-session" });

    // After a restart the key is locked again: the page's bearer and the
    // password issue the agent's credential.
    fs.rmSync(agentFile());
    const restarted = createLocalSignInIssuer({
      dataDir,
      sessions: [AGENT],
      env,
    });
    expect(
      await restarted.unlock({ bearer, password: "no", sessions: [AGENT] }),
    ).toEqual({ ok: false, status: 401, reason: "wrong-password" });
    expect(
      await restarted.unlock({ bearer, password: "pw", sessions: [AGENT] }),
    ).toEqual({
      ok: true,
      sessions: [{ label: AGENT, expiresAt: expect.any(String) as string }],
    });
    expect(
      readSessionFile(agentFile())?.credential?.credentialSubject.app,
    ).toBe(AGENT);
  });

  it("renews the declared sessions near their end while unlocked", async () => {
    const issuer = await locked();
    expect(await issuer.renewSessions()).toEqual([]);
    const tab = await page();
    issued(await issuer.signIn({ sessionDid: tab.did, password: "pw" }));
    const before = readSessionFile(agentFile())!;
    // Far from its end: kept.
    expect(await issuer.renewSessions()).toEqual([
      { label: AGENT, expiresAt: before.credential!.expirationDate },
    ]);
    writeSessionFile(agentFile(), {
      ...before,
      credential: {
        ...before.credential!,
        expirationDate: new Date(Date.now() + 10 * DAY).toISOString(),
      },
    });
    const [renewed] = await issuer.renewSessions();
    expect(Date.parse(renewed!.expiresAt!) - Date.now()).toBeGreaterThan(
      29 * DAY,
    );
    expect(readSessionFile(agentFile())!.credential!.id).not.toBe(
      before.credential!.id,
    );
  });
});

describe("a host session's credential for a signed-in page (F3e part 2)", () => {
  // Base58 only: a did:key the endpoint takes.
  const HOST_KEY = "did:key:zDnaeHostSessionKeyFromTheSwitchboardForTheTest1";
  // The switchboard the grant was read from, and the label it made.
  const AUTHORITY = "sb.test:4001";
  const LABEL = `billing script · ${AUTHORITY}`;

  it("signs the switchboard's session key under the grant's label and days, recording nothing here", async () => {
    const issuer = createLocalSignInIssuer({ dataDir, env });
    const tab = await page();
    const first = issued(await issuer.signIn({ sessionDid: tab.did }));
    const asked: string[] = [];
    const result = await issuer.hostSessionCredential({
      bearer: await tab.bearer(first),
      grant: () => {
        asked.push("grant");
        return Promise.resolve({
          ok: true,
          sessionDid: HOST_KEY,
          label: LABEL,
          days: 7,
          authority: AUTHORITY,
        });
      },
    });
    expect(asked).toEqual(["grant"]);
    expect(result).toMatchObject({ ok: true });
    const credential = (result as { credential: unknown })
      .credential as PowerhouseVerifiableCredential;
    const person = readActiveIdentity({ dataDir, env })!;
    expect(credential.credentialSubject).toEqual({
      id: HOST_KEY,
      app: LABEL,
    });
    expect(credential.issuer.ethereumAddress).toBe(person.address);
    expect(await verifyCredentialSignature(credential)).toBe(true);
    const lifetime = Date.parse(credential.expirationDate!) - Date.now();
    expect(lifetime).toBeGreaterThan(6.9 * DAY);
    expect(lifetime).toBeLessThanOrEqual(7 * DAY);
    // The switchboard records it when it approves; this store keeps the page's only.
    expect(listCredentialRecords({ dataDir })).toMatchObject([
      { sessionDid: tab.did, label: "connect" },
    ]);
  });

  it("asks the switchboard nothing for a page not signed in here, and hands back what the endpoint refused", async () => {
    const issuer = createLocalSignInIssuer({ dataDir, env });
    const asked: string[] = [];
    const grant = () => {
      asked.push("grant");
      return Promise.resolve({
        ok: false as const,
        status: 403 as const,
        reason: "unconfigured-host" as const,
        error: "not configured",
      });
    };
    const stranger = await page();
    const elsewhere = createLocalSignInIssuer({
      dataDir: path.join(root, "elsewhere"),
      env: { PH_IDENTITY_HOME: path.join(root, "home-2") },
    });
    const foreign = issued(
      await elsewhere.signIn({ sessionDid: stranger.did }),
    );
    expect(
      await issuer.hostSessionCredential({
        bearer: await stranger.bearer(foreign),
        grant,
      }),
    ).toEqual({ ok: false, status: 401, reason: "not-issued-here" });
    expect(
      await issuer.hostSessionCredential({ bearer: "not a jwt", grant }),
    ).toEqual({ ok: false, status: 401, reason: "bad-bearer" });
    expect(asked).toEqual([]);

    const tab = await page();
    const first = issued(await issuer.signIn({ sessionDid: tab.did }));
    expect(
      await issuer.hostSessionCredential({
        bearer: await tab.bearer(first),
        grant,
      }),
    ).toEqual({
      ok: false,
      status: 403,
      reason: "unconfigured-host",
      error: "not configured",
    });
    expect(asked).toEqual(["grant"]);
  });

  it("decides what it signs: a grant of 36500 days, under a label outside the rules, or naming another host, gets nothing", async () => {
    const issuer = createLocalSignInIssuer({ dataDir, env });
    const tab = await page();
    const first = issued(await issuer.signIn({ sessionDid: tab.did }));
    const bearer = await tab.bearer(first);
    const grantOf = (label: string, days: number) => () =>
      Promise.resolve({
        ok: true as const,
        sessionDid: HOST_KEY,
        label,
        days,
        authority: AUTHORITY,
      });
    for (const [label, days, said] of [
      [LABEL, 36500, /36500 days/],
      [LABEL, 31, /31 days/],
      [LABEL, 0.5, /0\.5 days/],
      [`did:key:zDnaeLabel · ${AUTHORITY}`, 7, /label rules/],
      [`${"x".repeat(65)} · ${AUTHORITY}`, 7, /label rules/],
      ["billing script", 7, /names no host/],
      // The switchboard relays another host's grant: its label names V.
      [
        "billing script · victim.example",
        7,
        /names victim\.example, not sb\.test:4001/,
      ],
    ] as const) {
      const result = await issuer.hostSessionCredential({
        bearer,
        grant: grantOf(label, days),
      });
      expect(result, `${label} ${days}`).toMatchObject({
        ok: false,
        status: 409,
        reason: "bad-grant",
      });
      expect((result as { error: string }).error).toMatch(said);
    }
  });

  it("reads the grant outside its queue: a switchboard that takes its time holds no sign-in", async () => {
    const issuer = createLocalSignInIssuer({ dataDir, env });
    const tab = await page();
    const first = issued(await issuer.signIn({ sessionDid: tab.did }));
    let answer!: () => void;
    const answered = new Promise<void>((resolve) => (answer = resolve));
    const approving = issuer.hostSessionCredential({
      bearer: await tab.bearer(first),
      grant: async () => {
        await answered;
        return {
          ok: true as const,
          sessionDid: HOST_KEY,
          label: LABEL,
          days: 7,
          authority: AUTHORITY,
        };
      },
    });
    // While the switchboard has not answered, another page signs in.
    const other = await page();
    expect(await issuer.signIn({ sessionDid: other.did })).toMatchObject({
      ok: true,
    });
    answer();
    expect(await approving).toMatchObject({ ok: true });
  });

  it("takes no other kind of record for a page: a host session labelled connect is none", async () => {
    const issuer = createLocalSignInIssuer({ dataDir, env });
    const tab = await page();
    const first = issued(await issuer.signIn({ sessionDid: tab.did }));
    const bearer = await tab.bearer(first);
    expect(await issuer.renew({ bearer })).toMatchObject({ ok: true });
    // The same credential, recorded as the local switchboard records a host
    // session's: its key is a switchboard's, not a page's.
    writeCredentialRecord({
      dataDir,
      credential: first.credential as CredentialLike,
      source: "host-session",
    });
    expect(await issuer.renew({ bearer })).toEqual({
      ok: false,
      status: 401,
      reason: "not-issued-here",
    });
  });

  it("asks a locked key's password again in a new process", async () => {
    const before = await locked();
    const tab = await page();
    const first = issued(
      await before.signIn({ sessionDid: tab.did, password: "pw" }),
    );
    const grant = () =>
      Promise.resolve({
        ok: true as const,
        sessionDid: HOST_KEY,
        label: LABEL,
        days: 1,
        authority: AUTHORITY,
      });
    // The server restarted: the key is locked again.
    const issuer = createLocalSignInIssuer({ dataDir, env });
    const bearer = await tab.bearer(first);
    expect(await issuer.hostSessionCredential({ bearer, grant })).toEqual({
      ok: false,
      status: 423,
      reason: "password-required",
    });
    expect(
      await issuer.hostSessionCredential({ bearer, grant, password: "no" }),
    ).toEqual({ ok: false, status: 401, reason: "wrong-password" });
    expect(
      await issuer.hostSessionCredential({ bearer, grant, password: "pw" }),
    ).toMatchObject({ ok: true });
  });
});
