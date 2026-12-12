// The data-folder session a switchboard signs its outgoing sync as
// (`sync.session: data-folder`): per peer a key of its own that a person
// approves once at Renown's console, and the operator-only fields that ask
// for and report that approval. Renown's console is a stubbed fetch.
import {
  listCredentialRecords,
  withdrawCredentialRecords,
} from "@powerhousedao/shared/clis/credential-records";
import {
  readSessionFile,
  writeSessionFile,
} from "@powerhousedao/shared/clis/sessions";
import {
  buildAndSignCredential,
  verifyAuthBearerToken,
  type PowerhouseVerifiableCredential,
} from "@renown/sdk/node";
import type { ILogger } from "document-model";
import { mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ReactorSubgraph } from "../src/graphql/reactor/subgraph.js";
import type { SubgraphArgs } from "../src/graphql/types.js";
import type { IAuthorizationService } from "../src/services/authorization.service.js";
import {
  createDataFolderSyncSession,
  SyncSessionRequestError,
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
const LABEL = `Vetra Studio sync · ${AUTHORITY}`;
const OPERATOR = "0x00000000000000000000000000000000000000aa";

/** What the person's wallet signs for the session key at the console. */
function walletCredential(
  sessionDid: string,
  days = 30,
): Promise<PowerhouseVerifiableCredential> {
  return buildAndSignCredential({
    signTypedData: (args) => PERSON.signTypedData(args),
    address: PERSON.address,
    chainId: 1,
    app: LABEL,
    appId: sessionDid,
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
let dataDir: string;
let env: Record<string, string | undefined>;
let logger: ReturnType<typeof stubLogger>;
/** What Renown's console answers: pending until a credential is set. */
let approved: PowerhouseVerifiableCredential | undefined;
let asked: string[];

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "reactor-api-sync-session-"));
  dataDir = join(root, "studio");
  env = { PH_IDENTITY_HOME: join(root, "home") };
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
    dataDir,
    label: "Vetra Studio sync",
    renownUrl: RENOWN,
    env,
    logger: logger as unknown as ILogger,
  });
}

/** The person approves at the console what `startApproval` asked for. */
async function approve(sync: SyncSessionHandle, days = 30) {
  const started = sync.startApproval({ host: `${INSTALL}/d/app-drive` });
  approved = await walletCredential(started.sessionDid!, days);
  return { started, status: await sync.status(INSTALL) };
}

describe("a data-folder sync session", () => {
  it("asks for the approval on Renown's console, labelled for the peer, 30 days", () => {
    const started = session().startApproval({
      host: `${INSTALL}/d/app-drive`,
    });

    expect(started).toMatchObject({
      host: AUTHORITY,
      label: LABEL,
      status: "pending",
      address: null,
      expirationDate: null,
    });
    const page = new URL(started.approvalUrl!);
    expect(page.origin + page.pathname).toBe(`${RENOWN}/console`);
    expect(page.searchParams.get("app")).toBe(LABEL);
    expect(page.searchParams.get("connect")).toBe(started.sessionDid);
    expect(page.searchParams.get("session")).toBe(started.code);
    expect(page.searchParams.get("host")).toBe(INSTALL);
    expect(page.searchParams.get("expiresInDays")).toBe("30");
    // A key of its own in the data folder's sessions, not yet approved.
    expect(
      readSessionFile(
        join(dataDir, ".ph", "sessions", "vetra-studio-sync-labs-example.json"),
      )?.did,
    ).toBe(started.sessionDid);
    expect(asked).toEqual([]);
  });

  it("stays pending until the person approves, then reads the issued end date", async () => {
    const sync = session();
    const started = sync.startApproval({ host: INSTALL, expiresInDays: 14 });
    expect(
      new URL(started.approvalUrl!).searchParams.get("expiresInDays"),
    ).toBe("14");

    expect(await sync.status(INSTALL)).toMatchObject({ status: "pending" });

    // The console signs its own days, whatever was asked.
    approved = await walletCredential(started.sessionDid!, 7);
    const status = await sync.status(INSTALL);
    expect(status).toMatchObject({
      host: AUTHORITY,
      label: LABEL,
      status: "approved",
      sessionDid: started.sessionDid,
      address: PERSON.address,
      expirationDate: approved.expirationDate,
      approvalUrl: null,
      code: null,
    });
    // Kept in the session file, and recorded in the data folder.
    expect(listCredentialRecords({ dataDir })).toMatchObject([
      { sessionDid: started.sessionDid },
    ]);
  });

  it("goes anonymous without an approval, and says so once per peer", async () => {
    const sync = session();

    expect(await sync.jwtHandler(`${INSTALL}/graphql/r`)).toBeUndefined();
    expect(await sync.jwtHandler(`${INSTALL}/graphql/r`)).toBeUndefined();

    const said = logger.info.mock.calls.filter(([message]) =>
      String(message).includes("waits for the approval"),
    );
    expect(said).toHaveLength(1);
    expect(said[0]).toContain(AUTHORITY);
    // Nothing made in the data folder: no key, no pseudonym.
    expect(listCredentialRecords({ dataDir })).toEqual([]);
  });

  it("mints bearers of the approved session for the peer's authority, as the person", async () => {
    const sync = session();
    const { started } = await approve(sync);

    const token = await sync.jwtHandler(`${INSTALL}/graphql/r`);

    expect(token).toBeDefined();
    const claims = claimsOf(token!);
    expect(claims.aud).toBe(AUTHORITY);
    expect(claims.iss).toBe(started.sessionDid);
    expect(claims.sub).toBe(started.sessionDid);
    const verified = await verifyAuthBearerToken(token!, {
      audiences: [AUTHORITY],
    });
    expect(verified).not.toBe(false);
    expect(verified && verified.issuer).toBe(started.sessionDid);
    expect(
      verified && verified.verifiableCredential.credentialSubject.address,
    ).toBe(PERSON.address);
    // It carries the credential the wallet signed for that key.
    expect(claims.phCredential).toBeDefined();
    // Another peer has no approval of its own.
    expect(await sync.jwtHandler("https://other.example/graphql/r")).toBe(
      undefined,
    );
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
    expect(await sync.status(INSTALL)).toMatchObject({
      status: "withdrawn",
      address: PERSON.address,
    });
  });

  it("reports an ended credential as expired and signs nothing with it", async () => {
    const sync = session();
    const started = sync.startApproval({ host: INSTALL });
    const file = join(
      dataDir,
      ".ph",
      "sessions",
      "vetra-studio-sync-labs-example.json",
    );
    const ended = await walletCredential(started.sessionDid!, -1);
    writeSessionFile(file, { ...readSessionFile(file)!, credential: ended });

    // A fresh switchboard, which no approval was asked of.
    const restarted = session();
    expect(await restarted.status(INSTALL)).toMatchObject({
      status: "expired",
      expirationDate: ended.expirationDate,
    });
    expect(await restarted.jwtHandler(`${INSTALL}/graphql/r`)).toBeUndefined();
  });

  it("keeps a session with more than a week left, and renews one near its end", async () => {
    const sync = session();
    await approve(sync, 30);
    const kept = sync.startApproval({ host: INSTALL });
    expect(kept).toMatchObject({ status: "approved", approvalUrl: null });

    const near = session();
    const file = join(
      dataDir,
      ".ph",
      "sessions",
      "vetra-studio-sync-labs-example.json",
    );
    const session7 = readSessionFile(file)!;
    writeSessionFile(file, {
      ...session7,
      credential: await walletCredential(session7.did, 3),
    });
    const renewal = near.startApproval({ host: INSTALL });
    // It still signs while the renewal waits at the console.
    expect(renewal).toMatchObject({ status: "approved" });
    expect(renewal.approvalUrl).toContain(`${RENOWN}/console`);
    expect(renewal.sessionDid).toBe(session7.did);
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
    expect(
      await status(undefined, { host: INSTALL }, as(OPERATOR)),
    ).toMatchObject({ status: "pending" });

    const sessionDid = new URL(started.approvalUrl).searchParams.get(
      "connect",
    )!;
    approved = await walletCredential(sessionDid);
    expect(
      await status(undefined, { host: INSTALL }, as(OPERATOR)),
    ).toMatchObject({
      status: "approved",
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
        field(graph, "Query", "syncSessionStatus")(
          undefined,
          { host: INSTALL },
          as(caller),
        ),
      ).rejects.toThrow("to read the sync session");
    }
    expect(asked).toEqual([]);
  });

  it("says how to turn it on where sync signs with no data-folder session", () => {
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
