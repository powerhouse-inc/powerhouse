// Who administers an instance over HTTP: ADMINS, and whom its launcher named
// (`PH_OPERATOR`), the OS user's identities read as they change. No caller
// becomes an owner by signing in first.
import {
  addressOfKey,
  ensurePseudonym,
  loginPaths,
  loginPathsAt,
  parsePrivateKey,
} from "@powerhousedao/shared/clis/identity";
import { DEFAULT_RENOWN_URL } from "@powerhousedao/shared/constants";
import {
  ChannelScheme,
  EventBus,
  ReactorBuilder,
  ReactorClientBuilder,
} from "@powerhousedao/reactor";
import type { DocumentModelModule, ILogger } from "document-model";
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { initializeAndStartAPI } from "../src/server.js";
import {
  AuthorizationPolicy,
  createAuthorizationService,
} from "../src/services/authorization.service.js";
import {
  identityKeyBesideLogin,
  OperatorSet,
  parseOperatorSource,
} from "../src/services/operator-set.js";

const ADMIN = "0x00000000000000000000000000000000000000aa";
const NAMED = "0x00000000000000000000000000000000000000bb";
const STRANGER = "0x00000000000000000000000000000000000000cc";
const LOGIN = "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed";

const dirs: string[] = [];
function tempDir(): string {
  const dir = mkdtempSync(path.join(tmpdir(), "operator-set-"));
  dirs.push(dir);
  return dir;
}

afterEach(() => {
  vi.restoreAllMocks();
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true, maxRetries: 5 });
  }
});

describe("PH_OPERATOR", () => {
  it("names the OS user, addresses, or both", () => {
    expect(parseOperatorSource("os-user")).toEqual({
      osUser: true,
      addresses: [],
    });
    expect(parseOperatorSource(` ${NAMED.toUpperCase()}, os-user `)).toEqual({
      osUser: true,
      addresses: [NAMED],
    });
    expect(parseOperatorSource(undefined)).toBeUndefined();
    expect(parseOperatorSource(" , ")).toBeUndefined();
  });

  it("refuses what is neither", () => {
    expect(() => parseOperatorSource("everyone")).toThrow(/PH_OPERATOR/);
  });
});

describe("the operator set", () => {
  it("holds the admins and the addresses the launcher named, never anonymous", () => {
    const set = new OperatorSet({
      admins: [ADMIN.toUpperCase()],
      source: { osUser: false, addresses: [NAMED] },
    });
    expect(set.has(ADMIN)).toBe(true);
    expect(set.has(NAMED.toUpperCase())).toBe(true);
    expect(set.has(STRANGER)).toBe(false);
    expect(set.has(undefined)).toBe(false);
    expect(set.configured).toBe(true);
    expect(new OperatorSet({ admins: [] }).configured).toBe(false);
  });

  it("holds the OS user's pseudonym, one made after boot included", () => {
    const dataDir = tempDir();
    const env = { PH_IDENTITY_HOME: path.join(tempDir(), "home") };
    let now = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const set = new OperatorSet({
      admins: [],
      source: { osUser: true, addresses: [] },
      dataDir,
      env,
    });
    expect(set.has(STRANGER)).toBe(false);
    return ensurePseudonym({ dataDir, env }).then((pseudonym) => {
      // Read again within a second, so the new one counts at once.
      now += 1_500;
      expect(set.has(pseudonym.address)).toBe(true);
      expect(set.has(STRANGER)).toBe(false);
    });
  });

  /** A Renown login in `home`, as `ph login` writes it. */
  function writeLogin(home: string, address: string) {
    const file = loginPaths({ PH_IDENTITY_HOME: home }).file;
    mkdirSync(path.dirname(file), { recursive: true });
    writeFileSync(
      file,
      JSON.stringify({
        user: {
          address,
          chainId: 1,
          credential: {
            id: "urn:uuid:login",
            expirationDate: new Date(Date.now() + 86_400_000).toISOString(),
          },
        },
      }),
    );
  }

  it("administers by the login of its own Renown", () => {
    const home = path.join(tempDir(), "home");
    const env = { PH_IDENTITY_HOME: home };
    // The default Renown's login, as every ph writes it, and one at A.
    writeLogin(home, LOGIN);
    const A = "https://renown.acme.test";
    const atA = loginPathsAt(A, env).file;
    mkdirSync(path.dirname(atA), { recursive: true });
    writeFileSync(
      atA,
      JSON.stringify({
        renownUrl: A,
        user: {
          address: NAMED,
          chainId: 1,
          credential: {
            id: "urn:uuid:login-a",
            expirationDate: new Date(Date.now() + 86_400_000).toISOString(),
          },
        },
      }),
    );
    const of = (renownUrl: string) =>
      new OperatorSet({
        admins: [],
        source: { osUser: true, addresses: [] },
        env,
        renownUrl,
        log: () => undefined,
      });
    expect(of(A).has(NAMED)).toBe(true);
    expect(of(A).has(LOGIN)).toBe(false);
    expect(of(DEFAULT_RENOWN_URL).has(LOGIN)).toBe(true);
    expect(of(DEFAULT_RENOWN_URL).has(NAMED)).toBe(false);
  });

  it("keeps the OS user's Renown login beside PH_IDENTITY_KEY's key", () => {
    const home = path.join(tempDir(), "home");
    writeLogin(home, LOGIN);
    const key = `0x${"44".repeat(32)}`;
    const env = { PH_IDENTITY_HOME: home, PH_IDENTITY_KEY: key };
    const set = new OperatorSet({
      admins: [],
      source: { osUser: true, addresses: [] },
      dataDir: tempDir(),
      env,
      log: () => undefined,
    });
    // The process acts as the key, and the developer's login administers too.
    expect(set.has(addressOfKey(parsePrivateKey(key)))).toBe(true);
    expect(set.has(LOGIN)).toBe(true);
    expect(set.has(STRANGER)).toBe(false);
    expect(identityKeyBesideLogin(env)).toMatch(
      /^PH_IDENTITY_KEY is set while the Renown login of .* is in the identity home/,
    );
    expect(identityKeyBesideLogin({ PH_IDENTITY_HOME: home })).toBeUndefined();
    expect(
      identityKeyBesideLogin({
        PH_IDENTITY_HOME: path.join(tempDir(), "empty"),
        PH_IDENTITY_KEY: key,
      }),
    ).toBeUndefined();
  });

  it("logs once, naming it, an identity it cannot read, and keeps the login", () => {
    const home = path.join(tempDir(), "home");
    writeLogin(home, LOGIN);
    let now = 1_000_000;
    vi.spyOn(Date, "now").mockImplementation(() => now);
    const log = vi.fn();
    const set = new OperatorSet({
      admins: [],
      source: { osUser: true, addresses: [] },
      dataDir: tempDir(),
      env: { PH_IDENTITY_HOME: home, PH_IDENTITY_KEY: "0x1234" },
      log,
    });
    expect(set.has(LOGIN)).toBe(true);
    now += 1_500;
    expect(set.has(STRANGER)).toBe(false);
    expect(log).toHaveBeenCalledTimes(1);
    expect(String(log.mock.calls[0]?.[0])).toMatch(
      /^The OS user's key in PH_IDENTITY_KEY cannot be read, so it administers nothing here: PH_IDENTITY_KEY: Not a private key/,
    );
  });
});

describe("the authorization service", () => {
  it("makes no caller an operator under OPEN, and the operators admins under ADMIN_ONLY", () => {
    const operators = new OperatorSet({
      admins: [ADMIN],
      source: { osUser: false, addresses: [NAMED] },
    });
    const open = createAuthorizationService({
      admins: [ADMIN],
      defaultProtection: false,
      policy: AuthorizationPolicy.OPEN,
      operators,
    });
    expect(open.isSupremeAdmin(STRANGER)).toBe(true);
    expect(open.isOperator(STRANGER)).toBe(false);
    expect(open.isOperator(undefined)).toBe(false);
    expect(open.isOperator(NAMED)).toBe(true);

    const adminOnly = createAuthorizationService({
      admins: [ADMIN],
      defaultProtection: false,
      policy: AuthorizationPolicy.ADMIN_ONLY,
      operators,
    });
    expect(adminOnly.isSupremeAdmin(NAMED)).toBe(true);
    expect(adminOnly.isSupremeAdmin(STRANGER)).toBe(false);
  });
});

describe("booting with no administrator", () => {
  const initializeClient = async (documentModels: DocumentModelModule[]) => ({
    module: await new ReactorClientBuilder()
      .withReactorBuilder(
        new ReactorBuilder()
          .withEventBus(new EventBus())
          .withDocumentModelSources(documentModels)
          .withChannelScheme(ChannelScheme.SWITCHBOARD),
      )
      .buildModule(),
  });

  function spyLogger() {
    const warn = vi.fn();
    const info = vi.fn();
    const logger: ILogger = {
      level: "info",
      verbose: vi.fn(),
      debug: vi.fn(),
      info,
      warn,
      error: vi.fn(),
      errorHandler: () => undefined,
      child: () => logger,
    } as unknown as ILogger;
    return { logger, warn, info };
  }

  it("warns that administration is refused, and that the owner claim is not read", async () => {
    const { logger, warn } = spyLogger();
    const api = await initializeAndStartAPI(
      initializeClient,
      {
        port: 0,
        dbPath: undefined,
        mcp: false,
        logger,
        auth: { ownerClaim: true, stateDir: path.join(tempDir(), ".ph") },
      },
      "switchboard",
    );
    try {
      const warned = warn.mock.calls.map((call) => String(call[0]));
      expect(warned).toContain(
        "No administrator: package installs and other administration over HTTP are refused. Set ADMINS.",
      );
      expect(
        warned.some((line) =>
          line.startsWith("auth.ownerClaim is no longer read"),
        ),
      ).toBe(true);
      expect(api.authorizationService.isOperator(STRANGER)).toBe(false);
    } finally {
      await api.dispose();
    }
  });

  it("is administered by whom the launcher named", async () => {
    const { logger, warn, info } = spyLogger();
    const api = await initializeAndStartAPI(
      initializeClient,
      {
        port: 0,
        dbPath: undefined,
        mcp: false,
        logger,
        auth: { operator: NAMED, stateDir: path.join(tempDir(), ".ph") },
      },
      "switchboard",
    );
    try {
      expect(
        warn.mock.calls.some((call) =>
          String(call[0]).startsWith("No administrator"),
        ),
      ).toBe(false);
      expect(
        info.mock.calls.some(
          (call) =>
            String(call[0]).startsWith("Administered by") &&
            String(call[1]).includes(NAMED),
        ),
      ).toBe(true);
      expect(api.authorizationService.isOperator(NAMED)).toBe(true);
    } finally {
      await api.dispose();
    }
  });
});
