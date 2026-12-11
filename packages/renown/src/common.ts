import { bearerAudiences } from "./bearer-audience.js";
import {
  CREDENTIAL_TYPES,
  DEFAULT_RENOWN_CHAIN_ID,
  DEFAULT_RENOWN_NETWORK_ID,
  DEFAULT_RENOWN_URL,
} from "./constants.js";
import {
  buildAndSignCredential,
  verifyCredentialSignature,
} from "./credential.js";
import { RenownCryptoSigner, type IRenownCrypto } from "./crypto/index.js";
import { MemoryStorage } from "./storage/common.js";
import {
  MissingSwitchboardError,
  switchboardRefusalOf,
  type SwitchboardClient,
} from "./switchboard.js";
import type {
  CreateBearerTokenOptions,
  IProof,
  IRenown,
  ISigner,
  LocalIdentity,
  LoginStatus,
  PKHDid,
  PowerhouseVerifiableCredential,
  ProfileFetcher,
  RenownEventEmitter,
  RenownEvents,
  RenownStorage,
  RenownStorageMap,
  SignInParams,
  User,
  UserActionSigner,
} from "./types.js";
import { parsePkhDid, verifyAuthBearerToken } from "./utils.js";
export * from "./constants.js";

export class RenownMemoryStorage extends MemoryStorage<RenownStorageMap> {}

/**
 * The acting identity an action's signature carries.
 *
 * `User` here is the whole session record — it also holds the DID, the
 * credential, the fetched profile and ENS info — while `UserActionSigner` is
 * what travels on a signed action, and it is deliberately just an address on a
 * chain. The reactor's `ReactorSignerUserInput` declares exactly these three
 * fields, and a GraphQL input object refuses a field it does not declare by
 * rejecting the WHOLE request, so handing the session record to the signer
 * makes every signed push fail before it reaches the reactor.
 *
 * Narrowed here rather than at the transport, because the session record has no
 * business being on an operation in the first place: it is stored on every
 * operation a local reactor writes, not only on the ones that go over a wire.
 *
 * The compiler cannot catch the difference — excess-property checks apply to
 * fresh object literals, never to a variable of a wider type — which is why
 * this is a function rather than a type annotation.
 */
function toActionSigner(user: User | undefined): UserActionSigner | undefined {
  if (!user) return undefined;
  return {
    address: user.address,
    networkId: user.networkId,
    chainId: user.chainId,
  };
}

export class Renown implements IRenown {
  #baseUrl: string;
  #store: RenownStorage;
  #eventEmitter: RenownEventEmitter;
  #appName: string;
  #crypto: IRenownCrypto;
  #signer: ISigner;
  #profileFetcher?: ProfileFetcher;
  #switchboard?: SwitchboardClient;
  #chainId: number;
  #status: LoginStatus = "initial";

  constructor(
    store: RenownStorage,
    eventEmitter: RenownEventEmitter,
    crypto: IRenownCrypto,
    appName: string,
    baseUrl = DEFAULT_RENOWN_URL,
    profileFetcher?: ProfileFetcher,
    switchboard?: SwitchboardClient,
    chainId = Number(DEFAULT_RENOWN_CHAIN_ID),
  ) {
    this.#store = store;
    this.#eventEmitter = eventEmitter;
    this.#baseUrl = baseUrl;
    this.#crypto = crypto;
    this.#appName = appName;
    this.#profileFetcher = profileFetcher;
    this.#switchboard = switchboard;
    this.#chainId = chainId;
    const restoredUser = this.user;
    this.#signer = new RenownCryptoSigner(
      crypto,
      this.#appName,
      toActionSigner(restoredUser),
    );

    // A restored, previously-verified user is an authorized session; otherwise
    // status stays "initial" after a reload while the user is present.
    if (restoredUser) {
      this.#status = "authorized";
    }

    this.on("user", (user) => {
      this.#signer.user = toActionSigner(user);
    });
  }

  get baseUrl() {
    return this.#baseUrl;
  }

  /** Chain id this app issues credentials on; a session from another chain is rejected by {@link signIn}. */
  get chainId() {
    return this.#chainId;
  }

  get user() {
    return this.#store.get("user");
  }

  get status() {
    return this.#status;
  }

  get signer() {
    return this.#signer;
  }

  get crypto() {
    return this.#crypto;
  }

  get did() {
    return this.#crypto.did;
  }

  get profileFetcher() {
    return this.#profileFetcher;
  }

  #updateStatus(status: LoginStatus) {
    this.#status = status;
    this.#eventEmitter.emit("status", status);
  }

  #updateUser(user: User | undefined) {
    if (user) {
      this.#store.set("user", user);
      // The credential lives at this Renown and nowhere else: later runs must
      // revalidate and withdraw it here, whatever URL they are started with.
      this.#store.set("renownUrl", this.#baseUrl);
      this.#store.set("version", 2);
    } else {
      this.#store.delete("user");
      this.#store.delete("renownUrl");
      this.#store.delete("version");
    }
    this.#eventEmitter.emit("user", user);
  }

  async login(userDid: string): Promise<User> {
    this.#updateStatus("checking");
    try {
      const result = parsePkhDid(userDid);
      const credential = await this.#getCredential(
        result.address,
        result.chainId,
        this.#crypto.did,
      );

      if (!credential) {
        this.#updateUser(undefined);
        throw new Error("Credential not found");
      }

      return await this.#completeLogin(userDid, result, credential);
    } catch (error) {
      this.#updateUser(undefined);
      this.#updateStatus("not-authorized");
      throw error;
    }
  }

  // Sign in without the Renown redirect: build + sign a delegation credential
  // with the caller's wallet signer, write it to the switchboard, then log in.
  async signIn(params: SignInParams): Promise<User> {
    if (!this.#switchboard) throw new MissingSwitchboardError();
    const {
      address,
      chainId,
      signTypedData,
      username,
      userImage,
      expiresInDays,
    } = params;

    // The chain id goes into the issuer DID and the EIP-712 domain, so signing on
    // another chain would mint a second identity for the same wallet.
    if (chainId !== this.#chainId) {
      throw new Error(
        `Renown signIn: wallet is on chain ${chainId}, but this app issues credentials on chain ${this.#chainId}. Switch networks and retry — signing here would create a separate identity for the same address.`,
      );
    }

    this.#updateStatus("checking");
    try {
      const credential = await buildAndSignCredential({
        signTypedData,
        address,
        chainId,
        app: this.#appName,
        appId: this.did,
        expiresInDays,
      });

      await this.#switchboard.issueCredential(credential);

      const userDid = `did:pkh:${DEFAULT_RENOWN_NETWORK_ID}:${chainId}:${address.toLowerCase()}`;
      // Authenticate from the freshly signed credential — no read-back, which
      // avoids racing the read-model processor that indexes the write.
      const user = await this.#completeLogin(
        userDid,
        parsePkhDid(userDid),
        credential,
      );

      // Best-effort profile write in the background: sign-in resolves without
      // waiting for it (it may retry for a few seconds) and never fails on it.
      if (username !== undefined || userImage !== undefined) {
        void this.#writeProfile(address, { username, userImage }).catch(
          () => undefined,
        );
      }

      return user;
    } catch (error) {
      this.#updateUser(undefined);
      this.#updateStatus("not-authorized");
      throw error;
    }
  }

  // Signs in from a credential in hand, asking nobody: one kept on this computer
  // for someone who has signed in before, or one a `local` key signed here. No
  // Renown holds the latter, so such a session is never checked against one.
  async adoptCredential(
    credential: PowerhouseVerifiableCredential,
    options: { local?: boolean; localIdentity?: LocalIdentity } = {},
  ): Promise<User> {
    this.#updateStatus("checking");
    try {
      const userDid = credential.issuer.id;
      const user = await this.#completeLogin(
        userDid,
        parsePkhDid(userDid),
        credential,
      );
      if (!options.local) return user;
      const local: User = {
        ...user,
        local: true,
        ...(options.localIdentity
          ? { localIdentity: options.localIdentity }
          : {}),
      };
      this.#updateUser(local);
      return local;
    } catch (error) {
      this.#updateUser(undefined);
      this.#updateStatus("not-authorized");
      throw error;
    }
  }

  // Write the profile via an authenticated request, retrying while the reactor's
  // read model catches up to the just-issued credential (needed to authenticate).
  // The bearer names Renown's switchboard as any host's does (F3g); one that
  // answers as a pre-F3g host gets its next attempts without `aud`.
  async #writeProfile(
    address: string,
    profile: { username?: string; userImage?: string },
  ): Promise<void> {
    if (!this.#switchboard) return;
    const endpoint = this.#switchboard.endpoint;
    const attempts = 5;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      // In process (no endpoint) nothing reads `aud`; over HTTP it names
      // the switchboard, or none (`false`, a minute) for a pre-F3g one.
      const aud = endpoint ? bearerAudiences.audFor(endpoint) : false;
      const token = await this.#crypto.getBearerToken(address, {
        expiresIn: 600,
        ...(endpoint ? { aud } : {}),
      });
      try {
        await this.#switchboard.upsertUserProfile(address, profile, { token });
        return;
      } catch (error) {
        const refusal = switchboardRefusalOf(error);
        if (endpoint && refusal)
          bearerAudiences.refused(endpoint, refusal, aud);
        if (attempt === attempts) throw error;
        await new Promise((resolve) => setTimeout(resolve, 600));
      }
    }
  }

  // Verify a credential binds to userDid + this app key, set the user, and
  // start the background profile fetch. Throws if the credential is invalid.
  async #completeLogin(
    userDid: string,
    result: PKHDid,
    credential: PowerhouseVerifiableCredential,
  ): Promise<User> {
    if (
      !(
        credential.issuer.id === userDid &&
        credential.credentialSubject.id === this.did
      )
    ) {
      throw new Error("Invalid credential");
    }

    // The API may return proof.eip712 without domain/types; the domain is
    // canonical (version "1", the chainId), so reconstruct it before verifying.
    const eip712 = credential.proof.eip712 as
      | Partial<IProof["eip712"]>
      | undefined;
    const verifiableCredential: PowerhouseVerifiableCredential = eip712?.domain
      ? credential
      : {
          ...credential,
          proof: {
            ...credential.proof,
            eip712: {
              domain: { version: "1", chainId: result.chainId },
              types: CREDENTIAL_TYPES,
              primaryType: "VerifiableCredential",
            },
          },
        };

    // Verify the EIP-712 proof was signed by the DID's address on its chain.
    if (
      credential.issuer.ethereumAddress.toLowerCase() !==
        result.address.toLowerCase() ||
      verifiableCredential.proof.eip712.domain.chainId !== result.chainId ||
      !(await verifyCredentialSignature(verifiableCredential))
    ) {
      throw new Error("Invalid credential signature");
    }

    const user: User = {
      ...result,
      address: credential.issuer.ethereumAddress,
      did: userDid,
      credential: verifiableCredential,
    };

    this.#updateUser(user);
    this.#updateStatus("authorized");

    // Fetch profile data in the background if a fetcher is configured
    if (this.#profileFetcher) {
      this.#profileFetcher(user, this.#baseUrl)
        .then((profile) => {
          if (
            profile &&
            this.user?.address === user.address &&
            this.user.chainId === user.chainId
          ) {
            this.#updateUser({
              ...this.user,
              profile,
              ens: {
                name: profile.username ?? undefined,
                avatarUrl: profile.userImage ?? undefined,
              },
            });
          }
        })
        .catch(console.error);
    }

    return user;
  }

  logout() {
    this.#updateUser(undefined);
    this.#updateStatus("initial");
    return Promise.resolve();
  }

  // Re-check the current user's credential at the source; logs out if it was
  // revoked or expired. Network errors keep the session (fail open).
  async revalidate(options: { keepUnheld?: boolean } = {}): Promise<boolean> {
    const user = this.user;
    if (!user) return false;
    if (user.local) return true;
    try {
      const credential = await this.#getCredential(
        user.address,
        user.chainId,
        this.#crypto.did,
      );
      if (!credential) {
        if (options.keepUnheld) return false;
        await this.logout();
        return false;
      }
      // A login from before the Renown was recorded: this one holds it.
      if (!this.#store.get("renownUrl")) {
        this.#store.set("renownUrl", this.#baseUrl);
      }
      await this.refreshProfile();
      return true;
    } catch {
      return true;
    }
  }

  // Re-read profile attributes at the source so a renamed user or changed avatar
  // shows up on the next load. Carries no logout risk, unlike revalidate().
  async refreshProfile(): Promise<boolean> {
    const user = this.user;
    if (!user || user.local || !this.#profileFetcher) return false;
    try {
      const profile = await this.#profileFetcher(user, this.#baseUrl);
      if (!profile) return false;
      // Asserted because narrowing from the pre-await read would otherwise hide
      // that a logout during the fetch can clear this.
      const current = this.user as User | undefined;
      if (
        !current ||
        current.address !== user.address ||
        current.chainId !== user.chainId
      ) {
        return false;
      }
      // Narrow `profile` first: the fetched payload is unvalidated JSON, so a
      // missing documentId must not make the undefined case compare equal.
      const unchanged =
        current.profile !== undefined &&
        current.profile.documentId === profile.documentId &&
        current.profile.username === profile.username &&
        current.profile.userImage === profile.userImage;
      if (unchanged) return false;
      this.#updateUser({
        ...current,
        profile,
        ens: {
          name: profile.username ?? undefined,
          avatarUrl: profile.userImage ?? undefined,
        },
      });
      return true;
    } catch {
      return false;
    }
  }

  on<K extends keyof RenownEvents>(
    event: K,
    listener: (data: RenownEvents[K]) => void,
  ): () => void {
    return this.#eventEmitter.on(event, listener);
  }

  async #getCredential(
    address: string,
    chainId: number,
    appDid: string,
  ): Promise<PowerhouseVerifiableCredential | undefined> {
    // Direct-switchboard flow: read the credential from the reactor subgraph.
    if (this.#switchboard) {
      return this.#switchboard.getCredential({ address, chainId, appDid });
    }
    if (!this.#baseUrl) {
      throw new Error("RENOWN_URL is not set");
    }
    const url = new URL(
      `/api/auth/credential?address=${encodeURIComponent(address)}&chainId=${encodeURIComponent(chainId)}&connectId=${encodeURIComponent(appDid)}&appId=${encodeURIComponent(appDid)}`,
      this.#baseUrl,
    );
    const response = await fetch(url, {
      method: "GET",
    });
    if (response.ok) {
      const result = (await response.json()) as {
        credential: PowerhouseVerifiableCredential;
      };
      return result.credential;
    } else {
      throw new Error(`Failed to get credential: ${response.status}`);
    }
  }

  async verifyBearerToken(token: string) {
    return verifyAuthBearerToken(token);
  }

  async getBearerToken(options: CreateBearerTokenOptions) {
    if (!this.user) {
      throw new Error("User not found");
    }
    const credential = options.credential ?? this.user.credential;
    return this.#crypto.getBearerToken(this.user.address, {
      ...options,
      ...(credential ? { credential } : {}),
    });
  }
}
