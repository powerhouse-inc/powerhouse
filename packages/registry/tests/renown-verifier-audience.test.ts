import { testCaller, type TestCaller } from "@renown/sdk/testing";
import { mkdtempSync, rmSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createRenownVerifier } from "../src/auth/renown-verifier.js";

// The registry's door with the real SDK (F3g): a bearer must name the
// registry. A 6.4 client's bearer that names no host, the one a client mints
// for a host that answers as a pre-F3g one, is refused before the credential
// is looked up; one that names the registry, and a 6.3 client's (no marker,
// no aud), go on to the lookup. A stub switchboard answers it: no real Renown.

const REGISTRY = "https://registry.f3g.test";

let dataDir: string;
let caller: TestCaller;
let switchboard: { server: Server; url: string };
let lookups = 0;

beforeAll(async () => {
  dataDir = mkdtempSync(join(tmpdir(), "registry-audience-"));
  caller = await testCaller({ dataDir });
  const server = createServer((req, res) => {
    lookups++;
    req.resume();
    req.on("end", () => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ data: { renownCredentials: [] } }));
    });
  });
  await new Promise<void>((resolve) =>
    server.listen(0, "127.0.0.1", () => resolve()),
  );
  const { port } = server.address() as { port: number };
  switchboard = { server, url: `http://127.0.0.1:${port}/graphql` };
});

afterAll(async () => {
  await new Promise<void>((resolve) =>
    switchboard.server.close(() => resolve()),
  );
  rmSync(dataDir, { recursive: true, force: true });
  rmSync(caller.home, { recursive: true, force: true });
});

beforeEach(() => {
  lookups = 0;
});

const verify = () =>
  createRenownVerifier({
    publicUrl: REGISTRY,
    switchboardUrl: switchboard.url,
    cacheTtlMs: 0,
  });

describe("the registry's door", () => {
  it("refuses a 6.4 bearer that names no host, before any lookup", async () => {
    const token = await caller.bearer({ aud: false, expiresIn: 3600 });
    expect(await verify()(token)).toBeUndefined();
    expect(lookups).toBe(0);
  });

  it("looks up the credential of a bearer that names the registry, by URL or authority", async () => {
    await verify()(await caller.bearer({ aud: REGISTRY }));
    expect(lookups).toBeGreaterThan(0);
    lookups = 0;
    await verify()(await caller.bearer({ aud: "registry.f3g.test" }));
    expect(lookups).toBeGreaterThan(0);
  });

  it("looks up a 6.3 client's bearer (no marker, no aud) as before", async () => {
    await verify()(await caller.legacyBearer());
    expect(lookups).toBeGreaterThan(0);
  });

  it("refuses a bearer for another host", async () => {
    expect(
      await verify()(await caller.bearer({ aud: "https://h.example" })),
    ).toBeUndefined();
    expect(lookups).toBe(0);
  });
});
