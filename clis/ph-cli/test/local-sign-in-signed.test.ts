/**
 * F3d end to end: a page signs in by link at the Connect server's loopback
 * endpoint, and its writes at a real switchboard are signed by its own
 * session key as the person's pseudonym, under the label "connect".
 *
 * A real switchboard in this process (in memory, its data folder the
 * project), the built Connect server with the sign-in endpoint and the real
 * issuer, and a page: a session key in memory, exchanging a one-time code
 * and writing through the GraphQL client with that key. Withdrawing the
 * credential's record in the store refuses the page's next request.
 */
import { GraphQLReactorClient } from "@powerhousedao/reactor-browser/graphql-client";
import {
  listCredentialRecords,
  withdrawCredentialRecords,
} from "@powerhousedao/shared/clis/credential-records";
import { readActiveIdentity } from "@powerhousedao/shared/clis/identity";
import {
  mintSignInCode,
  newSignInSecret,
} from "@powerhousedao/shared/clis/local-sign-in";
import {
  startSwitchboard,
  type SwitchboardReactor,
} from "@powerhousedao/switchboard/server";
import {
  createSignatureVerifier,
  MemoryKeyStorage,
  RenownCryptoBuilder,
  RenownCryptoSigner,
  type PowerhouseVerifiableCredential,
} from "@renown/sdk";
import { createLocalSignInIssuer } from "@renown/sdk/local-sign-in";
import { driveDocumentModelModule } from "@powerhousedao/shared/document-drive";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { runConnectServer } from "@powerhousedao/ph-run/connect-server";

let root: string;
let project: string;
let home: string;
let switchboard: SwitchboardReactor | undefined;
let connect: { resolvedUrls: { local: string[] }; close(): Promise<void> };
const secret = newSignInSecret();

beforeAll(async () => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "ph-local-sign-in-"));
  project = path.join(root, "project");
  home = path.join(root, "identities");
  const dist = path.join(root, "dist");
  fs.mkdirSync(project, { recursive: true });
  fs.mkdirSync(dist, { recursive: true });
  fs.writeFileSync(path.join(project, "powerhouse.config.json"), "{}");
  fs.writeFileSync(path.join(dist, "index.html"), "<!doctype html>");
  fs.writeFileSync(path.join(dist, "powerhouse.config.json"), "{}");

  switchboard = await startSwitchboard(
    {
      server: { port: 0, host: "127.0.0.1" },
      storage: { inMemory: true, userDataDir: project },
      features: { workflows: false, mcp: false },
      packages: { disableLocal: true, list: [] },
      identity: {
        keypairPath: path.join(root, "switchboard", ".keypair.json"),
        storagePath: path.join(root, "switchboard", ".renown.json"),
      },
      protocol: { createSignaturePolicy: "legacy" },
      // In process, the env is not read: no credential record re-checked at
      // a real Renown in the background.
      auth: { credentialRefreshMs: 0 },
    },
    { signalHandlers: false, fatalErrorShutdown: false },
  );
  // The page's config names the switchboard: `__ph/approve` approves for it.
  fs.writeFileSync(
    path.join(dist, "powerhouse.config.json"),
    JSON.stringify({
      connect: {
        instance: {
          remoteBackends: [
            {
              name: "sb",
              url: `http://127.0.0.1:${switchboard!.port}/d/powerhouse`,
            },
          ],
        },
      },
    }),
  );
  connect = await runConnectServer(
    { outDir: dist, port: 0, host: "127.0.0.1", strictPort: true } as never,
    undefined,
    dist,
    {
      localSignIn: {
        secret,
        issuer: () =>
          Promise.resolve(
            createLocalSignInIssuer({
              dataDir: project,
              env: { PH_IDENTITY_HOME: home },
            }),
          ),
      },
    },
  );
}, 120_000);

afterAll(async () => {
  await connect.close();
  await switchboard?.shutdown();
  fs.rmSync(root, { recursive: true, force: true });
}, 60_000);

/** A page of this Connect: its session key, and its sign-in by a code. */
async function page() {
  const crypto = await new RenownCryptoBuilder()
    .withKeyPairStorage(new MemoryKeyStorage())
    .build();
  const origin = new URL(connect.resolvedUrls.local[0]!).origin;
  const response = await fetch(`${origin}/__ph/sign-in`, {
    method: "POST",
    headers: { origin, "content-type": "application/json" },
    body: JSON.stringify({
      code: mintSignInCode(secret, origin),
      sessionDid: crypto.did,
    }),
  });
  expect(response.status).toBe(200);
  const { credential } = (await response.json()) as {
    credential: PowerhouseVerifiableCredential;
  };
  const address = credential.issuer.ethereumAddress;
  // It names the host it goes to (F3g), as a client's token provider asks.
  const bearer = (target?: { aud: string | false }) =>
    crypto.getBearerToken(address, {
      expiresIn: 600,
      credential,
      ...(target?.aud ? { aud: target.aud } : {}),
    });
  return { crypto, credential, address, bearer };
}

describe("sign-in by link", () => {
  it("lets a page sign its writes at the switchboard as the person, labelled connect", async () => {
    const tab = await page();
    const person = readActiveIdentity({
      dataDir: project,
      env: { PH_IDENTITY_HOME: home },
    });
    expect(person?.kind).toBe("pseudonym");
    expect(tab.address).toBe(person!.address);
    expect(listCredentialRecords({ dataDir: project })).toMatchObject([
      { sessionDid: tab.crypto.did, label: "connect", source: "browser" },
    ]);

    const client = new GraphQLReactorClient({
      url: `http://127.0.0.1:${switchboard!.port}/graphql`,
      documentModels: [driveDocumentModelModule],
      signer: new RenownCryptoSigner(tab.crypto, "connect", {
        address: tab.address,
        networkId: "eip155",
        chainId: 1,
      }),
      tokenProvider: tab.bearer,
      realtime: false,
    });
    const created = await client.create(
      await client.newDocument("powerhouse/document-drive"),
    );
    const listed = await switchboard!.reactor.getOperations(
      created.header.id,
      undefined,
      undefined,
      { cursor: "", limit: 100 },
    );
    const operations = listed.results;
    expect(operations.map((op) => op.action.type)).toContain("CREATE_DOCUMENT");
    const verify = createSignatureVerifier(true);
    for (const operation of operations) {
      const signer = operation.action.context?.signer;
      expect(signer?.user.address).toBe(tab.address);
      expect(signer?.app).toEqual({ name: "connect", key: tab.crypto.did });
      expect(await verify(operation, tab.crypto.did)).toBe(true);
    }
  }, 120_000);

  it("refuses the page's next request once the store withdraws its credential", async () => {
    const tab = await page();
    const graphql = `http://127.0.0.1:${switchboard!.port}/graphql`;
    const ask = async () =>
      fetch(graphql, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${await tab.bearer({ aud: new URL(graphql).host })}`,
        },
        body: JSON.stringify({ query: "{ __typename }" }),
      });
    expect((await ask()).status).toBe(200);
    const ids = listCredentialRecords({ dataDir: project })
      .filter((record) => record.sessionDid === tab.crypto.did)
      .map((record) => record.id);
    withdrawCredentialRecords({ dataDir: project, ids, by: "command" });
    const refused = await ask();
    expect(refused.status).toBe(401);
    expect(await refused.json()).toMatchObject({ reason: "withdrawn-here" });
  }, 60_000);

  it("approves a host session the page asked the switchboard for: its token writes as the person until it is withdrawn", async () => {
    const tab = await page();
    const origin = new URL(connect.resolvedUrls.local[0]!).origin;
    const sb = `http://127.0.0.1:${switchboard!.port}`;
    const form = (url: string, fields: Record<string, string>) =>
      fetch(url, {
        method: "POST",
        headers: { "content-type": "application/x-www-form-urlencoded" },
        body: new URLSearchParams(fields).toString(),
      });
    // The Access tokens screen's grant: Connect asks for it.
    const started = (await (
      await form(`${sb}/oauth/device_authorization`, {
        client_id: "connect",
        ph_label: "billing script",
        ph_days: "1",
      })
    ).json()) as { device_code: string; user_code: string };
    // What the page shows the person, and sends with the approval.
    const shown = (await (
      await fetch(
        `${sb}/oauth/device/pending?user_code=${encodeURIComponent(started.user_code)}`,
      )
    ).json()) as { session_did: string; label: string; days: number };
    const approved = await fetch(`${origin}/__ph/approve`, {
      method: "POST",
      headers: {
        origin,
        "content-type": "application/json",
        // It names the endpoint as the page reached it (F3g).
        authorization: `Bearer ${await tab.bearer({ aud: new URL(origin).host })}`,
      },
      body: JSON.stringify({
        hostUrl: sb,
        userCode: started.user_code,
        sessionDid: shown.session_did,
        label: shown.label,
        days: shown.days,
      }),
    });
    const approval = (await approved.json()) as Record<string, unknown>;
    expect(approved.status, JSON.stringify(approval)).toBe(200);
    expect(String(approval.address).toLowerCase()).toBe(
      tab.address.toLowerCase(),
    );

    // Polled once: the token, for the person, under the grant's label.
    const token = (await (
      await form(`${sb}/oauth/token`, {
        grant_type: "urn:ietf:params:oauth:grant-type:device_code",
        device_code: started.device_code,
        client_id: "connect",
      })
    ).json()) as {
      access_token: string;
      ph_session: string;
      ph_label: string;
      ph_address: string;
    };
    expect(token.access_token).toMatch(/^phs_/);
    // The label asked, then the switchboard's own name.
    const label = `billing script · ${new URL(sb).host}`;
    expect(token.ph_label).toBe(label);
    expect(token.ph_address.toLowerCase()).toBe(tab.address.toLowerCase());

    const write = () =>
      fetch(`${sb}/graphql`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          authorization: `Bearer ${token.access_token}`,
        },
        body: JSON.stringify({
          query: "mutation { DocumentDrive { createEmptyDocument { id } } }",
        }),
      });
    const written = await write();
    const body = (await written.json()) as {
      data?: { DocumentDrive?: { createEmptyDocument?: { id: string } } };
      errors?: unknown[];
    };
    expect(body.errors, JSON.stringify(body.errors)).toBeUndefined();
    const id = body.data!.DocumentDrive!.createEmptyDocument!.id;
    const operations = (
      await switchboard!.reactor.getOperations(id, undefined, undefined, {
        cursor: "",
        limit: 100,
      })
    ).results;
    expect(operations.length).toBeGreaterThan(0);
    for (const operation of operations) {
      const signer = operation.action.context?.signer;
      expect(signer?.user.address.toLowerCase()).toBe(
        tab.address.toLowerCase(),
      );
      expect(signer?.app.name).toBe(label);
    }

    // The page withdraws it with its own bearer: the next request is refused.
    const withdrawn = await fetch(
      `${sb}/oauth/sessions/${token.ph_session}/withdraw`,
      {
        method: "POST",
        headers: {
          authorization: `Bearer ${await tab.bearer({ aud: new URL(sb).host })}`,
        },
      },
    );
    expect(withdrawn.status).toBe(200);
    expect((await write()).status).toBe(401);
  }, 120_000);
});
