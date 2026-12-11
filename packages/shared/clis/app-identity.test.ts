import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import {
  appKeyPath,
  ensureAppIdentity,
  ensureAppKey,
  newAppKey,
  NotOwnerOnlyError,
  readAppKeyFile,
  readConfigAppDid,
} from "./app-identity.js";
import { fileAccessList } from "./owner-only.js";
import { didOfP256Jwk } from "./sessions.js";

let dir: string;
beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ph-app-identity-"));
  fs.writeFileSync(
    path.join(dir, "powerhouse.config.json"),
    `${JSON.stringify({ logLevel: "info", packages: [] }, null, 2)}\n`,
  );
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

function expectOwnerOnly(file: string) {
  if (process.platform === "win32") {
    expect(fileAccessList(file)).toHaveLength(1);
  } else {
    expect(fs.statSync(file).mode & 0o777).toBe(0o600);
  }
}

describe("the founding key", () => {
  it("derives its DID as logins do, from the public key", () => {
    const key = newAppKey();
    expect(key.did).toMatch(/^did:key:z/);
    expect(key.did).toBe(didOfP256Jwk(key.keyPair.publicKey));
    expect(newAppKey().did).not.toBe(key.did);
  });

  it("is written owner-only under the project's .ph, in the NodeKeyStorage shape", () => {
    const { did, created } = ensureAppKey(dir);
    const file = appKeyPath(dir);
    expect(created).toBe(true);
    expect(file).toBe(path.join(dir, ".ph", "app.key.json"));
    expectOwnerOnly(file);
    const raw = JSON.parse(fs.readFileSync(file, "utf8")) as {
      did: string;
      keyPair: { publicKey: unknown; privateKey: { d?: string } };
    };
    expect(raw.did).toBe(did);
    expect(raw.keyPair.privateKey.d).toBeTruthy();
    expect(readAppKeyFile(file)?.did).toBe(did);
  });

  it("is never replaced", () => {
    const first = ensureAppKey(dir);
    expect(ensureAppKey(dir)).toEqual({ did: first.did, created: false });
  });

  it("refuses to write where the file cannot be made owner-only", () => {
    expect(() =>
      ensureAppKey(dir, (file) => {
        throw new NotOwnerOnlyError(file);
      }),
    ).toThrow(NotOwnerOnlyError);
    expect(fs.existsSync(appKeyPath(dir))).toBe(false);
  });
});

describe("ensureAppIdentity", () => {
  const config = () => path.join(dir, "powerhouse.config.json");

  it("mints both when there is neither", () => {
    const result = ensureAppIdentity(dir);
    expect(result.state).toBe("minted");
    expect(readConfigAppDid(dir)).toBe(result.did);
    expect(readAppKeyFile(appKeyPath(dir))?.did).toBe(result.did);
    // The rest of the config is kept.
    expect(JSON.parse(fs.readFileSync(config(), "utf8"))).toMatchObject({
      logLevel: "info",
      packages: [],
    });
  });

  it("changes nothing when both are held and match", () => {
    const first = ensureAppIdentity(dir);
    const text = fs.readFileSync(config(), "utf8");
    const again = ensureAppIdentity(dir);
    expect(again).toMatchObject({ state: "unchanged", did: first.did });
    expect(fs.readFileSync(config(), "utf8")).toBe(text);
  });

  it("mints nothing when app.did has no key (a fresh clone)", () => {
    fs.writeFileSync(
      config(),
      JSON.stringify({ app: { did: "did:key:zElsewhere" } }),
    );
    expect(ensureAppIdentity(dir)).toMatchObject({
      state: "no-key",
      did: "did:key:zElsewhere",
    });
    expect(fs.existsSync(path.join(dir, ".ph"))).toBe(false);
  });

  it("writes the DID into the config when a key has none", () => {
    const { did } = ensureAppKey(dir);
    expect(ensureAppIdentity(dir)).toMatchObject({
      state: "config-written",
      did,
    });
    expect(readConfigAppDid(dir)).toBe(did);
  });

  it("refuses when the key and the config differ", () => {
    const { did } = ensureAppKey(dir);
    fs.writeFileSync(
      config(),
      JSON.stringify({ app: { did: "did:key:zOther" } }),
    );
    expect(ensureAppIdentity(dir)).toMatchObject({
      state: "mismatch",
      keyDid: did,
      configDid: "did:key:zOther",
    });
    expect(readConfigAppDid(dir)).toBe("did:key:zOther");
  });
});
