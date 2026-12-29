import type {
  User as EditorUser,
  ISigner,
  UserActionSigner,
} from "@powerhousedao/shared/document-model";
import type { CREDENTIAL_TYPES } from "./constants.js";
import type { SignCredentialTypedData } from "./credential.js";
import type { IRenownCrypto } from "./crypto/types.js";
import type { IEventEmitter } from "./event/types.js";
import type { IStorage } from "./storage/common.js";

export type { ISigner, UserActionSigner };

// Local mirrors of the did-jwt-vc / did-jwt / did-resolver shapes that would
// otherwise leak across renown's public .d.ts surface. Re-declaring them keeps
// consumers from having to resolve did-jwt-vc / did-jwt / multibase types
// transitively. Each shape below matches its upstream definition exactly so
// the public API is unchanged — including unions like
// `"known-literal" | string` that are wider than `string` but document the
// recognised values.
/* eslint-disable @typescript-eslint/no-redundant-type-constituents */

// --- did-jwt shapes -------------------------------------------------------

export interface EcdsaSignature {
  r: string;
  s: string;
  recoveryParam?: number;
}

export type Signer = (
  data: string | Uint8Array,
) => Promise<EcdsaSignature | string>;

export interface JWTPayload {
  iss?: string;
  sub?: string;
  aud?: string | string[];
  iat?: number;
  nbf?: number;
  exp?: number;
  rexp?: number;
  [x: string]: any;
}

export interface JWTVerifyPolicies {
  now?: number;
  nbf?: boolean;
  iat?: boolean;
  exp?: boolean;
  aud?: boolean;
}

export interface JWTVerified {
  verified: true;
  payload: Partial<JWTPayload>;
  didResolutionResult: DIDResolutionResult;
  issuer: string;
  signer: VerificationMethod;
  jwt: string;
  policies?: JWTVerifyPolicies;
}

// --- did-resolver shapes --------------------------------------------------

export interface DIDResolutionResult {
  "@context"?: "https://w3id.org/did-resolution/v1" | string | string[];
  didResolutionMetadata: DIDResolutionMetadata;
  didDocument: DIDDocument | null;
  didDocumentMetadata: DIDDocumentMetadata;
}

export interface DIDResolutionMetadata {
  contentType?: string;
  error?:
    | "invalidDid"
    | "notFound"
    | "representationNotSupported"
    | "unsupportedDidMethod"
    | string;
  [x: string]: any;
}

export interface DIDDocumentMetadata {
  created?: string;
  updated?: string;
  deactivated?: boolean;
  versionId?: string;
  nextUpdate?: string;
  nextVersionId?: string;
  equivalentId?: string;
  canonicalId?: string;
  [x: string]: any;
}

export type KeyCapabilitySection =
  | "authentication"
  | "assertionMethod"
  | "keyAgreement"
  | "capabilityInvocation"
  | "capabilityDelegation";

export type DIDDocument = {
  "@context"?: "https://www.w3.org/ns/did/v1" | string | string[];
  id: string;
  alsoKnownAs?: string[];
  controller?: string | string[];
  verificationMethod?: VerificationMethod[];
  service?: Service[];
  /** @deprecated */
  publicKey?: VerificationMethod[];
} & {
  [x in KeyCapabilitySection]?: (string | VerificationMethod)[];
};

export interface Service {
  id: string;
  type: string;
  serviceEndpoint: ServiceEndpoint | ServiceEndpoint[];
  [x: string]: any;
}

export type ServiceEndpoint = string | Record<string, any>;

export interface JsonWebKey {
  alg?: string;
  crv?: string;
  e?: string;
  ext?: boolean;
  key_ops?: string[];
  kid?: string;
  kty: string;
  n?: string;
  use?: string;
  x?: string;
  y?: string;
  [x: string]: any;
}

export interface VerificationMethod {
  id: string;
  type: string;
  controller: string;
  publicKeyBase58?: string;
  publicKeyBase64?: string;
  publicKeyJwk?: JsonWebKey;
  publicKeyHex?: string;
  publicKeyMultibase?: string;
  blockchainAccountId?: string;
  ethereumAddress?: string;
  conditionOr?: VerificationMethod[];
  conditionAnd?: VerificationMethod[];
  threshold?: number;
  conditionThreshold?: VerificationMethod[];
  conditionWeightedThreshold?: ConditionWeightedThreshold[];
  conditionDelegated?: string;
  relationshipParent?: string[];
  relationshipChild?: string[];
  relationshipSibling?: string[];
}

export interface ConditionWeightedThreshold {
  condition: VerificationMethod;
  weight: number;
}

// --- did-jwt-vc shapes ----------------------------------------------------

export interface Issuer {
  did: string;
  signer: Signer;
  alg?: string;
}

export interface Proof {
  type?: string;
  [x: string]: any;
}

export type Verifiable<T> = Readonly<T> & {
  readonly proof: Proof;
};

export interface CredentialStatus {
  id: string;
  type: string;
}

export type W3CCredential = {
  "@context": string[];
  id?: string;
  type: string[];
  issuer: { id: string; [x: string]: any };
  issuanceDate: string;
  expirationDate?: string;
  credentialSubject: {
    id?: string;
    [x: string]: any;
  };
  credentialStatus?: CredentialStatus;
  evidence?: any;
  termsOfUse?: any;
  [x: string]: any;
};

export type VerifiedJWT = JWTVerified;

export type VerifiedCredential = VerifiedJWT & {
  verifiableCredential: Verifiable<W3CCredential>;
};

export type RenownProfile = {
  documentId: string;
  username: string | null;
  ethAddress: string | null;
  userImage: string | null;
  /** The name renown.id shows. Absent from a Renown that does not send it yet. */
  name?: string;
  /**
   * The picture renown.id shows: uploaded, external or generated. Absent from a
   * Renown that does not send it yet.
   */
  avatarUrl?: string;
  /** Absent on a profile seeded from the session cookie (see RenownSessionProfile). */
  createdAt?: string;
  updatedAt?: string;
};

// Internal user type for Renown SDK (includes credential and profile)
export type InternalUser = EditorUser & {
  did: string;
  credential: PowerhouseVerifiableCredential | undefined;
  profile?: RenownProfile;
  /** Signed in with a key on this computer: no Renown holds the credential. */
  local?: boolean;
  /**
   * Whose local key signed the credential: the person's identity on this
   * computer, through the link `ph dev` prints (`machine`), or this browser's
   * own pseudonym (`browser`).
   */
  localIdentity?: LocalIdentity;
};

export type LocalIdentity = "machine" | "browser";

// Export as User for backward compatibility within the package
export type User = InternalUser;

/**
 * Strategy function for fetching user profile data.
 * Called after successful authentication to enrich the user object.
 * Should return the user's Renown profile, or undefined if not available.
 * Must not throw — return undefined on failure.
 */
export type ProfileFetcher = (
  user: Pick<User, "address">,
  baseUrl: string,
) => Promise<RenownProfile | undefined>;

export interface SignInParams {
  /** Ethereum address of the signing wallet. */
  address: `0x${string}`;
  /** Chain id the credential is scoped to. */
  chainId: number;
  /** Wallet/Privy EIP-712 typed-data signer that authorizes the app key. */
  signTypedData: SignCredentialTypedData;
  /** Optional profile username to set on the RenownUser. */
  username?: string;
  /** Optional profile image URL to set on the RenownUser. */
  userImage?: string;
  /** Delegation credential lifetime in days (default 7). */
  expiresInDays?: number;
}

export type Unsubscribe = () => void;

export type LoginStatus =
  | "initial"
  | "checking"
  | "authorized"
  | "not-authorized";

export type RenownStorageMap = {
  user: InternalUser | undefined;
  /**
   * The Renown that issued the stored user's credential: the only one that can
   * revalidate or withdraw it. Written and cleared with `user`.
   */
  renownUrl: string | undefined;
  /** The layout of the login store: 2 since logins are kept per Renown. */
  version: 2 | undefined;
};

export type RenownStorage = IStorage<RenownStorageMap>;

export type RenownEvents = {
  user: User | undefined;
  status: LoginStatus;
};

export type RenownEventEmitter = IEventEmitter<RenownEvents>;

export interface IRenown extends Pick<RenownEventEmitter, "on"> {
  readonly baseUrl: string;
  readonly user: User | undefined;
  readonly status: LoginStatus;
  login: (userDid: string) => Promise<User>;
  signIn: (params: SignInParams) => Promise<User>;
  /** Signs in from a credential in hand, asking nobody. */
  adoptCredential: (
    credential: PowerhouseVerifiableCredential,
    options?: { local?: boolean; localIdentity?: LocalIdentity },
  ) => Promise<User>;
  logout: () => Promise<void>;
  /**
   * Re-check the current credential at the source; logs out if revoked or
   * expired, unless `keepUnheld` (a login whose Renown was never recorded:
   * "not held" may only mean it was issued elsewhere). Records the Renown
   * that holds it when none was recorded.
   */
  revalidate: (options?: { keepUnheld?: boolean }) => Promise<boolean>;
  /** Re-read profile attributes at the source; never logs out. Resolves true if they changed. */
  refreshProfile: () => Promise<boolean>;
  readonly crypto: IRenownCrypto;
  readonly signer: ISigner;
  readonly did: string;
  readonly profileFetcher: ProfileFetcher | undefined;
  verifyBearerToken: (token: string) => Promise<false | VerifiedCredential>;
  getBearerToken: (
    options: CreateBearerTokenOptions,
    refresh?: boolean,
  ) => Promise<string>;
}

type IssuerType<T> = {
  id: string;
} & T;

type CredentialSubjecType<T> = {
  id?: string;
} & T;

interface CredentialSchema {
  id: string;
  type: string;
}

interface IVerifiableCredentialPayload<Subject, Issuer> {
  "@context": string[];
  id: string;
  type: string[];
  issuer: IssuerType<Issuer>;
  issuanceDate: string;
  expirationDate?: string;
  credentialSubject: CredentialSubjecType<Subject>;
  credentialStatus?: CredentialStatus;
  credentialSchema: CredentialSchema;
}

export interface IProof {
  verificationMethod: string;
  ethereumAddress: `0x${string}`;
  created: string;
  proofPurpose: string;
  type: string;
  proofValue: string;
  eip712: {
    domain: {
      version: string;
      chainId: number;
    };
    types: typeof CREDENTIAL_TYPES;
    primaryType: "VerifiableCredential";
  };
}

export interface IVerifiableCredential<
  Subject,
  Issuer,
> extends IVerifiableCredentialPayload<Subject, Issuer> {
  proof: IProof;
}

export interface IPowerhouseCredentialSubject {
  id: string;
  app: string;
}

export interface IPowerhouseIssuerType {
  ethereumAddress: `0x${string}`;
}

export type PowerhouseVerifiableCredential = IVerifiableCredential<
  IPowerhouseCredentialSubject,
  IPowerhouseIssuerType
>;

export interface IAuthCredentialSubject {
  chainId: number;
  networkId: string;
  address: string;
}

export type AuthVerifiableCredential = IVerifiableCredential<
  IAuthCredentialSubject,
  Record<string, never>
>;

export type AuthVerifiedCredential = VerifiedCredential & {
  verifiableCredential: Verifiable<AuthVerifiableCredential>;
};

export type PKHDid = {
  networkId: string;
  chainId: number;
  address: `0x${string}`;
};

export interface CreateBearerTokenOptions {
  expiresIn?: number;
  /**
   * The host the bearer is for (F3g). `false` names none, for a host that
   * reads no `aud` (the one retry for a pre-F3g host): such a bearer lives
   * at most a minute (`NAMELESS_BEARER_MAX_SECONDS`), whatever `expiresIn`
   * asks, as a host that only pretends to be old gets it too.
   */
  aud?: string | false;
  /** The credential naming the session key: the bearer carries it, so a host
   * can check its signature while Renown cannot be asked. */
  credential?: PowerhouseVerifiableCredential;
}
