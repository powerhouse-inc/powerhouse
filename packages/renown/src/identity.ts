import {
  ensurePseudonym,
  findLoginPaths,
  folderPathsAt,
  type IdentityInfo,
  type LoginSelection,
  loginPaths,
  loginPathsAt,
  PasswordRequiredError,
  readActiveIdentity,
  readLogin,
  readLoginFile,
  readPseudonym,
  sameRenown,
  selectedRenown,
  unlockPseudonym,
} from "@powerhousedao/shared/clis/identity";
import fs from "node:fs";
import path from "node:path";
import type { Hex } from "viem";
import type { PrivateKeyAccount } from "viem/accounts";
import { DEFAULT_RENOWN_CHAIN_ID, DEFAULT_RENOWN_URL } from "./constants.js";
import {
  buildAndSignCredential,
  checkDelegationCredential,
  fetchDelegationCredential,
  type DelegationCredentialStatus,
  type SignCredentialTypedData,
} from "./credential.js";
import {
  CredentialWithdrawnError,
  readCredentialRecord,
  credentialRecordId,
  writeCredentialRecord,
  type CredentialLike,
} from "@powerhousedao/shared/clis/credential-records";
import {
  approvedSessionCredential,
  credentialEndsWithin,
  ensureSessionFile,
  readSessionFile,
  SESSION_LIFETIME_DAYS,
  SESSION_RENEW_DAYS,
  sessionCredentialFor,
  sessionFilePath,
  sessionSignerOf,
  writeSessionFile,
  type SessionPlace,
  type SessionSigner,
} from "@powerhousedao/shared/clis/sessions";
import { randomUUID } from "node:crypto";
import type { ISigner } from "@powerhousedao/shared/document-model";
import { signedCredentialProblem } from "@powerhousedao/shared/host-tokens";
import { bearerAudienceOf, withBearerFor } from "./bearer-audience.js";
import { enrolCredential } from "./credential-enrolment.js";
import { MemoryKeyStorage } from "./crypto/memory-key-storage.js";
import {
  NodeKeyStorage,
  RENOWN_PRIVATE_KEY_ENV,
} from "./crypto/node-key-storage.js";
import type { RenownCrypto } from "./crypto/renown-crypto.js";
import { RenownCryptoBuilder } from "./crypto/renown-crypto-builder.js";
import { RenownCryptoSigner } from "./crypto/signer.js";
import type { JwkKeyPair } from "./crypto/types.js";
import {
  discoverSwitchboard,
  resolveSwitchboardEndpoint,
} from "./discovery.js";
import { RenownBuilder } from "./init.node.js";
import {
  SwitchboardClient,
  SwitchboardRequestError,
  switchboardRefusalOf,
} from "./switchboard.js";
import type { IRenown, PowerhouseVerifiableCredential, User } from "./types.js";

/**
 * The signing side of the person's identities (node). Reading who is active
 * is `@powerhousedao/shared/clis/identity`, which loads none of this.
 */

type Env = Readonly<Record<string, string | undefined>>;

export { identityHome, loginPaths } from "@powerhousedao/shared/clis/identity";

export class LoginExpiredError extends Error {
  constructor(label: string, expiresAt?: string) {
    super(
      `The Renown login of ${label} expired${expiresAt ? ` on ${expiresAt}` : ""}. Run \`ph login\` again, or \`ph logout\` to act as your pseudonym.`,
    );
    this.name = "LoginExpiredError";
  }
}

/**
 * The Renown login in the home folder: `ph login` writes it, every project
 * reads it. Its session key is the file's only: PH_RENOWN_PRIVATE_KEY names an
 * instance's key, never the login's.
 */
export async function homeLoginRenown(
  opts: {
    appName?: string;
    /** The Renown whose login to open (`--renown-url`); see `readLogin`. */
    baseUrl?: string;
    switchboardUrl?: string;
    revalidate?: "always" | "never";
    env?: Env;
    /** The project whose `auth.renown.url` selects the login. */
    projectDir?: string;
    /**
     * `ph login` is about to write this Renown's login: a login at another
     * Renown left in the top-level slot moves to its own folder first.
     */
    prepareLogin?: boolean;
  } = {},
): Promise<IRenown> {
  const env = opts.env ?? process.env;
  const { files, baseUrl } = homeLoginFiles(env, opts);
  return loginRenownAt(files, {
    ...(opts.appName ? { appName: opts.appName } : {}),
    ...(baseUrl ? { baseUrl } : {}),
    ...(opts.switchboardUrl ? { switchboardUrl: opts.switchboardUrl } : {}),
    ...(opts.revalidate ? { revalidate: opts.revalidate } : {}),
  });
}

/**
 * The files of the login a caller acts with, and the Renown it names: the
 * Renown given or selected (its login, or where `ph login` writes it), else
 * the login `readLogin` picks, else the top-level slot.
 */
function homeLoginFiles(
  env: Env,
  opts: { baseUrl?: string; projectDir?: string; prepareLogin?: boolean },
): { files: LoginFiles; baseUrl?: string } {
  const target =
    opts.baseUrl ??
    selectedRenown(
      opts.projectDir ? { projectDir: opts.projectDir } : undefined,
      env,
    ).url;
  if (target) {
    const found = findLoginPaths(target, env);
    if (found) return { files: found, baseUrl: target };
    if (opts.prepareLogin) {
      if (sameRenown(target, DEFAULT_RENOWN_URL)) vacateTopLevelSlot(env);
      return { files: loginPathsAt(target, env), baseUrl: target };
    }
    return { files: filesWithoutLogin(target, env), baseUrl: target };
  }
  const login = readLogin(env, undefined, {});
  if (login) return { files: { file: login.file, keypair: login.keypairFile } };
  return { files: filesWithoutLogin(DEFAULT_RENOWN_URL, env) };
}

/**
 * Files for `renownUrl` that hold no login: where `ph login` would write it,
 * unless another Renown's login is there (a login left in the top-level
 * slot), then the folder named for it. Opening them gives no user.
 */
function filesWithoutLogin(renownUrl: string, env: Env): LoginFiles {
  const at = loginPathsAt(renownUrl, env);
  return readLoginFile(at) ? folderPathsAt(renownUrl, env) : at;
}

/**
 * Moves a login at another Renown out of the top-level slot into its own
 * folder, so the default Renown's login can be written where every `ph`
 * version reads it. Refuses when that Renown has a login of its own.
 */
function vacateTopLevelSlot(env: Env): void {
  const top = loginPaths(env);
  const slot = readLoginFile(top);
  if (!slot?.renownUrl || sameRenown(slot.renownUrl, DEFAULT_RENOWN_URL)) {
    return;
  }
  const to = loginPathsAt(slot.renownUrl, env);
  if (readLoginFile(to)) {
    throw new Error(
      `The login in ${top.file} is at ${slot.renownUrl}, which has another login in ${to.file}. Run ph logout --renown-url ${slot.renownUrl} first, then log in again.`,
    );
  }
  fs.mkdirSync(to.dir, { recursive: true, mode: 0o700 });
  for (const [from, dest] of [
    [top.file, to.file],
    [top.keypair, to.keypair],
  ] as const) {
    if (fs.existsSync(from)) fs.renameSync(from, dest);
  }
}

/**
 * The files of the login `opts` names: the given Renown's, else the one
 * `readLogin` picks for the project. Undefined when there is none.
 */
function selectedLoginFiles(
  env: Env,
  opts: { renownUrl?: string; projectDir?: string },
): LoginFiles | undefined {
  if (opts.renownUrl) return findLoginPaths(opts.renownUrl, env);
  const login = readLogin(
    env,
    undefined,
    opts.projectDir ? { projectDir: opts.projectDir } : {},
  );
  return login ? { file: login.file, keypair: login.keypairFile } : undefined;
}

/**
 * Where a Renown login is kept: its `.renown.json` and the session key whose
 * bearer acts for it. The home folder's (`loginPaths`), or one a project
 * (`.ph/`) or Studio's agent (`.ph/vetra/agent/`) kept before Powerhouse 6.4.
 */
export type LoginFiles = { file: string; keypair: string };

/**
 * The Renown of the login kept in `files`; its key is the file's only, or
 * `keyPair` when the caller found the login's key elsewhere.
 */
function loginRenownAt(
  files: LoginFiles,
  opts: {
    appName?: string;
    baseUrl?: string;
    switchboardUrl?: string;
    revalidate?: "always" | "never";
    keyPair?: JwkKeyPair;
  },
): Promise<IRenown> {
  const builder = new RenownBuilder(opts.appName ?? "ph-cli", {
    keyPath: files.keypair,
    keyEnv: null,
    storagePath: files.file,
    ...(opts.baseUrl ? { baseUrl: opts.baseUrl } : {}),
    ...(opts.switchboardUrl ? { switchboardUrl: opts.switchboardUrl } : {}),
    revalidate: opts.revalidate ?? "always",
  });
  if (opts.keyPair) {
    builder.withKeyPairStorage(new MemoryKeyStorage(opts.keyPair));
  }
  return builder.build();
}

export interface HomeLogin {
  /** The session key's did:key. */
  did: string;
  keyPair: JwkKeyPair;
  user: User;
}

/**
 * The home folder's login with its session key, read from the files only:
 * no key is made and nothing is asked of Renown.
 */
export async function readHomeLogin(
  env: Env = process.env,
  select?: LoginSelection,
): Promise<HomeLogin | undefined> {
  const login = readLogin(env, undefined, select ?? {});
  if (!login || login.expired) return undefined;
  const paths = { file: login.file, keypair: login.keypairFile };
  if (!fs.existsSync(paths.keypair)) return undefined;
  const keyPair = await new NodeKeyStorage(paths.keypair, {
    envKeyName: null,
  }).loadKeyPair();
  if (!keyPair) return undefined;
  const crypto = await new RenownCryptoBuilder()
    .withKeyPairStorage(new MemoryKeyStorage(keyPair))
    .build();
  const user = (
    JSON.parse(fs.readFileSync(paths.file, "utf8")) as { user: User }
  ).user;
  return { did: crypto.did, keyPair, user };
}

export type ActiveIdentity = IdentityInfo & {
  /** EIP-712 as the pseudonym's address. Unset for a Renown login: the wallet is elsewhere. */
  signTypedData?: SignCredentialTypedData;
  /** `personal_sign` as the pseudonym's address. */
  signMessage?: (message: string) => Promise<Hex>;
  /**
   * A credential, signed by the pseudonym, that names `sessionDid` and
   * labels it (`credentialSubject.app`).
   */
  issueSessionCredential?: (
    sessionDid: string,
    opts: { label: string; chainId?: number; expiresInDays?: number },
  ) => Promise<PowerhouseVerifiableCredential>;
  /** The Renown login, for its bearers and signer; refuses an expired one. */
  loginRenown?: (opts?: {
    appName?: string;
    baseUrl?: string;
  }) => Promise<IRenown>;
};

/**
 * Who acts in `dataDir` and how it signs: the key in `PH_IDENTITY_KEY` when it
 * is set, else the Renown login when there is one, else the pseudonym (made
 * when `create` and there is none). A pseudonym's key is unlocked once, at
 * the first signature, asking its password when `interactive`. With no
 * `dataDir` (a command outside any store) a pseudonym is the home folder's,
 * and nothing is written outside it.
 */
export async function resolveActiveIdentity(opts: {
  dataDir?: string;
  interactive: boolean;
  create?: boolean;
  password?: string;
  env?: Env;
  /** The Renown whose login acts here (a host's own). */
  renownUrl?: string;
  /** The project whose `auth.renown.url` selects the login. */
  projectDir?: string;
}): Promise<ActiveIdentity | undefined> {
  const env = opts.env ?? process.env;
  const select = {
    ...(opts.renownUrl ? { renownUrl: opts.renownUrl } : {}),
    ...(opts.projectDir ? { projectDir: opts.projectDir } : {}),
  };
  const active = readActiveIdentity({ dataDir: opts.dataDir, env, ...select });
  if (active?.kind === "renown") {
    const login = active.renown!;
    return {
      ...active,
      loginRenown: (o = {}) => {
        if (readLogin(env, undefined, select)?.expired ?? login.expired) {
          return Promise.reject(
            new LoginExpiredError(login.label, login.expiresAt),
          );
        }
        // This login's own files: the selection already chose it.
        return loginRenownAt(
          { file: login.file, keypair: login.keypairFile },
          { ...o, revalidate: "never" },
        );
      },
    };
  }
  const info = opts.create
    ? await ensurePseudonym({ dataDir: opts.dataDir, env })
    : (active ?? readPseudonym({ dataDir: opts.dataDir, env }));
  if (!info) return undefined;

  let account: Promise<PrivateKeyAccount> | undefined;
  const accountOf = () =>
    (account ??= (async () => {
      const key = await unlockPseudonym(info, {
        interactive: opts.interactive,
        env,
        ...(opts.password === undefined ? {} : { password: opts.password }),
      });
      const { privateKeyToAccount } = await import("viem/accounts");
      return privateKeyToAccount(`0x${Buffer.from(key).toString("hex")}`);
    })().catch((error: unknown) => {
      // A wrong password may be tried again.
      account = undefined;
      throw error;
    }));
  const signTypedData: SignCredentialTypedData = async (args) =>
    (await accountOf()).signTypedData(
      args as Parameters<PrivateKeyAccount["signTypedData"]>[0],
    );
  return {
    ...info,
    signTypedData,
    signMessage: async (message) =>
      (await accountOf()).signMessage({ message }),
    // The key decides what it signs, whoever asks: 1 to 30 days, and a
    // label within the rules (a plain one, or a host session's
    // `<label> · <host>`). Which host such a label names is the caller's
    // to check, against the host it read the grant from.
    issueSessionCredential: async (sessionDid, o) => {
      const days = o.expiresInDays ?? DEFAULT_SESSION_CREDENTIAL_DAYS;
      const problem = signedCredentialProblem({ label: o.label, days });
      if (problem) {
        throw new Error(`This pseudonym signs no such credential: ${problem}.`);
      }
      return buildAndSignCredential({
        signTypedData,
        address: info.address,
        chainId: o.chainId ?? Number(DEFAULT_RENOWN_CHAIN_ID),
        app: o.label,
        appId: sessionDid,
        expiresInDays: days,
      });
    },
  };
}

/** A session credential's days when the caller names none: `buildAndSignCredential`'s. */
const DEFAULT_SESSION_CREDENTIAL_DAYS = 7;

export type WithdrawResult =
  | { status: "withdrawn" }
  | { status: "not-logged-in" }
  /** Renown holds no such credential (any more). */
  | { status: "not-found" }
  /** Renown did not take the login's own bearer: the wallet must sign. */
  | { status: "refused"; reason: string; revokeUrl: string }
  /**
   * Not withdrawn: the login lapses at its expiry. `keyMissing`: the login's
   * session key file is gone, so no run can withdraw it this way. `answered`:
   * Renown answered, with neither a withdraw nor a refusal (an error, or no
   * withdraw offered), so its read model can still say whether it holds the
   * credential; unset when nothing answered (a network failure).
   */
  | {
      status: "unavailable";
      reason: string;
      expiresAt?: string;
      keyMissing?: true;
      answered?: true;
    };

// How the switchboard words a refusal (FORBIDDEN, UNAUTHENTICATED, 401, 403).
const REFUSED =
  /forbidden|unauthenticated|unauthori[sz]ed|not authori[sz]ed|failed: 40[13]\b/i;

/**
 * Renown's own "no such credential", and nothing else that reads alike (a
 * "Document not found" of another resolver): `renown_revokeCredential`'s
 * NOT_FOUND code, or the exact text an older renown-package's fallback throws.
 */
function credentialNotFound(error: unknown, credentialId: string): boolean {
  if (
    error instanceof SwitchboardRequestError &&
    error.codes.includes("NOT_FOUND")
  ) {
    return true;
  }
  const message = error instanceof Error ? error.message : String(error);
  return message === `Credential not found: ${credentialId}`;
}

/**
 * Whether a failed withdraw came back as Renown's answer: a GraphQL error, an
 * HTTP status below 500, or an empty answer. A network failure, a timeout or
 * a 5xx is no answer.
 */
function renownAnswered(error: unknown): boolean {
  if (error instanceof SwitchboardRequestError) return true;
  const message = error instanceof Error ? error.message : String(error);
  const status = /^Switchboard request failed: (\d{3})$/.exec(message)?.[1];
  if (status) return Number(status) < 500;
  return message === "Switchboard returned no data";
}

/**
 * Withdraws the home login's credential at Renown with a bearer of the login's
 * own session key, as the Renown site does before it asks the wallet.
 */
export function withdrawLogin(
  opts: { renownUrl?: string; env?: Env; projectDir?: string } = {},
): Promise<WithdrawResult> {
  const env = opts.env ?? process.env;
  const files = selectedLoginFiles(env, opts);
  if (!files) return Promise.resolve({ status: "not-logged-in" });
  return withdrawLoginAt({
    files,
    ...(opts.renownUrl ? { renownUrl: opts.renownUrl } : {}),
  });
}

/**
 * Withdraws, at Renown, the credential of the login kept in `files`, with a
 * bearer of that login's own session key: the home login (`ph logout`), and
 * the logins a project or Studio's agent kept before Powerhouse 6.4 (`ph
 * migrate`). A login whose key file is gone is withdrawn only with `keyPair`,
 * its session key found elsewhere ({@link envSessionKey}).
 */
export async function withdrawLoginAt(o: {
  files: LoginFiles;
  renownUrl?: string;
  /** The login's session key, when its file is gone. */
  keyPair?: JwkKeyPair;
}): Promise<WithdrawResult> {
  const login = readLoginFile(o.files);
  if (!login) return { status: "not-logged-in" };
  // Only the Renown that issued the credential holds it to withdraw.
  const baseUrl = login.renownUrl ?? o.renownUrl ?? DEFAULT_RENOWN_URL;
  const revokeUrl = new URL("/me", baseUrl).href;
  const lapses = login.expiresAt ? { expiresAt: login.expiresAt } : {};
  if (!login.credentialId) {
    return {
      status: "unavailable",
      reason: "the stored login names no credential",
      ...lapses,
    };
  }
  if (login.expired) {
    return { status: "unavailable", reason: "it has expired", ...lapses };
  }
  // A missing key would be made anew, and no new key proves anything.
  if (!o.keyPair && !fs.existsSync(o.files.keypair)) {
    return {
      status: "unavailable",
      reason: `its session key ${o.files.keypair} is gone`,
      ...lapses,
      keyMissing: true,
    };
  }
  const discovered = await discoverSwitchboard({ baseUrl });
  const endpoint = discovered.endpoint;
  if (!endpoint) {
    return {
      status: "unavailable",
      reason: discovered.answered
        ? `${baseUrl} offers no withdraw`
        : `${baseUrl} did not answer`,
      ...lapses,
      ...(discovered.answered ? { answered: true as const } : {}),
    };
  }
  try {
    const renown = await loginRenownAt(o.files, {
      baseUrl,
      switchboardUrl: endpoint,
      revalidate: "never",
      ...(o.keyPair ? { keyPair: o.keyPair } : {}),
    });
    // The bearer names Renown's switchboard (F3g), once more without `aud`
    // when it answers as a pre-F3g host.
    const client = new SwitchboardClient(endpoint);
    const { credentialId } = login;
    await withBearerFor(
      endpoint,
      (aud) => renown.getBearerToken({ expiresIn: 600, aud }),
      (token) => client.revokeCredential(credentialId, { token }),
      switchboardRefusalOf,
    );
    return { status: "withdrawn" };
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error);
    const status = switchboardRefusalOf(error)?.status;
    if (REFUSED.test(reason) || status === 401 || status === 403) {
      return { status: "refused", reason, revokeUrl };
    }
    if (credentialNotFound(error, login.credentialId)) {
      return { status: "not-found" };
    }
    return {
      status: "unavailable",
      reason,
      ...lapses,
      ...(renownAnswered(error) ? { answered: true as const } : {}),
    };
  }
}

type StoredLoginUser = {
  address?: string;
  chainId?: number;
  credential?: Partial<PowerhouseVerifiableCredential>;
};

/**
 * What Renown's read model says of the credential of the login kept in
 * `files`: `active`, `revoked`, `expired`, `absent` (it never held it) or
 * `unknown` (no answer, or the file names no session key to ask about). Asks
 * the switchboard Renown's discovery names, else its REST API; needs no auth.
 * Only the switchboard's read model, which keeps revoked rows, tells a
 * credential it withdrew from one it never held: REST serves active
 * credentials alone, so over REST a credential it does not serve is `absent`,
 * never `revoked` or `expired`.
 */
export async function checkLoginAt(o: {
  files: LoginFiles;
  renownUrl?: string;
  timeoutMs?: number;
}): Promise<DelegationCredentialStatus> {
  let user: StoredLoginUser | undefined;
  let recordedRenown: unknown;
  try {
    const stored = JSON.parse(fs.readFileSync(o.files.file, "utf8")) as {
      user?: StoredLoginUser;
      renownUrl?: unknown;
    };
    user = stored.user;
    recordedRenown = stored.renownUrl;
  } catch {
    return "unknown";
  }
  const credential = user?.credential;
  const appDid = credential?.credentialSubject?.id;
  const issuer = credential?.issuer?.id?.split(":");
  const address = credential?.issuer?.ethereumAddress ?? user?.address;
  const chainId = Number(issuer?.[3] ?? user?.chainId ?? 1);
  if (!appDid || !address || !Number.isInteger(chainId)) return "unknown";
  // Ask the Renown that issued the credential: another answers "not held".
  const baseUrl =
    (typeof recordedRenown === "string" && recordedRenown
      ? recordedRenown
      : undefined) ??
    o.renownUrl ??
    DEFAULT_RENOWN_URL;
  const switchboardUrl = await resolveSwitchboardEndpoint({
    baseUrl,
    ...(o.timeoutMs ? { timeoutMs: o.timeoutMs } : {}),
  });
  // The credential's own expiry goes with the switchboard question only: over
  // REST it would read a credential this Renown never held as revoked.
  const check = await checkDelegationCredential({
    address,
    chainId,
    appDid,
    ...(switchboardUrl
      ? {
          switchboardUrl,
          ...(credential?.expirationDate
            ? { expirationDate: credential.expirationDate }
            : {}),
        }
      : { baseUrl }),
    ...(o.timeoutMs ? { timeoutMs: o.timeoutMs } : {}),
  });
  return check.status;
}

/**
 * The key pair in `PH_RENOWN_PRIVATE_KEY` (JSON, bare or as `{ keyPair }`),
 * when it is the session key `did` names; else undefined. A login made before
 * 6.4 signed with that variable's key when it was set.
 */
export async function envSessionKey(
  did: string,
  env: Env = process.env,
): Promise<JwkKeyPair | undefined> {
  const text = env[RENOWN_PRIVATE_KEY_ENV];
  if (!text) return undefined;
  let keyPair: JwkKeyPair;
  try {
    const parsed = JSON.parse(text) as JwkKeyPair | { keyPair: JwkKeyPair };
    keyPair = "keyPair" in parsed ? parsed.keyPair : parsed;
    if (!keyPair?.publicKey || !keyPair.privateKey) return undefined;
    return (await cryptoOf(keyPair)).did === did ? keyPair : undefined;
  } catch {
    return undefined;
  }
}

/**
 * The did:key of the session key kept in `file`, read only (no key is made);
 * undefined when the file is missing or holds no key.
 */
export async function keyFileDid(file: string): Promise<string | undefined> {
  if (!fs.existsSync(file)) return undefined;
  try {
    const keyPair = await new NodeKeyStorage(file, {
      envKeyName: null,
    }).loadKeyPair();
    return keyPair ? (await cryptoOf(keyPair)).did : undefined;
  } catch {
    return undefined;
  }
}

/**
 * `ph logout`: withdraws the login at Renown, then deletes it and its session
 * key, so a credential left at Renown names a key that no longer exists.
 */
export async function logoutHome(
  opts: {
    renownUrl?: string;
    env?: Env;
    projectDir?: string;
    /**
     * The login's files when the caller found them itself (a login that
     * records no Renown, matched to `renownUrl` another way); else the
     * selected login's.
     */
    files?: LoginFiles;
  } = {},
): Promise<{ withdraw: WithdrawResult; removed: string[] }> {
  const env = opts.env ?? process.env;
  // Only that login's files; with none named or selected, a stray key in the
  // top-level slot as before.
  const files =
    opts.files ??
    selectedLoginFiles(env, opts) ??
    (opts.renownUrl ? undefined : loginPaths(env));
  const withdraw = opts.files
    ? await withdrawLoginAt({
        files: opts.files,
        ...(opts.renownUrl ? { renownUrl: opts.renownUrl } : {}),
      })
    : await withdrawLogin(opts);
  if (!files) return { withdraw, removed: [] };
  return { withdraw, removed: removeLoginFiles(files, env) };
}

/**
 * Deletes a login's files (`ph logout`), and its folder when that is not the
 * top-level slot; the files that were there.
 */
export function removeLoginFiles(
  files: LoginFiles,
  env: Env = process.env,
): string[] {
  const removed = [files.file, files.keypair].filter((file) =>
    fs.existsSync(file),
  );
  for (const file of removed) fs.rmSync(file, { force: true });
  const dir = path.dirname(files.file);
  if (dir !== loginPaths(env).dir) {
    try {
      fs.rmdirSync(dir);
    } catch {
      // Not empty: something else is kept there.
    }
  }
  return removed;
}

// ---------------------------------------------------------------- sessions

/** Where a session's credential must be known for a host to accept it. */
export type SessionTarget = {
  /** The store's data folder, when this process can write it. */
  dataDir?: string;
  /** The host's base URL, to enrol over HTTP when there is no folder. */
  url?: string;
};

/** No session for the label can sign yet: the person must approve one. */
export class SessionApprovalRequiredError extends Error {
  constructor(label: string, who?: string) {
    super(
      who
        ? `The session "${label}" of ${who} needs a credential that only their Renown wallet can sign; approve it first.`
        : `The session "${label}" signs only once a Renown wallet approves it.`,
    );
    this.name = "SessionApprovalRequiredError";
  }
}

/** The store withdrew the session's credential, and it is not issued again by itself. */
export class SessionWithdrawnError extends Error {
  constructor(
    label: string,
    readonly file: string,
  ) {
    super(
      `This store withdrew the session "${label}": it signs nothing there. Remove ${file} to let it act again with a new key.`,
    );
    this.name = "SessionWithdrawnError";
  }
}

export interface OpenSession {
  /**
   * Who acts: the key in `PH_IDENTITY_KEY` when it is set, else the Renown
   * login, else the pseudonym; or the wallet of an approved data-folder
   * session ({@link openSession}).
   */
  identity: IdentityInfo;
  /** What actions' `context.signer` names. */
  signer: SessionSigner;
  /** Signs actions as the session; `app.name` is the credential's label. */
  actionSigner: ISigner;
  credential: PowerhouseVerifiableCredential;
  /**
   * A bearer of the session that carries its credential (`phCredential`).
   * It names the host it is for (`aud`): the target's URL by default, or
   * the authority of `aud` (a URL or `host[:port]`); `aud: false` names none
   * (a pre-F3g host's retry).
   */
  bearer(o?: SessionBearerOptions): Promise<string>;
  /** Makes the credential known where `target` checks it. */
  enrol(target: SessionTarget): Promise<void>;
}

/** What {@link OpenSession.bearer} mints. */
export type SessionBearerOptions = {
  expiresIn?: number;
  /** The host the bearer is for: a URL or `host[:port]`; false: none. */
  aud?: string | false;
};

/**
 * The `aud` of a session's bearer: asked, as given (a URL counts by its
 * authority at an F3g host, and a verifier that matches `aud` exactly, a
 * registry's, gets the URL it was given); else the target's authority; else
 * none. `false` names none for a host that reads no `aud`.
 */
function sessionAudience(
  asked: string | false | undefined,
  target: SessionTarget | undefined,
): string | false | undefined {
  if (asked !== undefined) return asked;
  return target?.url ? bearerAudienceOf(target.url) : undefined;
}

async function cryptoOf(keyPair: JwkKeyPair): Promise<RenownCrypto> {
  return new RenownCryptoBuilder()
    .withKeyPairStorage(new MemoryKeyStorage(keyPair))
    .build();
}

type SessionSource = {
  keyPair: JwkKeyPair;
  did: string;
  credential: PowerhouseVerifiableCredential;
  /** Issues the credential again (a pseudonym); unset for a Renown session. */
  reissue?: () => Promise<PowerhouseVerifiableCredential>;
  /** The Renown that holds the credential, when the login recorded it. */
  renownUrl?: string;
};

/** The session a pseudonym signs with: its key file, its credential renewed. */
async function pseudonymSession(
  active: ActiveIdentity,
  o: { dataDir: string; label: string; place: SessionPlace; env: Env },
): Promise<SessionSource> {
  const file = sessionFilePath({
    place: o.place,
    label: o.label,
    address: active.address,
    dataDir: o.dataDir,
    env: o.env,
  });
  const session = ensureSessionFile(file, o.label);
  const issue = async () => {
    const credential = await active.issueSessionCredential!(session.did, {
      label: o.label,
      expiresInDays: SESSION_LIFETIME_DAYS,
    });
    writeSessionFile(file, {
      ...(readSessionFile(file) ?? session),
      credential: credential as CredentialLike,
    });
    return credential;
  };
  const held = sessionCredentialFor(session, active.address) as
    | PowerhouseVerifiableCredential
    | undefined;
  const credential =
    held && !credentialEndsWithin(held, SESSION_RENEW_DAYS)
      ? held
      : await issue().catch((error: unknown) => {
          // A locked key renews nothing; the held credential signs until it ends.
          if (held && error instanceof PasswordRequiredError) return held;
          throw error;
        });
  return {
    keyPair: session.key as JwkKeyPair,
    did: session.did,
    credential,
    reissue: issue,
  };
}

/** The session a Renown login signs with: the login's own, or an approved one. */
async function renownSession(
  active: ActiveIdentity,
  o: {
    dataDir: string;
    label: string;
    place: SessionPlace;
    env: Env;
    select?: LoginSelection;
  },
): Promise<SessionSource> {
  const login = active.renown!;
  if (login.expired) throw new LoginExpiredError(login.label, login.expiresAt);
  if (o.place === "data-folder") {
    const session = readSessionFile(
      sessionFilePath({ ...o, address: active.address }),
    );
    const credential = session && sessionCredentialFor(session, active.address);
    if (!session || !credential) {
      throw new SessionApprovalRequiredError(o.label, login.label);
    }
    return {
      keyPair: session.key as JwkKeyPair,
      did: session.did,
      credential: credential as PowerhouseVerifiableCredential,
    };
  }
  const home = await readHomeLogin(o.env, o.select);
  if (!home?.user.credential) {
    throw new LoginExpiredError(login.label, login.expiresAt);
  }
  return {
    keyPair: home.keyPair,
    did: home.did,
    credential: home.user.credential,
    ...(login.renownUrl ? { renownUrl: login.renownUrl } : {}),
  };
}

/**
 * Writes `credential`'s record in `dataDir`, unless it holds it already.
 * `held` says where the credential is held, when known: `renownUrl`, the
 * Renown the host's refresh asks; `renownHeld: false`, a pseudonym's own,
 * which no Renown holds and the refresh never asks about.
 */
function recordIn(
  dataDir: string,
  credential: PowerhouseVerifiableCredential,
  writtenBy: string,
  where: { renownUrl?: string; renownHeld?: false } = {},
): void {
  const binding = {
    address: credential.issuer.ethereumAddress,
    chainId: Number(credential.issuer.id.split(":")[3]),
    sessionDid: credential.credentialSubject.id,
  };
  const held = readCredentialRecord({
    dataDir,
    id: credentialRecordId(binding),
  });
  if (held?.credential.id === credential.id) return;
  writeCredentialRecord({
    dataDir,
    credential: credential as CredentialLike,
    source: "cli",
    writtenBy,
    ...(where.renownUrl ? { renownUrl: where.renownUrl } : {}),
    ...(where.renownHeld === false ? { renownHeld: false } : {}),
  });
}

/** A data-folder session a Renown wallet approved: it signs as that wallet. */
function approvedSession(where: {
  dataDir: string;
  label: string;
  env: Env;
}): { identity: ActiveIdentity; source: SessionSource } | undefined {
  const file = sessionFilePath({
    place: "data-folder",
    label: where.label,
    address: "",
    dataDir: where.dataDir,
    env: where.env,
  });
  const session = readSessionFile(file);
  const credential =
    session &&
    approvedSessionCredential(session, {
      dataDir: where.dataDir,
      env: where.env,
    });
  if (!session || !credential) return undefined;
  const address = credential.issuer.ethereumAddress as `0x${string}`;
  return {
    identity: {
      kind: "renown",
      address,
      label: `${address.slice(0, 6)}...${address.slice(-4)}`,
      source: "data-folder",
      file,
    },
    source: {
      keyPair: session.key as JwkKeyPair,
      did: session.did,
      credential: credential as PowerhouseVerifiableCredential,
    },
  };
}

/**
 * The session `label` of whoever acts in `dataDir`, ready to sign: a
 * data-folder session a Renown wallet approved signs as that wallet, whoever
 * acts here, `PH_IDENTITY_KEY` included (the one place the variable does not
 * win: the wallet approved that session's key for this store); else the
 * active identity (`PH_IDENTITY_KEY`'s key, else the Renown login, else the
 * pseudonym). A pseudonym, or the key, signs its session's credential itself
 * and renews it when it has less than {@link SESSION_RENEW_DAYS} left; a
 * Renown login's `home` session is the login's own, a `data-folder` one must
 * have been approved ({@link SessionApprovalRequiredError}). A pseudonym's
 * password is asked here, when `interactive`, and only to issue.
 *
 * With `target`, the credential is made known there before this resolves:
 * a record in its data folder, else (a pseudonym) an enrolment at its URL.
 * A credential the target's folder withdrew is issued again, unless
 * `reissueWithdrawn` is false ({@link SessionWithdrawnError}): a session that
 * acts by itself (an agent, an MCP client) stays withdrawn. `pseudonym: false`
 * refuses to sign as the pseudonym: only a Renown login or an approved
 * session signs.
 *
 * A `home` session needs no `dataDir`: outside any store (a command run
 * elsewhere) the pseudonym is the home folder's, and nothing is written
 * outside the home folder.
 */
export async function openSession(o: {
  dataDir?: string;
  label: string;
  place: SessionPlace;
  interactive: boolean;
  target?: SessionTarget;
  password?: string;
  pseudonym?: boolean;
  reissueWithdrawn?: boolean;
  env?: Env;
  /** The Renown whose login opens the session (a host's own). */
  renownUrl?: string;
  /** The project whose `auth.renown.url` selects the login. */
  projectDir?: string;
}): Promise<OpenSession> {
  const env = o.env ?? process.env;
  const select = {
    ...(o.renownUrl ? { renownUrl: o.renownUrl } : {}),
    ...(o.projectDir ? { projectDir: o.projectDir } : {}),
  };
  if (o.place === "data-folder" && o.dataDir === undefined) {
    throw new Error(
      `The session "${o.label}" is a store's: it needs the store's data folder.`,
    );
  }
  // A home session's file is in the identity home, whatever the store.
  const where = {
    dataDir: o.dataDir ?? "",
    label: o.label,
    place: o.place,
    env,
  };
  const approved =
    o.place === "data-folder" ? approvedSession(where) : undefined;
  let active: ActiveIdentity;
  let source: SessionSource;
  if (approved) {
    ({ identity: active, source } = approved);
  } else {
    if (
      o.pseudonym === false &&
      readActiveIdentity({ dataDir: o.dataDir, env, ...select })?.kind !==
        "renown"
    ) {
      throw new SessionApprovalRequiredError(o.label);
    }
    const resolved = await resolveActiveIdentity({
      dataDir: o.dataDir,
      interactive: o.interactive,
      create: true,
      env,
      ...select,
      ...(o.password === undefined ? {} : { password: o.password }),
    });
    if (!resolved) {
      throw new Error(
        `No identity acts in ${o.dataDir ?? "the identity home"}.`,
      );
    }
    active = resolved;
    source =
      active.kind === "renown"
        ? await renownSession(active, { ...where, select })
        : await pseudonymSession(active, where);
  }
  let { credential } = source;
  const crypto = await cryptoOf(source.keyPair);
  if (crypto.did !== source.did) {
    throw new Error(`The session key of "${o.label}" does not match its did.`);
  }
  const chainId = approved
    ? Number(credential.issuer.id.split(":")[3])
    : active.kind === "renown"
      ? (active.renown?.chainId ?? Number(DEFAULT_RENOWN_CHAIN_ID))
      : Number(DEFAULT_RENOWN_CHAIN_ID);
  const signerOf = () =>
    sessionSignerOf(
      { address: active.address, chainId },
      {
        did: source.did,
        label: o.label,
        credential: credential as CredentialLike,
      },
    );
  const signer = signerOf();
  const actionSigner = new RenownCryptoSigner(crypto, signer.app.name, {
    ...signer.user,
  });

  // Where the credential is held: a login's Renown when recorded; a
  // pseudonym's at no Renown (its own key signed it).
  const held =
    active.kind === "renown"
      ? source.renownUrl
        ? { renownUrl: source.renownUrl }
        : {}
      : { renownHeld: false as const };
  const enrol = async (target: SessionTarget) => {
    if (target.dataDir) {
      try {
        recordIn(target.dataDir, credential, o.label, held);
      } catch (error) {
        // Withdrawn there before: only a credential issued since lifts it.
        if (!(error instanceof CredentialWithdrawnError)) throw error;
        if (o.reissueWithdrawn === false && o.place === "data-folder") {
          throw new SessionWithdrawnError(
            o.label,
            sessionFilePath({
              place: o.place,
              label: o.label,
              address: active.address,
              dataDir: where.dataDir,
              env,
            }),
          );
        }
        if (!source.reissue) throw error;
        credential = await source.reissue();
        recordIn(target.dataDir, credential, o.label, held);
      }
      return;
    }
    if (target.url && active.signTypedData) {
      await enrolCredential({
        hostUrl: target.url,
        credential,
        signTypedData: active.signTypedData,
      });
    }
  };
  if (o.target) await enrol(o.target);

  return {
    identity: active,
    get signer() {
      return signerOf();
    },
    actionSigner,
    get credential() {
      return credential;
    },
    bearer: (b = {}) => {
      // `aud: false` (a pre-F3g host's retry) lives a minute at most.
      const aud = sessionAudience(b.aud, o.target);
      return crypto.getBearerToken(active.address, {
        expiresIn: b.expiresIn ?? 600,
        ...(aud === undefined || aud === "" ? {} : { aud }),
        credential,
      });
    },
    enrol,
  };
}

// ------------------------------------------------- approval at the console

/** A console approval of a data-folder session, started and not yet ready. */
export interface SessionApproval {
  /** Renown's console page the person approves the session on. */
  url: string;
  /** The console session the page reports to. */
  sessionId: string;
  /** The session key's did:key, which the approved credential names. */
  sessionDid: string;
  /** The session's file: its key, and its credential once approved. */
  file: string;
}

/**
 * Renown's console page on which a person approves the session key `did`
 * with their wallet: the console session it reports to, the key, the label
 * the credential is to sign, and optionally the host that asks (an http(s)
 * origin) and how many days the credential is to run. A console that reads
 * fewer of these ignores the rest.
 */
export function consoleApprovalUrl(o: {
  sessionId: string;
  did: string;
  label: string;
  renownUrl?: string;
  host?: string;
  expiresInDays?: number;
}): string {
  const url = new URL("/console", o.renownUrl ?? DEFAULT_RENOWN_URL);
  url.searchParams.set("session", o.sessionId);
  url.searchParams.set("connect", o.did);
  url.searchParams.set("app", o.label);
  if (o.host !== undefined) url.searchParams.set("host", o.host);
  if (o.expiresInDays !== undefined) {
    url.searchParams.set("expiresInDays", String(o.expiresInDays));
  }
  return url.href;
}

/**
 * Starts the approval of the data-folder session `label` at Renown's console:
 * keeps its key (made when there is none) and builds the page the person
 * approves it on with their wallet. Nothing is asked of Renown yet. `host`
 * and `expiresInDays` are shown on the page, by a console that reads them.
 */
export function startSessionApproval(o: {
  dataDir: string;
  label: string;
  renownUrl?: string;
  host?: string;
  expiresInDays?: number;
  env?: Env;
}): SessionApproval {
  const file = sessionFilePath({
    place: "data-folder",
    label: o.label,
    address: "",
    dataDir: o.dataDir,
    env: o.env,
  });
  const session = ensureSessionFile(file, o.label);
  const sessionId = randomUUID();
  const url = consoleApprovalUrl({
    sessionId,
    did: session.did,
    label: o.label,
    ...(o.renownUrl !== undefined ? { renownUrl: o.renownUrl } : {}),
    ...(o.host !== undefined ? { host: o.host } : {}),
    ...(o.expiresInDays !== undefined
      ? { expiresInDays: o.expiresInDays }
      : {}),
  });
  return { url, sessionId, sessionDid: session.did, file };
}

export type SessionApprovalResult =
  | {
      status: "ready";
      address: string;
      credential: PowerhouseVerifiableCredential;
    }
  /** Not approved yet; ask again. */
  | { status: "pending" }
  /** Approved by a wallet `accept` turned down: nothing was kept. */
  | { status: "refused"; address: string };

/** What the console gave for a session key, kept nowhere. */
export type ConsoleCredentialResult =
  | {
      status: "ready";
      address: string;
      chainId: number;
      credential: PowerhouseVerifiableCredential;
    }
  /** Not approved yet; ask again. */
  | { status: "pending" }
  /** Approved by a wallet `accept` turned down; its credential was not fetched. */
  | { status: "refused"; address: string };

const APPROVAL_POLL_MS = 1000;

type ConsoleSession =
  | { status: "pending" }
  | { status: "ready"; address: string; chainId: number };

/**
 * Waits up to `timeoutMs` for the person to approve the key `sessionDid` at
 * Renown's console (console session `sessionId`), then fetches the
 * credential their wallet signed for it. Keeps nothing: the caller decides
 * what the credential is for. A wallet `accept` turns down is not fetched.
 */
export async function pollConsoleCredential(o: {
  sessionId: string;
  sessionDid: string;
  renownUrl?: string;
  timeoutMs: number;
  accept?: (address: string) => boolean;
  signal?: AbortSignal;
}): Promise<ConsoleCredentialResult> {
  const baseUrl = o.renownUrl ?? DEFAULT_RENOWN_URL;
  const sessionUrl = new URL(
    `/api/console/session/${encodeURIComponent(o.sessionId)}`,
    baseUrl,
  );
  const deadline = Date.now() + o.timeoutMs;
  for (;;) {
    o.signal?.throwIfAborted();
    let ready: Extract<ConsoleSession, { status: "ready" }> | undefined;
    try {
      const response = await fetch(sessionUrl, {
        ...(o.signal ? { signal: o.signal } : {}),
      });
      if (response.ok) {
        const answer = (await response.json()) as ConsoleSession;
        if (answer.status === "ready") ready = answer;
      }
    } catch (error) {
      if (o.signal?.aborted) throw error;
      // Renown unreachable for now: asked again until the deadline.
    }
    if (ready) {
      if (o.accept && !o.accept(ready.address)) {
        return { status: "refused", address: ready.address };
      }
      const credential = await fetchDelegationCredential({
        address: ready.address,
        chainId: ready.chainId,
        appDid: o.sessionDid,
        baseUrl,
      });
      if (credential) {
        return {
          status: "ready",
          address: ready.address,
          chainId: ready.chainId,
          credential,
        };
      }
    }
    if (Date.now() >= deadline) return { status: "pending" };
    await new Promise((resolve) => setTimeout(resolve, APPROVAL_POLL_MS));
  }
}

/**
 * Waits up to `timeoutMs` for the person to approve `approval` at Renown's
 * console, then fetches the credential their wallet signed for the session
 * key and keeps it in the session's file, and its record in `target`'s data
 * folder. A wallet `accept` turns down is not kept.
 */
export async function pollSessionApproval(o: {
  approval: Pick<SessionApproval, "sessionId" | "sessionDid" | "file">;
  renownUrl?: string;
  timeoutMs: number;
  target?: Pick<SessionTarget, "dataDir">;
  accept?: (address: string) => boolean;
  signal?: AbortSignal;
}): Promise<SessionApprovalResult> {
  const result = await pollConsoleCredential({
    sessionId: o.approval.sessionId,
    sessionDid: o.approval.sessionDid,
    timeoutMs: o.timeoutMs,
    ...(o.renownUrl !== undefined ? { renownUrl: o.renownUrl } : {}),
    ...(o.accept ? { accept: o.accept } : {}),
    ...(o.signal ? { signal: o.signal } : {}),
  });
  if (result.status !== "ready") return result;
  const { address, credential } = result;
  const session = readSessionFile(o.approval.file);
  if (!session || session.did !== o.approval.sessionDid) {
    throw new Error(
      `The session key in ${o.approval.file} changed while it was being approved.`,
    );
  }
  writeSessionFile(o.approval.file, {
    ...session,
    credential: credential as CredentialLike,
  });
  // The console polled holds the credential: the host's refresh asks there.
  if (o.target?.dataDir) {
    recordIn(o.target.dataDir, credential, session.label, {
      renownUrl: o.renownUrl ?? DEFAULT_RENOWN_URL,
    });
  }
  return { status: "ready", address, credential };
}
