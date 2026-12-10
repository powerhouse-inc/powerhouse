import type { PHDocument } from "@powerhousedao/shared/document-model";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { documentModelDocumentModelModule, type ILogger } from "document-model";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { SwitchboardConfigInput } from "../src/config/schema.js";
import { startSwitchboard, type SwitchboardReactor } from "../src/server.mjs";
import { RemoteDriveError } from "../src/sync-remote-drive.mjs";

type Calls = ReturnType<typeof vi.fn>;

function stubLogger(): ILogger & { error: Calls } {
  const logger = {
    verbose: vi.fn(),
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    child: vi.fn(),
  };
  logger.child.mockReturnValue(logger);
  return logger as unknown as ILogger & { error: Calls };
}

/** A port nothing listens on: bound, read, and released. */
async function closedPort(): Promise<number> {
  const server = createServer();
  await new Promise<void>((resolve) => server.listen(0, resolve));
  const address = server.address();
  const port = typeof address === "object" && address ? address.port : 0;
  await new Promise<void>((resolve) => server.close(() => resolve()));
  return port;
}

const WAIT = { timeout: 30_000, interval: 250 };

describe("a switchboard syncs a drive with another one", () => {
  let root: string;
  const started: SwitchboardReactor[] = [];

  beforeEach(async () => {
    root = await mkdtemp(join(tmpdir(), "switchboard-sync-"));
  });

  afterEach(async () => {
    for (const handle of started.splice(0)) await handle.shutdown();
    await rm(root, { recursive: true, force: true });
  });

  async function boot(name: string, config: SwitchboardConfigInput = {}) {
    const logger = stubLogger();
    const handle = await startSwitchboard(
      {
        server: { port: 0 },
        storage: { inMemory: false, userDataDir: join(root, name) },
        features: { workflows: false, mcp: false },
        packages: { disableLocal: true },
        identity: { keypairPath: join(root, name, "identity.json") },
        ...config,
      },
      { logger, signalHandlers: false, fatalErrorShutdown: false },
    );
    started.push(handle);
    return { handle, logger };
  }

  async function stop(handle: SwitchboardReactor) {
    started.splice(started.indexOf(handle), 1);
    await handle.shutdown();
  }

  /** A drive holding one document; returns both ids. */
  async function driveWithDocument(
    handle: SwitchboardReactor,
    input: { name: string; slug?: string },
  ) {
    const drive = await handle.reactor.drives.create({
      global: { name: input.name },
      ...(input.slug ? { slug: input.slug } : {}),
    });
    const document = documentModelDocumentModelModule.utils.createDocument();
    document.header.name = `${input.name} document`;
    const added = await handle.reactor.drives.addFile(
      drive.header.id,
      document as unknown as PHDocument,
    );
    return { driveId: drive.header.id, documentId: added.header.id };
  }

  const holds = (handle: SwitchboardReactor, id: string) =>
    handle.reactor.get(id).then(
      () => true,
      () => false,
    );

  const driveUrl = (handle: SwitchboardReactor, id: string) =>
    `http://localhost:${handle.port}/d/${id}`;

  it("pulls a drive it does not hold", async () => {
    const a = await boot("a");
    const { driveId, documentId } = await driveWithDocument(a.handle, {
      name: "Pulled",
    });

    const b = await boot("b", { remoteDrives: [driveUrl(a.handle, driveId)] });

    await vi.waitFor(async () => {
      expect(await holds(b.handle, driveId)).toBe(true);
      expect(await holds(b.handle, documentId)).toBe(true);
    }, WAIT);
  }, 120_000);

  it("pushes a drive the remote does not hold", async () => {
    const a = await boot("a");
    const b = await boot("b");
    const { driveId, documentId } = await driveWithDocument(b.handle, {
      name: "Pushed",
    });

    const synced = await b.handle.syncRemoteDrive(driveUrl(a.handle, driveId));

    expect(synced).toEqual({
      driveId,
      direction: "push",
      remoteName: `remote-drive-${driveId}`,
    });
    await vi.waitFor(async () => {
      expect(await holds(a.handle, driveId)).toBe(true);
      expect(await holds(a.handle, documentId)).toBe(true);
    }, WAIT);
  }, 120_000);

  it("syncs both ways when both hold the drive", async () => {
    const a = await boot("a");
    const { driveId } = await driveWithDocument(a.handle, { name: "Shared" });
    const b = await boot("b", { remoteDrives: [driveUrl(a.handle, driveId)] });
    await vi.waitFor(async () => {
      expect(await holds(b.handle, driveId)).toBe(true);
    }, WAIT);

    const again = await b.handle.syncRemoteDrive(driveUrl(a.handle, driveId));
    expect(again.direction).toBe("both");

    const onA = await a.handle.reactor.drives.addFolder(driveId, "From A");
    const onB = await b.handle.reactor.drives.addFolder(driveId, "From B");
    const folderIds = async (handle: SwitchboardReactor) =>
      (await handle.reactor.read.drives.listNodes(driveId)).results.map(
        (node) => node.id,
      );
    await vi.waitFor(async () => {
      expect(await folderIds(b.handle)).toContain(onA.id);
      expect(await folderIds(a.handle)).toContain(onB.id);
    }, WAIT);
  }, 120_000);

  it("keeps one remote across restarts", async () => {
    const a = await boot("a");
    const { driveId } = await driveWithDocument(a.handle, { name: "Kept" });
    const url = driveUrl(a.handle, driveId);
    const first = await boot("b", { remoteDrives: [url] });
    await vi.waitFor(async () => {
      expect(await holds(first.handle, driveId)).toBe(true);
    }, WAIT);
    await stop(first.handle);

    const second = await boot("b", { remoteDrives: [url] });

    const remotes = second.handle.syncRemotes();
    expect(remotes.map((remote) => remote.name)).toEqual([
      `remote-drive-${driveId}`,
    ]);
  }, 120_000);

  it("refuses a push to a slug", async () => {
    const a = await boot("a");
    const b = await boot("b");
    await driveWithDocument(b.handle, { name: "Home", slug: "home" });

    const attempt = b.handle.syncRemoteDrive(driveUrl(a.handle, "home"));

    await expect(attempt).rejects.toBeInstanceOf(RemoteDriveError);
    await expect(attempt).rejects.toThrow('"home"');
    expect(b.handle.syncRemotes()).toEqual([]);
  }, 120_000);

  it("starts when the remote cannot be reached", async () => {
    const port = await closedPort();
    const url = `http://localhost:${port}/d/unreachable-drive`;

    const b = await boot("b", { remoteDrives: [url] });

    expect(b.handle.port).toBeGreaterThan(0);
    const logged = b.logger.error.mock.calls.map((call) => call.join(" "));
    expect(logged.some((line) => line.includes(url))).toBe(true);
  }, 120_000);
});
