import type { Renown } from "./common.js";
import { NodeKeyStorage } from "./crypto/node-key-storage.js";
import { NodeEventEmitter } from "./event/event.node.js";
import { BaseRenownBuilder } from "./renown-builder.js";
import { NodeStorage } from "./storage/storage.node.js";
import type { RenownEvents, RenownStorageMap } from "./types.js";

export class NodeRenownEventEmitter extends NodeEventEmitter<RenownEvents> {}
export class NodeRenownStorage extends NodeStorage<RenownStorageMap> {}

export const DEFAULT_RENOWN_STORAGE_PATH = "./.ph/.renown.json";

export interface NodeRenownBuilderOptions {
  /** File path for user storage. Defaults to ".ph/.renown.json" in cwd */
  storagePath?: string;
  /** File path for keypair storage. Defaults to ".ph/.keypair.json" in cwd */
  keyPath?: string;
  /**
   * The environment variable that overrides the key file: PH_RENOWN_PRIVATE_KEY
   * by default, an instance's key; null reads none.
   */
  keyEnv?: string | null;
  /** Renown server URL. Defaults to `DEFAULT_RENOWN_URL`. */
  baseUrl?: string;
  /** Switchboard GraphQL endpoint for the direct-to-reactor flow. */
  switchboardUrl?: string;
  /** Re-check a stored credential on build (default "always"). */
  revalidate?: "always" | "never";
}

/** Node.js Renown builder: file-based user + key storage. */
export class RenownBuilder extends BaseRenownBuilder {
  #revalidate: "always" | "never";

  constructor(appName: string, options: NodeRenownBuilderOptions = {}) {
    super(appName);

    const {
      storagePath = DEFAULT_RENOWN_STORAGE_PATH,
      keyPath,
      keyEnv,
      baseUrl,
      switchboardUrl,
      revalidate = "always",
    } = options;

    this.#revalidate = revalidate;
    this.withKeyPairStorage(
      new NodeKeyStorage(
        keyPath,
        keyEnv === undefined ? {} : { envKeyName: keyEnv },
      ),
    );
    const storage = new NodeRenownStorage(storagePath);
    this.withStorage(storage);
    this.withEventEmitter(new NodeRenownEventEmitter());
    // A stored login answers to the Renown that issued it. Asking another one
    // (the default, or a --renown-url meant for a new login) would hear "not
    // held" and log the person out of a login that is still valid.
    const issuer = storage.get("user") ? storage.get("renownUrl") : undefined;
    const elsewhere =
      issuer !== undefined &&
      (baseUrl === undefined || !sameRenown(issuer, baseUrl));
    const url = issuer ?? baseUrl;
    if (url) {
      this.withBaseUrl(url);
    }
    // A switchboard named for another Renown is not the issuer's.
    if (switchboardUrl && !elsewhere) {
      this.withSwitchboardUrl(switchboardUrl);
    }
  }

  // Node scripts/CLI act on auth state once and exit, so revalidation must
  // finish before build() resolves — block on it (unlike the browser builder).
  override async build(): Promise<Renown> {
    const renown = await super.build();
    if (this.#revalidate === "always" && renown.user) {
      await renown.revalidate();
    }
    return renown;
  }
}

/** Two Renown URLs name the same Renown when they differ at most by a trailing slash. */
function sameRenown(a: string, b: string): boolean {
  return a.replace(/\/+$/, "") === b.replace(/\/+$/, "");
}
