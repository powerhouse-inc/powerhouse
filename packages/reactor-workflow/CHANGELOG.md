## 6.4.0-next.19 (2026-12-26)

### 🚀 Features

- **document-model:** let an operation take its input's fields directly ([#3497](https://github.com/powerhouse-inc/powerhouse/pull/3497))

### 🩹 Fixes

- **codegen:** refuse to generate in a project with 5.x-layout document models ([#3499](https://github.com/powerhouse-inc/powerhouse/pull/3499))
- **reactor-workflow:** read every page of a drive's nodes when listing its workflows ([#3496](https://github.com/powerhouse-inc/powerhouse/pull/3496))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.4.0-next.18 (2026-12-17)

### 🚀 Features

- **vetra:** the Build and Environments pages of Studio light up ([#3501](https://github.com/powerhouse-inc/powerhouse/pull/3501))

### ❤️ Thank You

- Frank @froid1911

## 6.4.0-next.17 (2026-12-17)

### 🚀 Features

- **document-model:** keep ph.error as the only way to declare operation errors ([#3485](https://github.com/powerhouse-inc/powerhouse/pull/3485))
- **document-model:** declare operation errors with ph.error ([#3479](https://github.com/powerhouse-inc/powerhouse/pull/3479))

### 🩹 Fixes

- **deps:** upgrade Vite to 8.3.8 and Rolldown to 1.2.19 for CVE-2026-140097 ([#3487](https://github.com/powerhouse-inc/powerhouse/pull/3487))
- **codegen:** move migrated subgraphs off reactorClient and drop unused legacy files ([#3469](https://github.com/powerhouse-inc/powerhouse/pull/3469))
- **ph-cli:** accept --ignore-type-errors where the build suggests it ([#3465](https://github.com/powerhouse-inc/powerhouse/pull/3465))
- **deps:** accept the zod a 6.2 project pins ([94b2e0909b](https://github.com/powerhouse-inc/powerhouse/commit/94b2e0909b))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.4.0-next.16 (2026-12-15)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.4.0-next.15 (2026-12-13)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.4.0-next.14 (2026-12-11)

### 🚀 Features

- **document-model,codegen,devtools:** one legacy document model detector ([0a409957ed](https://github.com/powerhouse-inc/powerhouse/commit/0a409957ed))
- **academy:** check docs-next pages with pnpm verify in CI ([8b5acef89a](https://github.com/powerhouse-inc/powerhouse/commit/8b5acef89a))
- **academy:** add docs-next writer, verifier and gap-search agents ([c6eba159b6](https://github.com/powerhouse-inc/powerhouse/commit/c6eba159b6))
- **ph-cli,ph-cmd:** generate the command lists from the registered commands ([2e28ad1601](https://github.com/powerhouse-inc/powerhouse/commit/2e28ad1601))
- **devtools:** show the package's manifest details in Overview ([16d20ab887](https://github.com/powerhouse-inc/powerhouse/commit/16d20ab887))
- **codegen,ph-cli,connect:** stop shipping and syncing agent skills ([287e6f3513](https://github.com/powerhouse-inc/powerhouse/commit/287e6f3513))

### 🩹 Fixes

- **ci:** fail the commit check when pnpm install rewrites a tsconfig ([a9a5dbecea](https://github.com/powerhouse-inc/powerhouse/commit/a9a5dbecea))
- **release:** push the release commit and tag atomically and rebase over local changes ([4279e7961d](https://github.com/powerhouse-inc/powerhouse/commit/4279e7961d))
- **codegen,ph-cli:** ph migrate keeps a model's exported names and converts what it refused ([2642b37e5e](https://github.com/powerhouse-inc/powerhouse/commit/2642b37e5e))
- **document-model,codegen,ph-cli:** store code-first module and operation names as legacy models do ([4b45a77e2c](https://github.com/powerhouse-inc/powerhouse/commit/4b45a77e2c))

### ❤️ Thank You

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
- **switchboard,reactor-api:** the switchboard's public url names the host; warn without one ([47b4ba1c88](https://github.com/powerhouse-inc/powerhouse/commit/47b4ba1c88))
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
- **switchboard,reactor-api:** the switchboard's public url names the host; warn without one ([47b4ba1c88](https://github.com/powerhouse-inc/powerhouse/commit/47b4ba1c88))
- **ci:** consumer typecheck, system files in package traces, vetra built for ph-cli ([6f082f5623](https://github.com/powerhouse-inc/powerhouse/commit/6f082f5623))

### ❤️ Thank You

- Claude Fable 5.1
- Claude Opus 5.5
- Wouter Kampmann

## 6.4.0-next.7 (2026-12-08)

### 🚀 Features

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
- **reactor-api,test-switchboard:** the consent pages' own buttons work in a browser ([7b698d9e62](https://github.com/powerhouse-inc/powerhouse/commit/7b698d9e62))

### ❤️ Thank You

- Claude Opus 5.5
- Frank Pfeift
- Wouter Kampmann
- Yasiel Cabrera @YasielCabrera

## 6.4.0-next.6 (2026-11-25)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.4.0-next.5 (2026-11-25)

### 🚀 Features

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

- ⚠️  **switchboard,connect:** no built-in vetra package ([1e9b9ba2c6](https://github.com/powerhouse-inc/powerhouse/commit/1e9b9ba2c6))
- ⚠️  **ph-cli:** generate stubs only, no dependency on the vetra package ([329d9de807](https://github.com/powerhouse-inc/powerhouse/commit/329d9de807))

### ⚠️  Breaking Changes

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

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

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
- **clint:** add the ./cli package export and the cli runner ([64bb9f10c9](https://github.com/powerhouse-inc/powerhouse/commit/64bb9f10c9))
- ⚠️  **reactor-workflow:** remove the RunActionOptions alias ([ef854d9bc7](https://github.com/powerhouse-inc/powerhouse/commit/ef854d9bc7))
- **ph-cli:** ph run connect build takes --base and --packages-registry ([894d5a7f31](https://github.com/powerhouse-inc/powerhouse/commit/894d5a7f31))
- ⚠️  **ph-cli:** a project without hosts is an error ([33b90cff3d](https://github.com/powerhouse-inc/powerhouse/commit/33b90cff3d))

### 🩹 Fixes

- **host-core,ph-run:** linux failures in the next/6.4 checks ([0fdc5a4797](https://github.com/powerhouse-inc/powerhouse/commit/0fdc5a4797))

### ⚠️  Breaking Changes

- **reactor-workflow:** remove the RunActionOptions alias  ([ef854d9bc7](https://github.com/powerhouse-inc/powerhouse/commit/ef854d9bc7))
  the RunActionOptions type is removed. Use RequestOptions, which has
  the same shape.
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

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.3.0-dev.36 (2026-12-26)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.3.0-dev.32 (2026-12-22)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.3.0-dev.31 (2026-12-21)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.3.0-dev.30 (2026-12-20)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.3.0-dev.29 (2026-12-19)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.3.0-dev.28 (2026-12-18)

### 🚀 Features

- **document-model:** let an operation take its input's fields directly ([#3497](https://github.com/powerhouse-inc/powerhouse/pull/3497))

### 🩹 Fixes

- **codegen:** refuse to generate in a project with 5.x-layout document models ([#3499](https://github.com/powerhouse-inc/powerhouse/pull/3499))
- **reactor-workflow:** read every page of a drive's nodes when listing its workflows ([#3496](https://github.com/powerhouse-inc/powerhouse/pull/3496))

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

- **document-model:** declare operation errors with ph.error ([#3479](https://github.com/powerhouse-inc/powerhouse/pull/3479))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.24 (2026-12-14)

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

- **deps:** accept the zod a 6.2 project pins ([94b2e0909b](https://github.com/powerhouse-inc/powerhouse/commit/94b2e0909b))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.21 (2026-12-11)

### 🩹 Fixes

- **ci:** fail the commit check when pnpm install rewrites a tsconfig ([a9a5dbecea](https://github.com/powerhouse-inc/powerhouse/commit/a9a5dbecea))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.20 (2026-12-09)

### 🚀 Features

- **document-model,codegen,devtools:** one legacy document model detector ([0a409957ed](https://github.com/powerhouse-inc/powerhouse/commit/0a409957ed))
- **academy:** check docs-next pages with pnpm verify in CI ([8b5acef89a](https://github.com/powerhouse-inc/powerhouse/commit/8b5acef89a))
- **academy:** add docs-next writer, verifier and gap-search agents ([c6eba159b6](https://github.com/powerhouse-inc/powerhouse/commit/c6eba159b6))
- **ph-cli,ph-cmd:** generate the command lists from the registered commands ([2e28ad1601](https://github.com/powerhouse-inc/powerhouse/commit/2e28ad1601))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.19 (2026-12-08)

### 🚀 Features

- **devtools:** show the package's manifest details in Overview ([16d20ab887](https://github.com/powerhouse-inc/powerhouse/commit/16d20ab887))
- **codegen,ph-cli,connect:** stop shipping and syncing agent skills ([287e6f3513](https://github.com/powerhouse-inc/powerhouse/commit/287e6f3513))

### 🩹 Fixes

- **release:** push the release commit and tag atomically and rebase over local changes ([4279e7961d](https://github.com/powerhouse-inc/powerhouse/commit/4279e7961d))
- **codegen,ph-cli:** ph migrate keeps a model's exported names and converts what it refused ([2642b37e5e](https://github.com/powerhouse-inc/powerhouse/commit/2642b37e5e))
- **document-model,codegen,ph-cli:** store code-first module and operation names as legacy models do ([4b45a77e2c](https://github.com/powerhouse-inc/powerhouse/commit/4b45a77e2c))
- **ph-cli,codegen:** ph migrate handles every legacy document model layout ([6a7db5c163](https://github.com/powerhouse-inc/powerhouse/commit/6a7db5c163))
- **ph-cli,codegen:** ph migrate --subgraphs skips a defineIndexSubgraph subgraph ([6dc523f103](https://github.com/powerhouse-inc/powerhouse/commit/6dc523f103))

### ❤️ Thank You

- Claude Opus 5.5
- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.18 (2026-12-01)

### 🩹 Fixes

- **ph-cli,codegen:** ph migrate handles every legacy document model layout ([6a7db5c163](https://github.com/powerhouse-inc/powerhouse/commit/6a7db5c163))
- **ph-cli,codegen:** ph migrate --subgraphs skips a defineIndexSubgraph subgraph ([6dc523f103](https://github.com/powerhouse-inc/powerhouse/commit/6dc523f103))

### ❤️ Thank You

- Claude Opus 5.5
- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.17 (2026-11-30)

### 🚀 Features

- **ph-cli,codegen,academy:** ship the Powerhouse docs with ph-cli and point AGENTS.md at them ([9f3ce860cc](https://github.com/powerhouse-inc/powerhouse/commit/9f3ce860cc))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.16 (2026-11-30)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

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
- **devtools:** show a model's state schema as a diagram ([fba4774787](https://github.com/powerhouse-inc/powerhouse/commit/fba4774787))
- **ph-cli:** generate --name creates the new authoring form, remove --code-first ([d15cb4f627](https://github.com/powerhouse-inc/powerhouse/commit/d15cb4f627))
- **devtools:** add DevTools as a Connect dev-server plugin ([979e32758a](https://github.com/powerhouse-inc/powerhouse/commit/979e32758a))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.12 (2026-11-26)

### 🚀 Features

- **document-model,reactor-api:** finalize the authoring API names and drop @experimental ([e7563fa1ca](https://github.com/powerhouse-inc/powerhouse/commit/e7563fa1ca))
- **devtools:** show a model's state schema as a diagram ([fba4774787](https://github.com/powerhouse-inc/powerhouse/commit/fba4774787))
- **ph-cli:** generate --name creates the new authoring form, remove --code-first ([d15cb4f627](https://github.com/powerhouse-inc/powerhouse/commit/d15cb4f627))
- **devtools:** add DevTools as a Connect dev-server plugin ([979e32758a](https://github.com/powerhouse-inc/powerhouse/commit/979e32758a))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.11 (2026-11-24)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.3.0-dev.7 (2026-11-21)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.3.0-dev.6 (2026-11-20)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.3.0-dev.5 (2026-11-19)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.3.0-dev.4 (2026-11-18)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.3.0-dev.3 (2026-11-17)

### 🚀 Features

- **ph-cli:** ph migrate converts schema-first document models to code-first ([054952452c](https://github.com/powerhouse-inc/powerhouse/commit/054952452c))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.2 (2026-11-16)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.3.0-dev.1 (2026-11-16)

### 🚀 Features

- **codegen:** new projects run their hosts from the package scripts ([801495395a](https://github.com/powerhouse-inc/powerhouse/commit/801495395a))

### ❤️ Thank You

- Claude
- Wouter Kampmann

## 6.2.3-dev.106 (2026-11-15)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.105 (2026-11-14)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.104 (2026-11-13)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.103 (2026-11-12)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.102 (2026-11-11)

### 🚀 Features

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

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.99 (2026-11-08)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.98 (2026-11-07)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.97 (2026-11-07)

### 🩹 Fixes

- **document-model,reactor-api,reactor-mcp,switchboard,workflow,ph-cli:** code-first models work on every host, and ph build and ph publish keep their guarantees ([1d7aeb5727](https://github.com/powerhouse-inc/powerhouse/commit/1d7aeb5727))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.2.3-dev.96 (2026-11-06)

### 🩹 Fixes

- **reactor-workflow:** record a refused OAuth2 sign-in on its connection ([cbfe1e72fb](https://github.com/powerhouse-inc/powerhouse/commit/cbfe1e72fb))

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

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.92 (2026-11-04)

### 🚀 Features

- **ph-cli:** add experimental ph model check and inspect ([9973f75d0d](https://github.com/powerhouse-inc/powerhouse/commit/9973f75d0d))
- **document-model:** load projects for check and inspect ([a018f5f129](https://github.com/powerhouse-inc/powerhouse/commit/a018f5f129))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.2.3-dev.91 (2026-11-03)

### 🚀 Features

- **codegen:** scaffold code-first model projects ([6d2d5d2bfb](https://github.com/powerhouse-inc/powerhouse/commit/6d2d5d2bfb))
- **document-model:** compile code-first declarations into a stored document model ([cd5900328a](https://github.com/powerhouse-inc/powerhouse/commit/cd5900328a))
- **workflow:** the workflow editors undo a base-reducer 3 document by retracting the last edit ([973f28a193](https://github.com/powerhouse-inc/powerhouse/commit/973f28a193))

### ❤️ Thank You

- Benjamin Jordan
- Claude Opus 5.5
- Yasiel Cabrera @YasielCabrera

## 6.2.3-dev.90 (2026-11-02)

### 🚀 Features

- **desktop:** fold a stack into a few thousand files ([9ff7083857](https://github.com/powerhouse-inc/powerhouse/commit/9ff7083857))
- **ph-run:** run a host with none of the tools that build one ([ff0ac7910f](https://github.com/powerhouse-inc/powerhouse/commit/ff0ac7910f))
- **desktop:** a sign-in page and a local key for generated shells ([7cce4b7316](https://github.com/powerhouse-inc/powerhouse/commit/7cce4b7316))
- **desktop:** grant generated shells the system browser opener ([db0642a856](https://github.com/powerhouse-inc/powerhouse/commit/db0642a856))
- **switchboard:** verify delegated signers with authEnforcement off ([b896f23cfe](https://github.com/powerhouse-inc/powerhouse/commit/b896f23cfe))
- **reactor-workflow:** add a workflow.runs telemetry gauge ([400bdff1b6](https://github.com/powerhouse-inc/powerhouse/commit/400bdff1b6))

### 🩹 Fixes

- **reactor-workflow:** what a run leaves follows the .ph tree ([6079ef2f33](https://github.com/powerhouse-inc/powerhouse/commit/6079ef2f33))
- **workflow:** a restart takes back its own lease on an embedded journal ([e83365c6d4](https://github.com/powerhouse-inc/powerhouse/commit/e83365c6d4))
- **desktop:** the stack ships the packages its hosts' plugins come from ([faa1168ba4](https://github.com/powerhouse-inc/powerhouse/commit/faa1168ba4))
- **desktop:** pack and test the stack on Windows ([c6317e2c15](https://github.com/powerhouse-inc/powerhouse/commit/c6317e2c15))
- **reactor:** keep the trust context optional for direct callers ([1760590c37](https://github.com/powerhouse-inc/powerhouse/commit/1760590c37))
- **reactor-workflow:** stop a run's async context pinning its output ([65a4a0c4a6](https://github.com/powerhouse-inc/powerhouse/commit/65a4a0c4a6))

### ❤️ Thank You

- Claude Opus 5.5
- Wouter Kampmann

## 6.2.3-dev.89 (2026-11-02)

### 🚀 Features

- **workflow:** router, loop and sub-flow blocks ([16f3ee7c3c](https://github.com/powerhouse-inc/powerhouse/commit/16f3ee7c3c))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.88 (2026-11-01)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.87 (2026-10-31)

### 🚀 Features

- **host-core:** warn when two compound members declare one port ([493216cf65](https://github.com/powerhouse-inc/powerhouse/commit/493216cf65))
- **document-model:** add the code-first definition kernel ([5cf4c8ec4b](https://github.com/powerhouse-inc/powerhouse/commit/5cf4c8ec4b))
- **reactor:** undo, redo and undo availability on the in-process client ([91a848dbd7](https://github.com/powerhouse-inc/powerhouse/commit/91a848dbd7))

### ❤️ Thank You

- Benjamin Jordan
- Claude Opus 5.5
- Yasiel Cabrera @YasielCabrera

## 6.2.3-dev.86 (2026-10-30)

### 🚀 Features

- **reactor:** memory telemetry correlated with operations processed ([c8d0779075](https://github.com/powerhouse-inc/powerhouse/commit/c8d0779075))

### 🩹 Fixes

- **workflow:** a relay's token URL may resolve to private space (https) ([60d268e701](https://github.com/powerhouse-inc/powerhouse/commit/60d268e701))

### ❤️ Thank You

- Claude Opus 5.5
- Frank Pfeift
- Wouter Kampmann

## 6.2.3-dev.85 (2026-10-30)

### 🚀 Features

- **reactor-workflow:** suspend and resume runs on waitpoints ([e12b8eb819](https://github.com/powerhouse-inc/powerhouse/commit/e12b8eb819))
- **reactor-workflow:** manual trigger inputs, validated and typed at fire time ([257944515f](https://github.com/powerhouse-inc/powerhouse/commit/257944515f))
- **workflow:** sign in, exchange and refresh through an app's relay without its secret ([9759ae7e3e](https://github.com/powerhouse-inc/powerhouse/commit/9759ae7e3e))
- **workflow:** a publisher OAuth2 app may name a token-broker relay ([d283343f9d](https://github.com/powerhouse-inc/powerhouse/commit/d283343f9d))

### ❤️ Thank You

- acaldas
- Frank Pfeift

## 6.2.3-dev.84 (2026-10-30)

### 🚀 Features

- **reactor-workflow:** manual trigger inputs, validated and typed at fire time ([257944515f](https://github.com/powerhouse-inc/powerhouse/commit/257944515f))
- **workflow:** sign in, exchange and refresh through an app's relay without its secret ([9759ae7e3e](https://github.com/powerhouse-inc/powerhouse/commit/9759ae7e3e))
- **workflow:** a publisher OAuth2 app may name a token-broker relay ([d283343f9d](https://github.com/powerhouse-inc/powerhouse/commit/d283343f9d))

### ❤️ Thank You

- acaldas
- Frank Pfeift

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

- **pieces-framework:** sync upstream to activepieces 0.92.3 ([484096ec69](https://github.com/powerhouse-inc/powerhouse/commit/484096ec69))
- **pieces-framework,reactor-workflow:** serve the reactor's write half to pieces ([194cc8b5ee](https://github.com/powerhouse-inc/powerhouse/commit/194cc8b5ee))
- **workflow:** multi-provider AI piece ([59cea966ff](https://github.com/powerhouse-inc/powerhouse/commit/59cea966ff))
- **workflow-runtime:** per-action default timeout and retry ([ed63e8839f](https://github.com/powerhouse-inc/powerhouse/commit/ed63e8839f))

### 🩹 Fixes

- **reactor-workflow:** name piece errors by their own name, not a minified class ([7aee7c7c9b](https://github.com/powerhouse-inc/powerhouse/commit/7aee7c7c9b))
- **workflow-runtime:** bind secrets to the connection or workflow that owns them ([40a52be27a](https://github.com/powerhouse-inc/powerhouse/commit/40a52be27a))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.80 (2026-10-29)

### 🚀 Features

- **vetra-studio:** publish @powerhousedao/vetra-studio ([8bf7e24674](https://github.com/powerhouse-inc/powerhouse/commit/8bf7e24674))
- **reactor-workflow:** pollNow runs an armed trigger at once ("sync now") ([2a620c707b](https://github.com/powerhouse-inc/powerhouse/commit/2a620c707b))
- **workflow:** a sign-in records the scopes it was granted ([3c7a93da3f](https://github.com/powerhouse-inc/powerhouse/commit/3c7a93da3f))
- **workflow:** name an OAuth2 connection after its ID token's email ([354b6f9faf](https://github.com/powerhouse-inc/powerhouse/commit/354b6f9faf))
- **workflow:** workflowHealth, a host-side read of a workflow's trigger and park ([25b34f62a6](https://github.com/powerhouse-inc/powerhouse/commit/25b34f62a6))
- **workflow:** publisher OAuth2 apps and a per-connection scope override ([5868eab4f2](https://github.com/powerhouse-inc/powerhouse/commit/5868eab4f2))
- **vetra-studio:** studio sign-in, an agent logs the studio Connect in with an access token ([da56737a56](https://github.com/powerhouse-inc/powerhouse/commit/da56737a56))
- **workflow:** ctx.reactor.query, an in-process read of an index subgraph for pieces ([fba34399f4](https://github.com/powerhouse-inc/powerhouse/commit/fba34399f4))
- **document-model,codegen,reactor-api,ph-cli:** projects define their own GraphQL scalars ([968fa45a44](https://github.com/powerhouse-inc/powerhouse/commit/968fa45a44))

### 🩹 Fixes

- **reactor-workflow:** hold a serialised workflow's poll while its slots are taken ([f7f5751513](https://github.com/powerhouse-inc/powerhouse/commit/f7f5751513))
- **workflow:** pieces cannot switch certificate checks off in the worker ([ee14d1fbd1](https://github.com/powerhouse-inc/powerhouse/commit/ee14d1fbd1))
- **ci:** install academy lint dependencies and restore codegen test cwd ([c99d5e4fe4](https://github.com/powerhouse-inc/powerhouse/commit/c99d5e4fe4))

### ❤️ Thank You

- Claude Fable 5.1
- Claude Opus 5.5
- Wouter Kampmann
- Yasiel Cabrera

## 6.2.3-dev.79 (2026-10-28)

### 🚀 Features

- ⚠️  **switchboard:** startSwitchboard(config, deps) reads only its config ([29d223ebff](https://github.com/powerhouse-inc/powerhouse/commit/29d223ebff))
- **ph-cli,codegen:** ph mcp, a stdio launcher for reactor-mcp that starts vetra on the first tool call, and generated mcp configs that run it ([c64883e693](https://github.com/powerhouse-inc/powerhouse/commit/c64883e693))
- **codegen,vetra,ph-cli,connect:** project agent guidance as a managed AGENTS.md block and skills, and eval fixes ([#3303](https://github.com/powerhouse-inc/powerhouse/pull/3303))

### 🩹 Fixes

- **codegen,shared,vetra,ph-cli,document-model,reactor,reactor-api:** scaffolds get their dependencies, migration-file works, new documents count 0 per scope, subgraphs filter plain ids, and vetra sets the preview drive's app ([6fe1ead94c](https://github.com/powerhouse-inc/powerhouse/commit/6fe1ead94c))

### ⚠️  Breaking Changes

- **switchboard:** startSwitchboard(config, deps) reads only its config  ([29d223ebff](https://github.com/powerhouse-inc/powerhouse/commit/29d223ebff))
  startSwitchboard(options) is now startSwitchboard(config, deps).
  Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Opus 5.5

## 6.2.3-dev.78 (2026-10-27)

### 🚀 Features

- **portle:** scaffold @powerhousedao/portle, the switchboard plugin that gates publication through Portle ([68ab561f7d](https://github.com/powerhouse-inc/powerhouse/commit/68ab561f7d))
- **pieces-framework,reactor-workflow:** pieces file documents through reactor.drives for either drive model ([0dc6fc73cb](https://github.com/powerhouse-inc/powerhouse/commit/0dc6fc73cb))
- **reactor-api,switchboard:** vacuum full policy knob, no forced rewrite under load by default ([d6dcbf5cd0](https://github.com/powerhouse-inc/powerhouse/commit/d6dcbf5cd0))

### 🩹 Fixes

- **registry:** a failed tarball write no longer records its attachment ([5d3ae94bd8](https://github.com/powerhouse-inc/powerhouse/commit/5d3ae94bd8))
- **reactor-api:** the one-time VACUUM FULL is off by default; quiet and forced are opt-ins ([fd7c19e313](https://github.com/powerhouse-inc/powerhouse/commit/fd7c19e313))

### ❤️ Thank You

- Benjamin Jordan
- Claude Fable 5.1
- Claude Opus 5.5
- Wouter Kampmann

## 6.2.3-dev.77 (2026-10-26)

### 🚀 Features

- **pieces-framework:** offer executeAsync to pieces, settled without a read-back ([67b03f4530](https://github.com/powerhouse-inc/powerhouse/commit/67b03f4530))

### ❤️ Thank You

- Claude Opus 5.5
- Wouter Kampmann

## 6.2.3-dev.76 (2026-10-25)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.75 (2026-10-24)

### 🚀 Features

- **ph-cli,ph-cmd,shared:** ph host check behind FEATURE_UNIFORM_RUNNERS_ENABLED ([3a41a17991](https://github.com/powerhouse-inc/powerhouse/commit/3a41a17991))
- **codegen:** ph migrate moves connect's theme overrides from style.css to the host stylesheet ([b113414352](https://github.com/powerhouse-inc/powerhouse/commit/b113414352))

### 🩹 Fixes

- **builder-tools:** the worker-safe vendor check parses imports, so import-like text in strings and comments no longer counts ([9d3e167f4b](https://github.com/powerhouse-inc/powerhouse/commit/9d3e167f4b))
- **reactor-browser,connect,reactor-monitor:** the worker reactor loads a registry package's module graph, and packages added or updated after boot ([5348ffa792](https://github.com/powerhouse-inc/powerhouse/commit/5348ffa792))
- **powerhouse-vetra-packages:** the document-model editor writes nothing on open unless the model is blank ([f5dc33dd0a](https://github.com/powerhouse-inc/powerhouse/commit/f5dc33dd0a))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Opus 5.5

## 6.2.3-dev.74 (2026-10-24)

### 🚀 Features

- **ph-cli,ph-cmd,shared:** ph host check behind FEATURE_UNIFORM_RUNNERS_ENABLED ([3a41a17991](https://github.com/powerhouse-inc/powerhouse/commit/3a41a17991))
- **codegen:** ph migrate moves connect's theme overrides from style.css to the host stylesheet ([b113414352](https://github.com/powerhouse-inc/powerhouse/commit/b113414352))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Opus 5.5

## 6.2.3-dev.73 (2026-10-23)

### 🩹 Fixes

- **builder-tools:** the worker-safe vendor check parses imports, so import-like text in strings and comments no longer counts ([9d3e167f4b](https://github.com/powerhouse-inc/powerhouse/commit/9d3e167f4b))
- **reactor-browser,connect,reactor-monitor:** the worker reactor loads a registry package's module graph, and packages added or updated after boot ([5348ffa792](https://github.com/powerhouse-inc/powerhouse/commit/5348ffa792))
- **powerhouse-vetra-packages:** the document-model editor writes nothing on open unless the model is blank ([f5dc33dd0a](https://github.com/powerhouse-inc/powerhouse/commit/f5dc33dd0a))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.72 (2026-10-23)

### 🚀 Features

- **shared,connect,codegen:** ph init and ph migrate give a project the router as a peer at connect's version, and the host stylesheet shows light and dark tokens ([0829546eaf](https://github.com/powerhouse-inc/powerhouse/commit/0829546eaf))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.71 (2026-10-22)

### 🚀 Features

- **shared,design-system,workflow,vetra,powerhouse-vetra-packages,connect:** bundled packages leave their dependencies to Connect's build, which includes each once ([74bf2d8b37](https://github.com/powerhouse-inc/powerhouse/commit/74bf2d8b37))
- **desktop:** vendor local package tarballs into the stack (PH_DESKTOP_LOCAL_PACKAGES) ([000bc39d10](https://github.com/powerhouse-inc/powerhouse/commit/000bc39d10))
- **codegen:** pure builders for generated outputs.js/.d.ts and the hosts typing files ([be3c35122f](https://github.com/powerhouse-inc/powerhouse/commit/be3c35122f))
- **connect,desktop:** layered backgrounds for the home screen and the loading page ([9ffe4915b4](https://github.com/powerhouse-inc/powerhouse/commit/9ffe4915b4))
- **host-core,ph-cli,switchboard,connect,codegen:** workflow plugins declare the drive and the link ([ab37f30600](https://github.com/powerhouse-inc/powerhouse/commit/ab37f30600))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Fable 5.1
- Claude Opus 5.5
- Wouter Kampmann

## 6.2.3-dev.70 (2026-10-22)

### 🚀 Features

- **shared,design-system,workflow,vetra,powerhouse-vetra-packages,connect:** bundled packages leave their dependencies to Connect's build, which includes each once ([74bf2d8b37](https://github.com/powerhouse-inc/powerhouse/commit/74bf2d8b37))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.69 (2026-10-21)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.68 (2026-10-20)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.67 (2026-10-20)

### 🚀 Features

- **connect-core,connect,builder-tools,ph-cli:** plugins provide their UI; the generic plugin's UI moves to apps/connect/src/generic, and dev renders a routed project's loading shell ([e6ce70abce](https://github.com/powerhouse-inc/powerhouse/commit/e6ce70abce))

### 🩹 Fixes

- **design-system,connect:** tailwind-scrollbar is a dependency, since a project's Tailwind build loads tailwind.css's plugin; the stylesheet test builds a fixture project's stylesheet ([8abc9b0476](https://github.com/powerhouse-inc/powerhouse/commit/8abc9b0476))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.66 (2026-10-20)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.65 (2026-10-20)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.64 (2026-10-20)

### 🩹 Fixes

- **reactor-api:** complete a removed subgraph's supergraph SSE streams ([9eac161e3c](https://github.com/powerhouse-inc/powerhouse/commit/9eac161e3c))
- **reactor-api:** complete a replaced or removed subgraph's SSE streams ([2cacef8d1d](https://github.com/powerhouse-inc/powerhouse/commit/2cacef8d1d))
- **releases:** parse pnpm publish output when packed paths contain braces ([a30562aeca](https://github.com/powerhouse-inc/powerhouse/commit/a30562aeca))

### 🔥 Performance

- **ph-cli,docker:** serve precompressed wasm and data in connect preview and nginx ([85db6ff307](https://github.com/powerhouse-inc/powerhouse/commit/85db6ff307))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Opus 5.5

## 6.2.3-dev.63 (2026-10-18)

### 🚀 Features

- **connect,builder-tools:** prerendered app shell, self-hosted font and module warm-up ([cf9b61ef86](https://github.com/powerhouse-inc/powerhouse/commit/cf9b61ef86))

### 🩹 Fixes

- **ph-cli,docker,codegen:** serve connect under a base path ([fe07684e12](https://github.com/powerhouse-inc/powerhouse/commit/fe07684e12))

### 🔥 Performance

- **connect:** trim connect's boot imports and break its barrel cycles ([dde9430d74](https://github.com/powerhouse-inc/powerhouse/commit/dde9430d74))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.62 (2026-10-16)

### 🚀 Features

- **connect,builder-tools:** prerendered app shell, self-hosted font and module warm-up ([cf9b61ef86](https://github.com/powerhouse-inc/powerhouse/commit/cf9b61ef86))

### 🩹 Fixes

- **ph-cli,docker,codegen:** serve connect under a base path ([fe07684e12](https://github.com/powerhouse-inc/powerhouse/commit/fe07684e12))

### 🔥 Performance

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

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.59 (2026-10-15)

### 🚀 Features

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

- **desktop:** @powerhousedao/desktop — the desktop runner productized (P6.1-P6.5) ([58ce9a0d4a](https://github.com/powerhouse-inc/powerhouse/commit/58ce9a0d4a))
- **clint,ph-cli:** one static-serve implementation — connect-server deleted (P5.7) ([c35b0341c6](https://github.com/powerhouse-inc/powerhouse/commit/c35b0341c6))
- **clint:** mastra-runner — remote reactor attach + OpenAI-compatible agent API (P5.5, P5.6) ([532cb2128f](https://github.com/powerhouse-inc/powerhouse/commit/532cb2128f))
- **clint:** port the ph-clint framework — core, integrations, TUI, testing + full suite (P5.2, P5.3) ([d1ace0688e](https://github.com/powerhouse-inc/powerhouse/commit/d1ace0688e))
- **clint:** scaffold @powerhousedao/clint — the ph-clint port lands here (P5.1) ([c7a3435588](https://github.com/powerhouse-inc/powerhouse/commit/c7a3435588))
- **host-core,ph-cli:** structural multi-reactor — backends drive the routing client (P4.1-P4.3) ([e7c71ca7ac](https://github.com/powerhouse-inc/powerhouse/commit/e7c71ca7ac))
- **host-core:** shared zod host schemas; bridges adopt strict reactor/profile (P2.1, P2.2) ([1bd9db67be](https://github.com/powerhouse-inc/powerhouse/commit/1bd9db67be))
- **vetra:** lint project subgraphs for types core or the package's models own ([6855c0ed91](https://github.com/powerhouse-inc/powerhouse/commit/6855c0ed91))
- **host-core:** generic run records and pid-probe (P1.3, P1.5, P1.6 foundation) ([9a6affd46e](https://github.com/powerhouse-inc/powerhouse/commit/9a6affd46e))
- **host-core:** move drive projection primitives; add projectDrivesIntoConnect (P1.4) ([6cd1d8ee6e](https://github.com/powerhouse-inc/powerhouse/commit/6cd1d8ee6e))
- **host-core:** scaffold @powerhousedao/host-core (P1.1) ([c7d9b415b5](https://github.com/powerhouse-inc/powerhouse/commit/c7d9b415b5))
- **ph-cli:** uniform-runners flag helper and host.js loader (P0.1, P0.2, P0.12) ([4c04163009](https://github.com/powerhouse-inc/powerhouse/commit/4c04163009))
- **reactor-workflow:** admit runs under a cross-workflow cap, keep fires durable across restarts, and give each workflow its own trigger lane ([596775ab44](https://github.com/powerhouse-inc/powerhouse/commit/596775ab44))
- ⚠️  **reactor-workflow:** lease warm piece children per request from one pool sized around the reactor's threads ([9ff3834198](https://github.com/powerhouse-inc/powerhouse/commit/9ff3834198))
- **reactor-workflow:** report the worker's memory on each request span, and re-anchor its timestamps to the wall clock ([eeb45a6e0d](https://github.com/powerhouse-inc/powerhouse/commit/eeb45a6e0d))

### 🩹 Fixes

- **ci:** read duration-watch timings from check runs and warn on API errors ([239683c51d](https://github.com/powerhouse-inc/powerhouse/commit/239683c51d))
- export ./package.json from ph-cli; deflake workflow-cache waitFor ([b396cd3e55](https://github.com/powerhouse-inc/powerhouse/commit/b396cd3e55))
- **tsconfig:** dedup host-core from root references now that ph-cli references it (P1.2) ([988cbc574c](https://github.com/powerhouse-inc/powerhouse/commit/988cbc574c))
- **reactor-workflow:** journal a fire as it queues, re-read a workflow changed during a wait, and sweep up orphaned PENDING runs ([37e9c7917b](https://github.com/powerhouse-inc/powerhouse/commit/37e9c7917b))

### 🔥 Performance

- **reactor-workflow:** skip the closing step sweep when every row is journaled, and run triggers from a workflow cache ([c3c411ff66](https://github.com/powerhouse-inc/powerhouse/commit/c3c411ff66))

### ⚠️  Breaking Changes

- **reactor-workflow:** lease warm piece children per request from one pool sized around the reactor's threads  ([9ff3834198](https://github.com/powerhouse-inc/powerhouse/commit/9ff3834198))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Fable 5
- Claude Opus 5.5
- Wouter Kampmann

## 6.2.3-dev.56 (2026-10-14)

### 🚀 Features

- **desktop:** @powerhousedao/desktop — the desktop runner productized (P6.1-P6.5) ([58ce9a0d4a](https://github.com/powerhouse-inc/powerhouse/commit/58ce9a0d4a))
- **clint,ph-cli:** one static-serve implementation — connect-server deleted (P5.7) ([c35b0341c6](https://github.com/powerhouse-inc/powerhouse/commit/c35b0341c6))
- **clint:** mastra-runner — remote reactor attach + OpenAI-compatible agent API (P5.5, P5.6) ([532cb2128f](https://github.com/powerhouse-inc/powerhouse/commit/532cb2128f))
- **clint:** port the ph-clint framework — core, integrations, TUI, testing + full suite (P5.2, P5.3) ([d1ace0688e](https://github.com/powerhouse-inc/powerhouse/commit/d1ace0688e))
- **clint:** scaffold @powerhousedao/clint — the ph-clint port lands here (P5.1) ([c7a3435588](https://github.com/powerhouse-inc/powerhouse/commit/c7a3435588))
- **host-core,ph-cli:** structural multi-reactor — backends drive the routing client (P4.1-P4.3) ([e7c71ca7ac](https://github.com/powerhouse-inc/powerhouse/commit/e7c71ca7ac))
- **host-core:** shared zod host schemas; bridges adopt strict reactor/profile (P2.1, P2.2) ([1bd9db67be](https://github.com/powerhouse-inc/powerhouse/commit/1bd9db67be))
- **vetra:** lint project subgraphs for types core or the package's models own ([6855c0ed91](https://github.com/powerhouse-inc/powerhouse/commit/6855c0ed91))
- **host-core:** generic run records and pid-probe (P1.3, P1.5, P1.6 foundation) ([9a6affd46e](https://github.com/powerhouse-inc/powerhouse/commit/9a6affd46e))
- **host-core:** move drive projection primitives; add projectDrivesIntoConnect (P1.4) ([6cd1d8ee6e](https://github.com/powerhouse-inc/powerhouse/commit/6cd1d8ee6e))
- **host-core:** scaffold @powerhousedao/host-core (P1.1) ([c7d9b415b5](https://github.com/powerhouse-inc/powerhouse/commit/c7d9b415b5))
- **ph-cli:** uniform-runners flag helper and host.js loader (P0.1, P0.2, P0.12) ([4c04163009](https://github.com/powerhouse-inc/powerhouse/commit/4c04163009))
- **reactor-workflow:** admit runs under a cross-workflow cap, keep fires durable across restarts, and give each workflow its own trigger lane ([596775ab44](https://github.com/powerhouse-inc/powerhouse/commit/596775ab44))
- ⚠️  **reactor-workflow:** lease warm piece children per request from one pool sized around the reactor's threads ([9ff3834198](https://github.com/powerhouse-inc/powerhouse/commit/9ff3834198))
- **reactor-workflow:** report the worker's memory on each request span, and re-anchor its timestamps to the wall clock ([eeb45a6e0d](https://github.com/powerhouse-inc/powerhouse/commit/eeb45a6e0d))

### 🩹 Fixes

- **ci:** read duration-watch timings from check runs and warn on API errors ([239683c51d](https://github.com/powerhouse-inc/powerhouse/commit/239683c51d))
- export ./package.json from ph-cli; deflake workflow-cache waitFor ([b396cd3e55](https://github.com/powerhouse-inc/powerhouse/commit/b396cd3e55))
- **tsconfig:** dedup host-core from root references now that ph-cli references it (P1.2) ([988cbc574c](https://github.com/powerhouse-inc/powerhouse/commit/988cbc574c))
- **reactor-workflow:** journal a fire as it queues, re-read a workflow changed during a wait, and sweep up orphaned PENDING runs ([37e9c7917b](https://github.com/powerhouse-inc/powerhouse/commit/37e9c7917b))

### 🔥 Performance

- **reactor-workflow:** skip the closing step sweep when every row is journaled, and run triggers from a workflow cache ([c3c411ff66](https://github.com/powerhouse-inc/powerhouse/commit/c3c411ff66))

### ⚠️  Breaking Changes

- **reactor-workflow:** lease warm piece children per request from one pool sized around the reactor's threads  ([9ff3834198](https://github.com/powerhouse-inc/powerhouse/commit/9ff3834198))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Fable 5
- Claude Opus 5.5
- Wouter Kampmann

## 6.2.3-dev.55 (2026-10-13)

### 🚀 Features

- **reactor-monitor:** build remote inspection queries from the wire fields ([d16699f94e](https://github.com/powerhouse-inc/powerhouse/commit/d16699f94e))
- **reactor-workflow:** give pieces the local path of a staged streaming file ([2f659a8a35](https://github.com/powerhouse-inc/powerhouse/commit/2f659a8a35))

### 🩹 Fixes

- **reactor-workflow:** upload a step's output as a file-backed Blob ([8c943bfbeb](https://github.com/powerhouse-inc/powerhouse/commit/8c943bfbeb))
- **reactor-attachments:** hash and upload attachments without reading the whole file into memory ([f6532d6449](https://github.com/powerhouse-inc/powerhouse/commit/f6532d6449))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Opus 5.5

## 6.2.3-dev.54 (2026-10-12)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.53 (2026-10-11)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.52 (2026-10-10)

### 🚀 Features

- **ph-cli:** keep native and WebAssembly dependencies external and list them as externalDependencies ([e3b616e67b](https://github.com/powerhouse-inc/powerhouse/commit/e3b616e67b))
- **workflow:** polish the block picker after a visual review ([67bf5a96f7](https://github.com/powerhouse-inc/powerhouse/commit/67bf5a96f7))
- **workflow:** group block picker search by piece and add source tabs ([723d7a0660](https://github.com/powerhouse-inc/powerhouse/commit/723d7a0660))
- **reactor-router:** the routing IReactorClient over IRoutableBackend ([772aefe6ec](https://github.com/powerhouse-inc/powerhouse/commit/772aefe6ec))
- **switchboard:** stop the workflow runtime when the singleton is lost ([3936e68b76](https://github.com/powerhouse-inc/powerhouse/commit/3936e68b76))
- **reactor-workflow:** claim the workflow singleton before composing ([98a51ff9ab](https://github.com/powerhouse-inc/powerhouse/commit/98a51ff9ab))

### 🩹 Fixes

- **reactor-workflow:** fetch and install a piece and its external dependencies from its package's registry ([5695a00846](https://github.com/powerhouse-inc/powerhouse/commit/5695a00846))
- **workflow:** address block picker review findings ([1c69224191](https://github.com/powerhouse-inc/powerhouse/commit/1c69224191))
- **reactor-workflow:** retry the lease table's DDL on duplicate_object too ([6ff55be239](https://github.com/powerhouse-inc/powerhouse/commit/6ff55be239))
- **reactor-workflow:** rewind a stopped trigger's cursor and release its claims in one write ([00b2c97266](https://github.com/powerhouse-inc/powerhouse/commit/00b2c97266))
- **reactor-workflow:** journal a webhook delivery as a PENDING run before firing it ([6979fcdce0](https://github.com/powerhouse-inc/powerhouse/commit/6979fcdce0))
- **reactor-workflow:** journal a lane's firings in the write that consumes their source ([5beefc4cb7](https://github.com/powerhouse-inc/powerhouse/commit/5beefc4cb7))
- **reactor-workflow:** journal a piece item as a PENDING run before firing it ([4f30368008](https://github.com/powerhouse-inc/powerhouse/commit/4f30368008))
- **reactor-workflow:** treat whatever the stop cut short on the trigger lane as its refusal ([0c1fe351a9](https://github.com/powerhouse-inc/powerhouse/commit/0c1fe351a9))
- **reactor-workflow:** log lane work a shutdown refused at debug, and re-arm no retry for it ([db728d4091](https://github.com/powerhouse-inc/powerhouse/commit/db728d4091))
- **reactor-workflow:** give back a dedupe key whose fire the stopped lane refused ([b4d3b71407](https://github.com/powerhouse-inc/powerhouse/commit/b4d3b71407))
- **reactor-workflow:** run nothing on the trigger lane after the supervisor stops ([373c7ba258](https://github.com/powerhouse-inc/powerhouse/commit/373c7ba258))
- **reactor-workflow:** refuse operations after shutdown instead of acknowledging them ([3b500409da](https://github.com/powerhouse-inc/powerhouse/commit/3b500409da))
- **reactor-workflow:** apply no failure mode to a run the shutdown killed ([c43e3795b7](https://github.com/powerhouse-inc/powerhouse/commit/c43e3795b7))
- **reactor-api:** forget a webhook's dedupe key only when the handler says it did not process it ([f8422e50d3](https://github.com/powerhouse-inc/powerhouse/commit/f8422e50d3))
- **reactor-workflow:** answer 503 when a sync webhook's runtime shuts down under it ([dbc7231f8c](https://github.com/powerhouse-inc/powerhouse/commit/dbc7231f8c))
- **reactor-workflow:** tell a self-fence from a takeover, and restart on the former ([d237e1ac51](https://github.com/powerhouse-inc/powerhouse/commit/d237e1ac51))
- **reactor-workflow:** release the lease row after a self-fence ([8b89908e04](https://github.com/powerhouse-inc/powerhouse/commit/8b89908e04))
- **switchboard:** retry the workflow singleton after a refused boot ([62b41a8023](https://github.com/powerhouse-inc/powerhouse/commit/62b41a8023))
- **reactor-workflow:** run no queued firing after shutdown ([a1d6137e4d](https://github.com/powerhouse-inc/powerhouse/commit/a1d6137e4d))
- **reactor-workflow:** close out an adopted run, and never reopen the journal, after shutdown ([b31d564439](https://github.com/powerhouse-inc/powerhouse/commit/b31d564439))
- **reactor-workflow:** retry the lease table's DDL once when two hosts race it ([71769db843](https://github.com/powerhouse-inc/powerhouse/commit/71769db843))
- **reactor-workflow:** fence a singleton holder that cannot renew ([bc4b81edca](https://github.com/powerhouse-inc/powerhouse/commit/bc4b81edca))
- **reactor-workflow:** never take the singleton from a live holder of the same name ([9f6750789d](https://github.com/powerhouse-inc/powerhouse/commit/9f6750789d))
- **reactor-workflow:** time the singleton lease on the database clock ([0809df708f](https://github.com/powerhouse-inc/powerhouse/commit/0809df708f))
- **reactor-workflow:** start no run once the runtime has shut down ([97fe837ddc](https://github.com/powerhouse-inc/powerhouse/commit/97fe837ddc))
- **reactor-workflow:** renew the singleton lease from the claim ([7ef58a3585](https://github.com/powerhouse-inc/powerhouse/commit/7ef58a3585))
- **reactor-workflow:** key the singleton lease on a per-claim instance ([4f59977b55](https://github.com/powerhouse-inc/powerhouse/commit/4f59977b55))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Opus 5.5

## 6.2.3-dev.51 (2026-10-10)

### 🚀 Features

- **ph-cli:** keep native and WebAssembly dependencies external and list them as externalDependencies ([e3b616e67b](https://github.com/powerhouse-inc/powerhouse/commit/e3b616e67b))
- **workflow:** polish the block picker after a visual review ([67bf5a96f7](https://github.com/powerhouse-inc/powerhouse/commit/67bf5a96f7))
- **workflow:** group block picker search by piece and add source tabs ([723d7a0660](https://github.com/powerhouse-inc/powerhouse/commit/723d7a0660))
- **reactor-router:** the routing IReactorClient over IRoutableBackend ([772aefe6ec](https://github.com/powerhouse-inc/powerhouse/commit/772aefe6ec))
- **switchboard:** stop the workflow runtime when the singleton is lost ([3936e68b76](https://github.com/powerhouse-inc/powerhouse/commit/3936e68b76))
- **reactor-workflow:** claim the workflow singleton before composing ([98a51ff9ab](https://github.com/powerhouse-inc/powerhouse/commit/98a51ff9ab))

### 🩹 Fixes

- **reactor-workflow:** fetch and install a piece and its external dependencies from its package's registry ([5695a00846](https://github.com/powerhouse-inc/powerhouse/commit/5695a00846))
- **workflow:** address block picker review findings ([1c69224191](https://github.com/powerhouse-inc/powerhouse/commit/1c69224191))
- **reactor-workflow:** retry the lease table's DDL on duplicate_object too ([6ff55be239](https://github.com/powerhouse-inc/powerhouse/commit/6ff55be239))
- **reactor-workflow:** rewind a stopped trigger's cursor and release its claims in one write ([00b2c97266](https://github.com/powerhouse-inc/powerhouse/commit/00b2c97266))
- **reactor-workflow:** journal a webhook delivery as a PENDING run before firing it ([6979fcdce0](https://github.com/powerhouse-inc/powerhouse/commit/6979fcdce0))
- **reactor-workflow:** journal a lane's firings in the write that consumes their source ([5beefc4cb7](https://github.com/powerhouse-inc/powerhouse/commit/5beefc4cb7))
- **reactor-workflow:** journal a piece item as a PENDING run before firing it ([4f30368008](https://github.com/powerhouse-inc/powerhouse/commit/4f30368008))
- **reactor-workflow:** treat whatever the stop cut short on the trigger lane as its refusal ([0c1fe351a9](https://github.com/powerhouse-inc/powerhouse/commit/0c1fe351a9))
- **reactor-workflow:** log lane work a shutdown refused at debug, and re-arm no retry for it ([db728d4091](https://github.com/powerhouse-inc/powerhouse/commit/db728d4091))
- **reactor-workflow:** give back a dedupe key whose fire the stopped lane refused ([b4d3b71407](https://github.com/powerhouse-inc/powerhouse/commit/b4d3b71407))
- **reactor-workflow:** run nothing on the trigger lane after the supervisor stops ([373c7ba258](https://github.com/powerhouse-inc/powerhouse/commit/373c7ba258))
- **reactor-workflow:** refuse operations after shutdown instead of acknowledging them ([3b500409da](https://github.com/powerhouse-inc/powerhouse/commit/3b500409da))
- **reactor-workflow:** apply no failure mode to a run the shutdown killed ([c43e3795b7](https://github.com/powerhouse-inc/powerhouse/commit/c43e3795b7))
- **reactor-api:** forget a webhook's dedupe key only when the handler says it did not process it ([f8422e50d3](https://github.com/powerhouse-inc/powerhouse/commit/f8422e50d3))
- **reactor-workflow:** answer 503 when a sync webhook's runtime shuts down under it ([dbc7231f8c](https://github.com/powerhouse-inc/powerhouse/commit/dbc7231f8c))
- **reactor-workflow:** tell a self-fence from a takeover, and restart on the former ([d237e1ac51](https://github.com/powerhouse-inc/powerhouse/commit/d237e1ac51))
- **reactor-workflow:** release the lease row after a self-fence ([8b89908e04](https://github.com/powerhouse-inc/powerhouse/commit/8b89908e04))
- **switchboard:** retry the workflow singleton after a refused boot ([62b41a8023](https://github.com/powerhouse-inc/powerhouse/commit/62b41a8023))
- **reactor-workflow:** run no queued firing after shutdown ([a1d6137e4d](https://github.com/powerhouse-inc/powerhouse/commit/a1d6137e4d))
- **reactor-workflow:** close out an adopted run, and never reopen the journal, after shutdown ([b31d564439](https://github.com/powerhouse-inc/powerhouse/commit/b31d564439))
- **reactor-workflow:** retry the lease table's DDL once when two hosts race it ([71769db843](https://github.com/powerhouse-inc/powerhouse/commit/71769db843))
- **reactor-workflow:** fence a singleton holder that cannot renew ([bc4b81edca](https://github.com/powerhouse-inc/powerhouse/commit/bc4b81edca))
- **reactor-workflow:** never take the singleton from a live holder of the same name ([9f6750789d](https://github.com/powerhouse-inc/powerhouse/commit/9f6750789d))
- **reactor-workflow:** time the singleton lease on the database clock ([0809df708f](https://github.com/powerhouse-inc/powerhouse/commit/0809df708f))
- **reactor-workflow:** start no run once the runtime has shut down ([97fe837ddc](https://github.com/powerhouse-inc/powerhouse/commit/97fe837ddc))
- **reactor-workflow:** renew the singleton lease from the claim ([7ef58a3585](https://github.com/powerhouse-inc/powerhouse/commit/7ef58a3585))
- **reactor-workflow:** key the singleton lease on a per-claim instance ([4f59977b55](https://github.com/powerhouse-inc/powerhouse/commit/4f59977b55))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Opus 5.5

## 6.2.3-dev.50 (2026-10-09)

### 🚀 Features

- **reactor-workflow:** stream, cache and authorize step attachments ([2c33603d58](https://github.com/powerhouse-inc/powerhouse/commit/2c33603d58))
- **reactor-workflow:** trace runs, steps, workers and reactor calls with a host-supplied tracer and meter ([d42c5d9053](https://github.com/powerhouse-inc/powerhouse/commit/d42c5d9053))
- **reactor-workflow:** an in-memory park state seeded from the store ([3f77add59a](https://github.com/powerhouse-inc/powerhouse/commit/3f77add59a))
- **reactor-workflow:** enforce the policy knobs, or mark them unenforced ([ef311827ef](https://github.com/powerhouse-inc/powerhouse/commit/ef311827ef))

### 🩹 Fixes

- **registry:** stop Verdaccio dropping a package write when Windows refuses the rename ([79636fd438](https://github.com/powerhouse-inc/powerhouse/commit/79636fd438))
- **reactor-workflow:** clear a deleted workflow's park in its own forget task ([d7bc6ff577](https://github.com/powerhouse-inc/powerhouse/commit/d7bc6ff577))
- **reactor-workflow:** release a disabled or deleted workflow's park off the ingestion path ([75adede41b](https://github.com/powerhouse-inc/powerhouse/commit/75adede41b))
- **reactor-workflow:** keep a parked trigger's renewal schedule ([4f075b5c31](https://github.com/powerhouse-inc/powerhouse/commit/4f075b5c31))
- **reactor-workflow:** clear a deleted workflow's park on the supervisor's lane ([05e14bc8a5](https://github.com/powerhouse-inc/powerhouse/commit/05e14bc8a5))
- **reactor-workflow:** apply one workflow's registrations in arrival order ([d24a7460eb](https://github.com/powerhouse-inc/powerhouse/commit/d24a7460eb))
- **reactor-workflow:** let a park block only the version that failed ([862298ecea](https://github.com/powerhouse-inc/powerhouse/commit/862298ecea))
- **reactor-workflow:** write parks on the trigger supervisor's lane ([2d00ad74e7](https://github.com/powerhouse-inc/powerhouse/commit/2d00ad74e7))
- **reactor-workflow:** register again after undoing a park a change made stale ([eaa16a59f9](https://github.com/powerhouse-inc/powerhouse/commit/eaa16a59f9))
- **reactor-workflow:** keep a parked ERROR row's retry, so lifting the park arms afresh ([8674d89bf4](https://github.com/powerhouse-inc/powerhouse/commit/8674d89bf4))
- **reactor-workflow:** let a run its deadline cancelled be rerun ([77196c4fb5](https://github.com/powerhouse-inc/powerhouse/commit/77196c4fb5))
- **reactor-workflow:** apply the host-call cap to trigger hooks and design calls ([2ef101fb89](https://github.com/powerhouse-inc/powerhouse/commit/2ef101fb89))
- **reactor-workflow:** never arm a supervised trigger while its workflow is parked ([a458c331f2](https://github.com/powerhouse-inc/powerhouse/commit/a458c331f2))
- **reactor-workflow:** release a parked piece trigger's subscription on disable ([ec21ba9d7a](https://github.com/powerhouse-inc/powerhouse/commit/ec21ba9d7a))
- **reactor-workflow:** answer a refused sync webhook firing with 409 or 429 ([cfd314e9a7](https://github.com/powerhouse-inc/powerhouse/commit/cfd314e9a7))
- **reactor-workflow:** fail an adopted run whose park check throws ([d9051d4e13](https://github.com/powerhouse-inc/powerhouse/commit/d9051d4e13))
- **reactor-workflow:** check the run deadline only before a step executes ([3e7eb93da5](https://github.com/powerhouse-inc/powerhouse/commit/3e7eb93da5))
- **reactor-workflow:** re-run a truncated step on rerun when it only reads ([7a4edc33a4](https://github.com/powerhouse-inc/powerhouse/commit/7a4edc33a4))
- **reactor-workflow:** clear a PARKED trigger row on any disable ([4c9b50b917](https://github.com/powerhouse-inc/powerhouse/commit/4c9b50b917))
- **reactor-workflow:** park only the workflow version that failed ([6886ab5b69](https://github.com/powerhouse-inc/powerhouse/commit/6886ab5b69))
- **reactor-workflow:** key the dedupe NULL conversion on its own mark ([edd34aaadb](https://github.com/powerhouse-inc/powerhouse/commit/edd34aaadb))
- **reactor-workflow:** let an unjournaled fire take a claim that never landed ([744e61e798](https://github.com/powerhouse-inc/powerhouse/commit/744e61e798))
- **reactor-workflow:** re-read the workflow after a firing waits for its slot ([08360364a2](https://github.com/powerhouse-inc/powerhouse/commit/08360364a2))
- **reactor-workflow:** hold a PARK for every trigger kind until a re-publish ([69eeee3e1f](https://github.com/powerhouse-inc/powerhouse/commit/69eeee3e1f))
- **reactor-workflow:** apply onFailure only to a trigger's own runs ([4f0ca2584c](https://github.com/powerhouse-inc/powerhouse/commit/4f0ca2584c))
- **reactor-workflow:** end a host call before the step's kill deadline ([3d831fedc1](https://github.com/powerhouse-inc/powerhouse/commit/3d831fedc1))
- **reactor-workflow:** keep a fired dedupe key a duplicate after the claim protocol ([5386efe810](https://github.com/powerhouse-inc/powerhouse/commit/5386efe810))
- **reactor-workflow:** bound the QUEUE lane, and start the deadline at firing ([6ab1cf6b1c](https://github.com/powerhouse-inc/powerhouse/commit/6ab1cf6b1c))
- **reactor-workflow:** keep the truncation fact across a second rerun ([fdcfecaaea](https://github.com/powerhouse-inc/powerhouse/commit/fdcfecaaea))
- **reactor-workflow:** refuse an unavailable value a parent path reaches ([bd2ecdc6c4](https://github.com/powerhouse-inc/powerhouse/commit/bd2ecdc6c4))
- **reactor-workflow:** do not retry a deterministic resolution failure ([894ed49f4c](https://github.com/powerhouse-inc/powerhouse/commit/894ed49f4c))
- **reactor-workflow:** clip a retry wait to the run deadline ([6b8eb2f00a](https://github.com/powerhouse-inc/powerhouse/commit/6b8eb2f00a))
- **reactor-workflow:** carry INDETERMINATE through test reporting ([ada7daaa61](https://github.com/powerhouse-inc/powerhouse/commit/ada7daaa61))
- **reactor-workflow:** keep a parked trigger parked across a restart ([8c2cf4f690](https://github.com/powerhouse-inc/powerhouse/commit/8c2cf4f690))
- **reactor-workflow:** never leak the concurrency slot the gate handed out ([a6b373991b](https://github.com/powerhouse-inc/powerhouse/commit/a6b373991b))
- **reactor-workflow:** bound crash replays of one fire, and the log writes ([ac9fe0a4e0](https://github.com/powerhouse-inc/powerhouse/commit/ac9fe0a4e0))
- **reactor-workflow:** bound the run journal, and stop rerun redoing a lost side effect ([4b898216b9](https://github.com/powerhouse-inc/powerhouse/commit/4b898216b9))

### 🔥 Performance

- **reactor-workflow:** bundle the worker entry, share a private compile cache across forks, and allow CPU-profiling workers ([78ab8cc640](https://github.com/powerhouse-inc/powerhouse/commit/78ab8cc640))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Opus 5.5
- Wouter Kampmann

## 6.2.3-dev.49 (2026-10-08)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.48 (2026-10-07)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.47 (2026-10-07)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.46 (2026-10-07)

### 🚀 Features

- **connect:** load local project models in the reactor worker ([6e2929ce60](https://github.com/powerhouse-inc/powerhouse/commit/6e2929ce60))

### 🩹 Fixes

- **reactor-workflow:** journal one document-created run when the document and its drive both report it ([f9b734b06b](https://github.com/powerhouse-inc/powerhouse/commit/f9b734b06b))
- **builder-tools:** make the worker bundle survive consumer projects ([6361a66b6d](https://github.com/powerhouse-inc/powerhouse/commit/6361a66b6d))
- **reactor-workflow:** close the journal-cap residuals ([0119f56f59](https://github.com/powerhouse-inc/powerhouse/commit/0119f56f59))
- **builder-tools:** assert the vendor-dir mode only where modes exist ([f47c32a020](https://github.com/powerhouse-inc/powerhouse/commit/f47c32a020))
- **reactor-workflow:** cap trigger payloads and tame the redact regexes ([25917fe58c](https://github.com/powerhouse-inc/powerhouse/commit/25917fe58c))
- **reactor-workflow:** bound the step journal and arm trigger contexts ([878dabd2ee](https://github.com/powerhouse-inc/powerhouse/commit/878dabd2ee))

### ❤️ Thank You

- acaldas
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
- **reactor-workflow:** bound the step journal and trigger payloads ([#3177](https://github.com/powerhouse-inc/powerhouse/pull/3177))

### ❤️ Thank You

- Benjamin Jordan
- Claude Fable 5
- Claude Opus 5 (1M context)
- Wouter Kampmann

## 6.2.3-dev.43 (2026-10-05)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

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

- pass package names, step keys and error text to the logger as arguments ([fd81243791](https://github.com/powerhouse-inc/powerhouse/commit/fd81243791))
- **reactor-workflow:** pass piece labels to the logger as arguments ([f71232fd86](https://github.com/powerhouse-inc/powerhouse/commit/f71232fd86))
- **document-model:** leave unmatched @tokens in log messages as written ([0538ea019c](https://github.com/powerhouse-inc/powerhouse/commit/0538ea019c))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.39 (2026-10-02)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.38 (2026-10-01)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.37 (2026-10-01)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.36 (2026-10-01)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.35 (2026-10-01)

### 🚀 Features

- ⚠️  **registry:** serve every replica from Postgres and S3, processing publishes in a worker ([0d25d5fe35](https://github.com/powerhouse-inc/powerhouse/commit/0d25d5fe35))
- **reactor-workflow:** submit a reactor write and wait on it in slices ([5b9d3e327b](https://github.com/powerhouse-inc/powerhouse/commit/5b9d3e327b))
- **switchboard:** run the privacy add-on behind PH_PRIVACY_ENABLED ([38c9a43856](https://github.com/powerhouse-inc/powerhouse/commit/38c9a43856))
- **reactor-privacy:** erase requested documents on a serial schedule ([f4f31289a1](https://github.com/powerhouse-inc/powerhouse/commit/f4f31289a1))
- **reactor-privacy:** serve disclosure and erasure to supreme admins only ([7a6b5232cb](https://github.com/powerhouse-inc/powerhouse/commit/7a6b5232cb))
- **reactor-privacy:** scaffold the package and its migration ledger ([152ecff77b](https://github.com/powerhouse-inc/powerhouse/commit/152ecff77b))
- **reactor-drive:** erase a purged document's nodes in NodeProcessor ([5a608e73bf](https://github.com/powerhouse-inc/powerhouse/commit/5a608e73bf))
- **reactor-workflow:** erase the runs of a purged document ([eddbb70899](https://github.com/powerhouse-inc/powerhouse/commit/eddbb70899))
- **reactor-attachments:** delete a purged document's attachment references ([4121c83347](https://github.com/powerhouse-inc/powerhouse/commit/4121c83347))

### 🩹 Fixes

- **reactor-workflow:** page the registry piece catalog and fetch bundles from a folder per piece ([bc7439e3ee](https://github.com/powerhouse-inc/powerhouse/commit/bc7439e3ee))
- **reactor-workflow:** refuse to rerun a step or trigger test as a whole run ([6ff63f9042](https://github.com/powerhouse-inc/powerhouse/commit/6ff63f9042))
- **switchboard:** let workflow steps read attachments as they read documents ([b8c861360b](https://github.com/powerhouse-inc/powerhouse/commit/b8c861360b))
- **reactor-workflow:** fall back to the cloud catalog when the piece registry is down ([a72f4b53b3](https://github.com/powerhouse-inc/powerhouse/commit/a72f4b53b3))
- **reactor-workflow:** submit a reactor create and wait on it in slices ([2c1224f3e5](https://github.com/powerhouse-inc/powerhouse/commit/2c1224f3e5))
- **reactor-workflow:** refuse a late reactor submit and name one left unanswered ([bae14d56f5](https://github.com/powerhouse-inc/powerhouse/commit/bae14d56f5))
- **reactor-workflow:** bound the calls after a reactor job lands by the step deadline ([9d2456c385](https://github.com/powerhouse-inc/powerhouse/commit/9d2456c385))
- **reactor-workflow:** poll a reactor write to its outcome, not the host-call cap ([23ac79f2a6](https://github.com/powerhouse-inc/powerhouse/commit/23ac79f2a6))
- **reactor-workflow:** read the branch a reactor get names ([addd898de9](https://github.com/powerhouse-inc/powerhouse/commit/addd898de9))
- **reactor:** a drive's purge does not require a live former member ([e8266b1035](https://github.com/powerhouse-inc/powerhouse/commit/e8266b1035))
- **reactor-privacy:** warn and record lastError while a leaked purge blocks dispatch ([cd6fe4f022](https://github.com/powerhouse-inc/powerhouse/commit/cd6fe4f022))
- **reactor-privacy:** reopen every failed request with no failed item each tick ([d9c19c3837](https://github.com/powerhouse-inc/powerhouse/commit/d9c19c3837))
- **reactor-api:** ignore polled refusals of an unknown kind ([aac4a3e752](https://github.com/powerhouse-inc/powerhouse/commit/aac4a3e752))
- **reactor-api:** fail a poll with a recoverable code when a refusal is not recorded ([3ab1c92f7b](https://github.com/powerhouse-inc/powerhouse/commit/3ab1c92f7b))
- **reactor:** keep a polled marker refusal only when the marker was owed ([07cae595da](https://github.com/powerhouse-inc/powerhouse/commit/07cae595da))
- **reactor:** persist a purge refusal only from a MARKER_REFUSED dead letter ([ef2c3f4729](https://github.com/powerhouse-inc/powerhouse/commit/ef2c3f4729))
- **reactor-workflow:** reopen the run journal and fire unjournaled once ([5054629e2b](https://github.com/powerhouse-inc/powerhouse/commit/5054629e2b))
- **reactor-workflow:** erase test runs and lifecycle runs naming a purged id ([07426d1799](https://github.com/powerhouse-inc/powerhouse/commit/07426d1799))
- **reactor-workflow:** erase a purged workflow's own runs ([ece827ab5a](https://github.com/powerhouse-inc/powerhouse/commit/ece827ab5a))
- **reactor-workflow:** hold the triggers cursor while the journal is down ([7314c6c87c](https://github.com/powerhouse-inc/powerhouse/commit/7314c6c87c))
- **reactor-workflow:** disarm a workflow on its purge marker ([642617dccf](https://github.com/powerhouse-inc/powerhouse/commit/642617dccf))
- **reactor:** keep unfenced downstream read models outside the default fence ([9d38a1928a](https://github.com/powerhouse-inc/powerhouse/commit/9d38a1928a))
- **reactor-workflow:** read a purged trigger document as absent ([9202aefdf8](https://github.com/powerhouse-inc/powerhouse/commit/9202aefdf8))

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

- **reactor-workflow:** let EXISTS and DOES_NOT_EXIST test a field that is missing ([589f1e85f6](https://github.com/powerhouse-inc/powerhouse/commit/589f1e85f6))
- **reactor-workflow:** run an armed workflow's webhook deliveries while a trigger test waits ([c2db3402de](https://github.com/powerhouse-inc/powerhouse/commit/c2db3402de))
- **reactor-workflow:** migrate block_type journals to piece and block name columns ([236e2b00f0](https://github.com/powerhouse-inc/powerhouse/commit/236e2b00f0))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.33 (2026-09-30)

### 🚀 Features

- **reactor:** add catch-up operator tools and observability ([5722d7836](https://github.com/powerhouse-inc/powerhouse/commit/5722d7836))
- **reactor:** move read-model cursors to contiguous catch-up ([ae8859131](https://github.com/powerhouse-inc/powerhouse/commit/ae8859131))

### 🩹 Fixes

- **reactor:** claim a batch for each read model as it queues ([c09b1de2a](https://github.com/powerhouse-inc/powerhouse/commit/c09b1de2a))
- **reactor:** settle a probe on its own xid, not on an empty xip ([4e0f0dab9](https://github.com/powerhouse-inc/powerhouse/commit/4e0f0dab9))
- **reactor:** leave a stream to the next sweep while its live pass runs ([53112bad4](https://github.com/powerhouse-inc/powerhouse/commit/53112bad4))
- **reactor:** start a head registration at the sequence head ([e06581849](https://github.com/powerhouse-inc/powerhouse/commit/e06581849))

### ❤️ Thank You

- Benjamin Jordan
- Claude Opus 5.5

## 6.2.3-dev.32 (2026-09-29)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.31 (2026-09-29)

### 🚀 Features

- **reactor-workflow:** run an action's test method in a single-step test ([42886840b](https://github.com/powerhouse-inc/powerhouse/commit/42886840b))
- **workflow:** sign connections in with OAuth2 using their own app ([b03b33bf0](https://github.com/powerhouse-inc/powerhouse/commit/b03b33bf0))
- **reactor-workflow:** opt-in run retention sweep and dedupe cleanup for deleted workflows ([e2b6484aa](https://github.com/powerhouse-inc/powerhouse/commit/e2b6484aa))
- **reactor-workflow:** keyset-paginate the run listing through the subgraph and runs views ([d22a4eea5](https://github.com/powerhouse-inc/powerhouse/commit/d22a4eea5))
- **reactor-workflow:** renew webhook trigger subscriptions ([4fc6bfea6](https://github.com/powerhouse-inc/powerhouse/commit/4fc6bfea6))
- ⚠️  **reactor-workflow:** run published workflows through versioned pieces, the built-in core piece and step tests ([6b848bc0c](https://github.com/powerhouse-inc/powerhouse/commit/6b848bc0c))

### 🩹 Fixes

- **reactor-workflow:** count recovered runs and pruned dedupe keys off RETURNING ([0ba67ffa4](https://github.com/powerhouse-inc/powerhouse/commit/0ba67ffa4))
- **reactor-workflow:** order runs by a key that doesn't change when they start ([f15425dd8](https://github.com/powerhouse-inc/powerhouse/commit/f15425dd8))
- **reactor-workflow:** disarm a workflow's trigger when its document is deleted ([866427bc6](https://github.com/powerhouse-inc/powerhouse/commit/866427bc6))
- **reactor-workflow:** list connections past the first page ([9b611b7ff](https://github.com/powerhouse-inc/powerhouse/commit/9b611b7ff))
- **reactor-workflow:** claim dedupe and enqueue the run in one transaction ([1718ae86f](https://github.com/powerhouse-inc/powerhouse/commit/1718ae86f))

### 🔥 Performance

- **reactor-workflow:** batch run listing step and document reads ([c33a42f7d](https://github.com/powerhouse-inc/powerhouse/commit/c33a42f7d))
- **reactor-workflow:** index run listings, dedupe prunes and due triggers ([588945432](https://github.com/powerhouse-inc/powerhouse/commit/588945432))

### ⚠️  Breaking Changes

- **reactor-workflow:** run published workflows through versioned pieces, the built-in core piece and step tests  ([6b848bc0c](https://github.com/powerhouse-inc/powerhouse/commit/6b848bc0c))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.30 (2026-09-29)

### 🩹 Fixes

- **deps:** load cmd-ts's ESM build under bun, which fails to require chalk from its CJS build ([749528c71](https://github.com/powerhouse-inc/powerhouse/commit/749528c71))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.29 (2026-09-28)

### 🩹 Fixes

- **reactor-workflow:** refuse a secrets master key other than the one secrets were stored with ([87cfde0f5](https://github.com/powerhouse-inc/powerhouse/commit/87cfde0f5))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.28 (2026-09-28)

### 🚀 Features

- **reactor-workflow:** carry Activepieces layout hints, property groups and search to the editor ([4eca1e1bd](https://github.com/powerhouse-inc/powerhouse/commit/4eca1e1bd))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.27 (2026-09-28)

### 🩹 Fixes

- **reactor-workflow:** hand a fired run back only as run would serve it ([8b9237433](https://github.com/powerhouse-inc/powerhouse/commit/8b9237433))
- **reactor-workflow:** gate a run on the documents its steps were handed ([f50b602a4](https://github.com/powerhouse-inc/powerhouse/commit/f50b602a4))
- **reactor-workflow:** serve workflow reads and runs as the caller ([b2ddd126a](https://github.com/powerhouse-inc/powerhouse/commit/b2ddd126a))

### ❤️ Thank You

- Benjamin Jordan
- Claude Opus 5.5

## 6.2.3-dev.26 (2026-09-26)

### 🩹 Fixes

- **reactor-workflow:** hand a fired run back only as run would serve it ([8b9237433](https://github.com/powerhouse-inc/powerhouse/commit/8b9237433))
- **reactor-workflow:** gate a run on the documents its steps were handed ([f50b602a4](https://github.com/powerhouse-inc/powerhouse/commit/f50b602a4))
- **reactor-workflow:** serve workflow reads and runs as the caller ([b2ddd126a](https://github.com/powerhouse-inc/powerhouse/commit/b2ddd126a))

### ❤️ Thank You

- Benjamin Jordan
- Claude Opus 5.5

## 6.2.3-dev.25 (2026-09-25)

### 🚀 Features

- **reactor-workflow:** run pieces with several sign-in methods through the connection's own method ([4293a9ff8](https://github.com/powerhouse-inc/powerhouse/commit/4293a9ff8))
- **workflow:** show run data in a lazy-loaded tree with copyable references, and scope the connection picker to the drive ([1d286f4a6](https://github.com/powerhouse-inc/powerhouse/commit/1d286f4a6))
- **reactor-workflow:** record when each step starts and ends ([6f6d8a233](https://github.com/powerhouse-inc/powerhouse/commit/6f6d8a233))

### 🩹 Fixes

- **ci:** let the release skip the transpiler TypeScript 7 broke ([#36306](https://github.com/powerhouse-inc/powerhouse/issues/36306))

### ❤️ Thank You

- acaldas
- Guillermo Puente @gpuente

## 6.2.3-dev.24 (2026-09-25)

### 🚀 Features

- **reactor:** action signature integrity ([#3088](https://github.com/powerhouse-inc/powerhouse/pull/3088), [#2894](https://github.com/powerhouse-inc/powerhouse/issues/2894), [#7](https://github.com/powerhouse-inc/powerhouse/issues/7))
- **reactor-workflow:** refuse the auth and trigger features the engine can't run ([7ce03d28f](https://github.com/powerhouse-inc/powerhouse/commit/7ce03d28f))
- **reactor-workflow:** hand pieces the real run, workflow, project and step ids ([3ad6c1c60](https://github.com/powerhouse-inc/powerhouse/commit/3ad6c1c60))
- **reactor-workflow:** validate props before a piece runs, naming each field ([de6288f85](https://github.com/powerhouse-inc/powerhouse/commit/de6288f85))
- type-safe piece authoring, upstream connection hooks, and a ph build that typechecks first ([#3082](https://github.com/powerhouse-inc/powerhouse/pull/3082))

### 🩹 Fixes

- **workflow:** build after powerhouse-vetra-packages so their tsc --build runs never overlap ([#3101](https://github.com/powerhouse-inc/powerhouse/pull/3101))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Fable 5.1

## 6.2.3-dev.23 (2026-09-24)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.22 (2026-09-23)

### 🚀 Features

- **workflow:** check a connection with the piece's own auth.validate ([2ce28e650](https://github.com/powerhouse-inc/powerhouse/commit/2ce28e650))

### 🩹 Fixes

- **ci:** slice the duration-watch baseline in jq, not through head ([73db497e0](https://github.com/powerhouse-inc/powerhouse/commit/73db497e0))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.21 (2026-09-22)

### 🚀 Features

- **reactor-api:** keep a package's pieces when it comes from a registry ([06c2bc6df](https://github.com/powerhouse-inc/powerhouse/commit/06c2bc6df))
- **workflow:** install what a piece bundle declares, when it declares any ([5262361ad](https://github.com/powerhouse-inc/powerhouse/commit/5262361ad))
- **workflow:** resolve an unpinned block type the same way everywhere ([d0e6aa8cb](https://github.com/powerhouse-inc/powerhouse/commit/d0e6aa8cb))
- **workflow:** resolve an unpinned trigger piece against the catalog ([82bfa4dbe](https://github.com/powerhouse-inc/powerhouse/commit/82bfa4dbe))

### 🩹 Fixes

- **workflow:** stamp a run with a name even when the workflow has none ([ae4d9b1ad](https://github.com/powerhouse-inc/powerhouse/commit/ae4d9b1ad))
- **workflow:** keep a package piece's audience, testStrategy and handshake ([c577fdb77](https://github.com/powerhouse-inc/powerhouse/commit/c577fdb77))
- **workflow:** keep a package piece's authored output shape ([625b0b88e](https://github.com/powerhouse-inc/powerhouse/commit/625b0b88e))
- **workflow:** list the engine's own blocks, and check a fresh connection ([4513eef24](https://github.com/powerhouse-inc/powerhouse/commit/4513eef24))
- ⚠️  **workflow:** serve ctx.reactor to the reactor piece alone ([eb06f5af6](https://github.com/powerhouse-inc/powerhouse/commit/eb06f5af6))
- **workflow:** tell an unreachable catalog apart from a piece that is gone ([8492afaad](https://github.com/powerhouse-inc/powerhouse/commit/8492afaad))
- **workflow:** carry the piece file limit to the worker child ([b3b82617a](https://github.com/powerhouse-inc/powerhouse/commit/b3b82617a))
- **workflow:** stop telling people to pin a version that does not exist ([6466b6329](https://github.com/powerhouse-inc/powerhouse/commit/6466b6329))
- **workflow:** fail a dispatch whose reducer rejected the action ([992976e99](https://github.com/powerhouse-inc/powerhouse/commit/992976e99))
- **workflow:** say so when a trigger names a piece nothing can resolve ([3f673ba86](https://github.com/powerhouse-inc/powerhouse/commit/3f673ba86))

### ⚠️  Breaking Changes

- **workflow:** serve ctx.reactor to the reactor piece alone  ([eb06f5af6](https://github.com/powerhouse-inc/powerhouse/commit/eb06f5af6))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.20 (2026-09-22)

### 🚀 Features

- **workflow:** let an error branch read why the step failed ([99242e124](https://github.com/powerhouse-inc/powerhouse/commit/99242e124))

### 🩹 Fixes

- **workflow:** floor a poll cadence at a second, and default it to a minute ([5049146a6](https://github.com/powerhouse-inc/powerhouse/commit/5049146a6))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.19 (2026-09-21)

### 🩹 Fixes

- **workflow:** let a step carry an attachment ref it is not allowed to open ([a700e098a](https://github.com/powerhouse-inc/powerhouse/commit/a700e098a))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.18 (2026-09-21)

### 🚀 Features

- **workflow:** drop the hand-written first-party catalog entries ([86d0f244b](https://github.com/powerhouse-inc/powerhouse/commit/86d0f244b))
- **workflow:** read pieces from a Powerhouse registry ([f1467e0b0](https://github.com/powerhouse-inc/powerhouse/commit/f1467e0b0))

### 🩹 Fixes

- **workflow:** hand a piece the JSON it cannot parse, instead of nothing ([4aa10a946](https://github.com/powerhouse-inc/powerhouse/commit/4aa10a946))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.17 (2026-09-21)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.16 (2026-09-21)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.15 (2026-09-20)

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.14 (2026-09-19)

### 🚀 Features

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

This was a version bump only for @powerhousedao/reactor-workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.12 (2026-09-17)

### 🚀 Features

- **switchboard:** own the workflow runtime, feed it through a read model, and take workflows out of reactor-api ([#3042](https://github.com/powerhouse-inc/powerhouse/issues/3042))
- **reactor-workflow:** the workflow engine, composed in reactor-api behind the workflows flag ([cb807bf5d](https://github.com/powerhouse-inc/powerhouse/commit/cb807bf5d))
- **workflow:** the Connect-loaded workflow package, and the workflows flag in reactor-api ([0953fc254](https://github.com/powerhouse-inc/powerhouse/commit/0953fc254))
- **pieces-framework:** vendor the Activepieces piece framework as a Powerhouse package ([3da5dbea8](https://github.com/powerhouse-inc/powerhouse/commit/3da5dbea8))

### ❤️ Thank You

- acaldas