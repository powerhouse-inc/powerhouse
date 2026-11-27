import type { JwtCredentialPayload } from "did-jwt-vc";
import { createVerifiableCredentialJwt, verifyCredential } from "did-jwt-vc";
import { Resolver } from "did-resolver";
import { getResolver as keyDidResolver } from "key-did-resolver";
import {
  AUDIENCE_MISMATCH,
  AUDIENCE_MISSING,
  audienceIn,
  BAD_BEARER,
  BEARER_AUDIENCE_CLAIM,
  type BearerRefusal,
} from "./bearer-audience.js";

/**
 * How long a 6.4 bearer that names no host (`aud: false`, the retry for a
 * pre-F3g host) lives at most, in seconds, whatever its caller asks.
 */
export const NAMELESS_BEARER_MAX_SECONDS = 60;
import {
  CARRIED_CREDENTIAL_CLAIM,
  compactCarriedCredential,
} from "./carried-credential.js";
import type {
  AuthVerifiedCredential,
  CreateBearerTokenOptions,
  IAuthCredentialSubject,
  Issuer,
  PKHDid,
  VerifiedCredential,
} from "./types.js";

export type ILogger = {
  level: "verbose" | "debug" | "info" | "warn" | "error";

  verbose: (message: string, ...replacements: any[]) => void;
  debug: (message: string, ...replacements: any[]) => void;
  info: (message: string, ...replacements: any[]) => void;
  warn: (message: string, ...replacements: any[]) => void;
  error: (message: string, ...replacements: any[]) => void;
};

/**
 * Parse a DID:pkh string to extract network, chain ID, and address information
 * @param did - The DID string in format "did:pkh:networkId:chainId:address"
 * @returns Parsed DID information
 * @throws Error if the DID format is invalid
 */
export function parsePkhDid(did: string): PKHDid {
  const parts = did.split(":");
  if (!did.startsWith("did:pkh:") || parts.length !== 5) {
    throw new Error("Invalid pkh did");
  }
  const [, , networkId, chainIdStr, address] = parts;

  if (!address.startsWith("0x")) {
    throw new Error(`Invalid address: ${address}`);
  }

  const chainId = Number(chainIdStr);
  if (isNaN(chainId)) {
    throw new Error(`Invalid chain id: ${chainIdStr}`);
  }

  return {
    chainId,
    networkId,
    address: address as PKHDid["address"],
  };
}

export interface VerifyAuthBearerTokenOptions {
  /** Expected `aud` claim. Required when verifying tokens that include an
   *  audience claim — did-jwt rejects them otherwise with
   *  `invalid_config: JWT audience is required but your app address has not
   *  been configured`. Tokens minted without `aud` are unaffected. Ignored
   *  when `audiences` is given. */
  audience?: string;
  /**
   * A host's audience set (F3g): the authorities (`host[:port]`, lower case,
   * default port dropped) a bearer sent to it may name. With it, a bearer
   * whose `aud` names none of them is refused (`audience-mismatch`), and one
   * that carries the marker ({@link BEARER_AUDIENCE_CLAIM}) without an `aud`
   * too (`audience-missing`); a bearer with neither passes as before (a 6.3
   * client's). An `aud` that is a URL counts by its authority.
   */
  audiences?: Iterable<string>;
  /** Told why a bearer is refused, before the answer `false`. */
  onRefused?: (reason: BearerRefusal) => void;
}

/** The claims of `jwt`, read without verifying it; undefined when malformed. */
function unverifiedClaims(jwt: string): Record<string, unknown> | undefined {
  const parts = jwt.split(".");
  if (parts.length !== 3) return undefined;
  try {
    const base64 = parts[1].replace(/-/g, "+").replace(/_/g, "/");
    const json = new TextDecoder().decode(
      Uint8Array.from(atob(base64), (c) => c.charCodeAt(0)),
    );
    const claims = JSON.parse(json) as unknown;
    return claims && typeof claims === "object"
      ? (claims as Record<string, unknown>)
      : undefined;
  } catch {
    return undefined;
  }
}

async function verifiedBearer(
  jwt: string,
  audience: string | undefined,
): Promise<false | AuthVerifiedCredential> {
  try {
    const now = parseInt(String(Date.now() / 1000));
    const verified: VerifiedCredential = await verifyCredential(
      jwt,
      getResolver(),
      {
        ...(audience !== undefined && { audience }),
        policies: {
          now: parseInt(String(Date.now() / 1000)),
          expirationDate: true,
          issuanceDate: true,
        },
      },
    );

    if (verified.payload.exp && verified.payload.exp < now) {
      return false;
    }
    assertIsAuthCredential(verified);
    return verified;
  } catch (e) {
    console.error(e);
    return false;
  }
}

export async function verifyAuthBearerToken(
  jwt: string,
  options?: VerifyAuthBearerTokenOptions,
): Promise<false | AuthVerifiedCredential> {
  const refuse = (reason: BearerRefusal) => {
    options?.onRefused?.(reason);
    return false as const;
  };
  if (options?.audiences === undefined) {
    const verified = await verifiedBearer(jwt, options?.audience);
    return verified || refuse(BAD_BEARER);
  }
  const audiences = new Set(options.audiences);
  const claims = unverifiedClaims(jwt);
  if (!claims) return refuse(BAD_BEARER);
  const named = (Array.isArray(claims.aud) ? claims.aud : [claims.aud]).filter(
    (aud): aud is string => typeof aud === "string",
  );
  // did-jwt checks the signature with the `aud` it is handed: the one that
  // names this host, else the token's own, to refuse only a genuine bearer
  // for naming another host.
  const match = named.find((aud) => audienceIn(aud, audiences));
  const verified = await verifiedBearer(jwt, match ?? named[0]);
  if (!verified) return refuse(BAD_BEARER);
  if (named.length > 0 && match === undefined) {
    return refuse(AUDIENCE_MISMATCH);
  }
  if (
    named.length === 0 &&
    verified.payload[BEARER_AUDIENCE_CLAIM] !== undefined
  ) {
    return refuse(AUDIENCE_MISSING);
  }
  return verified;
}

export function assertIsAuthCredential(
  credential: VerifiedCredential,
): asserts credential is AuthVerifiedCredential {
  const subjectKeys = Object.keys(
    credential.verifiableCredential.credentialSubject,
  );
  if (
    !["address", "chainId", "networkId"].every((key) =>
      subjectKeys.includes(key),
    )
  ) {
    throw new Error(
      "Invalid Auth Credential Subject:" +
        JSON.stringify(
          credential.verifiableCredential.credentialSubject,
          null,
          2,
        ),
    );
  }
}

export async function createAuthBearerToken(
  chainId: number,
  networkId: string,
  address: string,
  issuer: Issuer,
  options?: CreateBearerTokenOptions,
) {
  const carried = options?.credential
    ? compactCarriedCredential(options.credential)
    : undefined;
  // `aud: false`: for a host that reads no `aud` (the one retry for a
  // pre-F3g host). A hostile host that pretends to be old gets this bearer,
  // which 6.3 hosts take: it lives a minute at most, whatever was asked.
  const forOldHost = options?.aud === false;
  const asked = options?.expiresIn;
  const expiresIn = forOldHost
    ? asked !== undefined && asked > 0
      ? Math.min(asked, NAMELESS_BEARER_MAX_SECONDS)
      : NAMELESS_BEARER_MAX_SECONDS
    : asked;
  const vcPayload: JwtCredentialPayload = {
    sub: issuer.did,
    vc: {
      "@context": ["https://www.w3.org/2018/credentials/v1"],
      type: ["VerifiableCredential"],
      credentialSubject: {
        chainId,
        networkId,
        address,
      } satisfies IAuthCredentialSubject,
    },
    ...(typeof options?.aud === "string" ? { aud: options.aud } : {}),
    // Every bearer says it names its host when it has an `aud` (F3g).
    [BEARER_AUDIENCE_CLAIM]: 1,
    ...(carried ? { [CARRIED_CREDENTIAL_CLAIM]: carried } : {}),
  };

  const jwt = await createVerifiableCredentialJwt(vcPayload, issuer, {
    expiresIn,
  });
  return jwt;
}

export const getResolver = () => {
  const keyResolver = keyDidResolver();
  if (!keyResolver) {
    throw new Error("Failed to get key resolver");
  }

  return new Resolver(keyResolver);
};
