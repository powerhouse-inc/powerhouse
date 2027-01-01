// `ph migrate`'s identity step on a project as Powerhouse 6.3 left it. Renown
// is the test's in every case: the step's withdraw is a mock, and the global
// fetch refuses, so nothing reaches a real Renown.
import {
  credentialRecordId,
  readCredentialWithdrawal,
} from "@powerhousedao/shared/clis/credential-records";
import type { LoginFiles, WithdrawResult } from "@renown/sdk/identity";
import type { DelegationCredentialStatus } from "@renown/sdk/node";
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { migrate } from "../src/commands/migrate.js";
import {
  jsonLike,
  migrateIdentity,
  type IdentityStepIo,
} from "../src/services/migrate-identity.js";
import { resolveMigrateTarget, startMigrate } from "../src/services/migrate.js";

// The version step's: resolving a version asks the npm registry.
vi.mock("../src/services/migrate.js", () => ({
  resolveMigrateTarget: vi.fn(),
  startMigrate: vi.fn(),
}));

const here = path.dirname(fileURLToPath(import.meta.url));
const PH_CLI = path.resolve(here, "../dist/cli.mjs");
const RENOWN = "https://renown.test";
const PERSON = "0x5aAeb6053F3E94C9b9A09f33669435E7Ef1BeAed";
const OWNER = "0x1111111111111111111111111111111111111111";
const INSTANCE_DID = "did:key:zDnaeInstanceKey";
const AGENT_DID = "did:key:zDnaeAgentKey";

let root: string;
let project: string;
let ph: string;
let out: string[];
let withdrawn: { files: LoginFiles; renownUrl: string; keyPair?: unknown }[];
let answers: WithdrawResult[];
/** What Renown's read model answers, in turn; "active" when none is left. */
let checks: DelegationCredentialStatus[];
let checked: { files: LoginFiles; renownUrl: string }[];
let fetched: string[];
const STAGING = "https://renown-staging.vetra.io";
const LEGACY = "https://www.renown.id";

const credential = (sessionDid: string, days = 30) => ({
  id: `urn:uuid:${sessionDid.slice(-8)}`,
  issuer: {
    id: `did:pkh:eip155:1:${PERSON.toLowerCase()}`,
    ethereumAddress: PERSON,
  },
  credentialSubject: { id: sessionDid, app: "renown-app" },
  issuanceDate: new Date(Date.now() - 86_400_000).toISOString(),
  expirationDate: new Date(Date.now() + days * 86_400_000).toISOString(),
  proof: { type: "EthereumEip712Signature2021" },
});

/** A login as `ph login` wrote it before 6.4. */
const login = (sessionDid: string, days?: number) =>
  JSON.stringify({
    user: {
      address: PERSON,
      chainId: 1,
      networkId: "eip155",
      did: `did:pkh:eip155:1:${PERSON.toLowerCase()}`,
      credential: credential(sessionDid, days),
      profile: { username: "ada" },
    },
  });

function write(file: string, text: string) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}

/** The project as 6.3 left it: every item of the step present. */
function legacyProject() {
  write(path.join(ph, ".renown.json"), login(INSTANCE_DID));
  write(path.join(ph, ".keypair.json"), '{"instance":"key"}');
  write(path.join(ph, "vetra", "agent", ".renown.json"), login(AGENT_DID));
  write(path.join(ph, "vetra", "agent", ".keypair.json"), '{"agent":"key"}');
  write(path.join(ph, "preview-trusted-keys.json"), "{}");
  write(path.join(ph, "vetra", "preview-trusted-keys.json"), "{}");
  write(path.join(ph, ".owner.json"), JSON.stringify({ owner: OWNER }));
  write(path.join(ph, "reactor-storage", "keep.txt"), "the store");
  write(
    path.join(project, "powerhouse.config.json"),
    `${JSON.stringify(
      {
        documentModelsDir: "./document-models",
        auth: {
          enabled: true,
          ownerClaim: true,
          renown: { source: "kept", url: "https://renown.example" },
        },
      },
      null,
      2,
    )}\n`,
  );
  write(
    path.join(project, ".env"),
    "RENOWN_SOURCE=kept\nPORT=4001\nexport RESOLVE_CALLER_IDENTITY=true\n",
  );
  write(
    path.join(ph, "unsigned-writes", "4001.json"),
    JSON.stringify({
      version: 1,
      host: { port: 4001 },
      entries: [
        {
          reason: "host-built",
          field: "Mutation.renameDocument",
          caller: null,
          actions: ["SET_NAME"],
          count: 12,
        },
        {
          reason: "host-built",
          field: "Mutation.renameDocument",
          caller: { address: OWNER },
          actions: ["SET_NAME"],
          count: 3,
        },
        {
          reason: "unsigned-actions",
          field: "Mutation.mutateDocument",
          caller: null,
          actions: ["ADD_FILE"],
          count: 2,
        },
      ],
    }),
  );
}

/** Every file under `dir` with its contents, to tell a run that wrote nothing. */
function tree(dir: string): Record<string, string> {
  const files: Record<string, string> = {};
  for (const entry of fs.readdirSync(dir, {
    recursive: true,
    withFileTypes: true,
  })) {
    if (!entry.isFile()) continue;
    const file = path.join(entry.parentPath, entry.name);
    files[path.relative(dir, file)] = fs.readFileSync(file, "utf8");
  }
  return files;
}

function io(over: Partial<IdentityStepIo> = {}): IdentityStepIo {
  return {
    out: (line) => out.push(...line.split("\n")),
    env: { PH_IDENTITY_HOME: path.join(root, "home") },
    withdraw: (files, renownUrl, keyPair) => {
      withdrawn.push({ files, renownUrl, ...(keyPair ? { keyPair } : {}) });
      return Promise.resolve(answers.shift() ?? { status: "withdrawn" });
    },
    check: (files, renownUrl) => {
      checked.push({ files, renownUrl });
      return Promise.resolve(checks.shift() ?? "active");
    },
    envKey: () => Promise.resolve(undefined),
    // Each key file holds the key its login's credential names.
    keyDid: (file) =>
      Promise.resolve(file.includes("agent") ? AGENT_DID : INSTANCE_DID),
    gitTracked: () => [],
    ...over,
  };
}

const run = (dryRun: boolean, over?: Partial<IdentityStepIo>) =>
  migrateIdentity(
    {
      projectDir: project,
      dryRun,
      renownUrl: RENOWN,
      renownUrlFrom: "--renown-url",
    },
    io(over),
  );

const tombstoneOf = (sessionDid: string) =>
  readCredentialWithdrawal({
    dataDir: project,
    id: credentialRecordId({ address: PERSON, chainId: 1, sessionDid }),
  });

beforeEach(() => {
  root = fs.mkdtempSync(path.join(os.tmpdir(), "ph-migrate-identity-"));
  project = path.join(root, "project");
  ph = path.join(project, ".ph");
  fs.mkdirSync(project, { recursive: true });
  out = [];
  withdrawn = [];
  answers = [];
  checks = [];
  checked = [];
  fetched = [];
  vi.stubGlobal("fetch", (input: string | URL) => {
    fetched.push(String(input));
    return Promise.reject(new TypeError("no network in this test"));
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  fs.rmSync(root, { recursive: true, force: true });
});

describe("ph migrate's identity step", () => {
  it("in a dry run says what it would do, and asks and writes nothing", async () => {
    legacyProject();
    const before = tree(project);
    expect(await run(true)).toBe(0);
    expect(withdrawn).toEqual([]);
    expect(fetched).toEqual([]);
    expect(tree(project)).toEqual(before);
    const text = out.join("\n");
    expect(text).toMatch(/dry run: nothing is asked of Renown/);
    expect(text).toContain(
      `Would withdraw the project's Renown login of ada (${PERSON}) at ${RENOWN} with a bearer of .ph/.keypair.json`,
    );
    expect(text).toContain("Would withdraw Studio's agent login");
    expect(text).toContain("Would delete .ph/.owner.json");
    expect(text).toContain('"auth.renown.source", "auth.ownerClaim"');
    expect(text).toContain(
      "Would remove RENOWN_SOURCE, RESOLVE_CALLER_IDENTITY from .env",
    );
    expect(text).toContain("Would write .ph/.gitignore");
    expect(text).toContain("Would delete .ph/unsigned-writes.");
  });

  it("withdraws the old logins, removes what 6.4 reads no more, and keeps the switchboard's key", async () => {
    legacyProject();
    expect(await run(false)).toBe(0);
    const text = out.join("\n");

    // 1. The project's login: withdrawn with its own key, a tombstone, gone.
    expect(withdrawn).toEqual([
      {
        files: {
          file: path.join(ph, ".renown.json"),
          keypair: path.join(ph, ".keypair.json"),
        },
        renownUrl: RENOWN,
      },
      {
        files: {
          file: path.join(ph, "vetra", "agent", ".renown.json"),
          keypair: path.join(ph, "vetra", "agent", ".keypair.json"),
        },
        renownUrl: RENOWN,
      },
    ]);
    expect(fetched).toEqual([]);
    expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(false);
    expect(fs.readFileSync(path.join(ph, ".keypair.json"), "utf8")).toBe(
      '{"instance":"key"}',
    );
    const tombstone = readCredentialWithdrawal({
      dataDir: project,
      id: credentialRecordId({
        address: PERSON,
        chainId: 1,
        sessionDid: INSTANCE_DID,
      }),
    });
    expect(tombstone).toMatchObject({
      by: "command",
      address: PERSON.toLowerCase(),
      sessionDid: INSTANCE_DID,
      credential: { id: credential(INSTANCE_DID).id },
    });
    expect(text).toContain(
      ".ph/.keypair.json stays: it is this project's switchboard key",
    );
    expect(text).toContain("Run `ph login` in this project");

    // 2. The agent's folder and both trusted-key files.
    expect(fs.existsSync(path.join(ph, "vetra", "agent"))).toBe(false);
    expect(fs.existsSync(path.join(ph, "preview-trusted-keys.json"))).toBe(
      false,
    );
    expect(
      fs.existsSync(path.join(ph, "vetra", "preview-trusted-keys.json")),
    ).toBe(false);

    // 3. The owner claim, its address named for ADMINS.
    expect(fs.existsSync(path.join(ph, ".owner.json"))).toBe(false);
    expect(text).toContain(`ADMINS=${OWNER}`);

    // 4. The dead settings; the rest stays as it was.
    expect(
      JSON.parse(
        fs.readFileSync(path.join(project, "powerhouse.config.json"), "utf8"),
      ),
    ).toEqual({
      documentModelsDir: "./document-models",
      auth: { enabled: true, renown: { url: "https://renown.example" } },
    });
    expect(fs.readFileSync(path.join(project, ".env"), "utf8")).toBe(
      "PORT=4001\n",
    );

    // 5. .ph out of git.
    expect(fs.readFileSync(path.join(ph, ".gitignore"), "utf8")).toBe("*\n");

    // 6. Administration.
    expect(text).toContain("No administrator configured for deployments");

    // 7. The 6.3 record of unsigned writes: summed by code and field, gone.
    expect(text).toMatch(/recorded 17 unsigned write\(s\) in 1 file\(s\)/);
    expect(text).toMatch(/host-built\s+Mutation\.renameDocument\s+15/);
    expect(text).toMatch(/unsigned-actions\s+Mutation\.mutateDocument\s+2/);
    expect(fs.existsSync(path.join(ph, "unsigned-writes"))).toBe(false);

    // The store is not the step's.
    expect(fs.existsSync(path.join(ph, "reactor-storage", "keep.txt"))).toBe(
      true,
    );

    // A second run has nothing to do.
    out = [];
    withdrawn = [];
    expect(await run(false)).toBe(0);
    expect(out[0]).toBe("Identity step: nothing to do.");
    expect(withdrawn).toEqual([]);
  });

  it("keeps a login Renown refused to withdraw, says where to withdraw it, exits 1 and does the rest", async () => {
    legacyProject();
    answers = [
      {
        status: "refused",
        reason: "Forbidden: not the issuer",
        revokeUrl: `${RENOWN}/me`,
      },
    ];
    expect(await run(false)).toBe(1);
    const text = out.join("\n");
    expect(text).toContain(
      "Could not withdraw the project's Renown login of ada",
    );
    expect(text).toContain("Forbidden: not the issuer");
    expect(text).toContain(`Withdraw it with your wallet at ${RENOWN}/me`);
    expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(true);
    expect(
      readCredentialWithdrawal({
        dataDir: project,
        id: credentialRecordId({
          address: PERSON,
          chainId: 1,
          sessionDid: INSTANCE_DID,
        }),
      }),
    ).toBeUndefined();
    // The rest went on.
    expect(fs.existsSync(path.join(ph, "vetra", "agent"))).toBe(false);
    expect(fs.existsSync(path.join(ph, ".owner.json"))).toBe(false);
    expect(fs.existsSync(path.join(ph, "unsigned-writes"))).toBe(false);

    // Once Renown takes it, the next run finishes the item alone.
    out = [];
    expect(await run(false)).toBe(0);
    expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(false);
    expect(out.join("\n")).toContain("Withdrew the project's Renown login");
  });

  it("keeps the logins while Renown cannot be reached, and exits 1", async () => {
    legacyProject();
    answers = [
      { status: "unavailable", reason: "fetch failed" },
      { status: "unavailable", reason: "fetch failed" },
    ];
    expect(await run(false)).toBe(1);
    const text = out.join("\n");
    expect(text).toContain(
      `Could not withdraw the project's Renown login of ada (${PERSON}) at ${RENOWN}: fetch failed.`,
    );
    expect(text).toContain("Run `ph migrate --identity` again");
    expect(text).toContain(`${RENOWN}/me`);
    expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(true);
    expect(fs.existsSync(path.join(ph, "vetra", "agent", ".renown.json"))).toBe(
      true,
    );
    expect(text).not.toContain("Run `ph login` in this project");
  });

  it("deletes an expired login without asking Renown", async () => {
    write(path.join(ph, ".renown.json"), login(INSTANCE_DID, -1));
    expect(await run(false)).toBe(0);
    expect(withdrawn).toEqual([]);
    expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(false);
    expect(out.join("\n")).toMatch(
      /The project's Renown login of ada \(0x[0-9a-fA-F]{40}\) expired on [^:]+:\d\d:\d\d\.\d+Z: nothing to withdraw; kept its credential as a tombstone in \.ph\/credentials\/withdrawn\/ and deleted \.ph\/\.renown\.json\./,
    );
  });

  it("says which Renown it asks, and why", async () => {
    write(path.join(ph, ".renown.json"), login(INSTANCE_DID));
    write(path.join(ph, ".keypair.json"), '{"instance":"key"}');
    expect(await run(false)).toBe(0);
    expect(out).toContain(`  Asking Renown at ${RENOWN} (--renown-url).`);

    write(path.join(ph, ".renown.json"), login(INSTANCE_DID));
    out = [];
    await migrateIdentity(
      { projectDir: project, dryRun: true, renownUrl: RENOWN },
      io(),
    );
    expect(out.join("\n")).toMatch(
      /Would ask Renown at https:\/\/renown\.test \(the default, where `ph login` logged in before 6\.4; `--renown-url` names another\)\./,
    );
  });

  it("finishes a login withdrawn with the wallet since: Renown refuses the key, its read model says revoked", async () => {
    legacyProject();
    answers = [
      {
        status: "refused",
        reason: "Forbidden: not the issuer",
        revokeUrl: `${RENOWN}/me`,
      },
    ];
    checks = ["revoked"];
    expect(await run(false)).toBe(0);
    expect(checked).toEqual([
      {
        files: {
          file: path.join(ph, ".renown.json"),
          keypair: path.join(ph, ".keypair.json"),
        },
        renownUrl: RENOWN,
      },
    ]);
    expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(false);
    expect(tombstoneOf(INSTANCE_DID)).toMatchObject({ by: "command" });
    expect(out.join("\n")).toContain(
      `${RENOWN} withdrew the project's Renown login of ada (${PERSON}) already, so there was nothing to withdraw; kept its credential as a tombstone`,
    );
  });

  it("keeps a login Renown refuses while its read model holds it, and finishes once the wallet withdrew it", async () => {
    write(path.join(ph, ".renown.json"), login(INSTANCE_DID));
    write(path.join(ph, ".keypair.json"), '{"instance":"key"}');
    const refused: WithdrawResult = {
      status: "refused",
      reason: "Forbidden: not the issuer",
      revokeUrl: `${RENOWN}/me`,
    };
    answers = [refused];
    checks = ["active"];
    expect(await run(false)).toBe(1);
    expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(true);
    expect(out.join("\n")).toContain(
      `Withdraw it with your wallet at ${RENOWN}/me, then run \`ph migrate --identity\` again: it finds it withdrawn and finishes; or delete .ph/.renown.json once you have withdrawn it.`,
    );
    // Withdrawn with the wallet: the key is still refused, the read model says so.
    answers = [refused];
    checks = ["revoked"];
    out = [];
    expect(await run(false)).toBe(0);
    expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(false);
  });

  it("finishes a login whose key file is gone once Renown holds its credential no more", async () => {
    write(path.join(ph, ".renown.json"), login(INSTANCE_DID));
    for (const status of ["absent", "expired"] as const) {
      write(path.join(ph, ".renown.json"), login(INSTANCE_DID));
      answers = [
        {
          status: "unavailable",
          reason: `its session key ${path.join(ph, ".keypair.json")} is gone`,
          keyMissing: true,
        },
      ];
      // Never held here: the other known Renowns never held it either.
      checks = status === "absent" ? [status, "absent", "absent"] : [status];
      out = [];
      expect(await run(false)).toBe(0);
      expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(false);
      expect(out.join("\n")).toContain(
        status === "absent"
          ? `The project's Renown login of ada (${PERSON}) was never held at ${RENOWN}, and ${LEGACY} (where \`ph login\` logged in before 6.4) never held it, ${STAGING} (6.4's default Renown) never held it, so there was nothing to withdraw`
          : `${RENOWN} holds the project's Renown login of ada (${PERSON}) as expired`,
      );
    }
  });

  it("withdraws a login whose key file is gone with the PH_RENOWN_PRIVATE_KEY key its credential names", async () => {
    write(path.join(ph, ".renown.json"), login(INSTANCE_DID));
    const keyPair = { publicKey: { kty: "EC" }, privateKey: { kty: "EC" } };
    const asked: string[] = [];
    answers = [
      {
        status: "unavailable",
        reason: "its session key is gone",
        keyMissing: true,
      },
      { status: "withdrawn" },
    ];
    checks = ["active"];
    expect(
      await run(false, {
        envKey: (did) => {
          asked.push(did);
          return Promise.resolve(did === INSTANCE_DID ? keyPair : undefined);
        },
      }),
    ).toBe(0);
    expect(asked).toEqual([INSTANCE_DID]);
    expect(withdrawn.at(-1)).toMatchObject({ keyPair });
    expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(false);
    expect(out.join("\n")).toContain(
      "with the key in PH_RENOWN_PRIVATE_KEY, which its credential names",
    );
  });

  it("keeps a login whose key is gone and that Renown still holds, pointing to the wallet", async () => {
    write(path.join(ph, ".renown.json"), login(INSTANCE_DID));
    answers = [
      {
        status: "unavailable",
        reason: "its session key is gone",
        keyMissing: true,
      },
    ];
    checks = ["unknown"];
    expect(await run(false)).toBe(1);
    expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(true);
    const text = out.join("\n");
    expect(text).toContain(
      "If PH_RENOWN_PRIVATE_KEY holds its key, set it in the environment of `ph migrate` (ph-cli loads no .env) and run it again",
    );
    expect(text).toContain(
      `else withdraw it with your wallet at ${RENOWN}/me, then run \`ph migrate --identity\` again: it finds it withdrawn and finishes; or delete .ph/.renown.json once you have withdrawn it.`,
    );
  });

  it("asks the read model nothing while Renown cannot be reached", async () => {
    write(path.join(ph, ".renown.json"), login(INSTANCE_DID));
    write(path.join(ph, ".keypair.json"), '{"instance":"key"}');
    answers = [{ status: "unavailable", reason: "fetch failed" }];
    expect(await run(false)).toBe(1);
    expect(checked).toEqual([]);
    expect(out.join("\n")).toContain(
      `Run \`ph migrate --identity\` again once ${RENOWN} answers, or withdraw it with your wallet at ${RENOWN}/me`,
    );
  });

  it("asks the read model when Renown answered the withdraw otherwise, and finishes a login it withdrew", async () => {
    write(path.join(ph, ".renown.json"), login(INSTANCE_DID));
    write(path.join(ph, ".keypair.json"), '{"instance":"key"}');
    answers = [
      {
        status: "unavailable",
        reason: `${RENOWN} offers no withdraw`,
        answered: true,
      },
    ];
    checks = ["revoked"];
    expect(await run(false)).toBe(0);
    expect(checked.map((c) => c.renownUrl)).toEqual([RENOWN]);
    expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(false);
    expect(out.join("\n")).toContain(
      `${RENOWN} withdrew the project's Renown login of ada (${PERSON}) already`,
    );

    // While it still holds it: kept, with the wallet and the way out by hand,
    // said although nothing else is left to do.
    write(path.join(ph, ".renown.json"), login(INSTANCE_DID));
    answers = [
      { status: "unavailable", reason: "Internal error", answered: true },
    ];
    checks = ["active"];
    out = [];
    expect(await run(false)).toBe(1);
    expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(true);
    expect(out[0]).toBe("Identity step:");
    expect(out.join("\n")).toContain(
      `Run \`ph migrate --identity\` again later, or withdraw it with your wallet at ${RENOWN}/me, then run \`ph migrate --identity\` again: it finds it withdrawn and finishes; or delete .ph/.renown.json once you have withdrawn it.`,
    );
  });

  it("withdraws with the PH_RENOWN_PRIVATE_KEY key when Renown refuses a key file that is not the credential's", async () => {
    write(path.join(ph, ".renown.json"), login(INSTANCE_DID));
    write(path.join(ph, ".keypair.json"), '{"another":"key"}');
    const keyPair = { publicKey: { kty: "EC" }, privateKey: { kty: "EC" } };
    const refused: WithdrawResult = {
      status: "refused",
      reason: "Forbidden: not the issuer",
      revokeUrl: `${RENOWN}/me`,
    };
    const asked: string[] = [];
    const envKey = (did: string) => {
      asked.push(did);
      return Promise.resolve(did === INSTANCE_DID ? keyPair : undefined);
    };
    answers = [refused, { status: "withdrawn" }];
    checks = ["active"];
    expect(
      await run(false, {
        envKey,
        keyDid: () => Promise.resolve("did:key:zDnaeAnotherKey"),
      }),
    ).toBe(0);
    expect(asked).toEqual([INSTANCE_DID]);
    expect(withdrawn.at(-1)).toMatchObject({ renownUrl: RENOWN, keyPair });
    expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(false);
    expect(out.join("\n")).toContain(
      "with the key in PH_RENOWN_PRIVATE_KEY, which its credential names",
    );

    // The key file is the credential's own: a refusal is not retried.
    write(path.join(ph, ".renown.json"), login(INSTANCE_DID));
    answers = [refused];
    checks = ["active"];
    asked.length = 0;
    expect(await run(false, { envKey })).toBe(1);
    expect(asked).toEqual([]);
  });

  describe("at another Renown", () => {
    const legacyLogin = () => {
      write(path.join(ph, ".renown.json"), login(INSTANCE_DID));
      write(path.join(ph, ".keypair.json"), '{"instance":"key"}');
    };
    const runDefault = (over?: Partial<IdentityStepIo>) =>
      migrateIdentity(
        { projectDir: project, dryRun: false, renownUrl: LEGACY },
        io(over),
      );

    it("withdraws a login the first Renown never held at the known Renown that holds it", async () => {
      legacyLogin();
      // 6.3's `ph login` logged in at PH_CONNECT_RENOWN_URL, set in both places.
      write(
        path.join(project, ".env"),
        "PH_CONNECT_RENOWN_URL=https://renown.staging.test/\n",
      );
      answers = [{ status: "not-found" }, { status: "withdrawn" }];
      checks = ["absent", "active"];
      expect(
        await runDefault({
          env: {
            PH_IDENTITY_HOME: path.join(root, "home"),
            PH_CONNECT_RENOWN_URL: "https://renown.staging.test",
          },
        }),
      ).toBe(0);
      // Each known Renown once, the one asked first not again.
      expect(checked.map((c) => c.renownUrl)).toEqual([
        STAGING,
        "https://renown.staging.test",
      ]);
      expect(withdrawn.map((w) => w.renownUrl)).toEqual([
        LEGACY,
        "https://renown.staging.test",
      ]);
      expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(false);
      expect(tombstoneOf(INSTANCE_DID)).toMatchObject({ by: "command" });
      const text = out.join("\n");
      expect(text).toContain(
        `The project's Renown login of ada (${PERSON}) was never held at ${LEGACY}, but https://renown.staging.test (PH_CONNECT_RENOWN_URL, where 6.3's \`ph login\` logged in; PH_CONNECT_RENOWN_URL in .env) holds it: withdrawing it there.`,
      );
      expect(text).toContain(
        `Withdrew the project's Renown login of ada (${PERSON}) at https://renown.staging.test; kept its credential as a tombstone`,
      );
      expect(text).not.toContain("holds the project's Renown login of ada");
    });

    it("keeps the files when another known Renown does not answer, naming it and the command", async () => {
      legacyLogin();
      answers = [{ status: "not-found" }];
      checks = ["unknown", "absent"];
      expect(await run(false)).toBe(0);
      expect(checked.map((c) => c.renownUrl)).toEqual([LEGACY, STAGING]);
      expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(true);
      expect(tombstoneOf(INSTANCE_DID)).toBeUndefined();
      const text = out.join("\n");
      expect(text).toContain(
        `Kept .ph/.renown.json: the project's Renown login of ada (${PERSON}) was never held at ${RENOWN}, and ${LEGACY} (where \`ph login\` logged in before 6.4) did not answer whether it holds it.`,
      );
      expect(text).toContain(
        `Once ${LEGACY} answers, run \`ph migrate --identity --renown-url ${LEGACY}\`.`,
      );
      expect(text).not.toContain("Run `ph login` in this project");
    });

    it("finishes only when every known Renown holds it no more or never did", async () => {
      legacyLogin();
      answers = [{ status: "not-found" }];
      checks = ["absent", "revoked"];
      expect(await run(false)).toBe(0);
      expect(checked.map((c) => c.renownUrl)).toEqual([LEGACY, STAGING]);
      expect(withdrawn).toHaveLength(1);
      expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(false);
      expect(out.join("\n")).toContain(
        `The project's Renown login of ada (${PERSON}) was never held at ${RENOWN}, and ${LEGACY} (where \`ph login\` logged in before 6.4) never held it, ${STAGING} (6.4's default Renown) withdrew it already, so there was nothing to withdraw; kept its credential as a tombstone`,
      );
    });

    it("tries the PH_RENOWN_PRIVATE_KEY key at the Renown that holds a login whose key file is gone, before deleting anything", async () => {
      // A Cloud Studio: its key lived in PH_RENOWN_PRIVATE_KEY, never in a file.
      write(path.join(ph, ".renown.json"), login(INSTANCE_DID));
      const keyPair = { publicKey: { kty: "EC" }, privateKey: { kty: "EC" } };
      const keyGone: WithdrawResult = {
        status: "unavailable",
        reason: "its session key is gone",
        keyMissing: true,
      };
      let filesWhenWithdrawn: boolean | undefined;
      answers = [keyGone, keyGone];
      checks = ["absent", "active"];
      expect(
        await run(false, {
          envKey: (did) =>
            Promise.resolve(did === INSTANCE_DID ? keyPair : undefined),
          withdraw: (files, renownUrl, key) => {
            withdrawn.push({
              files,
              renownUrl,
              ...(key ? { keyPair: key } : {}),
            });
            if (key) filesWhenWithdrawn = fs.existsSync(files.file);
            return Promise.resolve(answers.shift() ?? { status: "withdrawn" });
          },
        }),
      ).toBe(0);
      expect(withdrawn.map((w) => [w.renownUrl, "keyPair" in w])).toEqual([
        [RENOWN, false],
        [LEGACY, false],
        [LEGACY, true],
      ]);
      expect(filesWhenWithdrawn).toBe(true);
      expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(false);
      expect(out.join("\n")).toContain(
        `Withdrew the project's Renown login of ada (${PERSON}) at ${LEGACY} with the key in PH_RENOWN_PRIVATE_KEY, which its credential names`,
      );
    });

    it("asks the project's own Renown (auth.renown.url, connect.renown.url) and withdraws a login held only there", async () => {
      legacyLogin();
      const PROJECT_RENOWN = "https://renown.project.test";
      const CONNECT_RENOWN = "https://renown.connect.test";
      write(
        path.join(project, "powerhouse.config.json"),
        JSON.stringify({
          auth: { renown: { url: `${PROJECT_RENOWN}/` } },
          connect: { renown: { url: CONNECT_RENOWN } },
        }),
      );
      // A dry run names them among the Renowns it would ask, once each.
      expect(await run(true)).toBe(0);
      expect(out.join("\n")).toContain(
        `If ${RENOWN} never held it, would ask the other Renowns it may have been made at: ${PROJECT_RENOWN} (the project's Renown, auth.renown.url in powerhouse.config.json), ${CONNECT_RENOWN} (connect.renown.url in powerhouse.config.json), ${LEGACY} (where \`ph login\` logged in before 6.4), ${STAGING} (6.4's default Renown).`,
      );

      // Made at the project's Renown: asked first among the others, it holds
      // it, so it is withdrawn there and not deleted as held nowhere.
      out = [];
      answers = [{ status: "not-found" }, { status: "withdrawn" }];
      checks = ["active"];
      expect(await run(false)).toBe(0);
      expect(checked.map((c) => c.renownUrl)).toEqual([PROJECT_RENOWN]);
      expect(withdrawn.map((w) => w.renownUrl)).toEqual([
        RENOWN,
        PROJECT_RENOWN,
      ]);
      expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(false);
      expect(tombstoneOf(INSTANCE_DID)).toMatchObject({ by: "command" });
      const text = out.join("\n");
      expect(text).toContain(
        `The project's Renown login of ada (${PERSON}) was never held at ${RENOWN}, but ${PROJECT_RENOWN} (the project's Renown, auth.renown.url in powerhouse.config.json) holds it: withdrawing it there.`,
      );
      expect(text).toContain(
        `Withdrew the project's Renown login of ada (${PERSON}) at ${PROJECT_RENOWN}; kept its credential as a tombstone`,
      );
    });

    it("keeps a login only a Renown the project's files name says is gone, and takes its word with --renown-url", async () => {
      legacyLogin();
      const PROJECT_RENOWN = "https://renown.project.test";
      write(
        path.join(project, "powerhouse.config.json"),
        JSON.stringify({ auth: { renown: { url: PROJECT_RENOWN } } }),
      );
      // A dry run says whose word settles it, and whose only adds a Renown to withdraw at.
      expect(await run(true)).toBe(0);
      expect(out.join("\n")).toContain(
        `${STAGING} (6.4's default Renown). A revoked or expired answer settles it from ${RENOWN}, ${LEGACY}, ${STAGING} only, Renowns you configured yourself; ${PROJECT_RENOWN} (named by this project's powerhouse.config.json) would only withdraw a login it holds.`,
      );

      // Revoked at the project's Renown, never held by the user's own: kept, a finding.
      out = [];
      answers = [{ status: "not-found" }];
      checks = ["revoked", "absent", "absent"];
      expect(await run(false)).toBe(0);
      expect(checked.map((c) => c.renownUrl)).toEqual([
        PROJECT_RENOWN,
        LEGACY,
        STAGING,
      ]);
      expect(withdrawn.map((w) => w.renownUrl)).toEqual([RENOWN]);
      expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(true);
      expect(tombstoneOf(INSTANCE_DID)).toBeUndefined();
      let text = out.join("\n");
      expect(text).toContain(
        `Kept .ph/.renown.json: the project's Renown login of ada (${PERSON}) was never held at ${RENOWN}, and ${PROJECT_RENOWN} (named by this project's powerhouse.config.json) says the login is revoked; only Renowns you configured yourself can settle that.`,
      );
      expect(text).toContain(
        `  Run \`ph migrate --identity --renown-url ${PROJECT_RENOWN}\` to take its word, or withdraw it with your wallet at ${PROJECT_RENOWN}/me and delete .ph/.renown.json.`,
      );
      expect(text).not.toContain("nothing to withdraw");
      expect(text).not.toContain("Run `ph login` in this project");

      // Named with --renown-url, it is the user's own: its word finishes the item.
      out = [];
      withdrawn = [];
      checked = [];
      answers = [
        {
          status: "refused",
          reason: "Forbidden: not the issuer",
          revokeUrl: `${PROJECT_RENOWN}/me`,
        },
      ];
      checks = ["revoked"];
      expect(
        await migrateIdentity(
          {
            projectDir: project,
            dryRun: false,
            renownUrl: PROJECT_RENOWN,
            renownUrlFrom: "--renown-url",
          },
          io(),
        ),
      ).toBe(0);
      expect(checked.map((c) => c.renownUrl)).toEqual([PROJECT_RENOWN]);
      expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(false);
      expect(tombstoneOf(INSTANCE_DID)).toMatchObject({ by: "command" });
      text = out.join("\n");
      expect(text).toContain(
        `${PROJECT_RENOWN} withdrew the project's Renown login of ada (${PERSON}) already, so there was nothing to withdraw; kept its credential as a tombstone`,
      );

      // A Renown the user configured themself says so as well: settled, the project's named with it.
      legacyLogin();
      out = [];
      withdrawn = [];
      checked = [];
      answers = [{ status: "not-found" }];
      checks = ["revoked", "absent", "expired"];
      expect(await run(false)).toBe(0);
      expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(false);
      expect(out.join("\n")).toContain(
        `${PROJECT_RENOWN} (the project's Renown, auth.renown.url in powerhouse.config.json) withdrew it already, ${LEGACY} (where \`ph login\` logged in before 6.4) never held it, ${STAGING} (6.4's default Renown) holds it as expired, so there was nothing to withdraw`,
      );
    });

    it("asks the Renown a login file records alone, and names no other", async () => {
      const RECORDED = "https://renown.recorded.test";
      const stored = JSON.parse(login(INSTANCE_DID)) as Record<string, unknown>;
      stored.renownUrl = `${RECORDED}/`;
      const recordedLogin = () => {
        write(path.join(ph, ".renown.json"), JSON.stringify(stored));
        write(path.join(ph, ".keypair.json"), '{"instance":"key"}');
      };
      recordedLogin();

      // A dry run names the recorded Renown, not --renown-url's or the others.
      expect(await run(true)).toBe(0);
      let text = out.join("\n");
      expect(text).toContain(
        `  Would ask Renown at ${RECORDED} (recorded in .ph/.renown.json as the Renown it was made at).`,
      );
      expect(text).toContain(
        `Would withdraw the project's Renown login of ada (${PERSON}) at ${RECORDED} with a bearer of .ph/.keypair.json`,
      );
      expect(text).not.toContain("would ask the other Renowns");
      expect(text).not.toContain(RENOWN);

      // Withdrawn there, with no other Renown asked.
      out = [];
      expect(await run(false)).toBe(0);
      expect(withdrawn.map((w) => w.renownUrl)).toEqual([RECORDED]);
      expect(checked).toEqual([]);
      expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(false);
      text = out.join("\n");
      expect(text).toContain(`  Asking Renown at ${RECORDED} (recorded in`);
      expect(text).toContain(
        `Withdrew the project's Renown login of ada (${PERSON}) at ${RECORDED}; kept its credential as a tombstone`,
      );
      expect(text).not.toContain(RENOWN);

      // "Not found" there: its own read model settles it, the others are not
      // asked, and the lines name no Renown that was not.
      recordedLogin();
      out = [];
      withdrawn = [];
      answers = [{ status: "not-found" }];
      checks = ["revoked"];
      expect(await run(false)).toBe(0);
      expect(checked.map((c) => c.renownUrl)).toEqual([RECORDED]);
      expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(false);
      text = out.join("\n");
      expect(text).toContain(
        `${RECORDED} withdrew the project's Renown login of ada (${PERSON}) already, so there was nothing to withdraw; kept its credential as a tombstone`,
      );
      for (const other of [RENOWN, LEGACY, STAGING]) {
        expect(text).not.toContain(other);
      }

      // Absent from its read model too: gone, with the same silence.
      recordedLogin();
      out = [];
      answers = [{ status: "not-found" }];
      checks = ["absent"];
      expect(await run(false)).toBe(0);
      expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(false);
      expect(out.join("\n")).toContain(
        `The project's Renown login of ada (${PERSON}) is held no more at ${RECORDED}, where it was made, so there was nothing to withdraw`,
      );

      // Its read model still holds it: the files stay, the wallet is named.
      recordedLogin();
      out = [];
      answers = [{ status: "not-found" }];
      checks = ["active"];
      expect(await run(false)).toBe(1);
      expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(true);
      text = out.join("\n");
      expect(text).toContain(
        `Could not withdraw the project's Renown login of ada (${PERSON}): ${RECORDED} answers that it holds no such credential, yet its read model holds it.`,
      );
      expect(text).toContain(`Withdraw it with your wallet at ${RECORDED}/me`);
    });

    it("keeps a login that records a Renown URL it cannot read, asking no Renown", async () => {
      const stored = JSON.parse(login(INSTANCE_DID)) as Record<string, unknown>;
      stored.renownUrl = "ftp://renown.recorded.test";
      write(path.join(ph, ".renown.json"), JSON.stringify(stored));
      write(path.join(ph, ".keypair.json"), '{"instance":"key"}');

      // A dry run and a run alike: a finding, nothing asked anywhere, exit 0.
      for (const dryRun of [true, false]) {
        out = [];
        expect(await run(dryRun)).toBe(0);
        expect(withdrawn).toEqual([]);
        expect(checked).toEqual([]);
        expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(true);
        const text = out.join("\n");
        expect(text).toContain(
          `Kept .ph/.renown.json: the project's Renown login of ada (${PERSON}) records a Renown URL this version cannot read: ftp://renown.recorded.test. Withdraw it with your wallet at that Renown's /me page, then delete .ph/.renown.json.`,
        );
        expect(text).not.toContain("Renown at");
        for (const other of [RENOWN, LEGACY, STAGING]) {
          expect(text).not.toContain(other);
        }
      }

      // Expired, nothing is asked anyway: deleted as before.
      const expired = JSON.parse(login(INSTANCE_DID, -1)) as Record<
        string,
        unknown
      >;
      expired.renownUrl = "ftp://renown.recorded.test";
      write(path.join(ph, ".renown.json"), JSON.stringify(expired));
      out = [];
      expect(await run(false)).toBe(0);
      expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(false);
      expect(out.join("\n")).toContain("nothing to withdraw");
    });

    it("counts one Renown spelled two ways once", async () => {
      legacyLogin();
      write(
        path.join(project, "powerhouse.config.json"),
        JSON.stringify({ auth: { renown: { url: `${LEGACY}/` } } }),
      );
      answers = [{ status: "not-found" }];
      checks = ["absent", "absent"];
      expect(
        await run(false, {
          env: {
            PH_IDENTITY_HOME: path.join(root, "home"),
            PH_CONNECT_RENOWN_URL: `${STAGING}/`,
          },
        }),
      ).toBe(0);
      expect(checked.map((c) => c.renownUrl)).toEqual([LEGACY, STAGING]);
      expect(out.join("\n")).toContain(
        `${LEGACY} (the project's Renown, auth.renown.url in powerhouse.config.json; where \`ph login\` logged in before 6.4) never held it, ${STAGING} (6.4's default Renown; PH_CONNECT_RENOWN_URL, where 6.3's \`ph login\` logged in) never held it`,
      );
    });

    it("keeps a login that names no credential when another known Renown holds it", async () => {
      const stored = JSON.parse(login(INSTANCE_DID)) as {
        user: { credential: { id?: string } };
      };
      delete stored.user.credential.id;
      write(path.join(ph, ".renown.json"), JSON.stringify(stored));
      checks = ["absent", "absent", "active"];
      expect(await run(false)).toBe(0);
      expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(true);
      const text = out.join("\n");
      expect(text).toContain(
        `names no credential, so nothing withdraws it here, and ${STAGING} (6.4's default Renown) holds it.`,
      );
      expect(text).toContain(`Withdraw it with your wallet at ${STAGING}/me`);
    });
  });

  it("keeps a login that names no credential and points to the wallet, unless Renown holds it no more", async () => {
    const noId = () => {
      const stored = JSON.parse(login(INSTANCE_DID)) as {
        user: { credential: { id?: string } };
      };
      delete stored.user.credential.id;
      write(path.join(ph, ".renown.json"), JSON.stringify(stored));
    };
    noId();
    checks = ["active"];
    expect(await run(false)).toBe(0);
    expect(withdrawn).toEqual([]);
    expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(true);
    const text = out.join("\n");
    expect(text).toContain(
      "Kept .ph/.renown.json: the project's Renown login of ada",
    );
    expect(text).toContain(`Withdraw it with your wallet at ${RENOWN}/me`);
    expect(text).not.toContain("Run `ph login` in this project");

    checks = ["revoked"];
    out = [];
    expect(await run(false)).toBe(0);
    expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(false);
  });

  it("withdraws a login whose stored credential names no issuer without failing after it", async () => {
    const stored = JSON.parse(login(INSTANCE_DID)) as {
      user: { credential: { issuer?: unknown } };
    };
    delete stored.user.credential.issuer;
    write(path.join(ph, ".renown.json"), JSON.stringify(stored));
    expect(await run(false)).toBe(0);
    expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(false);
    expect(out.join("\n")).toContain(
      `Withdrew the project's Renown login of ada (${PERSON}) at ${RENOWN}; deleted .ph/.renown.json.`,
    );
  });

  it("keeps powerhouse.config.json's own layout when it removes a setting", async () => {
    const config = [
      "{",
      '\t"documentModelsDir": "./document-models",',
      '\t"auth": {',
      '\t\t"enabled": true,',
      '\t\t"ownerClaim": true',
      "\t}",
      "}",
      "",
    ].join("\r\n");
    write(path.join(project, "powerhouse.config.json"), config);
    expect(await run(false)).toBe(0);
    expect(
      fs.readFileSync(path.join(project, "powerhouse.config.json"), "utf8"),
    ).toBe(
      [
        "{",
        '\t"documentModelsDir": "./document-models",',
        '\t"auth": {',
        '\t\t"enabled": true',
        "\t}",
        "}",
        "",
      ].join("\r\n"),
    );
    expect(jsonLike('{"a":1}', { b: 2 })).toBe('{"b":2}');
    expect(jsonLike('{\n    "a": 1\n}\n', { b: 2 })).toBe('{\n    "b": 2\n}\n');
  });

  it("removes nothing that holds the identity home", async () => {
    legacyProject();
    const home = path.join(ph, "vetra", "agent", "identities");
    fs.mkdirSync(home, { recursive: true });
    expect(await run(false, { env: { PH_IDENTITY_HOME: home } })).toBe(0);
    expect(fs.existsSync(home)).toBe(true);
    expect(fs.existsSync(path.join(ph, "vetra", "agent", ".renown.json"))).toBe(
      true,
    );
    expect(out.join("\n")).toContain(
      `Kept .ph/vetra/agent: it holds the identity home ${home} (PH_IDENTITY_HOME)`,
    );
    // The rest went on.
    expect(fs.existsSync(path.join(ph, ".renown.json"))).toBe(false);
    expect(fs.existsSync(path.join(ph, ".owner.json"))).toBe(false);
  });

  it("outside a project acts on PH_USER_DATA_DIR's .ph alone, and refuses without it", async () => {
    await expect(
      migrateIdentity({ dryRun: false, renownUrl: RENOWN }, io()),
    ).rejects.toThrow(/acts on a project/);
    const dataDir = path.join(root, "data");
    write(
      path.join(dataDir, ".ph", ".owner.json"),
      JSON.stringify({ owner: OWNER }),
    );
    expect(
      await migrateIdentity(
        { dryRun: false, renownUrl: RENOWN },
        io({
          env: {
            PH_IDENTITY_HOME: path.join(root, "home"),
            PH_USER_DATA_DIR: dataDir,
          },
        }),
      ),
    ).toBe(0);
    expect(fs.existsSync(path.join(dataDir, ".ph", ".owner.json"))).toBe(false);
    expect(out.join("\n")).toContain("Deleted .ph/.owner.json");
  });

  it("reports the host files' dead settings by line, and the .ph files git tracks", async () => {
    write(
      path.join(project, "hosts", "switchboard", "host.js"),
      [
        "export default {",
        "  config: { switchboard: { auth: { ownerClaim: true,",
        '    renown: { source: "kept" } } } },',
        "};",
      ].join("\n"),
    );
    fs.mkdirSync(ph, { recursive: true });
    write(path.join(ph, ".gitignore"), "*\n");
    expect(
      await run(false, { gitTracked: () => [".keypair.json", ".gitignore"] }),
    ).toBe(0);
    const text = out.join("\n");
    expect(text).toContain(
      "hosts/switchboard/host.js:2: auth.ownerClaim is no longer read; remove it.",
    );
    expect(text).toContain(
      "hosts/switchboard/host.js:3: auth.renown.source (RENOWN_SOURCE) is no longer read; remove it.",
    );
    expect(text).toContain("git tracks 1 file(s) in .ph");
    expect(text).toContain("git rm -r --cached .ph");
    // The host file itself is the person's to edit.
    expect(
      fs.readFileSync(
        path.join(project, "hosts", "switchboard", "host.js"),
        "utf8",
      ),
    ).toContain("ownerClaim");
  });

  it("names who administers the host over HTTP", async () => {
    write(path.join(project, ".env"), `ADMINS=${OWNER}\n`);
    await run(false, {
      env: { PH_IDENTITY_HOME: path.join(root, "home"), ADMINS: PERSON },
    });
    expect(out.at(-1)).toBe(
      `  Administered over HTTP by ADMINS: ${PERSON}; ADMINS in .env: ${OWNER}, and by whoever runs the host.`,
    );
  });
});

describe("ph migrate --identity", () => {
  const cli = (args: string[]) => {
    const env: Record<string, string | undefined> = {
      ...process.env,
      PH_IDENTITY_HOME: path.join(root, "home"),
      PH_NO_TELEMETRY: "1",
      BROWSER: "none",
    };
    delete env.PH_USER_DATA_DIR;
    delete env.PH_CALLER_CWD;
    return spawnSync(process.execPath, [PH_CLI, "migrate", ...args], {
      cwd: project,
      encoding: "utf8",
      windowsHide: true,
      timeout: 60_000,
      env,
    });
  };

  it("runs the identity step alone, and honours --dry-run", () => {
    write(path.join(project, "package.json"), '{"name":"legacy"}');
    legacyProject();
    const before = tree(project);
    const result = cli(["--identity", "--dry-run"]);
    expect(result.status, result.stderr).toBe(0);
    expect(result.stdout).toContain("Identity step (dry run");
    expect(result.stdout).toContain(
      "Would withdraw the project's Renown login",
    );
    expect(tree(project)).toEqual(before);
  }, 60_000);

  it("takes an http: or https: URL for --renown-url, and says so otherwise", () => {
    write(path.join(project, "package.json"), '{"name":"legacy"}');
    legacyProject();
    const before = tree(project);
    for (const url of ["www.renown.id", "ftp://renown.test"]) {
      const result = cli(["--identity", "--renown-url", url]);
      expect(result.status).toBe(1);
      expect(result.stderr).toContain(
        `--renown-url takes the http: or https: URL of a Renown, such as https://www.renown.id; "${url}" is none.`,
      );
      expect(result.stderr).not.toMatch(/\n\s+at /);
    }
    expect(tree(project)).toEqual(before);
  }, 60_000);

  it("takes no version and no other step", () => {
    write(path.join(project, "package.json"), '{"name":"legacy"}');
    write(path.join(project, "powerhouse.config.json"), "{}");
    const result = cli(["--identity", "dev"]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("--identity runs the identity step alone");
  }, 60_000);

  it("stops outside a Powerhouse project, touching nothing there", () => {
    write(path.join(project, ".env"), "RENOWN_SOURCE=kept\n");
    write(path.join(ph, ".owner.json"), JSON.stringify({ owner: OWNER }));
    const before = tree(project);
    const result = cli(["--identity"]);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain("not in a Powerhouse project");
    expect(tree(project)).toEqual(before);
  }, 60_000);
});

describe("ph migrate with a version", () => {
  it("checks the version before the identity step withdraws anything", async () => {
    write(path.join(project, "package.json"), '{"name":"legacy"}');
    legacyProject();
    const before = tree(project);
    vi.mocked(resolveMigrateTarget).mockRejectedValueOnce(
      new Error('Failed to resolve "x" from the npm registry'),
    );
    const cwd = vi.spyOn(process, "cwd").mockReturnValue(project);
    const exit = vi.spyOn(process, "exit").mockImplementation((code) => {
      throw new Error(`exit ${String(code)}`);
    });
    try {
      await expect(
        migrate.handler({
          versionPositional: undefined,
          version: "x",
          force: undefined,
          debug: undefined,
          subgraphs: undefined,
          subgraph: [],
          documentModels: undefined,
          documentModel: [],
          renameConflictingTypes: undefined,
          strictResolvers: undefined,
          json: undefined,
          expectPlan: undefined,
          indexMappings: undefined,
          identity: undefined,
          renownUrl: RENOWN,
          dryRun: undefined,
        }),
      ).rejects.toThrow(/Failed to resolve "x"/);
    } finally {
      cwd.mockRestore();
      exit.mockRestore();
    }
    expect(tree(project)).toEqual(before);
    expect(fetched).toEqual([]);
    expect(vi.mocked(startMigrate)).not.toHaveBeenCalled();
  });
});
