# Renown SDK

Core authentication SDK for Renown — handles credential verification, session management, and cryptographic operations.

For React components and hooks, see [COMPONENTS.md](./COMPONENTS.md).

## Installation

```bash
npm install @renown/sdk
```

## RenownBuilder

```typescript
import { RenownBuilder } from "@renown/sdk";

const renown = await new RenownBuilder("my-app")
  .withBaseUrl("https://www.renown.id")
  .build();
```

**Builder methods:**

- `withBaseUrl(url)` — Renown server URL (default: `DEFAULT_RENOWN_URL`, exported by the SDK)
- `withStorage(storage)` — Custom user data persistence (default: in-memory)
- `withEventEmitter(emitter)` — Custom event emitter for state changes
- `withCrypto(crypto)` — Pre-built crypto instance
- `withKeyPairStorage(storage)` — Key pair storage (crypto is built from this)
- `withProfileFetcher(fetcher)` — Custom profile enrichment strategy
- `withChainId(chainId)` — Chain credentials are issued on (default `1`)

**The chain id is part of the user's identity.** The issuer DID is
`did:pkh:eip155:<chainId>:<address>`, so the same wallet on a different chain is a
different user. `signIn` therefore rejects a wallet session whose chain differs
from this one, and the bearer token is scoped to it too. When you pass a
pre-built crypto via `withCrypto()`, give it the same chain
(`RenownCryptoBuilder().withChainId(...)`) — the builder warns if the two
disagree. Keep the wallet adapters' `chains` in step, so the wallet UI prompts a
network switch instead of the user reaching a rejection at the end of the flow.

## Renown Instance

```typescript
// Login with a DID
const user = await renown.login("did:pkh:eip155:1:0x...");

// Check current state
renown.user;    // User | undefined
renown.status;  // "initial" | "checking" | "authorized" | "not-authorized"

// Listen to state changes
const unsub = renown.on("user", (user) => { ... });
const unsub2 = renown.on("status", (status) => { ... });

// Logout
await renown.logout();

// Bearer tokens for API auth: a bearer names the host it is sent to (`aud`),
// and a 6.4 host refuses one that names none.
const token = await renown.getBearerToken({
  expiresIn: 3600,
  aud: "https://switchboard.example.com",
});
const verified = await renown.verifyBearerToken(token);
```

## Types

```typescript
import type { User, LoginStatus, IRenown } from "@renown/sdk";

interface User {
  did: string;
  address: `0x${string}`;
  chainId: number;
  networkId: string;
  credential: PowerhouseVerifiableCredential | undefined;
  profile?: RenownProfile;
  ens?: { name?: string; avatarUrl?: string };
}

type LoginStatus = "initial" | "checking" | "authorized" | "not-authorized";
```

## Utilities

```typescript
import { parsePkhDid, verifyAuthBearerToken } from "@renown/sdk";

// Parse a DID:pkh string
const { networkId, chainId, address } = parsePkhDid("did:pkh:eip155:1:0x...");

// Verify a bearer token
const result = await verifyAuthBearerToken(jwt); // false | AuthVerifiedCredential

// A host verifies with its audience set: the authorities it answers to
const forUs = await verifyAuthBearerToken(jwt, {
  audiences: ["sb.example.com"],
  onRefused: (reason) => console.warn(reason), // "audience-mismatch", ...
});
```

Every bearer carries the claim `phAud`. A bearer sent to a host names it in
`aud`: the authority of the URL it goes to (`bearerAudienceOf(url)`). With an
audience set, a bearer that names another host is refused
(`audience-mismatch`), and a marked one without `aud` too
(`audience-missing`); a bearer with neither (a 6.3 client's) passes as
before. A pre-F3g host refuses any `aud`; `bearerAudiences` keeps which hosts
answered so (a 401 that names no reason), and a client sends them their next
bearers without `aud` (`aud: false`). Such a bearer lives a minute at most
(`NAMELESS_BEARER_MAX_SECONDS`), whatever `expiresIn` asks: a host that only
pretends to be old gets it too. `verifyAuthCredential(token, { audiences })`
refuses it, as the package registry does; `verifyRenownSession` still takes
one. A client that keeps a bearer for more than one request reads when it
ends (`bearerExpiresAt(token)`, from `@renown/sdk/bearer-audience`) and mints
a new one shortly before, never sending one past its life.

## Wallet adapters (in-page sign-in)

`@renown/sdk/wallet` provides pluggable wallet adapters so a host app (e.g.
Connect) can sign a Renown credential **in-page**, without redirecting to the
Renown portal. Each adapter lives behind its own subexport and hands the host a
**descriptor** — eager metadata plus a lazy loader — so its wallet library is
fetched only when a login method is actually chosen.

**You pay for the adapters you import.** Importing `@renown/sdk/wallet/<id>`
loads no wallet library, but it does make that adapter's peer dependencies a
build-time requirement for your bundler. An app that never imports
`@renown/sdk/wallet/rainbow` does not need wagmi installed at all — no bundler
aliases, no stub modules.

| Subexport | Adapter | Peer dependencies to install |
| --- | --- | --- |
| `@renown/sdk/wallet/rainbow` | Browser wallets on wagmi (EIP-6963 wallets such as MetaMask and Frame, Safe Apps), with Renown's own wallet picker | `wagmi`, `@tanstack/react-query` |
| `@renown/sdk/wallet/privy` | Privy (embedded / social / email) | `@privy-io/react-auth` |
| `@renown/sdk/wallet/mock` | Headless test/dev signer (no UI) | none (`viem` is a direct dependency) |

Each subexport also has a `…/factory` sibling (e.g.
`@renown/sdk/wallet/privy/factory`) holding the `create<Id>Adapter` function.
That is the heavy half the descriptor's `load()` imports; you rarely need it
directly.

> **Host apps should not wire these adapters by hand.** Use the
> `RenownWalletProvider` + `useRenownLoginMethods` + `useRenownAuth` primitives
> from `@powerhousedao/reactor-browser/renown`, which handle the activator,
> lazy-loading, controller merging and login UI wiring. See that package's
> README ("Renown in-page sign-in"). `resolveAdapters` below is the low-level
> primitive those build on.

```typescript
import { resolveAdapters } from "@renown/sdk/wallet";
import { privyAdapter } from "@renown/sdk/wallet/privy";
import { rainbowAdapter } from "@renown/sdk/wallet/rainbow";

// Descriptors are cheap: metadata only, no wallet library loaded yet.
const descriptors = [
  rainbowAdapter({ walletConnectProjectId: "..." }),
  privyAdapter({ appId: "...", methods: ["google", "email"] }),
];

// This is where each adapter's library is actually fetched.
const adapters = await resolveAdapters(descriptors);
```

`resolveAdapters` keeps the adapters that loaded and logs the ones that didn't;
it rejects only if none load. Each resolved adapter exposes its `meta`, a
`Provider` (mount it around the app; it accepts a runtime `theme` of
`"light" | "dark" | { mode, accentColor?, accentColorForeground? }`) and a
controller with `connect(method?)`, `disconnect()`, and `getSession()`.
`connect()` resolves a `WalletSession` (`{ address, chainId, signTypedData }`);
pass it to `renown.signIn(session)` to write + log in the credential in-page.

Both adapters honour `mode` and `accentColor`. `accentColorForeground` is used
only by the rainbow adapter's wallet picker — Privy derives its own contrast. Privy accepts hex only, so an
accent it cannot convert to hex (a named or `hsl()` color) is dropped rather than
forwarded; `rgb()`, which is what resolving a CSS token yields, converts fine.

**Login methods.** Rainbow supports `wallet`; Privy supports `wallet`, `google`,
`apple`, `email` (default `["google", "email"]`). Each adapter's config accepts
only the methods it can drive, so a typo is a compile error. Social/email flows
run inside Privy's own modal (OAuth uses a popup, keeping the page alive) so
sign-in completes in-page — no full-page redirect.

**Configuration.** Only public identifiers belong in client config: Privy's
`appId` (and optional `clientId`). Never put a Privy **App Secret** in browser
config — it is server-only.

The rainbow adapter offers the wallets in the user's browser: every wallet that
announces itself in the page (EIP-6963 — MetaMask, Frame, Rabby, a wallet app's
own browser), a page-injected wallet when none announces itself, and Safe when
the page runs as a Safe App. On a phone with no wallet in the browser, its picker links to the
page in the MetaMask, Coinbase Wallet and Trust Wallet apps. It ships no
WalletConnect and no MetaMask SDK, whose licences do not allow shipping them
with Connect; `walletConnectProjectId` is accepted but no longer used.

The rainbow adapter's `chains` (from `wagmi/chains`) defaults to Ethereum mainnet
alone, matching the chain credentials are issued on. Widen it only alongside
`withChainId`: a wallet on a chain outside the list has to switch networks to sign
in, and one that signs on a chain Renown does not issue on is rejected. The
adapter warns at config time if `chains` cannot produce the issuing chain.

## Node.js

For server-side usage, import from `@renown/sdk/node`.

**Building an instance (scripts / CLI).** The Node `RenownBuilder` uses file-based
storage. Its `build()` **blocks** on revalidating a stored credential against the
switchboard before resolving (so a short-lived process acts on fresh state); pass
`revalidate: "never"` to skip the network check.

```typescript
import { RenownBuilder } from "@renown/sdk/node";

const renown = await new RenownBuilder("my-cli", {
  switchboardUrl: "https://switchboard.example/graphql",
}).build();
// renown.user is present only if the stored credential is still valid
```

`renown.revalidate()` re-checks the current credential on demand and logs out if
it was revoked/expired; it is **fail-open** (a network error keeps the session).
On success it then calls `renown.refreshProfile()`.

`renown.refreshProfile()` re-reads profile attributes (`username`, `userImage`)
at the source and updates the store only if they changed, resolving `true` when
they did. It can never log anyone out, so the browser builder runs it on every
start — including when `revalidate: "never"` disables the credential check.

### Verifying a session cookie (SSR)

To gate server-rendered pages, store the bearer token from
`renown.getBearerToken()` — plus an optional `RenownSessionProfile` display hint
— in a cookie (name exported as `RENOWN_SESSION_COOKIE`), then verify it on the
server. The payload type `RenownSessionCookie` is exported from both entry
points; use it to type your route handler instead of redeclaring the shape:

```typescript
import {
  serializeRenownSessionCookie,
  verifyRenownSession,
  readSessionClaims,
} from "@renown/sdk/node";

// Build the cookie value (token + display hint) when setting the cookie. The
// documentId/username/userImage fields let verifySession rebuild `user.profile`.
const cookieValue = serializeRenownSessionCookie({
  token,
  profile: {
    name: "alice.eth",
    avatar: null,
    documentId: "doc-123",
    username: "alice.eth",
    userImage: null,
  },
});

// Verify the cookie value — checks the JWT (signature + expiry) and merges the
// display hint (unverified). verifyCredential:true also re-checks vs switchboard.
const session = await verifyRenownSession(cookieValue, {
  switchboardUrl: "https://switchboard.example/graphql",
  // verifyCredential: true, // default false = token-only, no network
});
if (session) {
  // session.user (incl. display hint), session.appDid, session.expiresAt
}

// Cheap, signature-free decode for optimistic checks (e.g. a proxy redirect).
// NEVER trust this for access control.
const claims = readSessionClaims(cookieValue);
```

`verifyCredential` defaults to **`false`** (token-only, no network): the JWT is
signed and expiring, and the switchboard enforces the credential on every real
operation, so token-only is enough for optimistic SSR UI. Set it to `true` on
routes that render sensitive data to also catch revocation server-side. To
verify a bare bearer token (e.g. an `Authorization` header), use
`verifyAuthBearerToken` instead.

## License

AGPL-3.0-only

## Support

- GitHub Issues: [powerhouse-inc/powerhouse](https://github.com/powerhouse-inc/powerhouse)
- Documentation: [Powerhouse Academy](https://docs.powerhouse.io)
