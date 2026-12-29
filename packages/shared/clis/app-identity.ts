import { generateKeyPairSync } from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { POWERHOUSE_CONFIG_FILE } from "./constants.js";
import { createOwnerOnlyFile, NotOwnerOnlyError } from "./owner-only.js";
import { didOfP256Jwk, type JsonWebKey } from "./sessions.js";

/**
 * The app's identity: a P-256 did:key minted once, at `ph init`, the founding
 * key of the project. Its private half stays in the project's own `.ph/`
 * (never the relocatable user data folder: it is the project's, not the
 * machine's), readable by the owner only; its DID goes into
 * `powerhouse.config.json` as `app.did` and, later, into the package document.
 *
 * The file reads as renown's key storage reads a key file (`keyPair`), with the
 * DID beside it, so `NodeKeyStorage` and `keyFileDid` take it as it is.
 */

export const APP_KEY_FILE = "app.key.json";

export type AppKeyFile = {
  did: string;
  keyPair: { publicKey: JsonWebKey; privateKey: JsonWebKey };
};

/** Where the project's founding key lives. */
export function appKeyPath(projectDir: string): string {
  return path.join(path.resolve(projectDir), ".ph", APP_KEY_FILE);
}

/** A new founding key, the DID derived as logins derive theirs; nothing is written. */
export function newAppKey(): AppKeyFile {
  const { publicKey, privateKey } = generateKeyPairSync("ec", {
    namedCurve: "prime256v1",
  });
  // The form WebCrypto exports, as renown's key storage keeps it.
  const pub = {
    ...publicKey.export({ format: "jwk" }),
    key_ops: ["verify"],
    ext: true,
  };
  const priv = {
    ...privateKey.export({ format: "jwk" }),
    key_ops: ["sign"],
    ext: true,
  };
  return {
    did: didOfP256Jwk(pub),
    keyPair: { publicKey: pub, privateKey: priv },
  };
}

/** The key in `file`; undefined when there is none or it is no founding key. */
export function readAppKeyFile(file: string): AppKeyFile | undefined {
  let value: unknown;
  try {
    value = JSON.parse(fs.readFileSync(file, "utf8")) as unknown;
  } catch {
    return undefined;
  }
  const v = value as Partial<AppKeyFile> | undefined;
  if (
    typeof v?.did !== "string" ||
    typeof v.keyPair?.publicKey !== "object" ||
    typeof v.keyPair.privateKey !== "object"
  ) {
    return undefined;
  }
  return v as AppKeyFile;
}

type CreateFile = typeof createOwnerOnlyFile;

/**
 * The project's founding key, made when there is none. Written only into a
 * file already restricted to the user: a medium that cannot do that throws
 * {@link NotOwnerOnlyError} and nothing is kept. Of two processes that race,
 * one writes it and both return that one.
 */
export function ensureAppKey(
  projectDir: string,
  createFile: CreateFile = createOwnerOnlyFile,
): { did: string; created: boolean } {
  const file = appKeyPath(projectDir);
  const held = readAppKeyFile(file);
  if (held) return { did: held.did, created: false };
  if (fs.existsSync(file)) {
    throw new Error(
      `${file} exists but holds no app key: nothing was changed.`,
    );
  }
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const made = newAppKey();
  const { created } = createFile(file, `${JSON.stringify(made, null, 2)}\n`, {
    onlyIfRestricted: true,
  });
  const kept = readAppKeyFile(file);
  if (!kept) throw new Error(`Could not keep the app key in ${file}.`);
  return { did: kept.did, created };
}

/** The `app.did` of the project's config; undefined when it has none. */
export function readConfigAppDid(projectDir: string): string | undefined {
  const file = path.join(path.resolve(projectDir), POWERHOUSE_CONFIG_FILE);
  const config = JSON.parse(fs.readFileSync(file, "utf8")) as {
    app?: { did?: unknown };
  };
  const did = config.app?.did;
  return typeof did === "string" && did !== "" ? did : undefined;
}

/** Writes `app.did` into the project's config, leaving the rest as it is. */
export function writeConfigAppDid(projectDir: string, did: string): void {
  const file = path.join(path.resolve(projectDir), POWERHOUSE_CONFIG_FILE);
  const config = JSON.parse(fs.readFileSync(file, "utf8")) as Record<
    string,
    unknown
  >;
  config.app = { ...(config.app as object | undefined), did };
  fs.writeFileSync(file, `${JSON.stringify(config, null, 2)}\n`);
}

export type AppIdentityState =
  /** No `app.did` and no key: both made. */
  | "minted"
  /** Both held and matching: nothing changed. */
  | "unchanged"
  /** `app.did` but no key (a fresh clone): nothing made. */
  | "no-key"
  /** A key but no `app.did`: the DID written into the config. */
  | "config-written"
  /** The key's DID and `app.did` differ: nothing changed. */
  | "mismatch";

export type AppIdentityResult = {
  state: AppIdentityState;
  /** The app's DID: the config's, or the key's when the config has none. */
  did: string;
  /** The key's DID, where a key is held. */
  keyDid?: string;
  /** The config's `app.did`, where it has one. */
  configDid?: string;
};

/**
 * Gives an existing project its identity once, or reports what it has. Never
 * makes a second key: `app.did` without a key is a project cloned from its
 * owner's computer, not a project without an identity.
 */
export function ensureAppIdentity(
  projectDir: string,
  createFile: CreateFile = createOwnerOnlyFile,
): AppIdentityResult {
  const configDid = readConfigAppDid(projectDir);
  const held = readAppKeyFile(appKeyPath(projectDir));
  if (configDid && !held) {
    return { state: "no-key", did: configDid, configDid };
  }
  if (configDid && held) {
    return held.did === configDid
      ? { state: "unchanged", did: configDid, keyDid: held.did, configDid }
      : {
          state: "mismatch",
          did: configDid,
          keyDid: held.did,
          configDid,
        };
  }
  if (held) {
    writeConfigAppDid(projectDir, held.did);
    return { state: "config-written", did: held.did, keyDid: held.did };
  }
  const { did } = ensureAppKey(projectDir, createFile);
  writeConfigAppDid(projectDir, did);
  return { state: "minted", did, keyDid: did };
}

export { NotOwnerOnlyError };
