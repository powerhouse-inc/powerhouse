import {
  createAction,
  type Action,
} from "@powerhousedao/shared/document-model";
import { CREDENTIAL_TYPES } from "./constants.js";
import type {
  PowerhouseVerifiableCredential,
  ProfileFetcher,
  RenownProfile,
} from "./types.js";

/** Thrown by `signIn` when the instance has no switchboard to write the
 * credential to, so a host can fall back to the Renown redirect flow. */
export class MissingSwitchboardError extends Error {
  constructor() {
    super(
      "signIn requires a switchboard endpoint. Set switchboardUrl or a discoverable baseUrl.",
    );
    this.name = "MissingSwitchboardError";
  }

  /** `instanceof` fails across duplicate SDK copies, so match by name too. */
  static is(error: unknown): error is MissingSwitchboardError {
    return (
      error instanceof MissingSwitchboardError ||
      (error instanceof Error && error.name === "MissingSwitchboardError")
    );
  }
}

// Per-user drive convention shared with the Renown app: `renown-<address>`.
// The read-model ignores driveId, but we pass it for parity.
function userDriveId(address: string): string {
  return `renown-${address.toLowerCase()}`;
}

// Flat row returned by the `renownCredentials` read-model query.
interface ReadRenownCredential {
  documentId: string;
  credentialId: string;
  context: string[];
  type: string[];
  issuerId: string;
  issuerEthereumAddress: string;
  issuanceDate: string;
  expirationDate: string | null;
  credentialSubjectId: string | null;
  credentialSubjectApp: string;
  credentialStatusId: string | null;
  credentialStatusType: string | null;
  credentialSchemaId: string;
  credentialSchemaType: string;
  proofVerificationMethod: string;
  proofEthereumAddress: string;
  proofCreated: string;
  proofPurpose: string;
  proofType: string;
  proofValue: string;
  proofEip712Domain: string;
  proofEip712PrimaryType: string;
  revoked: boolean;
}

// Flat row returned by the `renownUsers` read-model query.
interface ReadRenownUser {
  documentId: string;
  username: string | null;
  ethAddress: string | null;
  userImage: string | null;
  createdAt: string;
  updatedAt: string;
}

const CREDENTIALS_QUERY = /* GraphQL */ `
  query RenownCredentials($input: RenownCredentialsInput!) {
    renownCredentials(input: $input) {
      documentId
      credentialId
      context
      type
      issuerId
      issuerEthereumAddress
      issuanceDate
      expirationDate
      credentialSubjectId
      credentialSubjectApp
      credentialStatusId
      credentialStatusType
      credentialSchemaId
      credentialSchemaType
      proofVerificationMethod
      proofEthereumAddress
      proofCreated
      proofPurpose
      proofType
      proofValue
      proofEip712Domain
      proofEip712PrimaryType
      revoked
    }
  }
`;

const USERS_QUERY = /* GraphQL */ `
  query RenownUsers($input: RenownUsersInput!) {
    renownUsers(input: $input) {
      documentId
      username
      ethAddress
      userImage
      createdAt
      updatedAt
    }
  }
`;

const CREATE_EMPTY_DOCUMENT_MUTATION = /* GraphQL */ `
  mutation CreateEmptyDocument(
    $documentType: String!
    $parentIdOrSlug: String
  ) {
    createEmptyDocument(
      documentType: $documentType
      parentIdOrSlug: $parentIdOrSlug
    ) {
      id
    }
  }
`;

const MUTATE_DOCUMENT_MUTATION = /* GraphQL */ `
  mutation MutateDocument(
    $documentIdOrSlug: String!
    $actions: [ActionInput!]!
  ) {
    mutateDocument: execute(
      documentIdOrSlug: $documentIdOrSlug
      actions: $actions
    ) {
      id
    }
  }
`;

/* Switchboards older than 6.2.2-dev.54 have no `execute`; their `mutateDocument`
   takes the same envelopes as untyped JSON. Same selection, so one result shape.
   They also predate `documentIdOrSlug`, so this one keeps `documentIdentifier`. */
const LEGACY_MUTATE_DOCUMENT_MUTATION = /* GraphQL */ `
  mutation MutateDocument(
    $documentIdentifier: String!
    $actions: [JSONObject!]!
  ) {
    mutateDocument(documentIdentifier: $documentIdentifier, actions: $actions) {
      id
    }
  }
`;

// graphql-js validation failure for a field the server's schema lacks.
function isUnknownExecuteField(error: unknown): boolean {
  return (
    error instanceof Error &&
    /Cannot query field "execute" on type "Mutation"/.test(error.message)
  );
}

// Dedicated renown-package mutations that write through the reactor client,
// bypassing the authorization policy so unauthenticated sign-in can bootstrap.
const ISSUE_CREDENTIAL_MUTATION = /* GraphQL */ `
  mutation RenownIssueCredential(
    $input: RenownCredential_InitInput!
    $username: String
    $userImage: String
    $userDocId: PHID
  ) {
    renown_issueCredential(
      input: $input
      username: $username
      userImage: $userImage
      userDocId: $userDocId
    )
  }
`;

const UPSERT_PROFILE_MUTATION = /* GraphQL */ `
  mutation RenownUpsertProfile(
    $address: String!
    $username: String
    $userImage: String
    $signature: String
    $timestamp: String
  ) {
    renown_upsertProfile(
      address: $address
      username: $username
      userImage: $userImage
      signature: $signature
      timestamp: $timestamp
    )
  }
`;

const REVOKE_CREDENTIAL_MUTATION = /* GraphQL */ `
  mutation RenownRevokeCredential(
    $credentialId: String!
    $signature: String
    $timestamp: String
  ) {
    renown_revokeCredential(
      credentialId: $credentialId
      signature: $signature
      timestamp: $timestamp
    )
  }
`;

/** How a caller authorizes a Renown write: a login (bearer) token for the
 * address, or that address's `personal_sign` over the canonical message
 * (`revokeMessage` / `profileMessage`) with the ISO-8601 timestamp it signed. */
export type RenownWriteAuth =
  | { token: string }
  | { signature: string; timestamp: string };

// Split a RenownWriteAuth into the bearer token and the signature variables.
function authParts(auth: RenownWriteAuth): {
  token?: string;
  signed: { signature?: string; timestamp?: string };
} {
  return "token" in auth
    ? { token: auth.token, signed: {} }
    : {
        signed: { signature: auth.signature, timestamp: auth.timestamp },
      };
}

const RENOWN_CREDENTIAL_DOC_TYPE = "powerhouse/renown-credential";
const RENOWN_USER_DOC_TYPE = "powerhouse/renown-user";

// A `"name"` quote as graphql-js writes it; `\"` too, for transports that
// relay the errors JSON-encoded inside their own message.
function quoted(name: string): string {
  return `\\\\?"${name}\\\\?"`;
}

// True when `error` says the switchboard's schema lacks `field` itself (or
// one of `types`) — an older renown-package without the renown-auth subgraph.
// Anything else, including a NEW server's input-coercion failure such as
// `Variable "$input" got invalid value …; Field "x" is not defined by type
// "RenownCredential_InitInput"`, is a rejection and must not fall back.
function isUnknownSchemaError(
  error: unknown,
  field: string,
  ...types: string[]
): boolean {
  const message = error instanceof Error ? error.message : String(error);
  if (new RegExp(`Cannot query field ${quoted(field)}`).test(message)) {
    return true;
  }
  return (
    !message.includes("got invalid value") &&
    types.some((type) =>
      new RegExp(`Unknown type ${quoted(type)}`).test(message),
    )
  );
}

// Rebuild the nested EIP-712 verifiable credential from a flat read-model row.
function reshapeCredential(
  row: ReadRenownCredential,
): PowerhouseVerifiableCredential {
  // `proofEip712Domain` is stored as a JSON string ({ version, chainId }).
  const domain = JSON.parse(row.proofEip712Domain) as {
    version: string;
    chainId: number;
  };

  return {
    "@context": row.context,
    type: row.type,
    id: row.credentialId,
    issuer: {
      id: row.issuerId,
      ethereumAddress: row.issuerEthereumAddress as `0x${string}`,
    },
    credentialSubject: {
      id: row.credentialSubjectId ?? "",
      app: row.credentialSubjectApp,
    },
    credentialSchema: {
      id: row.credentialSchemaId,
      type: row.credentialSchemaType,
    },
    ...(row.credentialStatusId
      ? {
          credentialStatus: {
            id: row.credentialStatusId,
            type: row.credentialStatusType ?? "",
          },
        }
      : {}),
    issuanceDate: row.issuanceDate,
    expirationDate: row.expirationDate ?? "",
    proof: {
      type: row.proofType,
      created: row.proofCreated,
      verificationMethod: row.proofVerificationMethod,
      proofPurpose: row.proofPurpose,
      proofValue: row.proofValue,
      ethereumAddress: row.proofEthereumAddress as `0x${string}`,
      eip712: {
        domain,
        types: CREDENTIAL_TYPES,
        primaryType: "VerifiableCredential",
      },
    },
  };
}

// The chain id in a `did:pkh:<net>:<chainId>:<address>` issuer id.
function issuerChainId(issuerId: string): string | undefined {
  return issuerId.split(":")[3];
}

// The address in a `did:pkh:<net>:<chainId>:<address>` issuer id.
function issuerDidAddress(issuerId: string): string | undefined {
  return issuerId.split(":")[4];
}

// Re-check the delegation binding instead of trusting the read-model's
// `did`/`ethAddress` filters, matching the REST path in `credential.ts`.
function bindsTo(
  row: ReadRenownCredential,
  address: string,
  chainId: number,
  appDid: string,
): boolean {
  return !row.revoked && issuedTo(row, address, chainId, appDid);
}

function issuedTo(
  row: ReadRenownCredential,
  address: string,
  chainId: number,
  appDid: string,
): boolean {
  const expected = address.toLowerCase();
  return (
    row.credentialSubjectId === appDid &&
    issuerChainId(row.issuerId) === String(chainId) &&
    issuerDidAddress(row.issuerId)?.toLowerCase() === expected &&
    row.issuerEthereumAddress.toLowerCase() === expected
  );
}

/**
 * A GraphQL error answer: the messages joined, as before, and the
 * `extensions.code` of each error that named one, so a caller can tell an
 * answer apart by its code instead of its wording.
 */
export class SwitchboardRequestError extends Error {
  readonly codes: readonly string[];
  /** The HTTP status the answer came with, when it came over HTTP. */
  readonly status?: number;
  /** Why a host refused the request's bearer (F3g), when it named a reason. */
  readonly reason?: string;

  constructor(
    errors: readonly { message: string; extensions?: unknown }[],
    http: { status?: number; reason?: string } = {},
  ) {
    super(errors.map((e) => e.message).join("; "));
    this.name = "SwitchboardRequestError";
    this.codes = errors.flatMap((e) => {
      const code = (e.extensions as { code?: unknown } | undefined)?.code;
      return typeof code === "string" ? [code] : [];
    });
    if (http.status !== undefined) this.status = http.status;
    if (http.reason !== undefined) this.reason = http.reason;
  }
}

/** An HTTP answer that was no GraphQL answer: its status, and the reason a refusal named. */
export class SwitchboardHttpError extends Error {
  constructor(
    readonly status: number,
    readonly reason?: string,
  ) {
    super(`Switchboard request failed: ${status}`);
    this.name = "SwitchboardHttpError";
  }
}

/**
 * The status and reason of a request a switchboard refused (F3g's refusals
 * name a reason; a pre-F3g host's do not), for the retry without `aud`.
 */
export function switchboardRefusalOf(
  error: unknown,
): { status: number; reason?: string } | undefined {
  const { status, reason } = (error ?? {}) as {
    status?: unknown;
    reason?: unknown;
  };
  if (typeof status !== "number") return undefined;
  return typeof reason === "string" ? { status, reason } : { status };
}

/** The reason a refused answer names: its body's `reason`, an error's, else `WWW-Authenticate`'s. */
function refusalReasonOf(
  response: Response,
  body: { reason?: unknown; errors?: { extensions?: unknown }[] } | undefined,
): string | undefined {
  if (typeof body?.reason === "string") return body.reason;
  for (const error of body?.errors ?? []) {
    const reason = (error.extensions as { reason?: unknown } | undefined)
      ?.reason;
    if (typeof reason === "string") return reason;
  }
  const challenge =
    typeof response.headers?.get === "function"
      ? response.headers.get("www-authenticate")
      : null;
  return challenge
    ? /error_description="([^"]*)"/.exec(challenge)?.[1]
    : undefined;
}

/** Per-request options: `token` is a Renown bearer token that authenticates
 * the request (sent as `Authorization: Bearer <token>` over HTTP). */
export interface SwitchboardRequestOptions {
  token?: string;
}

/** Runs a GraphQL document against a Switchboard and resolves its `data`;
 * throws on transport or GraphQL errors. */
export type SwitchboardRequestFn = (
  query: string,
  variables: Record<string, unknown>,
  options?: SwitchboardRequestOptions,
) => Promise<unknown>;

/** Where a SwitchboardClient reads from: an HTTP endpoint or a local executor. */
export type SwitchboardSource = string | SwitchboardRequestFn;

/** One issued credential as the read model lists it: its id, and whether revoked there. */
export type IssuedCredentialStatus = { id: string; revoked: boolean };

/**
 * A credential as the renown-package's credential document takes it: the
 * input of `renown_issueCredential`, and of its document's INIT action.
 */
export function renownCredentialInput(
  credential: PowerhouseVerifiableCredential,
): Record<string, unknown> {
  return {
    id: credential.id,
    context: credential["@context"],
    type: credential.type,
    issuer: {
      id: credential.issuer.id,
      ethereumAddress: credential.issuer.ethereumAddress,
    },
    credentialSubject: {
      id: credential.credentialSubject.id,
      app: credential.credentialSubject.app,
    },
    credentialSchema: {
      id: credential.credentialSchema.id,
      type: credential.credentialSchema.type,
    },
    issuanceDate: credential.issuanceDate,
    expirationDate: credential.expirationDate || undefined,
    proof: {
      type: credential.proof.type,
      created: credential.proof.created,
      verificationMethod: credential.proof.verificationMethod,
      proofPurpose: credential.proof.proofPurpose,
      proofValue: credential.proof.proofValue,
      ethereumAddress: credential.proof.ethereumAddress,
      eip712: {
        domain: {
          version: credential.proof.eip712.domain.version,
          chainId: credential.proof.eip712.domain.chainId,
        },
        primaryType: credential.proof.eip712.primaryType,
      },
    },
  };
}

// Reads and writes a Switchboard reactor's `renown-read-model` subgraph and
// document mutations over GraphQL, replacing the Renown Next.js REST proxy.
export class SwitchboardClient {
  #endpoint: string | undefined;
  #transport: SwitchboardRequestFn;
  // Set once the switchboard has rejected `execute`, so later writes skip the probe.
  #legacyMutate = false;

  /** `timeoutMs` bounds each HTTP request; a local executor is not bounded. */
  constructor(source: SwitchboardSource, options: { timeoutMs?: number } = {}) {
    if (typeof source === "string") {
      this.#endpoint = source;
      this.#transport = (query, variables, requestOptions) =>
        this.#post(
          source,
          query,
          variables,
          requestOptions?.token,
          options.timeoutMs,
        );
    } else {
      this.#transport = source;
    }
  }

  /** The HTTP endpoint, or undefined when reading through a local executor. */
  get endpoint(): string | undefined {
    return this.#endpoint;
  }

  async #post(
    endpoint: string,
    query: string,
    variables: Record<string, unknown>,
    token?: string,
    timeoutMs?: number,
  ): Promise<unknown> {
    const response = await fetch(endpoint, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: JSON.stringify({ query, variables }),
      ...(timeoutMs !== undefined
        ? { signal: AbortSignal.timeout(timeoutMs) }
        : {}),
    });
    /* A validation failure comes back as 400 WITH a GraphQL error body, so read
       it before judging the status: the messages say what was wrong, the code
       only that something was. */
    const body = (await response.json().catch(() => undefined)) as
      | {
          data?: unknown;
          reason?: unknown;
          errors?: { message: string; extensions?: unknown }[];
        }
      | undefined;
    const reason = response.ok ? undefined : refusalReasonOf(response, body);
    const http = {
      status: response.status,
      ...(reason !== undefined ? { reason } : {}),
    };
    if (body?.errors?.length) {
      throw new SwitchboardRequestError(body.errors, http);
    }
    if (!response.ok || !body) {
      throw new SwitchboardHttpError(response.status, reason);
    }
    // `#request` rejects an empty `data` for every transport, HTTP or local.
    return body.data;
  }

  async #request<T>(
    query: string,
    variables: Record<string, unknown>,
    token?: string,
  ): Promise<T> {
    const data = await (token
      ? this.#transport(query, variables, { token })
      : this.#transport(query, variables));
    if (!data) {
      throw new Error("Switchboard returned no data");
    }
    return data as T;
  }

  // Fetch the active delegation credential for (address, chainId) that delegates
  // to `appDid`: re-check the binding, drop expired, return most recent.
  async getCredential(params: {
    address: string;
    chainId: number;
    appDid: string;
  }): Promise<PowerhouseVerifiableCredential | undefined> {
    const { address, chainId, appDid } = params;
    const { renownCredentials } = await this.#request<{
      renownCredentials: ReadRenownCredential[];
    }>(CREDENTIALS_QUERY, {
      input: {
        driveId: userDriveId(address),
        ethAddress: address.toLowerCase(),
        did: appDid,
        includeRevoked: false,
      },
    });

    const now = Date.now();
    const candidates = renownCredentials
      .filter((row) => bindsTo(row, address, chainId, appDid))
      .filter((row) => {
        if (!row.expirationDate) return true;
        const expiresAt = Date.parse(row.expirationDate);
        return !Number.isNaN(expiresAt) && expiresAt > now;
      })
      .sort((a, b) => Date.parse(b.issuanceDate) - Date.parse(a.issuanceDate));

    const mostRecent = candidates.at(0);
    return mostRecent ? reshapeCredential(mostRecent) : undefined;
  }

  // The read model's rows for every credential (address, chainId) issued to
  // `appDid`, revoked and expired included, the binding re-checked.
  async #issuedRows(params: {
    address: string;
    chainId: number;
    appDid: string;
  }): Promise<ReadRenownCredential[]> {
    const { address, chainId, appDid } = params;
    const { renownCredentials } = await this.#request<{
      renownCredentials: ReadRenownCredential[];
    }>(CREDENTIALS_QUERY, {
      input: {
        driveId: userDriveId(address),
        ethAddress: address.toLowerCase(),
        did: appDid,
        includeRevoked: true,
      },
    });
    return renownCredentials.filter((row) =>
      issuedTo(row, address, chainId, appDid),
    );
  }

  // Every credential (address, chainId) issued to `appDid`, revoked and expired
  // included: that the address once delegated to the key does not change.
  async getIssuedCredentials(params: {
    address: string;
    chainId: number;
    appDid: string;
  }): Promise<PowerhouseVerifiableCredential[]> {
    const credentials: PowerhouseVerifiableCredential[] = [];
    for (const row of await this.#issuedRows(params)) {
      try {
        credentials.push(reshapeCredential(row));
      } catch {
        // A row whose proof domain does not parse cannot verify.
      }
    }
    return credentials;
  }

  /**
   * Of every credential (address, chainId) issued to `appDid`, revoked and
   * expired included, its id and whether the read model revoked it. For a
   * caller holding one of them this says of that credential alone: a row with
   * its id, not revoked, means it is held; revoked, withdrawn; no row with its
   * id, that this read model never held it (or has not indexed it yet), what
   * the rows for the key's other credentials say notwithstanding.
   */
  async getIssuedCredentialStatuses(params: {
    address: string;
    chainId: number;
    appDid: string;
  }): Promise<IssuedCredentialStatus[]> {
    return (await this.#issuedRows(params)).map((row) => ({
      id: row.credentialId,
      revoked: row.revoked,
    }));
  }

  // Look up a Renown profile by ethereum address via the `renownUsers` query.
  async getProfileByAddress(
    address: string,
  ): Promise<RenownProfile | undefined> {
    const { renownUsers } = await this.#request<{
      renownUsers: ReadRenownUser[];
    }>(USERS_QUERY, {
      input: {
        driveId: userDriveId(address),
        ethAddresses: [address.toLowerCase()],
      },
    });

    const user = renownUsers.at(0);
    if (!user) return undefined;
    return {
      documentId: user.documentId,
      username: user.username,
      ethAddress: user.ethAddress,
      userImage: user.userImage,
      createdAt: user.createdAt,
      updatedAt: user.updatedAt,
    };
  }

  // Create an empty document of the given type; returns its document id.
  // Pass a bearer token to authenticate the write when auth is enabled.
  async createEmptyDocument(
    documentType: string,
    parentIdentifier?: string,
    token?: string,
  ): Promise<string> {
    const { createEmptyDocument } = await this.#request<{
      createEmptyDocument: { id: string };
    }>(
      CREATE_EMPTY_DOCUMENT_MUTATION,
      { documentType, parentIdOrSlug: parentIdentifier },
      token,
    );
    return createEmptyDocument.id;
  }

  // Apply reactor action envelopes to a document; returns its document id.
  // Pass a bearer token to authenticate the write when auth is enabled.
  async mutateDocument(
    documentIdentifier: string,
    actions: Action[],
    token?: string,
  ): Promise<string> {
    if (!this.#legacyMutate) {
      try {
        const { mutateDocument } = await this.#request<{
          mutateDocument: { id: string };
        }>(
          MUTATE_DOCUMENT_MUTATION,
          { documentIdOrSlug: documentIdentifier, actions },
          token,
        );
        return mutateDocument.id;
      } catch (error) {
        if (!isUnknownExecuteField(error)) throw error;
        this.#legacyMutate = true;
      }
    }
    const { mutateDocument } = await this.#request<{
      mutateDocument: { id: string };
    }>(LEGACY_MUTATE_DOCUMENT_MUTATION, { documentIdentifier, actions }, token);
    return mutateDocument.id;
  }

  // Issue a signed credential via the renown-package `renown_issueCredential`
  // mutation, which validates the proof and writes without requiring auth.
  async issueCredential(
    credential: PowerhouseVerifiableCredential,
    parentIdentifier?: string,
  ): Promise<string> {
    const input = renownCredentialInput(credential);
    try {
      const { renown_issueCredential } = await this.#request<{
        renown_issueCredential: string;
      }>(ISSUE_CREDENTIAL_MUTATION, { input });
      return renown_issueCredential;
    } catch (error) {
      // Fallback for a switchboard on an older renown-package without the
      // issuance subgraph: write via the generic reactor mutations instead,
      // which a switchboard that signs no writes for its callers refuses.
      if (
        !isUnknownSchemaError(
          error,
          "renown_issueCredential",
          "RenownCredential_InitInput",
        )
      ) {
        throw error;
      }
      const documentId = await this.createEmptyDocument(
        RENOWN_CREDENTIAL_DOC_TYPE,
        parentIdentifier,
      );
      await this.mutateDocument(documentId, [createAction("INIT", input)]);
      return documentId;
    }
  }

  // Create or update the RenownUser profile for an address via the
  // renown-package `renown_upsertProfile` mutation, authorized by a login token
  // for the address or its personal_sign of `profileMessage`. Returns the
  // profile document id.
  async upsertUserProfile(
    address: string,
    profile: { username?: string; userImage?: string },
    auth: RenownWriteAuth,
  ): Promise<string> {
    const { token, signed } = authParts(auth);
    try {
      const { renown_upsertProfile } = await this.#request<{
        renown_upsertProfile: string;
      }>(
        UPSERT_PROFILE_MUTATION,
        {
          address,
          username: profile.username,
          userImage: profile.userImage,
          ...signed,
        },
        token,
      );
      return renown_upsertProfile;
    } catch (error) {
      // Fallback for a switchboard on an older renown-package without the
      // renown-auth subgraph: write via the generic reactor mutations instead.
      if (!isUnknownSchemaError(error, "renown_upsertProfile")) throw error;
      return this.#legacyUpsertUserProfile(address, profile, token);
    }
  }

  async #legacyUpsertUserProfile(
    address: string,
    profile: { username?: string; userImage?: string },
    token?: string,
  ): Promise<string> {
    const updates: Action[] = [];
    if (profile.username != null) {
      updates.push(
        createAction("SET_USERNAME", { username: profile.username }),
      );
    }
    if (profile.userImage != null) {
      updates.push(
        createAction("SET_USER_IMAGE", { userImage: profile.userImage }),
      );
    }

    const existing = await this.getProfileByAddress(address);
    if (existing) {
      if (updates.length)
        await this.mutateDocument(existing.documentId, updates, token);
      return existing.documentId;
    }

    const documentId = await this.createEmptyDocument(
      RENOWN_USER_DOC_TYPE,
      undefined,
      token,
    );
    await this.mutateDocument(
      documentId,
      [createAction("SET_ETH_ADDRESS", { ethAddress: address }), ...updates],
      token,
    );
    return documentId;
  }

  // Revoke a credential by its VC id (`credential.id`, not its document id) via
  // the renown-package `renown_revokeCredential` mutation, authorized by a
  // login token for the issuer or its personal_sign of `revokeMessage`.
  async revokeCredential(
    credentialId: string,
    auth: RenownWriteAuth,
  ): Promise<void> {
    const { token, signed } = authParts(auth);
    try {
      await this.#request<{ renown_revokeCredential: boolean }>(
        REVOKE_CREDENTIAL_MUTATION,
        { credentialId, ...signed },
        token,
      );
    } catch (error) {
      // Fallback for a switchboard on an older renown-package without the
      // renown-auth subgraph: REVOKE the credential's documents directly.
      if (!isUnknownSchemaError(error, "renown_revokeCredential")) throw error;
      await this.#legacyRevokeCredential(credentialId, token);
    }
  }

  async #legacyRevokeCredential(
    credentialId: string,
    token?: string,
  ): Promise<void> {
    // The read model has no lookup by VC id, so scan the live credentials.
    const { renownCredentials } = await this.#request<{
      renownCredentials: ReadRenownCredential[];
    }>(CREDENTIALS_QUERY, { input: { includeRevoked: false } }, token);
    const documentIds = renownCredentials
      .filter((row) => row.credentialId === credentialId)
      .map((row) => row.documentId);
    if (!documentIds.length) {
      throw new Error(`Credential not found: ${credentialId}`);
    }
    const revokedAt = new Date().toISOString();
    for (const documentId of documentIds) {
      await this.mutateDocument(
        documentId,
        [createAction("REVOKE", { revokedAt, reason: null })],
        token,
      );
    }
  }

  // A ProfileFetcher backed by this client; used as the default when the
  // direct-switchboard flow is active. The `baseUrl` argument is ignored.
  profileFetcher: ProfileFetcher = (user) =>
    this.getProfileByAddress(user.address).catch(() => undefined);
}
