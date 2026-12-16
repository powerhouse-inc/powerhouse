// `ph identity app` in each state a project can be in.
import {
  appKeyPath,
  ensureAppKey,
  NotOwnerOnlyError,
  readAppKeyFile,
  readConfigAppDid,
} from "@powerhousedao/shared/clis/app-identity";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { runIdentityApp } from "../src/services/identity.js";

let dir: string;
const configFile = () => path.join(dir, "powerhouse.config.json");

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "ph-identity-app-"));
  fs.writeFileSync(configFile(), `${JSON.stringify({ packages: [] })}\n`);
});
afterEach(() => fs.rmSync(dir, { recursive: true, force: true }));

function run(args: { json?: boolean } = {}, extra: { cwd?: string } = {}) {
  const out: string[] = [];
  const err: string[] = [];
  const code = runIdentityApp(args, {
    out: (l) => out.push(l),
    err: (l) => err.push(l),
    cwd: dir,
    ...extra,
  });
  return { code, out, err: err.join("\n") };
}

describe("ph identity app", () => {
  it("makes the key and app.did when there is neither, and prints the DID", () => {
    const { code, out } = run();
    expect(code).toBe(0);
    expect(out).toHaveLength(1);
    expect(out[0]).toMatch(/^did:key:z/);
    expect(readConfigAppDid(dir)).toBe(out[0]);
    expect(readAppKeyFile(appKeyPath(dir))?.did).toBe(out[0]);
  });

  it("prints the DID and changes nothing when both are held and match", () => {
    const first = run();
    const text = fs.readFileSync(configFile(), "utf8");
    const key = fs.readFileSync(appKeyPath(dir), "utf8");
    const again = run();
    expect(again.code).toBe(0);
    expect(again.out).toEqual(first.out);
    expect(again.err).toContain("nothing was changed");
    expect(fs.readFileSync(configFile(), "utf8")).toBe(text);
    expect(fs.readFileSync(appKeyPath(dir), "utf8")).toBe(key);
  });

  it("says the owner's computer holds the key when app.did has none, and makes none", () => {
    fs.writeFileSync(
      configFile(),
      JSON.stringify({ app: { did: "did:key:zOwner" } }),
    );
    const { code, out, err } = run();
    expect(code).toBe(0);
    expect(out).toEqual(["did:key:zOwner"]);
    expect(err).toContain(
      "This computer holds no key for did:key:zOwner; the owner's computer does.",
    );
    expect(fs.existsSync(path.join(dir, ".ph"))).toBe(false);
  });

  it("writes the DID into the config when a key has none", () => {
    const { did } = ensureAppKey(dir);
    const { code, out } = run();
    expect(code).toBe(0);
    expect(out).toEqual([did]);
    expect(readConfigAppDid(dir)).toBe(did);
  });

  it("refuses with both values when they differ", () => {
    const { did } = ensureAppKey(dir);
    fs.writeFileSync(
      configFile(),
      JSON.stringify({ app: { did: "did:key:zOther" } }),
    );
    const { code, out, err } = run();
    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err).toContain(did);
    expect(err).toContain("did:key:zOther");
    expect(readConfigAppDid(dir)).toBe("did:key:zOther");
  });

  it("fails, writing nothing, where the key cannot be made owner-only", () => {
    const err: string[] = [];
    const out: string[] = [];
    const code = runIdentityApp(
      {},
      {
        out: (l) => out.push(l),
        err: (l) => err.push(l),
        cwd: dir,
        createFile: (file) => {
          throw new NotOwnerOnlyError(file);
        },
      },
    );
    expect(code).toBe(1);
    expect(out).toEqual([]);
    expect(err.join("\n")).toContain(
      `Could not limit ${appKeyPath(dir)} to your user, so the key is not kept there: nothing was written.`,
    );
    expect(readConfigAppDid(dir)).toBeUndefined();
    expect(fs.existsSync(appKeyPath(dir))).toBe(false);
  });

  it("asks for a project when there is none", () => {
    const elsewhere = fs.mkdtempSync(path.join(os.tmpdir(), "ph-no-project-"));
    try {
      const { code, err } = run({}, { cwd: elsewhere });
      // Walks up: a temp folder under no project has none.
      expect(code).toBe(1);
      expect(err).toContain("No powerhouse.config.json");
    } finally {
      fs.rmSync(elsewhere, { recursive: true, force: true });
    }
  });
});
