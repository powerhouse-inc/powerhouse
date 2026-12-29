---
title: Reactor and sign-in settings
description: Connect's reactor feature flags, creation signature policy, stored documents a build can't run, multi-reactor routing, and in-page Renown sign-in, in `connect.reactor` and `connect.renown`. Read it to match a Connect to a Switchboard fleet or to set up sign-in without a redirect.
---

# Reactor and sign-in settings

Connect runs a reactor in the browser, either on the main thread or in a shared worker. The `connect.reactor` block of `powerhouse.config.json` configures it, and `connect.renown` configures sign-in. How to set a value is in [Connect runtime config](09-runtime-config.md).

`connect.instance.reactorWorker` puts the reactor in a shared worker. Unlike the settings on this page, it has a URL override: `?reactorWorker=false` or `?reactorWorker=true`. Connect stores the override in `localStorage` under `ph:reactorWorker`, so it stays after a reload until you pass the other value. With the shared worker on, the inspector's **Worker** tab shows the running worker's **Enforcement flags**. To open the inspector, open **Settings**, then **About**, and select **Open Inspector**.

## Match the reactor flags to the fleet

`connect.reactor.featureFlags` takes the same flags a Switchboard takes:

```json
{
  "connect": {
    "reactor": {
      "featureFlags": {
        "documentDecisions": true,
        "authEnforcement": true,
        "authGroups": true,
        "authConditions": true
      }
    }
  }
}
```

- The four enforcement flags default to `false`. Each needs the one before it: `authConditions` needs `authGroups`, which needs `authEnforcement`, which needs `documentDecisions`. The reactor refuses to boot on a set that skips one.
- A Connect carries the same enforcement flags as the Switchboards it syncs with. A flag changes how the reactor replays stored history. A Connect with the flags off that syncs with an enforcing Switchboard applies operations the Switchboard denied, and the two diverge. Set the flags per fleet, next to the Switchboard's `REACTOR_DOCUMENT_DECISIONS`, `REACTOR_AUTH_ENFORCEMENT`, `REACTOR_AUTH_GROUPS` and `REACTOR_AUTH_CONDITIONS`.
- The flags have no query-param or `localStorage` override.
- A tab whose flags differ from the running shared worker's reloads onto a new worker. `instance.multiReactor` works the same way.
- A running shared worker keeps the `createSignaturePolicy` and the Renown URLs, `renown.url` and `renown.switchboardUrl`, of the tab that started it. A change to them takes effect once every tab of Connect is closed.
- With `authEnforcement` on, Connect accepts a signed write when a Renown credential binds its key to the wallet it claims. It accepts the signed-in user's own key without a lookup. For other keys, it reads credentials from `connect.renown.switchboardUrl`, else from the Switchboard that Renown at `connect.renown.url` advertises, else from Renown's REST API. The endpoint it reads must be reachable from the browser. With neither set, the reactor fails to build.
- `undoV3` turns on base-reducer 3, id-targeted undo, which new documents then take. It needs no other flag. Unset, it is on. Set it `false` to create base-reducer 2 documents. A peer that doesn't run base-reducer 3, such as an older release or a Switchboard with `undoV3` off, doesn't receive base-reducer 3 documents until it does. Set `undoV3` the same way on Connect and its Switchboard.
- A reactor with `undoV3: false` refuses to start over stored base-reducer 3 documents, unless `unsupportedStoredDocuments` is `"read-only"`.

## Choose what new documents are created as

`connect.reactor.createSignaturePolicy` is `"v2-required"` by default. A `v2-required` document accepts only v2 action signatures and takes a content-addressed id. Set `"legacy"` while any reactor that Connect syncs with predates `v2-required` documents. Existing documents keep their policy either way, and the setting doesn't change what Connect accepts.

## Open documents a build can't run

A reactor refuses to boot when the browser's store holds documents created at a protocol version the build doesn't run, for example after a rollback to an older Connect. Connect then shows **Connect cannot open this browser's documents**. The message names the versions and gives the document count.

To boot anyway, set `connect.reactor.unsupportedStoredDocuments` to `"read-only"`. The default is `"refuse"`. With `"read-only"`, the reactor boots, logs a warning, and refuses every write into those documents and every operation received for them. The rest of the store works as before. Connect has no button for this. Set it in `powerhouse.config.json` or `PH_CONNECT_CONFIG_JSON`, then click **Reload** on the boot screen. Other tabs can stay open: a worker that refused to boot builds again when the next tab connects. The other way forward is to serve a Connect build that runs those versions.

## Route through several reactors

`connect.instance.multiReactor` is experimental and `false` by default. When it is on, Connect reads and writes through a router over its own reactor and the Switchboard of the first remote default drive in `connect.drives.defaultDrives`, and its reactor gains a local sync channel. It has no query-param or `localStorage` override. An `instance` block you write also needs `namespace` and `reactorWorker`:

```json
{
  "connect": {
    "instance": { "namespace": null, "reactorWorker": false, "multiReactor": true }
  }
}
```

## Sign in without a redirect

By default, Connect signs users in by redirecting to Renown at `connect.renown.url`. Setting `connect.renown.switchboardUrl` turns on in-page sign-in: the user signs a Renown credential inside Connect, and Connect stores it through that Switchboard. Without it, or when no adapter can produce a wallet session, Connect falls back to the redirect.

`connect.renown.adapters` picks the wallet adapters for in-page sign-in. A key turns its adapter on. Connect ships the adapters' libraries, so a deployment changes only the config. It loads an adapter's libraries on the first sign-in click.

```json
{
  "connect": {
    "renown": {
      "url": "https://www.renown.id",
      "switchboardUrl": "https://switchboard.example/graphql",
      "adapters": {
        "rainbow": {},
        "privy": { "appId": "<app-id>", "methods": ["google", "email"] }
      }
    }
  }
}
```

- `rainbow` connects the wallets in the user's browser: every wallet that announces itself in the page, such as MetaMask or Frame, and Safe when Connect runs as a Safe App. On a phone with no wallet in the browser, it offers links that open Connect in the MetaMask, Coinbase Wallet, or Trust Wallet app. It takes an optional `infuraProjectId`. Connect no longer uses `walletConnectProjectId`, because WalletConnect is not part of Connect.
- `privy` offers social and email sign-in. It takes `appId`, an optional `clientId`, and `methods`. Enable each method in the Privy dashboard, and allow Connect's origin there.
- The browser fetches this file, so put only public identifiers in it. Never put a Privy app secret here.
- `ph connect config --renown-switchboard-url <url>` sets `switchboardUrl`. Set `adapters` in the file or in `PH_CONNECT_CONFIG_JSON`.
- `chainId`, `1` by default, is the chain Renown issues credentials on. It is part of the user's DID, so the same wallet on another chain is another user. Connect offers the wallet that chain, so the wallet asks the user to switch chains instead of failing at the end of sign-in.
- Connect can offer chains `1`, `11155111`, `137`, `10`, `42161` and `8453`. Another id logs an error, and in-page sign-in fails.
- `renown.namespace` is the `localStorage` namespace of the session. Give several Connects the same namespace to share sign-in.
- `renown.networkId`, `"eip155"` by default, is accepted for compatibility. Sign-in doesn't read it: identities are `did:pkh` DIDs on `eip155`.
