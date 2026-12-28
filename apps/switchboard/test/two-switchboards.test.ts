import { PGlite } from "@electric-sql/pglite";
import { NodeFS } from "@electric-sql/pglite/nodefs";
import {
  DriveCollectionId,
  GQL_CHANNEL_TYPE,
  KyselySyncCursorStorage,
  KyselySyncRemoteStorage,
  REACTOR_SCHEMA,
  runMigrations,
  type StorageDatabase,
} from "@powerhousedao/reactor";
import { signaturePolicyOf } from "@powerhousedao/shared/document-model";
import type { HostPlugin, ResolvedPlugin } from "@powerhousedao/host-core";
import {
  writeSyncCredential,
  type DocumentPermissionService,
} from "@powerhousedao/reactor-api";
import { appKeyPath, newAppKey } from "@powerhousedao/shared/clis/app-identity";
import { writeCredentialRecord } from "@powerhousedao/shared/clis/credential-records";
import { ReactorGroupV1 } from "@powerhousedao/reactor-group";
import { mkdirSync, writeFileSync } from "node:fs";
import {
  buildAndSignCredential,
  MemoryKeyStorage,
  RenownCryptoBuilder,
} from "@renown/sdk/node";
import { Kysely } from "kysely";
import { randomUUID } from "node:crypto";
import { createRequire } from "node:module";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { ILogger } from "document-model";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SwitchboardConfigInput } from "../src/config/schema.js";
import { ClosablePGliteDialect } from "../src/pglite-dialect.js";
import {
  startSwitchboard,
  type SwitchboardDeps,
  type SwitchboardReactor,
} from "../src/server.mjs";

type Info = ReturnType<typeof vi.fn>;

function stubLogger(): ILogger & { info: Info } {
  const logger = {
    verbose: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: vi.fn(),
  };
  logger.child.mockReturnValue(logger);
  return logger as unknown as ILogger & { info: Info };
}

function messages(logger: { info: Info }): string[] {
  return logger.info.mock.calls.map(([message]) => String(message));
}

/** The `[policy enforcement, caller identity]` reactor-api logged, if any. */
function authSetup(logger: { info: Info }): unknown[] | undefined {
  return logger.info.mock.calls
    .find(([message]) =>
      String(message).startsWith("Setting up Auth middleware"),
    )
    ?.slice(1);
}

async function throttled(port: number): Promise<boolean> {
  const response = await fetch(`http://localhost:${port}/graphql/inspection`, {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({
      query:
        '{ inspection { validateDocument(documentId: "missing") { documentId } } }',
    }),
  });
  const body = (await response.json()) as {
    errors?: { extensions?: { code?: string } }[];
  };
  return (body.errors ?? []).some(
    (error) => error.extensions?.code === "TOO_MANY_REQUESTS",
  );
}

// Env a direct caller does not map: nothing inside the server may read it.
const STRAY_ENV = { AUTH_ENABLED: "true", ADMINS: "0xenv" };

/** Who operates the switchboard that adds remotes; its bearer is taken on its signature. */
const OPERATOR = "0x00000000000000000000000000000000000000a1";
const OPERATED: SwitchboardConfigInput = {
  auth: { admins: [OPERATOR], skipCredentialVerification: true },
};

const REMOTE_FIELDS =
  "name collectionId url state lastSyncedAtUtcMs peerSeenAtUtcMs error deadLetters";

type RemoteRow = {
  name: string;
  collectionId: string;
  url: string | null;
  state: string;
  lastSyncedAtUtcMs: string | null;
  peerSeenAtUtcMs: string | null;
  error: string | null;
  deadLetters: number;
};

// viem is the SDK's own dependency; the switchboard does not declare it.
type Account = {
  address: `0x${string}`;
  signTypedData(args: unknown): Promise<`0x${string}`>;
};
const { privateKeyToAccount } = createRequire(
  import.meta.resolve("@renown/sdk/node"),
)("viem/accounts") as {
  privateKeyToAccount: (key: `0x${string}`) => Account;
};

/** The builder whose wallet approved B's sync session (an Anvil dev key). */
const BUILDER = privateKeyToAccount(
  "0xac0974bec39a17e36ba4a6b4d238ff944bacb478cbed5efcae784d7bf4f2ff80",
);
/** Who administers A, and pre-grants the drive as Vetra Labs does. */
const INSTALL_ADMIN = "0x00000000000000000000000000000000000000c1";
/** The founding key `ph init` mints into `projectDir`; its DID. */
function mintAppKey(projectDir: string): string {
  const key = newAppKey();
  mkdirSync(join(projectDir, ".ph"), { recursive: true });
  writeFileSync(appKeyPath(projectDir), JSON.stringify(key));
  return key.did;
}

/**
 * The approval of the app key `appDid` as Renown's console leaves it in B's
 * data folder: the credential `BUILDER`'s wallet signed for that key ("sync",
 * the app acting for the builder).
 */
async function approvedAppKey(dataDir: string, appDid: string) {
  const credential = await buildAndSignCredential({
    signTypedData: (args) => BUILDER.signTypedData(args),
    address: BUILDER.address,
    chainId: 1,
    app: "sync",
    appId: appDid,
    expiresInDays: 30,
  });
  writeSyncCredential(dataDir, appDid, credential);
  return credential;
}

/** A plugin that hands the test the switchboard's permission service. */
function permissionsPlugin(
  found: (service: DocumentPermissionService) => void,
): ResolvedPlugin {
  return {
    plugin: {
      name: "test-permissions",
      appliesTo: "switchboard",
      hooks: {
        onSubgraphsRegistering: (ctx: { api?: unknown }) => {
          const api = ctx.api as {
            documentPermissionService?: DocumentPermissionService;
          };
          if (api.documentPermissionService) {
            found(api.documentPermissionService);
          }
        },
      },
    } as HostPlugin,
    provenance: "built-in",
    entry: {
      enabled: true,
      verbs: "*",
      config: {},
      module: "test-permissions",
    },
  };
}

type GqlResult<T> = { data?: T; errors?: { message: string }[] };

async function operatorBearer(port: number): Promise<string> {
  const key = await new RenownCryptoBuilder()
    .withKeyPairStorage(new MemoryKeyStorage())
    .build();
  return key.getBearerToken(OPERATOR, {
    expiresIn: 600,
    aud: `localhost:${port}`,
  });
}

/** A request to the switchboard's reactor subgraph, as Studio's Cli makes it. */
async function reactorGql<T>(
  port: number,
  query: string,
  variables: Record<string, unknown> = {},
  bearer?: string,
): Promise<GqlResult<T>> {
  const response = await fetch(`http://localhost:${port}/graphql/r`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
    },
    body: JSON.stringify({ query, variables }),
  });
  return (await response.json()) as GqlResult<T>;
}

/** The dead letters of a remote, as Studio's "Sync live" reads them. */
const DEAD_LETTERS_QUERY = `query ($name: String!) {
  inspection {
    remotes { remoteName mailboxDepths { deadLetter } }
    deadLetters(remoteName: $name, limit: 5) {
      remoteName
      results { id documentId errorType errorMessage operationCount }
      nextCursor
    }
  }
}`;

/** A request to the switchboard at `path` (a subgraph's mount or `/graphql`). */
async function gqlAt<T>(
  port: number,
  path: string,
  query: string,
  variables: Record<string, unknown> = {},
  bearer?: string,
): Promise<GqlResult<T>> {
  const response = await fetch(`http://localhost:${port}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      ...(bearer ? { authorization: `Bearer ${bearer}` } : {}),
    },
    body: JSON.stringify({ query, variables }),
  });
  return (await response.json()) as GqlResult<T>;
}

async function remotesOf(port: number, bearer: string): Promise<RemoteRow[]> {
  const result = await reactorGql<{ remotes: RemoteRow[] }>(
    port,
    `{ remotes { ${REMOTE_FIELDS} } }`,
    {},
    bearer,
  );
  expect(result.errors).toBeUndefined();
  return result.data!.remotes;
}

async function publishDrive(
  port: number,
  url: string,
  bearer: string,
): Promise<RemoteRow> {
  const result = await reactorGql<{ publishDrive: RemoteRow }>(
    port,
    `mutation ($url: String!) { publishDrive(url: $url) { ${REMOTE_FIELDS} } }`,
    { url },
    bearer,
  );
  expect(result.errors).toBeUndefined();
  return result.data!.publishDrive;
}

function exists(handle: SwitchboardReactor, id: string): Promise<boolean> {
  return handle.reactor.get(id).then(
    () => true,
    () => false,
  );
}

async function nameOf(handle: SwitchboardReactor, id: string): Promise<string> {
  const document = await handle.reactor.get(id);
  return (document.state as unknown as { global: { name: string } }).global
    .name;
}

/** A drive with one group in it, on `handle`. */
async function driveWithChild(
  handle: SwitchboardReactor,
): Promise<{ driveId: string; childId: string }> {
  const drive = await handle.reactor.createEmpty("powerhouse/document-drive");
  const child = await handle.reactor.createEmpty("powerhouse/reactor-group", {
    parentIdentifier: drive.header.id,
  });
  return { driveId: drive.header.id, childId: child.header.id };
}

const SYNCED = { timeout: 30_000, interval: 250 };

/** A reactor store (PGlite at `dir`) opened outside a switchboard, migrated. */
async function openStore(dir: string) {
  await mkdir(dirname(dir), { recursive: true });
  const db = new Kysely<StorageDatabase>({
    dialect: new ClosablePGliteDialect(new PGlite({ fs: new NodeFS(dir) })),
  });
  const migrated = await runMigrations(db, REACTOR_SCHEMA);
  if (!migrated.success) {
    throw migrated.error ?? new Error(`Could not migrate ${dir}`);
  }
  const store = db.withSchema(REACTOR_SCHEMA);
  return {
    remotes: new KyselySyncRemoteStorage(store),
    cursors: new KyselySyncCursorStorage(store),
    async close() {
      await db.destroy();
      // PGlite leaves its lockfile behind after a clean close.
      await rm(join(dir, "postmaster.pid"), { force: true });
    },
  };
}

const IDLE = { state: "idle", failureCount: 0 } as const;

/** A remote as a boot before 6.4 stored it for `--remote-drive`. */
function legacyRemote(
  driveId: string,
  endpoint: string,
): Parameters<KyselySyncRemoteStorage["upsert"]>[0] {
  return {
    id: randomUUID(),
    name: `remote-drive-${driveId}-${randomUUID()}`,
    collectionId: DriveCollectionId.forDrive(driveId),
    channelConfig: { type: GQL_CHANNEL_TYPE, parameters: { url: endpoint } },
    filter: { documentId: [], scope: [], branch: "" },
    options: { sinceTimestampUtcMs: "0" },
    status: { push: IDLE, pull: IDLE },
  };
}

/** A host that counts the requests reaching it and answers each with 503. */
async function countingHost(): Promise<{
  port: number;
  hits: () => number;
  close: () => Promise<void>;
}> {
  let hits = 0;
  const server: Server = createServer((_request, response) => {
    hits++;
    response.statusCode = 503;
    response.end();
  });
  await new Promise<void>((resolve) => server.listen(0, resolve));
  return {
    port: (server.address() as AddressInfo).port,
    hits: () => hits,
    close: () =>
      new Promise<void>((resolve) => {
        server.closeAllConnections();
        server.close(() => resolve());
      }),
  };
}

describe("two switchboards in one process", () => {
  let root: string;
  const started: SwitchboardReactor[] = [];
  const previous = new Map<string, string | undefined>();

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "switchboard-two-"));
    for (const [name, value] of Object.entries(STRAY_ENV)) {
      previous.set(name, process.env[name]);
      process.env[name] = value;
    }
  });

  afterEach(async () => {
    for (const handle of started.splice(0)) await handle.shutdown();
    for (const [name, value] of previous) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
    previous.clear();
    await rm(root, { recursive: true, force: true });
  });

  async function boot(
    name: string,
    config: SwitchboardConfigInput,
    deps: SwitchboardDeps = {},
  ) {
    const logger = stubLogger();
    const handle = await startSwitchboard(
      {
        server: { port: 0 },
        storage: { inMemory: true, userDataDir: join(root, name) },
        features: { workflows: false, mcp: false },
        packages: { disableLocal: true },
        identity: { keypairPath: join(root, name, "identity.json") },
        ...config,
      },
      { logger, signalHandlers: false, fatalErrorShutdown: false, ...deps },
    );
    started.push(handle);
    return { handle, logger };
  }

  /** Shuts one down now, as a restart does, rather than in afterEach. */
  async function stop(handle: SwitchboardReactor): Promise<void> {
    started.splice(started.indexOf(handle), 1);
    await handle.shutdown();
  }

  it("syncs a drive B publishes to A both ways, shows it live, and stops on removal", async () => {
    const a = (await boot("a", {})).handle;
    const b = (await boot("b", OPERATED)).handle;
    const { driveId, childId } = await driveWithChild(b);
    const bearer = await operatorBearer(b.port);

    const published = await publishDrive(
      b.port,
      `http://localhost:${a.port}/d/${driveId}`,
      bearer,
    );

    const name = `remote-drive-${driveId}`;
    expect(published).toMatchObject({
      name,
      url: `http://localhost:${a.port}/graphql/r`,
    });
    // The drive and its document reach A under the ids B gave them.
    await vi.waitFor(async () => {
      expect(await exists(a, driveId)).toBe(true);
      expect(await exists(a, childId)).toBe(true);
    }, SYNCED);
    await vi.waitFor(async () => {
      expect(await remotesOf(b.port, bearer)).toEqual([
        expect.objectContaining({ name, state: "live" }),
      ]);
    }, SYNCED);

    // A later operation on A reaches B.
    await a.reactor.execute(childId, "main", [
      ReactorGroupV1.actions.setGroupName({ name: "renamed on A" }),
    ]);
    await vi.waitFor(
      async () => expect(await nameOf(b, childId)).toBe("renamed on A"),
      SYNCED,
    );

    // Only an operator administers remotes.
    const anonymous = await reactorGql(b.port, "{ remotes { name } }");
    expect(anonymous.errors?.[0]?.message).toContain("to list sync remotes");

    const removed = await reactorGql<{ removeRemoteDrive: boolean }>(
      b.port,
      "mutation ($name: String!) { removeRemoteDrive(name: $name) }",
      { name },
      bearer,
    );
    expect(removed).toEqual({ data: { removeRemoteDrive: true } });
    expect(await remotesOf(b.port, bearer)).toEqual([]);
  }, 120_000);

  it("keeps a remote the peer refuses, shown as refused", async () => {
    const a = (await boot("a", {})).handle;
    const b = (
      await boot("b", OPERATED, {
        syncJwtHandler: () => Promise.resolve("not-a-bearer"),
      })
    ).handle;
    const { driveId } = await driveWithChild(b);
    const bearer = await operatorBearer(b.port);

    const published = await publishDrive(
      b.port,
      `http://localhost:${a.port}/d/${driveId}`,
      bearer,
    );

    expect(published).toMatchObject({
      name: `remote-drive-${driveId}`,
      state: "refused",
    });
    expect(await remotesOf(b.port, bearer)).toEqual([
      expect.objectContaining({
        name: `remote-drive-${driveId}`,
        state: "refused",
      }),
    ]);
    expect(await exists(a, driveId)).toBe(false);
  }, 120_000);

  it("syncs as B's app key acting for the builder to a peer that grants the builder, anonymously before", async () => {
    let permissions: DocumentPermissionService | undefined;
    const a = (
      await boot(
        "a",
        {
          auth: {
            enabled: true,
            admins: [INSTALL_ADMIN],
            defaultProtection: true,
            documentPermissions: { enabled: true },
            credentialRefreshMs: 0,
          },
        },
        {
          pluginComposition: [
            permissionsPlugin((service) => (permissions = service)),
          ],
        },
      )
    ).handle;
    // B's project holds its founding key; B's data folder is its own.
    const project = join(root, "b-project");
    const appDid = mintAppKey(project);
    const { handle: b, logger: bLogger } = await boot("b", {
      ...OPERATED,
      sync: { session: "data-folder", projectDir: project },
    });
    const { driveId, childId } = await driveWithChild(b);
    const bearer = await operatorBearer(b.port);
    const url = `http://localhost:${a.port}/d/${driveId}`;
    const name = `remote-drive-${driveId}`;

    // A pre-grants the drive to the builder, as Vetra Labs does.
    expect(permissions).toBeDefined();
    await permissions!.initializeDocumentProtection(
      driveId,
      INSTALL_ADMIN,
      true,
    );
    await permissions!.grantPermission(
      driveId,
      BUILDER.address,
      "WRITE",
      INSTALL_ADMIN,
    );

    // Nobody approved the app key yet: the sync goes anonymous, A refuses it.
    expect(await publishDrive(b.port, url, bearer)).toMatchObject({
      name,
      state: "refused",
    });
    expect(await exists(a, driveId)).toBe(false);
    expect(
      messages(bLogger).filter((message) =>
        message.includes("waits for a person to approve the app key"),
      ),
    ).toHaveLength(1);

    // The builder approves the app key; A holds the credential's record.
    const credential = await approvedAppKey(join(root, "b"), appDid);
    writeCredentialRecord({
      dataDir: join(root, "a"),
      credential,
      source: "cli",
      writtenBy: "test",
    });

    // Publishing again retries the kept remote, now as the app key for the builder.
    await publishDrive(b.port, url, bearer);
    await vi.waitFor(async () => {
      expect(await exists(a, driveId)).toBe(true);
      expect(await exists(a, childId)).toBe(true);
    }, SYNCED);
    await vi.waitFor(async () => {
      expect(await remotesOf(b.port, bearer)).toEqual([
        expect.objectContaining({ name, state: "live", deadLetters: 0 }),
      ]);
    }, SYNCED);
    // The document the push created is the builder's at A: the push came as
    // that person, and B's own key never acted as one.
    expect((await permissions!.getDocumentOwner(childId))?.toLowerCase()).toBe(
      BUILDER.address.toLowerCase(),
    );
    expect(b.renown?.user).toBeUndefined();

    // An operator reads the remote's dead letters through inspection, on its
    // own mount and on the supergraph.
    for (const path of ["/graphql/inspection", "/graphql"]) {
      const result = await gqlAt<{
        inspection: {
          remotes: {
            remoteName: string;
            mailboxDepths: { deadLetter: number };
          }[];
          deadLetters: {
            remoteName: string;
            results: unknown[];
            nextCursor: string | null;
          };
        };
      }>(b.port, path, DEAD_LETTERS_QUERY, { name }, bearer);
      expect(result.errors, path).toBeUndefined();
      expect(result.data?.inspection, path).toEqual({
        remotes: [{ remoteName: name, mailboxDepths: { deadLetter: 0 } }],
        deadLetters: { remoteName: name, results: [], nextCursor: null },
      });
    }
    const anonymous = await gqlAt(
      b.port,
      "/graphql/inspection",
      DEAD_LETTERS_QUERY,
      {
        name,
      },
    );
    expect(anonymous.errors?.length).toBeGreaterThan(0);
  }, 180_000);

  it("--remote-drive moves data, and a restart neither duplicates the remote nor stops it", async () => {
    const a = (await boot("a", {})).handle;
    const { driveId, childId } = await driveWithChild(a);
    const persistent: SwitchboardConfigInput = {
      ...OPERATED,
      remoteDrives: [`http://localhost:${a.port}/d/${driveId}`],
      storage: {
        userDataDir: join(root, "b"),
        reactor: { url: join(root, "b", "reactor-storage") },
        readModel: { url: join(root, "b", "read-model") },
        pglite: { workers: false },
      },
    };

    const first = (await boot("b", persistent)).handle;
    await vi.waitFor(async () => {
      expect(await exists(first, driveId)).toBe(true);
      expect(await exists(first, childId)).toBe(true);
    }, SYNCED);
    await stop(first);

    const b = (await boot("b", persistent)).handle;
    const bearer = await operatorBearer(b.port);
    expect(
      (await remotesOf(b.port, bearer)).map((remote) => remote.name),
    ).toEqual([`remote-drive-${driveId}`]);
    await a.reactor.execute(childId, "main", [
      ReactorGroupV1.actions.setGroupName({ name: "after the restart" }),
    ]);
    await vi.waitFor(
      async () => expect(await nameOf(b, childId)).toBe("after the restart"),
      SYNCED,
    );
  }, 180_000);

  it("drops the remotes earlier boots added for --remote-drive before any is dialled", async () => {
    const a = (await boot("a", {})).handle;
    const { driveId, childId } = await driveWithChild(a);
    // A host an earlier boot was pointed at and this one no longer is.
    const dropped = await countingHost();
    try {
      const reactorDir = join(root, "b", "reactor-storage");
      const legacy = [
        legacyRemote(driveId, `http://localhost:${a.port}/graphql/r`),
        legacyRemote(driveId, `http://localhost:${a.port}/graphql/r`),
        legacyRemote(
          "not-passed",
          `http://localhost:${dropped.port}/graphql/r`,
        ),
        legacyRemote(
          "not-passed",
          `http://localhost:${dropped.port}/graphql/r`,
        ),
      ];
      const seeded = await openStore(reactorDir);
      for (const record of legacy) {
        await seeded.remotes.upsert(record);
        await seeded.cursors.upsert({
          remoteName: record.name,
          cursorType: "inbox",
          cursorOrdinal: 0,
        });
      }
      await seeded.close();

      const { handle: b, logger } = await boot("b", {
        ...OPERATED,
        remoteDrives: [`http://localhost:${a.port}/d/${driveId}`],
        storage: {
          userDataDir: join(root, "b"),
          reactor: { url: reactorDir },
          readModel: { url: join(root, "b", "read-model") },
          pglite: { workers: false },
        },
      });

      // Sync's startup would have dialled them during the boot.
      expect(dropped.hits()).toBe(0);
      expect(
        messages(logger).filter((message) =>
          message.startsWith("Removed remote @name"),
        ),
      ).toHaveLength(legacy.length);
      const bearer = await operatorBearer(b.port);
      expect(
        (await remotesOf(b.port, bearer)).map((remote) => remote.name),
      ).toEqual([`remote-drive-${driveId}`]);
      await vi.waitFor(
        async () => expect(await exists(b, childId)).toBe(true),
        SYNCED,
      );
      expect(dropped.hits()).toBe(0);

      await stop(b);
      const reopened = await openStore(reactorDir);
      try {
        expect(
          (await reopened.remotes.list()).map((remote) => remote.name),
        ).toEqual([`remote-drive-${driveId}`]);
        for (const record of legacy) {
          expect(await reopened.cursors.list(record.name)).toEqual([]);
        }
      } finally {
        await reopened.close();
      }
    } finally {
      await dropped.close();
    }
  }, 180_000);

  it("runs each on its own config, not on the process env", async () => {
    const a = await boot("a", {
      protocol: {
        featureFlags: { documentDecisions: true },
        createSignaturePolicy: "legacy",
      },
      auth: { resolveIdentity: true },
      inspection: { callsPerMinute: 1 },
    });
    const b = await boot("b", {
      protocol: { featureFlags: { documentDecisions: false } },
      inspection: { callsPerMinute: 3 },
    });

    expect(a.handle.port).toBeGreaterThan(0);
    expect(b.handle.port).toBeGreaterThan(0);
    expect(a.handle.port).not.toBe(b.handle.port);

    const flagsOn = "Reactor feature flags enabled: documentDecisions";
    expect(messages(a.logger)).toContain(flagsOn);
    expect(messages(b.logger)).not.toContain(flagsOn);

    // Both read bearers; AUTH_ENABLED in process.env enables neither.
    expect(authSetup(a.logger)).toEqual([false, true]);
    expect(authSetup(b.logger)).toEqual([false, true]);

    const onA = await a.handle.reactor.createEmpty("powerhouse/reactor-group");
    const onB = await b.handle.reactor.createEmpty("powerhouse/reactor-group");
    expect(signaturePolicyOf(onA.header)).toBe("legacy");
    expect(signaturePolicyOf(onB.header)).toBe("v2-required");
    const exists = (handle: SwitchboardReactor, id: string) =>
      handle.reactor.get(id).then(
        () => true,
        () => false,
      );
    expect(await exists(a.handle, onA.header.id)).toBe(true);
    expect(await exists(b.handle, onA.header.id)).toBe(false);
    expect(await exists(a.handle, onB.header.id)).toBe(false);

    expect(a.handle.inspectionEnabled).toBe(true);
    expect(b.handle.inspectionEnabled).toBe(true);
    expect(await throttled(a.handle.port)).toBe(false);
    expect(await throttled(a.handle.port)).toBe(true);
    for (let call = 0; call < 3; call++) {
      expect(await throttled(b.handle.port)).toBe(false);
    }
    expect(await throttled(b.handle.port)).toBe(true);
  }, 120_000);
});
