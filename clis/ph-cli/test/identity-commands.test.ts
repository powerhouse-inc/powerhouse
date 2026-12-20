import {
  addressOfKey,
  ensurePseudonym,
  listLogins,
  loginPaths,
  loginPathsAt,
  parsePrivateKey,
  pseudonymLabel,
  sameRenown,
  selectedRenown,
} from "@powerhousedao/shared/clis/identity";
import { fileAccessList } from "@powerhousedao/shared/clis/owner-only";
import {
  DEFAULT_RENOWN_URL,
  LEGACY_RENOWN_URL,
} from "@powerhousedao/shared/constants";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { parseEnv } from "node:util";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  notLoggedInLines,
  otherLoginsLine,
  projectLoginNotice,
  runIdentityNew,
  runLogout,
  runWhoami,
} from "../src/services/identity.js";

const ADDRESS = "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed";
const RENOWN = "https://renown.test";
const OTHER = "https://renown.other.test";
const BOB = "0xfB6916095ca1df60bB79Ce92cE3Ea74c37c5d359";
const SWITCHBOARD = "https://switchboard.test/graphql";

let root: string;
let home: string;
let store: string;
let lines: string[];
const print = (line: string) => lines.push(line);

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "ph-cli-identity-"));
  home = path.join(root, "home");
  store = path.join(root, "store");
  fs.mkdirSync(store);
  lines = [];
  vi.stubEnv("PH_IDENTITY_HOME", home);
  vi.stubEnv("PH_USER_DATA_DIR", store);
  vi.stubEnv("PH_IDENTITY_KEY", undefined);
  vi.stubEnv("PH_RENOWN_PRIVATE_KEY", undefined);
});
afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.resetModules();
  fs.rmSync(root, { recursive: true, force: true });
});

/** Renown's discovery finds no switchboard: no network, the REST transport. */
const noRenown = () =>
  vi.stubGlobal("fetch", () =>
    Promise.resolve(new Response("no", { status: 404 })),
  );

/** `ph login` as it ends: the session key and the user, kept for `renownUrl`. */
async function login(renownUrl = RENOWN, address: string = ADDRESS) {
  noRenown();
  // getRenown keeps one Renown per process, as one `ph login` run does.
  vi.resetModules();
  const { getRenown } = await import("../src/services/auth.js");
  const renown = await getRenown(renownUrl, { prepareLogin: true });
  const paths = loginPathsAt(renownUrl);
  const stored = (
    fs.existsSync(paths.file)
      ? JSON.parse(fs.readFileSync(paths.file, "utf8"))
      : {}
  ) as Record<string, unknown>;
  stored.renownUrl = renownUrl;
  stored.user = {
    address,
    chainId: 1,
    networkId: "eip155",
    did: `did:pkh:eip155:1:${address.toLowerCase()}`,
    credential: {
      id: `urn:uuid:${address}`,
      expirationDate: new Date(Date.now() + 86_400_000).toISOString(),
    },
  };
  fs.writeFileSync(paths.file, JSON.stringify(stored));
  return renown;
}

describe("ph login", () => {
  it("keeps its key and login in the home folder, not the project", async () => {
    const renown = await login();
    expect(fs.existsSync(loginPathsAt(RENOWN).keypair)).toBe(true);
    expect(renown.did).toMatch(/^did:key:/);
    expect(fs.existsSync(path.join(store, ".ph"))).toBe(false);
  });

  it("names a login an older ph left in the project", () => {
    expect(projectLoginNotice(store)).toBeUndefined();
    fs.mkdirSync(path.join(store, ".ph"));
    fs.writeFileSync(
      path.join(store, ".ph", ".renown.json"),
      JSON.stringify({ user: { address: ADDRESS } }),
    );
    expect(projectLoginNotice(store)).toMatch(/from before 6\.4/);
  });
});

describe("ph whoami", () => {
  it("says nobody acts yet, and makes nothing", async () => {
    expect(await runWhoami({ renownUrl: RENOWN }, print)).toBe(0);
    expect(lines[0]).toMatch(/^Nobody yet/);
    expect(fs.existsSync(home)).toBe(false);
  });

  it("shows the pseudonym, as text and as JSON", async () => {
    const pseudonym = await ensurePseudonym({ dataDir: store });
    await runWhoami({ renownUrl: RENOWN }, print);
    expect(lines[0]).toBe(`${pseudonym.label} (no Renown login)`);
    expect(lines.join("\n")).toMatch(/this store's own/);
    lines = [];
    await runWhoami({ renownUrl: RENOWN, json: true }, print);
    expect(JSON.parse(lines[0]!)).toMatchObject({
      identity: { kind: "pseudonym", address: pseudonym.address },
    });
  });

  it("shows PH_IDENTITY_KEY's key, with no login to override", async () => {
    vi.stubEnv("PH_IDENTITY_KEY", `0x${"44".repeat(32)}`);
    await runWhoami({ renownUrl: RENOWN }, print);
    expect(lines[0]).toMatch(
      /^Anonymous 0x.{4}\.\.\..{4} \(no Renown login\)$/,
    );
  });

  it("shows the Renown login when there is one", async () => {
    await ensurePseudonym({ dataDir: store });
    await login();
    await runWhoami({ renownUrl: RENOWN }, print);
    expect(lines[0]).toBe("Logged in with Renown as 0x5aAe...eAed");
  });

  it("with PH_IDENTITY_KEY beside a login, says the key overrides it and nothing contradicting", async () => {
    await login(RENOWN);
    await login(OTHER, BOB);
    const key = `0x${"44".repeat(32)}`;
    const address = addressOfKey(parsePrivateKey(key));
    vi.stubEnv("PH_IDENTITY_KEY", key);

    await runWhoami({ renownUrl: RENOWN }, print);

    // The whole output: no "Not logged in at", no "nothing says which one".
    expect(lines).toEqual([
      `${pseudonymLabel(address)} (PH_IDENTITY_KEY overrides the Renown login of 0x5aAe...eAed)`,
      `  Address:  ${address}`,
      "  Key:      PH_IDENTITY_KEY (never written)",
      "  Password: no",
      `Also logged in at: ${OTHER} (0xfB69...d359)`,
    ]);

    // The project's Renown selects the login the key overrides.
    lines = [];
    const project = path.join(root, "project");
    fs.mkdirSync(project, { recursive: true });
    fs.writeFileSync(
      path.join(project, "powerhouse.config.json"),
      JSON.stringify({ auth: { admins: [], renown: { url: OTHER } } }),
    );
    vi.spyOn(process, "cwd").mockReturnValue(project);
    await runWhoami({}, print);
    expect(lines).toEqual([
      `${pseudonymLabel(address)} (PH_IDENTITY_KEY overrides the Renown login of 0xfB69...d359)`,
      `  Address:  ${address}`,
      "  Key:      PH_IDENTITY_KEY (never written)",
      "  Password: no",
      `Also logged in at: ${RENOWN} (0x5aAe...eAed)`,
    ]);
  });
});

describe("ph logout", () => {
  it("withdraws the login, deletes it with its key, and the pseudonym acts again", async () => {
    const pseudonym = await ensurePseudonym({ dataDir: store });
    await login();
    const requests: string[] = [];
    vi.stubGlobal("fetch", (input: string | URL) => {
      const url = String(input);
      requests.push(url);
      return Promise.resolve(
        url.endsWith("/api/switchboard")
          ? Response.json({ endpoint: SWITCHBOARD })
          : Response.json({ data: { renown_revokeCredential: true } }),
      );
    });
    expect(await runLogout({ renownUrl: RENOWN }, print)).toBe(0);
    expect(requests).toContain(SWITCHBOARD);
    expect(lines[0]).toBe("Withdrew the login at Renown.");
    expect(fs.existsSync(loginPathsAt(RENOWN).keypair)).toBe(false);
    expect(fs.existsSync(loginPathsAt(RENOWN).file)).toBe(false);
    expect(lines.at(-1)).toBe(`Now acting as ${pseudonym.label}.`);
  });

  it("says when nobody is logged in", async () => {
    await runLogout({ renownUrl: RENOWN }, print);
    expect(lines[0]).toBe("Not logged in.");
  });
});

describe("ph logout of a login that records no Renown", () => {
  const SESSION_DID = "did:key:zDnaeSlotSessionKey";

  /**
   * A login `ph login` wrote before the Renown was recorded (6.4.0-next.6 or
   * earlier, or 6.3): in the top-level slot, no `renownUrl`, listed as the
   * default Renown's.
   * Its session key is real; its credential names the key and the person.
   */
  async function unrecordedLogin() {
    await login(DEFAULT_RENOWN_URL);
    const slot = loginPaths();
    const stored = JSON.parse(fs.readFileSync(slot.file, "utf8")) as {
      renownUrl?: string;
      user: { credential: Record<string, unknown> };
    };
    delete stored.renownUrl;
    stored.user.credential = {
      id: "urn:uuid:slot",
      issuer: {
        id: `did:pkh:eip155:1:${ADDRESS.toLowerCase()}`,
        ethereumAddress: ADDRESS,
      },
      credentialSubject: { id: SESSION_DID, app: "ph-cli" },
      expirationDate: new Date(Date.now() + 86_400_000).toISOString(),
    };
    fs.writeFileSync(slot.file, JSON.stringify(stored));
    expect(listLogins()).toMatchObject([
      { renownUrl: DEFAULT_RENOWN_URL, issuerRecorded: false },
    ]);
  }

  /**
   * How a fake Renown answers a withdraw: it holds the login and withdraws
   * it; it is a 6.4 Renown that never held it and refuses the bearer (401,
   * `not-registered`); an older Renown that never held it (NOT_FOUND); it has
   * no switchboard (`rest`: discovery answers 404, the REST credential
   * endpoint serves nothing); or it is down (nothing answers).
   */
  type Answer = "withdrawn" | "refused" | "not-found" | "rest" | "down";

  /**
   * Fake Renowns, one per origin, each naming its own switchboard: a withdraw
   * is answered as `answers` says of the origin, `refused` when it names
   * none (a 6.4 Renown answers a bearer it issued no credential to with 401),
   * and the read model holds no credential (it never held it). Returns what
   * was asked, by origin.
   */
  function fakeRenowns(answers: Record<string, Answer> = {}) {
    const asked: { renown: string; what: "withdraw" | "read" }[] = [];
    const answerOf = (origin: string): Answer =>
      Object.entries(answers).find(([url]) => sameRenown(url, origin))?.[1] ??
      "refused";
    vi.stubGlobal("fetch", (input: string | URL, init?: RequestInit) => {
      const url = new URL(String(input));
      const renown = url.origin;
      const answer = answerOf(renown);
      if (answer === "down") {
        return Promise.reject(new TypeError("fetch failed"));
      }
      if (url.pathname === "/api/switchboard") {
        return Promise.resolve(
          answer === "rest"
            ? new Response("no", { status: 404 })
            : Response.json({ endpoint: `${renown}/graphql` }),
        );
      }
      if (url.pathname === "/api/auth/credential") {
        asked.push({ renown, what: "read" });
        return Promise.resolve(Response.json({ credential: null }));
      }
      const body = String(init?.body ?? "");
      if (body.includes("renown_revokeCredential")) {
        asked.push({ renown, what: "withdraw" });
        switch (answer) {
          case "withdrawn":
            return Promise.resolve(
              Response.json({ data: { renown_revokeCredential: true } }),
            );
          case "not-found":
            return Promise.resolve(
              Response.json({
                errors: [
                  { message: "Not found", extensions: { code: "NOT_FOUND" } },
                ],
              }),
            );
          default:
            return Promise.resolve(
              Response.json({ reason: "not-registered" }, { status: 401 }),
            );
        }
      }
      if (body.includes("renownCredentials")) {
        asked.push({ renown, what: "read" });
        return Promise.resolve(
          Response.json({ data: { renownCredentials: [] } }),
        );
      }
      return Promise.resolve(new Response("no", { status: 404 }));
    });
    return asked;
  }

  const origins = (asked: { renown: string }[]) => [
    ...new Set(asked.map((a) => a.renown)),
  ];

  /** How `ph logout` words a 401 to the login's bearer. */
  const REFUSED =
    "did not take this computer's key as proof (Switchboard request failed: 401)";
  const asking = (renown: string, answer: string) =>
    `${renown} ${answer}, and the login does not say which Renown it was made at: asking the read models of the Renowns it may have been made at.`;
  const neverHeld = {
    first: (renown: string, why: string) => `${renown} (${why}) never held it`,
    legacy: `${LEGACY_RENOWN_URL} (where \`ph login\` logged in before 6.4) never held it`,
    default: `${DEFAULT_RENOWN_URL} (6.4's default Renown) never held it`,
  };
  /** The wallet pages `ph logout` opened. */
  let opened: string[];
  const open = (url: string) => {
    opened.push(url);
    return Promise.resolve();
  };

  /** What `ph logout` says when PH_CONNECT_RENOWN_URL names `renownUrl` and matches the top-slot login. */
  const fellBack = (renownUrl: string) =>
    `The login that records no Renown (listed as ${DEFAULT_RENOWN_URL}'s): asking ${renownUrl}.`;

  beforeEach(() => {
    // Outside any project: the known Renowns are the legacy and default ones.
    vi.spyOn(process, "cwd").mockReturnValue(root);
    // 6.3's `ph login` logged in at PH_CONNECT_RENOWN_URL: `ph logout` with it
    // set asks that Renown for the top-slot login, as before.
    vi.stubEnv("PH_CONNECT_RENOWN_URL", RENOWN);
    opened = [];
  });

  it("keeps the login a 6.4 Renown refuses when no known Renown's read model holds it, and deletes with --force", async () => {
    await ensurePseudonym({ dataDir: store });
    await unrecordedLogin();
    const asked = fakeRenowns();

    expect(await runLogout({}, print, { open })).toBe(1);

    // Withdraw asked at the selected Renown; then the read models, its own first.
    expect(asked.filter((a) => a.what === "withdraw")).toEqual([
      { renown: RENOWN, what: "withdraw" },
    ]);
    expect(origins(asked)).toEqual([
      RENOWN,
      LEGACY_RENOWN_URL,
      DEFAULT_RENOWN_URL,
    ]);
    expect(lines).toEqual([
      fellBack(RENOWN),
      asking(RENOWN, REFUSED),
      `No Renown this computer knows holds it: ${neverHeld.first(RENOWN, "PH_CONNECT_RENOWN_URL")}, ${neverHeld.legacy}, ${neverHeld.default}. It may have been made at a Renown this computer does not know, where only your wallet withdraws it (that Renown's /me page).`,
      "Kept the login and its key: delete them with `ph logout --force` once you have withdrawn it.",
      // With PH_CONNECT_RENOWN_URL set, no command here uses the kept login.
      "Now acting as Anonymous 0x" +
        lines.at(-1)!.slice("Now acting as Anonymous 0x".length),
    ]);
    // A refusal from a Renown that never held it opens no wallet page.
    expect(opened).toEqual([]);
    expect(fs.existsSync(loginPaths().file)).toBe(true);
    expect(fs.existsSync(loginPaths().keypair)).toBe(true);

    // --force deletes it after the one withdraw, whatever the answer (the
    // refusal opens that Renown's wallet page, as for a recorded login).
    lines = [];
    asked.length = 0;
    expect(await runLogout({ force: true }, print, { open })).toBe(0);
    expect(origins(asked)).toEqual([RENOWN]);
    expect(lines.slice(0, 3)).toEqual([
      fellBack(RENOWN),
      `Renown ${REFUSED}.`,
      `Withdraw it with your wallet at ${RENOWN}/me (opening it now).`,
    ]);
    expect(opened).toEqual([`${RENOWN}/me`]);
    expect(lines.filter((l) => l.startsWith("Deleted "))).toHaveLength(2);
    expect(fs.existsSync(loginPaths().file)).toBe(false);
    expect(fs.existsSync(loginPaths().keypair)).toBe(false);
    expect(listLogins()).toEqual([]);
  });

  it("keeps the login an older Renown never held when no known Renown's read model holds it", async () => {
    await unrecordedLogin();
    const asked = fakeRenowns({ [RENOWN]: "not-found" });

    expect(await runLogout({}, print, { open })).toBe(1);

    expect(origins(asked)).toEqual([
      RENOWN,
      LEGACY_RENOWN_URL,
      DEFAULT_RENOWN_URL,
    ]);
    expect(lines[1]).toBe(
      asking(RENOWN, "answers that it holds no such login"),
    );
    expect(lines[2]).toMatch(/^No Renown this computer knows holds it: /);
    expect(listLogins()).toHaveLength(1);
  });

  it("keeps the login a Renown without a switchboard does not serve: over REST that is no proof it ever held it", async () => {
    await ensurePseudonym({ dataDir: store });
    await unrecordedLogin();
    const asked = fakeRenowns({ [RENOWN]: "rest" });

    expect(await runLogout({}, print, { open })).toBe(1);

    // Its REST credential endpoint was asked, and read as "never held it".
    expect(asked).toContainEqual({ renown: RENOWN, what: "read" });
    expect(asked.filter((a) => a.what === "withdraw")).toEqual([]);
    expect(lines).toEqual([
      fellBack(RENOWN),
      asking(RENOWN, `did not withdraw it (${RENOWN} offers no withdraw)`),
      `No Renown this computer knows holds it: ${neverHeld.first(RENOWN, "PH_CONNECT_RENOWN_URL")}, ${neverHeld.legacy}, ${neverHeld.default}. It may have been made at a Renown this computer does not know, where only your wallet withdraws it (that Renown's /me page).`,
      "Kept the login and its key: delete them with `ph logout --force` once you have withdrawn it.",
      "Now acting as Anonymous 0x" +
        lines.at(-1)!.slice("Now acting as Anonymous 0x".length),
    ]);
    expect(listLogins()).toHaveLength(1);
  });

  it("keeps the login while the Renown asked does not answer, and says which", async () => {
    await ensurePseudonym({ dataDir: store });
    await unrecordedLogin();
    const asked = fakeRenowns({ [RENOWN]: "down" });

    expect(await runLogout({}, print, { open })).toBe(1);

    expect(origins(asked)).toEqual([LEGACY_RENOWN_URL, DEFAULT_RENOWN_URL]);
    expect(lines).toEqual([
      fellBack(RENOWN),
      asking(RENOWN, `did not withdraw it (${RENOWN} did not answer)`),
      `Kept the login: ${RENOWN} (PH_CONNECT_RENOWN_URL) did not answer whether it holds it; ${neverHeld.legacy}, ${neverHeld.default}.`,
      "Run `ph logout` again once it answers, or delete the login and its key here with `ph logout --force`.",
      "Now acting as Anonymous 0x" +
        lines.at(-1)!.slice("Now acting as Anonymous 0x".length),
    ]);
    expect(listLogins()).toHaveLength(1);
  });

  it("withdraws it at the known Renown whose read model holds it, and deletes it only when that Renown withdrew it", async () => {
    await ensurePseudonym({ dataDir: store });
    await unrecordedLogin();
    const asked = fakeRenowns({ [LEGACY_RENOWN_URL]: "withdrawn" });
    const checked: string[] = [];
    const heldAtLegacy = {
      open,
      check: (files: { file: string }, renownUrl: string) => {
        checked.push(renownUrl);
        expect(files.file).toBe(loginPaths().file);
        return Promise.resolve(
          sameRenown(renownUrl, LEGACY_RENOWN_URL)
            ? ("active" as const)
            : ("absent" as const),
        );
      },
    };

    expect(await runLogout({}, print, heldAtLegacy)).toBe(0);

    // The first Renown's read model, then the others until one holds it.
    expect(checked).toEqual([RENOWN, LEGACY_RENOWN_URL]);
    expect(
      asked.filter((a) => a.what === "withdraw").map((a) => a.renown),
    ).toEqual([RENOWN, LEGACY_RENOWN_URL]);
    expect(lines).toEqual([
      fellBack(RENOWN),
      asking(RENOWN, REFUSED),
      `${LEGACY_RENOWN_URL} (where \`ph login\` logged in before 6.4) holds it: withdrawing it there.`,
      `Withdrew the login at ${LEGACY_RENOWN_URL}.`,
      `Deleted ${loginPaths().file}`,
      `Deleted ${loginPaths().keypair}`,
      "Now acting as Anonymous 0x" +
        lines.at(-1)!.slice("Now acting as Anonymous 0x".length),
    ]);
    expect(listLogins()).toEqual([]);

    // The Renown that holds it refuses the bearer: kept, its wallet page opened.
    await unrecordedLogin();
    lines = [];
    checked.length = 0;
    fakeRenowns();
    expect(await runLogout({}, print, heldAtLegacy)).toBe(1);
    expect(lines[3]).toBe(
      `Kept the login: ${LEGACY_RENOWN_URL} (where \`ph login\` logged in before 6.4) holds a credential for its key, but ${REFUSED}. Withdraw it with your wallet at ${LEGACY_RENOWN_URL}/me (opening it now), then run \`ph logout\` again: it finds it withdrawn and deletes the login; or delete the login and its key here with \`ph logout --force\`.`,
    );
    expect(opened).toEqual([`${LEGACY_RENOWN_URL}/me`]);
    expect(listLogins()).toHaveLength(1);

    // It holds a credential for the key, but not this one: kept, no page opened.
    lines = [];
    opened = [];
    fakeRenowns({ [LEGACY_RENOWN_URL]: "not-found" });
    expect(await runLogout({}, print, heldAtLegacy)).toBe(1);
    expect(lines[3]).toBe(
      `Kept the login: ${LEGACY_RENOWN_URL} (where \`ph login\` logged in before 6.4) holds a credential for its key, but answers that it holds no such login. Withdraw it with your wallet at ${LEGACY_RENOWN_URL}/me, then run \`ph logout\` again: it finds it withdrawn and deletes the login; or delete the login and its key here with \`ph logout --force\`.`,
    );
    expect(opened).toEqual([]);

    // It does not answer the withdraw: kept too.
    lines = [];
    fakeRenowns({ [LEGACY_RENOWN_URL]: "down" });
    expect(await runLogout({}, print, heldAtLegacy)).toBe(1);
    expect(lines[3]).toContain(
      `holds a credential for its key, but did not withdraw it (${LEGACY_RENOWN_URL} did not answer).`,
    );
    expect(listLogins()).toHaveLength(1);
  });

  it("keeps the login when the Renown asked refused the bearer yet its read model holds it, naming its wallet page", async () => {
    await ensurePseudonym({ dataDir: store });
    await unrecordedLogin();
    fakeRenowns();
    const checked: string[] = [];

    expect(
      await runLogout({}, print, {
        open,
        check: (_files, renownUrl) => {
          checked.push(renownUrl);
          return Promise.resolve(
            sameRenown(renownUrl, RENOWN) ? "active" : "absent",
          );
        },
      }),
    ).toBe(1);

    // Its own read model settles it: the others are not asked.
    expect(checked).toEqual([RENOWN]);
    expect(lines).toEqual([
      fellBack(RENOWN),
      asking(RENOWN, REFUSED),
      `Kept the login: ${RENOWN} (PH_CONNECT_RENOWN_URL) holds a credential for its key, but ${REFUSED}. Withdraw it with your wallet at ${RENOWN}/me (opening it now), then run \`ph logout\` again: it finds it withdrawn and deletes the login; or delete the login and its key here with \`ph logout --force\`.`,
      "Now acting as Anonymous 0x" +
        lines.at(-1)!.slice("Now acting as Anonymous 0x".length),
    ]);
    expect(opened).toEqual([`${RENOWN}/me`]);
    expect(listLogins()).toHaveLength(1);
  });

  it("deletes it once a known Renown's read model says it withdrew it already", async () => {
    await unrecordedLogin();
    fakeRenowns({ [RENOWN]: "not-found" });

    expect(
      await runLogout({}, print, {
        open,
        check: (_files, renownUrl) =>
          Promise.resolve(
            sameRenown(renownUrl, DEFAULT_RENOWN_URL) ? "revoked" : "absent",
          ),
      }),
    ).toBe(0);

    expect(lines).toContain(
      `Nothing is left to withdraw: ${neverHeld.first(RENOWN, "PH_CONNECT_RENOWN_URL")}, ${neverHeld.legacy}, ${DEFAULT_RENOWN_URL} (6.4's default Renown) withdrew it already.`,
    );
    expect(opened).toEqual([]);
    expect(listLogins()).toEqual([]);
  });

  it("keeps it while a known Renown does not answer", async () => {
    await unrecordedLogin();
    fakeRenowns();

    expect(
      await runLogout({}, print, {
        open,
        check: (_files, renownUrl) =>
          Promise.resolve(
            sameRenown(renownUrl, LEGACY_RENOWN_URL) ? "unknown" : "absent",
          ),
      }),
    ).toBe(1);

    expect(lines).toContain(
      `Kept the login: ${LEGACY_RENOWN_URL} (where \`ph login\` logged in before 6.4) did not answer whether it holds it; ${neverHeld.first(RENOWN, "PH_CONNECT_RENOWN_URL")}, ${neverHeld.default}.`,
    );
    expect(lines).toContain(
      "Run `ph logout` again once it answers, or delete the login and its key here with `ph logout --force`.",
    );
    expect(listLogins()).toHaveLength(1);
  });

  /** A project in the cwd whose files name `OTHER` as a Renown of its own. */
  const projectNaming = (
    config: Record<string, unknown>,
    env?: string,
  ): string => {
    const project = path.join(root, "project");
    fs.rmSync(project, { recursive: true, force: true });
    fs.mkdirSync(project, { recursive: true });
    fs.writeFileSync(
      path.join(project, "powerhouse.config.json"),
      JSON.stringify(config),
    );
    if (env !== undefined) fs.writeFileSync(path.join(project, ".env"), env);
    vi.spyOn(process, "cwd").mockReturnValue(project);
    return project;
  };

  it("keeps the login when only a Renown the project's files name says it is gone: its word settles nothing", async () => {
    await unrecordedLogin();
    // connect.renown.url: the project's file controls it, and PH_CONNECT_RENOWN_URL still selects the login.
    projectNaming({ connect: { renown: { url: OTHER } } });
    fakeRenowns();
    const checked: string[] = [];
    const revokedAtOther = {
      open,
      check: (_files: { file: string }, renownUrl: string) => {
        checked.push(renownUrl);
        return Promise.resolve(
          sameRenown(renownUrl, OTHER)
            ? ("revoked" as const)
            : ("absent" as const),
        );
      },
    };

    expect(await runLogout({}, print, revokedAtOther)).toBe(1);

    // Asked like the others, between the first Renown and the user's own.
    expect(checked).toEqual([
      RENOWN,
      OTHER,
      LEGACY_RENOWN_URL,
      DEFAULT_RENOWN_URL,
    ]);
    expect(lines).toEqual([
      fellBack(RENOWN),
      asking(RENOWN, REFUSED),
      `Kept the login: ${OTHER} (named by this project's powerhouse.config.json) says the login is revoked; only Renowns you configured yourself can settle that. Withdraw it with your wallet at ${OTHER}/me, or run again with --force (\`ph logout --force\`).`,
      "Now acting as your pseudonym, made at the first signature.",
    ]);
    expect(opened).toEqual([]);
    expect(listLogins()).toHaveLength(1);

    // Named by the project's .env: the same, said so.
    lines = [];
    checked.length = 0;
    projectNaming({}, `PH_CONNECT_RENOWN_URL=${OTHER}\n`);
    expect(await runLogout({}, print, revokedAtOther)).toBe(1);
    expect(checked).toEqual([
      RENOWN,
      LEGACY_RENOWN_URL,
      DEFAULT_RENOWN_URL,
      OTHER,
    ]);
    expect(lines[2]).toBe(
      `Kept the login: ${OTHER} (named by this project's .env) says the login is revoked; only Renowns you configured yourself can settle that. Withdraw it with your wallet at ${OTHER}/me, or run again with --force (\`ph logout --force\`).`,
    );
    expect(listLogins()).toHaveLength(1);

    // A Renown the user configured themself says so too: that one settles it.
    lines = [];
    expect(
      await runLogout({}, print, {
        open,
        check: (_files, renownUrl) =>
          Promise.resolve(
            sameRenown(renownUrl, OTHER) ||
              sameRenown(renownUrl, DEFAULT_RENOWN_URL)
              ? "revoked"
              : "absent",
          ),
      }),
    ).toBe(0);
    expect(lines[2]).toBe(
      `Nothing is left to withdraw: ${neverHeld.first(RENOWN, "PH_CONNECT_RENOWN_URL")}, ${neverHeld.legacy}, ${DEFAULT_RENOWN_URL} (6.4's default Renown) withdrew it already, ${OTHER} (PH_CONNECT_RENOWN_URL in .env) withdrew it already.`,
    );
    expect(listLogins()).toEqual([]);
  });

  it("withdraws it at a Renown the project's files name when that one holds it, and deletes it", async () => {
    await unrecordedLogin();
    projectNaming({ connect: { renown: { url: OTHER } } });
    const asked = fakeRenowns({ [OTHER]: "withdrawn" });

    expect(
      await runLogout({}, print, {
        open,
        check: (_files, renownUrl) =>
          Promise.resolve(sameRenown(renownUrl, OTHER) ? "active" : "absent"),
      }),
    ).toBe(0);

    expect(
      asked.filter((a) => a.what === "withdraw").map((a) => a.renown),
    ).toEqual([RENOWN, OTHER]);
    expect(lines.slice(2, 4)).toEqual([
      `${OTHER} (connect.renown.url in powerhouse.config.json) holds it: withdrawing it there.`,
      `Withdrew the login at ${OTHER}.`,
    ]);
    expect(listLogins()).toEqual([]);
  });

  it("with PH_CONNECT_RENOWN_URL set, asks that Renown for the login, as before, and says so", async () => {
    await ensurePseudonym({ dataDir: store });
    await unrecordedLogin();
    vi.stubEnv("PH_CONNECT_RENOWN_URL", OTHER);
    const asked = fakeRenowns({ [OTHER]: "withdrawn" });

    expect(await runLogout({}, print)).toBe(0);

    expect(asked).toEqual([{ renown: OTHER, what: "withdraw" }]);
    expect(lines.slice(0, 2)).toEqual([
      fellBack(OTHER),
      "Withdrew the login at Renown.",
    ]);
    expect(listLogins()).toEqual([]);
  });

  it("for a project's Renown or an argument with no login there, says so and touches nothing", async () => {
    await ensurePseudonym({ dataDir: store });
    await unrecordedLogin();
    vi.stubEnv("PH_CONNECT_RENOWN_URL", undefined);
    const asked = fakeRenowns();

    // The project's auth.renown.url, which the project file controls: the
    // unrecorded login is not sent there.
    const project = path.join(root, "project");
    fs.mkdirSync(project, { recursive: true });
    fs.writeFileSync(
      path.join(project, "powerhouse.config.json"),
      JSON.stringify({ auth: { admins: [], renown: { url: OTHER } } }),
    );
    vi.spyOn(process, "cwd").mockReturnValue(project);
    expect(await runLogout({}, print)).toBe(1);
    expect(asked).toEqual([]);
    expect(lines).toEqual([
      `Not logged in at ${OTHER}.`,
      // In this project the pseudonym acts: the login is another Renown's.
      "Now acting as Anonymous 0x" +
        lines.at(-1)!.slice("Now acting as Anonymous 0x".length),
    ]);
    expect(listLogins()).toHaveLength(1);

    // --renown-url the same.
    lines = [];
    vi.spyOn(process, "cwd").mockReturnValue(root);
    expect(await runLogout({ renownUrl: OTHER }, print)).toBe(1);
    expect(asked).toEqual([]);
    expect(lines[0]).toBe(`Not logged in at ${OTHER}.`);
    expect(fs.existsSync(loginPaths().file)).toBe(true);
    expect(fs.existsSync(loginPaths().keypair)).toBe(true);

    // The Renown it is listed as (the default) reaches it, by its label.
    lines = [];
    expect(await runLogout({ renownUrl: DEFAULT_RENOWN_URL }, print)).toBe(1);
    expect(asked.filter((a) => a.what === "withdraw")).toEqual([
      { renown: DEFAULT_RENOWN_URL, what: "withdraw" },
    ]);
    expect(lines[0]).not.toBe(fellBack(DEFAULT_RENOWN_URL));
    expect(lines).toContain(
      `Kept the login and its key: delete them with \`ph logout --renown-url ${DEFAULT_RENOWN_URL} --force\` once you have withdrawn it.`,
    );
  });

  it("asks a recorded login's Renown alone, and deletes on not found or a refusal as before", async () => {
    await ensurePseudonym({ dataDir: store });
    await login(RENOWN);
    const asked = fakeRenowns({ [RENOWN]: "not-found" });

    expect(await runLogout({ renownUrl: RENOWN }, print, { open })).toBe(0);

    expect(origins(asked)).toEqual([RENOWN]);
    expect(lines[0]).toBe("Renown holds no such login any more.");
    expect(listLogins()).toEqual([]);

    // Refused: the wallet page opens and the login goes, as before.
    await login(RENOWN);
    lines = [];
    const refused = fakeRenowns();
    expect(await runLogout({ renownUrl: RENOWN }, print, { open })).toBe(0);
    expect(origins(refused)).toEqual([RENOWN]);
    expect(lines.slice(0, 2)).toEqual([
      `Renown ${REFUSED}.`,
      `Withdraw it with your wallet at ${RENOWN}/me (opening it now).`,
    ]);
    expect(opened).toEqual([`${RENOWN}/me`]);
    expect(listLogins()).toEqual([]);
  });
});

describe("ph identity new", () => {
  let out: string[];
  let err: string[];
  const io = () => ({
    out: (line: string) => out.push(line),
    err: (line: string) => err.push(line),
  });
  beforeEach(() => {
    out = [];
    err = [];
  });

  const HEADING =
    /^# (Anonymous 0x[0-9a-fA-F]{4}\.\.\.[0-9a-fA-F]{4})(?: "([^"]+)")?: (0x[0-9a-fA-F]{40})$/;

  it("prints the key as the line a service is given, named as ph whoami names it, and writes nothing", async () => {
    expect(runIdentityNew({ label: "billing  job" }, io())).toBe(0);
    expect(out).toHaveLength(2);
    const [, name, label, address] = HEADING.exec(out[0]!)!;
    expect(label).toBe("billing job");
    const key = /^PH_IDENTITY_KEY=(0x[0-9a-f]{64})$/.exec(out[1]!)![1]!;
    expect(addressOfKey(parsePrivateKey(key))).toBe(address);
    expect(err.join("\n")).toMatch(/Nothing was written/);
    expect(err.join("\n")).toContain(`ADMINS=${address}`);
    // Its bearers name their host (F3g): the interim warning is gone.
    expect(err.join("\n")).not.toContain("ten minutes");
    expect(fs.existsSync(home)).toBe(false);
    expect(fs.readdirSync(store)).toEqual([]);

    // The process it is given to acts as it, a Renown login or not.
    await login();
    vi.stubEnv("PH_IDENTITY_KEY", key);
    await runWhoami({ renownUrl: RENOWN }, print);
    // The login is there, overridden: not "(no Renown login)".
    expect(lines[0]).toBe(
      `${name} (PH_IDENTITY_KEY overrides the Renown login of 0x5aAe...eAed)`,
    );
    expect(lines.join("\n")).toContain("PH_IDENTITY_KEY (never written)");
    expect(fs.readdirSync(store)).toEqual([]);
  });

  it("makes a new key each time", () => {
    runIdentityNew({}, io());
    runIdentityNew({}, io());
    expect(out[1]).not.toBe(out[3]);
    expect(out[0]).toMatch(HEADING);
    expect(HEADING.exec(out[0]!)![2]).toBeUndefined();
  });

  it("saves it as an env file readable by its owner only, and never overwrites one", () => {
    const file = path.join(root, "secrets", "billing.env");
    expect(
      runIdentityNew(
        { label: "billing", save: file },
        { ...io(), now: () => new Date("2026-11-27T10:00:00Z") },
      ),
    ).toBe(0);
    const text = fs.readFileSync(file, "utf8");
    const key = parseEnv(text).PH_IDENTITY_KEY!;
    const address = addressOfKey(parsePrivateKey(key));
    expect(text.split("\n")[0]).toMatch(HEADING);
    expect(text).toContain("2026-11-27T10:00:00.000Z");
    expect(out.join("\n")).not.toContain(key);
    expect(out[0]).toBe(
      `Anonymous ${address.slice(0, 6)}...${address.slice(-4)} "billing": ${address}`,
    );
    if (process.platform === "win32") {
      expect(fileAccessList(file)).toHaveLength(1);
    } else {
      expect(fs.statSync(file).mode & 0o777).toBe(0o600);
    }

    out = [];
    err = [];
    expect(runIdentityNew({ save: file }, io())).toBe(1);
    expect(err[0]).toMatch(/exists: nothing was written/);
    expect(out).toEqual([]);
    expect(fs.readFileSync(file, "utf8")).toBe(text);
  });

  it("answers as JSON, with the key only when nothing is saved", () => {
    runIdentityNew({ label: "ci", json: true }, io());
    const printed = JSON.parse(out.join("\n")) as Record<string, string>;
    expect(printed).toMatchObject({ label: "ci", env: "PH_IDENTITY_KEY" });
    expect(addressOfKey(parsePrivateKey(printed.privateKey!))).toBe(
      printed.address,
    );
    expect(printed.name).toMatch(/^Anonymous 0x/);

    out = [];
    const file = path.join(root, "ci.env");
    runIdentityNew({ save: file, json: true }, io());
    const saved = JSON.parse(out.join("\n")) as Record<string, string>;
    expect(saved).toMatchObject({ file, env: "PH_IDENTITY_KEY" });
    expect(saved.privateKey).toBeUndefined();
  });
});

describe("logins per Renown", () => {
  /** A project whose powerhouse.config.json names `renownUrl`. */
  function projectAt(renownUrl: string) {
    const project = path.join(root, "project");
    fs.mkdirSync(project, { recursive: true });
    fs.writeFileSync(
      path.join(project, "powerhouse.config.json"),
      JSON.stringify({ auth: { admins: [], renown: { url: renownUrl } } }),
    );
    return project;
  }

  /** Every Renown withdraws whatever it is asked to. */
  const withdrawAll = () =>
    vi.stubGlobal("fetch", (input: string | URL) =>
      Promise.resolve(
        String(input).endsWith("/api/switchboard")
          ? Response.json({ endpoint: SWITCHBOARD })
          : Response.json({ data: { renown_revokeCredential: true } }),
      ),
    );

  it("ph login at a second Renown keeps the first", async () => {
    await login(RENOWN);
    await login(OTHER, BOB);
    expect(listLogins().map((l) => [l.renownUrl, l.address])).toEqual([
      [OTHER, BOB],
      [RENOWN, ADDRESS],
    ]);
    expect(otherLoginsLine(OTHER)).toBe(`Also logged in at: ${RENOWN}`);
    expect(otherLoginsLine(undefined)).toBe(
      `Also logged in at: ${OTHER}, ${RENOWN}`,
    );
  });

  it("ph whoami uses the project's Renown over PH_CONNECT_RENOWN_URL", async () => {
    await login(RENOWN);
    await login(OTHER, BOB);
    const project = projectAt(OTHER);
    vi.stubEnv("PH_CONNECT_RENOWN_URL", RENOWN);
    vi.spyOn(process, "cwd").mockReturnValue(project);

    await runWhoami({}, print);

    expect(lines).toContain(`  Address:  ${BOB}`);
    expect(lines).toContain(
      `  Renown:   ${OTHER} (from powerhouse.config.json)`,
    );
    expect(lines).toContain(
      `PH_CONNECT_RENOWN_URL names ${RENOWN}; this project uses ${OTHER}.`,
    );
    expect(
      lines.some((l) => l.startsWith(`Also logged in at: ${RENOWN}`)),
    ).toBe(true);
  });

  it("ph whoami and ph logout from a subfolder act on the project's Renown", async () => {
    await login(RENOWN);
    await login(OTHER, BOB);
    const project = projectAt(OTHER);
    const sub = path.join(project, "src", "deeper");
    fs.mkdirSync(sub, { recursive: true });
    vi.stubEnv("RENOWN_URL", RENOWN);
    vi.spyOn(process, "cwd").mockReturnValue(sub);

    await runWhoami({}, print);
    expect(lines[0]).toBe("Logged in with Renown as 0xfB69...d359");
    expect(lines).toContain(
      `  Renown:   ${OTHER} (from powerhouse.config.json)`,
    );
    // The project's hosts are found from there too.
    expect(lines).toContain(
      `This project's hosts (ph dev, ph run) are administered by your login at ${RENOWN} (0x5aAe...eAed), the Renown they check credentials at (RENOWN_URL): not the login above.`,
    );

    lines = [];
    withdrawAll();
    expect(await runLogout({}, print)).toBe(0);
    expect(lines[0]).toBe("Withdrew the login at Renown.");
    expect(listLogins().map((l) => l.renownUrl)).toEqual([RENOWN]);
  });

  it("ph whoami says which login administers this project's hosts when that is another", async () => {
    await login(RENOWN);
    await login(OTHER, BOB);
    // No auth.renown.url: `ph` uses PH_CONNECT_RENOWN_URL's login, a host the
    // login at RENOWN_URL, the Renown it checks credentials at.
    const project = path.join(root, "project");
    fs.mkdirSync(project, { recursive: true });
    const config = path.join(project, "powerhouse.config.json");
    fs.writeFileSync(config, "{}");
    vi.stubEnv("PH_CONNECT_RENOWN_URL", OTHER);
    vi.stubEnv("RENOWN_URL", RENOWN);
    vi.spyOn(process, "cwd").mockReturnValue(project);

    await runWhoami({}, print);

    expect(lines[0]).toBe("Logged in with Renown as 0xfB69...d359");
    expect(lines).toContain(
      `This project's hosts (ph dev, ph run) are administered by your login at ${RENOWN} (0x5aAe...eAed), the Renown they check credentials at (RENOWN_URL): not the login above.`,
    );

    // RENOWN_URL wins over auth.renown.url for a host, as for `ph` itself the
    // project's Renown wins: `ph` uses the login at OTHER, the host the one
    // at RENOWN_URL.
    lines = [];
    fs.writeFileSync(
      config,
      JSON.stringify({ auth: { admins: [], renown: { url: OTHER } } }),
    );
    vi.stubEnv("PH_CONNECT_RENOWN_URL", undefined);
    await runWhoami({}, print);
    expect(lines[0]).toBe("Logged in with Renown as 0xfB69...d359");
    expect(lines).toContain(
      `This project's hosts (ph dev, ph run) are administered by your login at ${RENOWN} (0x5aAe...eAed), the Renown they check credentials at (RENOWN_URL): not the login above.`,
    );

    // The project's .env, which the host loads, counts as RENOWN_URL too.
    lines = [];
    vi.stubEnv("RENOWN_URL", undefined);
    fs.writeFileSync(path.join(project, ".env"), `RENOWN_URL=${RENOWN}\n`);
    await runWhoami({}, print);
    expect(lines).toContain(
      `This project's hosts (ph dev, ph run) are administered by your login at ${RENOWN} (0x5aAe...eAed), the Renown they check credentials at (RENOWN_URL in .env): not the login above.`,
    );

    // Without RENOWN_URL, auth.renown.url: both are the same login, nothing to say.
    lines = [];
    fs.rmSync(path.join(project, ".env"));
    await runWhoami({}, print);
    expect(lines[0]).toBe("Logged in with Renown as 0xfB69...d359");
    expect(lines.some((l) => l.startsWith("This project's hosts"))).toBe(false);

    // The host's Renown holds no login of yours: whoami says so, and what to run.
    lines = [];
    fs.writeFileSync(config, "{}");
    vi.stubEnv("PH_CONNECT_RENOWN_URL", OTHER);
    await runWhoami({}, print);
    expect(lines[0]).toBe("Logged in with Renown as 0xfB69...d359");
    expect(lines).toContain(
      `This project's hosts (ph dev, ph run) count no login of yours as an administrator: they check credentials at ${DEFAULT_RENOWN_URL} (the default Renown), where you are not logged in. Run: ph login --renown-url ${DEFAULT_RENOWN_URL}`,
    );

    // Outside a project nothing is said of hosts.
    lines = [];
    vi.spyOn(process, "cwd").mockReturnValue(root);
    await runWhoami({}, print);
    expect(lines.some((l) => l.startsWith("This project's hosts"))).toBe(false);
  });

  it("ph logout with two logins and no choice refuses", async () => {
    await login(RENOWN);
    await login(OTHER, BOB);
    withdrawAll();

    expect(await runLogout({}, print)).toBe(1);

    expect(lines).toEqual([
      `You are logged in at ${OTHER}, ${RENOWN}. Choose one: ph logout --renown-url <url>, or ph logout --all.`,
    ]);
    expect(listLogins()).toHaveLength(2);
  });

  it("ph logout --all removes every login", async () => {
    await login(RENOWN);
    await login(OTHER, BOB);
    withdrawAll();

    expect(await runLogout({ all: true }, print)).toBe(0);

    expect(listLogins()).toEqual([]);
  });

  it("ph access-token names the Renown it needs", async () => {
    await login(RENOWN);
    const project = projectAt(OTHER);

    expect(
      notLoggedInLines(selectedRenown({ projectDir: project }, process.env)),
    ).toEqual([
      `Not logged in at ${OTHER}. Run: ph login --renown-url ${OTHER}`,
      `Also logged in at: ${RENOWN}`,
    ]);
  });

  it("never mints from another Renown's login left in the top-level slot", async () => {
    // A login at OTHER that an older ph left where every ph reads.
    const slot = loginPaths();
    fs.mkdirSync(path.dirname(slot.file), { recursive: true });
    fs.writeFileSync(
      slot.file,
      JSON.stringify({
        renownUrl: OTHER,
        user: {
          address: BOB,
          chainId: 1,
          networkId: "eip155",
          did: `did:pkh:eip155:1:${BOB.toLowerCase()}`,
          credential: {
            id: "urn:uuid:slot",
            expirationDate: new Date(Date.now() + 86_400_000).toISOString(),
          },
        },
      }),
    );
    vi.spyOn(process, "cwd").mockReturnValue(projectAt(DEFAULT_RENOWN_URL));
    noRenown();
    vi.resetModules();
    const { requireRenownLogin } = await import("../src/services/auth.js");

    await expect(requireRenownLogin()).rejects.toThrow(
      `Not logged in at ${DEFAULT_RENOWN_URL}.`,
    );
  });
});
