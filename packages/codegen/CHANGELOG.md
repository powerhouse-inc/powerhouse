## 6.4.0-next.19 (2026-12-26)

### 🚀 Features

- **document-model:** call a custom scalar to declare a field ([#3502](https://github.com/powerhouse-inc/powerhouse/pull/3502))
- **document-model:** let an operation take its input's fields directly ([#3497](https://github.com/powerhouse-inc/powerhouse/pull/3497))

### 🩹 Fixes

- **codegen:** let large converted document models emit declaration files ([#3514](https://github.com/powerhouse-inc/powerhouse/pull/3514))
- **codegen:** prevent inline type imports from breaking ph migrate --document-models ([#3508](https://github.com/powerhouse-inc/powerhouse/pull/3508))
- **document-model:** let an editor typed with plain EditorProps fit its generated module ([#3505](https://github.com/powerhouse-inc/powerhouse/pull/3505))
- **codegen:** refuse to generate in a project with 5.x-layout document models ([#3499](https://github.com/powerhouse-inc/powerhouse/pull/3499))
- **reactor-workflow:** read every page of a drive's nodes when listing its workflows ([#3496](https://github.com/powerhouse-inc/powerhouse/pull/3496))
- **codegen:** convert document models with operations that take no input ([#3494](https://github.com/powerhouse-inc/powerhouse/pull/3494))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.4.0-next.18 (2026-12-17)

### 🚀 Features

- **vetra:** the Build and Environments pages of Studio light up ([#3501](https://github.com/powerhouse-inc/powerhouse/pull/3501))

### 🩹 Fixes

- **codegen:** the cli host's Connect proxies its switchboard ([#3498](https://github.com/powerhouse-inc/powerhouse/pull/3498))

### ❤️ Thank You

- Frank @froid1911

## 6.4.0-next.17 (2026-12-17)

### 🚀 Features

- **codegen:** ph init writes the caller of vetra labs' shared release workflow ([#3491](https://github.com/powerhouse-inc/powerhouse/pull/3491))
- **document-model:** keep ph.error as the only way to declare operation errors ([#3485](https://github.com/powerhouse-inc/powerhouse/pull/3485))
- report declared operation errors to callers and migrate models to ph.error ([#3484](https://github.com/powerhouse-inc/powerhouse/pull/3484))
- **document-model:** declare operation errors with ph.error ([#3479](https://github.com/powerhouse-inc/powerhouse/pull/3479))
- **ph-cli,codegen:** add --id and --extension to ph generate document-model --name ([#3468](https://github.com/powerhouse-inc/powerhouse/pull/3468))

### 🩹 Fixes

- **deps:** upgrade Vite to 8.3.8 and Rolldown to 1.2.19 for CVE-2026-140097 ([#3487](https://github.com/powerhouse-inc/powerhouse/pull/3487))
- **codegen:** format the files ph migrate writes ([#3478](https://github.com/powerhouse-inc/powerhouse/pull/3478))
- **codegen:** move migrated subgraphs off reactorClient and drop unused legacy files ([#3469](https://github.com/powerhouse-inc/powerhouse/pull/3469))
- **ph-cli:** accept --ignore-type-errors where the build suggests it ([#3465](https://github.com/powerhouse-inc/powerhouse/pull/3465))
- **codegen:** retire the template's service script in ph migrate ([#3463](https://github.com/powerhouse-inc/powerhouse/pull/3463))
- **deps:** accept the zod a 6.2 project pins ([94b2e0909b](https://github.com/powerhouse-inc/powerhouse/commit/94b2e0909b))

### ❤️ Thank You

- Frank @froid1911
- Yasiel Cabrera @YasielCabrera

## 6.4.0-next.16 (2026-12-15)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.4.0-next.15 (2026-12-13)

### 🚀 Features

- **codegen:** createProject writes the package registry it is given ([5f252d4138](https://github.com/powerhouse-inc/powerhouse/commit/5f252d4138))
- **codegen:** mint the app identity in ph init ([e69c38f991](https://github.com/powerhouse-inc/powerhouse/commit/e69c38f991))

### ❤️ Thank You

- Claude Fable 5.1
- Claude Opus 5.5
- Wouter Kampmann

## 6.4.0-next.14 (2026-12-11)

### 🚀 Features

- **codegen:** agent templates and builder for ph generate agent ([1bac1d0d43](https://github.com/powerhouse-inc/powerhouse/commit/1bac1d0d43))
- **document-model,codegen,devtools:** one legacy document model detector ([0a409957ed](https://github.com/powerhouse-inc/powerhouse/commit/0a409957ed))
- **codegen:** classify what a subgraph directory holds ([c56f5c3385](https://github.com/powerhouse-inc/powerhouse/commit/c56f5c3385))
- **academy:** check docs-next pages with pnpm verify in CI ([8b5acef89a](https://github.com/powerhouse-inc/powerhouse/commit/8b5acef89a))
- **academy:** add docs-next writer, verifier and gap-search agents ([c6eba159b6](https://github.com/powerhouse-inc/powerhouse/commit/c6eba159b6))
- **ph-cli,ph-cmd:** generate the command lists from the registered commands ([2e28ad1601](https://github.com/powerhouse-inc/powerhouse/commit/2e28ad1601))
- **devtools:** show the package's manifest details in Overview ([16d20ab887](https://github.com/powerhouse-inc/powerhouse/commit/16d20ab887))
- **codegen,ph-cli,connect:** stop shipping and syncing agent skills ([287e6f3513](https://github.com/powerhouse-inc/powerhouse/commit/287e6f3513))

### 🩹 Fixes

- **ph-cli,codegen:** trace from the file's own drive; restore test env in place ([bf138d7b20](https://github.com/powerhouse-inc/powerhouse/commit/bf138d7b20))
- **codegen:** list check-circular-imports and the manifest update in the init README ([e0a2bca6b3](https://github.com/powerhouse-inc/powerhouse/commit/e0a2bca6b3))
- **codegen:** make ph migrate --document-models output pass lint and format checks ([7e12cd363a](https://github.com/powerhouse-inc/powerhouse/commit/7e12cd363a))
- **ci:** fail the commit check when pnpm install rewrites a tsconfig ([a9a5dbecea](https://github.com/powerhouse-inc/powerhouse/commit/a9a5dbecea))
- **codegen:** openrouter stub model, absolute skill artifacts, agents in generate all ([fad93a5865](https://github.com/powerhouse-inc/powerhouse/commit/fad93a5865))
- **release:** push the release commit and tag atomically and rebase over local changes ([4279e7961d](https://github.com/powerhouse-inc/powerhouse/commit/4279e7961d))
- **codegen:** link new feature dependencies in a use-local project ([14dcfaf0ba](https://github.com/powerhouse-inc/powerhouse/commit/14dcfaf0ba))
- **codegen:** keep a processor's stored manifest name on regenerate ([d3c6ed7611](https://github.com/powerhouse-inc/powerhouse/commit/d3c6ed7611))
- **codegen:** update an existing manifest entry when its module is regenerated ([c93659f6da](https://github.com/powerhouse-inc/powerhouse/commit/c93659f6da))
- **codegen,ph-cli:** ph migrate keeps a model's exported names and converts what it refused ([2642b37e5e](https://github.com/powerhouse-inc/powerhouse/commit/2642b37e5e))
- **document-model,codegen,ph-cli:** store code-first module and operation names as legacy models do ([4b45a77e2c](https://github.com/powerhouse-inc/powerhouse/commit/4b45a77e2c))

### ❤️ Thank You

- Claude Fable 5.1
- Claude Opus 5.5
- Wouter Kampmann
- Yasiel Cabrera @YasielCabrera

## 6.4.0-next.9 (2026-12-09)

### 🚀 Features

- **connect,reactor-browser,connect-core:** access tokens in connect's settings ([26b7fe45da](https://github.com/powerhouse-inc/powerhouse/commit/26b7fe45da))
- **reactor-browser:** warn once about a token provider that ignores its target ([5621e6266c](https://github.com/powerhouse-inc/powerhouse/commit/5621e6266c))
- **renown,reactor-api,switchboard:** renown's switchboard is a host; a host's other names ([9b298b71d7](https://github.com/powerhouse-inc/powerhouse/commit/9b298b71d7))

### 🩹 Fixes

- **renown,reactor-api:** the refresh withdraws a record only on its own credential's revoked row ([f8e54f0fb5](https://github.com/powerhouse-inc/powerhouse/commit/f8e54f0fb5))
- **renown,shared:** the refresh skips a pseudonym's record and backs off records held nowhere ([5638dae5d1](https://github.com/powerhouse-inc/powerhouse/commit/5638dae5d1))
- **reactor-api,renown,docs:** move the enrolment compatibility boundary to 6.4.0-next.8 ([859fd48ee0](https://github.com/powerhouse-inc/powerhouse/commit/859fd48ee0))
- **ph-run,renown,reactor-browser,ph-cli,reactor-api:** tries in flight, a signing line, the issuer ([427c566d8c](https://github.com/powerhouse-inc/powerhouse/commit/427c566d8c))
- **reactor-api,reactor-browser,design-system,vetra-e2e:** a cancel that lands, a fake token, a checked signer ([5b3ab21856](https://github.com/powerhouse-inc/powerhouse/commit/5b3ab21856))
- **ph-run,renown:** __ph/approve keeps a switchboard out of the queue and passwords counted ([94969d371e](https://github.com/powerhouse-inc/powerhouse/commit/94969d371e))
- **ph-run,reactor-browser:** an approval shows outside the page, and consent comes before a pseudonym ([1ed4a2264e](https://github.com/powerhouse-inc/powerhouse/commit/1ed4a2264e))
- **reactor-api,shared,renown,ph-run,reactor-browser,ph-cli:** a host session's label names its host ([c85da91b21](https://github.com/powerhouse-inc/powerhouse/commit/c85da91b21))
- **reactor-browser,design-system:** the switchboard's issuer and token are checked before use ([90cea521d6](https://github.com/powerhouse-inc/powerhouse/commit/90cea521d6))
- **shared,renown,ph-run,reactor-browser,ph-cli:** the signer decides what a host session signs ([5740f861f5](https://github.com/powerhouse-inc/powerhouse/commit/5740f861f5))
- **reactor-api,connect-core:** a refused bearer names only the host's configured names ([f0f0b7e832](https://github.com/powerhouse-inc/powerhouse/commit/f0f0b7e832))
- **reactor-api,reactor-browser,connect-core:** f3g's small ones from its second review ([20f063d44e](https://github.com/powerhouse-inc/powerhouse/commit/20f063d44e))
- **switchboard,reactor-api:** ph_switchboard_public_url names the host for bearers only ([603b29f716](https://github.com/powerhouse-inc/powerhouse/commit/603b29f716))
- **renown,ph-cli,clint:** a bearer kept across requests is minted again before it ends ([a6bb4a66fd](https://github.com/powerhouse-inc/powerhouse/commit/a6bb4a66fd))
- **reactor-api,renown,ph-cli,connect-core:** f3g's smaller gaps from its review ([3406d83789](https://github.com/powerhouse-inc/powerhouse/commit/3406d83789))
- **renown,registry,reactor-api:** a bearer minted for an old host lives a minute, refused here ([e5270ca741](https://github.com/powerhouse-inc/powerhouse/commit/e5270ca741))
- **ci:** consumer typecheck, system files in package traces, vetra built for ph-cli ([6f082f5623](https://github.com/powerhouse-inc/powerhouse/commit/6f082f5623))

### ❤️ Thank You

- Claude Fable 5.1
- Claude Opus 5.5
- Wouter Kampmann

## 6.4.0-next.8 (2026-12-08)

### 🚀 Features

- **connect,reactor-browser,connect-core:** access tokens in connect's settings ([26b7fe45da](https://github.com/powerhouse-inc/powerhouse/commit/26b7fe45da))
- **reactor-browser:** warn once about a token provider that ignores its target ([5621e6266c](https://github.com/powerhouse-inc/powerhouse/commit/5621e6266c))
- **renown,reactor-api,switchboard:** renown's switchboard is a host; a host's other names ([9b298b71d7](https://github.com/powerhouse-inc/powerhouse/commit/9b298b71d7))

### 🩹 Fixes

- **renown,shared:** the refresh skips a pseudonym's record and backs off records held nowhere ([5638dae5d1](https://github.com/powerhouse-inc/powerhouse/commit/5638dae5d1))
- **reactor-api,renown,docs:** move the enrolment compatibility boundary to 6.4.0-next.8 ([859fd48ee0](https://github.com/powerhouse-inc/powerhouse/commit/859fd48ee0))
- **ph-run,renown,reactor-browser,ph-cli,reactor-api:** tries in flight, a signing line, the issuer ([427c566d8c](https://github.com/powerhouse-inc/powerhouse/commit/427c566d8c))
- **reactor-api,reactor-browser,design-system,vetra-e2e:** a cancel that lands, a fake token, a checked signer ([5b3ab21856](https://github.com/powerhouse-inc/powerhouse/commit/5b3ab21856))
- **ph-run,renown:** __ph/approve keeps a switchboard out of the queue and passwords counted ([94969d371e](https://github.com/powerhouse-inc/powerhouse/commit/94969d371e))
- **ph-run,reactor-browser:** an approval shows outside the page, and consent comes before a pseudonym ([1ed4a2264e](https://github.com/powerhouse-inc/powerhouse/commit/1ed4a2264e))
- **reactor-api,shared,renown,ph-run,reactor-browser,ph-cli:** a host session's label names its host ([c85da91b21](https://github.com/powerhouse-inc/powerhouse/commit/c85da91b21))
- **reactor-browser,design-system:** the switchboard's issuer and token are checked before use ([90cea521d6](https://github.com/powerhouse-inc/powerhouse/commit/90cea521d6))
- **shared,renown,ph-run,reactor-browser,ph-cli:** the signer decides what a host session signs ([5740f861f5](https://github.com/powerhouse-inc/powerhouse/commit/5740f861f5))
- **reactor-api,connect-core:** a refused bearer names only the host's configured names ([f0f0b7e832](https://github.com/powerhouse-inc/powerhouse/commit/f0f0b7e832))
- **reactor-api,reactor-browser,connect-core:** f3g's small ones from its second review ([20f063d44e](https://github.com/powerhouse-inc/powerhouse/commit/20f063d44e))
- **switchboard,reactor-api:** ph_switchboard_public_url names the host for bearers only ([603b29f716](https://github.com/powerhouse-inc/powerhouse/commit/603b29f716))
- **renown,ph-cli,clint:** a bearer kept across requests is minted again before it ends ([a6bb4a66fd](https://github.com/powerhouse-inc/powerhouse/commit/a6bb4a66fd))
- **reactor-api,renown,ph-cli,connect-core:** f3g's smaller gaps from its review ([3406d83789](https://github.com/powerhouse-inc/powerhouse/commit/3406d83789))
- **renown,registry,reactor-api:** a bearer minted for an old host lives a minute, refused here ([e5270ca741](https://github.com/powerhouse-inc/powerhouse/commit/e5270ca741))
- **ci:** consumer typecheck, system files in package traces, vetra built for ph-cli ([6f082f5623](https://github.com/powerhouse-inc/powerhouse/commit/6f082f5623))

### ❤️ Thank You

- Claude Fable 5.1
- Claude Opus 5.5
- Wouter Kampmann

## 6.4.0-next.7 (2026-12-08)

### 🚀 Features

- **ph-cli,codegen,shared:** ph init --renown ties a project to a Renown you are logged in at ([0127868adb](https://github.com/powerhouse-inc/powerhouse/commit/0127868adb))
- **ph-cli,codegen,academy:** ship the Powerhouse docs with ph-cli and point AGENTS.md at them ([9f3ce860cc](https://github.com/powerhouse-inc/powerhouse/commit/9f3ce860cc))
- **reactor-api,connect:** warn in development about legacy document models and legacy subgraphs ([ca53b49cf0](https://github.com/powerhouse-inc/powerhouse/commit/ca53b49cf0))
- **shared,renown,reactor-browser:** the 6.4 line signs in at renown.id on staging ([e55675bb3e](https://github.com/powerhouse-inc/powerhouse/commit/e55675bb3e))
- **clint:** an agent's discovered reactor tools run here, signed as its session ([55576e2313](https://github.com/powerhouse-inc/powerhouse/commit/55576e2313))
- **clint:** a cli that names no identity signs as the person who runs it ([a5a91139fb](https://github.com/powerhouse-inc/powerhouse/commit/a5a91139fb))
- **document-model,reactor-api:** finalize the authoring API names and drop @experimental ([e7563fa1ca](https://github.com/powerhouse-inc/powerhouse/commit/e7563fa1ca))

### 🩹 Fixes

- **ci:** build packages/vetra in the shard that tests ph-cli ([2fd66d342e](https://github.com/powerhouse-inc/powerhouse/commit/2fd66d342e))
- **ph-cli,codegen:** ph migrate handles every legacy document model layout ([6a7db5c163](https://github.com/powerhouse-inc/powerhouse/commit/6a7db5c163))
- **ph-cli,codegen:** ph migrate --subgraphs skips a defineIndexSubgraph subgraph ([6dc523f103](https://github.com/powerhouse-inc/powerhouse/commit/6dc523f103))
- **ph-cli,codegen:** ph migrate says "legacy document model" and "legacy subgraph" ([8b6e6616be](https://github.com/powerhouse-inc/powerhouse/commit/8b6e6616be))
- **reactor-api,renown,codegen,ph-cli:** redirect schemes, url defaults in docs, bearer warning ([c9aa65bb4b](https://github.com/powerhouse-inc/powerhouse/commit/c9aa65bb4b))
- **reactor-api,test-switchboard:** the consent pages' own buttons work in a browser ([7b698d9e62](https://github.com/powerhouse-inc/powerhouse/commit/7b698d9e62))

### ❤️ Thank You

- Claude Opus 5.5
- Frank Pfeift
- Wouter Kampmann
- Yasiel Cabrera @YasielCabrera

## 6.4.0-next.6 (2026-11-25)

### 🩹 Fixes

- **codegen:** load graphql-codegen plugins with node's own require ([6f610ff251](https://github.com/powerhouse-inc/powerhouse/commit/6f610ff251))

### ❤️ Thank You

- Claude Opus 5.5
- Wouter Kampmann

## 6.4.0-next.5 (2026-11-25)

### 🚀 Features

- **document-model,ph-cli:** say "legacy document model" and "legacy subgraph" in messages ([c51b86ca4a](https://github.com/powerhouse-inc/powerhouse/commit/c51b86ca4a))
- **devtools:** show a model's state schema as a diagram ([fba4774787](https://github.com/powerhouse-inc/powerhouse/commit/fba4774787))
- **ph-cli:** generate --name creates the new authoring form, remove --code-first ([d15cb4f627](https://github.com/powerhouse-inc/powerhouse/commit/d15cb4f627))
- **ph-cli:** ph mcp signs an mcp client's writes as the client's own session ([56e89cb281](https://github.com/powerhouse-inc/powerhouse/commit/56e89cb281))
- **devtools:** add DevTools as a Connect dev-server plugin ([979e32758a](https://github.com/powerhouse-inc/powerhouse/commit/979e32758a))

### ❤️ Thank You

- Claude Opus 5.5
- Wouter Kampmann
- Yasiel Cabrera @YasielCabrera

## 6.4.0-next.3 (2026-11-23)

### 🚀 Features

- ⚠️  **codegen,ph-cli:** scaffold a neutral dev host, nothing of vetra ([82e68e2330](https://github.com/powerhouse-inc/powerhouse/commit/82e68e2330))
- ⚠️  **switchboard,connect:** no built-in vetra package ([1e9b9ba2c6](https://github.com/powerhouse-inc/powerhouse/commit/1e9b9ba2c6))
- ⚠️  **ph-cli:** generate stubs only, no dependency on the vetra package ([329d9de807](https://github.com/powerhouse-inc/powerhouse/commit/329d9de807))

### ⚠️  Breaking Changes

- **codegen,ph-cli:** scaffold a neutral dev host, nothing of vetra  ([82e68e2330](https://github.com/powerhouse-inc/powerhouse/commit/82e68e2330))
  new projects have hosts/dev in place of hosts/vetra, and
  the dev Connect port comes from the connect host, not vetra.connectPort.
  Co-Authored-By: Claude <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_016fHjTMdimGetqa3JnGXsnE
- **switchboard,connect:** no built-in vetra package  ([1e9b9ba2c6](https://github.com/powerhouse-inc/powerhouse/commit/1e9b9ba2c6))
  switchboard dev mode and Connect studio mode no longer
  load @powerhousedao/vetra by themselves.
  Co-Authored-By: Claude <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_016fHjTMdimGetqa3JnGXsnE
- **ph-cli:** generate stubs only, no dependency on the vetra package  ([329d9de807](https://github.com/powerhouse-inc/powerhouse/commit/329d9de807))
  ph generate --document and --extract are removed.
  Co-Authored-By: Claude <noreply@anthropic.com>
  Claude-Session: https://claude.ai/code/session_016fHjTMdimGetqa3JnGXsnE

### ❤️ Thank You

- Claude
- Wouter Kampmann

## 6.4.0-next.2 (2026-11-23)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.4.0-next.1 (2026-11-22)

### 🚀 Features

- **vetra:** move the ideate and build spec documents from vetra-cli ([bfc530d0f3](https://github.com/powerhouse-inc/powerhouse/commit/bfc530d0f3))

### ❤️ Thank You

- Claude
- Wouter Kampmann

## 6.4.0-next.0 (2026-11-22)

### 🚀 Features

- **codegen,ph-cli,shared:** a package with a cli declares clint as a versioned peer ([40936957cb](https://github.com/powerhouse-inc/powerhouse/commit/40936957cb))
- **ph-cli,shared:** the cli of a package is its own build, with declared packages external ([8504275af5](https://github.com/powerhouse-inc/powerhouse/commit/8504275af5))
- **clint-common:** port the chat-session package from ph-clint dev.113 ([d21119c6a9](https://github.com/powerhouse-inc/powerhouse/commit/d21119c6a9))
- **host-core,clint,ph-run:** own-process compound members and a foreground cli member ([6447402ebe](https://github.com/powerhouse-inc/powerhouse/commit/6447402ebe))
- **clint:** add the ./cli package export and the cli runner ([64bb9f10c9](https://github.com/powerhouse-inc/powerhouse/commit/64bb9f10c9))
- ⚠️  **config:** superseded powerhouse.config.json keys are errors ([5db0117db3](https://github.com/powerhouse-inc/powerhouse/commit/5db0117db3))
- **ph-cli:** ph run connect build takes --base and --packages-registry ([894d5a7f31](https://github.com/powerhouse-inc/powerhouse/commit/894d5a7f31))
- ⚠️  **ph-cli:** a project without hosts is an error ([33b90cff3d](https://github.com/powerhouse-inc/powerhouse/commit/33b90cff3d))

### 🩹 Fixes

- **host-core,ph-run:** linux failures in the next/6.4 checks ([0fdc5a4797](https://github.com/powerhouse-inc/powerhouse/commit/0fdc5a4797))
- **codegen:** scaffold hosts use the form of satisfies that type-checks ([bd34ba1ad9](https://github.com/powerhouse-inc/powerhouse/commit/bd34ba1ad9))
- **codegen,ph-cli:** ph migrate handles javascript files and leaves ignored files alone ([687cd2555d](https://github.com/powerhouse-inc/powerhouse/commit/687cd2555d))
- **codegen:** the scaffolded switchboard entrypoint migrates with ph run ([fb185f5842](https://github.com/powerhouse-inc/powerhouse/commit/fb185f5842))

### ⚠️  Breaking Changes

- **config:** superseded powerhouse.config.json keys are errors  ([5db0117db3](https://github.com/powerhouse-inc/powerhouse/commit/5db0117db3))
  ph run refuses a project whose powerhouse.config.json sets studio.host,
  studio.https, studio.openBrowser, reactor.https, reactor.storage or switchboard.database.url.
  Run ph migrate, or move the value to the host file and remove the key.
  Co-Authored-By: Claude <noreply@anthropic.com>
- **ph-cli:** a project without hosts is an error  ([33b90cff3d](https://github.com/powerhouse-inc/powerhouse/commit/33b90cff3d))
  the classic commands need a hosts/ folder; run ph migrate.
  Co-Authored-By: Claude <noreply@anthropic.com>

## 6.3.0-dev.39 (2026-12-29)

### 🚀 Features

- **connect:** rewritten settings page ([#3561](https://github.com/powerhouse-inc/powerhouse/pull/3561))

### ❤️ Thank You

- Frank @froid1911

## 6.3.0-dev.38 (2026-12-28)

### 🚀 Features

- **connect:** rewritten settings page ([#3561](https://github.com/powerhouse-inc/powerhouse/pull/3561))

### ❤️ Thank You

- Frank @froid1911

## 6.3.0-dev.37 (2026-12-27)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.3.0-dev.36 (2026-12-26)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.3.0-dev.35 (2026-12-25)

### 🚀 Features

- ⚠️  **renown:** wallet sign-in without RainbowKit, WalletConnect or the MetaMask SDK ([#3537](https://github.com/powerhouse-inc/powerhouse/pull/3537))
- ⚠️  **reactor-api:** the stitching gateway is the default; the Apollo federation gateway is removed ([#3535](https://github.com/powerhouse-inc/powerhouse/pull/3535))

### ⚠️  Breaking Changes

- **renown:** wallet sign-in without RainbowKit, WalletConnect or the MetaMask SDK  ([#3537](https://github.com/powerhouse-inc/powerhouse/pull/3537))
- **reactor-api:** the stitching gateway is the default; the Apollo federation gateway is removed  ([#3535](https://github.com/powerhouse-inc/powerhouse/pull/3535))

### ❤️ Thank You

- Frank @froid1911

## 6.3.0-dev.34 (2026-12-24)

### 🚀 Features

- ⚠️  **renown:** wallet sign-in without RainbowKit, WalletConnect or the MetaMask SDK ([#3537](https://github.com/powerhouse-inc/powerhouse/pull/3537))
- ⚠️  **reactor-api:** the stitching gateway is the default; the Apollo federation gateway is removed ([#3535](https://github.com/powerhouse-inc/powerhouse/pull/3535))

### ⚠️  Breaking Changes

- **renown:** wallet sign-in without RainbowKit, WalletConnect or the MetaMask SDK  ([#3537](https://github.com/powerhouse-inc/powerhouse/pull/3537))
- **reactor-api:** the stitching gateway is the default; the Apollo federation gateway is removed  ([#3535](https://github.com/powerhouse-inc/powerhouse/pull/3535))

### ❤️ Thank You

- Frank @froid1911

## 6.3.0-dev.33 (2026-12-23)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.3.0-dev.32 (2026-12-22)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.3.0-dev.31 (2026-12-21)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.3.0-dev.30 (2026-12-20)

### 🩹 Fixes

- **codegen:** let large converted document models emit declaration files ([#3514](https://github.com/powerhouse-inc/powerhouse/pull/3514))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.29 (2026-12-19)

### 🩹 Fixes

- **codegen:** let large converted document models emit declaration files ([#3514](https://github.com/powerhouse-inc/powerhouse/pull/3514))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.28 (2026-12-18)

### 🚀 Features

- **document-model:** call a custom scalar to declare a field ([#3502](https://github.com/powerhouse-inc/powerhouse/pull/3502))
- **document-model:** let an operation take its input's fields directly ([#3497](https://github.com/powerhouse-inc/powerhouse/pull/3497))

### 🩹 Fixes

- **codegen:** prevent inline type imports from breaking ph migrate --document-models ([#3508](https://github.com/powerhouse-inc/powerhouse/pull/3508))
- **document-model:** let an editor typed with plain EditorProps fit its generated module ([#3505](https://github.com/powerhouse-inc/powerhouse/pull/3505))
- **codegen:** refuse to generate in a project with 5.x-layout document models ([#3499](https://github.com/powerhouse-inc/powerhouse/pull/3499))
- **reactor-workflow:** read every page of a drive's nodes when listing its workflows ([#3496](https://github.com/powerhouse-inc/powerhouse/pull/3496))
- **codegen:** convert document models with operations that take no input ([#3494](https://github.com/powerhouse-inc/powerhouse/pull/3494))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.27 (2026-12-17)

### 🩹 Fixes

- **deps:** upgrade Vite to 8.3.8 and Rolldown to 1.2.19 for CVE-2026-140097 ([#3487](https://github.com/powerhouse-inc/powerhouse/pull/3487))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.26 (2026-12-16)

### 🚀 Features

- **document-model:** keep ph.error as the only way to declare operation errors ([#3485](https://github.com/powerhouse-inc/powerhouse/pull/3485))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.25 (2026-12-15)

### 🚀 Features

- report declared operation errors to callers and migrate models to ph.error ([#3484](https://github.com/powerhouse-inc/powerhouse/pull/3484))
- **document-model:** declare operation errors with ph.error ([#3479](https://github.com/powerhouse-inc/powerhouse/pull/3479))

### 🩹 Fixes

- **codegen:** format the files ph migrate writes ([#3478](https://github.com/powerhouse-inc/powerhouse/pull/3478))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.24 (2026-12-14)

### 🚀 Features

- **ph-cli,codegen:** add --id and --extension to ph generate document-model --name ([#3468](https://github.com/powerhouse-inc/powerhouse/pull/3468))

### 🩹 Fixes

- **codegen:** move migrated subgraphs off reactorClient and drop unused legacy files ([#3469](https://github.com/powerhouse-inc/powerhouse/pull/3469))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.23 (2026-12-13)

### 🩹 Fixes

- **ph-cli:** accept --ignore-type-errors where the build suggests it ([#3465](https://github.com/powerhouse-inc/powerhouse/pull/3465))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.22 (2026-12-12)

### 🩹 Fixes

- **codegen:** retire the template's service script in ph migrate ([#3463](https://github.com/powerhouse-inc/powerhouse/pull/3463))
- **deps:** accept the zod a 6.2 project pins ([94b2e0909b](https://github.com/powerhouse-inc/powerhouse/commit/94b2e0909b))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.21 (2026-12-11)

### 🩹 Fixes

- **ph-cli,codegen:** trace from the file's own drive; restore test env in place ([bf138d7b20](https://github.com/powerhouse-inc/powerhouse/commit/bf138d7b20))
- **codegen:** list check-circular-imports and the manifest update in the init README ([e0a2bca6b3](https://github.com/powerhouse-inc/powerhouse/commit/e0a2bca6b3))
- **codegen:** make ph migrate --document-models output pass lint and format checks ([7e12cd363a](https://github.com/powerhouse-inc/powerhouse/commit/7e12cd363a))
- **ci:** fail the commit check when pnpm install rewrites a tsconfig ([a9a5dbecea](https://github.com/powerhouse-inc/powerhouse/commit/a9a5dbecea))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.20 (2026-12-09)

### 🚀 Features

- **document-model,codegen,devtools:** one legacy document model detector ([0a409957ed](https://github.com/powerhouse-inc/powerhouse/commit/0a409957ed))
- **codegen:** classify what a subgraph directory holds ([c56f5c3385](https://github.com/powerhouse-inc/powerhouse/commit/c56f5c3385))
- **academy:** check docs-next pages with pnpm verify in CI ([8b5acef89a](https://github.com/powerhouse-inc/powerhouse/commit/8b5acef89a))
- **academy:** add docs-next writer, verifier and gap-search agents ([c6eba159b6](https://github.com/powerhouse-inc/powerhouse/commit/c6eba159b6))
- **ph-cli,ph-cmd:** generate the command lists from the registered commands ([2e28ad1601](https://github.com/powerhouse-inc/powerhouse/commit/2e28ad1601))

### ❤️ Thank You

- Claude Opus 5.5
- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.19 (2026-12-08)

### 🚀 Features

- **devtools:** show the package's manifest details in Overview ([16d20ab887](https://github.com/powerhouse-inc/powerhouse/commit/16d20ab887))
- **codegen,ph-cli,connect:** stop shipping and syncing agent skills ([287e6f3513](https://github.com/powerhouse-inc/powerhouse/commit/287e6f3513))

### 🩹 Fixes

- **release:** push the release commit and tag atomically and rebase over local changes ([4279e7961d](https://github.com/powerhouse-inc/powerhouse/commit/4279e7961d))
- **codegen:** link new feature dependencies in a use-local project ([14dcfaf0ba](https://github.com/powerhouse-inc/powerhouse/commit/14dcfaf0ba))
- **codegen:** keep a processor's stored manifest name on regenerate ([d3c6ed7611](https://github.com/powerhouse-inc/powerhouse/commit/d3c6ed7611))
- **codegen:** update an existing manifest entry when its module is regenerated ([c93659f6da](https://github.com/powerhouse-inc/powerhouse/commit/c93659f6da))
- **codegen,ph-cli:** ph migrate keeps a model's exported names and converts what it refused ([2642b37e5e](https://github.com/powerhouse-inc/powerhouse/commit/2642b37e5e))
- **document-model,codegen,ph-cli:** store code-first module and operation names as legacy models do ([4b45a77e2c](https://github.com/powerhouse-inc/powerhouse/commit/4b45a77e2c))
- **ph-cli,codegen:** ph migrate handles every legacy document model layout ([6a7db5c163](https://github.com/powerhouse-inc/powerhouse/commit/6a7db5c163))
- **ph-cli,codegen:** ph migrate --subgraphs skips a defineIndexSubgraph subgraph ([6dc523f103](https://github.com/powerhouse-inc/powerhouse/commit/6dc523f103))
- **ph-cli,codegen:** ph migrate says "legacy document model" and "legacy subgraph" ([8b6e6616be](https://github.com/powerhouse-inc/powerhouse/commit/8b6e6616be))

### ❤️ Thank You

- Claude Opus 5.5
- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.18 (2026-12-01)

### 🩹 Fixes

- **ph-cli,codegen:** ph migrate handles every legacy document model layout ([6a7db5c163](https://github.com/powerhouse-inc/powerhouse/commit/6a7db5c163))
- **ph-cli,codegen:** ph migrate --subgraphs skips a defineIndexSubgraph subgraph ([6dc523f103](https://github.com/powerhouse-inc/powerhouse/commit/6dc523f103))
- **ph-cli,codegen:** ph migrate says "legacy document model" and "legacy subgraph" ([8b6e6616be](https://github.com/powerhouse-inc/powerhouse/commit/8b6e6616be))

### ❤️ Thank You

- Claude Opus 5.5
- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.17 (2026-11-30)

### 🚀 Features

- **ph-cli,codegen,academy:** ship the Powerhouse docs with ph-cli and point AGENTS.md at them ([9f3ce860cc](https://github.com/powerhouse-inc/powerhouse/commit/9f3ce860cc))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.16 (2026-11-30)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.3.0-dev.15 (2026-11-29)

### 🚀 Features

- **reactor-api,connect:** warn in development about legacy document models and legacy subgraphs ([ca53b49cf0](https://github.com/powerhouse-inc/powerhouse/commit/ca53b49cf0))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.14 (2026-11-28)

### 🚀 Features

- **reactor-api,connect:** warn in development about legacy document models and legacy subgraphs ([ca53b49cf0](https://github.com/powerhouse-inc/powerhouse/commit/ca53b49cf0))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.13 (2026-11-27)

### 🚀 Features

- **document-model,reactor-api:** finalize the authoring API names and drop @experimental ([e7563fa1ca](https://github.com/powerhouse-inc/powerhouse/commit/e7563fa1ca))
- **document-model,ph-cli:** say "legacy document model" and "legacy subgraph" in messages ([c51b86ca4a](https://github.com/powerhouse-inc/powerhouse/commit/c51b86ca4a))
- **devtools:** show a model's state schema as a diagram ([fba4774787](https://github.com/powerhouse-inc/powerhouse/commit/fba4774787))
- **ph-cli:** generate --name creates the new authoring form, remove --code-first ([d15cb4f627](https://github.com/powerhouse-inc/powerhouse/commit/d15cb4f627))
- **devtools:** add DevTools as a Connect dev-server plugin ([979e32758a](https://github.com/powerhouse-inc/powerhouse/commit/979e32758a))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.12 (2026-11-26)

### 🚀 Features

- **document-model,reactor-api:** finalize the authoring API names and drop @experimental ([e7563fa1ca](https://github.com/powerhouse-inc/powerhouse/commit/e7563fa1ca))
- **document-model,ph-cli:** say "legacy document model" and "legacy subgraph" in messages ([c51b86ca4a](https://github.com/powerhouse-inc/powerhouse/commit/c51b86ca4a))
- **devtools:** show a model's state schema as a diagram ([fba4774787](https://github.com/powerhouse-inc/powerhouse/commit/fba4774787))
- **ph-cli:** generate --name creates the new authoring form, remove --code-first ([d15cb4f627](https://github.com/powerhouse-inc/powerhouse/commit/d15cb4f627))
- **devtools:** add DevTools as a Connect dev-server plugin ([979e32758a](https://github.com/powerhouse-inc/powerhouse/commit/979e32758a))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.11 (2026-11-24)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.3.0-dev.10 (2026-11-23)

### 🚀 Features

- **ph-cmd,ph-cli,shared:** next release tag ([ec65d6e6f4](https://github.com/powerhouse-inc/powerhouse/commit/ec65d6e6f4))
- **releases:** next channel from version_prefix ([1f9a926b5a](https://github.com/powerhouse-inc/powerhouse/commit/1f9a926b5a))
- **releases:** next-version function for branch releases ([83ffbebba7](https://github.com/powerhouse-inc/powerhouse/commit/83ffbebba7))

### ❤️ Thank You

- Claude
- Wouter Kampmann

## 6.3.0-dev.9 (2026-11-22)

### 🚀 Features

- **ph-cmd,ph-cli,shared:** next release tag ([ec65d6e6f4](https://github.com/powerhouse-inc/powerhouse/commit/ec65d6e6f4))
- **releases:** next channel from version_prefix ([1f9a926b5a](https://github.com/powerhouse-inc/powerhouse/commit/1f9a926b5a))
- **releases:** next-version function for branch releases ([83ffbebba7](https://github.com/powerhouse-inc/powerhouse/commit/83ffbebba7))

### ❤️ Thank You

- Claude
- Wouter Kampmann

## 6.3.0-dev.8 (2026-11-22)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.3.0-dev.7 (2026-11-21)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.3.0-dev.6 (2026-11-20)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.3.0-dev.5 (2026-11-19)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.3.0-dev.4 (2026-11-18)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.3.0-dev.3 (2026-11-17)

### 🚀 Features

- **ph-cli:** ph migrate converts schema-first document models to code-first ([054952452c](https://github.com/powerhouse-inc/powerhouse/commit/054952452c))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.2 (2026-11-16)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.3.0-dev.1 (2026-11-16)

### 🚀 Features

- **codegen:** ph migrate moves superseded settings and keeps root files ([be9f89f8bc](https://github.com/powerhouse-inc/powerhouse/commit/be9f89f8bc))
- **codegen:** new projects run their hosts from the package scripts ([801495395a](https://github.com/powerhouse-inc/powerhouse/commit/801495395a))
- **ph-cli,codegen:** ph migrate adds hosts, merges package.json and takes --dry-run ([9404ceca17](https://github.com/powerhouse-inc/powerhouse/commit/9404ceca17))
- **ph-cli:** ph run vetra does around its start what ph vetra does ([56a8bca352](https://github.com/powerhouse-inc/powerhouse/commit/56a8bca352))
- **ph-cli:** always scaffold hosts on init, warn on --uniform-runners ([583ae4151a](https://github.com/powerhouse-inc/powerhouse/commit/583ae4151a))

### 🩹 Fixes

- **codegen:** ph migrate moves connect.branding.homeBackground ([f9a55dced9](https://github.com/powerhouse-inc/powerhouse/commit/f9a55dced9))
- **codegen:** ph migrate moves the reactor script to the switchboard host ([a88bbd5ed1](https://github.com/powerhouse-inc/powerhouse/commit/a88bbd5ed1))
- **codegen:** ph migrate keeps the project's vitest options outside test ([1474657f2c](https://github.com/powerhouse-inc/powerhouse/commit/1474657f2c))
- **codegen:** scaffold vetra host runs Studio as a client of its switchboard ([bfb61e0b39](https://github.com/powerhouse-inc/powerhouse/commit/bfb61e0b39))
- **codegen:** the scaffold lint config ignores the generated config typing file ([87bf22c45d](https://github.com/powerhouse-inc/powerhouse/commit/87bf22c45d))

### ❤️ Thank You

- Claude
- Wouter Kampmann

## 6.2.3-dev.106 (2026-11-15)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.105 (2026-11-14)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.104 (2026-11-13)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.103 (2026-11-12)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.102 (2026-11-11)

### 🚀 Features

- **document-model:** make the local scope optional in defineDocumentModel ([7b75717f0e](https://github.com/powerhouse-inc/powerhouse/commit/7b75717f0e))
- **ph-cli:** add ph migrate --subgraphs to convert schema-first subgraphs ([9925e763b3](https://github.com/powerhouse-inc/powerhouse/commit/9925e763b3))
- **codegen:** scaffold, classify and register both subgraph styles ([0d0f838348](https://github.com/powerhouse-inc/powerhouse/commit/0d0f838348))
- **document-model:** add the code-first subgraph definition layer and checks ([ed3a0ddb00](https://github.com/powerhouse-inc/powerhouse/commit/ed3a0ddb00))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.2.3-dev.101 (2026-11-10)

### 🩹 Fixes

- **ci:** avoid competing package test processes ([2c2dee4745](https://github.com/powerhouse-inc/powerhouse/commit/2c2dee4745))
- **ci:** bound workers within concurrent test suites ([50a6722880](https://github.com/powerhouse-inc/powerhouse/commit/50a6722880))

### 🔥 Performance

- **ci:** overlap test suites and cache dependency downloads ([6bd75d0db4](https://github.com/powerhouse-inc/powerhouse/commit/6bd75d0db4))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.2.3-dev.100 (2026-11-09)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.99 (2026-11-08)

### 🚀 Features

- **ph-init:** trust the boilerplate's install scripts under bun ([a72f09ba3f](https://github.com/powerhouse-inc/powerhouse/commit/a72f09ba3f))

### ❤️ Thank You

- Frank Pfeift

## 6.2.3-dev.98 (2026-11-07)

### 🚀 Features

- **ph-init:** trust the boilerplate's install scripts under bun ([a72f09ba3f](https://github.com/powerhouse-inc/powerhouse/commit/a72f09ba3f))

### ❤️ Thank You

- Frank Pfeift

## 6.2.3-dev.97 (2026-11-07)

### 🩹 Fixes

- **codegen:** the Solana pins are overrides only, so `ph init --npm` installs ([9904b3ccdb](https://github.com/powerhouse-inc/powerhouse/commit/9904b3ccdb))
- **document-model,reactor-api,reactor-mcp,switchboard,workflow,ph-cli:** code-first models work on every host, and ph build and ph publish keep their guarantees ([1d7aeb5727](https://github.com/powerhouse-inc/powerhouse/commit/1d7aeb5727))

### ❤️ Thank You

- Claude Opus 5.5
- Wouter Kampmann
- Yasiel Cabrera @YasielCabrera

## 6.2.3-dev.96 (2026-11-06)

### 🩹 Fixes

- **codegen:** pin the Solana programs in generated projects ([e26ebfe004](https://github.com/powerhouse-inc/powerhouse/commit/e26ebfe004))

### ❤️ Thank You

- Claude Opus 5.5
- Wouter Kampmann

## 6.2.3-dev.95 (2026-11-06)

### 🚀 Features

- **ph-cli:** stage ph build, record release approvals, verify ph publish ([aaed86bf24](https://github.com/powerhouse-inc/powerhouse/commit/aaed86bf24))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.2.3-dev.94 (2026-11-05)

### 🚀 Features

- **reactor-monitor-app:** make and drop Postgres databases on a server ([21859fbdc1](https://github.com/powerhouse-inc/powerhouse/commit/21859fbdc1))

### ❤️ Thank You

- Benjamin Jordan
- Claude Opus 5.5

## 6.2.3-dev.93 (2026-11-04)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.92 (2026-11-04)

### 🚀 Features

- **ph-cli:** add experimental ph model check and inspect ([9973f75d0d](https://github.com/powerhouse-inc/powerhouse/commit/9973f75d0d))
- **shared,codegen:** declare model command args and export the import adapter ([610fe0417a](https://github.com/powerhouse-inc/powerhouse/commit/610fe0417a))
- **document-model:** load projects for check and inspect ([a018f5f129](https://github.com/powerhouse-inc/powerhouse/commit/a018f5f129))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.2.3-dev.91 (2026-11-03)

### 🚀 Features

- **codegen:** scaffold code-first model projects ([6d2d5d2bfb](https://github.com/powerhouse-inc/powerhouse/commit/6d2d5d2bfb))
- **document-model:** compile code-first declarations into a stored document model ([cd5900328a](https://github.com/powerhouse-inc/powerhouse/commit/cd5900328a))
- **workflow:** the workflow editors undo a base-reducer 3 document by retracting the last edit ([973f28a193](https://github.com/powerhouse-inc/powerhouse/commit/973f28a193))

### 🩹 Fixes

- **codegen:** make code-first tests portable in CI ([4a88e415bb](https://github.com/powerhouse-inc/powerhouse/commit/4a88e415bb))

### ❤️ Thank You

- Benjamin Jordan
- Claude Opus 5.5
- Yasiel Cabrera @YasielCabrera

## 6.2.3-dev.90 (2026-11-02)

### 🚀 Features

- **desktop:** fold a stack into a few thousand files ([9ff7083857](https://github.com/powerhouse-inc/powerhouse/commit/9ff7083857))
- **ph-run:** run a host with none of the tools that build one ([ff0ac7910f](https://github.com/powerhouse-inc/powerhouse/commit/ff0ac7910f))
- **shared:** a node build leaves out what only a browser runs ([7b9d548b09](https://github.com/powerhouse-inc/powerhouse/commit/7b9d548b09))
- **desktop:** a sign-in page and a local key for generated shells ([7cce4b7316](https://github.com/powerhouse-inc/powerhouse/commit/7cce4b7316))
- **desktop:** grant generated shells the system browser opener ([db0642a856](https://github.com/powerhouse-inc/powerhouse/commit/db0642a856))
- **switchboard:** verify delegated signers with authEnforcement off ([b896f23cfe](https://github.com/powerhouse-inc/powerhouse/commit/b896f23cfe))

### 🩹 Fixes

- **desktop:** the stack ships the packages its hosts' plugins come from ([faa1168ba4](https://github.com/powerhouse-inc/powerhouse/commit/faa1168ba4))
- **desktop:** pack and test the stack on Windows ([c6317e2c15](https://github.com/powerhouse-inc/powerhouse/commit/c6317e2c15))
- **reactor:** keep the trust context optional for direct callers ([1760590c37](https://github.com/powerhouse-inc/powerhouse/commit/1760590c37))

### ❤️ Thank You

- Claude Opus 5.5
- Wouter Kampmann

## 6.2.3-dev.89 (2026-11-02)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.88 (2026-11-01)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.87 (2026-10-31)

### 🚀 Features

- **host-core:** warn when two compound members declare one port ([493216cf65](https://github.com/powerhouse-inc/powerhouse/commit/493216cf65))
- **document-model:** add the code-first definition kernel ([5cf4c8ec4b](https://github.com/powerhouse-inc/powerhouse/commit/5cf4c8ec4b))
- **codegen:** refuse reserved operation names at generation ([0b6454241d](https://github.com/powerhouse-inc/powerhouse/commit/0b6454241d))

### ❤️ Thank You

- Benjamin Jordan
- Claude Opus 5.5
- Yasiel Cabrera @YasielCabrera

## 6.2.3-dev.86 (2026-10-30)

### 🚀 Features

- **switchboard:** add the AI gateway plugin ([e9a4cd0dc1](https://github.com/powerhouse-inc/powerhouse/commit/e9a4cd0dc1))

### ❤️ Thank You

- Claude Opus 5.5
- Wouter Kampmann

## 6.2.3-dev.85 (2026-10-30)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.84 (2026-10-30)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.83 (2026-10-30)

### 🩹 Fixes

- **connect:** a kept copy is ready once it holds the switchboard's revision ([f327ce1fa6](https://github.com/powerhouse-inc/powerhouse/commit/f327ce1fa6))
- **connect:** wait for the copy in every tab, and re-read moves before reconciling at boot ([243e0813d7](https://github.com/powerhouse-inc/powerhouse/commit/243e0813d7))

### ❤️ Thank You

- Benjamin Jordan
- Claude Opus 5.5

## 6.2.3-dev.82 (2026-10-29)

### 🚀 Features

- **reactor-router:** a backend's document types may read as open ([df1583eab1](https://github.com/powerhouse-inc/powerhouse/commit/df1583eab1))
- **reactor-browser:** createSwitchboardBackend, a Switchboard as a router backend ([f2b6b608af](https://github.com/powerhouse-inc/powerhouse/commit/f2b6b608af))

### 🩹 Fixes

- **reactor-browser:** a switchboard that loads models on demand gets no create pre-check ([cd57ceec10](https://github.com/powerhouse-inc/powerhouse/commit/cd57ceec10))

### ❤️ Thank You

- Benjamin Jordan
- Claude Opus 5.5

## 6.2.3-dev.81 (2026-10-29)

### 🚀 Features

- **workflow:** multi-provider AI piece ([59cea966ff](https://github.com/powerhouse-inc/powerhouse/commit/59cea966ff))
- **workflow-runtime:** per-action default timeout and retry ([ed63e8839f](https://github.com/powerhouse-inc/powerhouse/commit/ed63e8839f))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.80 (2026-10-29)

### 🚀 Features

- **vetra-studio:** publish @powerhousedao/vetra-studio ([8bf7e24674](https://github.com/powerhouse-inc/powerhouse/commit/8bf7e24674))
- **vetra-studio:** studio sign-in, an agent logs the studio Connect in with an access token ([da56737a56](https://github.com/powerhouse-inc/powerhouse/commit/da56737a56))
- **codegen:** scaffolded assistant and cli hosts link the switchboard by a drive address ([ca3b183ad6](https://github.com/powerhouse-inc/powerhouse/commit/ca3b183ad6))
- **document-model,codegen,reactor-api,ph-cli:** projects define their own GraphQL scalars ([968fa45a44](https://github.com/powerhouse-inc/powerhouse/commit/968fa45a44))

### 🩹 Fixes

- **codegen:** pin date-fns, vite and rolldown for every package manager ([635f41d7cc](https://github.com/powerhouse-inc/powerhouse/commit/635f41d7cc))
- **codegen:** keep powerhouse.manifest.json keys the schema does not know ([25913b746f](https://github.com/powerhouse-inc/powerhouse/commit/25913b746f))
- **codegen:** resolve project paths from the tsconfig instead of process.chdir ([dafd785fe3](https://github.com/powerhouse-inc/powerhouse/commit/dafd785fe3))
- **ci:** install academy lint dependencies and restore codegen test cwd ([c99d5e4fe4](https://github.com/powerhouse-inc/powerhouse/commit/c99d5e4fe4))

### ❤️ Thank You

- Benjamin Jordan
- Claude Opus 5.5
- Wouter Kampmann
- Yasiel Cabrera @YasielCabrera

## 6.2.3-dev.79 (2026-10-28)

### 🚀 Features

- ⚠️  **switchboard:** startSwitchboard(config, deps) reads only its config ([29d223ebff](https://github.com/powerhouse-inc/powerhouse/commit/29d223ebff))
- **ph-cli,codegen:** ph mcp, a stdio launcher for reactor-mcp that starts vetra on the first tool call, and generated mcp configs that run it ([c64883e693](https://github.com/powerhouse-inc/powerhouse/commit/c64883e693))
- **codegen,vetra,ph-cli,connect:** project agent guidance as a managed AGENTS.md block and skills, and eval fixes ([#3303](https://github.com/powerhouse-inc/powerhouse/pull/3303))

### 🩹 Fixes

- **codegen:** find the previous version's file on Windows ([b1d2426526](https://github.com/powerhouse-inc/powerhouse/commit/b1d2426526))
- **codegen:** migration-file finds the migrations on Windows; tests leave the temp dirs removable ([548e1d4d7b](https://github.com/powerhouse-inc/powerhouse/commit/548e1d4d7b))
- **codegen,shared,vetra,ph-cli,document-model,reactor,reactor-api:** scaffolds get their dependencies, migration-file works, new documents count 0 per scope, subgraphs filter plain ids, and vetra sets the preview drive's app ([6fe1ead94c](https://github.com/powerhouse-inc/powerhouse/commit/6fe1ead94c))

### ⚠️  Breaking Changes

- **switchboard:** startSwitchboard(config, deps) reads only its config  ([29d223ebff](https://github.com/powerhouse-inc/powerhouse/commit/29d223ebff))
  startSwitchboard(options) is now startSwitchboard(config, deps).
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude
- Claude Opus 5.5

## 6.2.3-dev.78 (2026-10-27)

### 🚀 Features

- **portle:** scaffold @powerhousedao/portle, the switchboard plugin that gates publication through Portle ([68ab561f7d](https://github.com/powerhouse-inc/powerhouse/commit/68ab561f7d))
- **reactor-api,switchboard:** vacuum full policy knob, no forced rewrite under load by default ([d6dcbf5cd0](https://github.com/powerhouse-inc/powerhouse/commit/d6dcbf5cd0))

### 🩹 Fixes

- **registry:** a failed tarball write no longer records its attachment ([5d3ae94bd8](https://github.com/powerhouse-inc/powerhouse/commit/5d3ae94bd8))
- **codegen:** the sync-and-publish workflow reads its optional secrets in the prepare job ([e17811b0b2](https://github.com/powerhouse-inc/powerhouse/commit/e17811b0b2))
- **reactor-api:** the one-time VACUUM FULL is off by default; quiet and forced are opt-ins ([fd7c19e313](https://github.com/powerhouse-inc/powerhouse/commit/fd7c19e313))

### ❤️ Thank You

- Benjamin Jordan
- Claude Fable 5.1
- Claude Opus 5.5
- Wouter Kampmann

## 6.2.3-dev.77 (2026-10-26)

### 🚀 Features

- **codegen:** custom resolvers read through the subgraph's read client ([af9a96f94b](https://github.com/powerhouse-inc/powerhouse/commit/af9a96f94b))

### ❤️ Thank You

- Claude Fable 5.1
- Wouter Kampmann

## 6.2.3-dev.76 (2026-10-25)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.75 (2026-10-24)

### 🚀 Features

- **ph-cli,ph-cmd,shared:** ph host check behind FEATURE_UNIFORM_RUNNERS_ENABLED ([3a41a17991](https://github.com/powerhouse-inc/powerhouse/commit/3a41a17991))
- **codegen:** ph migrate moves connect's theme overrides from style.css to the host stylesheet ([b113414352](https://github.com/powerhouse-inc/powerhouse/commit/b113414352))

### 🩹 Fixes

- **codegen:** migrate keeps the project's tsconfig, oxlint and vitest excludes ([637f4aa49f](https://github.com/powerhouse-inc/powerhouse/commit/637f4aa49f))
- **codegen:** migrate and generate --all only regenerate folders under processors/ that hold a processor ([2aecde65ed](https://github.com/powerhouse-inc/powerhouse/commit/2aecde65ed))
- **codegen:** the subgraphs index finds subgraph classes by their extends text ([bda1d74ee9](https://github.com/powerhouse-inc/powerhouse/commit/bda1d74ee9))
- **builder-tools:** the worker-safe vendor check parses imports, so import-like text in strings and comments no longer counts ([9d3e167f4b](https://github.com/powerhouse-inc/powerhouse/commit/9d3e167f4b))
- **reactor-browser,connect,reactor-monitor:** the worker reactor loads a registry package's module graph, and packages added or updated after boot ([5348ffa792](https://github.com/powerhouse-inc/powerhouse/commit/5348ffa792))
- **powerhouse-vetra-packages:** the document-model editor writes nothing on open unless the model is blank ([f5dc33dd0a](https://github.com/powerhouse-inc/powerhouse/commit/f5dc33dd0a))
- **codegen,ph-cli,vetra:** generate --all, --dir and --extract find existing modules, and --all keeps entries it can't read ([0361260750](https://github.com/powerhouse-inc/powerhouse/commit/0361260750))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Opus 5.5

## 6.2.3-dev.74 (2026-10-24)

### 🚀 Features

- **ph-cli,ph-cmd,shared:** ph host check behind FEATURE_UNIFORM_RUNNERS_ENABLED ([3a41a17991](https://github.com/powerhouse-inc/powerhouse/commit/3a41a17991))
- **codegen:** ph migrate moves connect's theme overrides from style.css to the host stylesheet ([b113414352](https://github.com/powerhouse-inc/powerhouse/commit/b113414352))

### 🩹 Fixes

- **codegen:** migrate keeps the project's tsconfig, oxlint and vitest excludes ([637f4aa49f](https://github.com/powerhouse-inc/powerhouse/commit/637f4aa49f))
- **codegen:** migrate and generate --all only regenerate folders under processors/ that hold a processor ([2aecde65ed](https://github.com/powerhouse-inc/powerhouse/commit/2aecde65ed))
- **codegen:** the subgraphs index finds subgraph classes by their extends text ([bda1d74ee9](https://github.com/powerhouse-inc/powerhouse/commit/bda1d74ee9))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Opus 5.5

## 6.2.3-dev.73 (2026-10-23)

### 🩹 Fixes

- **builder-tools:** the worker-safe vendor check parses imports, so import-like text in strings and comments no longer counts ([9d3e167f4b](https://github.com/powerhouse-inc/powerhouse/commit/9d3e167f4b))
- **reactor-browser,connect,reactor-monitor:** the worker reactor loads a registry package's module graph, and packages added or updated after boot ([5348ffa792](https://github.com/powerhouse-inc/powerhouse/commit/5348ffa792))
- **powerhouse-vetra-packages:** the document-model editor writes nothing on open unless the model is blank ([f5dc33dd0a](https://github.com/powerhouse-inc/powerhouse/commit/f5dc33dd0a))
- **codegen,ph-cli,vetra:** generate --all, --dir and --extract find existing modules, and --all keeps entries it can't read ([0361260750](https://github.com/powerhouse-inc/powerhouse/commit/0361260750))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.72 (2026-10-23)

### 🚀 Features

- **shared,connect,codegen:** ph init and ph migrate give a project the router as a peer at connect's version, and the host stylesheet shows light and dark tokens ([0829546eaf](https://github.com/powerhouse-inc/powerhouse/commit/0829546eaf))

### 🩹 Fixes

- **codegen:** the drive-app scaffold names the drive by its display name, and its root component says it is yours to edit ([427d6dcc46](https://github.com/powerhouse-inc/powerhouse/commit/427d6dcc46))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.71 (2026-10-22)

### 🚀 Features

- **shared,design-system,workflow,vetra,powerhouse-vetra-packages,connect:** bundled packages leave their dependencies to Connect's build, which includes each once ([74bf2d8b37](https://github.com/powerhouse-inc/powerhouse/commit/74bf2d8b37))
- **codegen,connect:** generated editors and modules are typed for their document; agents and Connect docs describe props at the top and hooks below ([406b754a7e](https://github.com/powerhouse-inc/powerhouse/commit/406b754a7e))
- **codegen:** ph migrate and ph init seed hosts/connect/style.css, drop local packages' style.css imports and the old empty @theme, and warn on page theming in style.css ([3d61e279bd](https://github.com/powerhouse-inc/powerhouse/commit/3d61e279bd))
- **desktop:** vendor local package tarballs into the stack (PH_DESKTOP_LOCAL_PACKAGES) ([000bc39d10](https://github.com/powerhouse-inc/powerhouse/commit/000bc39d10))
- **codegen:** scaffold cli/desktop attach every switchboard drive via $map ([ff607adada](https://github.com/powerhouse-inc/powerhouse/commit/ff607adada))
- **codegen:** vetra-switchboard serves the switchboard host's drives too ([8b1675b637](https://github.com/powerhouse-inc/powerhouse/commit/8b1675b637))
- **shared,codegen:** assistant.port slot in powerhouse.config.json ([bf1cba34da](https://github.com/powerhouse-inc/powerhouse/commit/bf1cba34da))
- **codegen:** scaffold hosts use output tokens and @satisfies {PHHost} ([993d6ed658](https://github.com/powerhouse-inc/powerhouse/commit/993d6ed658))
- **codegen:** type powerhouse.config.json imports for tsc -p hosts ([1673db4901](https://github.com/powerhouse-inc/powerhouse/commit/1673db4901))
- **codegen:** ph generate hosts writes outputs.js per producer; scaffold wires tsc -p hosts ([5a60da669a](https://github.com/powerhouse-inc/powerhouse/commit/5a60da669a))
- **codegen:** pure builders for generated outputs.js/.d.ts and the hosts typing files ([be3c35122f](https://github.com/powerhouse-inc/powerhouse/commit/be3c35122f))
- **connect,desktop:** layered backgrounds for the home screen and the loading page ([9ffe4915b4](https://github.com/powerhouse-inc/powerhouse/commit/9ffe4915b4))
- **connect:** the generic plugin owns the drive explorer's icons ([8e6bb1d044](https://github.com/powerhouse-inc/powerhouse/commit/8e6bb1d044))
- **connect:** project loader, branded PWA manifest and custom-shell first paint ([43465eae3b](https://github.com/powerhouse-inc/powerhouse/commit/43465eae3b))
- **desktop:** theme the loading page and bound the window from app.json ([71fe3aa00b](https://github.com/powerhouse-inc/powerhouse/commit/71fe3aa00b))
- **host-core,ph-cli,switchboard,connect,codegen:** workflow plugins declare the drive and the link ([ab37f30600](https://github.com/powerhouse-inc/powerhouse/commit/ab37f30600))

### 🩹 Fixes

- **codegen:** ph generate hosts survives a host failing the lint and recursive outputs schemas (review) ([2969a1ee5f](https://github.com/powerhouse-inc/powerhouse/commit/2969a1ee5f))
- **codegen:** give the scaffold desktop switchboard backend an explicit kind ([064ffc92ba](https://github.com/powerhouse-inc/powerhouse/commit/064ffc92ba))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Fable 5.1
- Claude Opus 5.5
- Wouter Kampmann

## 6.2.3-dev.70 (2026-10-22)

### 🚀 Features

- **shared,design-system,workflow,vetra,powerhouse-vetra-packages,connect:** bundled packages leave their dependencies to Connect's build, which includes each once ([74bf2d8b37](https://github.com/powerhouse-inc/powerhouse/commit/74bf2d8b37))
- **codegen,connect:** generated editors and modules are typed for their document; agents and Connect docs describe props at the top and hooks below ([406b754a7e](https://github.com/powerhouse-inc/powerhouse/commit/406b754a7e))
- **codegen:** ph migrate and ph init seed hosts/connect/style.css, drop local packages' style.css imports and the old empty @theme, and warn on page theming in style.css ([3d61e279bd](https://github.com/powerhouse-inc/powerhouse/commit/3d61e279bd))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.69 (2026-10-21)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.68 (2026-10-20)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.67 (2026-10-20)

### 🚀 Features

- **connect-core,connect,builder-tools,ph-cli:** plugins provide their UI; the generic plugin's UI moves to apps/connect/src/generic, and dev renders a routed project's loading shell ([e6ce70abce](https://github.com/powerhouse-inc/powerhouse/commit/e6ce70abce))
- **connect,design-system,workflow,codegen:** one Tailwind build per page; ph migrate moves style.css onto Connect's Tailwind source ([3b7d052bcd](https://github.com/powerhouse-inc/powerhouse/commit/3b7d052bcd))

### 🩹 Fixes

- **design-system,connect:** tailwind-scrollbar is a dependency, since a project's Tailwind build loads tailwind.css's plugin; the stylesheet test builds a fixture project's stylesheet ([8abc9b0476](https://github.com/powerhouse-inc/powerhouse/commit/8abc9b0476))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.66 (2026-10-20)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.65 (2026-10-20)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.64 (2026-10-20)

### 🩹 Fixes

- **reactor-api:** complete a removed subgraph's supergraph SSE streams ([9eac161e3c](https://github.com/powerhouse-inc/powerhouse/commit/9eac161e3c))
- **reactor-api:** complete a replaced or removed subgraph's SSE streams ([2cacef8d1d](https://github.com/powerhouse-inc/powerhouse/commit/2cacef8d1d))
- **releases:** parse pnpm publish output when packed paths contain braces ([a30562aeca](https://github.com/powerhouse-inc/powerhouse/commit/a30562aeca))
- **codegen,host-core:** desktop host stores in ${userData}/.ph, one dir per PGlite store (A4, A5) ([de35d74a9d](https://github.com/powerhouse-inc/powerhouse/commit/de35d74a9d))

### 🔥 Performance

- **ph-cli,docker:** serve precompressed wasm and data in connect preview and nginx ([85db6ff307](https://github.com/powerhouse-inc/powerhouse/commit/85db6ff307))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Opus 5.5
- Wouter Kampmann

## 6.2.3-dev.63 (2026-10-18)

### 🚀 Features

- **builder-tools,ph-cli,codegen:** project routes from hosts/connect/routes ([1b7aeb2090](https://github.com/powerhouse-inc/powerhouse/commit/1b7aeb2090))
- **connect,builder-tools:** prerendered app shell, self-hosted font and module warm-up ([cf9b61ef86](https://github.com/powerhouse-inc/powerhouse/commit/cf9b61ef86))

### 🩹 Fixes

- **ph-cli,docker,codegen:** serve connect under a base path ([fe07684e12](https://github.com/powerhouse-inc/powerhouse/commit/fe07684e12))

### 🔥 Performance

- **connect,builder-tools,ph-cli:** share connect's libraries through the vendor and load the local package lazily ([22de730217](https://github.com/powerhouse-inc/powerhouse/commit/22de730217))
- **connect:** trim connect's boot imports and break its barrel cycles ([dde9430d74](https://github.com/powerhouse-inc/powerhouse/commit/dde9430d74))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.62 (2026-10-16)

### 🚀 Features

- **builder-tools,ph-cli,codegen:** project routes from hosts/connect/routes ([1b7aeb2090](https://github.com/powerhouse-inc/powerhouse/commit/1b7aeb2090))
- **connect,builder-tools:** prerendered app shell, self-hosted font and module warm-up ([cf9b61ef86](https://github.com/powerhouse-inc/powerhouse/commit/cf9b61ef86))

### 🩹 Fixes

- **ph-cli,docker,codegen:** serve connect under a base path ([fe07684e12](https://github.com/powerhouse-inc/powerhouse/commit/fe07684e12))

### 🔥 Performance

- **connect,builder-tools,ph-cli:** share connect's libraries through the vendor and load the local package lazily ([22de730217](https://github.com/powerhouse-inc/powerhouse/commit/22de730217))
- **connect:** trim connect's boot imports and break its barrel cycles ([dde9430d74](https://github.com/powerhouse-inc/powerhouse/commit/dde9430d74))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.61 (2026-10-16)

### 🚀 Features

- **desktop:** builder-owned desktop identity via a generated tauri shell ([8b87d55db7](https://github.com/powerhouse-inc/powerhouse/commit/8b87d55db7))

### ❤️ Thank You

- Claude Opus 4.8
- Wouter Kampmann

## 6.2.3-dev.60 (2026-10-15)

### 🚀 Features

- **codegen:** scaffold the standalone + cli reactor-client topologies by default ([4c9baeeffe](https://github.com/powerhouse-inc/powerhouse/commit/4c9baeeffe))
- **connect:** generic plugin owns the drive-chrome toggles (allowAddDrive, sections) ([6438046651](https://github.com/powerhouse-inc/powerhouse/commit/6438046651))

### ❤️ Thank You

- Claude Fable 5
- Wouter Kampmann

## 6.2.3-dev.59 (2026-10-15)

### 🚀 Features

- **codegen:** desktop scaffold uses sibling-derived members + serverDrives remote mapping (R6) ([1804ba2cec](https://github.com/powerhouse-inc/powerhouse/commit/1804ba2cec))
- **codegen:** vetra scaffold dissolves to the generic compound + studio plugins (R4) ([c94a66fad2](https://github.com/powerhouse-inc/powerhouse/commit/c94a66fad2))
- **connect,vetra-studio:** browser plugin pipeline over the served composition (R3.2) + the studio plugins (R4 start) ([8fb91868da](https://github.com/powerhouse-inc/powerhouse/commit/8fb91868da))
- **switchboard:** plugin pipeline scaffold for the subsystem carve (R2.1) ([042cd5a93c](https://github.com/powerhouse-inc/powerhouse/commit/042cd5a93c))

### ❤️ Thank You

- Claude Fable 5
- Wouter Kampmann

## 6.2.3-dev.58 (2026-10-14)

### 🩹 Fixes

- **registry:** declare reactor-workflow — undeclared dep broke test shard 1 ([37660d7b04](https://github.com/powerhouse-inc/powerhouse/commit/37660d7b04))
- **release:** the desktop build filter belongs in scripts.build — the prior commit amended test:ci ([2cbbff231c](https://github.com/powerhouse-inc/powerhouse/commit/2cbbff231c))
- **release:** build @powerhousedao/desktop — dev.57 shipped an empty tarball; guard the filter list ([9103896840](https://github.com/powerhouse-inc/powerhouse/commit/9103896840))
- **clint:** powerhousedao packages are regular deps, not peers — npm ERESOLVE on scaffold install ([6de7d0d7c6](https://github.com/powerhouse-inc/powerhouse/commit/6de7d0d7c6))

### ❤️ Thank You

- Claude Fable 5
- Wouter Kampmann

## 6.2.3-dev.57 (2026-10-14)

### 🚀 Features

- **codegen,shared:** scaffold switches to @powerhousedao/desktop/runner; clint + desktop in versioned dev deps (P6.5 publish event) ([a516b51ba4](https://github.com/powerhouse-inc/powerhouse/commit/a516b51ba4))
- **desktop:** @powerhousedao/desktop — the desktop runner productized (P6.1-P6.5) ([58ce9a0d4a](https://github.com/powerhouse-inc/powerhouse/commit/58ce9a0d4a))
- **codegen:** scaffold the assistant and cli hosts + real agents/ content (P5.8) ([a623994994](https://github.com/powerhouse-inc/powerhouse/commit/a623994994))
- **clint,ph-cli:** one static-serve implementation — connect-server deleted (P5.7) ([c35b0341c6](https://github.com/powerhouse-inc/powerhouse/commit/c35b0341c6))
- **clint:** mastra-runner — remote reactor attach + OpenAI-compatible agent API (P5.5, P5.6) ([532cb2128f](https://github.com/powerhouse-inc/powerhouse/commit/532cb2128f))
- **clint:** port the ph-clint framework — core, integrations, TUI, testing + full suite (P5.2, P5.3) ([d1ace0688e](https://github.com/powerhouse-inc/powerhouse/commit/d1ace0688e))
- **clint:** scaffold @powerhousedao/clint — the ph-clint port lands here (P5.1) ([c7a3435588](https://github.com/powerhouse-inc/powerhouse/commit/c7a3435588))
- **codegen,shared:** scaffold the desktop host on the published generic compound (P1.11 adapted) ([5fc222fb54](https://github.com/powerhouse-inc/powerhouse/commit/5fc222fb54))
- **host-core,ph-cli:** structural multi-reactor — backends drive the routing client (P4.1-P4.3) ([e7c71ca7ac](https://github.com/powerhouse-inc/powerhouse/commit/e7c71ca7ac))
- **codegen:** scaffold single-sourced protocol + connect profile (P2.8) ([bec206255f](https://github.com/powerhouse-inc/powerhouse/commit/bec206255f))
- **host-core:** shared zod host schemas; bridges adopt strict reactor/profile (P2.1, P2.2) ([1bd9db67be](https://github.com/powerhouse-inc/powerhouse/commit/1bd9db67be))
- **vetra:** lint project subgraphs for types core or the package's models own ([6855c0ed91](https://github.com/powerhouse-inc/powerhouse/commit/6855c0ed91))
- **host-core:** generic run records and pid-probe (P1.3, P1.5, P1.6 foundation) ([9a6affd46e](https://github.com/powerhouse-inc/powerhouse/commit/9a6affd46e))
- **host-core:** move drive projection primitives; add projectDrivesIntoConnect (P1.4) ([6cd1d8ee6e](https://github.com/powerhouse-inc/powerhouse/commit/6cd1d8ee6e))
- **host-core:** scaffold @powerhousedao/host-core (P1.1) ([c7d9b415b5](https://github.com/powerhouse-inc/powerhouse/commit/c7d9b415b5))
- **codegen:** ph init --uniform-runners scaffolds hosts/ and the agents/ stub (P0.7, P0.8) ([ce7e71928b](https://github.com/powerhouse-inc/powerhouse/commit/ce7e71928b))
- **ph-cli:** uniform-runners flag helper and host.js loader (P0.1, P0.2, P0.12) ([4c04163009](https://github.com/powerhouse-inc/powerhouse/commit/4c04163009))

### 🩹 Fixes

- **ci:** read duration-watch timings from check runs and warn on API errors ([239683c51d](https://github.com/powerhouse-inc/powerhouse/commit/239683c51d))
- **tsconfig:** dedup host-core from root references now that ph-cli references it (P1.2) ([988cbc574c](https://github.com/powerhouse-inc/powerhouse/commit/988cbc574c))
- **codegen:** name a custom subgraph's query type <Name>SubgraphQueries ([4847f51ee8](https://github.com/powerhouse-inc/powerhouse/commit/4847f51ee8))

### ❤️ Thank You

- Benjamin Jordan
- Claude Fable 5
- Claude Opus 5.5
- Wouter Kampmann

## 6.2.3-dev.56 (2026-10-14)

### 🚀 Features

- **desktop:** @powerhousedao/desktop — the desktop runner productized (P6.1-P6.5) ([58ce9a0d4a](https://github.com/powerhouse-inc/powerhouse/commit/58ce9a0d4a))
- **codegen:** scaffold the assistant and cli hosts + real agents/ content (P5.8) ([a623994994](https://github.com/powerhouse-inc/powerhouse/commit/a623994994))
- **clint,ph-cli:** one static-serve implementation — connect-server deleted (P5.7) ([c35b0341c6](https://github.com/powerhouse-inc/powerhouse/commit/c35b0341c6))
- **clint:** mastra-runner — remote reactor attach + OpenAI-compatible agent API (P5.5, P5.6) ([532cb2128f](https://github.com/powerhouse-inc/powerhouse/commit/532cb2128f))
- **clint:** port the ph-clint framework — core, integrations, TUI, testing + full suite (P5.2, P5.3) ([d1ace0688e](https://github.com/powerhouse-inc/powerhouse/commit/d1ace0688e))
- **clint:** scaffold @powerhousedao/clint — the ph-clint port lands here (P5.1) ([c7a3435588](https://github.com/powerhouse-inc/powerhouse/commit/c7a3435588))
- **codegen,shared:** scaffold the desktop host on the published generic compound (P1.11 adapted) ([5fc222fb54](https://github.com/powerhouse-inc/powerhouse/commit/5fc222fb54))
- **host-core,ph-cli:** structural multi-reactor — backends drive the routing client (P4.1-P4.3) ([e7c71ca7ac](https://github.com/powerhouse-inc/powerhouse/commit/e7c71ca7ac))
- **codegen:** scaffold single-sourced protocol + connect profile (P2.8) ([bec206255f](https://github.com/powerhouse-inc/powerhouse/commit/bec206255f))
- **host-core:** shared zod host schemas; bridges adopt strict reactor/profile (P2.1, P2.2) ([1bd9db67be](https://github.com/powerhouse-inc/powerhouse/commit/1bd9db67be))
- **vetra:** lint project subgraphs for types core or the package's models own ([6855c0ed91](https://github.com/powerhouse-inc/powerhouse/commit/6855c0ed91))
- **host-core:** generic run records and pid-probe (P1.3, P1.5, P1.6 foundation) ([9a6affd46e](https://github.com/powerhouse-inc/powerhouse/commit/9a6affd46e))
- **host-core:** move drive projection primitives; add projectDrivesIntoConnect (P1.4) ([6cd1d8ee6e](https://github.com/powerhouse-inc/powerhouse/commit/6cd1d8ee6e))
- **host-core:** scaffold @powerhousedao/host-core (P1.1) ([c7d9b415b5](https://github.com/powerhouse-inc/powerhouse/commit/c7d9b415b5))
- **codegen:** ph init --uniform-runners scaffolds hosts/ and the agents/ stub (P0.7, P0.8) ([ce7e71928b](https://github.com/powerhouse-inc/powerhouse/commit/ce7e71928b))
- **ph-cli:** uniform-runners flag helper and host.js loader (P0.1, P0.2, P0.12) ([4c04163009](https://github.com/powerhouse-inc/powerhouse/commit/4c04163009))

### 🩹 Fixes

- **ci:** read duration-watch timings from check runs and warn on API errors ([239683c51d](https://github.com/powerhouse-inc/powerhouse/commit/239683c51d))
- **tsconfig:** dedup host-core from root references now that ph-cli references it (P1.2) ([988cbc574c](https://github.com/powerhouse-inc/powerhouse/commit/988cbc574c))
- **codegen:** name a custom subgraph's query type <Name>SubgraphQueries ([4847f51ee8](https://github.com/powerhouse-inc/powerhouse/commit/4847f51ee8))

### ❤️ Thank You

- Benjamin Jordan
- Claude Fable 5
- Claude Opus 5.5
- Wouter Kampmann

## 6.2.3-dev.55 (2026-10-13)

### 🚀 Features

- **reactor-monitor:** build remote inspection queries from the wire fields ([d16699f94e](https://github.com/powerhouse-inc/powerhouse/commit/d16699f94e))

### 🩹 Fixes

- **reactor-workflow:** upload a step's output as a file-backed Blob ([8c943bfbeb](https://github.com/powerhouse-inc/powerhouse/commit/8c943bfbeb))
- **reactor-attachments:** hash and upload attachments without reading the whole file into memory ([f6532d6449](https://github.com/powerhouse-inc/powerhouse/commit/f6532d6449))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Opus 5.5

## 6.2.3-dev.54 (2026-10-12)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.53 (2026-10-11)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.52 (2026-10-10)

### 🚀 Features

- **ph-cli:** keep native and WebAssembly dependencies external and list them as externalDependencies ([e3b616e67b](https://github.com/powerhouse-inc/powerhouse/commit/e3b616e67b))
- **reactor-router:** the routing IReactorClient over IRoutableBackend ([772aefe6ec](https://github.com/powerhouse-inc/powerhouse/commit/772aefe6ec))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Opus 5.5

## 6.2.3-dev.51 (2026-10-10)

### 🚀 Features

- **ph-cli:** keep native and WebAssembly dependencies external and list them as externalDependencies ([e3b616e67b](https://github.com/powerhouse-inc/powerhouse/commit/e3b616e67b))
- **reactor-router:** the routing IReactorClient over IRoutableBackend ([772aefe6ec](https://github.com/powerhouse-inc/powerhouse/commit/772aefe6ec))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Opus 5.5

## 6.2.3-dev.50 (2026-10-09)

### 🚀 Features

- **reactor-workflow:** trace runs, steps, workers and reactor calls with a host-supplied tracer and meter ([d42c5d9053](https://github.com/powerhouse-inc/powerhouse/commit/d42c5d9053))

### 🩹 Fixes

- **registry:** stop Verdaccio dropping a package write when Windows refuses the rename ([79636fd438](https://github.com/powerhouse-inc/powerhouse/commit/79636fd438))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Opus 5.5

## 6.2.3-dev.49 (2026-10-08)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.48 (2026-10-07)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.47 (2026-10-07)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.46 (2026-10-07)

### 🚀 Features

- **connect:** load local project models in the reactor worker ([6e2929ce60](https://github.com/powerhouse-inc/powerhouse/commit/6e2929ce60))

### 🩹 Fixes

- **builder-tools:** make the worker bundle survive consumer projects ([6361a66b6d](https://github.com/powerhouse-inc/powerhouse/commit/6361a66b6d))
- **codegen:** never rewrite an AI config file that exists ([876f0bcf45](https://github.com/powerhouse-inc/powerhouse/commit/876f0bcf45))
- **builder-tools:** assert the vendor-dir mode only where modes exist ([f47c32a020](https://github.com/powerhouse-inc/powerhouse/commit/f47c32a020))
- **codegen:** seed module aggregates without clobbering populated ones ([ab787ff6e5](https://github.com/powerhouse-inc/powerhouse/commit/ab787ff6e5))

### ❤️ Thank You

- Claude Fable 5
- Wouter Kampmann

## 6.2.3-dev.45 (2026-10-06)

### 🚀 Features

- ⚠️  **reactor-workflow:** let any workflow piece read and write documents through the reactor ([fcccf0dfca](https://github.com/powerhouse-inc/powerhouse/commit/fcccf0dfca))

### 🩹 Fixes

- **pglite:** bound the old-dir removal after conversion ([0aef46f0ca](https://github.com/powerhouse-inc/powerhouse/commit/0aef46f0ca))
- **pglite:** open files read-write for the tree sync ([ce0fa23af5](https://github.com/powerhouse-inc/powerhouse/commit/ce0fa23af5))
- **switchboard:** resolve the legacy pg_dump wasm path on Windows ([c35148183a](https://github.com/powerhouse-inc/powerhouse/commit/c35148183a))

### 🔥 Performance

- **pglite:** sync the tree once after initdb, conversion and migration ([9ec8caf970](https://github.com/powerhouse-inc/powerhouse/commit/9ec8caf970))

### ⚠️  Breaking Changes

- **reactor-workflow:** let any workflow piece read and write documents through the reactor  ([fcccf0dfca](https://github.com/powerhouse-inc/powerhouse/commit/fcccf0dfca))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Fable 5.1

## 6.2.3-dev.44 (2026-10-06)

### 🩹 Fixes

- **analytics:** anchor periods and timestamps to UTC ([#3175](https://github.com/powerhouse-inc/powerhouse/pull/3175))
- **reactor:** make the reactor suite pass on Windows ([#3171](https://github.com/powerhouse-inc/powerhouse/pull/3171))
- **reactor-api,codegen:** one acceptance rule for modules and subgraphs ([#3176](https://github.com/powerhouse-inc/powerhouse/pull/3176))

### ❤️ Thank You

- Benjamin Jordan
- Claude Fable 5
- Claude Opus 5 (1M context)
- Wouter Kampmann

## 6.2.3-dev.43 (2026-10-05)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.42 (2026-10-04)

### 🩹 Fixes

- **registry:** stop a tarball stream's late fstat from crashing the registry ([84f56c54bf](https://github.com/powerhouse-inc/powerhouse/commit/84f56c54bf))
- **reactor:** let executor workers load document models from the registry ([8ae1911d44](https://github.com/powerhouse-inc/powerhouse/commit/8ae1911d44))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.41 (2026-10-03)

### 🩹 Fixes

- **registry:** stop a tarball stream's late fstat from crashing the registry ([84f56c54bf](https://github.com/powerhouse-inc/powerhouse/commit/84f56c54bf))
- **reactor:** let executor workers load document models from the registry ([8ae1911d44](https://github.com/powerhouse-inc/powerhouse/commit/8ae1911d44))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.40 (2026-10-02)

### 🩹 Fixes

- **document-model:** leave unmatched @tokens in log messages as written ([0538ea019c](https://github.com/powerhouse-inc/powerhouse/commit/0538ea019c))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.39 (2026-10-02)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.38 (2026-10-01)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.37 (2026-10-01)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.36 (2026-10-01)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.35 (2026-10-01)

### 🚀 Features

- ⚠️  **registry:** serve every replica from Postgres and S3, processing publishes in a worker ([0d25d5fe35](https://github.com/powerhouse-inc/powerhouse/commit/0d25d5fe35))
- **switchboard:** run the privacy add-on behind PH_PRIVACY_ENABLED ([38c9a43856](https://github.com/powerhouse-inc/powerhouse/commit/38c9a43856))
- **reactor-privacy:** erase requested documents on a serial schedule ([f4f31289a1](https://github.com/powerhouse-inc/powerhouse/commit/f4f31289a1))
- **reactor-privacy:** serve disclosure and erasure to supreme admins only ([7a6b5232cb](https://github.com/powerhouse-inc/powerhouse/commit/7a6b5232cb))
- **reactor-privacy:** scaffold the package and its migration ledger ([152ecff77b](https://github.com/powerhouse-inc/powerhouse/commit/152ecff77b))
- **codegen:** make processor templates erase a document at its deletion ([8709231966](https://github.com/powerhouse-inc/powerhouse/commit/8709231966))
- **reactor-drive:** erase a purged document's nodes in NodeProcessor ([5a608e73bf](https://github.com/powerhouse-inc/powerhouse/commit/5a608e73bf))
- **reactor-attachments:** delete a purged document's attachment references ([4121c83347](https://github.com/powerhouse-inc/powerhouse/commit/4121c83347))

### 🩹 Fixes

- **reactor:** a drive's purge does not require a live former member ([e8266b1035](https://github.com/powerhouse-inc/powerhouse/commit/e8266b1035))
- **reactor-privacy:** warn and record lastError while a leaked purge blocks dispatch ([cd6fe4f022](https://github.com/powerhouse-inc/powerhouse/commit/cd6fe4f022))
- **reactor-privacy:** reopen every failed request with no failed item each tick ([d9c19c3837](https://github.com/powerhouse-inc/powerhouse/commit/d9c19c3837))
- **reactor-api:** ignore polled refusals of an unknown kind ([aac4a3e752](https://github.com/powerhouse-inc/powerhouse/commit/aac4a3e752))
- **reactor-api:** fail a poll with a recoverable code when a refusal is not recorded ([3ab1c92f7b](https://github.com/powerhouse-inc/powerhouse/commit/3ab1c92f7b))
- **reactor:** keep a polled marker refusal only when the marker was owed ([07cae595da](https://github.com/powerhouse-inc/powerhouse/commit/07cae595da))
- **reactor:** persist a purge refusal only from a MARKER_REFUSED dead letter ([ef2c3f4729](https://github.com/powerhouse-inc/powerhouse/commit/ef2c3f4729))
- **shared:** match a relational processor's own drive by id, not namespace ([78175ef110](https://github.com/powerhouse-inc/powerhouse/commit/78175ef110))

### 🔥 Performance

- **reactor-privacy:** dispatch the next purge without rescanning the backlog ([5de3703ebf](https://github.com/powerhouse-inc/powerhouse/commit/5de3703ebf))

### ⚠️  Breaking Changes

- **registry:** serve every replica from Postgres and S3, processing publishes in a worker  ([0d25d5fe35](https://github.com/powerhouse-inc/powerhouse/commit/0d25d5fe35))
  /packages and /pieces return pages ({items,total,limit,offset,hasMore}) instead of full arrays, and piece bundles move to /-/pieces/bundled/<name>/<version>.tgz.

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Opus 5.5

## 6.2.3-dev.34 (2026-09-30)

### 🩹 Fixes

- **codegen:** resolve a migrate dist-tag to a version every pinned package has ([bae414aae3](https://github.com/powerhouse-inc/powerhouse/commit/bae414aae3))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.33 (2026-09-30)

### 🚀 Features

- **reactor:** add catch-up operator tools and observability ([5722d7836](https://github.com/powerhouse-inc/powerhouse/commit/5722d7836))

### 🩹 Fixes

- **reactor:** claim a batch for each read model as it queues ([c09b1de2a](https://github.com/powerhouse-inc/powerhouse/commit/c09b1de2a))
- **reactor:** settle a probe on its own xid, not on an empty xip ([4e0f0dab9](https://github.com/powerhouse-inc/powerhouse/commit/4e0f0dab9))
- **reactor:** leave a stream to the next sweep while its live pass runs ([53112bad4](https://github.com/powerhouse-inc/powerhouse/commit/53112bad4))
- **reactor:** start a head registration at the sequence head ([e06581849](https://github.com/powerhouse-inc/powerhouse/commit/e06581849))

### ❤️ Thank You

- Benjamin Jordan
- Claude Opus 5.5

## 6.2.3-dev.32 (2026-09-29)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.31 (2026-09-29)

### 🚀 Features

- **ph-cli:** install the dependencies generate commands add ([04bfa515f](https://github.com/powerhouse-inc/powerhouse/commit/04bfa515f))
- ⚠️  **codegen:** minimal Activepieces-style piece scaffolds ([fc67bee2d](https://github.com/powerhouse-inc/powerhouse/commit/fc67bee2d))
- ⚠️  take a piece's version from its package, and validate ph connect build --json ([9100973ca](https://github.com/powerhouse-inc/powerhouse/commit/9100973ca))

### 🩹 Fixes

- **codegen:** scaffold every hook a piece needs, with field comments ([b63fe72cf](https://github.com/powerhouse-inc/powerhouse/commit/b63fe72cf))

### ⚠️  Breaking Changes

- **codegen:** minimal Activepieces-style piece scaffolds  ([fc67bee2d](https://github.com/powerhouse-inc/powerhouse/commit/fc67bee2d))
- take a piece's version from its package, and validate ph connect build --json  ([9100973ca](https://github.com/powerhouse-inc/powerhouse/commit/9100973ca))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.30 (2026-09-29)

### 🩹 Fixes

- **deps:** load cmd-ts's ESM build under bun, which fails to require chalk from its CJS build ([749528c71](https://github.com/powerhouse-inc/powerhouse/commit/749528c71))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.29 (2026-09-28)

### 🩹 Fixes

- **codegen:** build generated module specifiers with posix separators ([13cba40ab](https://github.com/powerhouse-inc/powerhouse/commit/13cba40ab))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.28 (2026-09-28)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.27 (2026-09-28)

### 🩹 Fixes

- **codegen:** load module files before generate all discovers editors, subgraphs and processors ([366c438cb](https://github.com/powerhouse-inc/powerhouse/commit/366c438cb))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.26 (2026-09-26)

### 🩹 Fixes

- **codegen:** load module files before generate all discovers editors, subgraphs and processors ([366c438cb](https://github.com/powerhouse-inc/powerhouse/commit/366c438cb))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.25 (2026-09-25)

### 🚀 Features

- **workflow:** show run data in a lazy-loaded tree with copyable references, and scope the connection picker to the drive ([1d286f4a6](https://github.com/powerhouse-inc/powerhouse/commit/1d286f4a6))
- **codegen:** scaffold projects on TypeScript 7 and migrate removed tsconfig options ([83647b867](https://github.com/powerhouse-inc/powerhouse/commit/83647b867))

### 🩹 Fixes

- **ci:** let the release skip the transpiler TypeScript 7 broke ([#36306](https://github.com/powerhouse-inc/powerhouse/issues/36306))

### ❤️ Thank You

- acaldas
- Guillermo Puente @gpuente

## 6.2.3-dev.24 (2026-09-25)

### 🚀 Features

- **reactor:** action signature integrity ([#3088](https://github.com/powerhouse-inc/powerhouse/pull/3088), [#2894](https://github.com/powerhouse-inc/powerhouse/issues/2894), [#7](https://github.com/powerhouse-inc/powerhouse/issues/7))
- type-safe piece authoring, upstream connection hooks, and a ph build that typechecks first ([#3082](https://github.com/powerhouse-inc/powerhouse/pull/3082))

### 🩹 Fixes

- **workflow:** build after powerhouse-vetra-packages so their tsc --build runs never overlap ([#3101](https://github.com/powerhouse-inc/powerhouse/pull/3101))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Fable 5.1

## 6.2.3-dev.23 (2026-09-24)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.22 (2026-09-23)

### 🩹 Fixes

- **ci:** slice the duration-watch baseline in jq, not through head ([73db497e0](https://github.com/powerhouse-inc/powerhouse/commit/73db497e0))

### 🔥 Performance

- **codegen:** generated reducers build each input schema once ([79a95f435](https://github.com/powerhouse-inc/powerhouse/commit/79a95f435))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Opus 5

## 6.2.3-dev.21 (2026-09-22)

### 🩹 Fixes

- **codegen:** scaffold a piece that can run somewhere other than here ([07d899b0f](https://github.com/powerhouse-inc/powerhouse/commit/07d899b0f))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.20 (2026-09-22)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.19 (2026-09-21)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.18 (2026-09-21)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.17 (2026-09-21)

### 🚀 Features

- **codegen:** generate a piece, and add actions and triggers to it ([#3052](https://github.com/powerhouse-inc/powerhouse/issues/3052))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.16 (2026-09-21)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.15 (2026-09-20)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.14 (2026-09-19)

### 🚀 Features

- **codegen:** a project that ships a piece gets the framework it compiles against ([5ababb70d](https://github.com/powerhouse-inc/powerhouse/commit/5ababb70d))
- **ph-cli:** build pieces on ph build ([3913b0796](https://github.com/powerhouse-inc/powerhouse/commit/3913b0796))
- **doc-harness:** serve rendered reports and transcripts from mastra studio ([fd64a4661](https://github.com/powerhouse-inc/powerhouse/commit/fd64a4661))
- **doc-harness:** workflows, steps, and the run/resume/inspect commands ([0e116d226](https://github.com/powerhouse-inc/powerhouse/commit/0e116d226))
- **doc-harness:** pilot task catalog with pinned recipe inputs ([74bc26129](https://github.com/powerhouse-inc/powerhouse/commit/74bc26129))
- **doc-harness:** workspace wiring and core schemas for the docs-validation harness ([5c591ac69](https://github.com/powerhouse-inc/powerhouse/commit/5c591ac69))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Fable 5.1

## 6.2.3-dev.13 (2026-09-18)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.12 (2026-09-17)

### 🚀 Features

- **switchboard:** own the workflow runtime, feed it through a read model, and take workflows out of reactor-api ([#3042](https://github.com/powerhouse-inc/powerhouse/issues/3042))
- **reactor-workflow:** the workflow engine, composed in reactor-api behind the workflows flag ([cb807bf5d](https://github.com/powerhouse-inc/powerhouse/commit/cb807bf5d))
- **workflow:** the Connect-loaded workflow package, and the workflows flag in reactor-api ([0953fc254](https://github.com/powerhouse-inc/powerhouse/commit/0953fc254))
- **pieces-framework:** vendor the Activepieces piece framework as a Powerhouse package ([3da5dbea8](https://github.com/powerhouse-inc/powerhouse/commit/3da5dbea8))

### 🩹 Fixes

- **codegen:** turn off pnpm's minimum release age in the init boilerplate ([64862cfa8](https://github.com/powerhouse-inc/powerhouse/commit/64862cfa8))

### ❤️ Thank You

- acaldas
- Frank

## 6.2.3-dev.11 (2026-09-17)

### 🚀 Features

- **reactor-browser,design-system:** keep the legacy useDocumentOperations and RevisionHistory shapes as deprecated aliases ([6de05e632](https://github.com/powerhouse-inc/powerhouse/commit/6de05e632))

### 🩹 Fixes

- **design-system,connect:** end the history walk on a failed page and show what loaded ([95f815b46](https://github.com/powerhouse-inc/powerhouse/commit/95f815b46))
- hold the timeline revision until the global history is loaded, default to the global scope, hide paging mid-load ([80c3b1289](https://github.com/powerhouse-inc/powerhouse/commit/80c3b1289))
- **reactor-browser:** page operations through nextCursor and invalidate alias keys ([ccb965869](https://github.com/powerhouse-inc/powerhouse/commit/ccb965869))

### 🔥 Performance

- **design-system,connect:** wait for the whole history before rendering the timeline, yield between pages, fetch 500 per page ([86435721c](https://github.com/powerhouse-inc/powerhouse/commit/86435721c))

### ❤️ Thank You

- Frank Pfeift

## 6.2.3-dev.10 (2026-09-16)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.9 (2026-09-15)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.8 (2026-09-15)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.7 (2026-09-14)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.6 (2026-09-14)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.3-dev.5 (2026-09-13)

### 🩹 Fixes

- **reactor-api:** warn at boot when auth is on but anonymous is still admitted ([84605330c](https://github.com/powerhouse-inc/powerhouse/commit/84605330c))

### ❤️ Thank You

- Benjamin Jordan
- Claude Opus 5

## 6.2.3-dev.4 (2026-09-12)

### 🩹 Fixes

- **reactor-api:** warn at boot when auth is on but anonymous is still admitted ([84605330c](https://github.com/powerhouse-inc/powerhouse/commit/84605330c))

### ❤️ Thank You

- Benjamin Jordan
- Claude Opus 5

## 6.2.3-dev.3 (2026-09-11)

### 🚀 Features

- **reactor-api:** add in-process stitching gateway adapter ([#1565](https://github.com/powerhouse-inc/powerhouse/issues/1565))

### 🩹 Fixes

- **claude:** bench-loop offers the after-record a fix produced instead of counting its FIXED citation as read ([c4b4690be](https://github.com/powerhouse-inc/powerhouse/commit/c4b4690be))

### ❤️ Thank You

- Benjamin Jordan
- Claude Fable 5.1
- froid1911

## 6.2.3-dev.2 (2026-09-10)

### 🩹 Fixes

- **ci:** roll out prod registry on production releases ([354085855](https://github.com/powerhouse-inc/powerhouse/commit/354085855))
- **switchboard-lb:** keep a webhook token out of the logs and traces ([5cfdb6e93](https://github.com/powerhouse-inc/powerhouse/commit/5cfdb6e93))

### ❤️ Thank You

- acaldas
- froid1911

## 6.2.3-dev.1 (2026-09-10)

### 🚀 Features

- **shared:** add install-spec parsing and update-target resolution ([#2357](https://github.com/powerhouse-inc/powerhouse/issues/2357))

### ❤️ Thank You

- froid1911

## 6.2.3-dev.0 (2026-09-10)

### 🚀 Features

- **switchboard-lb:** route the webhook and package-REST classes ([df18b32a7](https://github.com/powerhouse-inc/powerhouse/commit/df18b32a7))

### 🩹 Fixes

- **docker:** make the switchboard load harness buildable again ([cb65fac68](https://github.com/powerhouse-inc/powerhouse/commit/cb65fac68))

### ❤️ Thank You

- acaldas

## 6.2.2-dev.88 (2026-09-10)

### 🚀 Features

- add standalone stale-bot tool (ported sweep + headless driver) ([ed2846a6a](https://github.com/powerhouse-inc/powerhouse/commit/ed2846a6a))

### 🩹 Fixes

- use labels[] in stale-bot addLabel (label field 422s) ([f40b4e0ad](https://github.com/powerhouse-inc/powerhouse/commit/f40b4e0ad))

### ❤️ Thank You

- froid1911

## 6.2.2-dev.87 (2026-09-09)

### 🩹 Fixes

- **ci:** test package managers against pnpm latest ([#2990](https://github.com/powerhouse-inc/powerhouse/issues/2990))

### ❤️ Thank You

- froid1911

## 6.2.2-dev.86 (2026-09-09)

### 🩹 Fixes

- **codegen:** emit yarn resolutions mirroring the pnpm dependency overrides ([2bcadd4be](https://github.com/powerhouse-inc/powerhouse/commit/2bcadd4be))

### ❤️ Thank You

- froid1911

## 6.2.2-dev.85 (2026-09-09)

### 🚀 Features

- **reactor-api:** prefill GraphiQL explorer from explorerURLState ([f609aaaa0](https://github.com/powerhouse-inc/powerhouse/commit/f609aaaa0))

### 🩹 Fixes

- **codegen:** the generated project's install ignores the ambient minimumReleaseAge ([22f2a7a69](https://github.com/powerhouse-inc/powerhouse/commit/22f2a7a69))
- **ci:** move @jsr registry mapping to the root .npmrc ([56092b254](https://github.com/powerhouse-inc/powerhouse/commit/56092b254))
- **reactor-browser:** remove duplicate graphql dependency and clean lockfile ([472c42a1c](https://github.com/powerhouse-inc/powerhouse/commit/472c42a1c))
- **reactor-browser:** prefill Switchboard link with document-scoped query ([db58970d3](https://github.com/powerhouse-inc/powerhouse/commit/db58970d3))

### ❤️ Thank You

- froid1911

## 6.2.2-dev.84 (2026-09-09)

### 🚀 Features

- download drive folders as zip archives with round-trip import ([#134](https://github.com/powerhouse-inc/powerhouse/pull/134), [#2986](https://github.com/powerhouse-inc/powerhouse/pull/2986))
- **scripts:** add new-worktree.sh to create ready-to-test worktrees ([#2982](https://github.com/powerhouse-inc/powerhouse/pull/2982))

### 🩹 Fixes

- **academy:** pin cross-env instead of catalog: so the Docker build resolves ([705d68a09](https://github.com/powerhouse-inc/powerhouse/commit/705d68a09))

### ❤️ Thank You

- Benjamin Jordan
- Claude Opus 5
- Frank @froid1911

## 6.2.2-dev.83 (2026-09-08)

### 🩹 Fixes

- **release:** create the GitHub release after the push, not during changelog ([df3d2c88c](https://github.com/powerhouse-inc/powerhouse/commit/df3d2c88c))

### ❤️ Thank You

- acaldas

## 6.2.2-dev.82 (2026-09-08)

### 🩹 Fixes

- **release:** emit the pnpm 11+ scoped-registry publish flag ([1ddf2464b](https://github.com/powerhouse-inc/powerhouse/commit/1ddf2464b))
- **ci:** route the @jsr scope from the workspace root .npmrc ([#2968](https://github.com/powerhouse-inc/powerhouse/pull/2968))
- **ci:** resolve @jsr scope to npm.jsr.io in pnpm-workspace ([d5dd3a39e](https://github.com/powerhouse-inc/powerhouse/commit/d5dd3a39e))

### ❤️ Thank You

- acaldas
- Frank @froid1911

## 6.2.2-dev.81 (2026-09-05)

### 🚀 Features

- **reactor:** a FIXED task must cite a benchmark measured at the fix commit ([c091953ad](https://github.com/powerhouse-inc/powerhouse/commit/c091953ad))

### ❤️ Thank You

- Benjamin Jordan
- Claude Opus 5

## 6.2.2-dev.80 (2026-09-04)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.79 (2026-09-04)

### 🚀 Features

- **codegen:** sync optional aiTools export into the project index ([fda185991](https://github.com/powerhouse-inc/powerhouse/commit/fda185991))

### ❤️ Thank You

- froid1911

## 6.2.2-dev.78 (2026-09-04)

### 🚀 Features

- **bench:** bench:fix gate picks the next VERIFIED task when no id is given ([7c0560964](https://github.com/powerhouse-inc/powerhouse/commit/7c0560964))
- **bench:** bench-fixer agent and /bench-fix command close a verified finding ([9a2cbfdfe](https://github.com/powerhouse-inc/powerhouse/commit/9a2cbfdfe))

### 🩹 Fixes

- **connect:** stop serving stale builds after a deploy ([#2960](https://github.com/powerhouse-inc/powerhouse/pull/2960))

### ❤️ Thank You

- Benjamin Jordan
- Claude Fable 5.1
- Frank @froid1911

## 6.2.2-dev.77 (2026-09-03)

### 🚀 Features

- **connect:** AI chat assistant with settings, feature flag, and markdown ([#2956](https://github.com/powerhouse-inc/powerhouse/pull/2956))
- **reactor:** pure data layer for a bench records viewer ([d7abdde8e](https://github.com/powerhouse-inc/powerhouse/commit/d7abdde8e))

### ❤️ Thank You

- Benjamin Jordan
- Claude Fable 5.1
- Frank @froid1911

## 6.2.2-dev.76 (2026-09-03)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.75 (2026-09-03)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.74 (2026-09-02)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.73 (2026-09-02)

### 🚀 Features

- **reactor:** one script runs the benchmarks and records them ([89f958f97](https://github.com/powerhouse-inc/powerhouse/commit/89f958f97))
- three bench agents and the loop that runs them back to back ([af0e7467f](https://github.com/powerhouse-inc/powerhouse/commit/af0e7467f))
- **reactor:** add zod schemas for benchmark and task records ([9869572ba](https://github.com/powerhouse-inc/powerhouse/commit/9869572ba))

### 🩹 Fixes

- **ci:** emit an empty changed-files list without a trailing space ([366ad4d96](https://github.com/powerhouse-inc/powerhouse/commit/366ad4d96))

### ❤️ Thank You

- Benjamin Jordan
- Claude Opus 5

## 6.2.2-dev.72 (2026-09-02)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.71 (2026-09-01)

### 🚀 Features

- agent-managed Vetra with per-project ports ([#2946](https://github.com/powerhouse-inc/powerhouse/pull/2946))

### 🩹 Fixes

- **reactor-api:** hold @apollo/subgraph below 2.15 and use its array form ([ec6d19da0](https://github.com/powerhouse-inc/powerhouse/commit/ec6d19da0))

### ❤️ Thank You

- Benjamin Jordan
- Claude Opus 5
- Frank @froid1911

## 6.2.2-dev.70 (2026-09-01)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.69 (2026-08-31)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.68 (2026-08-31)

### 🩹 Fixes

- **codegen:** import ProcessorFactoryBuilder from reactor-browser in generated factory builders ([377cb6e6a](https://github.com/powerhouse-inc/powerhouse/commit/377cb6e6a))

### ❤️ Thank You

- acaldas

## 6.2.2-dev.67 (2026-08-31)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.66 (2026-08-30)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.65 (2026-08-29)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.64 (2026-08-28)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.63 (2026-08-27)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.62 (2026-08-27)

### 🩹 Fixes

- **shared:** move generateMock to a dedicated subpath so runtime bundles drop zocker/faker ([223e1682a](https://github.com/powerhouse-inc/powerhouse/commit/223e1682a))
- **ci:** build before typecheck in simulate-ci-workflow ([2ecd03e81](https://github.com/powerhouse-inc/powerhouse/commit/2ecd03e81))
- **codegen:** let a freshly generated project pass its own test script ([f1c8599d7](https://github.com/powerhouse-inc/powerhouse/commit/f1c8599d7))
- **windows:** spawn package managers through cross-spawn ([ff4140072](https://github.com/powerhouse-inc/powerhouse/commit/ff4140072))
- **windows:** make package scripts runnable under cmd.exe ([987022ed9](https://github.com/powerhouse-inc/powerhouse/commit/987022ed9))

### ❤️ Thank You

- acaldas
- Claude Opus 5 (1M context)
- Wouter Kampmann

## 6.2.2-dev.61 (2026-08-26)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.60 (2026-08-26)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.59 (2026-08-25)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.58 (2026-08-25)

### 🚀 Features

- **docker:** per-channel compose files on cr.vetra.io with fixed ports ([7d8f51b57](https://github.com/powerhouse-inc/powerhouse/commit/7d8f51b57))

### 🩹 Fixes

- **docker:** connect image HEALTHCHECK uses 127.0.0.1 ([4c80c5759](https://github.com/powerhouse-inc/powerhouse/commit/4c80c5759))
- **docker:** healthcheck 127.0.0.1 instead of localhost in compose files ([e15bb8c9d](https://github.com/powerhouse-inc/powerhouse/commit/e15bb8c9d))

### ❤️ Thank You

- froid1911

## 6.2.2-dev.57 (2026-08-24)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.56 (2026-08-23)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.55 (2026-08-22)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.54 (2026-08-21)

### 🚀 Features

- ⚠️  **reactor-api:** type the actions mutateDocument accepts ([1b9adbe2a](https://github.com/powerhouse-inc/powerhouse/commit/1b9adbe2a))

### ⚠️  Breaking Changes

- **reactor-api:** type the actions mutateDocument accepts  ([1b9adbe2a](https://github.com/powerhouse-inc/powerhouse/commit/1b9adbe2a))

### ❤️ Thank You

- Benjamin Jordan
- Claude Fable 5

## 6.2.2-dev.53 (2026-08-20)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.52 (2026-08-19)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.51 (2026-08-19)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.50 (2026-08-18)

### 🩹 Fixes

- **ci:** install chromium from the package that owns playwright ([653349ee0](https://github.com/powerhouse-inc/powerhouse/commit/653349ee0))
- **connect:** stage the CSP rewrite instead of sed -i ([ab5cd1d8f](https://github.com/powerhouse-inc/powerhouse/commit/ab5cd1d8f))

### ❤️ Thank You

- Benjamin Jordan
- Claude Opus 5 (1M context)

## 6.2.2-dev.49 (2026-08-17)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.48 (2026-08-15)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.47 (2026-08-14)

### 🩹 Fixes

- **connect:** sync CSP registry origin to runtime packageRegistryUrl ([418652419](https://github.com/powerhouse-inc/powerhouse/commit/418652419))

### ❤️ Thank You

- Frank Pfeift

## 6.2.2-dev.46 (2026-08-14)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.45 (2026-08-13)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.44 (2026-08-12)

### 🚀 Features

- **codegen:** derive upgrade migrations instead of generating a no-op stub ([f197a13cb](https://github.com/powerhouse-inc/powerhouse/commit/f197a13cb))
- **reactor-api,codegen:** register upgrade manifests on the switchboard ([85383aa0f](https://github.com/powerhouse-inc/powerhouse/commit/85383aa0f))
- **reactor-group:** ship the PHGroup document model as @powerhousedao/reactor-group ([d5a323016](https://github.com/powerhouse-inc/powerhouse/commit/d5a323016))

### 🩹 Fixes

- **shared:** harden the condition evaluator per review ([eea3fb475](https://github.com/powerhouse-inc/powerhouse/commit/eea3fb475))

### ❤️ Thank You

- Benjamin Jordan
- Claude Fable 5

## 6.2.2-dev.43 (2026-08-11)

### 🚀 Features

- **codegen:** version-aware document validators for versioned models ([50ca37a95](https://github.com/powerhouse-inc/powerhouse/commit/50ca37a95))

### 🩹 Fixes

- **shared,reactor,codegen:** one canonical document-model version normalization ([9dfb47326](https://github.com/powerhouse-inc/powerhouse/commit/9dfb47326))

### ❤️ Thank You

- Benjamin Jordan
- Claude Fable 5
- liberuum

## 6.2.2-dev.42 (2026-08-10)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.41 (2026-08-09)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.40 (2026-08-08)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.39 (2026-08-07)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.38 (2026-08-06)

### 🚀 Features

- added recipe e2e tests to the suite ([88cd1a55c](https://github.com/powerhouse-inc/powerhouse/commit/88cd1a55c))
- auth phase 4 ([28aa9ad6a](https://github.com/powerhouse-inc/powerhouse/commit/28aa9ad6a))

### 🩹 Fixes

- stage llm files from pre-commit hook ([0af2ab705](https://github.com/powerhouse-inc/powerhouse/commit/0af2ab705))
- **reactor:** point preflight:auth at a real store ([c1315a9f9](https://github.com/powerhouse-inc/powerhouse/commit/c1315a9f9))
- **reactor:** filter initialState and keep auth in a scoped subscription read ([77fee70b4](https://github.com/powerhouse-inc/powerhouse/commit/77fee70b4))
- **reactor:** degrade the poll query against a remote on the older schema ([0c3aefe65](https://github.com/powerhouse-inc/powerhouse/commit/0c3aefe65))
- **shared:** stop a state snapshot from installing or replacing a policy ([f947e562e](https://github.com/powerhouse-inc/powerhouse/commit/f947e562e))
- **shared:** make auth-administration retention a reachability rule ([3db42daac](https://github.com/powerhouse-inc/powerhouse/commit/3db42daac))

### ❤️ Thank You

- Benjamin Jordan
- Claude Fable 5

## 6.2.2-dev.37 (2026-08-05)

### 🩹 Fixes

- **codegen:** pin oxfmt version in runOxfmt ([c03c55d1b](https://github.com/powerhouse-inc/powerhouse/commit/c03c55d1b))

### ❤️ Thank You

- Claude Fable 5
- liberuum

## 6.2.2-dev.36 (2026-08-04)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.35 (2026-08-03)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.34 (2026-08-02)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.33 (2026-08-01)

### 🩹 Fixes

- **reactor:** fixing a few defects with document scope reshuffle specifics ([7546b9ff2](https://github.com/powerhouse-inc/powerhouse/commit/7546b9ff2))

### ❤️ Thank You

- Benjamin Jordan

## 6.2.2-dev.32 (2026-07-31)

### 🚀 Features

- **reactor:** feature flag guards and spec updates to make plan for guarded reshuffle edge cases ([20b0fd6be](https://github.com/powerhouse-inc/powerhouse/commit/20b0fd6be))

### 🩹 Fixes

- **reactor:** fix convergence in the case we deny an operation that has a skip ([21cbb3ecb](https://github.com/powerhouse-inc/powerhouse/commit/21cbb3ecb))
- auth-scope spec updates, assert ordered streams, and fix some busted default protocol versions ([97c5a37b5](https://github.com/powerhouse-inc/powerhouse/commit/97c5a37b5))

### ❤️ Thank You

- Benjamin Jordan

## 6.2.2-dev.31 (2026-07-31)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.30 (2026-07-31)

### 🩹 Fixes

- **codegen:** run a generated relational db processor's migrations ([455f802d6](https://github.com/powerhouse-inc/powerhouse/commit/455f802d6))
- **codegen:** generate processor filters that can match documents ([70c897127](https://github.com/powerhouse-inc/powerhouse/commit/70c897127))
- **codegen:** refresh cached ts-morph source files from disk ([#1](https://github.com/powerhouse-inc/powerhouse/issues/1), [#2889](https://github.com/powerhouse-inc/powerhouse/issues/2889))

### ❤️ Thank You

- acaldas

## 6.2.2-dev.29 (2026-07-31)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.28 (2026-07-30)

### 🚀 Features

- **reactor-browser:** add IReactorBrowserClient and a light GraphQL client ([#2893](https://github.com/powerhouse-inc/powerhouse/pull/2893))
- **reactor:** plugging in the first decision model ([27e9b2772](https://github.com/powerhouse-inc/powerhouse/commit/27e9b2772))

### ❤️ Thank You

- Benjamin Jordan
- Guillermo Puente Sandoval @gpuente

## 6.2.2-dev.27 (2026-07-30)

### 🩹 Fixes

- **connect:** pin @privy-io/react-auth to 3.35.0 ([909352ce3](https://github.com/powerhouse-inc/powerhouse/commit/909352ce3))

### ❤️ Thank You

- acaldas

## 6.2.2-dev.26 (2026-07-30)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.25 (2026-07-29)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.24 (2026-07-29)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.23 (2026-07-28)

### 🩹 Fixes

- **deps:** pin qr to 0.5.5 so RainbowKit can render the WalletConnect QR ([5343f9178](https://github.com/powerhouse-inc/powerhouse/commit/5343f9178))

### ❤️ Thank You

- acaldas

## 6.2.2-dev.22 (2026-07-28)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.21 (2026-07-27)

### 🩹 Fixes

- **codegen:** stop overwriting hand-written files and fix custom-scalar mocks ([#2889](https://github.com/powerhouse-inc/powerhouse/pull/2889))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 6.2.2-dev.20 (2026-07-27)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.19 (2026-07-27)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.18 (2026-07-27)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.17 (2026-07-26)

### 🚀 Features

- **attachments:** S3-compatible storage, direct transfers, and document-derived authorization ([#2884](https://github.com/powerhouse-inc/powerhouse/pull/2884))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 6.2.2-dev.16 (2026-07-25)

### 🩹 Fixes

- code review fixes ([318cbefa9](https://github.com/powerhouse-inc/powerhouse/commit/318cbefa9))
- version 0 is reserved and only 1 and on is available for setting ([193ac4c56](https://github.com/powerhouse-inc/powerhouse/commit/193ac4c56))
- resolve a contradiction in group membership ([39845a65c](https://github.com/powerhouse-inc/powerhouse/commit/39845a65c))
- grant evaluation needs to ignore features that do not exist yet ([0c1d06396](https://github.com/powerhouse-inc/powerhouse/commit/0c1d06396))

### ❤️ Thank You

- Benjamin Jordan

## 6.2.2-dev.15 (2026-07-24)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.14 (2026-07-23)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.13 (2026-07-23)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.12 (2026-07-23)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.11 (2026-07-22)

### 🚀 Features

- **connect:** dynamic packages can contribute to the PWA configuration ([da867e21d](https://github.com/powerhouse-inc/powerhouse/commit/da867e21d))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.2.2-dev.10 (2026-07-21)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.9 (2026-07-20)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.8 (2026-07-19)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.7 (2026-07-18)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.6 (2026-07-17)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.5 (2026-07-17)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.4 (2026-07-17)

### 🚀 Features

- **vetra-e2e:** full e2e spec for shared worker ([ed1b3fbd2](https://github.com/powerhouse-inc/powerhouse/commit/ed1b3fbd2))

### ❤️ Thank You

- Benjamin Jordan

## 6.2.2-dev.3 (2026-07-16)

### 🚀 Features

- **registry:** postgres-backed auth plugin with persistent accounts and package ownership ([0c1ffbeb4](https://github.com/powerhouse-inc/powerhouse/commit/0c1ffbeb4))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 6.2.2-dev.2 (2026-07-16)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.1 (2026-07-15)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.2-dev.0 (2026-07-14)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.1-dev.6 (2026-07-14)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.1-dev.5 (2026-07-13)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.1-dev.4 (2026-07-12)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.1-dev.3 (2026-07-11)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.1-dev.2 (2026-07-10)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.1-dev.1 (2026-07-09)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.1-dev.0 (2026-07-08)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.52 (2026-07-08)

### 🚀 Features

- **release:** support rc release channel in CLIs and docker pipeline ([da765dcb4](https://github.com/powerhouse-inc/powerhouse/commit/da765dcb4))
- **connect:** add PWA offline support with Workbox service worker ([d65bbd886](https://github.com/powerhouse-inc/powerhouse/commit/d65bbd886))

### 🩹 Fixes

- install ph-cli@rc for rc-tagged connect/switchboard image builds ([987d68eeb](https://github.com/powerhouse-inc/powerhouse/commit/987d68eeb))

### ❤️ Thank You

- Guillermo Puente @gpuente
- Yasiel Cabrera @YasielCabrera

## 6.2.0-rc.7 (2026-07-07)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-rc.6 (2026-07-03)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-rc.5 (2026-07-02)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-rc.4 (2026-07-01)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-rc.3 (2026-06-30)

### 🚀 Features

- **connect:** add PWA offline support with Workbox service worker ([d65bbd886](https://github.com/powerhouse-inc/powerhouse/commit/d65bbd886))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.2.0-rc.2 (2026-06-26)

### 🩹 Fixes

- install ph-cli@rc for rc-tagged connect/switchboard image builds ([987d68eeb](https://github.com/powerhouse-inc/powerhouse/commit/987d68eeb))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 6.2.0-rc.1 (2026-06-26)

### 🚀 Features

- **release:** support rc release channel in CLIs and docker pipeline ([da765dcb4](https://github.com/powerhouse-inc/powerhouse/commit/da765dcb4))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 6.2.0-rc.0 (2026-06-26)

### 🚀 Features

- **release:** support release/rc/x.x.x branches publishing under -rc.x npm tag ([51a030c04](https://github.com/powerhouse-inc/powerhouse/commit/51a030c04))

### ❤️ Thank You

## 6.2.0-dev.51 (2026-07-07)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.50 (2026-07-06)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.49 (2026-07-05)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.48 (2026-07-04)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.47 (2026-07-03)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.46 (2026-07-02)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.45 (2026-07-02)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.44 (2026-07-02)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.43 (2026-07-01)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.42 (2026-06-30)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.41 (2026-06-29)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.40 (2026-06-28)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.39 (2026-06-27)

### 🚀 Features

- **release:** support rc release channel in CLIs and docker pipeline ([36587b045](https://github.com/powerhouse-inc/powerhouse/commit/36587b045))
- sharedworker entry ([7ba8a90bb](https://github.com/powerhouse-inc/powerhouse/commit/7ba8a90bb))

### 🩹 Fixes

- changed-files action is broken ([63c52e44b](https://github.com/powerhouse-inc/powerhouse/commit/63c52e44b))
- install ph-cli@rc for rc-tagged connect/switchboard image builds ([461284463](https://github.com/powerhouse-inc/powerhouse/commit/461284463))

### ❤️ Thank You

- Benjamin Jordan
- Guillermo Puente @gpuente

## 6.2.0-dev.38 (2026-06-26)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.37 (2026-06-25)

### 🩹 Fixes

- **codegen:** oops, need to pick the correct field ([6b2777bb9](https://github.com/powerhouse-inc/powerhouse/commit/6b2777bb9))

### ❤️ Thank You

- Benjamin Jordan

## 6.2.0-dev.36 (2026-06-25)

### 🩹 Fixes

- **codegen:** we also need to emit urls differently ([e81a505af](https://github.com/powerhouse-inc/powerhouse/commit/e81a505af))
- **codegen:** fixing the migrate command, which can hit a race ([4eb012394](https://github.com/powerhouse-inc/powerhouse/commit/4eb012394))

### ❤️ Thank You

- Benjamin Jordan

## 6.2.0-dev.35 (2026-06-25)

### 🩹 Fixes

- codegen type fix ([184b2e1ba](https://github.com/powerhouse-inc/powerhouse/commit/184b2e1ba))

### ❤️ Thank You

- Benjamin Jordan

## 6.2.0-dev.34 (2026-06-25)

### 🩹 Fixes

- **codegen:** fix issue where codegen tests fail for datetime ([c8e5f69f4](https://github.com/powerhouse-inc/powerhouse/commit/c8e5f69f4))

### ❤️ Thank You

- Benjamin Jordan

## 6.2.0-dev.33 (2026-06-25)

### 🚀 Features

- reactor barrel export ([0cc8466ce](https://github.com/powerhouse-inc/powerhouse/commit/0cc8466ce))

### 🩹 Fixes

- package updates never made it in ([a543795e3](https://github.com/powerhouse-inc/powerhouse/commit/a543795e3))
- **codegen:** emitted factories now pass along version ([2af3bbe2f](https://github.com/powerhouse-inc/powerhouse/commit/2af3bbe2f))
- import paths are wrong ([fafcbe597](https://github.com/powerhouse-inc/powerhouse/commit/fafcbe597))
- test fixes ([7784d7e6b](https://github.com/powerhouse-inc/powerhouse/commit/7784d7e6b))
- **academy:** repair broken academy build and broken links ([b6de178fc](https://github.com/powerhouse-inc/powerhouse/commit/b6de178fc))

### ❤️ Thank You

- Benjamin Jordan
- CallmeT-ty @CallmeT-ty
- Claude Opus 4.8

## 6.2.0-dev.31 (2026-06-23)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.30 (2026-06-23)

### 🚀 Features

- **migrate:** strip eslint/prettier artifacts when migrating to oxc ([c9dcb6f36](https://github.com/powerhouse-inc/powerhouse/commit/c9dcb6f36))

### 🔥 Performance

- **codegen:** replace prettier with oxfmt for generation-time formatting ([a2faa630d](https://github.com/powerhouse-inc/powerhouse/commit/a2faa630d))
- **codegen:** migrate boilerplate lint+format to the oxc toolchain ([a9a9d1ba0](https://github.com/powerhouse-inc/powerhouse/commit/a9a9d1ba0))

### ❤️ Thank You

- acaldas

## 6.2.0-dev.29 (2026-06-23)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.28 (2026-06-22)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.27 (2026-06-22)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.26 (2026-06-21)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.25 (2026-06-20)

### 🚀 Features

- doc-capture skill for ph-lora( ([446d854b4](https://github.com/powerhouse-inc/powerhouse/commit/446d854b4))

### 🩹 Fixes

- academy agents ([4630e22d9](https://github.com/powerhouse-inc/powerhouse/commit/4630e22d9))

### ❤️ Thank You

- CallmeT-ty @CallmeT-ty

## 6.2.0-dev.24 (2026-06-19)

### 🩹 Fixes

- release unblocker & clean up ([56090fd53](https://github.com/powerhouse-inc/powerhouse/commit/56090fd53))

### ❤️ Thank You

- CallmeT-ty @CallmeT-ty

## 6.2.0-dev.23 (2026-06-18)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.21 (2026-06-17)

### 🚀 Features

- use shadcn type theming class names ([#2720](https://github.com/powerhouse-inc/powerhouse/pull/2720))

### 🩹 Fixes

- **codegen:** preserve existing modules when rebuilding aggregates ([5091fbabd](https://github.com/powerhouse-inc/powerhouse/commit/5091fbabd))
- **codegen:** read reducer method names from the operations interface AST ([9d9480608](https://github.com/powerhouse-inc/powerhouse/commit/9d9480608))

### 🔥 Performance

- **connect:** serve Connect + heavy deps from a prebuilt vendor in dev (opt-in) ([8c530ad4a](https://github.com/powerhouse-inc/powerhouse/commit/8c530ad4a))
- **codegen:** lighten ts-morph Project + restore previous-version source-file lookup ([7c826d202](https://github.com/powerhouse-inc/powerhouse/commit/7c826d202))

### ❤️ Thank You

- acaldas
- Ryan Wolhuter @ryanwolhuter

## 6.2.0-dev.20 (2026-06-17)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.19 (2026-06-16)

### 🩹 Fixes

- allow UPPER_SNAKE_CASE ([5cd154fb7](https://github.com/powerhouse-inc/powerhouse/commit/5cd154fb7))

### ❤️ Thank You

- Benjamin Jordan

## 6.2.0-dev.18 (2026-06-16)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.17 (2026-06-16)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.16 (2026-06-15)

### 🩹 Fixes

- **codegen:** resolve graphql-codegen plugins from this package ([3d9482993](https://github.com/powerhouse-inc/powerhouse/commit/3d9482993))

### ❤️ Thank You

- acaldas

## 6.2.0-dev.15 (2026-06-15)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.14 (2026-06-14)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.13 (2026-06-13)

### 🩹 Fixes

- very simple ttl cache on renown credentials inside the reactor-api, full fix is grpc s2s call and/or shared cache ([dbf3d698c](https://github.com/powerhouse-inc/powerhouse/commit/dbf3d698c))

### ❤️ Thank You

- Benjamin Jordan

## 6.2.0-dev.12 (2026-06-12)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.11 (2026-06-12)

### 🚀 Features

- **connect:** move theme toggle into settings nav ([7622718a7](https://github.com/powerhouse-inc/powerhouse/commit/7622718a7))

### 🩹 Fixes

- build fix because of vite incompatibility ([4dc94747e](https://github.com/powerhouse-inc/powerhouse/commit/4dc94747e))
- kysely types were getting embedded in type defs and not matching later on because typescript is a broken and terrible language ([b5947709f](https://github.com/powerhouse-inc/powerhouse/commit/b5947709f))
- **reactor, shared, codegen:** deep core issue where replays were not respecting version upgrades which broke load, caches, and snapshots ([f3cf03754](https://github.com/powerhouse-inc/powerhouse/commit/f3cf03754))

### ❤️ Thank You

- Benjamin Jordan
- CallmeT-ty @CallmeT-ty
- Claude Sonnet 4.6

## 6.2.0-dev.10 (2026-06-11)

### 🩹 Fixes

- **connect:** make PH_CONNECT_CONFIG_JSON overrides win over baked runtime-config defaults ([145a3d423](https://github.com/powerhouse-inc/powerhouse/commit/145a3d423))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 6.2.0-dev.9 (2026-06-11)

### 🩹 Fixes

- **connect:** stop nginx root-file regex from hijacking /assets at default base path ([f72fe2fe5](https://github.com/powerhouse-inc/powerhouse/commit/f72fe2fe5))
- **switchboard:** stop tracing background DB polls + align @sentry versions ([c5b307333](https://github.com/powerhouse-inc/powerhouse/commit/c5b307333))

### ❤️ Thank You

- Frank Pfeift
- Guillermo Puente @gpuente

## 6.2.0-dev.8 (2026-06-11)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.7 (2026-06-11)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.6 (2026-06-10)

### 🚀 Features

- **connect:** runtime-dynamic deploy base for Connect builds ([2f4c6441f](https://github.com/powerhouse-inc/powerhouse/commit/2f4c6441f))

### ❤️ Thank You

- acaldas

## 6.2.0-dev.5 (2026-06-10)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.4 (2026-06-09)

### 🚀 Features

- added a readiness probe to switchboard to fix tests and for best practices ([b8966f5a2](https://github.com/powerhouse-inc/powerhouse/commit/b8966f5a2))
- added a new audit pass that creates documents and then queries them ([cde281f1e](https://github.com/powerhouse-inc/powerhouse/commit/cde281f1e))
- more steps -- typecheck fixes and a new load function that loads it into switchboard ([0cf7649b1](https://github.com/powerhouse-inc/powerhouse/commit/0cf7649b1))
- setting up registry audit tool ([9aa531d0b](https://github.com/powerhouse-inc/powerhouse/commit/9aa531d0b))

### 🩹 Fixes

- needs to hit verdaccio ([f75a67aea](https://github.com/powerhouse-inc/powerhouse/commit/f75a67aea))

### ❤️ Thank You

- Benjamin Jordan

## 6.2.0-dev.3 (2026-06-08)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.2 (2026-06-07)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.1 (2026-06-06)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.2.0-dev.0 (2026-06-05)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.1.0-dev.21 (2026-06-05)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.1.0-dev.20 (2026-06-05)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.1.0-dev.19 (2026-06-04)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.1.0-dev.18 (2026-06-04)

### 🚀 Features

- **reactor-attachment:** added attachment client and refactored types so they do not pollute shared ([415dd9875](https://github.com/powerhouse-inc/powerhouse/commit/415dd9875))

### ❤️ Thank You

- Benjamin Jordan

## 6.1.0-dev.17 (2026-06-03)

### 🩹 Fixes

- **connect:** preserve deep link until remote drives load ([e1ac2ef02](https://github.com/powerhouse-inc/powerhouse/commit/e1ac2ef02))

### ❤️ Thank You

- acaldas

## 6.1.0-dev.16 (2026-06-03)

### 🚀 Features

- **connect:** migrate runtime configuration to powerhouse.config.json ([#2624](https://github.com/powerhouse-inc/powerhouse/pull/2624))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 6.1.0-dev.15 (2026-06-02)

### 🚀 Features

- **renown:** add EIP-712 credential signing and signature verification ([069417a20](https://github.com/powerhouse-inc/powerhouse/commit/069417a20))

### ❤️ Thank You

- acaldas

## 6.1.0-dev.14 (2026-06-02)

### 🚀 Features

- add dark mode classes ([#2629](https://github.com/powerhouse-inc/powerhouse/pull/2629))

### 🩹 Fixes

- looks like a bad import ([82988fd2a](https://github.com/powerhouse-inc/powerhouse/commit/82988fd2a))

### ❤️ Thank You

- Benjamin Jordan
- CallmeT-ty @CallmeT-ty
- Claude Sonnet 4.6
- Ryan Wolhuter @ryanwolhuter

## 6.1.0-dev.13 (2026-06-01)

### 🩹 Fixes

- **document-model:** seed document-scope operations on create ([5fe967b8b](https://github.com/powerhouse-inc/powerhouse/commit/5fe967b8b))

### ❤️ Thank You

- acaldas

## 6.1.0-dev.12 (2026-06-01)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.1.0-dev.11 (2026-05-31)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.1.0-dev.10 (2026-05-30)

### 🩹 Fixes

- re-adding emitted linter ignore -- ew ([cd37736cb](https://github.com/powerhouse-inc/powerhouse/commit/cd37736cb))
- fix issue from refactor ([d6c728c95](https://github.com/powerhouse-inc/powerhouse/commit/d6c728c95))
- **ci:** bump playwright to 1.60.0 to fix install hang on node 24.16+ ([#2669](https://github.com/powerhouse-inc/powerhouse/pull/2669))
- added a failing test for the set_name issue, which exposed the document-drive tests weren't running at all ([8221e66b9](https://github.com/powerhouse-inc/powerhouse/commit/8221e66b9))

### ❤️ Thank You

- Benjamin Jordan
- Guillermo Puente Sandoval @gpuente

## 6.1.0-dev.9 (2026-05-29)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.1.0-dev.8 (2026-05-28)

### 🚀 Features

- **ph-cli:** support `--clone` with --npm; reject yarn/bun; throw on errors ([7aebc80f3](https://github.com/powerhouse-inc/powerhouse/commit/7aebc80f3))

### ❤️ Thank You

- acaldas

## 6.1.0-dev.7 (2026-05-28)

### 🚀 Features

- **ph-cli:** add `ph init --template <path>` fast path ([ea9c646c9](https://github.com/powerhouse-inc/powerhouse/commit/ea9c646c9))

### 🩹 Fixes

- **codegen:** dedup react/date-fns/vite/rolldown in generated projects ([dc94b0934](https://github.com/powerhouse-inc/powerhouse/commit/dc94b0934))

### ❤️ Thank You

- acaldas

## 6.1.0-dev.6 (2026-05-28)

### 🚀 Features

- mount OpenPanel with consent gating and user identification ([aa7c77b07](https://github.com/powerhouse-inc/powerhouse/commit/aa7c77b07))
- feat(openpanel): add event mappings, validation, and naming helpers ([556688064](https://github.com/powerhouse-inc/powerhouse/commit/556688064))
- **connect:** add OpenPanel Analytics configuration ([b39d072b2](https://github.com/powerhouse-inc/powerhouse/commit/b39d072b2))

### 🩹 Fixes

- **connect:** resolve @powerhousedao/connect/\* aliases in vitest ([f7de787c6](https://github.com/powerhouse-inc/powerhouse/commit/f7de787c6))
- pnpm-lock file ([d5019827c](https://github.com/powerhouse-inc/powerhouse/commit/d5019827c))

### ❤️ Thank You

- Benjamin Jordan
- Claude Opus 4.7

## 6.1.0-dev.5 (2026-05-27)

### 🚀 Features

- **reactor:** benchmark for workers ([8ff51da2f](https://github.com/powerhouse-inc/powerhouse/commit/8ff51da2f))
- **reactor:** multi-worker integration test -- eep ([b8b9566cf](https://github.com/powerhouse-inc/powerhouse/commit/b8b9566cf))
- **reactor:** added workerhandle, parent-side ipc wrapper ([b1955e3a6](https://github.com/powerhouse-inc/powerhouse/commit/b1955e3a6))
- **reactor:** worker protocol ([c1bb0bd30](https://github.com/powerhouse-inc/powerhouse/commit/c1bb0bd30))

### 🩹 Fixes

- ci needs to run integration tests serially, not in parallel ([d97b73622](https://github.com/powerhouse-inc/powerhouse/commit/d97b73622))
- do not double run hub-spoke and make sure postgres is running in integration tests ([6a26a7377](https://github.com/powerhouse-inc/powerhouse/commit/6a26a7377))
- swap never bundle for reactor-api so that subgraphs are properly detected ([7ee0fdb5b](https://github.com/powerhouse-inc/powerhouse/commit/7ee0fdb5b))
- **reactor:** fix linting issues ([7e0a4af8d](https://github.com/powerhouse-inc/powerhouse/commit/7e0a4af8d))
- add hub-spoke test in test:integration ([5ab8c0b36](https://github.com/powerhouse-inc/powerhouse/commit/5ab8c0b36))
- **reactor:** a number of linter and import errors needed fixed due to node imports ([060babc30](https://github.com/powerhouse-inc/powerhouse/commit/060babc30))
- **reactor:** grr path resolution fixes, tailwind fixes, linter fixes ([0eb6ad89f](https://github.com/powerhouse-inc/powerhouse/commit/0eb6ad89f))

### ❤️ Thank You

- Benjamin Jordan

## 6.1.0-dev.4 (2026-05-26)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.1.0-dev.3 (2026-05-25)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.1.0-dev.2 (2026-05-24)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.1.0-dev.1 (2026-05-23)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.1.0-dev.0 (2026-05-22)

### 🩹 Fixes

- **shared,ph-cli:** made rolldown an optional peer dependency ([13db8e511](https://github.com/powerhouse-inc/powerhouse/commit/13db8e511))
- **codegen:** fix drive editor typo on codegen boilerplate ([5548db528](https://github.com/powerhouse-inc/powerhouse/commit/5548db528))
- **reactor-api:** moved fastify and mercurius to be optional peer dependencies ([f02aeec8c](https://github.com/powerhouse-inc/powerhouse/commit/f02aeec8c))
- **ph-cli,ph-cmd,shared:** make sentry/core an optional peer dependency of shared ([fc8446e18](https://github.com/powerhouse-inc/powerhouse/commit/fc8446e18))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.258 (2026-05-22)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.257 (2026-05-21)

### 🚀 Features

- **vetra:** moved schema projection to ph-rupert-cli ([49f627e7b](https://github.com/powerhouse-inc/powerhouse/commit/49f627e7b))
- **vetra,ph-cli:** add @powerhousedao/vetra/codegen subexport for agent-driven codegen ([9689be87e](https://github.com/powerhouse-inc/powerhouse/commit/9689be87e))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.256 (2026-05-21)

### 🚀 Features

- **reactor-browser:** add useEditorFileDrop hook and DropZone opt-out ([8c6ebf73a](https://github.com/powerhouse-inc/powerhouse/commit/8c6ebf73a))

### 🩹 Fixes

- add @tokens to logger calls across packages ([b70070ae2](https://github.com/powerhouse-inc/powerhouse/commit/b70070ae2))
- **reactor-api:** pass args to logger.error calls in reactor subgraph ([b34dcf7dc](https://github.com/powerhouse-inc/powerhouse/commit/b34dcf7dc))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.255 (2026-05-20)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.254 (2026-05-19)

### 🚀 Features

- **reactor-api:** main integration tests now run on both reactor-drive and document-drive, includes reshuffle fix ([4f370a63f](https://github.com/powerhouse-inc/powerhouse/commit/4f370a63f))
- add dark mode script ([#2619](https://github.com/powerhouse-inc/powerhouse/pull/2619))
- single-document contention integration tests are switchable between document-drive and reactor-drive ([68b59b492](https://github.com/powerhouse-inc/powerhouse/commit/68b59b492))
- **reactor-drive:** initial commit ([d6b7c4f8c](https://github.com/powerhouse-inc/powerhouse/commit/d6b7c4f8c))

### 🩹 Fixes

- wiring up reactor-drive dependency ([8c22b1658](https://github.com/powerhouse-inc/powerhouse/commit/8c22b1658))

### ❤️ Thank You

- Benjamin Jordan
- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.253 (2026-05-18)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.252 (2026-05-17)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.251 (2026-05-16)

### 🩹 Fixes

- **codegen:** guard FolderTree template against undefined selected drive ([026a74ad9](https://github.com/powerhouse-inc/powerhouse/commit/026a74ad9))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.250 (2026-05-15)

### 🚀 Features

- **codegen:** prune stale manifest entries on generate all ([1cb8b6c3d](https://github.com/powerhouse-inc/powerhouse/commit/1cb8b6c3d))

### 🩹 Fixes

- **codegen:** prettier formatting on processor scaffold guard ([368a5463c](https://github.com/powerhouse-inc/powerhouse/commit/368a5463c))
- **codegen:** warn when skipping a processor scaffold due to legacy layout ([df2875241](https://github.com/powerhouse-inc/powerhouse/commit/df2875241))
- **codegen:** skip processor scaffold when dir uses legacy index.ts layout ([293b60e52](https://github.com/powerhouse-inc/powerhouse/commit/293b60e52))
- **codegen:** render document-types list in editor module docstring ([2012c6df1](https://github.com/powerhouse-inc/powerhouse/commit/2012c6df1))
- **codegen:** skip drive-app scaffold when editor.tsx is customized ([9bac87284](https://github.com/powerhouse-inc/powerhouse/commit/9bac87284))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.249 (2026-05-15)

### 🚀 Features

- added release script ([20454f119](https://github.com/powerhouse-inc/powerhouse/commit/20454f119))
- add tailwind eslint plugin ([#2612](https://github.com/powerhouse-inc/powerhouse/pull/2612))

### 🩹 Fixes

- **codegen:** stop reordering document-model keys and fix generateMock import ([cd86c9b51](https://github.com/powerhouse-inc/powerhouse/commit/cd86c9b51))
- **codegen:** install dependencies during migrate before regeneration ([ff107e29f](https://github.com/powerhouse-inc/powerhouse/commit/ff107e29f))

### ❤️ Thank You

- acaldas
- Guillermo Puente @gpuente
- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.248 (2026-05-14)

### 🚀 Features

- **shared:** replace jszip with fflate for tree-shakeable zip handling ([9a417aa98](https://github.com/powerhouse-inc/powerhouse/commit/9a417aa98))
- **codegen,ph-cli:** sync feature peer deps on generate-processor / generate-subgraph ([b3a571d14](https://github.com/powerhouse-inc/powerhouse/commit/b3a571d14))
- **codegen,ph-cli:** ensure correct codegen version before migrate ([da1d40c1a](https://github.com/powerhouse-inc/powerhouse/commit/da1d40c1a))

### 🩹 Fixes

- declare graphql/graphql-tag as peerDependencies to prevent dup instances ([4fec9d5b6](https://github.com/powerhouse-inc/powerhouse/commit/4fec9d5b6))
- **codegen:** detect analytics processors during migrate ([438ce9259](https://github.com/powerhouse-inc/powerhouse/commit/438ce9259))
- **codegen:** trim leading newlines from AI config templates ([252421976](https://github.com/powerhouse-inc/powerhouse/commit/252421976))
- **codegen:** format editor module.ts with prettier on generation ([f66bac8ba](https://github.com/powerhouse-inc/powerhouse/commit/f66bac8ba))
- **codegen:** preserve workspace:/catalog: version refs during migrate ([81657f46d](https://github.com/powerhouse-inc/powerhouse/commit/81657f46d))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.247 (2026-05-14)

### 🚀 Features

- **pglite-fs:** adding crash tests, also adding permutations of reactor tests with new backend ([4747ba737](https://github.com/powerhouse-inc/powerhouse/commit/4747ba737))
- **pglite-fs:** implemented a fs-backed pglite backend with in-memory WAL ([736ae675b](https://github.com/powerhouse-inc/powerhouse/commit/736ae675b))
- **ph-lora:** release-notes skill + v6.0.0 release notes ([22aa1e682](https://github.com/powerhouse-inc/powerhouse/commit/22aa1e682))
- **ph-lora:** doc-status and doc-clarity command ([1087fadb9](https://github.com/powerhouse-inc/powerhouse/commit/1087fadb9))
- **ph-lora:** doc-fix command ([87c6ab98d](https://github.com/powerhouse-inc/powerhouse/commit/87c6ab98d))
- **ph-lora:** tier 2 CI, mapping validator, file-level sourceFiles, authorization gap report ([76ce10b41](https://github.com/powerhouse-inc/powerhouse/commit/76ce10b41))
- **ph-lora:** tier 1 doc checker, mapping, gap report for react hooks ([47c6fc620](https://github.com/powerhouse-inc/powerhouse/commit/47c6fc620))

### ❤️ Thank You

- Benjamin Jordan
- CallmeT-ty @CallmeT-ty
- Claude Sonnet 4.6

## 6.0.0-dev.246 (2026-05-13)

### 🚀 Features

- improve document toolbar ([#2602](https://github.com/powerhouse-inc/powerhouse/pull/2602))

### 🩹 Fixes

- mark json files with correct permissions so nginx can serve them ([c2008bb1c](https://github.com/powerhouse-inc/powerhouse/commit/c2008bb1c))
- update import paths in generated tests ([#2603](https://github.com/powerhouse-inc/powerhouse/pull/2603))

### ❤️ Thank You

- Benjamin Jordan
- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.245 (2026-05-13)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.244 (2026-05-13)

### 🩹 Fixes

- **codegen:** workspace template syntax ([9e9c489fd](https://github.com/powerhouse-inc/powerhouse/commit/9e9c489fd))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.243 (2026-05-12)

### 🩹 Fixes

- **codegen:** add @datadog/pprof to allowed builds ([c7929c192](https://github.com/powerhouse-inc/powerhouse/commit/c7929c192))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.242 (2026-05-12)

### 🩹 Fixes

- **release:** pass explicit from-ref to releaseChangelog ([5af1ce209](https://github.com/powerhouse-inc/powerhouse/commit/5af1ce209))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.241 (2026-05-12)

### 🚀 Features

- **connect:** surface missing-model failures and move registry URL to ph-packages.json ([bcb8bbdb0](https://github.com/powerhouse-inc/powerhouse/commit/bcb8bbdb0))

### 🩹 Fixes

- **release:** pass explicit from-ref to releaseChangelog ([5af1ce209](https://github.com/powerhouse-inc/powerhouse/commit/5af1ce209))
- **switchboard:** move @pyroscope/nodejs to dependencies ([c71e0b3de](https://github.com/powerhouse-inc/powerhouse/commit/c71e0b3de))
- **sentry:** inject debug-ids before publish + drop dead dirs ([444c677a2](https://github.com/powerhouse-inc/powerhouse/commit/444c677a2))
- switching postgres versions ([353951582](https://github.com/powerhouse-inc/powerhouse/commit/353951582))

### ❤️ Thank You

- acaldas
- Benjamin Jordan

## 6.0.0-dev.240 (2026-05-11)

### 🩹 Fixes

- **reactor-api:** exclude hub/spoke test by default, added specific job to test it ([8e8474929](https://github.com/powerhouse-inc/powerhouse/commit/8e8474929))
- **release:** pass the just-published tag from release -> publish-ph-binaries ([dd19a9b20](https://github.com/powerhouse-inc/powerhouse/commit/dd19a9b20))

### ❤️ Thank You

- acaldas
- Benjamin Jordan

## 6.0.0-dev.239 (2026-05-11)

### 🚀 Features

- **ph-cmd:** added scripts to install dev and staging ph-cmd binary ([492555423](https://github.com/powerhouse-inc/powerhouse/commit/492555423))
- **switchboard:** bridge OpenTelemetry spans to Sentry ([c1f2fc28b](https://github.com/powerhouse-inc/powerhouse/commit/c1f2fc28b))
- **ph-cli,ph-cmd,shared:** use lightweight sentry sdk ([248c6b2f6](https://github.com/powerhouse-inc/powerhouse/commit/248c6b2f6))

### 🩹 Fixes

- update dockerfiles for pnpm 11 bin path ([d33db03ce](https://github.com/powerhouse-inc/powerhouse/commit/d33db03ce))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.238 (2026-05-11)

### 🚀 Features

- **switchboard:** bridge OpenTelemetry spans to Sentry ([c1f2fc28b](https://github.com/powerhouse-inc/powerhouse/commit/c1f2fc28b))
- **ph-cli,ph-cmd,shared:** use lightweight sentry sdk ([248c6b2f6](https://github.com/powerhouse-inc/powerhouse/commit/248c6b2f6))

### 🩹 Fixes

- update dockerfiles for pnpm 11 bin path ([d33db03ce](https://github.com/powerhouse-inc/powerhouse/commit/d33db03ce))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.237 (2026-05-10)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.236 (2026-05-09)

### 🚀 Features

- add download button ([#2586](https://github.com/powerhouse-inc/powerhouse/pull/2586))
- new test-sync-queue cli app that detects sync drift for large drives ([771352e08](https://github.com/powerhouse-inc/powerhouse/commit/771352e08))
- new test-sync-queue cli app that detects sync drift for large drives ([ddcd53f1e](https://github.com/powerhouse-inc/powerhouse/commit/ddcd53f1e))

### ❤️ Thank You

- Benjamin Jordan
- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.235 (2026-05-08)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.234 (2026-05-08)

### 🩹 Fixes

- **ci:** pnpm 11 reads PNPM*CONFIG*_ not NPM*CONFIG*_ ([b6c05fb23](https://github.com/powerhouse-inc/powerhouse/commit/b6c05fb23))
- **ci, docker:** pnpm 11 uses pnpm-workspace.yaml for allowBuilds; env var for min-release-age ([37c04c28a](https://github.com/powerhouse-inc/powerhouse/commit/37c04c28a))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.233 (2026-05-08)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.232 (2026-05-07)

### 🩹 Fixes

- opt out of pnpm 11 minimum-release-age; fix docker/boilerplate strict-dep-builds ([75d31f3c6](https://github.com/powerhouse-inc/powerhouse/commit/75d31f3c6))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.231 (2026-05-07)

### 🩹 Fixes

- add pnpm workspace to boilerplate ([1b3a6e78c](https://github.com/powerhouse-inc/powerhouse/commit/1b3a6e78c))
- **ci:** pnpm v11 docker init + global bin path ([9d93dc20a](https://github.com/powerhouse-inc/powerhouse/commit/9d93dc20a))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.230 (2026-05-07)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.229 (2026-05-07)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.228 (2026-05-07)

### 🚀 Features

- **connect,reactor-api:** set git hash at build time and display with url ([99b5233c7](https://github.com/powerhouse-inc/powerhouse/commit/99b5233c7))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.227 (2026-05-07)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.226 (2026-05-06)

### 🚀 Features

- various mixed load scenarios for the lb ([6ef3a76bf](https://github.com/powerhouse-inc/powerhouse/commit/6ef3a76bf))

### 🩹 Fixes

- bump document-engineering to 1.40.3 and align zod pin ([d50e7e42c](https://github.com/powerhouse-inc/powerhouse/commit/d50e7e42c))

### ❤️ Thank You

- Benjamin Jordan
- Guillermo Puente @gpuente

## 6.0.0-dev.225 (2026-05-06)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.224 (2026-05-06)

### 🚀 Features

- **ph-cli:** run migrate with target codegen version ([14bed84ed](https://github.com/powerhouse-inc/powerhouse/commit/14bed84ed))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.223 (2026-05-06)

### 🚀 Features

- add json viewer for operations tooltip ([#2569](https://github.com/powerhouse-inc/powerhouse/pull/2569))

### 🩹 Fixes

- **release:** drop concurrency from publish-docker-images.yml ([#2572](https://github.com/powerhouse-inc/powerhouse/issues/2572))

### ❤️ Thank You

- Frank
- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.222 (2026-05-06)

### 🩹 Fixes

- **release:** retry git push with rebase + add workflow concurrency ([#2572](https://github.com/powerhouse-inc/powerhouse/pull/2572))
- **codegen:** safer test name check ([58132df1b](https://github.com/powerhouse-inc/powerhouse/commit/58132df1b))
- **codegen,connect,shared:** exclude main.tsx from types and removed vite dependency ([fc9e541d6](https://github.com/powerhouse-inc/powerhouse/commit/fc9e541d6))
- **codegen:** fix types export paths and documentModels type safety ([92c08ecad](https://github.com/powerhouse-inc/powerhouse/commit/92c08ecad))
- **codegen:** fix drive editor metadata check ([48f3de5a5](https://github.com/powerhouse-inc/powerhouse/commit/48f3de5a5))
- **codegen:** dedupe test cases ([ac110c571](https://github.com/powerhouse-inc/powerhouse/commit/ac110c571))

### ❤️ Thank You

- acaldas
- Frank @froid1911

## 6.0.0-dev.220 (2026-05-06)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.219 (2026-05-06)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.218 (2026-05-06)

### 🚀 Features

- **registry:** renown JWT auth in front of verdaccio ([e5bbf93f1](https://github.com/powerhouse-inc/powerhouse/commit/e5bbf93f1))

### ❤️ Thank You

- Frank

## 6.0.0-dev.217 (2026-05-06)

### 🚀 Features

- **switchboard-lb:** rewrite to use simpler drive-id header ([a442207d1](https://github.com/powerhouse-inc/powerhouse/commit/a442207d1))
- **codegen:** document playbook for reaching 100% reducer coverage ([d2421f461](https://github.com/powerhouse-inc/powerhouse/commit/d2421f461))
- add editor drag-and-drop guidance to AGENTS.md template ([f9dc73d71](https://github.com/powerhouse-inc/powerhouse/commit/f9dc73d71))
- **codegen:** scaffold vitest coverage with reducer threshold ([94f62106c](https://github.com/powerhouse-inc/powerhouse/commit/94f62106c))

### 🩹 Fixes

- **codegen:** correct hook import paths and inline shadcn editor guide ([20d06c5c3](https://github.com/powerhouse-inc/powerhouse/commit/20d06c5c3))

### ❤️ Thank You

- Benjamin Jordan
- Guillermo Puente @gpuente

## 6.0.0-dev.216 (2026-05-05)

### 🚀 Features

- **codegen:** use satisfies DocumentModelModule instead of type cast ([348663a7a](https://github.com/powerhouse-inc/powerhouse/commit/348663a7a))

### 🩹 Fixes

- **codegen,ph-cli,shared:** build package types with tsc ([a1a47e932](https://github.com/powerhouse-inc/powerhouse/commit/a1a47e932))
- **codegen,ph-cli,shared:** build package types with tsc ([f3658dddc](https://github.com/powerhouse-inc/powerhouse/commit/f3658dddc))

### ❤️ Thank You

- acaldas
- Copilot

## 6.0.0-dev.215 (2026-05-05)

### 🚀 Features

- make document cache usable with graphql client ([#2557](https://github.com/powerhouse-inc/powerhouse/pull/2557))

### 🩹 Fixes

- **ci:** pick docker tag matching branch channel ([1f6c5ba7c](https://github.com/powerhouse-inc/powerhouse/commit/1f6c5ba7c))

### ❤️ Thank You

- Frank
- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.214 (2026-05-05)

### 🚀 Features

- **switchboard:** adding pglite migration flag ([952075b11](https://github.com/powerhouse-inc/powerhouse/commit/952075b11))

### ❤️ Thank You

- Benjamin Jordan

## 6.0.0-dev.213 (2026-05-04)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.212 (2026-05-03)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.211 (2026-05-02)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.210 (2026-05-01)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.209 (2026-04-30)

### 🚀 Features

- **reactor-api:** added system subgraph which returns version and hash information ([248fc1e92](https://github.com/powerhouse-inc/powerhouse/commit/248fc1e92))
- initial switchboard endpoints and implementation ([01b20cede](https://github.com/powerhouse-inc/powerhouse/commit/01b20cede))

### 🩹 Fixes

- so much linting that it kills my computer ([d6b6ff143](https://github.com/powerhouse-inc/powerhouse/commit/d6b6ff143))

### ❤️ Thank You

- Benjamin Jordan

## 6.0.0-dev.208 (2026-04-29)

### 🚀 Features

- first swing at a load test ([f7e0f4456](https://github.com/powerhouse-inc/powerhouse/commit/f7e0f4456))
- added observability profile ([957af0925](https://github.com/powerhouse-inc/powerhouse/commit/957af0925))
- metrics integration ([1ce0b5fdf](https://github.com/powerhouse-inc/powerhouse/commit/1ce0b5fdf))
- switchboard-lb M3 ([cc49638e0](https://github.com/powerhouse-inc/powerhouse/commit/cc49638e0))
- **reactor-api:** added attachment service creation to reactor-api ([f96e9806b](https://github.com/powerhouse-inc/powerhouse/commit/f96e9806b))
- **reactor-attachments:** initial storage implementation ([b82e0fc8c](https://github.com/powerhouse-inc/powerhouse/commit/b82e0fc8c))
- **reactor-attachments:** initial setup of package ([ac5bac96a](https://github.com/powerhouse-inc/powerhouse/commit/ac5bac96a))

### 🩹 Fixes

- **codegen:** migrate packageJson exports and dependencies ([965780cc1](https://github.com/powerhouse-inc/powerhouse/commit/965780cc1))
- **reactor-attachments:** fix the tsdown config ([8485b54be](https://github.com/powerhouse-inc/powerhouse/commit/8485b54be))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Copilot

## 6.0.0-dev.207 (2026-04-29)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.206 (2026-04-28)

### 🚀 Features

- add support for custom registry URL in config update during installation ([b5acf164b](https://github.com/powerhouse-inc/powerhouse/commit/b5acf164b))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 6.0.0-dev.205 (2026-04-28)

### 🩹 Fixes

- **codegen:** restore pglite deps in project boilerplate ([9d102c61c](https://github.com/powerhouse-inc/powerhouse/commit/9d102c61c))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 6.0.0-dev.204 (2026-04-28)

### 🩹 Fixes

- **codegen:** pin graphql to 16.12.0 in project boilerplate ([ba3b15a9b](https://github.com/powerhouse-inc/powerhouse/commit/ba3b15a9b))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 6.0.0-dev.203 (2026-04-28)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.202 (2026-04-28)

### 🩹 Fixes

- **codegen:** use .raw on vitestConfigTemplate ([dbea9094a](https://github.com/powerhouse-inc/powerhouse/commit/dbea9094a))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.201 (2026-04-28)

### 🩹 Fixes

- **codegen:** fix types exports on package ([50b2b2383](https://github.com/powerhouse-inc/powerhouse/commit/50b2b2383))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.200 (2026-04-27)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.199 (2026-04-26)

### 🚀 Features

- **ph-cli:** add ph-clint and mastra dependencies ([a389b5bdd](https://github.com/powerhouse-inc/powerhouse/commit/a389b5bdd))

### ❤️ Thank You

- Frank

## 6.0.0-dev.198 (2026-04-26)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.197 (2026-04-25)

### 🩹 Fixes

- **codegen:** fix editors subexport ([9b7153ba1](https://github.com/powerhouse-inc/powerhouse/commit/9b7153ba1))
- exclude pglite wasm and data files on ph build ([96eee628c](https://github.com/powerhouse-inc/powerhouse/commit/96eee628c))
- **codegen:** fix lint issues on generated code ([1a63ff533](https://github.com/powerhouse-inc/powerhouse/commit/1a63ff533))

### 🔥 Performance

- **design-system:** improve DocumentToolbar tree-shaking ([6d3bf98ad](https://github.com/powerhouse-inc/powerhouse/commit/6d3bf98ad))

### ❤️ Thank You

- acaldas
- Copilot

## 6.0.0-dev.196 (2026-04-24)

### 🚀 Features

- separate generate commands ([#2505](https://github.com/powerhouse-inc/powerhouse/pull/2505))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.195 (2026-04-24)

### 🚀 Features

- **codegen:** add sideEffects:false to generated package boilerplate ([844449485](https://github.com/powerhouse-inc/powerhouse/commit/844449485))
- **tree-shaking:** add sideEffects:false and lazy-load pglite ([92f8e988e](https://github.com/powerhouse-inc/powerhouse/commit/92f8e988e))

### 🩹 Fixes

- **registry:** downgrade express to v4 to fix package details page 404 ([40cd8a5d8](https://github.com/powerhouse-inc/powerhouse/commit/40cd8a5d8))
- outdated pnpm lock ([4a1f21903](https://github.com/powerhouse-inc/powerhouse/commit/4a1f21903))
- **common:** cleanup deps ([8602d77ba](https://github.com/powerhouse-inc/powerhouse/commit/8602d77ba))

### ❤️ Thank You

- acaldas
- Guillermo Puente @gpuente

## 6.0.0-dev.194 (2026-04-23)

### 🩹 Fixes

- **codegen:** updated dependencies list ([b4545f389](https://github.com/powerhouse-inc/powerhouse/commit/b4545f389))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.193 (2026-04-23)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.192 (2026-04-22)

### 🚀 Features

- update migrate command ([#2492](https://github.com/powerhouse-inc/powerhouse/pull/2492))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.191 (2026-04-22)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.190 (2026-04-22)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.189 (2026-04-22)

### 🚀 Features

- **lb:** the load balancer now pins through milestone 2 ([b928cfe04](https://github.com/powerhouse-inc/powerhouse/commit/b928cfe04))
- **lb:** wip on m1 features ([096384d5c](https://github.com/powerhouse-inc/powerhouse/commit/096384d5c))
- **switchboard-lb:** proxy upstream routes via least_conn (M1) ([5e3343b21](https://github.com/powerhouse-inc/powerhouse/commit/5e3343b21))

### ❤️ Thank You

- Benjamin Jordan
- Claude Opus 4.7

## 6.0.0-dev.188 (2026-04-21)

### 🩹 Fixes

- **ph-cli:** pin @tsdown/css to match tsdown version ([961675548](https://github.com/powerhouse-inc/powerhouse/commit/961675548))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 6.0.0-dev.187 (2026-04-21)

### 🩹 Fixes

- **ci:** install sentry-cli via official installer ([52a3b3fbd](https://github.com/powerhouse-inc/powerhouse/commit/52a3b3fbd))

### ❤️ Thank You

- Frank

## 6.0.0-dev.186 (2026-04-21)

### 🩹 Fixes

- **ci:** invoke sentry-cli via --package so npx resolves the binary ([21cf95abb](https://github.com/powerhouse-inc/powerhouse/commit/21cf95abb))

### ❤️ Thank You

- Frank

## 6.0.0-dev.185 (2026-04-21)

### 🚀 Features

- **sentry:** upload source maps + tag releases in CI ([46461b97e](https://github.com/powerhouse-inc/powerhouse/commit/46461b97e))

### ❤️ Thank You

- Frank

## 6.0.0-dev.184 (2026-04-21)

### 🚀 Features

- **cli:** opt-out Sentry error reporting for ph-cli and ph-cmd ([1f9c3be35](https://github.com/powerhouse-inc/powerhouse/commit/1f9c3be35))

### ❤️ Thank You

- Frank

## 6.0.0-dev.183 (2026-04-21)

### 🚀 Features

- reactor now attempts to migrate dbs from old versions ([92b2fdde9](https://github.com/powerhouse-inc/powerhouse/commit/92b2fdde9))
- step 1 of a switchboard load balancer ([618c32bfc](https://github.com/powerhouse-inc/powerhouse/commit/618c32bfc))
- **docker:** run connect nginx as non-root (H3) ([3120ba1c4](https://github.com/powerhouse-inc/powerhouse/commit/3120ba1c4))
- emit editor assets as hashed files via resolveNewUrlToAsset ([27f0ea69c](https://github.com/powerhouse-inc/powerhouse/commit/27f0ea69c))

### 🩹 Fixes

- **shared:** handle react imports in cjs deps ([78941ed7c](https://github.com/powerhouse-inc/powerhouse/commit/78941ed7c))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Frank
- Guillermo Puente @gpuente

## 6.0.0-dev.182 (2026-04-20)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.181 (2026-04-19)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.180 (2026-04-18)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.179 (2026-04-17)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.178 (2026-04-17)

### 🚀 Features

- **codegen:** include config section in manifest template and merge ([5658e6ef7](https://github.com/powerhouse-inc/powerhouse/commit/5658e6ef7))

### ❤️ Thank You

- Frank

## 6.0.0-dev.177 (2026-04-17)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.176 (2026-04-16)

### 🩹 Fixes

- update lockfile ([728604c16](https://github.com/powerhouse-inc/powerhouse/commit/728604c16))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.175 (2026-04-16)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.174 (2026-04-15)

### 🩹 Fixes

- **deps:** resolve all critical and high security vulnerabilities ([6a8531af3](https://github.com/powerhouse-inc/powerhouse/commit/6a8531af3))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.173 (2026-04-15)

### 🩹 Fixes

- **renown:** fix sleep listener leak, fix pre-existing test failures, add test script ([606e9f82e](https://github.com/powerhouse-inc/powerhouse/commit/606e9f82e))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.172 (2026-04-15)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.171 (2026-04-14)

### 🩹 Fixes

- **vetra:** generate manifest from global state in package generator ([f5de73f05](https://github.com/powerhouse-inc/powerhouse/commit/f5de73f05))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 6.0.0-dev.170 (2026-04-13)

### 🩹 Fixes

- declare react as peerDependency and dedupe on vite ([3444dab52](https://github.com/powerhouse-inc/powerhouse/commit/3444dab52))
- **reactor:** make registerModules and registerUpgradeManifests resilient to invalid items ([20b4dd6c6](https://github.com/powerhouse-inc/powerhouse/commit/20b4dd6c6))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.169 (2026-04-13)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.168 (2026-04-12)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.167 (2026-04-11)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.166 (2026-04-10)

### 🩹 Fixes

- **design-system,connect:** cleanup dependencies ([97466944a](https://github.com/powerhouse-inc/powerhouse/commit/97466944a))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.165 (2026-04-10)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.164 (2026-04-09)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.163 (2026-04-09)

### 🩹 Fixes

- **switchboard:** set log level from env var ([eddc863e8](https://github.com/powerhouse-inc/powerhouse/commit/eddc863e8))
- **reactor-api,switchboard:** output https hooks on separate file ([9b05a45e9](https://github.com/powerhouse-inc/powerhouse/commit/9b05a45e9))
- **renown:** removed unused didtools/key-did dependency ([7771007c0](https://github.com/powerhouse-inc/powerhouse/commit/7771007c0))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.162 (2026-04-09)

### 🚀 Features

- **ph-cmd:** delegate init to versioned ph-cli ([875a4e6f4](https://github.com/powerhouse-inc/powerhouse/commit/875a4e6f4))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.161 (2026-04-08)

### 🩹 Fixes

- **connect:** prevent HMR page reloads and support hot module re-injection ([26c8c79b9](https://github.com/powerhouse-inc/powerhouse/commit/26c8c79b9))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.160 (2026-04-08)

### 🩹 Fixes

- **design-system:** fixed build and static assets ([fbcfd28d0](https://github.com/powerhouse-inc/powerhouse/commit/fbcfd28d0))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.159 (2026-04-07)

### 🩹 Fixes

- support both old and new switchboard dist layout in entrypoint ([80bfba241](https://github.com/powerhouse-inc/powerhouse/commit/80bfba241))

### ❤️ Thank You

- Frank

## 6.0.0-dev.158 (2026-04-07)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.157 (2026-04-06)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.156 (2026-04-05)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.155 (2026-04-04)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.154 (2026-04-03)

### 🩹 Fixes

- **codegen:** exclude vitest.config.ts on tsconfig ([414948fe3](https://github.com/powerhouse-inc/powerhouse/commit/414948fe3))
- versioned docs need build artifacts ([d20b4db62](https://github.com/powerhouse-inc/powerhouse/commit/d20b4db62))
- add typecheck to simulate workflow ([76d4e606c](https://github.com/powerhouse-inc/powerhouse/commit/76d4e606c))
- lots of feedback, and added tsdown configs for 4 packages ([d847d8748](https://github.com/powerhouse-inc/powerhouse/commit/d847d8748))
- switching versioned-documents test to tsdown ([f9ade0d54](https://github.com/powerhouse-inc/powerhouse/commit/f9ade0d54))
- a few more build fixes ([b8b395f68](https://github.com/powerhouse-inc/powerhouse/commit/b8b395f68))
- remove outdated script ([2f194d576](https://github.com/powerhouse-inc/powerhouse/commit/2f194d576))
- a few fixes on the build workflow ([b6195242c](https://github.com/powerhouse-inc/powerhouse/commit/b6195242c))

### ❤️ Thank You

- acaldas
- Benjamin Jordan

## 6.0.0-dev.153 (2026-04-02)

### 🩹 Fixes

- **codegen:** moved tmpl/core to devDeps to avoid jsr install issues ([c322fbe60](https://github.com/powerhouse-inc/powerhouse/commit/c322fbe60))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.152 (2026-04-02)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.151 (2026-04-01)

### 🩹 Fixes

- **codegen:** fixed type on package.json boilerplate ([26e9c5b81](https://github.com/powerhouse-inc/powerhouse/commit/26e9c5b81))
- added missing boilerplate dependencies ([4b2d17ef8](https://github.com/powerhouse-inc/powerhouse/commit/4b2d17ef8))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.150 (2026-04-01)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.149 (2026-04-01)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.148 (2026-04-01)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.147 (2026-04-01)

### 🚀 Features

- unify package and manifest types ([#2458](https://github.com/powerhouse-inc/powerhouse/pull/2458))

### 🩹 Fixes

- format readme ([01011a461](https://github.com/powerhouse-inc/powerhouse/commit/01011a461))

### ❤️ Thank You

- acaldas
- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.146 (2026-04-01)

### 🩹 Fixes

- **docker:** fix switchboard-entrypoint.sh ([18a4013d7](https://github.com/powerhouse-inc/powerhouse/commit/18a4013d7))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.145 (2026-04-01)

### 🩹 Fixes

- **registry:** cache and resolve different package versions ([773d021a2](https://github.com/powerhouse-inc/powerhouse/commit/773d021a2))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.144 (2026-04-01)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.143 (2026-03-31)

### 🚀 Features

- **switchboard,reactor-api:** implemented httpPackageLoader ([ba53e2298](https://github.com/powerhouse-inc/powerhouse/commit/ba53e2298))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.142 (2026-03-31)

### 🩹 Fixes

- **docker:** use scoped registry for @powerhousedao instead of global override ([33d06b487](https://github.com/powerhouse-inc/powerhouse/commit/33d06b487))

### ❤️ Thank You

- Frank

## 6.0.0-dev.141 (2026-03-31)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.140 (2026-03-31)

### 🚀 Features

- **registry:** enable npm proxy uplink in Verdaccio ([405733914](https://github.com/powerhouse-inc/powerhouse/commit/405733914))

### 🩹 Fixes

- **docker:** use .npmrc for scoped registry config ([8568e3a20](https://github.com/powerhouse-inc/powerhouse/commit/8568e3a20))

### ❤️ Thank You

- Frank

## 6.0.0-dev.139 (2026-03-31)

### 🩹 Fixes

- **docker:** use scoped registry for @powerhousedao packages ([f7c8ff72c](https://github.com/powerhouse-inc/powerhouse/commit/f7c8ff72c))

### ❤️ Thank You

- Frank

## 6.0.0-dev.138 (2026-03-31)

### 🚀 Features

- **docker:** install PH_PACKAGES at switchboard startup ([c510da354](https://github.com/powerhouse-inc/powerhouse/commit/c510da354))
- **docker:** install PH_PACKAGES at switchboard startup ([fdf33e0aa](https://github.com/powerhouse-inc/powerhouse/commit/fdf33e0aa))

### ❤️ Thank You

- Frank

## 6.0.0-dev.137 (2026-03-31)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.136 (2026-03-31)

### 🚀 Features

- bulk rename everything with the name drive editor ([#2457](https://github.com/powerhouse-inc/powerhouse/pull/2457))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.135 (2026-03-31)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.134 (2026-03-31)

### 🚀 Features

- remove usage of package name in codegen ([#2455](https://github.com/powerhouse-inc/powerhouse/pull/2455))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.133 (2026-03-31)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.132 (2026-03-31)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.131 (2026-03-31)

### 🚀 Features

- add separate node and browser processor bundles ([#2451](https://github.com/powerhouse-inc/powerhouse/pull/2451))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.130 (2026-03-31)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.129 (2026-03-30)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.128 (2026-03-30)

### 🩹 Fixes

- **reactor-api,switchboard:** import vite loader from subexport ([1909d0c25](https://github.com/powerhouse-inc/powerhouse/commit/1909d0c25))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.127 (2026-03-30)

### 🩹 Fixes

- **connect,docker:** set connect registry url on build step ([cc96c4ad7](https://github.com/powerhouse-inc/powerhouse/commit/cc96c4ad7))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.126 (2026-03-30)

### 🚀 Features

- **connect,docker:** load PH_PACKAGES from runtime JSON instead of build-time define ([701eec6ac](https://github.com/powerhouse-inc/powerhouse/commit/701eec6ac))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.125 (2026-03-30)

### 🚀 Features

- **docker:** use switchboard bin directly in entrypoint ([6848e119b](https://github.com/powerhouse-inc/powerhouse/commit/6848e119b))
- **docker:** install switchboard directly instead of ph-cmd ([66ab86bc1](https://github.com/powerhouse-inc/powerhouse/commit/66ab86bc1))

### 🩹 Fixes

- **connect,builder-tools,design-system:** multiple fixes to dynamic package loading in connect ([fb47de8b3](https://github.com/powerhouse-inc/powerhouse/commit/fb47de8b3))

### ❤️ Thank You

- acaldas
- Frank

## 6.0.0-dev.124 (2026-03-30)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.123 (2026-03-29)

### 🚀 Features

- **docker:** redesign Docker strategy with runtime package loading ([08207df3d](https://github.com/powerhouse-inc/powerhouse/commit/08207df3d))

### ❤️ Thank You

- Frank

## 6.0.0-dev.122 (2026-03-29)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.121 (2026-03-29)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.120 (2026-03-29)

### 🩹 Fixes

- **codegen:** use valid semver 4.0.0 instead of 4.x in zod version check ([7c26bac23](https://github.com/powerhouse-inc/powerhouse/commit/7c26bac23))

### ❤️ Thank You

- Frank

## 6.0.0-dev.119 (2026-03-29)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.118 (2026-03-28)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.117 (2026-03-28)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.116 (2026-03-27)

### 🚀 Features

- verify signatures on switchboard an consider actions without an app key on signer as unsigned ([c9a45d2e7](https://github.com/powerhouse-inc/powerhouse/commit/c9a45d2e7))

### 🩹 Fixes

- **reactor-api:** deserialize signatures in pushSyncEnvelopes resolver ([ab5a33eb6](https://github.com/powerhouse-inc/powerhouse/commit/ab5a33eb6))
- dependency improvements ([a41a67741](https://github.com/powerhouse-inc/powerhouse/commit/a41a67741))
- **document-drive:** exclude self from collision check when renaming nodes ([7dfc73268](https://github.com/powerhouse-inc/powerhouse/commit/7dfc73268))

### ❤️ Thank You

- acaldas @acaldas
- Guillermo Puente @gpuente

## 6.0.0-dev.115 (2026-03-27)

### 🚀 Features

- **reactor-api:** add MercuriusGatewayAdapter implementing IGatewayAdapter ([ea05779a3](https://github.com/powerhouse-inc/powerhouse/commit/ea05779a3))
- **reactor-api:** add FastifyHttpAdapter with dispatch-map design ([969d56af3](https://github.com/powerhouse-inc/powerhouse/commit/969d56af3))
- **reactor-api:** add FastifyHttpAdapter implementing IHttpAdapter ([94d3d9b48](https://github.com/powerhouse-inc/powerhouse/commit/94d3d9b48))

### ❤️ Thank You

- Samuel Hawksby-Robinson @Samyoul

## 6.0.0-dev.114 (2026-03-27)

### 🚀 Features

- **registry:** simplify Dockerfile to install from npm ([7e2c2fa91](https://github.com/powerhouse-inc/powerhouse/commit/7e2c2fa91))

### ❤️ Thank You

- acaldas @acaldas
- Claude Opus 4.6 (1M context)

## 6.0.0-dev.113 (2026-03-27)

### 🚀 Features

- **codegen:** add functions to ensure package exports wildcards and tsconfig paths ([284cebd92](https://github.com/powerhouse-inc/powerhouse/commit/284cebd92))
- expand codegen tests to cover new cases ([#2432](https://github.com/powerhouse-inc/powerhouse/pull/2432))

### 🩹 Fixes

- **codegen:** e2e tests for doc model and subgraph generation -- and a fix for a bug they found ([1c58a34df](https://github.com/powerhouse-inc/powerhouse/commit/1c58a34df))
- **codegen:** handle JSONC comments in ensureTsconfigPaths ([ae3cd38fe](https://github.com/powerhouse-inc/powerhouse/commit/ae3cd38fe))
- **vetra:** move connect dependency to root and fix CSS import ([1e288a8a9](https://github.com/powerhouse-inc/powerhouse/commit/1e288a8a9))
- **vetra:** add missing Connect boilerplate files for ph vetra ([bfe64f705](https://github.com/powerhouse-inc/powerhouse/commit/bfe64f705))

### ❤️ Thank You

- Benjamin Jordan
- Guillermo Puente @gpuente
- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.112 (2026-03-26)

### 🚀 Features

- **codegen:** e2e codegen processor tests ([08686abc6](https://github.com/powerhouse-inc/powerhouse/commit/08686abc6))

### ❤️ Thank You

- Benjamin Jordan

## 6.0.0-dev.111 (2026-03-25)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.110 (2026-03-25)

### 🩹 Fixes

- **codegen:** whoops, dangling reference to a removed package ([2a662d764](https://github.com/powerhouse-inc/powerhouse/commit/2a662d764))

### ❤️ Thank You

- Benjamin Jordan

## 6.0.0-dev.109 (2026-03-24)

### 🚀 Features

- **vetra-e2e:** add editor creation, registry publish, and consumer install e2e tests ([a215a7d7e](https://github.com/powerhouse-inc/powerhouse/commit/a215a7d7e))

### 🩹 Fixes

- lockfile ([292187fae](https://github.com/powerhouse-inc/powerhouse/commit/292187fae))

### ❤️ Thank You

- Benjamin Jordan
- Guillermo Puente @gpuente

## 6.0.0-dev.108 (2026-03-24)

### 🚀 Features

- register vetra document models and processors in switchboard ([b50da707e](https://github.com/powerhouse-inc/powerhouse/commit/b50da707e))
- add document drive bundle step ([4c5085630](https://github.com/powerhouse-inc/powerhouse/commit/4c5085630))
- bundle cli shared stuff separately ([0f1f1ed8e](https://github.com/powerhouse-inc/powerhouse/commit/0f1f1ed8e))
- move shared cli types ([437455beb](https://github.com/powerhouse-inc/powerhouse/commit/437455beb))
- deal with an absolutely ridiculous amount of wrong exports ([d45e52ab9](https://github.com/powerhouse-inc/powerhouse/commit/d45e52ab9))
- dang that's a lot of files ([d7c198c22](https://github.com/powerhouse-inc/powerhouse/commit/d7c198c22))
- add versioned deps as dep of vetra-e2e ([884de81e5](https://github.com/powerhouse-inc/powerhouse/commit/884de81e5))
- update config for versioned documents test package ([a29d6b9ab](https://github.com/powerhouse-inc/powerhouse/commit/a29d6b9ab))
- make vetra a common package in connect ([4b366d892](https://github.com/powerhouse-inc/powerhouse/commit/4b366d892))
- re-implement package manager and add start connect function ([1fd9946b4](https://github.com/powerhouse-inc/powerhouse/commit/1fd9946b4))
- add build command ([b8427cbca](https://github.com/powerhouse-inc/powerhouse/commit/b8427cbca))
- remove dependency on knex from analytics engine browser ([e87e0c75a](https://github.com/powerhouse-inc/powerhouse/commit/e87e0c75a))
- **vetra:** do not bundle processors isomorphically ([6f9d380a6](https://github.com/powerhouse-inc/powerhouse/commit/6f9d380a6))
- **registry:** use tsdown in registry ([fd3da952b](https://github.com/powerhouse-inc/powerhouse/commit/fd3da952b))
- **analytics-engine:** use tsdown in analytics engine ([ef8bce39c](https://github.com/powerhouse-inc/powerhouse/commit/ef8bce39c))
- **builder-tools:** use tsdown for builder tools ([076657a43](https://github.com/powerhouse-inc/powerhouse/commit/076657a43))
- **ph-cmd:** use tsdown for ph-cmd ([23ea5bc8d](https://github.com/powerhouse-inc/powerhouse/commit/23ea5bc8d))
- start using tsdown ([b8b03f73a](https://github.com/powerhouse-inc/powerhouse/commit/b8b03f73a))
- **ph-cli:** use tsdown to bundle ph-cli ([b32726fc1](https://github.com/powerhouse-inc/powerhouse/commit/b32726fc1))
- add tsdown ([276222480](https://github.com/powerhouse-inc/powerhouse/commit/276222480))

### 🩹 Fixes

- include academy tenant in dev releases ([a459f0edf](https://github.com/powerhouse-inc/powerhouse/commit/a459f0edf))
- add retry loop for k8s push race conditions ([31659b5e3](https://github.com/powerhouse-inc/powerhouse/commit/31659b5e3))
- deps ([cbb8c5da9](https://github.com/powerhouse-inc/powerhouse/commit/cbb8c5da9))
- codegen tests ([b857b8ab6](https://github.com/powerhouse-inc/powerhouse/commit/b857b8ab6))
- merge bugs ([9867902b7](https://github.com/powerhouse-inc/powerhouse/commit/9867902b7))
- **codegen:** use document-model instead of @powerhousedao/shared/document-model in template outputs ([1dcf9927b](https://github.com/powerhouse-inc/powerhouse/commit/1dcf9927b))
- **reactor-api:** resolve tsconfig path aliases in switchboard's Vite SSR loader ([dd812a933](https://github.com/powerhouse-inc/powerhouse/commit/dd812a933))
- **codegen:** add editor registration verification step to AGENTS.md template ([8deed647b](https://github.com/powerhouse-inc/powerhouse/commit/8deed647b))
- **codegen:** use startConnect with local package in boilerplate so document models load in Connect ([05c1a6efd](https://github.com/powerhouse-inc/powerhouse/commit/05c1a6efd))
- **codegen:** namespace module action exports to prevent duplicate identifier collision with baseActions ([2d4dd5ffd](https://github.com/powerhouse-inc/powerhouse/commit/2d4dd5ffd))
- **codegen:** align generated file patterns with versioned-documents project ([184da7eff](https://github.com/powerhouse-inc/powerhouse/commit/184da7eff))
- **codegen:** replace document-model/core imports with document-model in all templates ([70a0a00dc](https://github.com/powerhouse-inc/powerhouse/commit/70a0a00dc))
- **document-drive:** fix tsc build and prisma ESM \_\_dirname error ([f0c252d96](https://github.com/powerhouse-inc/powerhouse/commit/f0c252d96))
- stop mixing node and browser code ([9d5513533](https://github.com/powerhouse-inc/powerhouse/commit/9d5513533))
- always build css after bundle ([36dca2c95](https://github.com/powerhouse-inc/powerhouse/commit/36dca2c95))
- always build css after bundling ([565d11dca](https://github.com/powerhouse-inc/powerhouse/commit/565d11dca))
- so much, too much to even describe ([4aa9ebf54](https://github.com/powerhouse-inc/powerhouse/commit/4aa9ebf54))
- e2e tests ([d1bfe5f08](https://github.com/powerhouse-inc/powerhouse/commit/d1bfe5f08))
- **connect,vetra:** move vite plugin node polyfills to specific packages ([e3b0fa37b](https://github.com/powerhouse-inc/powerhouse/commit/e3b0fa37b))
- strange export style in reactor browser which caused circular references ([683e17196](https://github.com/powerhouse-inc/powerhouse/commit/683e17196))
- handle both node and browser types ([90f793133](https://github.com/powerhouse-inc/powerhouse/commit/90f793133))

### ❤️ Thank You

- Frank
- Guillermo Puente @gpuente
- ryanwolhuter @ryanwolhuter

## 6.0.0-dev.107 (2026-03-23)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.106 (2026-03-23)

### 🚀 Features

- add ph build command 2 ([#2415](https://github.com/powerhouse-inc/powerhouse/pull/2415))

### 🩹 Fixes

- **release:** remove stale build-connect step, now covered by build-bundle ([e00eed45a](https://github.com/powerhouse-inc/powerhouse/commit/e00eed45a))
- add git pull --rebase before push in k8s update jobs to avoid race conditions ([fa7af726f](https://github.com/powerhouse-inc/powerhouse/commit/fa7af726f))

### ❤️ Thank You

- Frank
- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.105 (2026-03-23)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.104 (2026-03-22)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.103 (2026-03-21)

### 🩹 Fixes

- **reactor:** temporary fix for deleting documents and cleaning up all edges too -- very costly ([8a15a0604](https://github.com/powerhouse-inc/powerhouse/commit/8a15a0604))
- **reactor-api,codegen:** added namespace to custom subgraph and fixed loading of document models with multiple versions ([b68cd8972](https://github.com/powerhouse-inc/powerhouse/commit/b68cd8972))

### ❤️ Thank You

- acaldas @acaldas
- Benjamin Jordan

## 6.0.0-dev.102 (2026-03-20)

### 🩹 Fixes

- update workflow to use refname for tag in case it is not annotated, and provide a clear error message when there is no tag ([269758716](https://github.com/powerhouse-inc/powerhouse/commit/269758716))
- **builder-tools,reactor-browser:** bundling fixes ([59dfd75b6](https://github.com/powerhouse-inc/powerhouse/commit/59dfd75b6))

### ❤️ Thank You

- acaldas @acaldas
- Benjamin Jordan

## 6.0.0-dev.101 (2026-03-20)

### 🚀 Features

- **examples:** add Discord webhook processor example ([fc09a4d66](https://github.com/powerhouse-inc/powerhouse/commit/fc09a4d66))

### ❤️ Thank You

- Benjamin Jordan
- Claude Opus 4.6

## 6.0.0-dev.100 (2026-03-19)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.99 (2026-03-18)

### 🚀 Features

- **test-subscription:** adding a cli test-client for testing reactor api subscriptions ([563a8ac7d](https://github.com/powerhouse-inc/powerhouse/commit/563a8ac7d))

### 🩹 Fixes

- updated pnpm-lock ([c2843dc5b](https://github.com/powerhouse-inc/powerhouse/commit/c2843dc5b))

### ❤️ Thank You

- acaldas
- Benjamin Jordan

## 6.0.0-dev.98 (2026-03-18)

### 🩹 Fixes

- **connect:** declare dependencies ([6aa6910d3](https://github.com/powerhouse-inc/powerhouse/commit/6aa6910d3))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.97 (2026-03-18)

### 🩹 Fixes

- **design-system:** removed zod dependency ([fdc7c2ef7](https://github.com/powerhouse-inc/powerhouse/commit/fdc7c2ef7))

### ❤️ Thank You

- acaldas @acaldas

## 6.0.0-dev.96 (2026-03-17)

### 🩹 Fixes

- **codegen:** use relative imports instead of barrel imports in codegen ([464aaed78](https://github.com/powerhouse-inc/powerhouse/commit/464aaed78))

### ❤️ Thank You

- Benjamin Jordan

## 6.0.0-dev.95 (2026-03-17)

### 🚀 Features

- **switchboard:** add OTel metrics export via OTEL_EXPORTER_OTLP_ENDPOINT ([52f34aa1f](https://github.com/powerhouse-inc/powerhouse/commit/52f34aa1f))

### 🩹 Fixes

- **codegen:** added missing deps to boilerplate ([721dcb581](https://github.com/powerhouse-inc/powerhouse/commit/721dcb581))
- **switchboard:** address OTel metrics review feedback ([c5ac016fc](https://github.com/powerhouse-inc/powerhouse/commit/c5ac016fc))

### ❤️ Thank You

- acaldas @acaldas
- Samuel Hawksby-Robinson @Samyoul

## 6.0.0-dev.94 (2026-03-17)

### 🩹 Fixes

- **common:** added missing runtime dependencies ([b0f647f75](https://github.com/powerhouse-inc/powerhouse/commit/b0f647f75))

### ❤️ Thank You

- acaldas @acaldas

## 6.0.0-dev.93 (2026-03-17)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.92 (2026-03-17)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.91 (2026-03-17)

### 🩹 Fixes

- adding build-bundle to simulate-ci-workflow ([ca93d1a2b](https://github.com/powerhouse-inc/powerhouse/commit/ca93d1a2b))

### ❤️ Thank You

- Benjamin Jordan

## 6.0.0-dev.90 (2026-03-14)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.89 (2026-03-13)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.88 (2026-03-12)

### 🚀 Features

- reactor-hypercore example ([d5557973a](https://github.com/powerhouse-inc/powerhouse/commit/d5557973a))

### ❤️ Thank You

- Benjamin Jordan

## 6.0.0-dev.87 (2026-03-12)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.86 (2026-03-12)

### 🚀 Features

- **renown,reactor-browser:** renown integration improvements ([a65731a73](https://github.com/powerhouse-inc/powerhouse/commit/a65731a73))

### ❤️ Thank You

- acaldas @acaldas

## 6.0.0-dev.85 (2026-03-12)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.84 (2026-03-11)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.83 (2026-03-11)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.82 (2026-03-11)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.81 (2026-03-11)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.80 (2026-03-11)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.79 (2026-03-11)

### 🚀 Features

- **ci:** add gitops action for registry image updates ([ba91d00dd](https://github.com/powerhouse-inc/powerhouse/commit/ba91d00dd))

### ❤️ Thank You

- Frank

## 6.0.0-dev.78 (2026-03-11)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.77 (2026-03-10)

### 🩹 Fixes

- **renown:** moved e2e script test to reactor-browser ([3c9b41045](https://github.com/powerhouse-inc/powerhouse/commit/3c9b41045))

### ❤️ Thank You

- acaldas @acaldas

## 6.0.0-dev.76 (2026-03-10)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.75 (2026-03-10)

### 🩹 Fixes

- **registry:** resolve catalog references in Dockerfile with sed ([765e8fbdd](https://github.com/powerhouse-inc/powerhouse/commit/765e8fbdd))
- **registry:** copy pnpm-workspace.yaml for Docker build catalog resolution ([7407700b1](https://github.com/powerhouse-inc/powerhouse/commit/7407700b1))

### ❤️ Thank You

- Frank

## 6.0.0-dev.74 (2026-03-10)

### 🚀 Features

- **ci:** add registry Docker image to publish workflow ([17544abad](https://github.com/powerhouse-inc/powerhouse/commit/17544abad))

### ❤️ Thank You

- Frank

## 6.0.0-dev.73 (2026-03-10)

### 🚀 Features

- opentelementry-instrumentation-reactor package ([67d5c31e5](https://github.com/powerhouse-inc/powerhouse/commit/67d5c31e5))

### ❤️ Thank You

- Benjamin Jordan

## 6.0.0-dev.72 (2026-03-09)

### 🚀 Features

- **renown,reactor-browser,connect:** cleanup renown integration ([fe6112c2c](https://github.com/powerhouse-inc/powerhouse/commit/fe6112c2c))

### ❤️ Thank You

- acaldas @acaldas

## 6.0.0-dev.71 (2026-03-07)

### 🚀 Features

- **connect,reactor-browser:** add dynamic package loading from HTTP registry ([f92816782](https://github.com/powerhouse-inc/powerhouse/commit/f92816782))
- **document-model,reactor-api,reactor-browser:** implemented remote document controller ([6299c21da](https://github.com/powerhouse-inc/powerhouse/commit/6299c21da))

### 🩹 Fixes

- **reactor-browser:** removed subexports ([4cda7f44c](https://github.com/powerhouse-inc/powerhouse/commit/4cda7f44c))

### ❤️ Thank You

- acaldas @acaldas
- Guillermo Puente @gpuente

## 6.0.0-dev.70 (2026-03-06)

### 🚀 Features

- **switchboard,reactor-api,registry:** add runtime dynamic pacage loading from HTTP registry ([37f91250e](https://github.com/powerhouse-inc/powerhouse/commit/37f91250e))
- **codegen:** generate controller.ts for each document model ([326bf660e](https://github.com/powerhouse-inc/powerhouse/commit/326bf660e))
- add new bundling for connect ([#2390](https://github.com/powerhouse-inc/powerhouse/pull/2390))

### 🩹 Fixes

- eslint config ([fb20b3726](https://github.com/powerhouse-inc/powerhouse/commit/fb20b3726))

### ❤️ Thank You

- acaldas @acaldas
- Guillermo Puente @gpuente
- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.69 (2026-03-05)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.68 (2026-03-04)

### 🩹 Fixes

- **vetra:** remove custom subgraphs from vetra ([3a1e3b9b0](https://github.com/powerhouse-inc/powerhouse/commit/3a1e3b9b0))
- resolve empty name causing silent ADD_FILE failure in drives ([b44ed0c1c](https://github.com/powerhouse-inc/powerhouse/commit/b44ed0c1c))
- compatibility issues with codegen and vetra ([17723c37f](https://github.com/powerhouse-inc/powerhouse/commit/17723c37f))
- **codegen:** the lookup for file paths did not support both versions ([9edb78394](https://github.com/powerhouse-inc/powerhouse/commit/9edb78394))
- **reactor-mcp:** adopt new reactor client interface for MCP server ([1b8e6fb19](https://github.com/powerhouse-inc/powerhouse/commit/1b8e6fb19))
- **codegen:** correct and expand AGENTS.md template for document model guidance ([37a3f364d](https://github.com/powerhouse-inc/powerhouse/commit/37a3f364d))
- include operation.reducer in codegen ([bd87e2c1a](https://github.com/powerhouse-inc/powerhouse/commit/bd87e2c1a))

### ❤️ Thank You

- Benjamin Jordan
- Guillermo Puente @gpuente

## 6.0.0-dev.67 (2026-03-03)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.66 (2026-03-03)

### 🚀 Features

- move reactor logic from connect to reactor browser ([#2385](https://github.com/powerhouse-inc/powerhouse/pull/2385))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.65 (2026-03-03)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.64 (2026-03-03)

### 🚀 Features

- **codegen:** move analytics engine core to versioned dev dependencies ([a7ebd1ed5](https://github.com/powerhouse-inc/powerhouse/commit/a7ebd1ed5))

### ❤️ Thank You

- ryanwolhuter @ryanwolhuter

## 6.0.0-dev.62 (2026-03-03)

### 🚀 Features

- **ci:** push academy to Harbor academy project and update k8s for academy namespace ([efbf8f58d](https://github.com/powerhouse-inc/powerhouse/commit/efbf8f58d))

### 🩹 Fixes

- cherry-picked fixes ([a73630a6a](https://github.com/powerhouse-inc/powerhouse/commit/a73630a6a))
- moving analytics processors to shared and fixing them, fixing other linting errors toos ([0c8f7fe98](https://github.com/powerhouse-inc/powerhouse/commit/0c8f7fe98))

### ❤️ Thank You

- Benjamin Jordan
- Frank

## 6.0.0-dev.61 (2026-02-27)

### 🚀 Features

- **ci:** update k8s-hosting academy image tag after docker publish ([0b98b73a9](https://github.com/powerhouse-inc/powerhouse/commit/0b98b73a9))
- add bundle step for ph cli ([#2375](https://github.com/powerhouse-inc/powerhouse/pull/2375))

### ❤️ Thank You

- Frank
- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.60 (2026-02-27)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.59 (2026-02-26)

### 🚀 Features

- use update-ts-references tool which also removes unused ones ([#2374](https://github.com/powerhouse-inc/powerhouse/pull/2374))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.58 (2026-02-25)

### 🔥 Performance

- **reducer:** pre-allocate operation arrays to avoid resize overhead ([1cf1c0078](https://github.com/powerhouse-inc/powerhouse/commit/1cf1c0078))

### ❤️ Thank You

- Samuel Hawksby-Robinson @Samyoul

## 6.0.0-dev.57 (2026-02-24)

### 🚀 Features

- run sync integration test as part of reactor flow ([7dea8bf3e](https://github.com/powerhouse-inc/powerhouse/commit/7dea8bf3e))

### 🩹 Fixes

- switchboard needs build:misc ([916f761b8](https://github.com/powerhouse-inc/powerhouse/commit/916f761b8))
- arg, workflow changes should trigger the workflow ([645cca08f](https://github.com/powerhouse-inc/powerhouse/commit/645cca08f))
- build step before integration test ([0b6b48f74](https://github.com/powerhouse-inc/powerhouse/commit/0b6b48f74))

### ❤️ Thank You

- Benjamin Jordan

## 6.0.0-dev.56 (2026-02-21)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.55 (2026-02-20)

### 🚀 Features

- test-connect and reactor gql updates to pass along more context ([ae581e8e8](https://github.com/powerhouse-inc/powerhouse/commit/ae581e8e8))

### ❤️ Thank You

- Benjamin Jordan

## 6.0.0-dev.54 (2026-02-19)

### 🚀 Features

- wip orchestrator for the test-client ([186d7c015](https://github.com/powerhouse-inc/powerhouse/commit/186d7c015))
- **connect:** build tweaks ([22b6bc7d5](https://github.com/powerhouse-inc/powerhouse/commit/22b6bc7d5))

### ❤️ Thank You

- acaldas @acaldas
- Benjamin Jordan

## 6.0.0-dev.53 (2026-02-18)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.52 (2026-02-17)

### 🩹 Fixes

- **reactor-api:** improved subgraph path matching and removed name parameter from reactor subgraph ([dcadf7fb3](https://github.com/powerhouse-inc/powerhouse/commit/dcadf7fb3))

### ❤️ Thank You

- acaldas @acaldas

## 6.0.0-dev.51 (2026-02-17)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.50 (2026-02-17)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.49 (2026-02-17)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.47 (2026-02-17)

### 🩹 Fixes

- **monorepo:** make shared package publicly available ([#2348](https://github.com/powerhouse-inc/powerhouse/pull/2348))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.46 (2026-02-17)

### 🚀 Features

- **connect:** re enable processors in connect ([#2342](https://github.com/powerhouse-inc/powerhouse/pull/2342))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.45 (2026-02-16)

### 🚀 Features

- **monorepo:** ensure shared is only in dev deps ([#2341](https://github.com/powerhouse-inc/powerhouse/pull/2341))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.44 (2026-02-15)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.43 (2026-02-14)

### 🚀 Features

- **monorepo:** move more shared stuff to shared ([#2335](https://github.com/powerhouse-inc/powerhouse/pull/2335))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.42 (2026-02-13)

### 🩹 Fixes

- **codegen:** use dynamic document type name in module JSDoc comment ([345ee0678](https://github.com/powerhouse-inc/powerhouse/commit/345ee0678))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 6.0.0-dev.41 (2026-02-12)

### 🚀 Features

- **monorepo:** use catalog for other shared deps ([#2330](https://github.com/powerhouse-inc/powerhouse/pull/2330))
- **vetra:** add processor apps input to vetra ([#2329](https://github.com/powerhouse-inc/powerhouse/pull/2329))

### 🩹 Fixes

- **builder-tools:** use same class-variance-authority as design-systom ([d600feb49](https://github.com/powerhouse-inc/powerhouse/commit/d600feb49))
- **design-system:** copy assets to dist folder to enable relative path import ([de5cb5e4e](https://github.com/powerhouse-inc/powerhouse/commit/de5cb5e4e))
- **monorepo:** add build-cli to old release workflow ([a30624bd2](https://github.com/powerhouse-inc/powerhouse/commit/a30624bd2))

### ❤️ Thank You

- acaldas @acaldas
- Ryan Wolhuter @ryanwolhuter
- ryanwolhuter @ryanwolhuter

## 6.0.0-dev.40 (2026-02-12)

### 🚀 Features

- **codegen:** remove redundant run generated tests command ([#2325](https://github.com/powerhouse-inc/powerhouse/pull/2325))
- **monorepo:** add shared package ([#2324](https://github.com/powerhouse-inc/powerhouse/pull/2324))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.39 (2026-02-11)

### 🚀 Features

- **reactor,codegen:** handle processor apps in cli ([#2319](https://github.com/powerhouse-inc/powerhouse/pull/2319))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.38 (2026-02-10)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.37 (2026-02-10)

### 🚀 Features

- **codegen:** update processor generation to use context ([#2308](https://github.com/powerhouse-inc/powerhouse/pull/2308))
- **reactor-api:** added nested operations query on phdocument and Graphql client update ([67584e3fc](https://github.com/powerhouse-inc/powerhouse/commit/67584e3fc))

### ❤️ Thank You

- acaldas
- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.36 (2026-02-06)

### 🚀 Features

- **codegen:** use bun for the slowest tests ([#2303](https://github.com/powerhouse-inc/powerhouse/pull/2303))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.35 (2026-02-06)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.34 (2026-02-05)

### 🚀 Features

- **codegen:** update processors codegen ([#2293](https://github.com/powerhouse-inc/powerhouse/pull/2293))

### 🩹 Fixes

- **ci:** allow release to continue when academy build fails ([477d9ef71](https://github.com/powerhouse-inc/powerhouse/commit/477d9ef71))

### 🔥 Performance

- **document-model:** optimize getDocumentLastModified from O(n log n) to O(n) ([bb94ff310](https://github.com/powerhouse-inc/powerhouse/commit/bb94ff310))

### ❤️ Thank You

- Frank
- Ryan Wolhuter @ryanwolhuter
- Samuel Hawksby-Robinson @Samyoul

## 6.0.0-dev.33 (2026-02-05)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.32 (2026-02-04)

### 🩹 Fixes

- remove duplicate trigger-downstream from publish-docker-images ([1f70c8041](https://github.com/powerhouse-inc/powerhouse/commit/1f70c8041))

### ❤️ Thank You

- Frank

## 6.0.0-dev.31 (2026-02-04)

### 🚀 Features

- trigger powerhouse-demo after release ([f5b63728d](https://github.com/powerhouse-inc/powerhouse/commit/f5b63728d))
- **profiling:** add Pyroscope monitoring to reactor-direct ([2c7779229](https://github.com/powerhouse-inc/powerhouse/commit/2c7779229))
- **profiling:** add reactor-direct.ts for direct reactor performance profiling ([806714e27](https://github.com/powerhouse-inc/powerhouse/commit/806714e27))

### 🩹 Fixes

- linting issues ([e1eb2c806](https://github.com/powerhouse-inc/powerhouse/commit/e1eb2c806))
- ignore release.ts ([25a40d2a6](https://github.com/powerhouse-inc/powerhouse/commit/25a40d2a6))
- **codegen:** fix prettier command on ph init ([c61a5f35e](https://github.com/powerhouse-inc/powerhouse/commit/c61a5f35e))

### ❤️ Thank You

- acaldas @acaldas
- Benjamin Jordan
- Frank
- Samuel Hawksby-Robinson @Samyoul

## 6.0.0-dev.30 (2026-02-03)

### 🩹 Fixes

- **release:** ignore errors on git stage ([e0c10d604](https://github.com/powerhouse-inc/powerhouse/commit/e0c10d604))
- **releases:** remove problematic publish dry run ([8b9b065b9](https://github.com/powerhouse-inc/powerhouse/commit/8b9b065b9))
- **releases:** include git side effects check in all booleans ([19c44503d](https://github.com/powerhouse-inc/powerhouse/commit/19c44503d))

### ❤️ Thank You

- ryanwolhuter @ryanwolhuter

## 6.0.0-dev.29 (2026-02-03)

### 🚀 Features

- **release:** add doc comments ([3ab9879d4](https://github.com/powerhouse-inc/powerhouse/commit/3ab9879d4))
- **monorepo:** simplified release workflow ([#2276](https://github.com/powerhouse-inc/powerhouse/pull/2276))

### 🩹 Fixes

- package.json onlyBuilt ([3b6165267](https://github.com/powerhouse-inc/powerhouse/commit/3b6165267))
- **codegen:** deduplicate module errors by name ([c2ba9a74f](https://github.com/powerhouse-inc/powerhouse/commit/c2ba9a74f))
- **codegen:** do not assume prettier is globally installed ([31f6d5b45](https://github.com/powerhouse-inc/powerhouse/commit/31f6d5b45))
- **codegen:** fix type import on custom subgraph template ([b2d4c50a7](https://github.com/powerhouse-inc/powerhouse/commit/b2d4c50a7))
- **codegen:** update index.html template used on ph init ([57932e263](https://github.com/powerhouse-inc/powerhouse/commit/57932e263))
- **release:** move checkout action ([4ed305d57](https://github.com/powerhouse-inc/powerhouse/commit/4ed305d57))

### ❤️ Thank You

- acaldas @acaldas
- Benjamin Jordan (@thegoldenmule)
- Ryan Wolhuter @ryanwolhuter
- ryanwolhuter @ryanwolhuter

## 6.0.0-dev.28 (2026-01-31)

### 🚀 Features

- add e2e tests to simulate ([6ba43d19b](https://github.com/powerhouse-inc/powerhouse/commit/6ba43d19b))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)

## 6.0.0-dev.27 (2026-01-30)

### 🚀 Features

- renown sdk improvements ([bc1099d94](https://github.com/powerhouse-inc/powerhouse/commit/bc1099d94))
- **ph-cmd:** fix forwarding and versioning bug ([#2272](https://github.com/powerhouse-inc/powerhouse/pull/2272))

### ❤️ Thank You

- acaldas
- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.26 (2026-01-29)

### 🚀 Features

- update minimum node version to 24 ([7a71107c5](https://github.com/powerhouse-inc/powerhouse/commit/7a71107c5))

### 🩹 Fixes

- undo my changes to the tsc script ([0a36d0a49](https://github.com/powerhouse-inc/powerhouse/commit/0a36d0a49))

### ❤️ Thank You

- acaldas @acaldas
- Benjamin Jordan (@thegoldenmule)

## 6.0.0-dev.25 (2026-01-28)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.24 (2026-01-27)

### 🚀 Features

- **monorepo:** ensure the same typescript version is used everywhere ([#2258](https://github.com/powerhouse-inc/powerhouse/pull/2258))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.23 (2026-01-27)

### 🚀 Features

- **monorepo:** add diff filter to exclude deleted files in changed files action ([e86961e79](https://github.com/powerhouse-inc/powerhouse/commit/e86961e79))
- **academy:** added release slides to academy project ([eab5e56fe](https://github.com/powerhouse-inc/powerhouse/commit/eab5e56fe))

### ❤️ Thank You

- acaldas @acaldas
- ryanwolhuter @ryanwolhuter

## 6.0.0-dev.22 (2026-01-27)

### 🩹 Fixes

- **monorepo:** inefficient workflows ([#2250](https://github.com/powerhouse-inc/powerhouse/pull/2250))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.21 (2026-01-27)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.20 (2026-01-26)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.19 (2026-01-26)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.18 (2026-01-26)

### 🚀 Features

- **codegen:** skip npm/docker jobs if secrets not configured ([9d7ad8225](https://github.com/powerhouse-inc/powerhouse/commit/9d7ad8225))
- **codegen:** add DOCKER_PROJECT secret for custom project name ([7c23f9844](https://github.com/powerhouse-inc/powerhouse/commit/7c23f9844))
- **codegen:** add CI/CD workflow and Docker templates ([d034641cb](https://github.com/powerhouse-inc/powerhouse/commit/d034641cb))
- **ph-cli, ph-cmd:** use cmd ts for remaining ph cmd commands ([#2209](https://github.com/powerhouse-inc/powerhouse/pull/2209))

### 🩹 Fixes

- trailing newline in publish-docker-images workflow ([7d2e30db4](https://github.com/powerhouse-inc/powerhouse/commit/7d2e30db4))
- **ci:** remove deploy-k8s from publish-docker-images workflow ([c5869e82f](https://github.com/powerhouse-inc/powerhouse/commit/c5869e82f))
- address pre-merge recommendations for CI templates ([c8c5c67ea](https://github.com/powerhouse-inc/powerhouse/commit/c8c5c67ea))
- **codegen:** remove unnecessary escape characters in Dockerfile template ([1e5b91bca](https://github.com/powerhouse-inc/powerhouse/commit/1e5b91bca))

### ❤️ Thank You

- Frank
- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.17 (2026-01-26)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.16 (2026-01-24)

### 🚀 Features

- **codegen:** added testing reducers instructions and deduplicated agents.md and claude.md ([07af9b04f](https://github.com/powerhouse-inc/powerhouse/commit/07af9b04f))

### ❤️ Thank You

- acaldas @acaldas

## 6.0.0-dev.15 (2026-01-23)

### 🚀 Features

- fix drive explorer scroll overflow and move default styling to editors and codegen templates ([#2243](https://github.com/powerhouse-inc/powerhouse/pull/2243))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 6.0.0-dev.14 (2026-01-22)

### 🩹 Fixes

- pnpm filtering ([3875e271c](https://github.com/powerhouse-inc/powerhouse/commit/3875e271c))
- do not run profiling tests by default ([a196a19da](https://github.com/powerhouse-inc/powerhouse/commit/a196a19da))
- **profiling:** add TypeScript configuration for profiling scripts ([d0ee094c7](https://github.com/powerhouse-inc/powerhouse/commit/d0ee094c7))
- **design-system:** declare document-drive and reactor-browser as runtime dependencies ([3db4afa38](https://github.com/powerhouse-inc/powerhouse/commit/3db4afa38))

### ❤️ Thank You

- acaldas @acaldas
- Benjamin Jordan (@thegoldenmule)
- Samuel Hawksby-Robinson @Samyoul

## 6.0.0-dev.13 (2026-01-21)

### 🚀 Features

- add workflow to trigger downstream package updates ([e8c6cce75](https://github.com/powerhouse-inc/powerhouse/commit/e8c6cce75))

### ❤️ Thank You

- Frank

## 6.0.0-dev.12 (2026-01-20)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.11 (2026-01-20)

### 🩹 Fixes

- **monorepo:** exclude root package from recursive build to prevent infinite loop ([099139393](https://github.com/powerhouse-inc/powerhouse/commit/099139393))
- **codegen:** fix failing codegen tests ([#2227](https://github.com/powerhouse-inc/powerhouse/pull/2227))

### ❤️ Thank You

- Frank
- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.10 (2026-01-19)

### 🚀 Features

- **ph-cmd:** move dependencies to dev dependencies ([8aa16c346](https://github.com/powerhouse-inc/powerhouse/commit/8aa16c346))

### ❤️ Thank You

- ryanwolhuter @ryanwolhuter

## 6.0.0-dev.9 (2026-01-19)

### 🚀 Features

- **ph-cmd:** test build with bun ([#2225](https://github.com/powerhouse-inc/powerhouse/pull/2225))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.8 (2026-01-17)

### 🚀 Features

- **codegen:** updated document editor boilerplate ([141e67a94](https://github.com/powerhouse-inc/powerhouse/commit/141e67a94))
- **design-system:** default styles tweaks and DocumentStateViewer ([c0a66720c](https://github.com/powerhouse-inc/powerhouse/commit/c0a66720c))
- **ci:** deploy staging tenant from release/staging/\* branches ([8761579e7](https://github.com/powerhouse-inc/powerhouse/commit/8761579e7))
- **ci:** add Harbor registry to docker image publishing ([f3a2fab69](https://github.com/powerhouse-inc/powerhouse/commit/f3a2fab69))

### 🩹 Fixes

- address code review issues ([7ed9ac697](https://github.com/powerhouse-inc/powerhouse/commit/7ed9ac697))

### ❤️ Thank You

- acaldas @acaldas
- Frank

## 6.0.0-dev.7 (2026-01-16)

### 🩹 Fixes

- **ph-cmd:** do not publish dependencies in cli ([0f5296d02](https://github.com/powerhouse-inc/powerhouse/commit/0f5296d02))

### ❤️ Thank You

- ryanwolhuter @ryanwolhuter

## 6.0.0-dev.6 (2026-01-16)

### 🩹 Fixes

- **ph-cmd:** move .npmrc to codegen package dir ([35ef27743](https://github.com/powerhouse-inc/powerhouse/commit/35ef27743))

### ❤️ Thank You

- ryanwolhuter @ryanwolhuter

## 6.0.0-dev.5 (2026-01-16)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.4 (2026-01-16)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.3 (2026-01-16)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 6.0.0-dev.2 (2026-01-15)

### 🚀 Features

- adding a migration command to switchboard ([155f3da66](https://github.com/powerhouse-inc/powerhouse/commit/155f3da66))
- test-client now successfully executes scenarios ([ef9299d90](https://github.com/powerhouse-inc/powerhouse/commit/ef9299d90))
- new cicd flows ([01310e0d3](https://github.com/powerhouse-inc/powerhouse/commit/01310e0d3))
- enabled doc version in connect ([#2171](https://github.com/powerhouse-inc/powerhouse/pull/2171))

### 🩹 Fixes

- workflow permissions ([6e451590d](https://github.com/powerhouse-inc/powerhouse/commit/6e451590d))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)
- Frank
- Guillermo Puente Sandoval @gpuente

## 6.0.0-dev.1 (2026-01-15)

### 🚀 Features

- **academy:** added k8s deployment ([5f7e27162](https://github.com/powerhouse-inc/powerhouse/commit/5f7e27162))
- **monorepo:** upgrade document engineering package ([#2215](https://github.com/powerhouse-inc/powerhouse/pull/2215))

### 🩹 Fixes

- **codegen:** re-add npx specifically for boilerplate tailwind ([4ba289c2e](https://github.com/powerhouse-inc/powerhouse/commit/4ba289c2e))
- **codegen:** removed newline from index files ([6a14459a7](https://github.com/powerhouse-inc/powerhouse/commit/6a14459a7))

### ❤️ Thank You

- acaldas @acaldas
- Frank
- Ryan Wolhuter @ryanwolhuter
- ryanwolhuter @ryanwolhuter

## 5.2.0-dev.1 (2026-01-15)

### 🚀 Features

- **codegen:** update document engineering package version in boilerplate ([#2212](https://github.com/powerhouse-inc/powerhouse/pull/2212))
- **monorepo:** upgrade zod and use compatibility layer for errors ([#2210](https://github.com/powerhouse-inc/powerhouse/pull/2210))
- **monorepo:** use local package execution for tailwind instead of downloading it every time ([ed149558c](https://github.com/powerhouse-inc/powerhouse/commit/ed149558c))

### 🩹 Fixes

- **codegen:** remove hardcoded comment on editor module ([244aa75d4](https://github.com/powerhouse-inc/powerhouse/commit/244aa75d4))

### ❤️ Thank You

- acaldas @acaldas
- Ryan Wolhuter @ryanwolhuter
- ryanwolhuter @ryanwolhuter

## 5.1.0-dev.42 (2026-01-14)

### 🩹 Fixes

- **codegen:** project name import not working due to package.json being added to dist folder ([e5311e372](https://github.com/powerhouse-inc/powerhouse/commit/e5311e372))

### ❤️ Thank You

- acaldas @acaldas

## 5.1.0-dev.41 (2026-01-13)

### 🚀 Features

- **codegen:** relocate generated tests dir ([#2199](https://github.com/powerhouse-inc/powerhouse/pull/2199))
- **reactor-browser:** useSelectedDocument throws error if there is no selected document ([0eb7ce1b2](https://github.com/powerhouse-inc/powerhouse/commit/0eb7ce1b2))

### 🩹 Fixes

- **reactor-browser:** use correct zod utility to parse document ([22e51c5fe](https://github.com/powerhouse-inc/powerhouse/commit/22e51c5fe))

### ❤️ Thank You

- acaldas @acaldas
- Ryan Wolhuter @ryanwolhuter

## 5.1.0-dev.40 (2026-01-10)

### 🚀 Features

- **builder-tools:** improved validation on doc model editor and unit tests ([336f5d575](https://github.com/powerhouse-inc/powerhouse/commit/336f5d575))
- **codegen:** add validation to package json test ([03d06ef57](https://github.com/powerhouse-inc/powerhouse/commit/03d06ef57))

### 🩹 Fixes

- deleted claude.md and unified to just agents.md ([cbf5deab4](https://github.com/powerhouse-inc/powerhouse/commit/cbf5deab4))

### ❤️ Thank You

- acaldas @acaldas
- CallmeT-ty @CallmeT-ty
- ryanwolhuter @ryanwolhuter

## 5.1.0-dev.39 (2026-01-09)

### 🩹 Fixes

- **codegen:** remove training comma from template :') ([9d93ffd87](https://github.com/powerhouse-inc/powerhouse/commit/9d93ffd87))

### ❤️ Thank You

- ryanwolhuter @ryanwolhuter

## 5.1.0-dev.38 (2026-01-09)

### 🩹 Fixes

- **monorepo:** use more appropriate peer dependency scheme ([cdb35daa8](https://github.com/powerhouse-inc/powerhouse/commit/cdb35daa8))

### ❤️ Thank You

- ryanwolhuter @ryanwolhuter

## 5.1.0-dev.37 (2026-01-09)

### 🚀 Features

- **codegen,ph-cmd:** use templates for project boilerplate creation ([#2190](https://github.com/powerhouse-inc/powerhouse/pull/2190))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 5.1.0-dev.36 (2026-01-09)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 5.1.0-dev.35 (2026-01-08)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 5.1.0-dev.34 (2026-01-07)

### 🚀 Features

- **codegen,ph-cli:** move templates to top level of codegen ([#2187](https://github.com/powerhouse-inc/powerhouse/pull/2187))
- **ph-cli:** add index.html migration to migrate command ([#2186](https://github.com/powerhouse-inc/powerhouse/pull/2186))

### 🩹 Fixes

- **codegen:** use cleaned semver string ([bf4e20795](https://github.com/powerhouse-inc/powerhouse/commit/bf4e20795))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter
- ryanwolhuter @ryanwolhuter

## 5.1.0-dev.33 (2026-01-06)

### 🚀 Features

- **codegen:** add ts morph codegen docs ([#2179](https://github.com/powerhouse-inc/powerhouse/pull/2179))

### 🩹 Fixes

- added configuration to debug switchboard, and cleaned up some of the subgraph code ([9ce04c899](https://github.com/powerhouse-inc/powerhouse/commit/9ce04c899))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)
- Ryan Wolhuter @ryanwolhuter

## 5.1.0-dev.32 (2026-01-02)

### 🚀 Features

- **tracing:** migrate from Datadog to OpenTelemetry with Tempo service graphs ([6b4eb9c82](https://github.com/powerhouse-inc/powerhouse/commit/6b4eb9c82))

### ❤️ Thank You

- Frank

## 5.1.0-dev.31 (2026-01-02)

### 🚀 Features

- **switchboard:** added tracing ([c978736b7](https://github.com/powerhouse-inc/powerhouse/commit/c978736b7))

### ❤️ Thank You

- Frank

## 5.1.0-dev.30 (2026-01-01)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 5.1.0-dev.29 (2025-12-30)

### 🩹 Fixes

- **connect,builder-tools,vetra:** avoid page reload on vite HMR ([1c3f5d1dd](https://github.com/powerhouse-inc/powerhouse/commit/1c3f5d1dd))

### ❤️ Thank You

- acaldas @acaldas

## 5.1.0-dev.28 (2025-12-30)

### 🩹 Fixes

- **ph-cmd,codegen:** ph init with fixed version ([0d439c381](https://github.com/powerhouse-inc/powerhouse/commit/0d439c381))

### ❤️ Thank You

- Frank

## 5.1.0-dev.27 (2025-12-24)

### 🚀 Features

- **reactor-api:** datadog integration ([3c433c686](https://github.com/powerhouse-inc/powerhouse/commit/3c433c686))
- **reactor-browser:** improved document retrieval hooks ([4fed49391](https://github.com/powerhouse-inc/powerhouse/commit/4fed49391))

### ❤️ Thank You

- acaldas @acaldas
- Frank

## 5.1.0-dev.26 (2025-12-20)

### 🚀 Features

- integrate doc model versioning in reactor ([#2145](https://github.com/powerhouse-inc/powerhouse/pull/2145))
- **codegen:** restore editor template ([542727e00](https://github.com/powerhouse-inc/powerhouse/commit/542727e00))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 5.1.0-dev.25 (2025-12-19)

### 🚀 Features

- add support for operations with no inputs ([#2138](https://github.com/powerhouse-inc/powerhouse/pull/2138))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 5.1.0-dev.24 (2025-12-18)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 5.1.0-dev.23 (2025-12-17)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 5.1.0-dev.22 (2025-12-16)

### 🚀 Features

- **codegen:** do not generate document model subgraph ([ebdd72668](https://github.com/powerhouse-inc/powerhouse/commit/ebdd72668))
- added support for runtime document model subgraphs ([dc8248ec6](https://github.com/powerhouse-inc/powerhouse/commit/dc8248ec6))

### ❤️ Thank You

- acaldas @acaldas

## 5.1.0-dev.21 (2025-12-13)

### 🚀 Features

- **codegen,vetra:** use ts morph codegen by default ([#2135](https://github.com/powerhouse-inc/powerhouse/pull/2135))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 5.1.0-dev.20 (2025-12-12)

### 🚀 Features

- **reactor-browsers:** added onErrors callback to dispatch method ([4824a0a10](https://github.com/powerhouse-inc/powerhouse/commit/4824a0a10))

### ❤️ Thank You

- acaldas @acaldas

## 5.1.0-dev.19 (2025-12-12)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 5.1.0-dev.18 (2025-12-11)

### 🚀 Features

- **codegen:** add versioned document model generation ([#2130](https://github.com/powerhouse-inc/powerhouse/pull/2130))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 5.1.0-dev.17 (2025-12-11)

### 🩹 Fixes

- **ph-cli:** auth with access-token ([df48be6e9](https://github.com/powerhouse-inc/powerhouse/commit/df48be6e9))

### ❤️ Thank You

- Frank

## 5.1.0-dev.16 (2025-12-11)

### 🚀 Features

- **ph-cli:** added access-token command ([e48181df6](https://github.com/powerhouse-inc/powerhouse/commit/e48181df6))
- **codegen:** update test data files ([143cb403f](https://github.com/powerhouse-inc/powerhouse/commit/143cb403f))
- **codegen:** update zod schema generation library ([#2129](https://github.com/powerhouse-inc/powerhouse/pull/2129))
- integrate visibility tools for remotes and pglite instance ([#2122](https://github.com/powerhouse-inc/powerhouse/pull/2122))
- **codegen:** add test data files for versioned document model codegen ([6a20c8b19](https://github.com/powerhouse-inc/powerhouse/commit/6a20c8b19))

### ❤️ Thank You

- Frank
- Guillermo Puente Sandoval @gpuente
- Ryan Wolhuter @ryanwolhuter
- ryanwolhuter @ryanwolhuter

## 5.1.0-dev.15 (2025-12-09)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 5.1.0-dev.14 (2025-12-08)

### 🚀 Features

- **connect, switchboard:** added healthcheck route ([9a0671113](https://github.com/powerhouse-inc/powerhouse/commit/9a0671113))
- **academy:** added docker build and publish workflow ([b17562994](https://github.com/powerhouse-inc/powerhouse/commit/b17562994))

### ❤️ Thank You

- Frank

## 5.1.0-dev.13 (2025-12-08)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 5.1.0-dev.12 (2025-12-08)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 5.1.0-dev.11 (2025-12-08)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 5.1.0-dev.10 (2025-12-06)

### 🚀 Features

- **design-system:** added remotes inspector and channel inspector components ([093896ebf](https://github.com/powerhouse-inc/powerhouse/commit/093896ebf))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 5.1.0-dev.9 (2025-12-05)

### 🩹 Fixes

- **renown:** small ui fixes and made connectcrypto and renown id available in hooks ([c06e17226](https://github.com/powerhouse-inc/powerhouse/commit/c06e17226))

### ❤️ Thank You

- Frank

## 5.1.0-dev.8 (2025-12-05)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 5.1.0-dev.7 (2025-12-04)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 5.1.0-dev.6 (2025-12-04)

### 🩹 Fixes

- **renown:** build issues ([1893c35a0](https://github.com/powerhouse-inc/powerhouse/commit/1893c35a0))

### ❤️ Thank You

- Frank

## 5.1.0-dev.5 (2025-12-04)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 5.1.0-dev.4 (2025-12-03)

### 🚀 Features

- **codegen,ph-cli:** add tsx code generator ([#2116](https://github.com/powerhouse-inc/powerhouse/pull/2116))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 5.1.0-dev.3 (2025-12-02)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 5.1.0-dev.2 (2025-12-02)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 5.1.0-dev.1 (2025-11-26)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 5.1.0-dev.0 (2025-11-20)

### 🚀 Features

- **codegen:** use ts morph to generate subgraphs index file ([#2108](https://github.com/powerhouse-inc/powerhouse/pull/2108))
- first pass web-sockets in subgraphs ([41b0aff7a](https://github.com/powerhouse-inc/powerhouse/commit/41b0aff7a))
- reactor gql subscriptions ([522d502ba](https://github.com/powerhouse-inc/powerhouse/commit/522d502ba))
- first pass web-sockets in subgraphs ([cf39dd0dc](https://github.com/powerhouse-inc/powerhouse/commit/cf39dd0dc))
- reactor gql subscriptions ([cb23eb953](https://github.com/powerhouse-inc/powerhouse/commit/cb23eb953))
- **codegen:** remove unused var ([c2f03d359](https://github.com/powerhouse-inc/powerhouse/commit/c2f03d359))
- **codegen:** add comments ([b43130230](https://github.com/powerhouse-inc/powerhouse/commit/b43130230))
- **codegen:** use ts morph for generating module export files ([d61029bc9](https://github.com/powerhouse-inc/powerhouse/commit/d61029bc9))
- spammy benchmarks ([bea3671a1](https://github.com/powerhouse-inc/powerhouse/commit/bea3671a1))
- **ph-cli:** ph migrate command ([#2099](https://github.com/powerhouse-inc/powerhouse/pull/2099))
- **connect,common,builder-tools:** optimize connect bundle chunks ([#2093](https://github.com/powerhouse-inc/powerhouse/pull/2093))
- **monorepo:** exit with error code if circular import found ([3ca6d3512](https://github.com/powerhouse-inc/powerhouse/commit/3ca6d3512))
- **connect:** do not use redundant dev deps ([2a847e944](https://github.com/powerhouse-inc/powerhouse/commit/2a847e944))
- **connect,builder-tools:** improve chunking ([c089c7678](https://github.com/powerhouse-inc/powerhouse/commit/c089c7678))
- **codegen,design-system:** update path for import connect components ([f8f387023](https://github.com/powerhouse-inc/powerhouse/commit/f8f387023))
- **monorepo:** add circular imports check in ci ([d6e46a869](https://github.com/powerhouse-inc/powerhouse/commit/d6e46a869))
- **design-system:** resolve remaining circular imports ([b82cc2e3c](https://github.com/powerhouse-inc/powerhouse/commit/b82cc2e3c))
- **ph-cli:** remove reactor-local command ([029e5db7d](https://github.com/powerhouse-inc/powerhouse/commit/029e5db7d))
- **codegen:** fix circular imports ([d9f2f40dc](https://github.com/powerhouse-inc/powerhouse/commit/d9f2f40dc))
- **vetra:** fix circular imports ([a513ad28a](https://github.com/powerhouse-inc/powerhouse/commit/a513ad28a))
- **document-drive:** fix circular imports ([f2db50c23](https://github.com/powerhouse-inc/powerhouse/commit/f2db50c23))
- **monorepo:** add check circular imports scripts ([d633b37c2](https://github.com/powerhouse-inc/powerhouse/commit/d633b37c2))
- **codegen:** add test artifact purge util functions ([#2081](https://github.com/powerhouse-inc/powerhouse/pull/2081))
- **connect:** remove circular imports ([a1632d41e](https://github.com/powerhouse-inc/powerhouse/commit/a1632d41e))
- switching to tinybench for benchmarks ([5b915e025](https://github.com/powerhouse-inc/powerhouse/commit/5b915e025))
- **codegen, vetra:** update codegen templates ([#2056](https://github.com/powerhouse-inc/powerhouse/pull/2056))
- create default vetra package document when ph vetra is started for a remote drive ([#2066](https://github.com/powerhouse-inc/powerhouse/pull/2066))
- added some broken tests that are in progress ([c92e1f057](https://github.com/powerhouse-inc/powerhouse/commit/c92e1f057))
- **ph-cmd, codegen:** allow specifying custom boilerplate branch to checkout on init ([cd50f8d38](https://github.com/powerhouse-inc/powerhouse/commit/cd50f8d38))
- enabled ph init --remote-drives and ph checkout commands ([#2057](https://github.com/powerhouse-inc/powerhouse/pull/2057))

### 🩹 Fixes

- ensure version.ts is generated before TypeScript compilation in CI ([dd49fdd4f](https://github.com/powerhouse-inc/powerhouse/commit/dd49fdd4f))
- **ph-cli,codegen:** lazy load migrate command ([fdeb859fa](https://github.com/powerhouse-inc/powerhouse/commit/fdeb859fa))
- **ph-cli:** added missing runtime dependencies ([da1b66e73](https://github.com/powerhouse-inc/powerhouse/commit/da1b66e73))
- **builder-tools:** use alias for self-reference import on ts instead of loading from dist ([b23b772c0](https://github.com/powerhouse-inc/powerhouse/commit/b23b772c0))
- **reactor-api,switchboard:** load local package by default and resolve self reference import on ts files ([2b2d29ba6](https://github.com/powerhouse-inc/powerhouse/commit/2b2d29ba6))
- **codegen:** remove shared types and enums from subgraph schema template ([8de6e6429](https://github.com/powerhouse-inc/powerhouse/commit/8de6e6429))
- **codegen:** include enums and schema types in subgraph schema ([#2092](https://github.com/powerhouse-inc/powerhouse/pull/2092))
- **codegen:** move read-pkg to runtime dependency ([939f01045](https://github.com/powerhouse-inc/powerhouse/commit/939f01045))
- **codegen:** run prettier programmatically ([23f948c4d](https://github.com/powerhouse-inc/powerhouse/commit/23f948c4d))
- try again with a pnpm upgrade ([ec081f743](https://github.com/powerhouse-inc/powerhouse/commit/ec081f743))
- trying a completely fresh lockfile ([c9888939a](https://github.com/powerhouse-inc/powerhouse/commit/c9888939a))
- make document model extension optional ([#2076](https://github.com/powerhouse-inc/powerhouse/pull/2076))
- **monorepo:** fix lockfile and test filter ([#2069](https://github.com/powerhouse-inc/powerhouse/pull/2069))
- update atlas packages ([fa174d00e](https://github.com/powerhouse-inc/powerhouse/commit/fa174d00e))
- publish docker prod workflow ([ab7c4e6cb](https://github.com/powerhouse-inc/powerhouse/commit/ab7c4e6cb))
- **ph-cmd, codegen:** always use tag instead of reserver argument --version ([802b0da83](https://github.com/powerhouse-inc/powerhouse/commit/802b0da83))
- **codegen:** disable custom directories promp by default ([a71a3d15a](https://github.com/powerhouse-inc/powerhouse/commit/a71a3d15a))
- **ph-cmd:** replace checkoutProject with cloneRepository and installDependencies functions ([506bcb6f0](https://github.com/powerhouse-inc/powerhouse/commit/506bcb6f0))

### ❤️ Thank You

- acaldas @acaldas
- Benjamin Jordan (@thegoldenmule)
- Frank
- Guillermo Puente @gpuente
- Guillermo Puente Sandoval @gpuente
- Ryan Wolhuter @ryanwolhuter
- ryanwolhuter @ryanwolhuter

## 4.1.0-dev.128 (2025-11-20)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.127 (2025-11-19)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.126 (2025-11-19)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.125 (2025-11-19)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.124 (2025-11-18)

### 🚀 Features

- **codegen:** use ts morph to generate subgraphs index file ([#2108](https://github.com/powerhouse-inc/powerhouse/pull/2108))
- first pass web-sockets in subgraphs ([41b0aff7a](https://github.com/powerhouse-inc/powerhouse/commit/41b0aff7a))
- reactor gql subscriptions ([522d502ba](https://github.com/powerhouse-inc/powerhouse/commit/522d502ba))
- first pass web-sockets in subgraphs ([cf39dd0dc](https://github.com/powerhouse-inc/powerhouse/commit/cf39dd0dc))
- reactor gql subscriptions ([cb23eb953](https://github.com/powerhouse-inc/powerhouse/commit/cb23eb953))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)
- Ryan Wolhuter @ryanwolhuter

## 4.1.0-dev.123 (2025-11-18)

### 🚀 Features

- **codegen:** remove unused var ([c2f03d359](https://github.com/powerhouse-inc/powerhouse/commit/c2f03d359))
- **codegen:** add comments ([b43130230](https://github.com/powerhouse-inc/powerhouse/commit/b43130230))
- **codegen:** use ts morph for generating module export files ([d61029bc9](https://github.com/powerhouse-inc/powerhouse/commit/d61029bc9))

### ❤️ Thank You

- ryanwolhuter

## 4.1.0-dev.122 (2025-11-18)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.121 (2025-11-17)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.120 (2025-11-17)

### 🩹 Fixes

- ensure version.ts is generated before TypeScript compilation in CI ([dd49fdd4f](https://github.com/powerhouse-inc/powerhouse/commit/dd49fdd4f))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 4.1.0-dev.119 (2025-11-15)

### 🚀 Features

- spammy benchmarks ([bea3671a1](https://github.com/powerhouse-inc/powerhouse/commit/bea3671a1))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)

## 4.1.0-dev.118 (2025-11-14)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.117 (2025-11-13)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.116 (2025-11-13)

### 🩹 Fixes

- **ph-cli,codegen:** lazy load migrate command ([fdeb859fa](https://github.com/powerhouse-inc/powerhouse/commit/fdeb859fa))
- **ph-cli:** added missing runtime dependencies ([da1b66e73](https://github.com/powerhouse-inc/powerhouse/commit/da1b66e73))

### ❤️ Thank You

- acaldas @acaldas

## 4.1.0-dev.115 (2025-11-13)

### 🚀 Features

- **ph-cli:** ph migrate command ([#2099](https://github.com/powerhouse-inc/powerhouse/pull/2099))

### 🩹 Fixes

- **builder-tools:** use alias for self-reference import on ts instead of loading from dist ([b23b772c0](https://github.com/powerhouse-inc/powerhouse/commit/b23b772c0))
- **reactor-api,switchboard:** load local package by default and resolve self reference import on ts files ([2b2d29ba6](https://github.com/powerhouse-inc/powerhouse/commit/2b2d29ba6))

### ❤️ Thank You

- acaldas @acaldas
- Ryan Wolhuter @ryanwolhuter

## 4.1.0-dev.114 (2025-11-13)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.113 (2025-11-12)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.112 (2025-11-12)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.111 (2025-11-12)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.110 (2025-11-11)

### 🚀 Features

- **connect,common,builder-tools:** optimize connect bundle chunks ([#2093](https://github.com/powerhouse-inc/powerhouse/pull/2093))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 4.1.0-dev.109 (2025-11-10)

### 🩹 Fixes

- **codegen:** remove shared types and enums from subgraph schema template ([8de6e6429](https://github.com/powerhouse-inc/powerhouse/commit/8de6e6429))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 4.1.0-dev.108 (2025-11-10)

### 🩹 Fixes

- **codegen:** include enums and schema types in subgraph schema ([#2092](https://github.com/powerhouse-inc/powerhouse/pull/2092))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 4.1.0-dev.107 (2025-11-10)

### 🚀 Features

- **monorepo:** exit with error code if circular import found ([3ca6d3512](https://github.com/powerhouse-inc/powerhouse/commit/3ca6d3512))
- **connect:** do not use redundant dev deps ([2a847e944](https://github.com/powerhouse-inc/powerhouse/commit/2a847e944))
- **connect,builder-tools:** improve chunking ([c089c7678](https://github.com/powerhouse-inc/powerhouse/commit/c089c7678))
- **codegen,design-system:** update path for import connect components ([f8f387023](https://github.com/powerhouse-inc/powerhouse/commit/f8f387023))
- **monorepo:** add circular imports check in ci ([d6e46a869](https://github.com/powerhouse-inc/powerhouse/commit/d6e46a869))
- **design-system:** resolve remaining circular imports ([b82cc2e3c](https://github.com/powerhouse-inc/powerhouse/commit/b82cc2e3c))
- **codegen:** fix circular imports ([d9f2f40dc](https://github.com/powerhouse-inc/powerhouse/commit/d9f2f40dc))
- **vetra:** fix circular imports ([a513ad28a](https://github.com/powerhouse-inc/powerhouse/commit/a513ad28a))
- **document-drive:** fix circular imports ([f2db50c23](https://github.com/powerhouse-inc/powerhouse/commit/f2db50c23))
- **monorepo:** add check circular imports scripts ([d633b37c2](https://github.com/powerhouse-inc/powerhouse/commit/d633b37c2))

### 🩹 Fixes

- publish docker prod workflow ([d701f8dc0](https://github.com/powerhouse-inc/powerhouse/commit/d701f8dc0))

### ❤️ Thank You

- Frank
- ryanwolhuter @ryanwolhuter

## 4.1.0-dev.106 (2025-11-10)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.105 (2025-11-08)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.104 (2025-11-07)

### 🚀 Features

- **ph-cli:** remove reactor-local command ([029e5db7d](https://github.com/powerhouse-inc/powerhouse/commit/029e5db7d))

### ❤️ Thank You

- acaldas @acaldas

## 4.1.0-dev.103 (2025-11-06)

### 🚀 Features

- **codegen:** add test artifact purge util functions ([#2081](https://github.com/powerhouse-inc/powerhouse/pull/2081))
- **connect:** remove circular imports ([a1632d41e](https://github.com/powerhouse-inc/powerhouse/commit/a1632d41e))

### 🩹 Fixes

- **codegen:** move read-pkg to runtime dependency ([939f01045](https://github.com/powerhouse-inc/powerhouse/commit/939f01045))
- **codegen:** run prettier programmatically ([23f948c4d](https://github.com/powerhouse-inc/powerhouse/commit/23f948c4d))

### ❤️ Thank You

- acaldas @acaldas
- Ryan Wolhuter @ryanwolhuter

## 4.1.0-dev.102 (2025-11-06)

### 🚀 Features

- switching to tinybench for benchmarks ([5b915e025](https://github.com/powerhouse-inc/powerhouse/commit/5b915e025))

### 🩹 Fixes

- try again with a pnpm upgrade ([ec081f743](https://github.com/powerhouse-inc/powerhouse/commit/ec081f743))
- trying a completely fresh lockfile ([c9888939a](https://github.com/powerhouse-inc/powerhouse/commit/c9888939a))
- update atlas packages ([fa174d00e](https://github.com/powerhouse-inc/powerhouse/commit/fa174d00e))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)

## 4.1.0-dev.101 (2025-11-05)

### 🚀 Features

- **codegen, vetra:** update codegen templates ([#2056](https://github.com/powerhouse-inc/powerhouse/pull/2056))

### 🩹 Fixes

- make document model extension optional ([#2076](https://github.com/powerhouse-inc/powerhouse/pull/2076))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente
- Ryan Wolhuter @ryanwolhuter

## 4.1.0-dev.100 (2025-11-04)

### 🚀 Features

- create default vetra package document when ph vetra is started for a remote drive ([#2066](https://github.com/powerhouse-inc/powerhouse/pull/2066))
- added some broken tests that are in progress ([c92e1f057](https://github.com/powerhouse-inc/powerhouse/commit/c92e1f057))

### 🩹 Fixes

- **monorepo:** fix lockfile and test filter ([#2069](https://github.com/powerhouse-inc/powerhouse/pull/2069))
- publish docker prod workflow ([ab7c4e6cb](https://github.com/powerhouse-inc/powerhouse/commit/ab7c4e6cb))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)
- Frank
- Guillermo Puente Sandoval @gpuente
- Ryan Wolhuter @ryanwolhuter

## 4.1.0-dev.99 (2025-10-31)

### 🚀 Features

- **ph-cmd, codegen:** allow specifying custom boilerplate branch to checkout on init ([cd50f8d38](https://github.com/powerhouse-inc/powerhouse/commit/cd50f8d38))

### 🩹 Fixes

- **ph-cmd, codegen:** always use tag instead of reserver argument --version ([802b0da83](https://github.com/powerhouse-inc/powerhouse/commit/802b0da83))
- **codegen:** disable custom directories promp by default ([a71a3d15a](https://github.com/powerhouse-inc/powerhouse/commit/a71a3d15a))

### ❤️ Thank You

- acaldas @acaldas

## 4.1.0-dev.98 (2025-10-31)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.97 (2025-10-30)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.96 (2025-10-30)

### 🩹 Fixes

- **ph-cmd:** replace checkoutProject with cloneRepository and installDependencies functions ([506bcb6f0](https://github.com/powerhouse-inc/powerhouse/commit/506bcb6f0))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 4.1.0-dev.95 (2025-10-30)

### 🚀 Features

- enabled ph init --remote-drives and ph checkout commands ([#2057](https://github.com/powerhouse-inc/powerhouse/pull/2057))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 4.1.0-dev.94 (2025-10-29)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.93 (2025-10-29)

### 🚀 Features

- first swing at a project to import these recorded operations ([41b139237](https://github.com/powerhouse-inc/powerhouse/commit/41b139237))

### 🩹 Fixes

- package link issues ([3415df513](https://github.com/powerhouse-inc/powerhouse/commit/3415df513))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)

## 4.1.0-dev.92 (2025-10-28)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.91 (2025-10-28)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.90 (2025-10-27)

### 🚀 Features

- **reactor-api:** updated apollo server to v5 ([66dffda7b](https://github.com/powerhouse-inc/powerhouse/commit/66dffda7b))

### 🩹 Fixes

- **codegen:** do not add doc state schema to subgraph ([811265356](https://github.com/powerhouse-inc/powerhouse/commit/811265356))
- **codegen:** handle empty allowedDocumentTypes with empty array instead of empty string element ([1f34c4984](https://github.com/powerhouse-inc/powerhouse/commit/1f34c4984))

### ❤️ Thank You

- acaldas
- Guillermo Puente

## 4.1.0-dev.89 (2025-10-24)

### 🚀 Features

- enabled DocumentToolbar in editor template ([e4ded7de6](https://github.com/powerhouse-inc/powerhouse/commit/e4ded7de6))

### 🩹 Fixes

- used fixed versions for codemirror dep ([183e487db](https://github.com/powerhouse-inc/powerhouse/commit/183e487db))

### ❤️ Thank You

- Guillermo Puente

## 4.1.0-dev.88 (2025-10-24)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.87 (2025-10-24)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.86 (2025-10-23)

### 🩹 Fixes

- **vetra:** added codegen debounce test and reduced logging ([bc360b8e0](https://github.com/powerhouse-inc/powerhouse/commit/bc360b8e0))

### ❤️ Thank You

- acaldas @acaldas

## 4.1.0-dev.85 (2025-10-22)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.84 (2025-10-22)

### 🚀 Features

- **connect,codegen:** move dropzone wrapper component to connect ([#2018](https://github.com/powerhouse-inc/powerhouse/pull/2018))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 4.1.0-dev.83 (2025-10-22)

### 🚀 Features

- **design-system,common:** update breadcrumbs and folder views ([#2011](https://github.com/powerhouse-inc/powerhouse/pull/2011))
- add automated tests for vetra features ([#1962](https://github.com/powerhouse-inc/powerhouse/pull/1962))

### 🩹 Fixes

- **codegen:** remove dispatch argument from reducer boilerplate ([047e2b473](https://github.com/powerhouse-inc/powerhouse/commit/047e2b473))
- **codegen:** removed no longer used arguments on generateProcessor ([c2fe33d53](https://github.com/powerhouse-inc/powerhouse/commit/c2fe33d53))
- **codegen:** do not import selected document models on relational db template ([9b1f79152](https://github.com/powerhouse-inc/powerhouse/commit/9b1f79152))
- **codegen:** inject processors factory export ([3f43413b1](https://github.com/powerhouse-inc/powerhouse/commit/3f43413b1))

### ❤️ Thank You

- acaldas @acaldas
- Guillermo Puente Sandoval @gpuente
- Ryan Wolhuter @ryanwolhuter

## 4.1.0-dev.82 (2025-10-21)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.81 (2025-10-21)

### 🚀 Features

- **vetra:** add set document types operation/action ([dcb59d1d9](https://github.com/powerhouse-inc/powerhouse/commit/dcb59d1d9))
- **reactor-browser:** remove catch all wildcard ([f09931a88](https://github.com/powerhouse-inc/powerhouse/commit/f09931a88))
- **reactor-browser:** add allowed document model modules hook ([d9fea4afc](https://github.com/powerhouse-inc/powerhouse/commit/d9fea4afc))
- **reactor-browser,connect,vetra:** simplify document types workflow ([e665914e9](https://github.com/powerhouse-inc/powerhouse/commit/e665914e9))
- **codegen:** update editor codegen templates ([6a32eb128](https://github.com/powerhouse-inc/powerhouse/commit/6a32eb128))
- **reactor-browser:** organize and deduplicate state hooks ([e0ad408e7](https://github.com/powerhouse-inc/powerhouse/commit/e0ad408e7))
- **codegen:** update templates ([2715fccca](https://github.com/powerhouse-inc/powerhouse/commit/2715fccca))
- **codegen:** update template ([f6cd6fa93](https://github.com/powerhouse-inc/powerhouse/commit/f6cd6fa93))
- **codegen:** add editor name codegen arg ([22334afb4](https://github.com/powerhouse-inc/powerhouse/commit/22334afb4))
- **reactor-browser,connect:** use new window function factory ([7886c284f](https://github.com/powerhouse-inc/powerhouse/commit/7886c284f))

### ❤️ Thank You

- ryanwolhuter @ryanwolhuter

## 4.1.0-dev.80 (2025-10-21)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.79 (2025-10-20)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.78 (2025-10-20)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.77 (2025-10-20)

### 🩹 Fixes

- add missing @openfeature/core peer dependency ([2c4a904b0](https://github.com/powerhouse-inc/powerhouse/commit/2c4a904b0))

### ❤️ Thank You

- acaldas @acaldas

## 4.1.0-dev.76 (2025-10-18)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.75 (2025-10-17)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.74 (2025-10-15)

### 🩹 Fixes

- **codegen:** update graphql dependency in package.json ([257f368ac](https://github.com/powerhouse-inc/powerhouse/commit/257f368ac))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 4.1.0-dev.73 (2025-10-15)

### 🚀 Features

- **renown:** added login button ([f109c7305](https://github.com/powerhouse-inc/powerhouse/commit/f109c7305))

### ❤️ Thank You

- Frank

## 4.1.0-dev.72 (2025-10-15)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.71 (2025-10-15)

### 🩹 Fixes

- **codegen:** update analytics processor imports to use in processor templates ([#1954](https://github.com/powerhouse-inc/powerhouse/pull/1954))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 4.1.0-dev.70 (2025-10-14)

### 🩹 Fixes

- broken templates, drive app styles, local state schema and validation ([#1941](https://github.com/powerhouse-inc/powerhouse/pull/1941))
- **codegen:** generate dm subgraphs ([a7be027f1](https://github.com/powerhouse-inc/powerhouse/commit/a7be027f1))

### ❤️ Thank You

- Frank
- Guillermo Puente Sandoval @gpuente

## 4.1.0-dev.69 (2025-10-11)

### 🩹 Fixes

- **codegen:** add /index.js to import path on templates ([37bc2e9ef](https://github.com/powerhouse-inc/powerhouse/commit/37bc2e9ef))

### ❤️ Thank You

- acaldas @acaldas

## 4.1.0-dev.68 (2025-10-11)

### 🚀 Features

- **vetra:** added read model to fetch vetra packages ([abb6d3742](https://github.com/powerhouse-inc/powerhouse/commit/abb6d3742))

### ❤️ Thank You

- Frank

## 4.1.0-dev.67 (2025-10-10)

### 🚀 Features

- **vetra:** add open button to Package Information section ([#1930](https://github.com/powerhouse-inc/powerhouse/pull/1930))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 4.1.0-dev.66 (2025-10-09)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.65 (2025-10-09)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.64 (2025-10-09)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.63 (2025-10-09)

### 🚀 Features

- update @electric-sql/pglite version ([fa3529328](https://github.com/powerhouse-inc/powerhouse/commit/fa3529328))

### ❤️ Thank You

- acaldas @acaldas

## 4.1.0-dev.62 (2025-10-08)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.61 (2025-10-08)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.60 (2025-10-08)

### 🚀 Features

- **vetra:** added read model to fetch vetra packages ([23c55364d](https://github.com/powerhouse-inc/powerhouse/commit/23c55364d))
- **monorepo:** use latest versions of react related deps ([#1905](https://github.com/powerhouse-inc/powerhouse/pull/1905))
- **monorepo:** remove global storybook installs ([#1903](https://github.com/powerhouse-inc/powerhouse/pull/1903))
- **monorepo:** update to react 19 ([#1902](https://github.com/powerhouse-inc/powerhouse/pull/1902))
- **vetra:** enabled HMR in dev mode ([8cf19757e](https://github.com/powerhouse-inc/powerhouse/commit/8cf19757e))
- **vetra:** new connect build setup on vetra ([8dd11a849](https://github.com/powerhouse-inc/powerhouse/commit/8dd11a849))
- **reactor-browser,codegen:** unify new and existing drive hooks ([7ed734b23](https://github.com/powerhouse-inc/powerhouse/commit/7ed734b23))
- **monorepo:** revert package versions ([8a1a02628](https://github.com/powerhouse-inc/powerhouse/commit/8a1a02628))
- **codegen:** fix index file code lost in merge ([ded0c91e5](https://github.com/powerhouse-inc/powerhouse/commit/ded0c91e5))
- **monorepo:** update eslint config ([ac97af97d](https://github.com/powerhouse-inc/powerhouse/commit/ac97af97d))
- adding feature flags to reactor-mcp ([fe4f2f683](https://github.com/powerhouse-inc/powerhouse/commit/fe4f2f683))
- stubbing out feature flag + reactor setup in connect and deleting unused code in reactor-browser ([793bbd7af](https://github.com/powerhouse-inc/powerhouse/commit/793bbd7af))
- syncing feature flag behavior between switchboard and reactor-local ([e45dc2bf7](https://github.com/powerhouse-inc/powerhouse/commit/e45dc2bf7))
- **codegen:** fix some type errors ([0f5eec72a](https://github.com/powerhouse-inc/powerhouse/commit/0f5eec72a))
- **codegen,reactor-browser:** drive boilerplate tweaks ([870180495](https://github.com/powerhouse-inc/powerhouse/commit/870180495))
- refactor DriveExplorer and FolderTree components to use unified node structure and Sidebar component ([64c69ce59](https://github.com/powerhouse-inc/powerhouse/commit/64c69ce59))
- drive boilerplate update ([aca241a83](https://github.com/powerhouse-inc/powerhouse/commit/aca241a83))
- **connect,reactor-browser:** remove drive context and use window for modals ([a9539202e](https://github.com/powerhouse-inc/powerhouse/commit/a9539202e))
- added initial pieces of the kysely operation store implementation ([3fbece162](https://github.com/powerhouse-inc/powerhouse/commit/3fbece162))
- removed props from document editor and updated boilerplate to use hook ([7f49e9070](https://github.com/powerhouse-inc/powerhouse/commit/7f49e9070))
- pass documentId to editor component and useDocumentOfModule for type safe retrieval ([7f0781ea0](https://github.com/powerhouse-inc/powerhouse/commit/7f0781ea0))
- **connect,builder-tools:** build rework ([#1871](https://github.com/powerhouse-inc/powerhouse/pull/1871))
- **codegen:** updated document editor boilerplate ([75cc0b9ff](https://github.com/powerhouse-inc/powerhouse/commit/75cc0b9ff))
- **codegen:** updated editor boilerplate with document state and example setName dispatch ([3e7c51cc3](https://github.com/powerhouse-inc/powerhouse/commit/3e7c51cc3))
- make EditorProps generic and added codegen tests ([ff5664adc](https://github.com/powerhouse-inc/powerhouse/commit/ff5664adc))
- restructure document model to avoid circular imports ([#1874](https://github.com/powerhouse-inc/powerhouse/pull/1874))

### 🩹 Fixes

- **builder-tools,codegen,reactor-browser,vetra:** better error handling on useSelectedDocumentOfType ([2c2d15e06](https://github.com/powerhouse-inc/powerhouse/commit/2c2d15e06))
- **codegen:** do not rely on global installation of prettier ([67076c5a5](https://github.com/powerhouse-inc/powerhouse/commit/67076c5a5))
- **codegen, document-model:** export actions object from document-model ([66c2b2b4b](https://github.com/powerhouse-inc/powerhouse/commit/66c2b2b4b))
- **codegen:** do not overwrite existing subgraphs ([b4b553441](https://github.com/powerhouse-inc/powerhouse/commit/b4b553441))
- **codegen:** support document-model on typemap ([43be2d482](https://github.com/powerhouse-inc/powerhouse/commit/43be2d482))

### ❤️ Thank You

- acaldas @acaldas
- Benjamin Jordan (@thegoldenmule)
- Frank
- Guillermo Puente @gpuente
- Ryan Wolhuter @ryanwolhuter
- ryanwolhuter @ryanwolhuter

## 4.1.0-dev.59 (2025-09-24)

### 🚀 Features

- **monorepo:** rename tsc to tsc:build ([c1385418b](https://github.com/powerhouse-inc/powerhouse/commit/c1385418b))

### 🩹 Fixes

- **builder-tools:** declare @storybook/preview-api dependency ([705ac8da1](https://github.com/powerhouse-inc/powerhouse/commit/705ac8da1))
- updating codegen ([5585bd012](https://github.com/powerhouse-inc/powerhouse/commit/5585bd012))
- part 2 of build fixes for module changes ([3000a13c3](https://github.com/powerhouse-inc/powerhouse/commit/3000a13c3))
- lots of type fixes for modules ([8f4cf02fe](https://github.com/powerhouse-inc/powerhouse/commit/8f4cf02fe))

### ❤️ Thank You

- acaldas @acaldas
- Benjamin Jordan (@thegoldenmule)
- ryanwolhuter @ryanwolhuter

## 4.1.0-dev.58 (2025-09-18)

### 🚀 Features

- adding feature flag to switchboard for controlling reactorv2 api ([4486c8a8d](https://github.com/powerhouse-inc/powerhouse/commit/4486c8a8d))

### 🩹 Fixes

- codegen package needs to copy before testing ([9115c7968](https://github.com/powerhouse-inc/powerhouse/commit/9115c7968))
- test fix for document-drive package ([40f4b6416](https://github.com/powerhouse-inc/powerhouse/commit/40f4b6416))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)

## 4.1.0-dev.57 (2025-09-17)

### 🚀 Features

- **monorepo:** empty commit to satisfy naming ([5aa18f417](https://github.com/powerhouse-inc/powerhouse/commit/5aa18f417))
- **monorepo:** merge main ([79f6472b1](https://github.com/powerhouse-inc/powerhouse/commit/79f6472b1))
- **monorepo:** update release branch workflow ([e9c221ab5](https://github.com/powerhouse-inc/powerhouse/commit/e9c221ab5))

### 🩹 Fixes

- **monorepo:** re-add nx js plugin ([d477a49d7](https://github.com/powerhouse-inc/powerhouse/commit/d477a49d7))
- **monorepo:** regenerate lockfile ([7811171ff](https://github.com/powerhouse-inc/powerhouse/commit/7811171ff))
- **monorepo:** linting and type checking ([#1776](https://github.com/powerhouse-inc/powerhouse/pull/1776))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter
- ryanwolhuter @ryanwolhuter

## 4.1.0-dev.56 (2025-09-17)

### 🚀 Features

- **codegen:** enable localStorage by default in withDropZone hoc ([9b105aae7](https://github.com/powerhouse-inc/powerhouse/commit/9b105aae7))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 4.1.0-dev.55 (2025-09-16)

### 🚀 Features

- enable supported document types for drag and drop feature ([#1860](https://github.com/powerhouse-inc/powerhouse/pull/1860))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 4.1.0-dev.54 (2025-09-16)

### 🚀 Features

- adding reactor client to subgraph args ([d0a8011e6](https://github.com/powerhouse-inc/powerhouse/commit/d0a8011e6))
- update app module state to support root documentTypes ([173127a5d](https://github.com/powerhouse-inc/powerhouse/commit/173127a5d))
- app module drag and drop files ([#1834](https://github.com/powerhouse-inc/powerhouse/pull/1834))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)
- Guillermo Puente Sandoval @gpuente

## 4.1.0-dev.53 (2025-09-13)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.52 (2025-09-12)

### 🩹 Fixes

- **connect-e2e:** fix failing tests ([88c3bea94](https://github.com/powerhouse-inc/powerhouse/commit/88c3bea94))

### ❤️ Thank You

- acaldas @acaldas

## 4.1.0-dev.51 (2025-09-11)

### 🚀 Features

- **codegen:** implement default error code generation from error names in PascalCase ([7554f3ede](https://github.com/powerhouse-inc/powerhouse/commit/7554f3ede))
- **reactor-api:** generate sdk ([ec107015c](https://github.com/powerhouse-inc/powerhouse/commit/ec107015c))
- **reactor-api:** initial gql codegen ([3db9e9778](https://github.com/powerhouse-inc/powerhouse/commit/3db9e9778))
- **monorepo:** make format consistent across ignores ([98469560f](https://github.com/powerhouse-inc/powerhouse/commit/98469560f))
- **monorepo:** use consistent separate type imports ([6fd4ac0f4](https://github.com/powerhouse-inc/powerhouse/commit/6fd4ac0f4))

### 🩹 Fixes

- annoyingly, you have to add ignores to the root eslint ([bb6d993bd](https://github.com/powerhouse-inc/powerhouse/commit/bb6d993bd))
- **docs:** improve document hooks documentation ([d05fcb835](https://github.com/powerhouse-inc/powerhouse/commit/d05fcb835))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)
- Callme-T
- Guillermo Puente @gpuente
- ryanwolhuter @ryanwolhuter

## 5.0.0-staging.9 (2025-09-09)

### 🩹 Fixes

- **codegen:** do not overwrite existing processors ([4c74b8c4d](https://github.com/powerhouse-inc/powerhouse/commit/4c74b8c4d))

### ❤️ Thank You

- Frank

## 5.0.0-staging.8 (2025-09-09)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 5.0.0-staging.7 (2025-09-09)

### 🩹 Fixes

- **reactor-api,reactor/browser:** update open in switchboard url ([f42897b29](https://github.com/powerhouse-inc/powerhouse/commit/f42897b29))

### ❤️ Thank You

- acaldas @acaldas

## 5.0.0-staging.6 (2025-09-08)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 5.0.0-staging.5 (2025-09-08)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 5.0.0-staging.4 (2025-09-08)

### 🩹 Fixes

- **reactor-api,reactor/browser:** update open in switchboard url ([f42897b29](https://github.com/powerhouse-inc/powerhouse/commit/f42897b29))

### ❤️ Thank You

- acaldas @acaldas

## 5.0.0-staging.3 (2025-09-08)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 5.0.0-staging.2 (2025-09-05)

### 🩹 Fixes

- **codegen:** remove .jsx imports ([880a98fe0](https://github.com/powerhouse-inc/powerhouse/commit/880a98fe0))
- **docs:** added zip redundancy to release notes ([3acfe1027](https://github.com/powerhouse-inc/powerhouse/commit/3acfe1027))

### ❤️ Thank You

- acaldas @acaldas
- Callme-T

## 5.0.0-staging.1 (2025-09-04)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.44 (2025-09-04)

### 🚀 Features

- **switchboard:** updated readme ([9659cf035](https://github.com/powerhouse-inc/powerhouse/commit/9659cf035))

### ❤️ Thank You

- Frank

## 4.1.0-dev.43 (2025-09-02)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.42 (2025-09-02)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.41 (2025-09-02)

### 🩹 Fixes

- **document-drive:** install openssl ([89f21529e](https://github.com/powerhouse-inc/powerhouse/commit/89f21529e))
- **document-drive:** prisma build ([7884368a2](https://github.com/powerhouse-inc/powerhouse/commit/7884368a2))
- **switchboard, connect:** fetch proper tag ([79a0bc967](https://github.com/powerhouse-inc/powerhouse/commit/79a0bc967))

### ❤️ Thank You

- Frank

## 4.1.0-dev.40 (2025-09-02)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.39 (2025-09-02)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.38 (2025-08-30)

### 🚀 Features

- gql-gen spec ([5bf2c7226](https://github.com/powerhouse-inc/powerhouse/commit/5bf2c7226))
- **reactor:** we have a reactor facade ([7a61e68ab](https://github.com/powerhouse-inc/powerhouse/commit/7a61e68ab))
- **reactor:** impstubbing out initial interface and types ([b74b194f9](https://github.com/powerhouse-inc/powerhouse/commit/b74b194f9))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)

## 4.1.0-dev.37 (2025-08-29)

### 🩹 Fixes

- enhance codegen processor reliability and error handling ([8baef31d6](https://github.com/powerhouse-inc/powerhouse/commit/8baef31d6))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 4.1.0-dev.36 (2025-08-28)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.35 (2025-08-27)

### 🩹 Fixes

- **codegen:** updating codegen with type fix ([3dc9b5f2d](https://github.com/powerhouse-inc/powerhouse/commit/3dc9b5f2d))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)

## 4.1.0-dev.34 (2025-08-26)

### 🩹 Fixes

- updated document editor templates ([470583a25](https://github.com/powerhouse-inc/powerhouse/commit/470583a25))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 4.1.0-dev.33 (2025-08-21)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.32 (2025-08-21)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.31 (2025-08-20)

### 🩹 Fixes

- **codegen:** document drive templates ([0561a1991](https://github.com/powerhouse-inc/powerhouse/commit/0561a1991))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 4.1.0-dev.30 (2025-08-20)

### 🩹 Fixes

- add additional tags ([4f0cf8658](https://github.com/powerhouse-inc/powerhouse/commit/4f0cf8658))

### ❤️ Thank You

- Frank

## 4.1.0-dev.29 (2025-08-20)

### 🩹 Fixes

- fetch tags :-) ([df0b7beba](https://github.com/powerhouse-inc/powerhouse/commit/df0b7beba))

### ❤️ Thank You

- Frank

## 4.1.0-dev.28 (2025-08-20)

### 🩹 Fixes

- removed metadata extraction from commit ([637960021](https://github.com/powerhouse-inc/powerhouse/commit/637960021))

### ❤️ Thank You

- Frank

## 4.1.0-dev.27 (2025-08-20)

### 🩹 Fixes

- extract metadata tags and labels for docker ([bb9c81ce7](https://github.com/powerhouse-inc/powerhouse/commit/bb9c81ce7))
- use github tag properly ([95ccff4b8](https://github.com/powerhouse-inc/powerhouse/commit/95ccff4b8))
- proper tag for docker images ([e73e10617](https://github.com/powerhouse-inc/powerhouse/commit/e73e10617))
- use patname secret instead of github token ([db9dfd5cd](https://github.com/powerhouse-inc/powerhouse/commit/db9dfd5cd))

### ❤️ Thank You

- Frank

## 4.1.0-dev.26 (2025-08-20)

### 🩹 Fixes

- docker deploy alternative approach ([2a5522cdc](https://github.com/powerhouse-inc/powerhouse/commit/2a5522cdc))

### ❤️ Thank You

- Frank

## 4.1.0-dev.25 (2025-08-20)

### 🩹 Fixes

- docker deploy ([b057a7cce](https://github.com/powerhouse-inc/powerhouse/commit/b057a7cce))

### ❤️ Thank You

- Frank

## 4.1.0-dev.24 (2025-08-20)

### 🚀 Features

- **codegen:** update templates ([d789b7a48](https://github.com/powerhouse-inc/powerhouse/commit/d789b7a48))
- **codegen:** add drive explorer template ([9c27219dc](https://github.com/powerhouse-inc/powerhouse/commit/9c27219dc))
- **connect,reactor-browser:** remove more old electron garbage ([5cd255568](https://github.com/powerhouse-inc/powerhouse/commit/5cd255568))
- **connect:** remove broken electron code ([3f28d6a46](https://github.com/powerhouse-inc/powerhouse/commit/3f28d6a46))
- **reactor-browser,connect,vetra:** move state hooks into reactor browser and eliminate redundant and dead code ([30fa16f1f](https://github.com/powerhouse-inc/powerhouse/commit/30fa16f1f))
- **connect,state,renown:** add state hook for renown ([5beb1252b](https://github.com/powerhouse-inc/powerhouse/commit/5beb1252b))
- **connect:** remove unused dep ([ef492bc7a](https://github.com/powerhouse-inc/powerhouse/commit/ef492bc7a))
- **connect,state,reactor-browser:** eliminate jotai ([53b1ab759](https://github.com/powerhouse-inc/powerhouse/commit/53b1ab759))
- **state:** rename to vetra packages ([c415b7dc2](https://github.com/powerhouse-inc/powerhouse/commit/c415b7dc2))
- **state:** use ph packages atoms ([6421fbeea](https://github.com/powerhouse-inc/powerhouse/commit/6421fbeea))

### 🩹 Fixes

- today claude taught me I could mock a package to fix circular references ([dcb83174c](https://github.com/powerhouse-inc/powerhouse/commit/dcb83174c))
- **vetra,reactor-browser,builder-tools:** use base state type ([0ed258c14](https://github.com/powerhouse-inc/powerhouse/commit/0ed258c14))
- **monorepo:** numerous build issues ([04349dd25](https://github.com/powerhouse-inc/powerhouse/commit/04349dd25))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)
- ryanwolhuter @ryanwolhuter

## 4.1.0-dev.23 (2025-08-19)

### 🩹 Fixes

- fix downstream consequences of getting rid of extended state ([2177d6e41](https://github.com/powerhouse-inc/powerhouse/commit/2177d6e41))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)

## 4.1.0-dev.22 (2025-08-15)

### 🩹 Fixes

- **vetra:** use app id in editor app ([#1767](https://github.com/powerhouse-inc/powerhouse/pull/1767))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 4.1.0-dev.21 (2025-08-15)

### 🚀 Features

- **vetra:** update manifest when new module is added ([#1766](https://github.com/powerhouse-inc/powerhouse/pull/1766))

### 🩹 Fixes

- fixed debug launch configuration now that source maps are in the proper locations ([c75d793ed](https://github.com/powerhouse-inc/powerhouse/commit/c75d793ed))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)
- Guillermo Puente Sandoval @gpuente

## 4.1.0-dev.20 (2025-08-15)

### 🚀 Features

- added app document to vetra package ([#1762](https://github.com/powerhouse-inc/powerhouse/pull/1762))

### 🩹 Fixes

- **codegen:** codegen update for operations change ([689df960c](https://github.com/powerhouse-inc/powerhouse/commit/689df960c))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)
- Guillermo Puente Sandoval @gpuente

## 4.1.0-dev.19 (2025-08-14)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.18 (2025-08-14)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.17 (2025-08-12)

### 🚀 Features

- refactor vetra command and remove vetra deps in connect and reactor ([#1753](https://github.com/powerhouse-inc/powerhouse/pull/1753))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 4.1.0-dev.16 (2025-08-12)

### 🚀 Features

- **codegen:** deduplicate operation errors and import them automatically with ts-morph ([e813b22b4](https://github.com/powerhouse-inc/powerhouse/commit/e813b22b4))

### 🩹 Fixes

- **codegen:** Unexpected BlockString ([00a31bba5](https://github.com/powerhouse-inc/powerhouse/commit/00a31bba5))

### ❤️ Thank You

- acaldas @acaldas
- Frank

## 4.1.0-dev.15 (2025-08-12)

### 🚀 Features

- **reactor-mcp,reactor-api,reactor-local,switchboard,ph-cli:** run mcp on express app ([d51fa590e](https://github.com/powerhouse-inc/powerhouse/commit/d51fa590e))

### ❤️ Thank You

- acaldas @acaldas

## 4.1.0-dev.14 (2025-08-11)

### 🚀 Features

- update document engineering dep ([54dcee90d](https://github.com/powerhouse-inc/powerhouse/commit/54dcee90d))

### ❤️ Thank You

- acaldas @acaldas

## 4.1.0-dev.13 (2025-08-09)

### 🚀 Features

- **codegen,ph-cli:** add reducer code on codegen if it is set and allow --force option to overwrite reducers ([12751a8f5](https://github.com/powerhouse-inc/powerhouse/commit/12751a8f5))

### ❤️ Thank You

- acaldas @acaldas

## 4.1.0-dev.12 (2025-08-08)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.11 (2025-08-07)

### 🚀 Features

- **switchboard,reactor-local,reactor-api:** moved vite loader to reactor-api package ([c84f0a2a3](https://github.com/powerhouse-inc/powerhouse/commit/c84f0a2a3))
- vetra package documents and app integration ([0e4053302](https://github.com/powerhouse-inc/powerhouse/commit/0e4053302))
- **vetra:** added vetra drive editor ([4ebafd143](https://github.com/powerhouse-inc/powerhouse/commit/4ebafd143))
- **codegen:** implement generateManifest function for creating and updating Powerhouse manifests ([27b2f5650](https://github.com/powerhouse-inc/powerhouse/commit/27b2f5650))
- integrate package documents into reactor system ([939fe8e80](https://github.com/powerhouse-inc/powerhouse/commit/939fe8e80))
- **connect:** integrate Vetra package documents and editors ([2ecb9bd15](https://github.com/powerhouse-inc/powerhouse/commit/2ecb9bd15))

### ❤️ Thank You

- acaldas @acaldas
- Guillermo Puente @gpuente
- Guillermo Puente Sandoval @gpuente

## 4.1.0-dev.10 (2025-08-07)

### 🚀 Features

- **builder-tools,codegen,design-system,reactor-api:** updated document-engineering version ([e74068b43](https://github.com/powerhouse-inc/powerhouse/commit/e74068b43))

### ❤️ Thank You

- acaldas @acaldas

## 4.1.0-dev.9 (2025-08-07)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.8 (2025-08-06)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.7 (2025-08-06)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.6 (2025-08-06)

### 🚀 Features

- **reactor-mcp:** load local document models and reload when they change ([0408a017c](https://github.com/powerhouse-inc/powerhouse/commit/0408a017c))
- **reactor-local,reactor-api,document-drive:** reload local document models when they change ([5d9af3951](https://github.com/powerhouse-inc/powerhouse/commit/5d9af3951))
- **codegen:** added generation of document model subgraphs to vetra processor ([0efa4b56e](https://github.com/powerhouse-inc/powerhouse/commit/0efa4b56e))

### 🩹 Fixes

- **codegen:** added driveId to getDocuments Query ([7e84ce2df](https://github.com/powerhouse-inc/powerhouse/commit/7e84ce2df))

### ❤️ Thank You

- acaldas @acaldas
- Frank

## 4.1.0-dev.5 (2025-08-05)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.1.0-dev.4 (2025-08-02)

### 🚀 Features

- ts morph integration ([#1729](https://github.com/powerhouse-inc/powerhouse/pull/1729))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 4.1.0-dev.3 (2025-08-01)

### 🚀 Features

- **reactor-mcp:** setup of modular reactor tools ([ceab98b08](https://github.com/powerhouse-inc/powerhouse/commit/ceab98b08))

### 🩹 Fixes

- **codegen:** generate actions and documents without the third type parameter ([4bf98510c](https://github.com/powerhouse-inc/powerhouse/commit/4bf98510c))

### ❤️ Thank You

- acaldas @acaldas
- Benjamin Jordan (@thegoldenmule)

## 4.1.0-dev.2 (2025-07-31)

### 🚀 Features

- **reactor-mcp,document/model:** initial implementation of reactor mcp ([4eaab9ab0](https://github.com/powerhouse-inc/powerhouse/commit/4eaab9ab0))

### 🩹 Fixes

- linter issues ([e55a16456](https://github.com/powerhouse-inc/powerhouse/commit/e55a16456))
- remove operation scope from codegen output ([3127fd20d](https://github.com/powerhouse-inc/powerhouse/commit/3127fd20d))

### ❤️ Thank You

- acaldas @acaldas
- Benjamin Jordan (@thegoldenmule)

## 4.1.0-dev.1 (2025-07-29)

### 🚀 Features

- added vetra command and vetra project ([#1713](https://github.com/powerhouse-inc/powerhouse/pull/1713))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 4.0.0-staging.8 (2025-07-29)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 4.0.0-staging.7 (2025-07-26)

### 🚀 Features

- **state:** make all atom states derivative ([68a4bfece](https://github.com/powerhouse-inc/powerhouse/commit/68a4bfece))

### ❤️ Thank You

- ryanwolhuter @ryanwolhuter

## 4.0.0-staging.6 (2025-07-25)

### 🚀 Features

- **connect:** remove unused dep ([00d3f68c0](https://github.com/powerhouse-inc/powerhouse/commit/00d3f68c0))
- **state:** use reactor on window object ([40321826e](https://github.com/powerhouse-inc/powerhouse/commit/40321826e))
- **state:** add state package reference to monorepo tsconfig ([93de86073](https://github.com/powerhouse-inc/powerhouse/commit/93de86073))
- **state:** remove unused deps ([d681fff7a](https://github.com/powerhouse-inc/powerhouse/commit/d681fff7a))
- **state:** remove jotai optics dep ([dfc955a82](https://github.com/powerhouse-inc/powerhouse/commit/dfc955a82))
- **common:** add storybook react dev dep ([61404f414](https://github.com/powerhouse-inc/powerhouse/commit/61404f414))
- **common:** install storybook types ([c4d45bb7c](https://github.com/powerhouse-inc/powerhouse/commit/c4d45bb7c))
- **connect:** use new hooks ([93a9eccfa](https://github.com/powerhouse-inc/powerhouse/commit/93a9eccfa))
- **state:** move state code to own package ([605bd5d75](https://github.com/powerhouse-inc/powerhouse/commit/605bd5d75))
- support initial strand without operations ([46698d2ff](https://github.com/powerhouse-inc/powerhouse/commit/46698d2ff))
- **document-drive:** removed drive id where possible ([adcedc4f0](https://github.com/powerhouse-inc/powerhouse/commit/adcedc4f0))

### 🩹 Fixes

- **document-drive:** added deprecation warnings and release notes ([dbc86d172](https://github.com/powerhouse-inc/powerhouse/commit/dbc86d172))
- **common:** update storybook story type ([a84550281](https://github.com/powerhouse-inc/powerhouse/commit/a84550281))

### ❤️ Thank You

- acaldas @acaldas
- ryanwolhuter @ryanwolhuter

## 3.3.0-dev.19 (2025-07-25)

### 🚀 Features

- **connect:** remove unused dep ([00d3f68c0](https://github.com/powerhouse-inc/powerhouse/commit/00d3f68c0))
- **state:** use reactor on window object ([40321826e](https://github.com/powerhouse-inc/powerhouse/commit/40321826e))
- **state:** add state package reference to monorepo tsconfig ([93de86073](https://github.com/powerhouse-inc/powerhouse/commit/93de86073))
- **state:** remove unused deps ([d681fff7a](https://github.com/powerhouse-inc/powerhouse/commit/d681fff7a))
- **state:** remove jotai optics dep ([dfc955a82](https://github.com/powerhouse-inc/powerhouse/commit/dfc955a82))
- **common:** add storybook react dev dep ([61404f414](https://github.com/powerhouse-inc/powerhouse/commit/61404f414))
- **common:** install storybook types ([c4d45bb7c](https://github.com/powerhouse-inc/powerhouse/commit/c4d45bb7c))
- **connect:** use new hooks ([93a9eccfa](https://github.com/powerhouse-inc/powerhouse/commit/93a9eccfa))
- **state:** move state code to own package ([605bd5d75](https://github.com/powerhouse-inc/powerhouse/commit/605bd5d75))
- support initial strand without operations ([46698d2ff](https://github.com/powerhouse-inc/powerhouse/commit/46698d2ff))
- **document-drive:** removed drive id where possible ([adcedc4f0](https://github.com/powerhouse-inc/powerhouse/commit/adcedc4f0))

### 🩹 Fixes

- **document-drive:** added deprecation warnings and release notes ([dbc86d172](https://github.com/powerhouse-inc/powerhouse/commit/dbc86d172))
- **common:** update storybook story type ([a84550281](https://github.com/powerhouse-inc/powerhouse/commit/a84550281))

### ❤️ Thank You

- acaldas @acaldas
- ryanwolhuter @ryanwolhuter

## 3.3.0-dev.18 (2025-07-24)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 3.3.0-dev.17 (2025-07-23)

### 🩹 Fixes

- **codegen:** revert changes to resolvers template ([b96a7b899](https://github.com/powerhouse-inc/powerhouse/commit/b96a7b899))
- update release notes ([f1b6a8e71](https://github.com/powerhouse-inc/powerhouse/commit/f1b6a8e71))
- add release notes on correct branch ([a2d60a537](https://github.com/powerhouse-inc/powerhouse/commit/a2d60a537))

### ❤️ Thank You

- acaldas
- Callme-T

## 3.3.0-dev.16 (2025-07-22)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 3.3.0-dev.15 (2025-07-17)

### 🩹 Fixes

- **codegen:** updated processor factory to handle async processor factories ([8a562d95a](https://github.com/powerhouse-inc/powerhouse/commit/8a562d95a))
- **codegen:** updated subgraph template to deal with undefined return on getDocument ([7b2862a91](https://github.com/powerhouse-inc/powerhouse/commit/7b2862a91))

### ❤️ Thank You

- acaldas

## 3.3.0-dev.14 (2025-07-17)

### 🩹 Fixes

- **codegen:** renamed folder to relationalDb ([42fb0ddff](https://github.com/powerhouse-inc/powerhouse/commit/42fb0ddff))
- **codegen:** run schema codegen without requiring kysely-pglite to be a direct dependency ([e9d901e00](https://github.com/powerhouse-inc/powerhouse/commit/e9d901e00))

### ❤️ Thank You

- acaldas @acaldas
- Frank

## 3.3.0-dev.13 (2025-07-17)

### 🚀 Features

- **codegen,document-drive:** refactored relational processor namespace methods and updated related codegen templates ([00d4c4e87](https://github.com/powerhouse-inc/powerhouse/commit/00d4c4e87))

### ❤️ Thank You

- acaldas @acaldas

## 3.3.0-dev.12 (2025-07-17)

### 🚀 Features

- **reactor-api,reactor-browser,document-drive,codegen,connect:** operation to relationalDb renaming, relational db type improvements, added namespace methods to IRelationalDb ([fd35c3500](https://github.com/powerhouse-inc/powerhouse/commit/fd35c3500))

### 🩹 Fixes

- **document-drive:** use lowercase letters when hashing relational processor namespace ([87c7944d3](https://github.com/powerhouse-inc/powerhouse/commit/87c7944d3))

### ❤️ Thank You

- acaldas @acaldas

## 3.3.0-dev.11 (2025-07-16)

### 🚀 Features

- **document-drive,codegen:** updated operational processor factory ([39630bfd4](https://github.com/powerhouse-inc/powerhouse/commit/39630bfd4))
- **codegen,document-drive,reactor-api:** use namespaces per drive and operational processor ([9f2280929](https://github.com/powerhouse-inc/powerhouse/commit/9f2280929))

### ❤️ Thank You

- acaldas @acaldas

## 3.3.0-dev.10 (2025-07-15)

### 🩹 Fixes

- **codegen:** remove sucrase dependency and update schema gen ([9d3efd2ec](https://github.com/powerhouse-inc/powerhouse/commit/9d3efd2ec))

### ❤️ Thank You

- Guillermo Puente

## 3.3.0-dev.9 (2025-07-10)

### 🩹 Fixes

- force release ([8185a3b37](https://github.com/powerhouse-inc/powerhouse/commit/8185a3b37))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 3.3.0-dev.8 (2025-07-10)

### 🩹 Fixes

- **codegen:** fix broken test ([4135c4174](https://github.com/powerhouse-inc/powerhouse/commit/4135c4174))
- **codegen:** update codegen with new header changes ([a933f1829](https://github.com/powerhouse-inc/powerhouse/commit/a933f1829))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 3.3.0-dev.7 (2025-07-10)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 3.3.0-dev.6 (2025-07-10)

### 🚀 Features

- **codegen:** support loading migration typescript file ([d3cc1957b](https://github.com/powerhouse-inc/powerhouse/commit/d3cc1957b))

### 🩹 Fixes

- **codegen,ph-cli:** make schema-file optional and updated generate help text ([adad303a8](https://github.com/powerhouse-inc/powerhouse/commit/adad303a8))
- **codegen:** use inmemory pglite instance to generate db schema types ([93b075965](https://github.com/powerhouse-inc/powerhouse/commit/93b075965))
- **codegen:** replaced kysely with OperationalStore ([b8def2efd](https://github.com/powerhouse-inc/powerhouse/commit/b8def2efd))

### ❤️ Thank You

- acaldas
- Frank

## 3.3.0-dev.5 (2025-07-09)

### 🩹 Fixes

- **codegen:** proper import path for document types ([11352d4ae](https://github.com/powerhouse-inc/powerhouse/commit/11352d4ae))

### ❤️ Thank You

- Frank

## 3.3.0-dev.4 (2025-07-09)

### 🚀 Features

- **codegen,ph-cli:** added generate schema command ([9a5e921fb](https://github.com/powerhouse-inc/powerhouse/commit/9a5e921fb))
- **document-drive:** initial work on BaseOperationalProcessor ([40fe0ec2f](https://github.com/powerhouse-inc/powerhouse/commit/40fe0ec2f))

### 🩹 Fixes

- **codegen:** schema generation ([378a666b2](https://github.com/powerhouse-inc/powerhouse/commit/378a666b2))
- **codegen:** imports and instantiation ([37e6ae9ab](https://github.com/powerhouse-inc/powerhouse/commit/37e6ae9ab))
- **reactor-api, reactor-local:** build issues ([927192aff](https://github.com/powerhouse-inc/powerhouse/commit/927192aff))

### ❤️ Thank You

- acaldas
- Frank

## 3.3.0-dev.3 (2025-07-08)

### 🚀 Features

- added operational hooks and utils in reactor-browser ([216f7d03d](https://github.com/powerhouse-inc/powerhouse/commit/216f7d03d))

### ❤️ Thank You

- acaldas

## 3.3.0-dev.2 (2025-07-05)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 3.3.0-dev.1 (2025-07-04)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 3.3.0-dev.0 (2025-07-02)

### 🚀 Features

- **connect:** use atom store and provider from state library ([28f646636](https://github.com/powerhouse-inc/powerhouse/commit/28f646636))
- added drive analytics processor ([#1607](https://github.com/powerhouse-inc/powerhouse/pull/1607))

### 🩹 Fixes

- fix build ([c0cd6988d](https://github.com/powerhouse-inc/powerhouse/commit/c0cd6988d))
- nx should ignore this specific dependency issue, as it's just tests ([693cca500](https://github.com/powerhouse-inc/powerhouse/commit/693cca500))
- updated processor generator and added codegen test for it ([6af3bbcf7](https://github.com/powerhouse-inc/powerhouse/commit/6af3bbcf7))
- fixing deprecated it usage ([e9d3bd4d8](https://github.com/powerhouse-inc/powerhouse/commit/e9d3bd4d8))
- whoops, remove debug compile error ([40f1cc331](https://github.com/powerhouse-inc/powerhouse/commit/40f1cc331))
- added test to generate and compile a generated document-model ([17bbca3bb](https://github.com/powerhouse-inc/powerhouse/commit/17bbca3bb))
- adding a test for generating doc models, fixing a couple small pieces ([5f2edc53a](https://github.com/powerhouse-inc/powerhouse/commit/5f2edc53a))
- updated document-engineering ver ([3522179d6](https://github.com/powerhouse-inc/powerhouse/commit/3522179d6))
- updated atoms with header changes ([2b557197a](https://github.com/powerhouse-inc/powerhouse/commit/2b557197a))

### ❤️ Thank You

- acaldas @acaldas
- Benjamin Jordan (@thegoldenmule)
- Guillermo Puente @gpuente
- Guillermo Puente Sandoval @gpuente
- ryanwolhuter @ryanwolhuter

## 3.2.0-dev.9 (2025-07-02)

### 🩹 Fixes

- nx should ignore this specific dependency issue, as it's just tests ([693cca500](https://github.com/powerhouse-inc/powerhouse/commit/693cca500))
- updated processor generator and added codegen test for it ([6af3bbcf7](https://github.com/powerhouse-inc/powerhouse/commit/6af3bbcf7))
- fixing deprecated it usage ([e9d3bd4d8](https://github.com/powerhouse-inc/powerhouse/commit/e9d3bd4d8))
- whoops, remove debug compile error ([40f1cc331](https://github.com/powerhouse-inc/powerhouse/commit/40f1cc331))
- added test to generate and compile a generated document-model ([17bbca3bb](https://github.com/powerhouse-inc/powerhouse/commit/17bbca3bb))
- adding a test for generating doc models, fixing a couple small pieces ([5f2edc53a](https://github.com/powerhouse-inc/powerhouse/commit/5f2edc53a))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)

## 3.2.0-dev.8 (2025-07-01)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 3.2.0-dev.7 (2025-06-28)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 3.2.0-dev.6 (2025-06-27)

### 🚀 Features

- **connect:** use atom store and provider from state library ([28f646636](https://github.com/powerhouse-inc/powerhouse/commit/28f646636))
- added drive analytics processor ([#1607](https://github.com/powerhouse-inc/powerhouse/pull/1607))

### 🩹 Fixes

- updated document-engineering ver ([3522179d6](https://github.com/powerhouse-inc/powerhouse/commit/3522179d6))
- updated atoms with header changes ([2b557197a](https://github.com/powerhouse-inc/powerhouse/commit/2b557197a))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)
- Guillermo Puente
- Guillermo Puente Sandoval
- ryanwolhuter

## 3.2.0-dev.5 (2025-06-26)

### 🚀 Features

- **common:** add atoms library ([dbc8e8b44](https://github.com/powerhouse-inc/powerhouse/commit/dbc8e8b44))

### 🩹 Fixes

- **codegen:** update snapshot ([f77a6c03c](https://github.com/powerhouse-inc/powerhouse/commit/f77a6c03c))
- **connect,codegen,common,reactor-browser:** fix analytics query subscription ([6e9729739](https://github.com/powerhouse-inc/powerhouse/commit/6e9729739))

### ❤️ Thank You

- acaldas
- Guillermo Puente
- ryanwolhuter

## 3.2.0-dev.4 (2025-06-25)

### 🚀 Features

- added drive analytics processor ([#1607](https://github.com/powerhouse-inc/powerhouse/pull/1607))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 3.2.0-dev.3 (2025-06-24)

### 🩹 Fixes

- **connect, builder-tools:** disable external packages in dev mode ([e13243874](https://github.com/powerhouse-inc/powerhouse/commit/e13243874))

### ❤️ Thank You

- acaldas

## 3.2.0-dev.2 (2025-06-20)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 3.2.0-dev.1 (2025-06-19)

### 🩹 Fixes

- **connect,builder-tools:** support base paths without ending slash ([1ee6d9d9f](https://github.com/powerhouse-inc/powerhouse/commit/1ee6d9d9f))

### ❤️ Thank You

- acaldas @acaldas

## 3.2.0-dev.0 (2025-06-18)

### 🚀 Features

- use document model subgraph when clicking on switchboard url button ([24cf6ad94](https://github.com/powerhouse-inc/powerhouse/commit/24cf6ad94))

### ❤️ Thank You

- acaldas @acaldas

## 2.5.0-dev.41 (2025-06-18)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 2.5.0-dev.40 (2025-06-18)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 2.5.0-dev.39 (2025-06-18)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 2.5.0-dev.38 (2025-06-18)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 2.5.0-dev.37 (2025-06-18)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 2.5.0-dev.36 (2025-06-18)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 2.5.0-dev.35 (2025-06-18)

### 🩹 Fixes

- **codegen:** removed stray import ([539cd017d](https://github.com/powerhouse-inc/powerhouse/commit/539cd017d))

### ❤️ Thank You

- acaldas @acaldas

## 2.5.0-dev.34 (2025-06-18)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 2.5.0-dev.33 (2025-06-18)

### 🩹 Fixes

- deploy not on push to main ([63eef7020](https://github.com/powerhouse-inc/powerhouse/commit/63eef7020))
- deploy powerhouse to available environments ([a45859a22](https://github.com/powerhouse-inc/powerhouse/commit/a45859a22))

### ❤️ Thank You

- Frank

## 2.5.0-dev.32 (2025-06-18)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 2.5.0-dev.31 (2025-06-18)

### 🚀 Features

- **reactor:** initial event-bus implementation with tests and benchmarks ([ef5b3c42e](https://github.com/powerhouse-inc/powerhouse/commit/ef5b3c42e))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)

## 2.5.0-dev.30 (2025-06-17)

### 🩹 Fixes

- **codegen:** remove unnecessary docId from subgraph resolvers ([7217cd2d9](https://github.com/powerhouse-inc/powerhouse/commit/7217cd2d9))
- **connect:** set proper tag on docker build ([598c1b3fb](https://github.com/powerhouse-inc/powerhouse/commit/598c1b3fb))

### ❤️ Thank You

- Frank

## 2.5.0-dev.29 (2025-06-17)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 2.5.0-dev.28 (2025-06-16)

### 🚀 Features

- add app skeleton to html at build time ([1882bb820](https://github.com/powerhouse-inc/powerhouse/commit/1882bb820))

### 🔥 Performance

- bundle and accessibility improvements ([94ef22345](https://github.com/powerhouse-inc/powerhouse/commit/94ef22345))

### ❤️ Thank You

- acaldas

## 2.5.0-dev.27 (2025-06-16)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 2.5.0-dev.26 (2025-06-16)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 2.5.0-dev.25 (2025-06-13)

### 🚀 Features

- start dependent services with switchboard ([188c82c6a](https://github.com/powerhouse-inc/powerhouse/commit/188c82c6a))

### 🩹 Fixes

- **docker:** request write permissions ([29d4d3fd7](https://github.com/powerhouse-inc/powerhouse/commit/29d4d3fd7))

### ❤️ Thank You

- Frank

## 2.5.0-dev.24 (2025-06-13)

### 🚀 Features

- added hostnames in docker compose ([a590eea17](https://github.com/powerhouse-inc/powerhouse/commit/a590eea17))
- **docker-compose:** work with published images ([9f31b70fb](https://github.com/powerhouse-inc/powerhouse/commit/9f31b70fb))
- **ci:** build and publish docker images on newly created tags ([ee930c4a4](https://github.com/powerhouse-inc/powerhouse/commit/ee930c4a4))

### ❤️ Thank You

- Frank

## 2.5.0-dev.23 (2025-06-13)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 2.5.0-dev.22 (2025-06-13)

### 🩹 Fixes

- **ci:** set proper tags for docker images ([3cab91969](https://github.com/powerhouse-inc/powerhouse/commit/3cab91969))
- **ci:** connect deployment ([8ac8e423b](https://github.com/powerhouse-inc/powerhouse/commit/8ac8e423b))

### ❤️ Thank You

- Frank

## 2.5.0-dev.21 (2025-06-12)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 2.5.0-dev.20 (2025-06-12)

### 🚀 Features

- **codegen:** updated editor template ([e2d654238](https://github.com/powerhouse-inc/powerhouse/commit/e2d654238))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 2.5.0-dev.19 (2025-06-12)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 2.5.0-dev.18 (2025-06-12)

### 🚀 Features

- added docker publish workflow ([adf65ef8a](https://github.com/powerhouse-inc/powerhouse/commit/adf65ef8a))

### ❤️ Thank You

- Frank

## 2.5.0-dev.17 (2025-06-12)

### 🚀 Features

- show app skeleton while loading and accessibility fixes ([4f96e2472](https://github.com/powerhouse-inc/powerhouse/commit/4f96e2472))

### ❤️ Thank You

- acaldas @acaldas

## 2.5.0-dev.16 (2025-06-11)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 2.5.0-dev.15 (2025-06-11)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 2.5.0-dev.14 (2025-06-10)

### 🚀 Features

- improved analytics frontend integration ([269aed50c](https://github.com/powerhouse-inc/powerhouse/commit/269aed50c))

### ❤️ Thank You

- acaldas @acaldas

## 2.5.0-dev.13 (2025-06-10)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 2.5.0-dev.12 (2025-06-10)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 2.5.0-dev.11 (2025-06-07)

### 🚀 Features

- **connect:** updated diff-analyzer processor ([ce5d1219f](https://github.com/powerhouse-inc/powerhouse/commit/ce5d1219f))

### ❤️ Thank You

- acaldas @acaldas

## 2.5.0-dev.10 (2025-06-06)

### 🚀 Features

- run analytics db on web worker ([ecf79575f](https://github.com/powerhouse-inc/powerhouse/commit/ecf79575f))

### ❤️ Thank You

- acaldas

## 2.5.0-dev.9 (2025-06-05)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 2.5.0-dev.8 (2025-06-05)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 2.5.0-dev.7 (2025-06-05)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 2.5.0-dev.6 (2025-06-05)

### 🩹 Fixes

- set node 22 in release branch workflow ([b33681938](https://github.com/powerhouse-inc/powerhouse/commit/b33681938))

### ❤️ Thank You

- Frank

## 2.5.0-dev.5 (2025-06-05)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 2.5.0-dev.4 (2025-06-05)

### 🩹 Fixes

- **builder-tools:** move esbuild dev dep to deps ([baa22be6f](https://github.com/powerhouse-inc/powerhouse/commit/baa22be6f))

### ❤️ Thank You

- ryanwolhuter @ryanwolhuter

## 2.5.0-dev.3 (2025-06-05)

### 🚀 Features

- **builder-tools:** add node polyfills esbuild plugin for connect build ([43dd16b4d](https://github.com/powerhouse-inc/powerhouse/commit/43dd16b4d))

### ❤️ Thank You

- ryanwolhuter

## 2.5.0-dev.2 (2025-06-05)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 2.5.0-dev.1 (2025-06-05)

This was a version bump only for @powerhousedao/codegen to align it with other projects, there were no code changes.

## 2.5.0-dev.0 (2025-06-04)

### 🚀 Features

- **academy:** centralize husky & auto-update cli docs ([8c92e0bb1](https://github.com/powerhouse-inc/powerhouse/commit/8c92e0bb1))
- **ph-cli:** added setup-service command ([dfa082aa6](https://github.com/powerhouse-inc/powerhouse/commit/dfa082aa6))
- **scripts:** updated setup scripts ([9f7fa7644](https://github.com/powerhouse-inc/powerhouse/commit/9f7fa7644))
- enforce conventional commits ([faa49da40](https://github.com/powerhouse-inc/powerhouse/commit/faa49da40))
- removed scalars package ([d6f7059a7](https://github.com/powerhouse-inc/powerhouse/commit/d6f7059a7))
- enabled switchboard command ([5a9c467bf](https://github.com/powerhouse-inc/powerhouse/commit/5a9c467bf))
- removed scalars dependencies ([596aedbd5](https://github.com/powerhouse-inc/powerhouse/commit/596aedbd5))
- **builder-tools:** handle recursive objects in initial state generator ([c9eedcc43](https://github.com/powerhouse-inc/powerhouse/commit/c9eedcc43))
- **monorepo:** bump graphql lib ([ba9d5d338](https://github.com/powerhouse-inc/powerhouse/commit/ba9d5d338))
- add getDocumentModelModule and getEditor props to drive explorer ([a40f5e6a2](https://github.com/powerhouse-inc/powerhouse/commit/a40f5e6a2))
- **monorepo:** handle updating monorepo build deps ([db2ac2316](https://github.com/powerhouse-inc/powerhouse/commit/db2ac2316))
- **monorepo:** regenerate lockfile ([a6c390b4e](https://github.com/powerhouse-inc/powerhouse/commit/a6c390b4e))
- **builder-tools:** fix wrong value used for field id ([a6c6142e0](https://github.com/powerhouse-inc/powerhouse/commit/a6c6142e0))
- **reactor-api,reactor-local:** updated analytics dependencies ([cbeace573](https://github.com/powerhouse-inc/powerhouse/commit/cbeace573))

### 🩹 Fixes

- **academy:** lockfile issue second time' ([6208fe614](https://github.com/powerhouse-inc/powerhouse/commit/6208fe614))
- **academy:** fix frozen lockfile issue' ([80f18ec73](https://github.com/powerhouse-inc/powerhouse/commit/80f18ec73))
- **pre-commit:** use bash syntax and shebang ([da00ff581](https://github.com/powerhouse-inc/powerhouse/commit/da00ff581))
- added missing dep to academy ([4ec6c8278](https://github.com/powerhouse-inc/powerhouse/commit/4ec6c8278))
- **academy:** clean up husky script ([e18e26cd8](https://github.com/powerhouse-inc/powerhouse/commit/e18e26cd8))
- **switchboard:** docker build ([7052e39e1](https://github.com/powerhouse-inc/powerhouse/commit/7052e39e1))
- docker build with PH_PACKAGES ([856ac1187](https://github.com/powerhouse-inc/powerhouse/commit/856ac1187))
- **document-drive:** fix type issue on browser storage ([240a78b41](https://github.com/powerhouse-inc/powerhouse/commit/240a78b41))
- **ph-cli:** ph add does not remove installed packages ([aedfbf56e](https://github.com/powerhouse-inc/powerhouse/commit/aedfbf56e))
- **codegen:** subgraph resolvers type ([1054400fa](https://github.com/powerhouse-inc/powerhouse/commit/1054400fa))
- **codegen:** subgraphs export type ([fa8eb8810](https://github.com/powerhouse-inc/powerhouse/commit/fa8eb8810))
- **codegen:** use with instead of assert ([b1685d492](https://github.com/powerhouse-inc/powerhouse/commit/b1685d492))
- remove .env and add to .gitignore ([0d2d48684](https://github.com/powerhouse-inc/powerhouse/commit/0d2d48684))
- **switchboard,reactor-local:** latest version of sky atlas was not being installed ([72bf72fd4](https://github.com/powerhouse-inc/powerhouse/commit/72bf72fd4))

### ❤️ Thank You

- acaldas @acaldas
- Benjamin Jordan
- Callme-T
- Frank
- Guillermo Puente @gpuente
- ryanwolhuter @ryanwolhuter

## 0.8.0 (2024-10-25)

### 🚀 Features

- implement a standard document model toolbar with out of the box functionalities in the document model editor ([#430](https://github.com/powerhouse-inc/powerhouse/pull/430))
- **document-model-libs:** port code from private repo ([11ef336a](https://github.com/powerhouse-inc/powerhouse/commit/11ef336a))
- **ph-cli:** Support for dev and generate command ([#406](https://github.com/powerhouse-inc/powerhouse/pull/406))
- **ph-cli:** added base ph-cli package setup ([#404](https://github.com/powerhouse-inc/powerhouse/pull/404))
- **switchboard-gui:** init ([#405](https://github.com/powerhouse-inc/powerhouse/pull/405))

### ❤️ Thank You

- frankp.eth @froid1911
- Guillermo Puente Sandoval @gpuente
- ryanwolhuter @ryanwolhuter

## 0.7.0 (2024-10-16)

### 🚀 Features

- **codegen:** improved package exports ([21059412](https://github.com/powerhouse-inc/powerhouse/commit/21059412))

### 🩹 Fixes

- **codegen:** export create-lib methods ([#403](https://github.com/powerhouse-inc/powerhouse/pull/403))

### ❤️ Thank You

- acaldas @acaldas
- Guillermo Puente Sandoval @gpuente

## 0.6.0 (2024-10-14)

### 🚀 Features

- **codegen:** bundle with tsup ([3cccbdf9](https://github.com/powerhouse-inc/powerhouse/commit/3cccbdf9))
- **document-model-libs:** update codegen dependency ([f5330139](https://github.com/powerhouse-inc/powerhouse/commit/f5330139))

### 🩹 Fixes

- **document-model-libs:** added type annotation for createDocumentStory ([6c5441f3](https://github.com/powerhouse-inc/powerhouse/commit/6c5441f3))

### ❤️ Thank You

- acaldas @acaldas

## 0.5.0 (2024-10-14)

### 🚀 Features

- added codegen build step ([66523278](https://github.com/powerhouse-inc/powerhouse/commit/66523278))
- **scalars:** setup scalars project ([#370](https://github.com/powerhouse-inc/powerhouse/pull/370))
- **design-system:** create icon components in prepare install of postinstall ([f302d65f](https://github.com/powerhouse-inc/powerhouse/commit/f302d65f))
- **design-system:** improve bundle size and tree shaking support ([ffb68cfc](https://github.com/powerhouse-inc/powerhouse/commit/ffb68cfc))

### ❤️ Thank You

- acaldas @acaldas
- Guillermo Puente Sandoval @gpuente

## 0.4.0 (2024-10-09)

### 🚀 Features

- **monorepo:** use latest version of pnpm ([5b60c6b5](https://github.com/powerhouse-inc/powerhouse/commit/5b60c6b5))
- **monorepo:** regenerate lockfile ([b4a469e5](https://github.com/powerhouse-inc/powerhouse/commit/b4a469e5))
- **monorepo:** regenerate lockfile ([0e277cec](https://github.com/powerhouse-inc/powerhouse/commit/0e277cec))
- **monorepo:** apply auto fix to updated files ([f8357f46](https://github.com/powerhouse-inc/powerhouse/commit/f8357f46))
- **monorepo:** apply lint fixes ([9803ac77](https://github.com/powerhouse-inc/powerhouse/commit/9803ac77))
- **monorepo:** update github workflows ([daec0ac6](https://github.com/powerhouse-inc/powerhouse/commit/daec0ac6))
- **monorepo:** migrate to unified configs ([693ce1a3](https://github.com/powerhouse-inc/powerhouse/commit/693ce1a3))
- **design-system:** rwa editor props and modals logic ([f0ab9f0f](https://github.com/powerhouse-inc/powerhouse/commit/f0ab9f0f))

### 🩹 Fixes

- **monorepo:** try just release publish ([3a708dab](https://github.com/powerhouse-inc/powerhouse/commit/3a708dab))
- **monorepo:** remove skip publish ([3788d2c7](https://github.com/powerhouse-inc/powerhouse/commit/3788d2c7))
- **monorepo:** add install ignore scripts ([4f2832d6](https://github.com/powerhouse-inc/powerhouse/commit/4f2832d6))
- **monorepo:** fix command name ([d3e296e8](https://github.com/powerhouse-inc/powerhouse/commit/d3e296e8))
- **monorepo:** try build all ([42beb01c](https://github.com/powerhouse-inc/powerhouse/commit/42beb01c))
- **monorepo:** remove workspaces and package manager fields ([e0b53fef](https://github.com/powerhouse-inc/powerhouse/commit/e0b53fef))
- **monorepo:** try remove resolutions ([d8ed0db3](https://github.com/powerhouse-inc/powerhouse/commit/d8ed0db3))
- **monorepo:** try frozen lockfile ([ea788885](https://github.com/powerhouse-inc/powerhouse/commit/ea788885))
- **monorepo:** add missing dep ([28d487d7](https://github.com/powerhouse-inc/powerhouse/commit/28d487d7))

### ❤️ Thank You

- Guillermo Puente @gpuente
- ryanwolhuter @ryanwolhuter

## 0.2.0 (2024-10-08)

### 🚀 Features

- **codegen:** added support for local state on editor codegen ([14c84bde](https://github.com/powerhouse-inc/powerhouse/commit/14c84bde))

- **codegen:** fixed editor folder name ([ae0e6e2c](https://github.com/powerhouse-inc/powerhouse/commit/ae0e6e2c))

### ❤️ Thank You

- acaldas @acaldas
-

## 0.1.0 (2024-09-26)

### 🚀 Features

- **codegen:** initial codegen package setup ([0f67da6](https://github.com/powerhouse-inc/powerhouse/commit/0f67da6))

### ❤️ Thank You

- Guillermo Puente @gpuente
