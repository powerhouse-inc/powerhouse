// The session a switchboard signs its outgoing sync as (`sync.session:
// data-folder`): the app's founding key, under a credential a person signs
// once at Renown's console ("sync", the app acting for that person), kept in
// the data folder; and the operator-only fields that ask for and report that
// approval. Renown's console is a stubbed fetch.
import { appKeyPath, newAppKey } from "@powerhousedao/shared/clis/app-identity";
import {
  listCredentialRecords,
  withdrawCredentialRecords,
} from "@powerhousedao/shared/clis/credential-records";
import {
  buildAndSignCredential,
  verifyAuthBearerToken,
  type PowerhouseVerifiableCredential,
} from "@renown/sdk/node";
import type { ILogger } from "document-model";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReactorSubgraph } from "../src/graphql/reactor/subgraph.js";
import type { SubgraphArgs } from "../src/graphql/types.js";
import type { IAuthorizationService } from "../src/services/authorization.service.js";
import {
  createDataFolderSyncSession,
  readSyncCredential,
  syncCredentialFile,
  SyncSessionRequestError,
  writeSyncCredential,
  type SyncSessionHandle,
} from "../src/services/sync-session.js";

// viem is the SDK's own dependency; reactor-api does not declare it.
type Account = {
  address: `0x${string}`;
  signTypedData(args: unknown): Promise<`0x${string}`>;
};
const { privateKeyToAccount } = createRequire(
  import.meta.resolve("@renown/sdk/node"),
)("viem/accounts") as {
  privateKeyToAccount: (key: `0x${string}`) => Account;
};

// A well-known Anvil dev key; never used for anything real.
const PERSON = privateKeyToAccount(
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
);
const RENOWN = "https://renown.test";
const INSTALL = "https://labs.example";
const AUTHORITY = "labs.example";
const OPERATOR = "0x00000000000000000000000000000000000000aa";

/** What the person's wallet signs at the console for the app key `did`, labelled `app`. */
function walletCredential(
  did: string,
  days = 30,
  app = "sync",
): Promise<PowerhouseVerifiableCredential> {
  return buildAndSignCredential({
    signTypedData: (args) => PERSON.signTypedData(args),
    address: PERSON.address,
    chainId: 1,
    app,
    appId: did,
    expiresInDays: days,
  });
}

function stubLogger() {
  const logger = {
    verbose: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: vi.fn(),
  };
  logger.child.mockReturnValue(logger);
  return logger;
}

/** A bearer's claims, read without verifying it. */
function claimsOf(token: string): Record<string, unknown> {
  return JSON.parse(
    Buffer.from(token.split(".")[1]!, "base64url").toString("utf8"),
  ) as Record<string, unknown>;
}

let root: string;
/** The project: its founding key in `.ph/app.key.json`. */
let projectDir: string;
/** The data folder the credential and its record are kept in. */
let dataDir: string;
let appDid: string;
let env: Record<string, string | undefined>;
let logger: ReturnType<typeof stubLogger>;
/** What Renown's console answers: pending until a credential is set. */
let approved: PowerhouseVerifiableCredential | undefined;
let asked: string[];

/** The founding key `ph init` mints, as the project keeps it. */
function mintAppKey(): string {
  const key = newAppKey();
  const file = appKeyPath(projectDir);
  mkdirSync(dirname(file), { recursive: true });
  writeFileSync(file, JSON.stringify(key));
  return key.did;
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "reactor-api-sync-session-"));
  projectDir = join(root, "project");
  dataDir = join(root, "studio-data");
  env = { PH_IDENTITY_HOME: join(root, "home") };
  appDid = mintAppKey();
  logger = stubLogger();
  approved = undefined;
  asked = [];
  vi.stubGlobal("fetch", (input: string | URL) => {
    const url = new URL(String(input));
    asked.push(url.pathname);
    if (url.origin !== RENOWN) {
      return Promise.resolve(new Response(null, { status: 404 }));
    }
    if (url.pathname.startsWith("/api/console/session/")) {
      return Promise.resolve(
        Response.json(
          approved
            ? { status: "ready", address: PERSON.address, chainId: 1 }
            : { status: "pending" },
        ),
      );
    }
    if (url.pathname === "/api/auth/credential" && approved) {
      return Promise.resolve(Response.json({ credential: approved }));
    }
    return Promise.resolve(new Response(null, { status: 404 }));
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  rmSync(root, { recursive: true, force: true });
});

function session(): SyncSessionHandle {
  return createDataFolderSyncSession({
    projectDir,
    dataDir,
    renownUrl: RENOWN,
    env,
    logger: logger as unknown as ILogger,
  });
}

/** The person approves at the console what `startApproval` asked for. */
async function approve(sync: SyncSessionHandle, days = 30) {
  sync.startApproval({ host: `${INSTALL}/d/app-drive` });
  approved = await walletCredential(appDid, days);
  return sync.status();
}

const said = (text: string) =>
  logger.info.mock.calls.filter(([message, ...rest]) =>
    [message, ...rest].some((part) => String(part).includes(text)),
  );

describe("the app key's sync session", () => {
  it("asks the person to approve the app key, labelled sync, naming the install, for 30 days", () => {
    const started = session().startApproval({
      host: `${INSTALL}/d/app-drive`,
    });

    expect(started).toMatchObject({
      status: "pending",
      label: "sync",
      appDid,
      host: AUTHORITY,
      address: null,
      expirationDate: null,
    });
    const page = new URL(started.approvalUrl!);
    expect(page.origin + page.pathname).toBe(`${RENOWN}/console`);
    expect(page.searchParams.get("connect")).toBe(appDid);
    expect(page.searchParams.get("app")).toBe("sync");
    expect(page.searchParams.get("session")).toBe(started.code);
    expect(page.searchParams.get("host")).toBe(INSTALL);
    expect(page.searchParams.get("expiresInDays")).toBe("30");
    // No key of its own: the founding key is the one approved.
    expect(existsSync(join(dataDir, ".ph", "sessions"))).toBe(false);
    expect(asked).toEqual([]);
  });

  it("stays pending until the person approves, then keeps the credential and reads its end date", async () => {
    const sync = session();
    const started = sync.startApproval({ host: INSTALL, expiresInDays: 14 });
    expect(
      new URL(started.approvalUrl!).searchParams.get("expiresInDays"),
    ).toBe("14");

    expect(await sync.status()).toMatchObject({ status: "pending" });

    // The console signs its own days, whatever was asked.
    approved = await walletCredential(appDid, 7);
    expect(await sync.status()).toMatchObject({
      status: "approved",
      label: "sync",
      appDid,
      address: PERSON.address,
      expirationDate: approved.expirationDate,
      approvalUrl: null,
      code: null,
      host: null,
    });
    // Kept in the data folder, with its record there: the app acting for the person.
    expect(readSyncCredential(dataDir)).toMatchObject({
      did: appDid,
      label: "sync",
      credential: { id: approved.id },
    });
    expect(listCredentialRecords({ dataDir })).toMatchObject([
      { sessionDid: appDid, label: "sync" },
    ]);
  });

  it("goes anonymous without an approval, and says so once", async () => {
    const sync = session();

    expect(await sync.jwtHandler(`${INSTALL}/graphql/r`)).toBeUndefined();
    expect(await sync.jwtHandler("https://other.example/graphql/r")).toBe(
      undefined,
    );

    expect(said("waits for a person to approve the app key")).toHaveLength(1);
    expect(listCredentialRecords({ dataDir })).toEqual([]);
  });

  it("says no-app-identity, asks nothing and goes anonymous for a project without a founding key", async () => {
    rmSync(appKeyPath(projectDir));
    const sync = session();

    const started = sync.startApproval({ host: INSTALL });
    expect(started).toMatchObject({
      status: "no-app-identity",
      appDid: null,
      approvalUrl: null,
      code: null,
    });
    expect(await sync.status()).toMatchObject({ status: "no-app-identity" });
    expect(await sync.jwtHandler(`${INSTALL}/graphql/r`)).toBeUndefined();
    expect(said("has no app identity")).toHaveLength(1);
    expect(asked).toEqual([]);
  });

  it("mints bearers of the app key for each peer's authority, as the person", async () => {
    const sync = session();
    await approve(sync);

    for (const [url, aud] of [
      [`${INSTALL}/graphql/r`, AUTHORITY],
      ["http://localhost:4123/graphql/r", "localhost:4123"],
    ]) {
      const token = await sync.jwtHandler(url);
      expect(token).toBeDefined();
      const claims = claimsOf(token!);
      expect(claims.aud).toBe(aud);
      expect(claims.iss).toBe(appDid);
      expect(claims.sub).toBe(appDid);
      // It carries the credential the wallet signed for the app key.
      expect(claims.phCredential).toBeDefined();
      const verified = await verifyAuthBearerToken(token!, {
        audiences: [aud],
      });
      expect(verified && verified.issuer).toBe(appDid);
      expect(
        verified && verified.verifiableCredential.credentialSubject.address,
      ).toBe(PERSON.address);
    }
  });

  it("stops signing once the data folder withdraws it, and reports that", async () => {
    const sync = session();
    await approve(sync);
    expect(await sync.jwtHandler(`${INSTALL}/graphql/r`)).toBeDefined();

    withdrawCredentialRecords({
      dataDir,
      ids: listCredentialRecords({ dataDir }).map((record) => record.id),
      by: "command",
    });

    expect(await sync.jwtHandler(`${INSTALL}/graphql/r`)).toBeUndefined();
    expect(await sync.status()).toMatchObject({
      status: "withdrawn",
      address: PERSON.address,
    });
  });

  it("reports an ended credential as expired, signs nothing with it, and approves anew", async () => {
    const ended = await walletCredential(appDid, -1);
    writeSyncCredential(dataDir, appDid, ended);

    const sync = session();
    expect(await sync.status()).toMatchObject({
      status: "expired",
      expirationDate: ended.expirationDate,
    });
    expect(await sync.jwtHandler(`${INSTALL}/graphql/r`)).toBeUndefined();

    // Ended at Renown too, so the console signs a new one: no withdraw first.
    const renewed = await approve(sync);
    expect(renewed).toMatchObject({
      status: "approved",
      expirationDate: approved!.expirationDate,
      renewal: null,
      reason: null,
    });
    expect(readSyncCredential(dataDir)?.credential.id).toBe(approved!.id);
  });

  it("ignores a credential for another key", async () => {
    writeSyncCredential(
      dataDir,
      "did:key:zOther",
      await walletCredential("did:key:zOther"),
    );
    expect(await session().status()).toMatchObject({ status: "none" });
  });

  it("keeps a credential with more than a week left", async () => {
    const sync = session();
    await approve(sync, 30);
    expect(sync.startApproval({ host: INSTALL })).toMatchObject({
      status: "approved",
      approvalUrl: null,
      renewal: null,
    });
  });

  it("renews one near its end only as far as the console can: it hands back the credential held", async () => {
    const near = await walletCredential(appDid, 3);
    writeSyncCredential(dataDir, appDid, near);
    const sync = session();
    const asked = sync.startApproval({ host: INSTALL });
    // It still signs while the renewal waits at the console.
    expect(asked).toMatchObject({ status: "approved", appDid, renewal: null });
    expect(asked.approvalUrl).toContain(`${RENOWN}/console`);

    // Renown's console signs no second credential for a key with a live one.
    approved = near;
    expect(await sync.status()).toMatchObject({
      status: "approved",
      expirationDate: near.expirationDate,
      renewal: "console-cannot-renew-yet",
      reason: null,
      approvalUrl: null,
    });
    expect(readSyncCredential(dataDir)?.credential.id).toBe(near.id);
    expect(await sync.jwtHandler(`${INSTALL}/graphql/r`)).toBeDefined();

    // Asked again, the same answer, logged once.
    sync.startApproval({ host: INSTALL });
    expect(await sync.status()).toMatchObject({
      status: "approved",
      renewal: "console-cannot-renew-yet",
    });
    expect(
      logger.warn.mock.calls.filter(([message]) =>
        String(message).includes("cannot renew one yet"),
      ),
    ).toHaveLength(1);
  });

  it("does not keep a credential labelled agent that the console returns on the sync link", async () => {
    const sync = session();
    const started = sync.startApproval({ host: INSTALL });
    // The wallet approved the app key for its agent first.
    approved = await walletCredential(appDid, 30, "agent");

    const state = await sync.status();
    expect(state).toMatchObject({
      status: "pending",
      approvalUrl: started.approvalUrl,
      code: started.code,
    });
    expect(state.reason).toContain(
      'labelled "agent"; the sync needs one labelled "sync"',
    );
    expect(existsSync(syncCredentialFile(dataDir))).toBe(false);
    expect(listCredentialRecords({ dataDir })).toEqual([]);
    expect(await sync.jwtHandler(`${INSTALL}/graphql/r`)).toBeUndefined();

    // Once the console returns one labelled sync, it is kept.
    approved = await walletCredential(appDid);
    expect(await sync.status()).toMatchObject({
      status: "approved",
      reason: null,
    });
  });

  it("keeps nothing, and says why, when the console returns a credential this data folder withdrew", async () => {
    const sync = session();
    await approve(sync);
    withdrawCredentialRecords({
      dataDir,
      ids: listCredentialRecords({ dataDir }).map((record) => record.id),
      by: "command",
    });

    // Still live at Renown: the console hands the same one back.
    sync.startApproval({ host: INSTALL });
    const again = await sync.status();
    expect(again).toMatchObject({
      status: "withdrawn",
      address: PERSON.address,
      approvalUrl: null,
    });
    expect(again.reason).toMatch(/was withdrawn on .* issued before that/);
    expect(listCredentialRecords({ dataDir })).toEqual([]);
    expect(await sync.jwtHandler(`${INSTALL}/graphql/r`)).toBeUndefined();

    // A data folder that holds the withdrawal and no file keeps no file.
    rmSync(syncCredentialFile(dataDir));
    const fresh = session();
    fresh.startApproval({ host: INSTALL });
    const refused = await fresh.status();
    expect(refused).toMatchObject({ status: "withdrawn", approvalUrl: null });
    expect(refused.reason).toMatch(/was withdrawn on/);
    expect(existsSync(syncCredentialFile(dataDir))).toBe(false);
    expect(listCredentialRecords({ dataDir })).toEqual([]);
  });

  it("returns the waiting approval when asked again for the same, and asks anew otherwise", () => {
    const sync = session();
    const first = sync.startApproval({ host: `${INSTALL}/d/app-drive` });
    // A reload or a second tab: the same link and code.
    expect(sync.startApproval({ host: INSTALL })).toMatchObject({
      approvalUrl: first.approvalUrl,
      code: first.code,
    });

    const days = sync.startApproval({ host: INSTALL, expiresInDays: 14 });
    expect(days.code).not.toBe(first.code);
    const host = sync.startApproval({
      host: "https://other.example",
      expiresInDays: 14,
    });
    expect(host).toMatchObject({ host: "other.example" });
    expect(host.code).not.toBe(days.code);

    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(Date.now() + 31 * 60 * 1000);
      const later = sync.startApproval({
        host: "https://other.example",
        expiresInDays: 14,
      });
      expect(later.code).not.toBe(host.code);
    } finally {
      vi.useRealTimers();
    }
  });

  it("refuses a host that is no URL and days the console cannot sign", () => {
    const sync = session();
    expect(() => sync.startApproval({ host: "labs.example" })).toThrow(
      SyncSessionRequestError,
    );
    expect(() =>
      sync.startApproval({ host: INSTALL, expiresInDays: 0 }),
    ).toThrow(/whole number of days from 1 to 365/);
    expect(() =>
      sync.startApproval({ host: INSTALL, expiresInDays: 366 }),
    ).toThrow(SyncSessionRequestError);
  });
});

describe("the reactor subgraph's sync session fields", () => {
  type Field = (
    parent: unknown,
    args: Record<string, unknown>,
    ctx: unknown,
  ) => unknown;

  function subgraph(sync?: SyncSessionHandle): ReactorSubgraph {
    return new ReactorSubgraph({
      authorizationService: {
        config: { admins: [OPERATOR] },
        isOperator: (address?: string) => address === OPERATOR,
        isSupremeAdmin: (address?: string) => address === OPERATOR,
      } as unknown as IAuthorizationService,
      relationalDb: {},
      analyticsStore: {},
      graphqlManager: {},
      syncManager: {},
      remoteSync: sync ? { session: sync } : {},
    } as unknown as SubgraphArgs);
  }

  const field = (
    graph: ReactorSubgraph,
    type: "Query" | "Mutation",
    name: string,
  ) =>
    (graph.resolvers as unknown as Record<string, Record<string, Field>>)[type][
      name
    ];
  const as = (address?: string) => ({
    user: address ? { address } : undefined,
    headers: {},
    db: {},
  });

  it("returns the console link and a pending status, then the approval, to an operator", async () => {
    const graph = subgraph(session());
    const started = (await field(graph, "Mutation", "syncSessionApproval")(
      undefined,
      { host: `${INSTALL}/d/app-drive`, expiresInDays: null },
      as(OPERATOR),
    )) as { approvalUrl: string; code: string; status: string };
    expect(started.status).toBe("pending");
    expect(started.approvalUrl).toContain(`${RENOWN}/console`);
    expect(started.code).toBeTruthy();
    expect(new URL(started.approvalUrl).searchParams.get("expiresInDays")).toBe(
      "30",
    );

    const status = field(graph, "Query", "syncSessionStatus");
    expect(await status(undefined, {}, as(OPERATOR))).toMatchObject({
      status: "pending",
    });

    approved = await walletCredential(appDid);
    expect(await status(undefined, {}, as(OPERATOR))).toMatchObject({
      status: "approved",
      appDid,
      address: PERSON.address,
      expirationDate: approved.expirationDate,
    });
  });

  it("is an operator's only", async () => {
    const graph = subgraph(session());
    for (const caller of [
      undefined,
      "0x00000000000000000000000000000000000000bb",
    ]) {
      expect(() =>
        field(graph, "Mutation", "syncSessionApproval")(
          undefined,
          { host: INSTALL },
          as(caller),
        ),
      ).toThrow("to approve the sync session");
      await expect(
        field(graph, "Query", "syncSessionStatus")(undefined, {}, as(caller)),
      ).rejects.toThrow("to read the sync session");
    }
    expect(asked).toEqual([]);
  });

  it("says how to turn it on where sync does not sign with the app key", () => {
    expect(() =>
      field(subgraph(), "Mutation", "syncSessionApproval")(
        undefined,
        { host: INSTALL },
        as(OPERATOR),
      ),
    ).toThrow(/sync\.session to data-folder/);
  });

  it("answers a refused request as the caller's error", () => {
    expect(() =>
      field(subgraph(session()), "Mutation", "syncSessionApproval")(
        undefined,
        { host: "not a url" },
        as(OPERATOR),
      ),
    ).toThrow(/no http\(s\) URL/);
  });
});
