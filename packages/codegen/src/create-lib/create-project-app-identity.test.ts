import type * as AppIdentity from "@powerhousedao/shared/clis/app-identity";
import { sourceConfigSchema } from "@powerhousedao/shared/clis";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  existsSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createProject } from "./create-project.js";

const refuse = vi.hoisted(() => ({ on: false }));

vi.mock("@powerhousedao/shared/clis/app-identity", async (importOriginal) => {
  const real = await importOriginal<typeof AppIdentity>();
  return {
    ...real,
    // As on exFAT, or without icacls: the file cannot be made the user's alone.
    ensureAppKey: (
      dir: string,
      create?: Parameters<typeof real.ensureAppKey>[1],
    ) => {
      if (refuse.on) throw new real.NotOwnerOnlyError(real.appKeyPath(dir));
      return real.ensureAppKey(dir, create);
    },
  };
});

// No formatter is installed in a test project.
vi.mock("utils", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  runOxfmt: () => Promise.resolve(),
}));

const originalCwd = process.cwd();
const originalEnv = { ...process.env };
let root: string;

function readConfig(dir: string) {
  return JSON.parse(
    readFileSync(join(dir, "powerhouse.config.json"), "utf8"),
  ) as { app?: { did?: string }; [key: string]: unknown };
}

function readKey(dir: string) {
  return JSON.parse(readFileSync(join(dir, ".ph", "app.key.json"), "utf8")) as {
    did: string;
    keyPair: { publicKey: object; privateKey: object };
  };
}

function writeCloneSource(dir: string) {
  mkdirSync(join(dir, ".ph"), { recursive: true });
  writeFileSync(
    join(dir, "package.json"),
    JSON.stringify({ name: "template", type: "module" }, null, 2),
  );
  writeFileSync(
    join(dir, "powerhouse.config.json"),
    JSON.stringify({ app: { did: "did:key:zSource" } }),
  );
  writeFileSync(join(dir, "pnpm-lock.yaml"), "lockfileVersion: '9.0'\n");
  writeFileSync(join(dir, ".gitignore"), "node_modules\n");
  writeFileSync(
    join(dir, ".ph", "app.key.json"),
    JSON.stringify({ did: "did:key:zSource", keyPair: {} }),
  );
  writeFileSync(join(dir, ".ph", "other-store"), "x");
}

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), "ph-app-identity-"));
  refuse.on = false;
  process.chdir(root);
});

afterEach(() => {
  process.chdir(originalCwd);
  for (const key of Object.keys(process.env)) {
    if (!(key in originalEnv)) delete process.env[key];
  }
  Object.assign(process.env, originalEnv);
  rmSync(root, { recursive: true, force: true, maxRetries: 10 });
});

describe("ph init mints the app identity", { timeout: 60_000 }, () => {
  it("writes app.did and an owner-only .ph/app.key.json that name each other", async () => {
    await createProject({
      name: "fresh",
      packageManager: "pnpm",
      skipInstall: true,
      skipGitInit: true,
    });
    const dir = join(root, "fresh");
    const config = readConfig(dir);
    const key = readKey(dir);
    expect(config.app?.did).toMatch(/^did:key:z/);
    expect(key.did).toBe(config.app?.did);
    expect(Object.keys(config).indexOf("app")).toBeLessThan(
      Object.keys(config).indexOf("connect"),
    );
    if (process.platform !== "win32") {
      expect(statSync(join(dir, ".ph", "app.key.json")).mode & 0o777).toBe(
        0o600,
      );
    }
    expect(readFileSync(join(dir, ".gitignore"), "utf8")).toMatch(/^\.ph$/m);
    // The schema takes the key it was written under.
    const props = sourceConfigSchema.properties as unknown as Record<
      string,
      { properties?: Record<string, unknown> }
    >;
    expect(Object.keys(props.app.properties ?? {})).toEqual(["did"]);
  });

  it("continues without an identity where the key cannot be kept owner-only", async () => {
    refuse.on = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await createProject({
      name: "fresh",
      packageManager: "pnpm",
      skipInstall: true,
      skipGitInit: true,
    });
    const dir = join(root, "fresh");
    expect(readConfig(dir).app).toBeUndefined();
    expect(existsSync(join(dir, ".ph", "app.key.json"))).toBe(false);
    const said = warn.mock.calls.flat().join("\n");
    expect(said).toContain("ph identity app");
    warn.mockRestore();
  });
});

describe("ph init --clone mints its own", { timeout: 60_000 }, () => {
  it("makes a different DID and leaves the source's .ph behind", async () => {
    writeCloneSource(join(root, "template"));
    await createProject({
      name: "fresh",
      packageManager: "pnpm",
      clone: "template",
      skipInstall: true,
      skipGitInit: true,
    });
    const dir = join(root, "fresh");
    const config = readConfig(dir);
    expect(config.app?.did).toMatch(/^did:key:z/);
    expect(config.app?.did).not.toBe("did:key:zSource");
    expect(readKey(dir).did).toBe(config.app?.did);
    expect(existsSync(join(dir, ".ph", "other-store"))).toBe(false);
    // The source's .gitignore knew no .ph: the clone's does.
    expect(readFileSync(join(dir, ".gitignore"), "utf8")).toMatch(/^\.ph$/m);
  });

  it("drops the source's app.did when no key can be made", async () => {
    refuse.on = true;
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    writeCloneSource(join(root, "template"));
    await createProject({
      name: "fresh",
      packageManager: "pnpm",
      clone: "template",
      skipInstall: true,
      skipGitInit: true,
    });
    expect(readConfig(join(root, "fresh")).app).toBeUndefined();
    warn.mockRestore();
  });
});
