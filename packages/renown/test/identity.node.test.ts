import {
  listCredentialRecords,
  withdrawCredentialRecords,
} from "@powerhousedao/shared/clis/credential-records";
import { DEFAULT_RENOWN_URL } from "@powerhousedao/shared/constants";
import {
  canonicalRenownUrl,
  ensurePseudonym,
  listLogins,
  loginPaths,
  loginPathsAt,
  readActiveIdentity,
  renownFolderName,
  readLogin,
  readLoginFile,
} from "@powerhousedao/shared/clis/identity";
import { fileAccessList } from "@powerhousedao/shared/clis/owner-only";
import {
  didOfP256Jwk,
  newSession,
  readSessionFile,
  sessionFilePath,
  writeSessionFile,
} from "@powerhousedao/shared/clis/sessions";
import { carriedCredentialOf } from "../src/carried-credential.js";
import { createSignatureVerifier } from "../src/crypto/signer.js";
import { verifyAuthBearerToken } from "../src/utils.js";
import { bearerAudiences } from "../src/bearer-audience.js";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { privateKeyToAccount } from "viem/accounts";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  buildAndSignCredential,
  recoverCredentialSigner,
  verifyCredentialSignature,
} from "../src/credential.js";
import {
  CREDENTIAL_ROUTES,
  recoverCredentialRecordRequestSigner,
  type CredentialRecordRequest,
} from "../src/credential-enrolment.js";
import { NodeKeyStorage } from "../src/crypto/node-key-storage.js";
import { RenownCryptoBuilder } from "../src/crypto/renown-crypto-builder.js";
import {
  checkLoginAt,
  consoleApprovalUrl,
  envSessionKey,
  homeLoginRenown,
  keyFileDid,
  LoginExpiredError,
  logoutHome,
  openSession,
  pollConsoleCredential,
  pollSessionApproval,
  readHomeLogin,
  resolveActiveIdentity,
  SessionApprovalRequiredError,
  SessionWithdrawnError,
  startSessionApproval,
  withdrawLogin,
  withdrawLoginAt,
} from "../src/identity.js";
import { NodeStorage } from "../src/storage/storage.node.js";

const ADDRESS = "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed";
const RENOWN = "https://renown.test";
const SWITCHBOARD = "https://switchboard.test/graphql";

let root: string;
let env: Record<string, string | undefined>;

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "renown-identity-"));
  env = { PH_IDENTITY_HOME: path.join(root, "home") };
});
afterEach(() => {
  vi.unstubAllGlobals();
  fs.rmSync(root, { recursive: true, force: true });
});

function expectOwnerOnly(file: string) {
  if (process.platform === "win32") {
    expect(fileAccessList(file)).toHaveLength(1);
  } else {
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  }
}

/** A login as `ph login` leaves it: session key and Renown user. */
/**
 * A login as `ph login --renown-url renownUrl` leaves it in the top-level
 * slot; `null` for one from before the Renown was recorded.
 */
async function writeLogin(
  expiresInMs = 86_400_000,
  renownUrl: string | null = RENOWN,
) {
  const paths = loginPaths(env);
  const crypto = await new RenownCryptoBuilder()
    .withKeyPairStorage(new NodeKeyStorage(paths.keypair))
    .build();
  if (renownUrl) new NodeStorage(paths.file).set("renownUrl", renownUrl);
  new NodeStorage(paths.file).set("user", {
    address: ADDRESS,
    chainId: 1,
    networkId: "eip155",
    did: `did:pkh:eip155:1:${ADDRESS.toLowerCase()}`,
    credential: {
      id: "urn:uuid:login-1",
      expirationDate: new Date(Date.now() + expiresInMs).toISOString(),
    },
  });
  return { paths, did: crypto.did };
}

/** A Renown wallet: it approves sessions at the console. */
const WALLET = privateKeyToAccount(`0x${"22".repeat(32)}`);

/** The credential `WALLET` signs for the session key `sessionDid`. */
function walletCredential(sessionDid: string) {
  return buildAndSignCredential({
    signTypedData: (args) =>
      WALLET.signTypedData(args as Parameters<typeof WALLET.signTypedData>[0]),
    address: WALLET.address,
    chainId: 1,
    app: "renown-app",
    appId: sessionDid,
  });
}

/** Renown's discovery, then the switchboard's answer to the withdraw. */
/** A bearer's claims (`Bearer ` or not), read without verifying it. */
function claimsOf(bearer: string): { aud?: unknown } {
  const jwt = bearer.replace(/^Bearer /, "");
  return JSON.parse(
    Buffer.from(jwt.split(".")[1]!, "base64url").toString("utf8"),
  ) as { aud?: unknown };
}

function stubRenown(answer: () => Response) {
  const calls: { url: string; init?: RequestInit }[] = [];
  vi.stubGlobal("fetch", (input: string | URL, init?: RequestInit) => {
    const url = String(input);
    calls.push({ url, init });
    if (url.endsWith("/api/switchboard")) {
      return Promise.resolve(Response.json({ endpoint: SWITCHBOARD }));
    }
    return Promise.resolve(answer());
  });
  return calls;
}

describe("key files", () => {
  it("are written readable by the OS user only", async () => {
    const { paths } = await writeLogin();
    expectOwnerOnly(paths.keypair);
    expectOwnerOnly(paths.file);
  });
});

describe("resolveActiveIdentity", () => {
  it("signs as the pseudonym: a labelled credential for a session key", async () => {
    const dataDir = path.join(root, "store");
    const identity = await resolveActiveIdentity({
      dataDir,
      interactive: false,
      create: true,
      env,
    });
    expect(identity?.kind).toBe("pseudonym");
    const credential = await identity!.issueSessionCredential!(
      "did:key:zSession",
      { label: "agent X" },
    );
    expect(credential.credentialSubject).toEqual({
      id: "did:key:zSession",
      app: "agent X",
    });
    expect(await verifyCredentialSignature(credential)).toBe(true);
    expect((await recoverCredentialSigner(credential)).toLowerCase()).toBe(
      identity!.address.toLowerCase(),
    );
  });

  it("decides what the pseudonym signs, whoever asks: 1 to 30 days, a label within the rules", async () => {
    const identity = await resolveActiveIdentity({
      dataDir: path.join(root, "store"),
      interactive: false,
      create: true,
      env,
    });
    const issue = (label: string, expiresInDays?: number) =>
      identity!.issueSessionCredential!("did:key:zSession", {
        label,
        ...(expiresInDays === undefined ? {} : { expiresInDays }),
      });
    await expect(issue("agent X", 36500)).rejects.toThrow(/36500 days/);
    await expect(issue("agent X", 0)).rejects.toThrow(/0 days/);
    await expect(issue("did:key:zLabel")).rejects.toThrow(/label rules/);
    await expect(
      issue(`agent${String.fromCodePoint(0x202e)}X`),
    ).rejects.toThrow(/label rules/);
    // A host session's label longer than Renown's console shows.
    await expect(
      issue(`${"x".repeat(50)} · sb.example.com`, 7),
    ).rejects.toThrow(/leaves room for 47/);
    // What a host session and a page ask passes.
    await expect(issue("billing · sb.example.com", 30)).resolves.toMatchObject({
      credentialSubject: { app: "billing · sb.example.com" },
    });
    await expect(issue("connect", 30)).resolves.toBeDefined();
  });

  it("asks the password of a locked pseudonym, and none without one to ask", async () => {
    const dataDir = path.join(root, "locked");
    await ensurePseudonym({
      dataDir,
      env,
      password: "pw",
      kdf: { n: 1024, r: 8, p: 1, dklen: 32 },
    });
    const identity = await resolveActiveIdentity({
      dataDir,
      interactive: false,
      env,
    });
    await expect(identity!.signMessage!("hello")).rejects.toThrow(
      /locked with a password/,
    );
    const unlocked = await resolveActiveIdentity({
      dataDir,
      interactive: false,
      env: { ...env, PH_IDENTITY_PASSWORD: "pw" },
    });
    expect(await unlocked!.signMessage!("hello")).toMatch(/^0x[0-9a-f]{130}$/);
  });

  it("is the Renown login when there is one, and refuses an expired one", async () => {
    // Discovery finds no switchboard: the REST transport, and no network.
    vi.stubGlobal("fetch", () =>
      Promise.resolve(new Response("no", { status: 404 })),
    );
    await writeLogin();
    const active = await resolveActiveIdentity({
      dataDir: root,
      interactive: false,
      env,
    });
    expect(active).toMatchObject({ kind: "renown", address: ADDRESS });
    expect(active?.signTypedData).toBeUndefined();
    expect((await active!.loginRenown!()).user?.address).toBe(ADDRESS);

    await writeLogin(-60_000);
    const expired = await resolveActiveIdentity({
      dataDir: root,
      interactive: false,
      env,
    });
    await expect(expired!.loginRenown!()).rejects.toThrow(LoginExpiredError);
  });
});

describe("readHomeLogin", () => {
  it("reads the session key and user without making either", async () => {
    expect(await readHomeLogin(env)).toBeUndefined();
    expect(fs.existsSync(loginPaths(env).keypair)).toBe(false);
    const { did } = await writeLogin();
    expect(await readHomeLogin(env)).toMatchObject({
      did,
      user: { address: ADDRESS },
    });
  });

  it("keeps its own session key: PH_RENOWN_PRIVATE_KEY names an instance's", async () => {
    const { did } = await writeLogin();
    const instance = await new RenownCryptoBuilder()
      .withKeyPairStorage(
        new NodeKeyStorage(path.join(root, "instance", ".keypair.json")),
      )
      .build();
    vi.stubEnv(
      NodeKeyStorage.RENOWN_PRIVATE_KEY_ENV,
      fs.readFileSync(path.join(root, "instance", ".keypair.json"), "utf8"),
    );
    try {
      const login = await readHomeLogin(env);
      expect(login?.did).toBe(did);
      expect(login?.did).not.toBe(instance.did);
    } finally {
      vi.unstubAllEnvs();
    }
  });
});

describe("withdrawLogin and logoutHome", () => {
  it("withdraw with a bearer of the login's own session key", async () => {
    await writeLogin();
    const calls = stubRenown(() =>
      Response.json({ data: { renown_revokeCredential: true } }),
    );
    const result = await logoutHome({ renownUrl: RENOWN, env });
    expect(result.withdraw).toEqual({ status: "withdrawn" });
    const revoke = calls.find((call) => call.url === SWITCHBOARD)!.init!;
    const body = JSON.parse(revoke.body as string) as {
      query: string;
      variables: { credentialId: string };
    };
    expect(body.query).toContain("renown_revokeCredential");
    expect(body.variables.credentialId).toBe("urn:uuid:login-1");
    const headers = revoke.headers as Record<string, string>;
    expect(headers.Authorization).toMatch(/^Bearer ey/);
    // It names Renown's switchboard, as a bearer to any host does (F3g).
    expect(claimsOf(headers.Authorization!).aud).toBe("switchboard.test");
    expect(result.removed).toHaveLength(2);
    expect(fs.existsSync(loginPaths(env).keypair)).toBe(false);
    expect(fs.existsSync(loginPaths(env).file)).toBe(false);
  });

  it("withdraw once more without aud at a pre-F3g Renown, and never after a named refusal", async () => {
    await writeLogin();
    const auds: unknown[] = [];
    // A pre-F3g switchboard refuses any `aud` with a 401 that names no reason.
    const calls = stubRenown(() => {
      const revoke = calls.at(-1)!.init!;
      const { aud } = claimsOf(
        (revoke.headers as Record<string, string>).Authorization!,
      );
      auds.push(aud);
      return aud === undefined
        ? Response.json({ data: { renown_revokeCredential: true } })
        : Response.json({ error: "Verification failed" }, { status: 401 });
    });
    try {
      expect(await withdrawLogin({ renownUrl: RENOWN, env })).toEqual({
        status: "withdrawn",
      });
      expect(auds).toEqual(["switchboard.test", undefined]);
    } finally {
      bearerAudiences.clear();
    }
    // An F3g Renown that names why gets no second bearer.
    await writeLogin();
    auds.length = 0;
    const named = stubRenown(() => {
      auds.push(
        claimsOf(
          (named.at(-1)!.init!.headers as Record<string, string>)
            .Authorization!,
        ).aud,
      );
      return Response.json(
        {
          errors: [
            {
              message: "This bearer is for another host",
              extensions: {
                code: "UNAUTHENTICATED",
                reason: "audience-mismatch",
              },
            },
          ],
        },
        { status: 401 },
      );
    });
    expect(await withdrawLogin({ renownUrl: RENOWN, env })).toMatchObject({
      status: "refused",
    });
    expect(auds).toEqual(["switchboard.test"]);
  });

  it("send the wallet to Renown's page when the bearer is refused", async () => {
    await writeLogin();
    stubRenown(() =>
      Response.json({ errors: [{ message: "Forbidden: not the issuer" }] }),
    );
    expect(await withdrawLogin({ renownUrl: RENOWN, env })).toEqual({
      status: "refused",
      reason: "Forbidden: not the issuer",
      revokeUrl: `${RENOWN}/me`,
    });
  });

  it("withdraw a login kept elsewhere (a project's, before 6.4) with a bearer of its own key", async () => {
    // Written where `ph login` wrote it before 6.4, then moved into a project.
    const { paths } = await writeLogin();
    const ph = path.join(root, "project", ".ph");
    fs.mkdirSync(ph, { recursive: true });
    const files = {
      file: path.join(ph, ".renown.json"),
      keypair: path.join(ph, ".keypair.json"),
    };
    fs.renameSync(paths.file, files.file);
    fs.renameSync(paths.keypair, files.keypair);
    const calls = stubRenown(() =>
      Response.json({ data: { renown_revokeCredential: true } }),
    );
    expect(await withdrawLoginAt({ files, renownUrl: RENOWN })).toEqual({
      status: "withdrawn",
    });
    const revoke = calls.find((call) => call.url === SWITCHBOARD)!.init!;
    expect(
      (JSON.parse(revoke.body as string) as { variables: object }).variables,
    ).toMatchObject({ credentialId: "urn:uuid:login-1" });
    // The home folder has no login: nothing there was read or written.
    expect(fs.existsSync(loginPaths(env).file)).toBe(false);
    expect(fs.existsSync(loginPaths(env).keypair)).toBe(false);

    // Without its key nothing proves it, and no key is made.
    fs.rmSync(files.keypair);
    expect(await withdrawLoginAt({ files, renownUrl: RENOWN })).toMatchObject({
      status: "unavailable",
      reason: `its session key ${files.keypair} is gone`,
    });
    expect(fs.existsSync(files.keypair)).toBe(false);
  });

  it("read not found from Renown's own answer only, never from words alike", async () => {
    await writeLogin();
    // renown_revokeCredential's own: the NOT_FOUND code.
    stubRenown(() =>
      Response.json({
        errors: [{ message: "Not found", extensions: { code: "NOT_FOUND" } }],
      }),
    );
    expect(await withdrawLogin({ renownUrl: RENOWN, env })).toEqual({
      status: "not-found",
    });
    // Another resolver's "not found" is no answer about the credential.
    stubRenown(() =>
      Response.json({ errors: [{ message: "Document not found" }] }),
    );
    expect(await withdrawLogin({ renownUrl: RENOWN, env })).toMatchObject({
      status: "unavailable",
      reason: "Document not found",
      // Renown's answer all the same: its read model can be asked.
      answered: true,
    });
    // A server error is no answer.
    stubRenown(() => new Response("bad gateway", { status: 502 }));
    const failed = await withdrawLogin({ renownUrl: RENOWN, env });
    expect(failed).toMatchObject({
      status: "unavailable",
      reason: "Switchboard request failed: 502",
    });
    expect(failed).not.toHaveProperty("answered");
    // An older renown-package: its fallback's exact text.
    const calls: string[] = [];
    vi.stubGlobal("fetch", (input: string | URL, init?: RequestInit) => {
      const url = String(input);
      if (url.endsWith("/api/switchboard")) {
        return Promise.resolve(Response.json({ endpoint: SWITCHBOARD }));
      }
      const query = (JSON.parse(String(init?.body)) as { query: string }).query;
      calls.push(query);
      return Promise.resolve(
        query.includes("renown_revokeCredential")
          ? Response.json({
              errors: [
                {
                  message:
                    'Cannot query field "renown_revokeCredential" on type "Mutation".',
                },
              ],
            })
          : Response.json({ data: { renownCredentials: [] } }),
      );
    });
    expect(await withdrawLogin({ renownUrl: RENOWN, env })).toEqual({
      status: "not-found",
    });
    expect(calls.some((q) => q.includes("renownCredentials"))).toBe(true);
  });

  it("withdraw a login whose key file is gone with the PH_RENOWN_PRIVATE_KEY key it names", async () => {
    const { paths, did } = await writeLogin();
    const envKey = fs.readFileSync(paths.keypair, "utf8");
    fs.rmSync(paths.keypair);
    const files = { file: paths.file, keypair: paths.keypair };
    expect(await withdrawLoginAt({ files, renownUrl: RENOWN })).toMatchObject({
      status: "unavailable",
      keyMissing: true,
    });
    // Only the key the login's credential names.
    expect(
      await envSessionKey("did:key:zAnother", {
        PH_RENOWN_PRIVATE_KEY: envKey,
      }),
    ).toBeUndefined();
    expect(await envSessionKey(did, {})).toBeUndefined();
    expect(
      await envSessionKey(did, { PH_RENOWN_PRIVATE_KEY: "not json" }),
    ).toBeUndefined();
    const keyPair = await envSessionKey(did, { PH_RENOWN_PRIVATE_KEY: envKey });
    expect(keyPair).toBeDefined();

    const calls = stubRenown(() =>
      Response.json({ data: { renown_revokeCredential: true } }),
    );
    expect(
      await withdrawLoginAt({ files, renownUrl: RENOWN, keyPair }),
    ).toEqual({ status: "withdrawn" });
    const revoke = calls.find((call) => call.url === SWITCHBOARD)!.init!;
    const bearer = (revoke.headers as Record<string, string>).Authorization;
    const verified = await verifyAuthBearerToken(
      bearer.replace(/^Bearer /, ""),
      { audiences: ["switchboard.test"] },
    );
    expect(verified && verified.issuer).toBe(did);
    // No key file is made for it.
    expect(fs.existsSync(paths.keypair)).toBe(false);
  });

  it("ask Renown's read model whether it still holds a login's credential", async () => {
    const { paths, did } = await writeLogin();
    const stored = JSON.parse(fs.readFileSync(paths.file, "utf8")) as {
      user: { credential: Record<string, unknown> };
    };
    const expires = stored.user.credential.expirationDate as string;
    stored.user.credential = {
      ...stored.user.credential,
      issuer: {
        id: `did:pkh:eip155:1:${ADDRESS.toLowerCase()}`,
        ethereumAddress: ADDRESS,
      },
      credentialSubject: { id: did, app: "renown-app" },
    };
    fs.writeFileSync(paths.file, JSON.stringify(stored));
    const files = { file: paths.file, keypair: paths.keypair };
    const row = {
      documentId: "doc-1",
      credentialId: "urn:uuid:login-1",
      context: [],
      type: [],
      issuerId: `did:pkh:eip155:1:${ADDRESS.toLowerCase()}`,
      issuerEthereumAddress: ADDRESS.toLowerCase(),
      issuanceDate: new Date(Date.now() - 86_400_000).toISOString(),
      expirationDate: expires,
      credentialSubjectId: did,
      credentialSubjectApp: "renown-app",
      credentialStatusId: null,
      credentialStatusType: null,
      credentialSchemaId: "",
      credentialSchemaType: "",
      proofVerificationMethod: "",
      proofEthereumAddress: ADDRESS,
      proofCreated: "",
      proofPurpose: "",
      proofType: "",
      proofValue: "",
      proofEip712Domain: JSON.stringify({ version: "1", chainId: 1 }),
      proofEip712PrimaryType: "VerifiableCredential",
      revoked: true,
    };
    const answer = (issued: unknown[]) =>
      vi.stubGlobal("fetch", (input: string | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith("/api/switchboard")) {
          return Promise.resolve(Response.json({ endpoint: SWITCHBOARD }));
        }
        const { variables } = JSON.parse(String(init?.body)) as {
          variables: { input: { includeRevoked: boolean } };
        };
        return Promise.resolve(
          Response.json({
            data: {
              renownCredentials: variables.input.includeRevoked ? issued : [],
            },
          }),
        );
      });
    answer([row]);
    expect(await checkLoginAt({ files, renownUrl: RENOWN })).toBe("revoked");
    answer([]);
    expect(await checkLoginAt({ files, renownUrl: RENOWN })).toBe("absent");
    vi.stubGlobal("fetch", () =>
      Promise.reject(new TypeError("no network in this test")),
    );
    expect(await checkLoginAt({ files, renownUrl: RENOWN })).toBe("unknown");

    // A Renown without a switchboard (REST only) serves active credentials
    // alone: one it does not serve is absent, never revoked, since the read
    // model that keeps revoked rows is not there to say it ever held it.
    const asked: string[] = [];
    vi.stubGlobal("fetch", (input: string | URL) => {
      const url = String(input);
      asked.push(url);
      if (url.endsWith("/api/switchboard")) {
        return Promise.resolve(new Response("no", { status: 404 }));
      }
      return Promise.resolve(Response.json({ credential: null }));
    });
    expect(Date.parse(expires)).toBeGreaterThan(Date.now());
    expect(await checkLoginAt({ files, renownUrl: RENOWN })).toBe("absent");
    expect(asked.some((url) => url.includes("/api/auth/credential"))).toBe(
      true,
    );
  });

  it("say when nothing can withdraw it", async () => {
    expect(await withdrawLogin({ renownUrl: RENOWN, env })).toEqual({
      status: "not-logged-in",
    });
    await writeLogin();
    vi.stubGlobal("fetch", () =>
      Promise.resolve(new Response("no", { status: 404 })),
    );
    expect(await withdrawLogin({ renownUrl: RENOWN, env })).toMatchObject({
      status: "unavailable",
      reason: `${RENOWN} offers no withdraw`,
      answered: true,
    });
    // Nothing answered at all: no read model to ask either.
    vi.stubGlobal("fetch", () =>
      Promise.reject(new TypeError("no network in this test")),
    );
    const unreached = await withdrawLogin({ renownUrl: RENOWN, env });
    expect(unreached).toMatchObject({
      status: "unavailable",
      reason: `${RENOWN} did not answer`,
    });
    expect(unreached).not.toHaveProperty("answered");
  });

  it("read the did of a key file without making a key", async () => {
    const { paths, did } = await writeLogin();
    expect(await keyFileDid(paths.keypair)).toBe(did);
    const missing = path.join(root, "nowhere", ".keypair.json");
    expect(await keyFileDid(missing)).toBeUndefined();
    expect(fs.existsSync(missing)).toBe(false);
    fs.writeFileSync(paths.keypair, "not a key");
    expect(await keyFileDid(paths.keypair)).toBeUndefined();
  });
});

describe("openSession", () => {
  const store = () => path.join(root, "store");

  it("signs as the pseudonym through a labelled session, recorded in the store", async () => {
    const dataDir = store();
    const session = await openSession({
      dataDir,
      label: "vetra",
      place: "home",
      interactive: false,
      target: { dataDir },
      env,
    });
    const pseudonym = readActiveIdentity({ dataDir, env })!;
    expect(session.identity.address).toBe(pseudonym.address);
    expect(session.signer).toEqual({
      user: { address: pseudonym.address, networkId: "eip155", chainId: 1 },
      app: { name: "vetra", key: session.credential.credentialSubject.id },
    });
    expect(session.credential.credentialSubject.app).toBe("vetra");
    expect(await verifyCredentialSignature(session.credential)).toBe(true);

    const file = sessionFilePath({
      place: "home",
      label: "vetra",
      address: pseudonym.address,
      dataDir,
      env,
    });
    expectOwnerOnly(file);
    expect(didOfP256Jwk(readSessionFile(file)!.key.publicKey)).toBe(
      session.signer.app.key,
    );
    const [record] = listCredentialRecords({ dataDir });
    expect(record).toMatchObject({
      label: "vetra",
      source: "cli",
      sessionDid: session.signer.app.key,
    });

    const action = {
      id: "a1",
      type: "SET_NAME",
      scope: "global",
      timestampUtcMs: "1",
      input: { name: "x" },
    };
    const target = { documentId: "doc-1", branch: "main" };
    const tuple = await session.actionSigner.signAction(action, target);
    expect(tuple[1]).toBe(session.signer.app.key);
    const signed = {
      ...action,
      context: {
        signer: { ...session.signer, signatures: [tuple] },
      },
    };
    expect(
      await createSignatureVerifier()(
        { action: signed } as never,
        session.signer.app.key,
      ),
    ).toBe(true);
  });

  it("signs and enrols as PH_IDENTITY_KEY's key, a Renown login or not, writing no pseudonym", async () => {
    await writeLogin();
    const key = `0x${"44".repeat(32)}` as const;
    const service = privateKeyToAccount(key);
    const keyEnv = { ...env, PH_IDENTITY_KEY: key };
    const dataDir = store();

    // Into a data folder this process can write: the credential's record.
    const local = await openSession({
      dataDir,
      label: "billing",
      place: "home",
      interactive: false,
      target: { dataDir },
      env: keyEnv,
    });
    expect(local.identity).toMatchObject({
      kind: "pseudonym",
      source: "env",
      address: service.address,
    });
    expect(local.signer.user.address).toBe(service.address);
    expect(local.credential.issuer.ethereumAddress).toBe(service.address);
    expect(await verifyCredentialSignature(local.credential)).toBe(true);
    expect(listCredentialRecords({ dataDir })).toMatchObject([
      { address: service.address.toLowerCase(), label: "billing" },
    ]);
    expect(fs.existsSync(path.join(dataDir, ".ph", ".pseudonym.json"))).toBe(
      false,
    );
    expect(
      fs.existsSync(path.join(env.PH_IDENTITY_HOME!, "default.json")),
    ).toBe(false);

    // At a host's URL: an enrolment the key itself signs.
    const posted: { request: CredentialRecordRequest; signature: string }[] =
      [];
    vi.stubGlobal("fetch", (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      if (url.pathname === CREDENTIAL_ROUTES.challenge) {
        return Promise.resolve(
          Response.json({
            host: "did:key:zHost",
            nonce: "00ff",
            expiresAt: new Date(Date.now() + 60_000).toISOString(),
          }),
        );
      }
      if (url.pathname === CREDENTIAL_ROUTES.enrol) {
        posted.push(JSON.parse(String(init?.body)) as (typeof posted)[number]);
        return Promise.resolve(
          Response.json({ id: "r1", expiresAt: "2099-01-01T00:00:00Z" }),
        );
      }
      return Promise.resolve(new Response(null, { status: 404 }));
    });
    const remote = await openSession({
      dataDir: path.join(root, "elsewhere"),
      label: "billing",
      place: "home",
      interactive: false,
      target: { url: "http://host.test" },
      env: keyEnv,
    });
    expect(remote.signer.user.address).toBe(service.address);
    expect(posted).toHaveLength(1);
    expect(
      await recoverCredentialRecordRequestSigner(
        posted[0]!.request,
        posted[0]!.signature,
        1,
      ),
    ).toBe(service.address);
    expect(posted[0]!.request.sessionDid).toBe(remote.signer.app.key);
    // The enrolment names the host as it was reached (F3g).
    expect(posted[0]!.request.origin).toBe("host.test");
    // Its bearers name that host unless told otherwise.
    const named = await verifyAuthBearerToken(await remote.bearer(), {
      audiences: ["host.test"],
    });
    expect(named && named.payload.aud).toBe("host.test");
    // One it is asked for goes as given: a host matches a URL by its
    // authority, and a verifier that matches exactly gets its own URL.
    const other = await verifyAuthBearerToken(
      await remote.bearer({ aud: "https://Other.test:443/graphql" }),
      { audiences: ["other.test"] },
    );
    expect(other && other.payload.aud).toBe("https://Other.test:443/graphql");
    const none = await remote.bearer({ aud: false });
    expect(await verifyAuthBearerToken(none)).not.toBe(false);
  });

  it("opens a home session with no store: the home folder's pseudonym, nothing written elsewhere", async () => {
    const session = await openSession({
      label: "ph-cli",
      place: "home",
      interactive: false,
      env,
    });
    expect(session.identity).toMatchObject({
      kind: "pseudonym",
      source: "home",
    });
    expect(fs.readdirSync(root)).toEqual(["home"]);
    // A store opened later signs as the same pseudonym.
    const later = await openSession({
      dataDir: store(),
      label: "ph-cli",
      place: "home",
      interactive: false,
      env,
    });
    expect(later.identity.address).toBe(session.identity.address);
    await expect(
      openSession({
        label: "agent",
        place: "data-folder",
        interactive: false,
        env,
      }),
    ).rejects.toThrow(/needs the store's data folder/);
  });

  it("keeps its credential across opens and renews it near its end", async () => {
    const dataDir = store();
    const open = () =>
      openSession({
        dataDir,
        label: "vetra",
        place: "home",
        interactive: false,
        target: { dataDir },
        env,
      });
    const first = await open();
    const again = await open();
    expect(again.credential.id).toBe(first.credential.id);

    const file = sessionFilePath({
      place: "home",
      label: "vetra",
      address: first.identity.address,
      dataDir,
      env,
    });
    const held = readSessionFile(file)!;
    writeSessionFile(file, {
      ...held,
      credential: {
        ...held.credential!,
        expirationDate: new Date(Date.now() + 3 * 86_400_000).toISOString(),
      },
    });
    const renewed = await open();
    expect(renewed.credential.id).not.toBe(first.credential.id);
    expect(
      Date.parse(renewed.credential.expirationDate!) - Date.now(),
    ).toBeGreaterThan(29 * 86_400_000);
    expect(listCredentialRecords({ dataDir })[0]?.credential.id).toBe(
      renewed.credential.id,
    );
  });

  it("signs with the held credential near its end while the key is locked", async () => {
    const dataDir = store();
    await ensurePseudonym({
      dataDir,
      env,
      password: "pw",
      kdf: { n: 1024, r: 8, p: 1, dklen: 32 },
    });
    const open = (o: { password?: string } = {}) =>
      openSession({
        dataDir,
        label: "vetra agent vetra-agent",
        place: "data-folder",
        interactive: false,
        target: { dataDir },
        env,
        ...o,
      });
    const first = await open({ password: "pw" });
    const file = sessionFilePath({
      place: "data-folder",
      label: "vetra agent vetra-agent",
      address: "",
      dataDir,
      env,
    });
    const endIn = (ms: number) => {
      const held = readSessionFile(file)!;
      writeSessionFile(file, {
        ...held,
        credential: {
          ...held.credential!,
          expirationDate: new Date(Date.now() + ms).toISOString(),
        },
      });
    };
    endIn(3 * 86_400_000);
    expect((await open()).credential.id).toBe(first.credential.id);
    endIn(-60_000);
    await expect(open()).rejects.toThrow(/locked with a password/);
  });

  it("issues a new credential where the store withdrew the old one", async () => {
    const dataDir = store();
    const first = await openSession({
      dataDir,
      label: "vetra",
      place: "home",
      interactive: false,
      target: { dataDir },
      env,
    });
    const [record] = listCredentialRecords({ dataDir });
    withdrawCredentialRecords({ dataDir, ids: [record!.id], by: "command" });
    await new Promise((resolve) => setTimeout(resolve, 5));
    const second = await openSession({
      dataDir,
      label: "vetra",
      place: "home",
      interactive: false,
      target: { dataDir },
      env,
    });
    expect(second.credential.id).not.toBe(first.credential.id);
    expect(listCredentialRecords({ dataDir })[0]?.credential.id).toBe(
      second.credential.id,
    );
  });

  it("mints bearers that carry the credential", async () => {
    const dataDir = store();
    const session = await openSession({
      dataDir,
      label: "mcp test",
      place: "data-folder",
      interactive: false,
      env,
    });
    const verified = await verifyAuthBearerToken(await session.bearer());
    expect(verified).not.toBe(false);
    expect(verified && verified.issuer).toBe(session.signer.app.key);
    expect(verified && carriedCredentialOf(verified)?.id).toBe(
      session.credential.id,
    );
  });

  it("is the Renown login's own session for a person's tool, and needs approval for an agent", async () => {
    const { did } = await writeLogin();
    // The stored login carries the credential Renown issued for the key.
    const paths = loginPaths(env);
    const stored = JSON.parse(fs.readFileSync(paths.file, "utf8")) as {
      user: { credential: Record<string, unknown> };
    };
    stored.user.credential = {
      ...stored.user.credential,
      issuer: {
        id: `did:pkh:eip155:1:${ADDRESS.toLowerCase()}`,
        ethereumAddress: ADDRESS,
      },
      credentialSubject: { id: did, app: "renown-app" },
    };
    fs.writeFileSync(paths.file, JSON.stringify(stored));
    const session = await openSession({
      dataDir: store(),
      label: "vetra",
      place: "home",
      interactive: false,
      env,
    });
    expect(session.signer).toEqual({
      user: { address: ADDRESS, networkId: "eip155", chainId: 1 },
      app: { name: "renown-app", key: did },
    });
    await expect(
      openSession({
        dataDir: store(),
        label: "vetra agent vetra-agent",
        place: "data-folder",
        interactive: false,
        env,
      }),
    ).rejects.toThrow(SessionApprovalRequiredError);
  });

  it("signs as the wallet that approved a store session, whoever acts", async () => {
    const dataDir = store();
    await ensurePseudonym({ dataDir, env });
    const label = "vetra agent vetra-agent";
    const file = sessionFilePath({
      place: "data-folder",
      label,
      address: "",
      dataDir,
      env,
    });
    const { sessionDid } = startSessionApproval({ dataDir, label, env });
    const credential = await walletCredential(sessionDid);
    writeSessionFile(file, { ...readSessionFile(file)!, credential });
    const session = await openSession({
      dataDir,
      label,
      place: "data-folder",
      interactive: false,
      target: { dataDir },
      pseudonym: false,
      env,
    });
    expect(session.signer).toEqual({
      user: { address: WALLET.address, networkId: "eip155", chainId: 1 },
      app: { name: "renown-app", key: sessionDid },
    });
    expect(session.credential.id).toBe(credential.id);
    expect(listCredentialRecords({ dataDir })).toMatchObject([
      {
        address: WALLET.address.toLowerCase(),
        sessionDid,
        label: "renown-app",
      },
    ]);
  });

  it("refuses the pseudonym where only an approved session may sign", async () => {
    const dataDir = store();
    await expect(
      openSession({
        dataDir,
        label: "vetra agent vetra-agent",
        place: "data-folder",
        interactive: false,
        pseudonym: false,
        env,
      }),
    ).rejects.toThrow(SessionApprovalRequiredError);
    expect(readActiveIdentity({ dataDir, env })).toBeUndefined();
  });

  it("stays withdrawn where a session acting by itself was withdrawn", async () => {
    const dataDir = store();
    const open = () =>
      openSession({
        dataDir,
        label: "mcp test-client",
        place: "data-folder",
        interactive: false,
        target: { dataDir },
        reissueWithdrawn: false,
        env,
      });
    await open();
    const [record] = listCredentialRecords({ dataDir });
    withdrawCredentialRecords({ dataDir, ids: [record!.id], by: "command" });
    await expect(open()).rejects.toThrow(SessionWithdrawnError);
    expect(listCredentialRecords({ dataDir })).toEqual([]);
  });
});

describe("session approval at the console", () => {
  const store = () => path.join(root, "store");

  /** Renown's console and credential lookup, as a person approves at it. */
  function stubConsole(credential: () => unknown) {
    const asked: string[] = [];
    vi.stubGlobal("fetch", (input: string | URL) => {
      const url = new URL(String(input));
      asked.push(url.pathname);
      if (url.pathname.startsWith("/api/console/session/")) {
        return Promise.resolve(
          Response.json({
            status: "ready",
            address: WALLET.address,
            chainId: 1,
          }),
        );
      }
      if (url.pathname === "/api/auth/credential") {
        return Promise.resolve(Response.json({ credential: credential() }));
      }
      return Promise.resolve(new Response(null, { status: 404 }));
    });
    return asked;
  }

  it("names the session's key and label on the console page", () => {
    const approval = startSessionApproval({
      dataDir: store(),
      label: "mcp claude-code",
      renownUrl: RENOWN,
      env,
    });
    const url = new URL(approval.url);
    expect(url.origin + url.pathname).toBe(`${RENOWN}/console`);
    expect(url.searchParams.get("connect")).toBe(approval.sessionDid);
    expect(url.searchParams.get("app")).toBe("mcp claude-code");
    expect(url.searchParams.get("session")).toBe(approval.sessionId);
    expect(readSessionFile(approval.file)?.did).toBe(approval.sessionDid);
  });

  it("keeps the credential the wallet signed, and its record", async () => {
    const dataDir = store();
    const approval = startSessionApproval({
      dataDir,
      label: "vetra agent vetra-agent",
      renownUrl: RENOWN,
      env,
    });
    const credential = await walletCredential(approval.sessionDid);
    const asked = stubConsole(() => credential);
    const result = await pollSessionApproval({
      approval,
      renownUrl: RENOWN,
      timeoutMs: 0,
      target: { dataDir },
    });
    expect(result).toMatchObject({ status: "ready", address: WALLET.address });
    expect(asked).toContain("/api/auth/credential");
    expect(readSessionFile(approval.file)?.credential?.id).toBe(credential.id);
    expect(listCredentialRecords({ dataDir })).toHaveLength(1);
  });

  it("keeps nothing of a wallet it turns down", async () => {
    const dataDir = store();
    const approval = startSessionApproval({
      dataDir,
      label: "vetra agent vetra-agent",
      renownUrl: RENOWN,
      env,
    });
    const credential = await walletCredential(approval.sessionDid);
    stubConsole(() => credential);
    const result = await pollSessionApproval({
      approval,
      renownUrl: RENOWN,
      timeoutMs: 0,
      target: { dataDir },
      accept: () => false,
    });
    expect(result).toEqual({ status: "refused", address: WALLET.address });
    expect(readSessionFile(approval.file)?.credential).toBeUndefined();
    expect(listCredentialRecords({ dataDir })).toEqual([]);
  });

  it("names the asking host and the credential's days on the page, when given", () => {
    const approval = startSessionApproval({
      dataDir: store(),
      label: "billing",
      renownUrl: RENOWN,
      host: "https://switchboard.example",
      expiresInDays: 14,
      env,
    });
    const url = new URL(approval.url);
    expect(url.searchParams.get("host")).toBe("https://switchboard.example");
    expect(url.searchParams.get("expiresInDays")).toBe("14");
    // Without them the link is as an older console has always read it.
    const plain = new URL(
      consoleApprovalUrl({
        sessionId: "s-1",
        did: "did:key:zTest",
        label: "billing",
        renownUrl: RENOWN,
      }),
    );
    expect([...plain.searchParams.keys()]).toEqual([
      "session",
      "connect",
      "app",
    ]);
  });
});

describe("pollConsoleCredential", () => {
  it("fetches the credential the wallet signed for a key, keeping nothing", async () => {
    const { did } = newSession("billing");
    const credential = await walletCredential(did);
    const asked: string[] = [];
    vi.stubGlobal("fetch", (input: string | URL) => {
      const url = new URL(String(input));
      asked.push(`${url.pathname}${url.search}`);
      if (url.pathname === "/api/console/session/console-1") {
        return Promise.resolve(
          Response.json({
            status: "ready",
            address: WALLET.address,
            chainId: 1,
          }),
        );
      }
      if (url.pathname === "/api/auth/credential") {
        return Promise.resolve(Response.json({ credential }));
      }
      return Promise.resolve(new Response(null, { status: 404 }));
    });
    const result = await pollConsoleCredential({
      sessionId: "console-1",
      sessionDid: did,
      renownUrl: RENOWN,
      timeoutMs: 0,
    });
    expect(result).toMatchObject({
      status: "ready",
      address: WALLET.address,
      chainId: 1,
      credential: { id: credential.id },
    });
    expect(asked.some((a) => a.includes(encodeURIComponent(did)))).toBe(true);
    expect(fs.existsSync(path.join(root, "store"))).toBe(false);
  });

  it("is pending while the console says nothing, and refuses a wallet turned down", async () => {
    let ready = false;
    vi.stubGlobal("fetch", (input: string | URL) => {
      const url = new URL(String(input));
      if (url.pathname.startsWith("/api/console/session/")) {
        return Promise.resolve(
          Response.json(
            ready
              ? { status: "ready", address: WALLET.address, chainId: 1 }
              : { status: "pending" },
          ),
        );
      }
      return Promise.resolve(new Response(null, { status: 404 }));
    });
    const poll = (accept?: (address: string) => boolean) =>
      pollConsoleCredential({
        sessionId: "console-2",
        sessionDid: "did:key:zTest",
        renownUrl: RENOWN,
        timeoutMs: 0,
        ...(accept ? { accept } : {}),
      });
    expect(await poll()).toEqual({ status: "pending" });
    ready = true;
    expect(await poll(() => false)).toEqual({
      status: "refused",
      address: WALLET.address,
    });
  });
});

describe("a login answers to the Renown that issued it", () => {
  const ISSUER = "https://renown.acme.test";

  /** A login as `ph login --renown-url ISSUER` leaves it. */
  async function writeIssuedLogin() {
    const login = await writeLogin();
    new NodeStorage(login.paths.file).set("renownUrl", ISSUER);
    return login;
  }

  /** Every request, answered by `answer`; the issuer is unreachable unless said. */
  function recordFetch(answer: (url: string) => Promise<Response>) {
    const urls: string[] = [];
    vi.stubGlobal("fetch", (input: string | URL) => {
      const url = String(input);
      urls.push(url);
      return answer(url);
    });
    return urls;
  }

  it("is revalidated at that Renown, kept while it cannot answer, and is nobody else's", async () => {
    const { paths } = await writeIssuedLogin();
    // Any other Renown answers "not held", which would log the person out.
    const urls = recordFetch((url) =>
      url.startsWith(ISSUER)
        ? Promise.reject(new TypeError("the issuer is down in this test"))
        : Promise.resolve(Response.json({ credential: null })),
    );

    for (const baseUrl of [ISSUER, undefined]) {
      const renown = await homeLoginRenown({
        env,
        ...(baseUrl ? { baseUrl } : {}),
      });
      expect(renown.baseUrl).toBe(ISSUER);
      expect(renown.user?.address).toBe(ADDRESS);
    }
    expect(urls.length).toBeGreaterThan(0);
    expect(urls.filter((url) => !url.startsWith(ISSUER))).toEqual([]);
    // A command naming another Renown gets that Renown's login: none here.
    const elsewhere = await homeLoginRenown({ env, baseUrl: RENOWN });
    expect(elsewhere.user).toBeUndefined();
    expect(readLoginFile(paths)?.address).toBe(ADDRESS);
  });

  it("is still logged out when that Renown no longer holds it", async () => {
    const { paths } = await writeIssuedLogin();
    // "Not held": an answer, not an error (an error keeps the login).
    const urls = recordFetch(() =>
      Promise.resolve(Response.json({ credential: null })),
    );

    const renown = await homeLoginRenown({ env });

    expect(renown.user).toBeUndefined();
    expect(urls.some((url) => url.startsWith(ISSUER))).toBe(true);
    expect(urls.filter((url) => url.startsWith(RENOWN))).toEqual([]);
    const stored = JSON.parse(fs.readFileSync(paths.file, "utf8")) as Record<
      string,
      unknown
    >;
    expect(stored).not.toHaveProperty("user");
    expect(stored).not.toHaveProperty("renownUrl");
  });

  it("made before the issuer was recorded, counts as the default Renown's and is never deleted by a check", async () => {
    const { paths } = await writeLogin(undefined, null);
    // Every Renown answers "not held".
    recordFetch(() => Promise.resolve(Response.json({ credential: null })));

    const renown = await homeLoginRenown({ env });
    expect(renown.user?.address).toBe(ADDRESS);
    // Another Renown's login is not this one, and asking does not delete it.
    const other = await homeLoginRenown({ env, baseUrl: RENOWN });
    expect(other.user).toBeUndefined();
    const stored = JSON.parse(fs.readFileSync(paths.file, "utf8")) as Record<
      string,
      unknown
    >;
    expect(stored).toHaveProperty("user");
  });

  it("is withdrawn and checked at that Renown, not at the one a command names", async () => {
    const { paths, did } = await writeIssuedLogin();
    const stored = JSON.parse(fs.readFileSync(paths.file, "utf8")) as {
      user: { credential: Record<string, unknown> };
    };
    stored.user.credential = {
      ...stored.user.credential,
      issuer: {
        id: `did:pkh:eip155:1:${ADDRESS.toLowerCase()}`,
        ethereumAddress: ADDRESS,
      },
      credentialSubject: { id: did, app: "renown-app" },
    };
    fs.writeFileSync(
      paths.file,
      JSON.stringify({ ...stored, renownUrl: ISSUER }),
    );
    const files = { file: paths.file, keypair: paths.keypair };

    const checked = recordFetch((url) =>
      url.endsWith("/api/switchboard")
        ? Promise.resolve(Response.json({ endpoint: SWITCHBOARD }))
        : Promise.resolve(Response.json({ data: { renownCredentials: [] } })),
    );
    expect(await checkLoginAt({ files, renownUrl: RENOWN })).toBe("absent");
    expect(checked).toContain(`${ISSUER}/api/switchboard`);
    expect(checked.filter((url) => url.startsWith(RENOWN))).toEqual([]);

    const withdrawn = stubRenown(() =>
      Response.json({ data: { renownRevokeOwnCredential: true } }),
    );
    await withdrawLogin({ env });
    expect(withdrawn.length).toBeGreaterThan(0);
    expect(
      withdrawn.filter((call) => call.url.startsWith(RENOWN)).map((c) => c.url),
    ).toEqual([]);
    expect(withdrawn.some((call) => call.url.startsWith(ISSUER))).toBe(true);
  });
});

describe("logins per Renown", () => {
  const A = "https://renown.acme.test";
  const BOB = "0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359";
  const noNetwork = () =>
    vi.stubGlobal("fetch", () =>
      Promise.reject(new TypeError("no network in this test")),
    );

  /** The end of `ph login`: the user in `file`, issued by `renownUrl`. */
  function storeUser(file: string, renownUrl: string, address = ADDRESS) {
    const storage = new NodeStorage(file);
    storage.set("renownUrl", renownUrl);
    storage.set("user", {
      address,
      chainId: 1,
      networkId: "eip155",
      did: `did:pkh:eip155:1:${address.toLowerCase()}`,
      credential: {
        id: `urn:uuid:${address}`,
        expirationDate: new Date(Date.now() + 86_400_000).toISOString(),
      },
    });
  }

  it("logs in at a second Renown without touching the first", async () => {
    await writeLogin(undefined, DEFAULT_RENOWN_URL);
    const before = fs.readFileSync(loginPaths(env).file, "utf8");
    noNetwork();

    const renown = await homeLoginRenown({
      env,
      baseUrl: A,
      prepareLogin: true,
    });
    expect(renown.user).toBeUndefined();
    expect(renown.baseUrl).toBe(A);
    storeUser(loginPathsAt(A, env).file, A, BOB);

    expect(fs.readFileSync(loginPaths(env).file, "utf8")).toBe(before);
    expect(fs.existsSync(loginPathsAt(A, env).keypair)).toBe(true);
    expect(listLogins(env).map((login) => login.renownUrl)).toEqual([
      canonicalRenownUrl(DEFAULT_RENOWN_URL),
      A,
    ]);
  });

  it("keeps the default's login where an older ph reads it", async () => {
    noNetwork();
    await homeLoginRenown({ env, baseUrl: A, prepareLogin: true });
    storeUser(loginPathsAt(A, env).file, A, BOB);
    // A's login made nothing where older versions look.
    expect(fs.existsSync(loginPaths(env).keypair)).toBe(false);
    expect(fs.existsSync(loginPaths(env).file)).toBe(false);
    await homeLoginRenown({
      env,
      baseUrl: DEFAULT_RENOWN_URL,
      prepareLogin: true,
    });
    storeUser(loginPaths(env).file, DEFAULT_RENOWN_URL);

    const top = readLoginFile(loginPaths(env));
    expect(top?.address).toBe(ADDRESS);
    expect(top?.renownUrl).toBe(DEFAULT_RENOWN_URL);
  });

  it("moves a company login out of the top-level slot before the default's is written", async () => {
    await writeLogin(undefined, A);
    const key = fs.readFileSync(loginPaths(env).keypair, "utf8");
    noNetwork();

    await homeLoginRenown({
      env,
      baseUrl: DEFAULT_RENOWN_URL,
      prepareLogin: true,
      revalidate: "never",
    });

    const moved = readLoginFile(loginPathsAt(A, env));
    expect(moved?.address).toBe(ADDRESS);
    expect(moved?.renownUrl).toBe(A);
    expect(fs.readFileSync(loginPathsAt(A, env).keypair, "utf8")).toBe(key);
    expect(readLoginFile(loginPaths(env))).toBeUndefined();
  });

  it("logs out one Renown and leaves the others", async () => {
    await writeLogin(undefined, DEFAULT_RENOWN_URL);
    noNetwork();
    await homeLoginRenown({ env, baseUrl: A, prepareLogin: true });
    storeUser(loginPathsAt(A, env).file, A, BOB);
    stubRenown(() =>
      Response.json({ data: { renownRevokeOwnCredential: true } }),
    );

    const { removed } = await logoutHome({ renownUrl: A, env });

    expect(removed.sort()).toEqual(
      [loginPathsAt(A, env).file, loginPathsAt(A, env).keypair].sort(),
    );
    expect(fs.existsSync(loginPathsAt(A, env).dir)).toBe(false);
    expect(readLogin(env, undefined, {})?.address).toBe(ADDRESS);
  });

  it("never opens a login at another Renown from the top-level slot", async () => {
    await writeLogin(undefined, A);
    noNetwork();

    const selectedDefault = await homeLoginRenown({
      env: { ...env, PH_CONNECT_RENOWN_URL: DEFAULT_RENOWN_URL },
    });
    expect(selectedDefault.user).toBeUndefined();
    const namedDefault = await homeLoginRenown({
      env,
      baseUrl: DEFAULT_RENOWN_URL,
    });
    expect(namedDefault.user).toBeUndefined();
    // Several logins, none of them the default's: none is opened.
    const B = "https://renown.beta.test";
    storeUser(loginPathsAt(B, env).file, B, BOB);
    const unselected = await homeLoginRenown({ env });
    expect(unselected.user).toBeUndefined();
    // And A's login is where it was.
    expect(readLoginFile(loginPaths(env))?.renownUrl).toBe(A);
  });

  it("refuses a login at the default while the slot's Renown has a login of its own", async () => {
    await writeLogin(undefined, A);
    storeUser(loginPathsAt(A, env).file, A, BOB);
    noNetwork();

    await expect(
      homeLoginRenown({
        env,
        baseUrl: DEFAULT_RENOWN_URL,
        prepareLogin: true,
      }),
    ).rejects.toThrow(/ph logout --renown-url/);
  });

  it("logs out the default Renown's login kept in a folder named for it", async () => {
    const dir = path.join(
      env.PH_IDENTITY_HOME!,
      "renown",
      renownFolderName(DEFAULT_RENOWN_URL),
    );
    storeUser(path.join(dir, ".renown.json"), DEFAULT_RENOWN_URL);
    stubRenown(() =>
      Response.json({ data: { renownRevokeOwnCredential: true } }),
    );

    const { removed } = await logoutHome({
      renownUrl: DEFAULT_RENOWN_URL,
      env,
    });

    expect(removed).toContain(path.join(dir, ".renown.json"));
    expect(listLogins(env)).toEqual([]);
  });
});
