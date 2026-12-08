import { accessTokenArgs } from "@powerhousedao/shared/clis/args";
import { DEFAULT_EXPIRY_SECONDS } from "@powerhousedao/shared/clis/constants";
import { command } from "cmd-ts";

/** What `ph access-token --no-audience` says before it mints. */
export const NO_AUDIENCE_WARNING =
  "Warning: this token names no host (--no-audience). Every 6.4 host and the package registry refuse it; a host older than 6.4 takes it, and anyone it reaches can replay it at such a host until it expires.";

/**
 * The host a token is for: `--audience`, or none with an explicit
 * `--no-audience`; an error when neither or both is given.
 */
export function accessTokenAudience(args: {
  audience?: string;
  noAudience?: boolean;
}): { aud: string | undefined } | { error: string } {
  const audience = args.audience?.trim();
  if (audience && args.noAudience) {
    return { error: "Give --audience or --no-audience, not both." };
  }
  if (audience) return { aud: audience };
  if (args.noAudience) return { aud: undefined };
  return {
    error:
      "ph access-token needs --audience <url>: the URL (or host[:port]) of the host the token is for, which a 6.4 host requires. For a host older than 6.4, pass --no-audience.",
  };
}

export const accessToken = command({
  name: "access-token",
  description: `
The access-token command generates a bearer token for API authentication. This token
can be used to authenticate requests to Powerhouse APIs like reactor-api (Switchboard).

This command:
1. Uses your CLI's cryptographic identity (DID) to sign a verifiable credential
2. Creates a JWT bearer token with configurable expiration
3. Outputs the token to stdout (info to stderr) for easy piping

Prerequisites:
  A Renown login: run 'ph login' first. It logs in at the project's Renown
  (auth.renown.url, else PH_CONNECT_RENOWN_URL, else the default) and keeps the
  login with its session key in ~/.ph/identities/renown, one login per Renown.
  The token is minted from that login's key; without a login the command stops.

Token Details:
  The generated token is a JWT (JSON Web Token) containing:
  - Issuer (iss): Your CLI's DID (did:key:...)
  - Subject (sub): Your CLI's DID
  - Credential Subject: Chain ID, network ID, and address (if authenticated)
  - Expiration (exp): Based on --expiry option
  - Audience (aud): the host --audience names, its URL or host[:port]. It is
    required: a 6.4 host takes a token only when it names that host (F3g).
    --no-audience mints one that names none, for a host older than 6.4
  - The claim phAud, which says the token names its host when it has an aud

Output:
- Token information (DID, address, expiry) is printed to stderr
- The token itself is printed to stdout for easy piping/copying

This allows you to use the command in scripts:
  TOKEN=$(ph access-token --audience http://localhost:4001)
  curl -H "Authorization: Bearer $TOKEN" http://localhost:4001/graphql

Usage with APIs:
  Generate token and use with curl
  TOKEN=$(ph access-token --expiry 1d --audience http://localhost:4001)
  curl -X POST http://localhost:4001/graphql \\
    -H "Content-Type: application/json" \\
    -H "Authorization: Bearer $TOKEN" \\
    -d '{"query": "{ drives { id name } }"}'

  Export as environment variable
  export PH_ACCESS_TOKEN=$(ph access-token --audience http://localhost:4001)

Notes:
  - Tokens are self-signed using your CLI's private key
  - No network request is made; tokens are generated locally
  - The recipient API must trust your CLI's DID to accept the token
  - For reactor-api, ensure AUTH_ENABLED=true to require authentication
`,
  args: accessTokenArgs,
  handler: async (args) => {
    if (args.debug) {
      console.log(args);
    }

    // A token names the host it is for (F3g): one that names none is
    // refused by every 6.4 host and the registry, so it is asked for by name.
    const audience = accessTokenAudience(args);
    if ("error" in audience) {
      console.error(audience.error);
      process.exit(1);
    }
    if (audience.aud === undefined) console.error(NO_AUDIENCE_WARNING);

    const { generateAccessToken, parseExpiry, formatExpiry } =
      await import("@renown/sdk/node");
    const { requireRenownLogin } = await import("../services/auth.js");
    let renown: Awaited<ReturnType<typeof requireRenownLogin>>;
    try {
      renown = await requireRenownLogin();
    } catch (error) {
      console.error(error instanceof Error ? error.message : String(error));
      process.exit(1);
    }

    let expiresIn = DEFAULT_EXPIRY_SECONDS;
    if (args.expiry) expiresIn = parseExpiry(args.expiry);

    const result = await generateAccessToken(renown, {
      expiresIn,
      ...(audience.aud === undefined ? {} : { aud: audience.aud }),
    });

    // Output token info to stderr, token itself to stdout for piping
    console.error(`CLI DID: ${result.did}`);
    console.error(`ETH Address: ${result.address}`);
    console.error(`Token expires in: ${formatExpiry(expiresIn)}`);
    console.error("");

    console.log(result.token);
    process.exit(0);
  },
});
