// The monorepo releases to npmjs.com only; this registry mirrors it. The
// publish policy must never stand between a mirrored release and its install.
import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createMemoryAuthStore } from "../src/auth/auth-store.js";
import { runRegistry } from "../src/run.js";
import { packTarball } from "./pack.js";

const PORT = 8193;
const URL_ = `http://localhost:${PORT}`;
const OWNER = `did:pkh:eip155:1:0x${"9".repeat(40)}`;
const NAMES = ["@powerhousedao/mirrored", "@powerhousedao/also-owned-here"];
const run = promisify(execFile);

describe.each(["report", "enforce"])("npm releases in %s mode", (mode) => {
  let dir: string;
  let npm: http.Server;
  const tarballs = new Map<string, Buffer>();
  let licenceServiceAsked = 0;
  let server: Awaited<ReturnType<typeof runRegistry>>;
  const store = createMemoryAuthStore();
  // Moves on during the test, as a new monorepo release does
  let version = "1.0.0";

  beforeAll(async () => {
    dir = await mkdtemp(path.join(tmpdir(), "publish-policy-"));
    npm = http.createServer((req, res) => {
      const url = decodeURIComponent(req.url ?? "");
      if (url.startsWith("/licence")) {
        licenceServiceAsked++;
        res.writeHead(503).end();
        return;
      }
      const name = NAMES.find((n) => url.startsWith(`/${n}`));
      if (!name) {
        res.writeHead(404).end();
        return;
      }
      const at = /-(\d+\.\d+\.\d+)\.tgz$/.exec(url)?.[1];
      // Packed once: a tarball holds the time, and its checksum is announced first
      const tarball = (v: string) => {
        const key = `${name}@${v}`;
        const packed =
          tarballs.get(key) ??
          packTarball(
            { name, version: v },
            { "index.js": `module.exports="${v}"` },
          );
        tarballs.set(key, packed);
        return packed;
      };
      if (at) {
        res.writeHead(200).end(tarball(at));
        return;
      }
      const base = `http://localhost:${(npm.address() as AddressInfo).port}`;
      const versions = Object.fromEntries(
        [...new Set(["1.0.0", version])].map((v) => [
          v,
          {
            name,
            version: v,
            dist: {
              tarball: `${base}/${name}/-/${name.split("/")[1]}-${v}.tgz`,
              shasum: createHash("sha1").update(tarball(v)).digest("hex"),
            },
          },
        ]),
      );
      res
        .writeHead(200, { "content-type": "application/json" })
        .end(
          JSON.stringify({ name, versions, "dist-tags": { latest: version } }),
        );
    });
    await new Promise<void>((resolve) => npm.listen(0, resolve));
    const upstream = `http://localhost:${(npm.address() as AddressInfo).port}`;
    await store.claimOwner(NAMES[1], OWNER);
    server = await runRegistry({
      port: PORT,
      storageDir: path.join(dir, "storage"),
      cdnCacheDir: path.join(dir, "cdn"),
      uplink: upstream,
      uplinkMaxage: "0s",
      s3ForcePathStyle: true,
      webEnabled: false,
      pluginsDir: path.join(import.meta.dirname, "../dist/plugins"),
      authStore: store,
      authRenown: true,
      publicUrl: URL_,
      publishPolicy: mode,
      licenceCheckUrl: `${upstream}/licence`,
      licenceCheckToken: "t",
      reservedScopes: "@powerhousedao",
    });
    if (!server.listening) {
      await new Promise((resolve) => server.once("listening", resolve));
    }
  }, 30_000);

  afterAll(async () => {
    server.close();
    npm.close();
    await rm(dir, { recursive: true, force: true });
  });

  const install = async (name: string) => {
    const project = await mkdtemp(path.join(dir, "project-"));
    await writeFile(path.join(project, "package.json"), "{}");
    await run(
      "npm",
      [
        "install",
        `${name}@latest`,
        "--registry",
        URL_,
        "--ignore-scripts",
        "--no-audit",
        "--no-fund",
        "--cache",
        path.join(project, ".npm"),
      ],
      {
        cwd: project,
        timeout: 25_000,
        // npm is a .cmd file there, which only a shell starts
        shell: process.platform === "win32",
      },
    );
    const file = path.join(project, "node_modules", name, "package.json");
    return (JSON.parse(await readFile(file, "utf8")) as { version: string })
      .version;
  };

  it.each(NAMES)(
    "installs %s, and its next release",
    async (name) => {
      version = "1.0.0";
      expect(await install(name)).toBe("1.0.0");
      version = "1.1.0";
      expect(await install(name)).toBe("1.1.0");
      expect(licenceServiceAsked).toBe(0);
    },
    60_000,
  );

  it.each(["GET", "POST", "DELETE"])(
    "lets nobody %s webhooks over HTTP",
    async (method) => {
      const res = await fetch(`${URL_}/-/webhooks`, {
        method,
        headers: { "content-type": "application/json" },
        ...(method === "GET"
          ? {}
          : { body: JSON.stringify({ endpoint: "http://localhost:1/x" }) }),
      });
      expect(res.status).toBe(403);
    },
  );

  it("takes no publish without a sign-in", async () => {
    const res = await fetch(`${URL_}/${encodeURIComponent(NAMES[0])}`, {
      method: "PUT",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ name: NAMES[0], versions: {}, _attachments: {} }),
    });
    expect([401, 403]).toContain(res.status);
  });
});
