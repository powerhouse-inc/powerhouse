import {
  credentialBindingOf,
  writeCredentialWithdrawal,
  type CredentialLike,
} from "@powerhousedao/shared/clis/credential-records";
import {
  canonicalRenownUrl,
  identityDataDir,
  identityHome,
  projectRenownUrl,
  readLoginFile,
  sameRenown,
  shortAddress,
} from "@powerhousedao/shared/clis/identity";
import {
  DEFAULT_RENOWN_URL,
  LEGACY_RENOWN_URL,
} from "@powerhousedao/shared/clis/constants";
import { legacyIdentityPaths } from "@powerhousedao/shared/clis/ph-dir";
import type { DelegationCredentialStatus, JwkKeyPair } from "@renown/sdk/node";
import type { LoginFiles, WithdrawResult } from "@renown/sdk/identity";
import { execFileSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

/**
 * `ph migrate`'s identity step (F3e, D3 (6)): what a project kept of
 * identities before Powerhouse 6.4, which 6.4 reads no more, withdrawn,
 * removed or reported. `ph migrate` runs it first, `ph migrate --identity`
 * alone; it moves to the upgrade package with the rest of the migrations.
 *
 * 1. `.ph/.renown.json` with a user: withdrawn at Renown with a bearer of
 *    `.ph/.keypair.json`, kept as a tombstone in `.ph/credentials/withdrawn/`
 *    (the credential with it), deleted. The key stays: it is the
 *    switchboard's own. `ph login` in the project puts a login at its Renown
 *    in the home folder (one login per Renown).
 * 2. `.ph/vetra/agent/`: the same, then the folder goes, its key with it;
 *    both `preview-trusted-keys.json` (`.ph/`, `.ph/vetra/`) go.
 * 3. `.ph/.owner.json`: its address printed, the file deleted, ADMINS named.
 * 4. Dead settings: removed from powerhouse.config.json and `.env`; in the
 *    host files, reported by line.
 * 5. `.ph/.gitignore` written when missing; the `.ph` files git tracks listed.
 * 6. Who administers the host over HTTP, or that nobody is configured to.
 * 7. A 6.3 host's record of the unsigned writes it signed
 *    (`.ph/unsigned-writes/`): summarised once, by code and field, and deleted.
 *
 * Each item acts on what exists, so a second run has nothing to do. A dry run
 * asks Renown nothing and writes nothing. A withdraw Renown refuses, one
 * whose key is gone, or one Renown answered otherwise, asks Renown's read
 * model whether it still holds the credential: revoked or expired, the item
 * is done as withdrawn; a key gone (or refused, and not the one the
 * credential names) but in PH_RENOWN_PRIVATE_KEY withdraws with that key. A
 * Renown that never held it (not found, or absent from its read model) is no
 * proof it is gone: the read models of the other known Renowns
 * (`otherRenowns`) are asked, and one that holds it withdraws it; one that
 * does not answer keeps the files as a finding. Only when each says it holds
 * it no more, or never did, is the item done; a "revoked" or "expired" counts
 * from the user's own Renowns only (`RenownStanding`), and one the project's
 * files name saying so alone keeps the files as a finding. A login file that records the
 * Renown it was made at (6.4 writes it) is asked there alone: no other Renown
 * holds it, and the report names only Renowns asked; one that records a URL
 * this version cannot read is kept as a finding. Otherwise the item's files
 * stay, the step says why and where to withdraw by hand (after which a run
 * finishes it, or the files may be deleted), and exits 1; the other items go
 * on.
 *
 * Outside a project (`projectDir` unset, PH_USER_DATA_DIR set) the step acts
 * on the data folder only, never on the current folder's files. It removes
 * nothing that holds the identity home.
 */

type Env = Readonly<Record<string, string | undefined>>;

export type IdentityStepIo = {
  out: (line: string) => void;
  env: Env;
  /**
   * Withdraws a login at Renown, with `keyPair` when its key file is gone;
   * renown's `withdrawLoginAt` by default.
   */
  withdraw?: (
    files: LoginFiles,
    renownUrl: string,
    keyPair?: JwkKeyPair,
  ) => Promise<WithdrawResult>;
  /** Renown's read model on a login's credential; renown's `checkLoginAt` by default. */
  check?: (
    files: LoginFiles,
    renownUrl: string,
  ) => Promise<DelegationCredentialStatus>;
  /** The key in PH_RENOWN_PRIVATE_KEY when it is `did`'s; renown's `envSessionKey` by default. */
  envKey?: (did: string) => Promise<JwkKeyPair | undefined>;
  /** The did:key of the key in a key file; renown's `keyFileDid` by default. */
  keyDid?: (file: string) => Promise<string | undefined>;
  /** The files git tracks under `dir`, relative to it; `git ls-files` by default. */
  gitTracked?: (dir: string) => string[];
};

export type IdentityStepOptions = {
  /** The Powerhouse project; unset outside one (then PH_USER_DATA_DIR names the data folder). */
  projectDir?: string;
  dryRun: boolean;
  /** The Renown the logins were made at. */
  renownUrl: string;
  /** Why that Renown, as the step says it: the flag, or the default. */
  renownUrlFrom?: string;
};

/** The settings nothing reads since 6.4, in powerhouse.config.json. */
const DEAD_CONFIG_KEYS = [
  "auth.renown.source",
  "auth.ownerClaim",
  "auth.offlineCredentials",
  "auth.resolveIdentity",
] as const;

/** The variables nothing reads since 6.4, in `.env`. */
const DEAD_ENV_VARS = ["RENOWN_SOURCE", "RESOLVE_CALLER_IDENTITY"] as const;

/** What a host file may still set of them, by line. */
const DEAD_HOST_SETTINGS: { pattern: RegExp; what: string }[] = [
  {
    pattern: /\bsource\s*:\s*["'](?:remote|self|kept)["']/,
    what: "auth.renown.source (RENOWN_SOURCE)",
  },
  { pattern: /\bownerClaim\b/, what: "auth.ownerClaim" },
  { pattern: /\bofflineCredentials\b/, what: "auth.offlineCredentials" },
  { pattern: /\bresolveIdentity\b/, what: "auth.resolveIdentity" },
  { pattern: /\bstoragePath\b/, what: "identity.storagePath" },
  { pattern: /\bRENOWN_SOURCE\b/, what: "RENOWN_SOURCE" },
  { pattern: /\bRESOLVE_CALLER_IDENTITY\b/, what: "RESOLVE_CALLER_IDENTITY" },
];

const HOST_FILE = /\.(?:[cm]?js|[cm]?ts|json)$/;

type Step = {
  /** The project; unset outside one, where only the data folder is acted on. */
  projectDir: string | undefined;
  dataDir: string;
  phDir: string;
  dryRun: boolean;
  renownUrl: string;
  renownUrlFrom: string;
  /** The Renowns whose asking has been said, with why. */
  renownSaid: Set<string>;
  io: IdentityStepIo;
  /** Lines to print under the heading. */
  lines: string[];
  acted: number;
  findings: number;
  failed: number;
  /** A login was removed: one `ph login` is asked for at the end. */
  loginRemoved: boolean;
};

const say = (step: Step, line: string) => step.lines.push(`  ${line}`);

const unread = (count: number) =>
  `nothing reads ${count === 1 ? "it" : "them"} since 6.4`;

/** A path as the person reads it: relative to the project (or data folder) when inside it. */
function shown(step: Step, file: string): string {
  const relative = path.relative(step.projectDir ?? step.dataDir, file);
  return relative && !relative.startsWith("..") && !path.isAbsolute(relative)
    ? relative.replaceAll("\\", "/")
    : file;
}

/** `outer` is `inner` or holds it. */
function holds(outer: string, inner: string): boolean {
  const relative = path.relative(path.resolve(outer), path.resolve(inner));
  return (
    relative === "" ||
    (!relative.startsWith("..") && !path.isAbsolute(relative))
  );
}

/**
 * Whether `files` may be removed: none holds the identity home (a
 * PH_IDENTITY_HOME set inside `.ph`), which the step never deletes. Says so
 * when not.
 */
function removable(step: Step, files: readonly string[]): boolean {
  const home = identityHome(step.io.env);
  const held = files.find((file) => holds(file, home));
  if (held === undefined) return true;
  step.findings++;
  say(
    step,
    `Kept ${shown(step, held)}: it holds the identity home ${home} (PH_IDENTITY_HOME), which this step never deletes. Point PH_IDENTITY_HOME elsewhere and run \`ph migrate --identity\` again.`,
  );
  return false;
}

function remove(file: string): void {
  fs.rmSync(file, { recursive: true, force: true });
}

/** The stored login's credential, whole, for the tombstone. */
function storedCredential(file: string): CredentialLike | undefined {
  try {
    const stored = JSON.parse(fs.readFileSync(file, "utf8")) as {
      user?: { credential?: CredentialLike };
    };
    return stored.user?.credential;
  } catch {
    return undefined;
  }
}

async function defaultWithdraw(
  files: LoginFiles,
  renownUrl: string,
  keyPair?: JwkKeyPair,
): Promise<WithdrawResult> {
  const { withdrawLoginAt } = await import("@renown/sdk/identity");
  return withdrawLoginAt({ files, renownUrl, ...(keyPair ? { keyPair } : {}) });
}

async function defaultCheck(
  files: LoginFiles,
  renownUrl: string,
): Promise<DelegationCredentialStatus> {
  const { checkLoginAt } = await import("@renown/sdk/identity");
  return checkLoginAt({ files, renownUrl });
}

async function defaultKeyDid(file: string): Promise<string | undefined> {
  const { keyFileDid } = await import("@renown/sdk/identity");
  return keyFileDid(file);
}

/** Why the item's Renown is asked: recorded in its login file, or the step's. */
const renownWhy = (step: Step, o: Item) =>
  o.recorded
    ? `recorded in ${shown(step, o.files.file)} as the Renown it was made at`
    : step.renownUrlFrom;

/** Says once per Renown, before the first question to it, which Renown it is and why. */
function sayRenown(step: Step, o: Item): void {
  const line = `${step.dryRun ? "Would ask" : "Asking"} Renown at ${o.renownUrl} (${renownWhy(step, o)}).`;
  if (step.renownSaid.has(line)) return;
  step.renownSaid.add(line);
  say(step, line);
}

/**
 * Whose word a Renown's read model is, for a login that records no Renown:
 * `own`, a source the user set themself (the default Renown, the legacy one,
 * PH_CONNECT_RENOWN_URL in the process environment, `--renown-url`), whose
 * "revoked" or "expired" settles that the login is gone; `project`, a source
 * the project's files name (`auth.renown.url`, `connect.renown.url`,
 * PH_CONNECT_RENOWN_URL in the project's `.env`), which a cloned repository
 * controls: it is asked, and one that holds the login active withdraws it
 * (the holder withdrew it), but its revoked, expired or absent answer alone
 * never settles a deletion.
 */
export type RenownStanding = "own" | "project";

/** A Renown a login may have been made at, why it is asked, and whose word it is. */
export type KnownRenown = {
  url: string;
  why: string;
  standing: RenownStanding;
  /**
   * `project` standing: the project files that name it ("powerhouse.config.json",
   * ".env"), as a line says why its answer does not count.
   */
  namedBy?: string;
};

/** "named by this project's powerhouse.config.json": why `renown`'s answer settles nothing. */
export const namedBy = (renown: KnownRenown): string =>
  `named by this project's ${renown.namedBy ?? "files"}`;

/**
 * Whether `url` is a Renown the user configured themself, whatever else names
 * it: the default Renown, the legacy one, or PH_CONNECT_RENOWN_URL in the
 * process environment.
 */
export function ownRenown(url: string, env: Env): boolean {
  const own = [LEGACY_RENOWN_URL, DEFAULT_RENOWN_URL, env.PH_CONNECT_RENOWN_URL]
    .map((candidate) => (candidate ? renownUrlOf(candidate) : undefined))
    .filter((candidate): candidate is string => candidate !== undefined);
  return own.some((candidate) => sameRenown(candidate, url));
}

/** A Renown's URL spelled one way (`canonicalRenownUrl`); undefined unless http(s). */
function renownUrlOf(url: string): string | undefined {
  try {
    return canonicalRenownUrl(url);
  } catch {
    return undefined;
  }
}

/** `connect.renown.url` of the project's powerhouse.config.json: Connect's Renown. */
function connectRenownUrl(projectDir: string): string | undefined {
  try {
    const config = JSON.parse(
      fs.readFileSync(path.join(projectDir, "powerhouse.config.json"), "utf8"),
    ) as { connect?: { renown?: { url?: unknown } } };
    const url = config.connect?.renown?.url;
    return typeof url === "string" && url.trim() ? url : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The Renowns, other than `except` (the one asked first), that a login which
 * records no Renown may have been made at, each once: the project's own
 * (`auth.renown.url`, which selects its login since 6.4, and Connect's
 * `connect.renown.url`), where `ph login` logged in by default, 6.4's default,
 * and PH_CONNECT_RENOWN_URL (6.3's `ph login` logged in there when it was set)
 * from the environment and from the project's `.env`, which is read, never
 * loaded. Two spellings of one Renown count once (`sameRenown`). `ph migrate`
 * and `ph logout` ask them when the first Renown says it never held the login.
 * Each carries its standing (`RenownStanding`): the project's files name the
 * `project` ones, the rest are the user's `own`; a Renown both name is own.
 */
export function knownRenowns(o: {
  projectDir?: string;
  env: Env;
  except: string;
}): KnownRenown[] {
  const project = o.projectDir;
  const fromEnvFile =
    project === undefined
      ? undefined
      : envValue(path.join(project, ".env"), "PH_CONNECT_RENOWN_URL");
  /** URL, why, and the project file that names it (none: the user's own). */
  const candidates: [string | undefined, string, string?][] = [
    [
      project === undefined ? undefined : projectRenownUrl(project),
      "the project's Renown, auth.renown.url in powerhouse.config.json",
      "powerhouse.config.json",
    ],
    [
      project === undefined ? undefined : connectRenownUrl(project),
      "connect.renown.url in powerhouse.config.json",
      "powerhouse.config.json",
    ],
    [LEGACY_RENOWN_URL, "where `ph login` logged in before 6.4"],
    [DEFAULT_RENOWN_URL, "6.4's default Renown"],
    [
      o.env.PH_CONNECT_RENOWN_URL,
      "PH_CONNECT_RENOWN_URL, where 6.3's `ph login` logged in",
    ],
    [fromEnvFile, "PH_CONNECT_RENOWN_URL in .env", ".env"],
  ];
  const known = new Map<
    string,
    { whys: string[]; own: boolean; files: string[] }
  >();
  for (const [url, why, file] of candidates) {
    const at = url === undefined ? undefined : renownUrlOf(url);
    if (at === undefined || sameRenown(at, o.except)) continue;
    const held = known.get(at) ?? { whys: [], own: false, files: [] };
    held.whys.push(why);
    if (file === undefined) held.own = true;
    else if (!held.files.includes(file)) held.files.push(file);
    known.set(at, held);
  }
  return [...known].map(([url, { whys, own, files }]) => ({
    url,
    why: whys.join("; "),
    standing: own ? "own" : "project",
    ...(own ? {} : { namedBy: files.join(" and ") }),
  }));
}

/**
 * The known Renowns other than the item's; none for a login whose file
 * records the Renown it was made at, which alone holds it.
 */
function otherRenowns(step: Step, o: Item): KnownRenown[] {
  if (o.recorded) return [];
  return knownRenowns({
    ...(step.projectDir === undefined ? {} : { projectDir: step.projectDir }),
    env: step.io.env,
    except: o.renownUrl,
  });
}

/** What a Renown's read model says of a login it holds no more, or never held. */
export type GoneStatus = "absent" | "revoked" | "expired";

/** `goneStatus`, as a line says it after the Renown's name. */
export const goneWords = (status: GoneStatus): string =>
  status === "absent"
    ? "never held it"
    : status === "revoked"
      ? "withdrew it already"
      : "holds it as expired";

/** What the known Renowns' read models said of a login one Renown never held. */
export type HeldWhere =
  /** This one holds it: the others after it were not asked. */
  | { kind: "active"; renown: KnownRenown }
  /** Some did not answer; the rest hold it no more, or never did. */
  | {
      kind: "unknown";
      unknown: KnownRenown[];
      gone: { renown: KnownRenown; status: GoneStatus }[];
    }
  /** Each answered that it holds it no more, or never did. */
  | { kind: "gone"; gone: { renown: KnownRenown; status: GoneStatus }[] };

/**
 * Asks the read model of each of `renowns`, in turn, until one holds the
 * login (`check` answers "active"); a Renown that does not answer is noted
 * and the next asked.
 */
export async function whereHeld(
  renowns: readonly KnownRenown[],
  check: (renownUrl: string) => Promise<DelegationCredentialStatus>,
): Promise<HeldWhere> {
  const unknown: KnownRenown[] = [];
  const gone: { renown: KnownRenown; status: GoneStatus }[] = [];
  for (const renown of renowns) {
    const status = await check(renown.url);
    if (status === "active") return { kind: "active", renown };
    if (status === "unknown") {
      unknown.push(renown);
      continue;
    }
    gone.push({ renown, status });
  }
  return unknown.length > 0
    ? { kind: "unknown", unknown, gone }
    : { kind: "gone", gone };
}

/** What a Renown's read model answered, as a line says it; undefined unless it held it and holds it no more. */
function goneAt(
  url: string,
  status: DelegationCredentialStatus,
  what: string,
): string | undefined {
  switch (status) {
    case "revoked":
      return `${url} withdrew ${what} already`;
    case "expired":
      return `${url} holds ${what} as expired`;
    default:
      return undefined;
  }
}

type Login = NonNullable<ReturnType<typeof readLoginFile>>;

type Item = {
  what: string;
  files: LoginFiles;
  removed: string;
  /** The Renown asked first: the one the login file records, else the step's. */
  renownUrl: string;
  /** The file records `renownUrl` as the Renown the login was made at. */
  recorded: boolean;
};

/** Why the item's Renown held nothing to withdraw, as the "done" line opens. */
const neverHeld = (o: Item, who: string) =>
  o.recorded
    ? `${o.what} of ${who} is held no more at ${o.renownUrl}, where it was made`
    : `${o.what} of ${who} was never held at ${o.renownUrl}`;

/** What a withdraw at one Renown came to. */
type Attempt =
  /** Withdrawn there, or it withdrew it already: `line` opens the item's "done". */
  | { kind: "done"; line: string }
  /** That Renown never held the credential: the other known Renowns are asked. */
  | { kind: "never" }
  /** The files stay; the step said why. */
  | { kind: "kept" };

/** "withdraw it with your wallet at ..." to the end of the line. */
const byWallet = (url: string, o: Item, capital = false) =>
  `${capital ? "W" : "w"}ithdraw it with your wallet at ${url}, then run \`ph migrate --identity\` again: it finds it withdrawn and finishes; or delete ${o.removed} once you have withdrawn it. ${o.removed} stay until then.`;

const withdraw = (step: Step) => step.io.withdraw ?? defaultWithdraw;
const check = (step: Step) => step.io.check ?? defaultCheck;

/**
 * Withdraws the item's login at `renownUrl` with a bearer of its key file;
 * on a refusal, a missing key file or another answer Renown made, asks
 * Renown's read model (`known` when it was asked already), then tries the
 * key in PH_RENOWN_PRIVATE_KEY: when the key file is gone, or when Renown
 * refused a key file that is not the key the credential names.
 */
async function withdrawAt(
  step: Step,
  o: Item,
  who: string,
  renownUrl: string,
  known?: DelegationCredentialStatus,
): Promise<Attempt> {
  const result = await withdraw(step)(o.files, renownUrl);
  if (result.status === "withdrawn") {
    return {
      kind: "done",
      line: `Withdrew ${o.what} of ${who} at ${renownUrl}`,
    };
  }
  if (result.status === "not-found" || result.status === "not-logged-in") {
    return { kind: "never" };
  }
  const keyMissing = result.status === "unavailable" && result.keyMissing;
  const answered =
    result.status === "refused" ||
    keyMissing ||
    (result.status === "unavailable" && result.answered);
  if (answered) {
    const status = known ?? (await check(step)(o.files, renownUrl));
    if (status === "absent") return { kind: "never" };
    const gone = goneAt(renownUrl, status, `${o.what} of ${who}`);
    if (gone) {
      return {
        kind: "done",
        line: `${gone}, so there was nothing to withdraw`,
      };
    }
  }
  let failure = result;
  let envKeyTried = false;
  const subject = storedCredential(o.files.file)?.credentialSubject?.id;
  const otherKey =
    result.status === "refused" &&
    subject !== undefined &&
    (await (step.io.keyDid ?? defaultKeyDid)(o.files.keypair)) !== subject;
  if (subject && (keyMissing || otherKey)) {
    const keyPair = await (
      step.io.envKey ??
      (async (did: string) => {
        const { envSessionKey } = await import("@renown/sdk/identity");
        return envSessionKey(did, step.io.env);
      })
    )(subject);
    if (keyPair) {
      envKeyTried = true;
      const again = await withdraw(step)(o.files, renownUrl, keyPair);
      if (again.status === "withdrawn") {
        return {
          kind: "done",
          line: `Withdrew ${o.what} of ${who} at ${renownUrl} with the key in PH_RENOWN_PRIVATE_KEY, which its credential names`,
        };
      }
      if (again.status === "not-found" || again.status === "not-logged-in") {
        return { kind: "never" };
      }
      failure = again;
    }
  }
  step.failed++;
  const meUrl = new URL("/me", renownUrl).href;
  if (failure.status === "refused") {
    say(
      step,
      `Could not withdraw ${o.what} of ${who}: ${renownUrl} did not take its key as proof (${failure.reason}).`,
    );
    say(step, `  ${byWallet(failure.revokeUrl, o, true)}`);
    return { kind: "kept" };
  }
  say(
    step,
    `Could not withdraw ${o.what} of ${who} at ${renownUrl}: ${failure.reason}.`,
  );
  if (failure.keyMissing && !envKeyTried) {
    say(
      step,
      `  If PH_RENOWN_PRIVATE_KEY holds its key, set it in the environment of \`ph migrate\` (ph-cli loads no .env) and run it again; else ${byWallet(meUrl, o)}`,
    );
  } else if (failure.keyMissing || failure.answered) {
    say(
      step,
      `  Run \`ph migrate --identity\` again later, or ${byWallet(meUrl, o)}`,
    );
  } else {
    say(
      step,
      `  Run \`ph migrate --identity\` again once ${renownUrl} answers, or ${byWallet(meUrl, o)}`,
    );
  }
  return { kind: "kept" };
}

/** What the other known Renowns' read models said of a login one Renown never held. */
type Elsewhere =
  /** Each answered that it holds it no more, or never did. */
  | { kind: "gone"; line: string }
  /** This one holds it: the others after it were not asked. */
  | { kind: "active"; renown: KnownRenown }
  /**
   * The files stay, said here as a finding: some did not answer, or only a
   * Renown the project's files name says it is gone.
   */
  | { kind: "kept" };

/**
 * After the item's Renown answered that it never held the item's credential:
 * the read model of every other known Renown, in turn, until one holds it.
 * A recorded Renown has no others: its answer settles it. A "revoked" or
 * "expired" settles the item from the user's own Renowns only: one the
 * project's files name may withdraw a login it holds, but its word alone
 * keeps the files, with `--renown-url <it>` named to take it.
 */
async function askElsewhere(
  step: Step,
  o: Item,
  who: string,
  never: string,
): Promise<Elsewhere> {
  const where = await whereHeld(otherRenowns(step, o), (url) =>
    check(step)(o.files, url),
  );
  if (where.kind === "active") return where;
  const gone = where.gone.map(
    ({ renown, status }) =>
      `${renown.url} (${renown.why}) ${goneWords(status)}`,
  );
  if (where.kind === "unknown") {
    const { unknown } = where;
    step.findings++;
    say(
      step,
      `Kept ${o.removed}: ${never}, and ${unknown.map((r) => `${r.url} (${r.why})`).join(" and ")} did not answer whether ${unknown.length === 1 ? "it holds" : "they hold"} it.`,
    );
    for (const renown of unknown) {
      say(
        step,
        `  Once ${renown.url} answers, run \`ph migrate --identity --renown-url ${renown.url}\`.`,
      );
    }
    return { kind: "kept" };
  }
  const settled = where.gone.some(
    ({ renown, status }) => status !== "absent" && renown.standing === "own",
  );
  const unsettled = where.gone.filter(
    ({ renown, status }) =>
      status !== "absent" && renown.standing === "project",
  );
  if (!settled && unsettled.length > 0) {
    step.findings++;
    for (const { renown, status } of unsettled) {
      say(
        step,
        `Kept ${o.removed}: ${never}, and ${renown.url} (${namedBy(renown)}) says the login is ${status}; only Renowns you configured yourself can settle that.`,
      );
      say(
        step,
        `  Run \`ph migrate --identity --renown-url ${renown.url}\` to take its word, or withdraw it with your wallet at ${new URL("/me", renown.url).href} and delete ${o.removed}.`,
      );
    }
    return { kind: "kept" };
  }
  const line = `${never}${gone.length > 0 ? `, and ${gone.join(", ")}` : ""}`;
  return {
    kind: "gone",
    line: `${line.charAt(0).toUpperCase()}${line.slice(1)}, so there was nothing to withdraw`,
  };
}

/**
 * The item's login withdrawn at its Renown (`o.renownUrl`), else, when that
 * Renown never held it, at the known Renown whose read model holds it; a
 * Renown the file records is asked alone, its read model confirming a
 * "not found". Returns the line that opens the item's "done", or undefined
 * when the item stays (said here).
 */
async function withdrawAnywhere(
  step: Step,
  o: Item,
  who: string,
): Promise<string | undefined> {
  const first = await withdrawAt(step, o, who, o.renownUrl);
  if (first.kind === "done") return first.line;
  if (first.kind === "kept") return undefined;
  const never = neverHeld(o, who);
  if (o.recorded) {
    // The Renown that made it answers "not found": its read model, which
    // needs no proof, says whether it still holds it.
    const status = await check(step)(o.files, o.renownUrl);
    if (status === "active") {
      step.failed++;
      say(
        step,
        `Could not withdraw ${o.what} of ${who}: ${o.renownUrl} answers that it holds no such credential, yet its read model holds it.`,
      );
      say(step, `  ${byWallet(new URL("/me", o.renownUrl).href, o, true)}`);
      return undefined;
    }
    if (status === "unknown") {
      step.findings++;
      say(
        step,
        `Kept ${o.removed}: ${o.renownUrl} answers that it holds no such credential, but did not answer whether its read model holds it. Run \`ph migrate --identity\` again once it answers.`,
      );
      return undefined;
    }
    const gone =
      goneAt(o.renownUrl, status, `${o.what} of ${who}`) ??
      `${never.charAt(0).toUpperCase()}${never.slice(1)}`;
    return `${gone}, so there was nothing to withdraw`;
  }
  const elsewhere = await askElsewhere(step, o, who, never);
  if (elsewhere.kind === "gone") return elsewhere.line;
  if (elsewhere.kind === "kept") return undefined;
  const { renown } = elsewhere;
  say(
    step,
    `${never.charAt(0).toUpperCase()}${never.slice(1)}, but ${renown.url} (${renown.why}) holds it: withdrawing it there.`,
  );
  const there = await withdrawAt(step, o, who, renown.url, "active");
  if (there.kind === "done") return there.line;
  if (there.kind === "never") {
    // Its read model holds a credential for this key, but not this one.
    step.failed++;
    say(
      step,
      `Could not withdraw ${o.what} of ${who}: ${renown.url} (${renown.why}) holds a credential for its key, but answers that it never held the one the login names.`,
    );
    say(step, `  ${byWallet(new URL("/me", renown.url).href, o, true)}`);
  }
  return undefined;
}

/**
 * A login that names no credential: nothing withdraws it by its id. Renown's
 * read model, and the other known Renowns' when it never held it, may say it
 * is held nowhere; otherwise its files stay, with the wallet page to withdraw
 * it at.
 */
async function loginWithoutCredential(
  step: Step,
  o: Item,
  who: string,
): Promise<string | undefined> {
  const subject = storedCredential(o.files.file)?.credentialSubject?.id;
  let meUrl = new URL("/me", o.renownUrl).href;
  if (step.dryRun) {
    say(
      step,
      `${o.what.charAt(0).toUpperCase()}${o.what.slice(1)} of ${who} names no credential: nothing withdraws it by its id. ${subject ? `Would ask Renown's read model whether it still holds it${o.recorded ? "" : ` (the other Renowns it may have been made at too, if ${o.renownUrl} never held it)`}, and keep ${o.removed} while one does.` : `Would keep ${o.removed}.`}`,
    );
    return undefined;
  }
  let heldAt = "";
  if (subject) {
    const status = await check(step)(o.files, o.renownUrl);
    const gone = goneAt(o.renownUrl, status, `${o.what} of ${who}`);
    if (gone) return `${gone}, so there was nothing to withdraw`;
    if (status === "absent") {
      const never = neverHeld(o, who);
      const elsewhere = await askElsewhere(step, o, who, never);
      if (elsewhere.kind === "gone") return elsewhere.line;
      if (elsewhere.kind === "kept") return undefined;
      meUrl = new URL("/me", elsewhere.renown.url).href;
      heldAt = `, and ${elsewhere.renown.url} (${elsewhere.renown.why}) holds it`;
    }
  }
  step.findings++;
  say(
    step,
    `Kept ${o.removed}: ${o.what} of ${who} names no credential, so nothing withdraws it here${heldAt}.`,
  );
  say(
    step,
    subject
      ? `  Withdraw it with your wallet at ${meUrl}, then run \`ph migrate --identity\` again: it finds it withdrawn and deletes ${o.removed}; or delete ${o.removed} once you have withdrawn it.`
      : `  Withdraw it with your wallet at ${meUrl}, then delete ${o.removed}.`,
  );
  return undefined;
}

/**
 * Items 1 and 2: a login kept in `files`, withdrawn at Renown, then its
 * tombstone written and `removes` deleted. A file with no user in it, or an
 * expired login, is only deleted.
 */
async function withdrawLegacyLogin(
  step: Step,
  o: {
    what: string;
    files: LoginFiles;
    removes: string[];
    /** Said once it is done. */
    kept?: string;
  },
): Promise<void> {
  if (!removable(step, o.removes)) return;
  const login: Login | undefined = readLoginFile(o.files);
  const removed = o.removes.map((file) => shown(step, file)).join(" and ");
  if (!login) {
    step.acted++;
    if (step.dryRun) {
      say(step, `Would delete ${removed}: it holds no login.`);
      return;
    }
    for (const file of o.removes) remove(file);
    say(step, `Deleted ${removed}: it held no login.`);
    return;
  }
  const who = `${login.label === shortAddress(login.address) ? login.address : `${login.label} (${login.address})`}`;
  const expired = login.expired ? `expired on ${login.expiresAt}` : undefined;
  const tombstone = shown(
    step,
    path.join(step.dataDir, ".ph", "credentials", "withdrawn"),
  );
  const what = `${o.what.charAt(0).toUpperCase()}${o.what.slice(1)}`;
  // A 6.4 login file records the Renown it was made at: that one alone holds
  // it. A file from before may be any known Renown's. One recording a URL
  // this version cannot read names a Renown it cannot ask, and no other
  // Renown holds the login: the files stay, said as a finding.
  const recorded =
    login.renownUrl === undefined ? undefined : renownUrlOf(login.renownUrl);
  if (login.renownUrl !== undefined && recorded === undefined && !expired) {
    step.findings++;
    say(
      step,
      `Kept ${removed}: ${o.what} of ${who} records a Renown URL this version cannot read: ${login.renownUrl}. Withdraw it with your wallet at that Renown's /me page, then delete ${removed}.`,
    );
    return;
  }
  const item: Item = {
    what: o.what,
    files: o.files,
    removed,
    renownUrl: recorded ?? step.renownUrl,
    recorded: recorded !== undefined,
  };
  if (!expired) sayRenown(step, item);
  if (step.dryRun) {
    step.acted++;
    if (expired) {
      say(
        step,
        `Would delete ${removed}: ${o.what} of ${who} ${expired}, so there is nothing to withdraw.`,
      );
    } else if (!login.credentialId) {
      await loginWithoutCredential(step, item, who);
      return;
    } else {
      say(
        step,
        `Would withdraw ${o.what} of ${who} at ${item.renownUrl} with a bearer of ${shown(step, o.files.keypair)}, keep it as a tombstone in ${tombstone}/ and delete ${removed}.`,
      );
      if (!item.recorded) {
        const others = otherRenowns(step, item);
        const project = others.filter((r) => r.standing === "project");
        say(
          step,
          `  If ${item.renownUrl} never held it, would ask the other Renowns it may have been made at: ${others
            .map((r) => `${r.url} (${r.why})`)
            .join(", ")}.${
            project.length > 0
              ? ` A revoked or expired answer settles it from ${[
                  item.renownUrl,
                  ...others
                    .filter((r) => r.standing === "own")
                    .map((r) => r.url),
                ].join(", ")} only, Renowns you configured yourself; ${project
                  .map((r) => `${r.url} (${namedBy(r)})`)
                  .join(
                    ", ",
                  )} would only withdraw a login ${project.length === 1 ? "it holds" : "they hold"}.`
              : ""
          }`,
        );
      }
    }
    if (o.kept) say(step, `  ${o.kept}`);
    return;
  }
  let heard: string | undefined =
    `${what} of ${who} ${expired}: nothing to withdraw`;
  if (!expired && !login.credentialId) {
    heard = await loginWithoutCredential(step, item, who);
  } else if (!expired) {
    heard = await withdrawAnywhere(step, item, who);
  }
  if (heard === undefined) return;
  const credential = storedCredential(o.files.file);
  const binding = credential ? credentialBindingOf(credential) : undefined;
  if (credential && binding) {
    writeCredentialWithdrawal({
      dataDir: step.dataDir,
      binding,
      by: "command",
      label: credential.credentialSubject.app,
      credentialId: credential.id,
      ...(credential.expirationDate
        ? { expiresAt: credential.expirationDate }
        : {}),
      credential,
    });
  }
  for (const file of o.removes) remove(file);
  step.acted++;
  step.loginRemoved = true;
  say(
    step,
    `${heard}; ${credential && binding ? `kept its credential as a tombstone in ${tombstone}/ and ` : ""}deleted ${removed}.`,
  );
  if (o.kept) say(step, `  ${o.kept}`);
}

/** Item 1: the project's login. */
async function projectLogin(step: Step): Promise<void> {
  const { projectLogin: files } = legacyIdentityPaths(step.phDir);
  if (!fs.existsSync(files.file)) return;
  await withdrawLegacyLogin(step, {
    what: "the project's Renown login",
    files,
    removes: [files.file],
    ...(fs.existsSync(files.keypair)
      ? {
          kept: `${shown(step, files.keypair)} stays: it is this project's switchboard key, which signs the host's own work.`,
        }
      : {}),
  });
}

/** Item 2: Studio's agent login, and the preview's trusted keys. */
async function agentLogin(step: Step): Promise<void> {
  const legacy = legacyIdentityPaths(step.phDir);
  if (fs.existsSync(legacy.agentLogin.file)) {
    await withdrawLegacyLogin(step, {
      what: "Studio's agent login",
      files: legacy.agentLogin,
      removes: [legacy.agent],
    });
  } else if (fs.existsSync(legacy.agent) && removable(step, [legacy.agent])) {
    step.acted++;
    if (step.dryRun) {
      say(
        step,
        `Would delete ${shown(step, legacy.agent)}: Studio's agent signs as its own session now.`,
      );
    } else {
      remove(legacy.agent);
      say(
        step,
        `Deleted ${shown(step, legacy.agent)}: Studio's agent signs as its own session now.`,
      );
    }
  }
  const trusted = legacy.trustedKeys.filter((file) => fs.existsSync(file));
  if (trusted.length > 0 && removable(step, trusted)) {
    step.acted++;
    const files = trusted.map((file) => shown(step, file)).join(" and ");
    if (step.dryRun) {
      say(step, `Would delete ${files}: ${unread(trusted.length)}.`);
    } else {
      for (const file of trusted) remove(file);
      say(step, `Deleted ${files}: ${unread(trusted.length)}.`);
    }
  }
}

/** Item 3: the owner claim. */
function ownerClaim(step: Step): void {
  const file = legacyIdentityPaths(step.phDir).owner;
  if (!fs.existsSync(file) || !removable(step, [file])) return;
  let owner: string | undefined;
  try {
    const value = (
      JSON.parse(fs.readFileSync(file, "utf8")) as { owner?: unknown }
    ).owner;
    if (typeof value === "string" && value) owner = value;
  } catch {
    // An unreadable claim names nobody.
  }
  step.acted++;
  const named = owner
    ? `it made ${owner} this host's owner, and 6.4 reads no owner claim`
    : "6.4 reads no owner claim";
  if (step.dryRun) {
    say(step, `Would delete ${shown(step, file)}: ${named}.`);
  } else {
    remove(file);
    say(step, `Deleted ${shown(step, file)}: ${named}.`);
  }
  say(
    step,
    `  Whoever runs the host on this computer administers it; for a deployment set ADMINS=${owner ?? "<address>"}.`,
  );
}

function dropKey(config: Record<string, unknown>, dotted: string): boolean {
  const parts = dotted.split(".");
  let cursor: unknown = config;
  for (const part of parts.slice(0, -1)) {
    if (cursor === null || typeof cursor !== "object") return false;
    cursor = (cursor as Record<string, unknown>)[part];
  }
  const last = parts.at(-1)!;
  if (
    cursor === null ||
    typeof cursor !== "object" ||
    !(last in (cursor as Record<string, unknown>))
  ) {
    return false;
  }
  delete (cursor as Record<string, unknown>)[last];
  return true;
}

function hostFiles(dir: string): string[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries.flatMap((entry) => {
    const at = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      return entry.name === "node_modules" ? [] : hostFiles(at);
    }
    return entry.isFile() && HOST_FILE.test(entry.name) ? [at] : [];
  });
}

/**
 * `value` as JSON in the layout of `text`, the file it was read from: the
 * same indentation (its first indented line's; none for a file on one line),
 * line ends and final newline.
 */
export function jsonLike(text: string, value: unknown): string {
  const lines = text.trim().includes("\n");
  const indent = lines ? (/\n([ \t]+)\S/.exec(text)?.[1] ?? "  ") : "";
  const eol = text.includes("\r\n") ? "\r\n" : "\n";
  const body = JSON.stringify(value, null, indent).replaceAll("\n", eol);
  return /\r?\n$/.test(text) ? `${body}${eol}` : body;
}

/** Item 4: the settings nothing reads since 6.4. */
function deadSettings(step: Step): void {
  if (step.projectDir === undefined) return;
  const configFile = path.join(step.projectDir, "powerhouse.config.json");
  if (fs.existsSync(configFile)) {
    const text = fs.readFileSync(configFile, "utf8");
    let config: Record<string, unknown> | undefined;
    try {
      config = JSON.parse(text) as Record<string, unknown>;
    } catch {
      say(
        step,
        `${shown(step, configFile)} is no JSON: its settings were not checked.`,
      );
      step.findings++;
    }
    if (config) {
      const dropped = DEAD_CONFIG_KEYS.filter((key) => dropKey(config, key));
      if (dropped.length > 0) {
        step.acted++;
        const keys = dropped.map((key) => `"${key}"`).join(", ");
        if (step.dryRun) {
          say(
            step,
            `Would remove ${keys} from ${shown(step, configFile)}: ${unread(dropped.length)}.`,
          );
        } else {
          fs.writeFileSync(configFile, jsonLike(text, config));
          say(
            step,
            `Removed ${keys} from ${shown(step, configFile)}: ${unread(dropped.length)}.`,
          );
        }
      }
    }
  }

  const envFile = path.join(step.projectDir, ".env");
  if (fs.existsSync(envFile)) {
    const text = fs.readFileSync(envFile, "utf8");
    const lines = text.split(/(?<=\n)/);
    const dead = new RegExp(
      `^\\s*(?:export\\s+)?(${DEAD_ENV_VARS.join("|")})\\s*=`,
    );
    const found = lines
      .map((line) => dead.exec(line)?.[1])
      .filter((name): name is string => name !== undefined);
    if (found.length > 0) {
      step.acted++;
      const unique = [...new Set(found)];
      const names = unique.join(", ");
      if (step.dryRun) {
        say(
          step,
          `Would remove ${names} from ${shown(step, envFile)}: ${unread(unique.length)}.`,
        );
      } else {
        fs.writeFileSync(
          envFile,
          lines.filter((line) => !dead.test(line)).join(""),
        );
        say(
          step,
          `Removed ${names} from ${shown(step, envFile)}: ${unread(unique.length)}.`,
        );
      }
    }
  }

  for (const file of hostFiles(path.join(step.projectDir, "hosts"))) {
    const lines = fs.readFileSync(file, "utf8").split(/\r?\n/);
    lines.forEach((line, index) => {
      for (const { pattern, what } of DEAD_HOST_SETTINGS) {
        if (!pattern.test(line)) continue;
        step.findings++;
        say(
          step,
          `${shown(step, file)}:${index + 1}: ${what} is no longer read; remove it.`,
        );
        break;
      }
    });
  }
}

function defaultGitTracked(dir: string): string[] {
  try {
    return execFileSync("git", ["ls-files", "-z", "--", "."], {
      cwd: dir,
      encoding: "utf8",
      stdio: ["ignore", "pipe", "ignore"],
      windowsHide: true,
    })
      .split("\0")
      .filter(Boolean);
  } catch {
    // Not in a git repository, or no git: nothing is tracked.
    return [];
  }
}

/** Item 5: `.ph` out of git. */
function gitIgnore(step: Step): void {
  if (!fs.existsSync(step.phDir)) return;
  const ignore = path.join(step.phDir, ".gitignore");
  if (!fs.existsSync(ignore)) {
    step.acted++;
    if (step.dryRun) {
      say(
        step,
        `Would write ${shown(step, ignore)} ("*"): .ph holds keys and stores, which stay out of git.`,
      );
    } else {
      fs.writeFileSync(ignore, "*\n");
      say(
        step,
        `Wrote ${shown(step, ignore)} ("*"): .ph holds keys and stores, which stay out of git.`,
      );
    }
  }
  const tracked = (step.io.gitTracked ?? defaultGitTracked)(step.phDir).filter(
    (file) => file !== ".gitignore",
  );
  if (tracked.length > 0) {
    step.findings++;
    const listed = tracked.slice(0, 10).join(", ");
    say(
      step,
      `git tracks ${tracked.length} file(s) in ${shown(step, step.phDir)}, which holds keys and stores: ${listed}${tracked.length > 10 ? ", ..." : ""}.`,
    );
    say(
      step,
      `  Untrack them (\`git rm -r --cached ${shown(step, step.phDir)}\`); a key once committed should be replaced.`,
    );
  }
}

type RecordEntry = {
  reason?: unknown;
  field?: unknown;
  count?: unknown;
};

/** Item 7: a 6.3 host's record of the unsigned writes it signed. */
function unsignedWrites(step: Step): void {
  const dir = legacyIdentityPaths(step.phDir).unsignedWrites;
  if (!fs.existsSync(dir) || !removable(step, [dir])) return;
  const totals = new Map<
    string,
    { reason: string; field: string; count: number }
  >();
  let files = 0;
  let unreadable = 0;
  for (const name of fs.readdirSync(dir)) {
    if (!name.endsWith(".json")) continue;
    files++;
    let entries: RecordEntry[];
    try {
      const record = JSON.parse(
        fs.readFileSync(path.join(dir, name), "utf8"),
      ) as { entries?: unknown };
      entries = Array.isArray(record.entries)
        ? (record.entries as RecordEntry[])
        : [];
    } catch {
      unreadable++;
      continue;
    }
    for (const entry of entries) {
      const reason = typeof entry.reason === "string" ? entry.reason : "?";
      const field = typeof entry.field === "string" ? entry.field : "?";
      const count =
        typeof entry.count === "number" && entry.count > 0 ? entry.count : 1;
      const key = `${reason}\u0000${field}`;
      const held = totals.get(key) ?? { reason, field, count: 0 };
      held.count += count;
      totals.set(key, held);
    }
  }
  step.acted++;
  const rows = [...totals.values()].sort(
    (a, b) =>
      a.reason.localeCompare(b.reason) ||
      b.count - a.count ||
      a.field.localeCompare(b.field),
  );
  say(
    step,
    `${shown(step, dir)}: a 6.3 host recorded ${rows.reduce((sum, row) => sum + row.count, 0)} unsigned write(s) in ${files} file(s), which 6.4 refuses:`,
  );
  const reasonWidth = Math.max(0, ...rows.map((row) => row.reason.length));
  const fieldWidth = Math.max(0, ...rows.map((row) => row.field.length));
  for (const row of rows) {
    say(
      step,
      `  ${row.reason.padEnd(reasonWidth)}  ${row.field.padEnd(fieldWidth)}  ${row.count}`,
    );
  }
  if (unreadable > 0) say(step, `  (${unreadable} file(s) could not be read.)`);
  say(
    step,
    "  Each caller signs its writes now: a Powerhouse client does it, scripts use `ph mutate`, tools a host session token (`ph token create`).",
  );
  if (step.dryRun) {
    say(step, `Would delete ${shown(step, dir)}.`);
  } else {
    remove(dir);
    say(step, `Deleted ${shown(step, dir)}.`);
  }
}

/** The value `name` has in the env file `file` (read, never loaded); undefined when unset or unreadable. */
export function envValue(file: string, name: string): string | undefined {
  try {
    const text = fs.readFileSync(file, "utf8");
    const match = new RegExp(
      `^\\s*(?:export\\s+)?${name}\\s*=\\s*["']?([^"'\\r\\n#]*)`,
      "m",
    ).exec(text);
    return match?.[1]?.trim() || undefined;
  } catch {
    return undefined;
  }
}

/** Item 6: who administers the host over HTTP. */
function administration(step: Step): string {
  const configured: { from: string; admins: string[] }[] = [];
  const split = (value: string | undefined) =>
    (value ?? "")
      .split(",")
      .map((a) => a.trim())
      .filter(Boolean);
  const fromEnv = split(step.io.env.ADMINS);
  if (fromEnv.length > 0) configured.push({ from: "ADMINS", admins: fromEnv });
  const projectDir = step.projectDir;
  if (projectDir !== undefined) {
    const envFile = path.join(projectDir, ".env");
    const fromFile = split(envValue(envFile, "ADMINS"));
    if (fromFile.length > 0) {
      configured.push({
        from: `ADMINS in ${shown(step, envFile)}`,
        admins: fromFile,
      });
    }
    try {
      const config = JSON.parse(
        fs.readFileSync(
          path.join(projectDir, "powerhouse.config.json"),
          "utf8",
        ),
      ) as { auth?: { admins?: unknown } };
      const listed = config.auth?.admins;
      const admins = Array.isArray(listed)
        ? listed.filter(
            (a: unknown): a is string => typeof a === "string" && a !== "",
          )
        : [];
      if (admins.length > 0) {
        configured.push({
          from: "auth.admins in powerhouse.config.json",
          admins,
        });
      }
    } catch {
      // No config, or none readable: nothing configured there.
    }
  }
  if (configured.length === 0) {
    return "No administrator configured for deployments: on this computer whoever runs the host (`ph dev`, `ph run`) administers it; a deployment needs ADMINS=<address> (`ph whoami` shows yours).";
  }
  return `Administered over HTTP by ${configured.map((c) => `${c.from}: ${c.admins.join(", ")}`).join("; ")}, and by whoever runs the host.`;
}

/** Runs the step and prints it; 1 when a withdraw failed, else 0. */
export async function migrateIdentity(
  options: IdentityStepOptions,
  io: IdentityStepIo = { out: (line) => console.log(line), env: process.env },
): Promise<number> {
  const projectDir =
    options.projectDir === undefined
      ? undefined
      : path.resolve(options.projectDir);
  if (projectDir === undefined && !io.env.PH_USER_DATA_DIR) {
    throw new Error(
      "The identity step acts on a project: run it in one, or set PH_USER_DATA_DIR to the data folder.",
    );
  }
  const dataDir = identityDataDir(projectDir, io.env);
  const step: Step = {
    projectDir,
    dataDir,
    phDir: path.join(dataDir, ".ph"),
    dryRun: options.dryRun,
    renownUrl: options.renownUrl,
    renownUrlFrom:
      options.renownUrlFrom ??
      "the default, where `ph login` logged in before 6.4; `--renown-url` names another",
    renownSaid: new Set(),
    io,
    lines: [],
    acted: 0,
    findings: 0,
    failed: 0,
    loginRemoved: false,
  };
  await projectLogin(step);
  await agentLogin(step);
  ownerClaim(step);
  deadSettings(step);
  gitIgnore(step);
  unsignedWrites(step);
  if (step.loginRemoved) {
    say(
      step,
      "Run `ph login` in this project: it logs in at the project's Renown (`auth.renown.url`, else `PH_CONNECT_RENOWN_URL`, else the default), into your home folder. One login per Renown.",
    );
  }

  const heading = step.dryRun
    ? "Identity step (dry run: nothing is asked of Renown and nothing is written):"
    : "Identity step:";
  // A withdraw that failed is said too, though nothing else was done.
  if (step.acted === 0 && step.findings === 0 && step.failed === 0) {
    io.out(`${heading} nothing to do.`);
  } else {
    io.out(heading);
    for (const line of step.lines) io.out(line);
  }
  io.out(`  ${administration(step)}`);
  return step.failed > 0 ? 1 : 0;
}
