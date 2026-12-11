import {
  setModelName,
  signaturePolicyOf,
} from "@powerhousedao/shared/document-model";
import { MemoryKeyStorage, RenownCryptoBuilder } from "@renown/sdk/node";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { ILogger } from "document-model";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SwitchboardConfigInput } from "../src/config/schema.js";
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
  "name collectionId url state lastSyncedAtUtcMs peerSeenAtUtcMs error";

type RemoteRow = {
  name: string;
  collectionId: string;
  url: string | null;
  state: string;
  lastSyncedAtUtcMs: string | null;
  peerSeenAtUtcMs: string | null;
  error: string | null;
};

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

/** A drive with one document-model document in it, on `handle`. */
async function driveWithChild(
  handle: SwitchboardReactor,
): Promise<{ driveId: string; childId: string }> {
  const drive = await handle.reactor.createEmpty("powerhouse/document-drive");
  const child = await handle.reactor.createEmpty("powerhouse/document-model", {
    parentIdentifier: drive.header.id,
  });
  return { driveId: drive.header.id, childId: child.header.id };
}

const SYNCED = { timeout: 30_000, interval: 250 };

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
      setModelName({ name: "renamed on A" }),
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
      setModelName({ name: "after the restart" }),
    ]);
    await vi.waitFor(
      async () => expect(await nameOf(b, childId)).toBe("after the restart"),
      SYNCED,
    );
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

    const onA = await a.handle.reactor.createEmpty("powerhouse/document-model");
    const onB = await b.handle.reactor.createEmpty("powerhouse/document-model");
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
