import {
  BEARER_AUDIENCE_CLAIM,
  bearerAudiences,
  NodeKeyStorage,
  NodeStorage,
  RenownCryptoBuilder,
} from "@renown/sdk/node";
import type { ILogger } from "document-model";
import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type IncomingHttpHeaders } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { initSyncRenown, syncJwtHandler } from "../src/renown.js";
import { startSwitchboard, type SwitchboardReactor } from "../src/server.mjs";

const ADDRESS = "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed";
const REMOTE = "http://Labs.Example:4001/graphql/r";

let root: string;

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), "switchboard-sync-identity-"));
});
afterEach(async () => {
  bearerAudiences.clear();
  await rm(root, { recursive: true, force: true });
});

/** A login as `ph login` leaves it: a session key and a Renown user. */
async function writeLogin() {
  const keypairPath = join(root, "login", ".keypair.json");
  const storagePath = join(root, "login", ".renown.json");
  await new RenownCryptoBuilder()
    .withKeyPairStorage(new NodeKeyStorage(keypairPath))
    .build();
  new NodeStorage(storagePath).set("user", {
    address: ADDRESS,
    chainId: 1,
    networkId: "eip155",
    did: `did:pkh:eip155:1:${ADDRESS.toLowerCase()}`,
    credential: {
      id: "urn:uuid:login-1",
      expirationDate: new Date(Date.now() + 86_400_000).toISOString(),
    },
  });
  return { keypairPath, storagePath };
}

/** A bearer's claims, read without verifying it. */
function claimsOf(bearer: string): Record<string, unknown> & {
  vc?: { credentialSubject?: { address?: string } };
} {
  return JSON.parse(
    Buffer.from(bearer.split(".")[1]!, "base64url").toString("utf8"),
  ) as Record<string, unknown>;
}

describe("the sync identity's bearers", () => {
  it("mints bearers naming the remote", async () => {
    const renown = await initSyncRenown(await writeLogin());
    const { jwtHandler } = syncJwtHandler(renown);

    const claims = claimsOf((await jwtHandler(REMOTE))!);

    expect(claims.aud).toBe("labs.example:4001");
    expect(claims[BEARER_AUDIENCE_CLAIM]).toBe(1);
    expect(claims.vc?.credentialSubject?.address).toBe(ADDRESS);
  });

  it("retries once without aud when a pre-F3g host refuses it", async () => {
    const renown = await initSyncRenown(await writeLogin());
    const { jwtHandler, onRefused } = syncJwtHandler(renown);

    // A pre-F3g host answers a bearer that names it with a bare 401.
    onRefused(REMOTE, { status: 401 });
    const claims = claimsOf((await jwtHandler(REMOTE))!);

    expect(claims.aud).toBeUndefined();
    expect(claims[BEARER_AUDIENCE_CLAIM]).toBe(1);
  });

  it("keeps naming the remote after audience-mismatch", async () => {
    const renown = await initSyncRenown(await writeLogin());
    const { jwtHandler, onRefused } = syncJwtHandler(renown);

    onRefused(REMOTE, { status: 401, reason: "audience-mismatch" });

    expect(claimsOf((await jwtHandler(REMOTE))!).aud).toBe("labs.example:4001");
  });

  it("logs a refused bearer, and says whether the next request names the host", async () => {
    const renown = await initSyncRenown(await writeLogin());
    const log = { warn: vi.fn() } as unknown as ILogger & {
      warn: ReturnType<typeof vi.fn>;
    };
    const { onRefused } = syncJwtHandler(renown, log);

    expect(
      onRefused(REMOTE, { status: 401, reason: "audience-mismatch" }),
    ).toBe(false);
    expect(onRefused(REMOTE, { status: 401 })).toBe(true);

    const logged = log.warn.mock.calls.map((call) => call.join(" "));
    expect(logged[0]).toContain(REMOTE);
    expect(logged[0]).toContain("audience-mismatch");
    expect(logged[1]).toContain("the next one names no host");
  });

  it("logs an anonymous refusal as anonymous, and leaves the host's bearers as they were", () => {
    const log = { warn: vi.fn() } as unknown as ILogger & {
      warn: ReturnType<typeof vi.fn>;
    };
    const { onRefused } = syncJwtHandler(null, log);

    expect(onRefused(REMOTE, { status: 401 })).toBe(false);

    expect(bearerAudiences.audFor(REMOTE)).toBe("labs.example:4001");
    const logged = log.warn.mock.calls.map((call) => call.join(" "));
    expect(logged[0]).toContain("anonymous");
    expect(logged[0]).toContain("syncIdentity");
  });

  it("sends no bearer without a sync identity", async () => {
    const { jwtHandler } = syncJwtHandler(null);

    expect(await jwtHandler(REMOTE)).toBeUndefined();
  });

  it("sends no bearer, and makes no files, when the identity holds no login", async () => {
    const missing = {
      keypairPath: join(root, "nobody", ".keypair.json"),
      storagePath: join(root, "nobody", ".renown.json"),
    };

    const renown = await initSyncRenown(missing);

    expect(renown).toBeNull();
    const { existsSync } = await import("node:fs");
    expect(existsSync(missing.keypairPath)).toBe(false);
    expect(existsSync(missing.storagePath)).toBe(false);
  });
});

describe("a switchboard with a sync identity", () => {
  const started: SwitchboardReactor[] = [];
  afterEach(async () => {
    for (const handle of started.splice(0)) await handle.shutdown();
  });

  it("asks a remote for its drive with the identity's bearer", async () => {
    const seen: IncomingHttpHeaders[] = [];
    const remote = createServer((request, response) => {
      seen.push(request.headers);
      response.writeHead(404).end();
    });
    await new Promise<void>((resolve) => remote.listen(0, resolve));
    const address = remote.address();
    const port = typeof address === "object" && address ? address.port : 0;
    try {
      const logger = {
        verbose: vi.fn(),
        debug: vi.fn(),
        info: vi.fn(),
        warn: vi.fn(),
        error: vi.fn(),
        child: vi.fn(),
      };
      logger.child.mockReturnValue(logger);
      const handle = await startSwitchboard(
        {
          server: { port: 0 },
          storage: { inMemory: true, userDataDir: join(root, "b") },
          features: { workflows: false, mcp: false },
          packages: { disableLocal: true },
          identity: { keypairPath: join(root, "b", "identity.json") },
          syncIdentity: await writeLogin(),
          remoteDrives: [`http://127.0.0.1:${port}/d/some-drive`],
        },
        {
          logger: logger as unknown as ILogger,
          signalHandlers: false,
          fatalErrorShutdown: false,
        },
      );
      started.push(handle);

      // The start binds remote drives in the background.
      await vi.waitFor(() => expect(seen.length).toBeGreaterThan(0), {
        timeout: 30_000,
        interval: 100,
      });
      const bearer = seen[0]?.authorization?.replace(/^Bearer /, "");
      expect(bearer).toBeDefined();
      const claims = claimsOf(bearer!);
      expect(claims.aud).toBe(`127.0.0.1:${port}`);
      expect(claims.vc?.credentialSubject?.address).toBe(ADDRESS);
    } finally {
      await new Promise<void>((resolve) => remote.close(() => resolve()));
    }
  }, 120_000);
});
