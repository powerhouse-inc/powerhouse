import { recoverTypedDataAddress } from "viem";
import {
  CREDENTIAL_TYPES,
  DEFAULT_RENOWN_NETWORK_ID,
  DEFAULT_RENOWN_URL,
} from "./constants.js";
import { resolveSwitchboardEndpoint } from "./discovery.js";
import {
  SwitchboardClient,
  type SwitchboardRequestFn,
  type SwitchboardSource,
} from "./switchboard.js";
import type { IProof, PowerhouseVerifiableCredential } from "./types.js";
import { verifyAuthBearerToken } from "./utils.js";

/* Local structural aliases (EIP-712 standard shapes) so renown's public .d.ts
 * never names viem — a viem type in the surface drags viem's whole closure in. */
type Hex = `0x${string}`;
type TypedDataDomain = {
  name?: string;
  version?: string;
  chainId?: number;
  verifyingContract?: Hex;
  salt?: Hex;
};
type TypedDataParameter = { name: string; type: string };

/** EIP-712 domain as signed by the credential issuer. */
export type CredentialDomain = {
  version: string;
  chainId: number;
};

/** The credential body that is EIP-712 signed (everything except `proof`). */
export type CredentialMessage = {
  "@context": string[];
  type: string[];
  id: string;
  issuer: { id: string; ethereumAddress: Hex };
  credentialSubject: { id: string; app: string };
  credentialSchema: { id: string; type: string };
  issuanceDate: string;
  expirationDate: string;
};

/** Typed-data signer; matches the loose shape used by wallet adapters. */
export type SignCredentialTypedData = (args: {
  domain: TypedDataDomain;
  types: Record<string, readonly TypedDataParameter[]>;
  primaryType: string;
  message: Record<string, unknown>;
}) => Promise<Hex>;

export interface BuildCredentialParams {
  signTypedData: SignCredentialTypedData;
  address: Hex;
  chainId: number;
  app: string;
  /** Credential subject id: the app/client DID the credential delegates to. */
  appId: string;
  expiresInDays?: number;
}

/** Assemble a Renown delegation VC and sign it with the provided signer. */
export async function buildAndSignCredential(
  params: BuildCredentialParams,
): Promise<PowerhouseVerifiableCredential> {
  const {
    signTypedData,
    address,
    chainId,
    app,
    appId,
    expiresInDays = 7,
  } = params;

  const issuerId = `did:pkh:${DEFAULT_RENOWN_NETWORK_ID}:${chainId}:${address.toLowerCase()}`;
  const credentialId = `urn:uuid:${globalThis.crypto.randomUUID()}`;
  const now = new Date();
  const expirationDate = new Date(
    now.getTime() + expiresInDays * 24 * 60 * 60 * 1000,
  );

  const message: CredentialMessage = {
    "@context": ["https://www.w3.org/2018/credentials/v1"],
    type: ["VerifiableCredential", "RenownCredential"],
    id: credentialId,
    issuer: { id: issuerId, ethereumAddress: address },
    credentialSubject: { id: appId, app },
    credentialSchema: {
      id: "https://renown.id/schemas/renown-credential/v1",
      type: "JsonSchemaValidator2018",
    },
    issuanceDate: now.toISOString(),
    expirationDate: expirationDate.toISOString(),
  };

  const domain: CredentialDomain = { version: "1", chainId };

  // viem and most wallet adapters reserve EIP712Domain and derive it from
  // `domain` — passing it explicitly makes them throw.
  const { EIP712Domain, ...signTypes } = CREDENTIAL_TYPES;
  void EIP712Domain;
  const signature = await signTypedData({
    domain,
    types: signTypes,
    primaryType: "VerifiableCredential",
    message,
  });

  return {
    ...message,
    proof: {
      type: "EthereumEip712Signature2021",
      created: message.issuanceDate,
      verificationMethod: issuerId,
      proofPurpose: "assertionMethod",
      proofValue: signature,
      ethereumAddress: address,
      eip712: {
        domain,
        types: CREDENTIAL_TYPES,
        primaryType: "VerifiableCredential",
      },
    },
  };
}

/** Recover the address that signed a credential's EIP-712 proof. */
export async function recoverCredentialSigner(
  credential: PowerhouseVerifiableCredential,
): Promise<Hex> {
  const { proof, ...message } = credential;
  // Drop EIP712Domain so viem derives it from `domain`; viem ignores
  // message keys not present in the types, so the proof is excluded too.
  const { EIP712Domain, ...types } = CREDENTIAL_TYPES;
  void EIP712Domain;
  return recoverTypedDataAddress({
    domain: proof.eip712.domain,
    types,
    primaryType: "VerifiableCredential",
    message,
    signature: proof.proofValue as Hex,
  } as Parameters<typeof recoverTypedDataAddress>[0]);
}

/** True when the proof was signed by the credential's declared issuer address. */
export async function verifyCredentialSignature(
  credential: PowerhouseVerifiableCredential,
): Promise<boolean> {
  try {
    const recovered = await recoverCredentialSigner(credential);
    return (
      recovered.toLowerCase() ===
      credential.issuer.ethereumAddress.toLowerCase()
    );
  } catch {
    // Malformed proof (bad hex, missing fields) is an invalid signature.
    return false;
  }
}

// The deployed Renown API may omit proof.eip712.domain; it's canonical
// (version "1", the credential's chainId), so reconstruct it before verifying.
function withEip712Domain(
  credential: PowerhouseVerifiableCredential,
  chainId: number,
): PowerhouseVerifiableCredential {
  const eip712 = credential.proof.eip712 as
    | Partial<IProof["eip712"]>
    | undefined;
  if (eip712?.domain) return credential;
  return {
    ...credential,
    proof: {
      ...credential.proof,
      eip712: {
        domain: { version: "1", chainId },
        types: CREDENTIAL_TYPES,
        primaryType: "VerifiableCredential",
      },
    },
  };
}

/** Renown did not answer, so nothing is known about the credential. */
export class RenownUnavailableError extends Error {
  constructor(cause: unknown) {
    super(
      `Renown did not answer: ${cause instanceof Error ? cause.message : String(cause)}`,
      { cause },
    );
    this.name = "RenownUnavailableError";
  }
}

export interface FetchDelegationCredentialOptions {
  /** Ethereum address that must have issued the credential. */
  address: string;
  /** Chain id the credential must be scoped to. */
  chainId: number;
  /** App/client DID the credential must delegate to (credentialSubject.id). */
  appDid: string;
  /** Renown service base URL. Defaults to DEFAULT_RENOWN_URL. */
  baseUrl?: string;
  /** Switchboard GraphQL endpoint; when reachable, read the reactor directly. */
  switchboardUrl?: string;
  /** In-process Switchboard reader; wins over any URL and skips discovery. */
  switchboardRequest?: SwitchboardRequestFn;
  /** Probe {baseUrl}/api/switchboard for an endpoint (default true). */
  discover?: boolean;
  /** Re-verify the EIP-712 proof signature (default true). */
  verifySignature?: boolean;
  /**
   * Throw {@link RenownUnavailableError} when Renown does not answer, instead
   * of returning undefined as for a credential it does not have (default false).
   */
  throwOnUnavailable?: boolean;
}

// Fetch + binding/expiry-validate the credential over the Renown REST API.
async function fetchDelegationCredentialRest(params: {
  address: string;
  chainId: number;
  appDid: string;
  baseUrl: string;
}): Promise<PowerhouseVerifiableCredential | undefined> {
  const { address, chainId, appDid, baseUrl } = params;
  const url = new URL(
    `/api/auth/credential?address=${encodeURIComponent(address)}&chainId=${encodeURIComponent(chainId)}&connectId=${encodeURIComponent(appDid)}&appId=${encodeURIComponent(appDid)}`,
    baseUrl,
  );
  const response = await fetch(url, { method: "GET" });
  if (response.status >= 500 || response.status === 429) {
    throw new Error(`Failed to get credential: ${response.status}`);
  }
  if (!response.ok) return undefined;
  const { credential } = (await response.json()) as {
    credential?: PowerhouseVerifiableCredential;
  };
  if (!credential) return undefined;

  // Binding (issuer.id = did:pkh:<networkId>:<chainId>:<address>).
  if (!credentialIssuedTo(credential, address, chainId, appDid)) {
    return undefined;
  }

  // Reject an expired credential (revocation drops it from the endpoint
  // instead); a malformed date (NaN) counts as invalid, not non-expiring.
  if (credential.expirationDate) {
    const expiresAt = Date.parse(credential.expirationDate);
    if (Number.isNaN(expiresAt) || expiresAt <= Date.now()) {
      return undefined;
    }
  }

  return credential;
}

/** True when the credential's EIP-712 proof, on `chainId`, was signed by its
 * issuer address. Binding and expiry are the caller's to check. */
export async function verifyDelegationProof(
  credential: PowerhouseVerifiableCredential,
  chainId: number,
): Promise<boolean> {
  const withDomain = withEip712Domain(credential, chainId);
  return (
    withDomain.proof.eip712.domain.chainId === chainId &&
    (await verifyCredentialSignature(withDomain))
  );
}

// Optionally re-verify the EIP-712 proof; returns the credential or undefined.
async function finalizeCredential(
  credential: PowerhouseVerifiableCredential,
  chainId: number,
  verifySignature: boolean,
): Promise<PowerhouseVerifiableCredential | undefined> {
  if (!verifySignature) return credential;
  if (!(await verifyDelegationProof(credential, chainId))) {
    return undefined;
  }
  return withEip712Domain(credential, chainId);
}

// Fetch the Renown delegation credential for (address, chainId) and validate it
// delegates to `appDid`; returns it, or undefined if absent/invalid. Throws only
// with `throwOnUnavailable`.
export async function fetchDelegationCredential(
  options: FetchDelegationCredentialOptions,
): Promise<PowerhouseVerifiableCredential | undefined> {
  const {
    address,
    chainId,
    appDid,
    switchboardUrl,
    switchboardRequest,
    discover = true,
    verifySignature = true,
    throwOnUnavailable = false,
  } = options;
  const explicitBaseUrl = options.baseUrl;
  const baseUrl = explicitBaseUrl ?? DEFAULT_RENOWN_URL;
  let credential: PowerhouseVerifiableCredential | undefined;
  try {
    // A local reader or explicit switchboardUrl is used directly; otherwise
    // discover from the base URL unless the caller already resolved it.
    const source: SwitchboardSource | undefined =
      switchboardRequest ??
      (switchboardUrl
        ? switchboardUrl
        : discover && explicitBaseUrl
          ? await resolveSwitchboardEndpoint({ baseUrl })
          : undefined);

    credential = source
      ? await new SwitchboardClient(source).getCredential({
          address,
          chainId,
          appDid,
        })
      : await fetchDelegationCredentialRest({
          address,
          chainId,
          appDid,
          baseUrl,
        });
  } catch (error) {
    if (throwOnUnavailable) throw new RenownUnavailableError(error);
    return undefined;
  }

  if (!credential) return undefined;
  try {
    return await finalizeCredential(credential, chainId, verifySignature);
  } catch {
    return undefined;
  }
}

/**
 * What Renown says of a credential. `absent`: it answered and holds none for
 * the binding (never registered). `unknown` means it did not answer, and is
 * never read as revoked: an outage must not stop anything.
 */
export type DelegationCredentialStatus =
  | "active"
  | "revoked"
  | "expired"
  | "absent"
  | "unknown";

export interface CheckDelegationCredentialOptions {
  address: string;
  chainId: number;
  appDid: string;
  /** Renown service base URL. Defaults to DEFAULT_RENOWN_URL. */
  baseUrl?: string;
  /** Switchboard GraphQL endpoint; wins over the REST lookup. */
  switchboardUrl?: string;
  /** In-process Switchboard reader; wins over any URL. */
  switchboardRequest?: SwitchboardRequestFn;
  /**
   * The credential's own expiry, when the caller holds it. The REST endpoint
   * answers with active credentials only, so this tells a credential that
   * expired from one revoked.
   */
  expirationDate?: string;
  /** How long Renown has to answer, over either transport. Defaults to 5 seconds. */
  timeoutMs?: number;
}

export interface DelegationCredentialCheck {
  status: DelegationCredentialStatus;
  /** The active credential, proof verified. */
  credential?: PowerhouseVerifiableCredential;
}

const DEFAULT_CHECK_TIMEOUT_MS = 5_000;

// Delegates to this app DID, issued by this address on this chain.
function credentialIssuedTo(
  credential: PowerhouseVerifiableCredential,
  address: string,
  chainId: number,
  appDid: string,
): boolean {
  const [, , , issuerChainId, issuerAddress] = credential.issuer.id.split(":");
  return (
    credential.credentialSubject.id === appDid &&
    issuerChainId === String(chainId) &&
    issuerAddress?.toLowerCase() === address.toLowerCase() &&
    credential.issuer.ethereumAddress.toLowerCase() === address.toLowerCase()
  );
}

// A credential Renown no longer serves: past its date, or revoked. With no date
// to go on, a credential that is gone was not expired by anything known here.
function goneStatus(
  expirationDate: string | undefined,
): DelegationCredentialStatus {
  if (!expirationDate) return "revoked";
  const expiresAt = Date.parse(expirationDate);
  return !Number.isNaN(expiresAt) && expiresAt <= Date.now()
    ? "expired"
    : "revoked";
}

async function checkOverRest(
  options: CheckDelegationCredentialOptions,
  baseUrl: string,
): Promise<DelegationCredentialCheck> {
  const { address, chainId, appDid, expirationDate } = options;
  const url = new URL(
    `/api/auth/credential?address=${encodeURIComponent(address)}&chainId=${encodeURIComponent(chainId)}&connectId=${encodeURIComponent(appDid)}&appId=${encodeURIComponent(appDid)}`,
    baseUrl,
  );
  const response = await fetch(url, {
    method: "GET",
    signal: AbortSignal.timeout(options.timeoutMs ?? DEFAULT_CHECK_TIMEOUT_MS),
  });
  if (!response.ok && response.status !== 404) return { status: "unknown" };
  // A JSON body is Renown's own answer; a proxy's 404 page says nothing.
  const body = (await response.json().catch(() => undefined)) as
    | { credential?: PowerhouseVerifiableCredential | null }
    | undefined;
  if (!body) return { status: "unknown" };
  // REST serves active credentials only: with no date, gone is "never held".
  if (!body.credential) {
    return { status: expirationDate ? goneStatus(expirationDate) : "absent" };
  }
  return { status: "active", credential: body.credential };
}

async function checkOverSwitchboard(
  options: CheckDelegationCredentialOptions,
  source: SwitchboardSource,
): Promise<DelegationCredentialCheck> {
  const { address, chainId, appDid, expirationDate } = options;
  const client = new SwitchboardClient(source, {
    timeoutMs: options.timeoutMs ?? DEFAULT_CHECK_TIMEOUT_MS,
  });
  const credential = await client.getCredential({ address, chainId, appDid });
  if (credential) return { status: "active", credential };
  const issued = await client.getIssuedCredentials({
    address,
    chainId,
    appDid,
  });
  // Revoked rows stay in the read model: none means it never held one.
  if (issued.length === 0) return { status: "absent" };
  const latest = issued
    .map((row) => row.expirationDate)
    .filter((date): date is string => Boolean(date))
    .sort()
    .at(-1);
  return { status: goneStatus(latest ?? expirationDate) };
}

/**
 * Asks Renown about a credential, keeping "no" apart from "no answer". Never
 * throws. Used where a definite answer stops something, unlike
 * {@link fetchDelegationCredential}, which reads both as undefined.
 */
export async function checkDelegationCredential(
  options: CheckDelegationCredentialOptions,
): Promise<DelegationCredentialCheck> {
  const source = options.switchboardRequest ?? options.switchboardUrl;
  try {
    const check = source
      ? await checkOverSwitchboard(options, source)
      : await checkOverRest(options, options.baseUrl ?? DEFAULT_RENOWN_URL);
    if (check.status !== "active" || !check.credential) return check;
    const { address, chainId, appDid } = options;
    const verified = credentialIssuedTo(
      check.credential,
      address,
      chainId,
      appDid,
    )
      ? await finalizeCredential(check.credential, chainId, true)
      : undefined;
    return verified
      ? { status: "active", credential: verified }
      : { status: "unknown" };
  } catch {
    return { status: "unknown" };
  }
}

/**
 * What a Renown's read model says of one credential a caller holds, by its
 * id. `active`: a row with that id, not revoked. `revoked`: that row is.
 * `absent`: no row with that id, whatever rows the key's other credentials
 * have there, active, revoked or expired (a read model that never held this
 * one, or has not indexed it yet). `unknown`: no answer. The credential's own
 * expiry is the caller's to check.
 */
export type RecordedCredentialStatus =
  | "active"
  | "revoked"
  | "absent"
  | "unknown";

export interface CheckRecordedCredentialOptions {
  /** The held credential's id. */
  credentialId: string;
  address: string;
  chainId: number;
  appDid: string;
  /** The read model: its GraphQL endpoint, or an in-process reader. */
  source: SwitchboardSource;
  /** How long the read model has to answer. Defaults to 5 seconds. */
  timeoutMs?: number;
}

/**
 * Asks a Renown's read model about one credential, by its id, in one query:
 * the refresh's question of a record (never the door's). Rows for other
 * credentials of the same key are no evidence about this one. Never throws.
 */
export async function checkRecordedCredential(
  options: CheckRecordedCredentialOptions,
): Promise<RecordedCredentialStatus> {
  const { credentialId, address, chainId, appDid } = options;
  try {
    const client = new SwitchboardClient(options.source, {
      timeoutMs: options.timeoutMs ?? DEFAULT_CHECK_TIMEOUT_MS,
    });
    const issued = await client.getIssuedCredentialStatuses({
      address,
      chainId,
      appDid,
    });
    const own = issued.find((row) => row.id === credentialId);
    if (!own) return "absent";
    return own.revoked ? "revoked" : "active";
  } catch {
    return "unknown";
  }
}

export interface VerifiedAuthCredential {
  address: string;
  chainId: number;
  networkId: string;
  /** Owner identity: the pkh DID (did:pkh:<net>:<chainId>:<address>). */
  did: string;
  /** App/client DID the bearer token was issued by. */
  appDid: string;
  credential: PowerhouseVerifiableCredential;
}

export interface VerifyAuthCredentialOptions {
  /** Expected `aud` claim on the bearer token. */
  audience?: string;
  /**
   * The verifier's audience set (F3g), as `verifyAuthBearerToken` takes it:
   * the bearer's `aud` must name one of these authorities (a URL counts by
   * its authority), and a 6.4 bearer that names no host is refused; a 6.3
   * one without `aud` passes. Wins over `audience`.
   */
  audiences?: Iterable<string>;
  /** Renown service base URL. */
  renownUrl?: string;
  /** Switchboard GraphQL endpoint; when reachable, read the reactor directly. */
  switchboardUrl?: string;
  /** In-process Switchboard reader; wins over any URL and skips discovery. */
  switchboardRequest?: SwitchboardRequestFn;
  /** Re-verify the credential's EIP-712 proof (default true). */
  verifySignature?: boolean;
}

// Verify a renown bearer token end to end: check the JWT, then fetch+verify the
// matching credential. Resolves the owner identity, or undefined. No throw.
export async function verifyAuthCredential(
  jwt: string,
  options: VerifyAuthCredentialOptions = {},
): Promise<VerifiedAuthCredential | undefined> {
  const verified = await verifyAuthBearerToken(
    jwt,
    options.audiences !== undefined
      ? { audiences: options.audiences }
      : { audience: options.audience },
  );
  if (!verified) return undefined;

  const { address, chainId, networkId } =
    verified.verifiableCredential.credentialSubject;
  const appDid = verified.issuer;
  const credential = await fetchDelegationCredential({
    address,
    chainId,
    appDid,
    baseUrl: options.renownUrl,
    switchboardUrl: options.switchboardUrl,
    switchboardRequest: options.switchboardRequest,
    verifySignature: options.verifySignature,
  });
  if (!credential) return undefined;

  return {
    address,
    chainId,
    networkId,
    did: credential.issuer.id,
    appDid,
    credential,
  };
}
