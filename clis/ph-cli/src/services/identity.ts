import {
  addressOfKey,
  askPassword,
  canonicalRenownUrl,
  changePseudonymPassword,
  generatePrivateKey,
  identityDataDir,
  type IdentityInfo,
  IDENTITY_KEY_ENV,
  isGlobalProject,
  listLogins,
  type LoginInfo,
  projectRenownUrl,
  pseudonymLabel,
  readActiveIdentity,
  readLogin,
  readPseudonym,
  sameRenown,
  type SelectedRenown,
  selectedRenown,
  type StoredLogin,
} from "@powerhousedao/shared/clis/identity";
import { DEFAULT_RENOWN_URL } from "@powerhousedao/shared/constants";
import {
  createOwnerOnlyFile,
  NotOwnerOnlyError,
} from "@powerhousedao/shared/clis/owner-only";
import type { LoginFiles, WithdrawResult } from "@renown/sdk/identity";
import type { DelegationCredentialStatus } from "@renown/sdk/node";
import fs from "node:fs";
import path from "node:path";
import {
  envValue,
  goneWords,
  knownRenowns,
  whereHeld,
} from "./migrate-identity.js";

/**
 * `ph whoami`, `ph logout` and `ph identity`: who acts here, the Renown login
 * in the home folder, the pseudonym when nobody is logged in, and new
 * identities for services (`ph identity new`).
 */

type Print = (line: string) => void;

function keyLine(info: IdentityInfo): string {
  switch (info.source) {
    case "env":
      return `${IDENTITY_KEY_ENV} (never written)`;
    case "data-folder":
      return `${info.file} (this store's own)`;
    default:
      return `${info.file} (copied into this store at its first signature)`;
  }
}

/**
 * What `ph whoami` prints for `info`; `login` is the home's Renown login,
 * which `PH_IDENTITY_KEY` overrides when both are there.
 */
export function describeIdentity(
  info: IdentityInfo | undefined,
  login: LoginInfo | undefined = undefined,
  /** Where the choice of the login's Renown came from, for `Renown:`. */
  renownSource?: string,
): string[] {
  if (!info) {
    return [
      "Nobody yet: no Renown login, and no pseudonym on this computer.",
      "A pseudonym is made, readable by you only, when something must be signed here.",
      "`ph login` logs in with Renown.",
    ];
  }
  if (info.kind === "renown") {
    const login = info.renown!;
    if (login.expired) {
      return [
        `Your Renown login as ${login.label} expired on ${login.expiresAt}.`,
        "Nothing signs with it: run `ph login` again, or `ph logout` to act as your pseudonym.",
      ];
    }
    return [
      `Logged in with Renown as ${login.label}`,
      `  Address:  ${login.address}`,
      ...(login.expiresAt ? [`  Expires:  ${login.expiresAt}`] : []),
      ...(login.renownUrl || renownSource
        ? [
            `  Renown:   ${login.renownUrl ?? DEFAULT_RENOWN_URL}${renownSource ? ` (from ${renownSource})` : ""}`,
          ]
        : []),
      `  Login:    ${login.file}`,
    ];
  }
  const overridden = info.source === "env" && login !== undefined;
  return [
    overridden
      ? `${info.label} (${IDENTITY_KEY_ENV} overrides the Renown login of ${login.label})`
      : `${info.label} (no Renown login)`,
    `  Address:  ${info.address}`,
    `  Key:      ${keyLine(info)}`,
    `  Password: ${info.encrypted ? "yes" : "no"}`,
    ...(info.differsFromHome
      ? [
          `  Your default pseudonym is ${pseudonymLabel(info.differsFromHome)}; this store keeps its own, which wrote its documents.`,
        ]
      : []),
  ];
}

/** A login `ph login` wrote into the project before 6.4: no longer read. */
export function projectLoginNotice(dataDir: string): string | undefined {
  const file = path.join(dataDir, ".ph", ".renown.json");
  try {
    const stored = JSON.parse(fs.readFileSync(file, "utf8")) as {
      user?: unknown;
    };
    if (!stored.user) return undefined;
  } catch {
    return undefined;
  }
  return `This project holds a login from before 6.4 in ${file}. It is no longer read; the upgrade step withdraws and removes it.`;
}

/** `Also logged in at: A, B` for the logins at Renowns other than `except`. */
export function otherLoginsLine(
  except: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
  withLabels = false,
): string | undefined {
  const others = listLogins(env).filter(
    (login) => !except || !sameRenown(login.renownUrl, except),
  );
  if (!others.length) return undefined;
  const names = others.map((login) =>
    withLabels ? `${login.renownUrl} (${login.label})` : login.renownUrl,
  );
  return `Also logged in at: ${names.join(", ")}`;
}

/** What a command that needs a login says when the selected one is missing. */
export function notLoggedInLines(
  selected: SelectedRenown,
  env: NodeJS.ProcessEnv = process.env,
): string[] {
  const logins = listLogins(env);
  if (selected.url) {
    const also = otherLoginsLine(selected.url, env);
    return [
      `Not logged in at ${selected.url}. Run: ph login --renown-url ${selected.url}`,
      ...(also ? [also] : []),
    ];
  }
  if (!logins.length) return ["Not logged in. Run: ph login"];
  return [
    `You are logged in at ${logins.map((login) => login.renownUrl).join(", ")}, and nothing says which one this command uses.`,
    "Run it in a project whose powerhouse.config.json names one (auth.renown.url), or set PH_CONNECT_RENOWN_URL.",
  ];
}

/**
 * The Renown a host of the project checks credentials at, which decides whose
 * login administers it (reactor-api's operator set reads the OS user's login
 * there): `auth.renown.url`, else `RENOWN_URL` (the environment, then the
 * project's `.env`, which the host loads), else the default.
 */
function hostRenown(
  projectDir: string,
  env: NodeJS.ProcessEnv,
): { url: string; from: string } {
  const configured = projectRenownUrl(projectDir);
  if (configured) return { url: configured, from: "auth.renown.url" };
  const candidates: [string | undefined, string][] = [
    [env.RENOWN_URL, "RENOWN_URL"],
    [
      envValue(path.join(projectDir, ".env"), "RENOWN_URL"),
      "RENOWN_URL in .env",
    ],
  ];
  for (const [value, from] of candidates) {
    if (!value?.trim()) continue;
    try {
      return { url: canonicalRenownUrl(value), from };
    } catch {
      // An unusable value names no Renown.
    }
  }
  return { url: DEFAULT_RENOWN_URL, from: "the default Renown" };
}

/**
 * `ph whoami` in a project: which login administers the project's hosts (the
 * one at the Renown they check credentials at), when that is not the login
 * `shown`, the one `ph` commands use here. Undefined outside a project, and
 * when both are the same login (or there is neither).
 */
export function hostLoginLine(
  projectDir: string,
  shown: LoginInfo | undefined,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  if (
    isGlobalProject(projectDir) ||
    !fs.existsSync(path.join(projectDir, "powerhouse.config.json"))
  ) {
    return undefined;
  }
  const host = hostRenown(projectDir, env);
  const login = readLogin(env, undefined, { renownUrl: host.url });
  if (login?.file === shown?.file) return undefined;
  const hosts = "This project's hosts (ph dev, ph run)";
  if (login) {
    return `${hosts} are administered by your login at ${host.url} (${login.label}), the Renown they check credentials at (${host.from})${shown ? ": not the login above" : ""}.`;
  }
  return `${hosts} count no login of yours as an administrator: they check credentials at ${host.url} (${host.from}), where you are not logged in. Run: ph login --renown-url ${host.url}`;
}

/** Where the choice of Renown came from, as `ph whoami` names it. */
function sourceName(selected: SelectedRenown, env: NodeJS.ProcessEnv): string {
  switch (selected.source) {
    case "argument":
      return "--renown-url";
    case "project":
      return "powerhouse.config.json";
    case "env":
      return "PH_CONNECT_RENOWN_URL";
    case "none":
      return listLogins(env).length === 1
        ? "the only login"
        : "the default Renown";
  }
}

export async function runWhoami(
  args: { json?: boolean; check?: boolean; renownUrl?: string },
  print: Print = console.log,
): Promise<number> {
  const dataDir = identityDataDir();
  const projectDir = process.cwd();
  const env = process.env;
  const select = {
    ...(args.renownUrl ? { renownUrl: args.renownUrl } : {}),
    projectDir,
  };
  const selected = selectedRenown(select, env);
  let info = readActiveIdentity({ dataDir, ...select });
  let checked: "valid" | "withdrawn" | undefined;
  if (args.check && info?.kind === "renown" && !info.renown!.expired) {
    const { homeLoginRenown } = await import("@renown/sdk/identity");
    // Revalidation, at the login's own Renown, logs out a login it no longer knows.
    const renown = await homeLoginRenown({
      ...(args.renownUrl ? { baseUrl: args.renownUrl } : {}),
      projectDir,
    });
    checked = renown.user ? "valid" : "withdrawn";
    info = readActiveIdentity({ dataDir, ...select });
  }
  if (args.json) {
    print(
      JSON.stringify(
        { identity: info ?? null, ...(checked ? { renown: checked } : {}) },
        null,
        2,
      ),
    );
    return 0;
  }
  if (checked === "withdrawn") {
    print(
      "Renown no longer knows your login: it was withdrawn or has expired.",
    );
  }
  const login = readLogin(env, undefined, select);
  const renownSource =
    info?.kind === "renown" ? sourceName(selected, env) : undefined;
  for (const line of describeIdentity(info, login, renownSource)) print(line);
  if (checked === "valid") print("  Renown:   still valid");
  // The key in PH_IDENTITY_KEY overrides a login that is there: the person is
  // logged in, so neither "Not logged in" nor "nothing says which" holds.
  const overridden = info?.source === "env" && login !== undefined;
  if (
    info?.kind !== "renown" &&
    !overridden &&
    (selected.url || listLogins(env).length)
  ) {
    for (const line of notLoggedInLines(selected, env)) print(line);
  } else {
    // An unrecorded login (from before the Renown was recorded) is the default's.
    const shown = info?.renown ?? login;
    const also = otherLoginsLine(
      shown ? (shown.renownUrl ?? DEFAULT_RENOWN_URL) : undefined,
      env,
      true,
    );
    if (also) print(also);
  }
  // A host of this project counts the login at its own Renown, which may be
  // another than the one `ph` uses here.
  const hostLine = hostLoginLine(projectDir, login, env);
  if (hostLine) print(hostLine);
  const fromEnv = env.PH_CONNECT_RENOWN_URL?.trim();
  if (
    selected.source === "project" &&
    fromEnv &&
    selected.url &&
    !sameRenown(fromEnv, selected.url)
  ) {
    print(
      `PH_CONNECT_RENOWN_URL names ${fromEnv}; this project uses ${selected.url}.`,
    );
  }
  const notice = projectLoginNotice(dataDir);
  if (notice) print(notice);
  return 0;
}

/** What `ph logout` asks of Renown besides the withdraw; replaced in tests. */
export type LogoutDeps = {
  /** Renown's read model on a login's credential; renown's `checkLoginAt` by default. */
  check?: (
    files: LoginFiles,
    renownUrl: string,
  ) => Promise<DelegationCredentialStatus>;
};

/**
 * The login `ph logout` acts on at `renownUrl`: the one recorded there; with
 * `fallback`, else a login that records no Renown (from before the Renown was
 * recorded, listed as the default's), which may have been made at any Renown
 * and is asked at the one selected, as `ph logout` did before. Only
 * PH_CONNECT_RENOWN_URL falls back: the variable is the user's own, and that
 * is where 6.3's `ph login` logged in. An argument or a project's
 * `auth.renown.url` with no login there has nothing to log out.
 */
function loginAt(
  logins: readonly StoredLogin[],
  renownUrl: string,
  fallback: boolean,
): { login: StoredLogin; fellBack: boolean } | undefined {
  const recorded = logins.find((login) =>
    sameRenown(login.renownUrl, renownUrl),
  );
  if (recorded) return { login: recorded, fellBack: false };
  const unrecorded = fallback
    ? logins.find((login) => !login.issuerRecorded)
    : undefined;
  return unrecorded ? { login: unrecorded, fellBack: true } : undefined;
}

/** What Renown answered to the withdraw, as `ph logout` says it. */
async function sayWithdraw(withdraw: WithdrawResult, print: Print) {
  switch (withdraw.status) {
    case "withdrawn":
      print("Withdrew the login at Renown.");
      break;
    case "not-found":
      print("Renown holds no such login any more.");
      break;
    case "refused": {
      print(
        `Renown did not take this computer's key as proof (${withdraw.reason}).`,
      );
      print(
        `Withdraw it with your wallet at ${withdraw.revokeUrl} (opening it now).`,
      );
      const { openBrowser } = await import("@renown/sdk/node");
      await openBrowser(withdraw.revokeUrl).catch(() => undefined);
      break;
    }
    case "unavailable":
      print(
        `Could not withdraw the login at Renown: ${withdraw.reason}. It lapses ${withdraw.expiresAt ? `on ${withdraw.expiresAt}` : "at its expiry"}.`,
      );
      break;
    case "not-logged-in":
      break;
  }
}

/**
 * A login that records no Renown, which the Renown asked first says it never
 * held: that is no proof it is gone (it may have been made at another), so
 * the read models of the other known Renowns are asked, and the one that
 * holds it withdraws it. Nothing is deleted while a Renown may still hold it
 * (`--force` deletes anyway). True when the login is gone from this computer.
 */
async function withdrawElsewhere(
  o: {
    files: LoginFiles;
    renownUrl: string;
    projectDir: string;
    env: NodeJS.ProcessEnv;
    /** The `ph logout` that selects this login again. */
    again: string;
  },
  print: Print,
  deps: LogoutDeps,
): Promise<boolean> {
  const { checkLoginAt, logoutHome, removeLoginFiles } =
    await import("@renown/sdk/identity");
  const check =
    deps.check ??
    ((files: LoginFiles, renownUrl: string) =>
      checkLoginAt({ files, renownUrl }));
  print(
    `${o.renownUrl} holds no such login, and the login does not say which Renown it was made at: asking the other Renowns it may have been made at.`,
  );
  const where = await whereHeld(
    knownRenowns({ projectDir: o.projectDir, env: o.env, except: o.renownUrl }),
    (url) => check(o.files, url),
  );
  const force = `${o.again} --force`;
  if (where.kind === "active") {
    const { renown } = where;
    print(`${renown.url} (${renown.why}) holds it: withdrawing it there.`);
    const { withdraw, removed } = await logoutHome({
      renownUrl: renown.url,
      files: o.files,
      keepNotFound: true,
    });
    if (withdraw.status === "not-found") {
      // Its read model holds a credential for this key, but not this one.
      print(
        `${renown.url} holds a credential for this login's key, but answers that it holds no such credential. Withdraw it with your wallet at ${new URL("/me", renown.url).href}, then delete the login here with \`${force}\`.`,
      );
      return false;
    }
    await sayWithdraw(withdraw, print);
    for (const file of removed) print(`Deleted ${file}`);
    return true;
  }
  const gone = where.gone.map(
    ({ renown, status }) =>
      `${renown.url} (${renown.why}) ${goneWords(status)}`,
  );
  if (where.kind === "unknown") {
    const { unknown } = where;
    print(
      `Kept the login: ${unknown.map((r) => `${r.url} (${r.why})`).join(" and ")} did not answer whether ${unknown.length === 1 ? "it holds" : "they hold"} it${gone.length ? `; ${gone.join(", ")}` : ""}.`,
    );
    print(
      `Run \`${o.again}\` again once it answers, or delete the login and its key here with \`${force}\`.`,
    );
    return false;
  }
  if (where.gone.some(({ status }) => status !== "absent")) {
    // A Renown held it and holds it no more: nothing is left to withdraw.
    print(`Nothing is left to withdraw: ${gone.join(", ")}.`);
    for (const file of removeLoginFiles(o.files, o.env)) {
      print(`Deleted ${file}`);
    }
    return true;
  }
  print(
    `None of them holds it either${gone.length ? ` (${gone.join(", ")})` : ""}. It may have been made at a Renown this computer does not know, where only your wallet withdraws it (that Renown's /me page).`,
  );
  print(
    `Kept the login and its key: delete them with \`${force}\` once you have withdrawn it.`,
  );
  return false;
}

export async function runLogout(
  args: { renownUrl?: string; all?: boolean; force?: boolean },
  print: Print = console.log,
  deps: LogoutDeps = {},
): Promise<number> {
  const env = process.env;
  const projectDir = process.cwd();
  const logins = listLogins(env);
  const selected = selectedRenown(
    { ...(args.renownUrl ? { renownUrl: args.renownUrl } : {}), projectDir },
    env,
  );
  let targets: string[];
  if (args.all) {
    targets = logins.map((login) => login.renownUrl);
  } else if (selected.url) {
    targets = [selected.url];
  } else if (logins.length > 1) {
    print(
      `You are logged in at ${logins.map((login) => login.renownUrl).join(", ")}. Choose one: ph logout --renown-url <url>, or ph logout --all.`,
    );
    return 1;
  } else {
    targets = logins.map((login) => login.renownUrl);
  }
  if (!targets.length) print("Not logged in.");
  // Only PH_CONNECT_RENOWN_URL may name a login that records no Renown (the
  // top-level slot, listed as the default's): see `loginAt`.
  const fallback = selected.source === "env" && !args.all;
  // The `ph logout` that selects a login again: by its Renown when an
  // argument or --all chose it, else as this run did (project, variable).
  const again =
    args.all || selected.source === "argument"
      ? (renownUrl: string) => `ph logout --renown-url ${renownUrl}`
      : () => "ph logout";
  let kept = 0;
  for (const renownUrl of targets) {
    const found = loginAt(logins, renownUrl, fallback);
    if (!found) {
      print(
        logins.length ? `Not logged in at ${renownUrl}.` : "Not logged in.",
      );
      kept++;
      continue;
    }
    const { login, fellBack } = found;
    if (targets.length > 1) print(`At ${renownUrl}:`);
    if (fellBack) {
      print(
        `The login that records no Renown (listed as ${DEFAULT_RENOWN_URL}'s): asking ${renownUrl}.`,
      );
    }
    const files = { file: login.file, keypair: login.keypairFile };
    const { logoutHome } = await import("@renown/sdk/identity");
    // A login that records no Renown may have been made at another: a Renown
    // that holds no such login is no proof it is gone, so the key stays until
    // one settles it (or --force).
    const unsure = !login.issuerRecorded && !args.force;
    const { withdraw, removed } = await logoutHome({
      renownUrl,
      files,
      ...(unsure ? { keepNotFound: true } : {}),
    });
    if (unsure && withdraw.status === "not-found") {
      const gone = await withdrawElsewhere(
        { files, renownUrl, projectDir, env, again: again(renownUrl) },
        print,
        deps,
      );
      if (!gone) kept++;
      continue;
    }
    await sayWithdraw(withdraw, print);
    for (const file of removed) print(`Deleted ${file}`);
  }
  const now = readActiveIdentity({ dataDir: identityDataDir(), projectDir });
  print(
    now
      ? `${kept > 0 && now.kind === "renown" ? "Still" : "Now"} acting as ${now.label}.`
      : "Now acting as your pseudonym, made at the first signature.",
  );
  return kept > 0 ? 1 : 0;
}

export async function runIdentityPassword(
  args: { remove?: boolean },
  print: Print = console.log,
): Promise<number> {
  const dataDir = identityDataDir();
  const info = readPseudonym({ dataDir });
  if (info?.source === "env") {
    print(`${IDENTITY_KEY_ENV} is set: that key has no file to protect.`);
    return 1;
  }
  if (!process.stdin.isTTY) {
    print("`ph identity password` asks for passwords: run it in a terminal.");
    return 1;
  }
  let newPassword: string | undefined;
  if (!args.remove) {
    newPassword = await askPassword("New password: ");
    if (!newPassword) {
      print("An empty password: use --remove to remove the password.");
      return 1;
    }
    if ((await askPassword("Repeat it: ")) !== newPassword) {
      print("The two passwords differ; nothing changed.");
      return 1;
    }
  }
  const result = await changePseudonymPassword({
    dataDir,
    unlock: { interactive: true },
    ...(newPassword ? { newPassword } : {}),
  });
  const label = pseudonymLabel(result.address);
  print(
    result.created
      ? `Made your pseudonym ${label}${newPassword ? ", locked with the password" : ""}.`
      : newPassword
        ? `${label} is locked with the new password.`
        : `${label} has no password now: its files are readable by you only.`,
  );
  for (const file of result.written) print(`  wrote ${file}`);
  for (const file of result.missing)
    print(`  not found (moved or deleted): ${file}`);
  return 0;
}

export type IdentityNewIo = {
  /** stdout: the identity, and its key unless it was saved. */
  out: Print;
  /** stderr: what to do with it. */
  err: Print;
  now?: () => Date;
};

/**
 * `ph identity new`: a new Ethereum key for a service, printed as the line
 * the service is given (`PH_IDENTITY_KEY=0x...`) after a comment naming it as
 * `ph whoami` names a pseudonym, which together read as an env file. Nothing
 * is written unless `save` names a file; that file gets the same lines,
 * readable by the OS user only, and an existing file is never overwritten.
 */
export function runIdentityNew(
  args: { label?: string; save?: string; json?: boolean },
  io: IdentityNewIo = {
    out: (line) => console.log(line),
    err: (line) => console.error(line),
  },
): number {
  const label = args.label?.replace(/\s+/g, " ").trim() || undefined;
  const key = generatePrivateKey();
  const address = addressOfKey(key);
  const name = pseudonymLabel(address);
  const privateKey = `0x${Buffer.from(key).toString("hex")}`;
  const heading = `# ${name}${label ? ` "${label}"` : ""}: ${address}`;
  const variable = `${IDENTITY_KEY_ENV}=${privateKey}`;
  const identity = { address, name, ...(label ? { label } : {}) };
  const advice = [
    `The service signs its own writes as ${name} when ${IDENTITY_KEY_ENV} is set: no \`ph login\`, no Renown.`,
    `A service that administers a host (installs packages, say) goes into that host's ADMINS=${address}.`,
  ];

  if (!args.save) {
    if (args.json) {
      io.out(
        JSON.stringify(
          { ...identity, env: IDENTITY_KEY_ENV, privateKey },
          null,
          2,
        ),
      );
    } else {
      io.out(heading);
      io.out(variable);
    }
    io.err(
      "Nothing was written. Whoever holds this key signs as this identity: give it to the service as a secret.",
    );
    for (const line of advice) io.err(line);
    return 0;
  }

  const file = path.resolve(args.save);
  const createdAt = (io.now?.() ?? new Date()).toISOString();
  const text = [
    heading,
    `# Made by \`ph identity new\` on ${createdAt}. Whoever holds this key signs as this identity.`,
    variable,
    "",
  ].join("\n");
  fs.mkdirSync(path.dirname(file), { recursive: true });
  let created: boolean;
  try {
    // The key is written only into a file already restricted to the user.
    ({ created } = createOwnerOnlyFile(file, text, { onlyIfRestricted: true }));
  } catch (error) {
    if (!(error instanceof NotOwnerOnlyError)) throw error;
    io.err(
      `Could not limit ${file} to your user, so the key is not kept there: nothing was written.`,
    );
    return 1;
  }
  if (!created) {
    io.err(`${file} exists: nothing was written. Name a new file.`);
    return 1;
  }
  if (args.json) {
    io.out(
      JSON.stringify({ ...identity, env: IDENTITY_KEY_ENV, file }, null, 2),
    );
  } else {
    io.out(`${name}${label ? ` "${label}"` : ""}: ${address}`);
    io.out(`Saved its key to ${file}, readable by you only.`);
  }
  io.err(
    `It is an env file: load it into the service's environment (\`node --env-file=${file}\`, \`docker run --env-file ${file}\`).`,
  );
  for (const line of advice) io.err(line);
  return 0;
}
