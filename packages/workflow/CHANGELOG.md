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

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.4.0-next.15 (2026-12-13)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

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
- **ph-cli:** ph run connect build takes --base and --packages-registry ([894d5a7f31](https://github.com/powerhouse-inc/powerhouse/commit/894d5a7f31))
- ⚠️  **ph-cli:** a project without hosts is an error ([33b90cff3d](https://github.com/powerhouse-inc/powerhouse/commit/33b90cff3d))

### 🩹 Fixes

- **host-core,ph-run:** linux failures in the next/6.4 checks ([0fdc5a4797](https://github.com/powerhouse-inc/powerhouse/commit/0fdc5a4797))

### ⚠️  Breaking Changes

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

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.3.0-dev.36 (2026-12-26)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.3.0-dev.32 (2026-12-22)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.3.0-dev.31 (2026-12-21)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.3.0-dev.30 (2026-12-20)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.3.0-dev.29 (2026-12-19)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.3.0-dev.7 (2026-11-21)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.3.0-dev.6 (2026-11-20)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.3.0-dev.5 (2026-11-19)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.3.0-dev.4 (2026-11-18)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.3.0-dev.3 (2026-11-17)

### 🚀 Features

- **ph-cli:** ph migrate converts schema-first document models to code-first ([054952452c](https://github.com/powerhouse-inc/powerhouse/commit/054952452c))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.2 (2026-11-16)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.3.0-dev.1 (2026-11-16)

### 🚀 Features

- **codegen:** new projects run their hosts from the package scripts ([801495395a](https://github.com/powerhouse-inc/powerhouse/commit/801495395a))

### ❤️ Thank You

- Claude
- Wouter Kampmann

## 6.2.3-dev.106 (2026-11-15)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.105 (2026-11-14)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.104 (2026-11-13)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.103 (2026-11-12)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.99 (2026-11-08)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.98 (2026-11-07)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.97 (2026-11-07)

### 🩹 Fixes

- **document-model,reactor-api,reactor-mcp,switchboard,workflow,ph-cli:** code-first models work on every host, and ph build and ph publish keep their guarantees ([1d7aeb5727](https://github.com/powerhouse-inc/powerhouse/commit/1d7aeb5727))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.2.3-dev.96 (2026-11-06)

### 🩹 Fixes

- **workflow:** reach the workflow runtime of the switchboard the call is about ([a0a8f11044](https://github.com/powerhouse-inc/powerhouse/commit/a0a8f11044))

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

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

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

### 🩹 Fixes

- **workflow:** keep undo and redo from writing to a managed workflow ([0716ce5926](https://github.com/powerhouse-inc/powerhouse/commit/0716ce5926))
- **workflow:** base-reducer 3 undo derives which rows applied ([7cdfd0cf02](https://github.com/powerhouse-inc/powerhouse/commit/7cdfd0cf02))
- **workflow:** undo and redo on a versionless document fall back to dispatch ([2a7a073324](https://github.com/powerhouse-inc/powerhouse/commit/2a7a073324))
- **workflow:** base-reducer 3 undo passes over a row that threw ([9420932c6e](https://github.com/powerhouse-inc/powerhouse/commit/9420932c6e))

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

### 🩹 Fixes

- **desktop:** the stack ships the packages its hosts' plugins come from ([faa1168ba4](https://github.com/powerhouse-inc/powerhouse/commit/faa1168ba4))
- **desktop:** pack and test the stack on Windows ([c6317e2c15](https://github.com/powerhouse-inc/powerhouse/commit/c6317e2c15))
- **reactor:** keep the trust context optional for direct callers ([1760590c37](https://github.com/powerhouse-inc/powerhouse/commit/1760590c37))

### ❤️ Thank You

- Claude Opus 5.5
- Wouter Kampmann

## 6.2.3-dev.89 (2026-11-02)

### 🚀 Features

- **workflow:** lane-routed canvas edges, loop body frame, action subtitles ([0e8e1d9123](https://github.com/powerhouse-inc/powerhouse/commit/0e8e1d9123))
- **workflow:** router, loop and sub-flow blocks ([16f3ee7c3c](https://github.com/powerhouse-inc/powerhouse/commit/16f3ee7c3c))
- **workflow:** property groups in the AI pieces and Find documents ([8286e17957](https://github.com/powerhouse-inc/powerhouse/commit/8286e17957))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.88 (2026-11-01)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.87 (2026-10-31)

### 🚀 Features

- **host-core:** warn when two compound members declare one port ([493216cf65](https://github.com/powerhouse-inc/powerhouse/commit/493216cf65))
- **document-model:** add the code-first definition kernel ([5cf4c8ec4b](https://github.com/powerhouse-inc/powerhouse/commit/5cf4c8ec4b))

### 🩹 Fixes

- **workflow:** editor undo ids come from generateActionId ([#3296](https://github.com/powerhouse-inc/powerhouse/issues/3296))

### ❤️ Thank You

- Benjamin Jordan
- Claude Opus 5.5
- Yasiel Cabrera @YasielCabrera

## 6.2.3-dev.86 (2026-10-30)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.85 (2026-10-30)

### 🚀 Features

- **workflow:** approvals, waiting runs and wait blocks in the editor ([dead08df1b](https://github.com/powerhouse-inc/powerhouse/commit/dead08df1b))
- **workflow:** a Run form for the manual trigger's inputs ([3effc302de](https://github.com/powerhouse-inc/powerhouse/commit/3effc302de))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.84 (2026-10-30)

### 🚀 Features

- **workflow:** a Run form for the manual trigger's inputs ([3effc302de](https://github.com/powerhouse-inc/powerhouse/commit/3effc302de))

### ❤️ Thank You

- acaldas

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

- **pieces-framework,reactor-workflow:** serve the reactor's write half to pieces ([194cc8b5ee](https://github.com/powerhouse-inc/powerhouse/commit/194cc8b5ee))
- **workflow:** multi-provider AI piece ([59cea966ff](https://github.com/powerhouse-inc/powerhouse/commit/59cea966ff))
- **workflow-runtime:** per-action default timeout and retry ([ed63e8839f](https://github.com/powerhouse-inc/powerhouse/commit/ed63e8839f))

### 🩹 Fixes

- **connection-editor:** read dropdown options from the catalog's staticOptions ([c6c88eec7f](https://github.com/powerhouse-inc/powerhouse/commit/c6c88eec7f))
- **workflow-runtime:** bind secrets to the connection or workflow that owns them ([40a52be27a](https://github.com/powerhouse-inc/powerhouse/commit/40a52be27a))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.80 (2026-10-29)

### 🚀 Features

- **vetra-studio:** publish @powerhousedao/vetra-studio ([8bf7e24674](https://github.com/powerhouse-inc/powerhouse/commit/8bf7e24674))
- **workflow:** managedBy, and Workflow Studio shows managed workflows read-only ([a82a126a64](https://github.com/powerhouse-inc/powerhouse/commit/a82a126a64))
- **vetra-studio:** studio sign-in, an agent logs the studio Connect in with an access token ([da56737a56](https://github.com/powerhouse-inc/powerhouse/commit/da56737a56))
- **workflow:** ctx.reactor.query, an in-process read of an index subgraph for pieces ([fba34399f4](https://github.com/powerhouse-inc/powerhouse/commit/fba34399f4))
- **document-model,codegen,reactor-api,ph-cli:** projects define their own GraphQL scalars ([968fa45a44](https://github.com/powerhouse-inc/powerhouse/commit/968fa45a44))

### 🩹 Fixes

- **workflow:** stack Workflow Studio's sidebar on narrow screens ([7c04e538be](https://github.com/powerhouse-inc/powerhouse/commit/7c04e538be))
- **ci:** install academy lint dependencies and restore codegen test cwd ([c99d5e4fe4](https://github.com/powerhouse-inc/powerhouse/commit/c99d5e4fe4))

### ❤️ Thank You

- Claude Fable 5.1
- Claude Opus 5.5
- Wouter Kampmann
- Yasiel Cabrera @YasielCabrera

## 6.2.3-dev.79 (2026-10-28)

### 🚀 Features

- ⚠️  **switchboard:** startSwitchboard(config, deps) reads only its config ([29d223ebff](https://github.com/powerhouse-inc/powerhouse/commit/29d223ebff))
- **ph-cli,codegen:** ph mcp, a stdio launcher for reactor-mcp that starts vetra on the first tool call, and generated mcp configs that run it ([c64883e693](https://github.com/powerhouse-inc/powerhouse/commit/c64883e693))
- **codegen,vetra,ph-cli,connect:** project agent guidance as a managed AGENTS.md block and skills, and eval fixes ([#3303](https://github.com/powerhouse-inc/powerhouse/pull/3303))
- take action ids from generateActionId in the drive builders and the workflow piece ([bbb8d2b5f7](https://github.com/powerhouse-inc/powerhouse/commit/bbb8d2b5f7))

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

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.76 (2026-10-25)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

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
- **shared,workflow:** the package stylesheet entry takes the theme to reference and skips source maps; workflow's stylesheet holds its own classes and vendor CSS against the design system's theme ([f3bfe645e9](https://github.com/powerhouse-inc/powerhouse/commit/f3bfe645e9))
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
- **shared,workflow:** the package stylesheet entry takes the theme to reference and skips source maps; workflow's stylesheet holds its own classes and vendor CSS against the design system's theme ([f3bfe645e9](https://github.com/powerhouse-inc/powerhouse/commit/f3bfe645e9))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.69 (2026-10-21)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.68 (2026-10-20)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.67 (2026-10-20)

### 🚀 Features

- **connect-core,connect,builder-tools,ph-cli:** plugins provide their UI; the generic plugin's UI moves to apps/connect/src/generic, and dev renders a routed project's loading shell ([e6ce70abce](https://github.com/powerhouse-inc/powerhouse/commit/e6ce70abce))
- **connect,design-system,workflow,codegen:** one Tailwind build per page; ph migrate moves style.css onto Connect's Tailwind source ([3b7d052bcd](https://github.com/powerhouse-inc/powerhouse/commit/3b7d052bcd))

### 🩹 Fixes

- **design-system,connect:** tailwind-scrollbar is a dependency, since a project's Tailwind build loads tailwind.css's plugin; the stylesheet test builds a fixture project's stylesheet ([8abc9b0476](https://github.com/powerhouse-inc/powerhouse/commit/8abc9b0476))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.66 (2026-10-20)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.65 (2026-10-20)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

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

- **workflow,vetra:** keep workflow state in the url and select nodes via the store ([ad08b5a16a](https://github.com/powerhouse-inc/powerhouse/commit/ad08b5a16a))
- **connect,builder-tools:** prerendered app shell, self-hosted font and module warm-up ([cf9b61ef86](https://github.com/powerhouse-inc/powerhouse/commit/cf9b61ef86))

### 🩹 Fixes

- **ph-cli,docker,codegen:** serve connect under a base path ([fe07684e12](https://github.com/powerhouse-inc/powerhouse/commit/fe07684e12))

### 🔥 Performance

- **connect:** trim connect's boot imports and break its barrel cycles ([dde9430d74](https://github.com/powerhouse-inc/powerhouse/commit/dde9430d74))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.62 (2026-10-16)

### 🚀 Features

- **workflow,vetra:** keep workflow state in the url and select nodes via the store ([ad08b5a16a](https://github.com/powerhouse-inc/powerhouse/commit/ad08b5a16a))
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

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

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

### 🩹 Fixes

- **ci:** read duration-watch timings from check runs and warn on API errors ([239683c51d](https://github.com/powerhouse-inc/powerhouse/commit/239683c51d))
- **tsconfig:** dedup host-core from root references now that ph-cli references it (P1.2) ([988cbc574c](https://github.com/powerhouse-inc/powerhouse/commit/988cbc574c))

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

### 🩹 Fixes

- **ci:** read duration-watch timings from check runs and warn on API errors ([239683c51d](https://github.com/powerhouse-inc/powerhouse/commit/239683c51d))
- **tsconfig:** dedup host-core from root references now that ph-cli references it (P1.2) ([988cbc574c](https://github.com/powerhouse-inc/powerhouse/commit/988cbc574c))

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

- **workflow:** field-level operations for connection config and the trigger's config, connection and version ([d81c181fb8](https://github.com/powerhouse-inc/powerhouse/commit/d81c181fb8))
- **reactor-monitor:** build remote inspection queries from the wire fields ([d16699f94e](https://github.com/powerhouse-inc/powerhouse/commit/d16699f94e))
- **workflow:** re-add the React-free ./editors/runtime entry ([de46721dd5](https://github.com/powerhouse-inc/powerhouse/commit/de46721dd5))

### 🩹 Fixes

- **workflow:** show the graph's hover cards on folded rows, keep their steps on narrow screens, and lift the open hint over the graph ([0dd86dde1b](https://github.com/powerhouse-inc/powerhouse/commit/0dd86dde1b))
- **workflow:** keep the property form's edits while earlier saves echo back ([3409ac21ec](https://github.com/powerhouse-inc/powerhouse/commit/3409ac21ec))
- **workflow:** build each schedule change on the newest config sent, not the last one echoed ([d7a5f55075](https://github.com/powerhouse-inc/powerhouse/commit/d7a5f55075))
- **reactor-workflow:** upload a step's output as a file-backed Blob ([8c943bfbeb](https://github.com/powerhouse-inc/powerhouse/commit/8c943bfbeb))
- **reactor-attachments:** hash and upload attachments without reading the whole file into memory ([f6532d6449](https://github.com/powerhouse-inc/powerhouse/commit/f6532d6449))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Opus 5.5

## 6.2.3-dev.54 (2026-10-12)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.53 (2026-10-11)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.52 (2026-10-10)

### 🚀 Features

- **ph-cli:** keep native and WebAssembly dependencies external and list them as externalDependencies ([e3b616e67b](https://github.com/powerhouse-inc/powerhouse/commit/e3b616e67b))
- **workflow:** polish the block picker after a visual review ([67bf5a96f7](https://github.com/powerhouse-inc/powerhouse/commit/67bf5a96f7))
- **workflow:** accessible, keyboard-complete block picker; ranked AI connector search ([2241f7e3ec](https://github.com/powerhouse-inc/powerhouse/commit/2241f7e3ec))
- **workflow:** two-pane block picker with keyboard navigation, recent picks and on-screen placement ([79f9cfa795](https://github.com/powerhouse-inc/powerhouse/commit/79f9cfa795))
- **workflow:** group block picker search by piece and add source tabs ([723d7a0660](https://github.com/powerhouse-inc/powerhouse/commit/723d7a0660))
- **reactor-router:** the routing IReactorClient over IRoutableBackend ([772aefe6ec](https://github.com/powerhouse-inc/powerhouse/commit/772aefe6ec))
- **reactor-workflow:** claim the workflow singleton before composing ([98a51ff9ab](https://github.com/powerhouse-inc/powerhouse/commit/98a51ff9ab))

### 🩹 Fixes

- **workflow:** let an untouched interval field follow outside changes ([fef1916cb4](https://github.com/powerhouse-inc/powerhouse/commit/fef1916cb4))
- **workflow:** keep typed interval while a slower save echoes back ([#3196](https://github.com/powerhouse-inc/powerhouse/issues/3196))
- **workflow:** address block picker review findings ([1c69224191](https://github.com/powerhouse-inc/powerhouse/commit/1c69224191))
- **workflow:** close the block picker on canvas clicks and soften match highlights ([23286ceb9d](https://github.com/powerhouse-inc/powerhouse/commit/23286ceb9d))
- **workflow:** label the cloud catalog tab Integrations ([8f14e04a71](https://github.com/powerhouse-inc/powerhouse/commit/8f14e04a71))
- **reactor-workflow:** never take the singleton from a live holder of the same name ([9f6750789d](https://github.com/powerhouse-inc/powerhouse/commit/9f6750789d))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Opus 5.5

## 6.2.3-dev.51 (2026-10-10)

### 🚀 Features

- **ph-cli:** keep native and WebAssembly dependencies external and list them as externalDependencies ([e3b616e67b](https://github.com/powerhouse-inc/powerhouse/commit/e3b616e67b))
- **workflow:** polish the block picker after a visual review ([67bf5a96f7](https://github.com/powerhouse-inc/powerhouse/commit/67bf5a96f7))
- **workflow:** accessible, keyboard-complete block picker; ranked AI connector search ([2241f7e3ec](https://github.com/powerhouse-inc/powerhouse/commit/2241f7e3ec))
- **workflow:** two-pane block picker with keyboard navigation, recent picks and on-screen placement ([79f9cfa795](https://github.com/powerhouse-inc/powerhouse/commit/79f9cfa795))
- **workflow:** group block picker search by piece and add source tabs ([723d7a0660](https://github.com/powerhouse-inc/powerhouse/commit/723d7a0660))
- **reactor-router:** the routing IReactorClient over IRoutableBackend ([772aefe6ec](https://github.com/powerhouse-inc/powerhouse/commit/772aefe6ec))
- **reactor-workflow:** claim the workflow singleton before composing ([98a51ff9ab](https://github.com/powerhouse-inc/powerhouse/commit/98a51ff9ab))

### 🩹 Fixes

- **workflow:** let an untouched interval field follow outside changes ([fef1916cb4](https://github.com/powerhouse-inc/powerhouse/commit/fef1916cb4))
- **workflow:** keep typed interval while a slower save echoes back ([#3196](https://github.com/powerhouse-inc/powerhouse/issues/3196))
- **workflow:** address block picker review findings ([1c69224191](https://github.com/powerhouse-inc/powerhouse/commit/1c69224191))
- **workflow:** close the block picker on canvas clicks and soften match highlights ([23286ceb9d](https://github.com/powerhouse-inc/powerhouse/commit/23286ceb9d))
- **workflow:** label the cloud catalog tab Integrations ([8f14e04a71](https://github.com/powerhouse-inc/powerhouse/commit/8f14e04a71))
- **reactor-workflow:** never take the singleton from a live holder of the same name ([9f6750789d](https://github.com/powerhouse-inc/powerhouse/commit/9f6750789d))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Opus 5.5

## 6.2.3-dev.50 (2026-10-09)

### 🚀 Features

- **reactor-workflow:** stream, cache and authorize step attachments ([2c33603d58](https://github.com/powerhouse-inc/powerhouse/commit/2c33603d58))
- **reactor-workflow:** trace runs, steps, workers and reactor calls with a host-supplied tracer and meter ([d42c5d9053](https://github.com/powerhouse-inc/powerhouse/commit/d42c5d9053))
- **reactor-workflow:** enforce the policy knobs, or mark them unenforced ([ef311827ef](https://github.com/powerhouse-inc/powerhouse/commit/ef311827ef))

### 🩹 Fixes

- **registry:** stop Verdaccio dropping a package write when Windows refuses the rename ([79636fd438](https://github.com/powerhouse-inc/powerhouse/commit/79636fd438))
- **reactor-workflow:** let a run its deadline cancelled be rerun ([77196c4fb5](https://github.com/powerhouse-inc/powerhouse/commit/77196c4fb5))
- **workflow:** show an INDETERMINATE step test as a warning, not a pass ([890c30ba59](https://github.com/powerhouse-inc/powerhouse/commit/890c30ba59))
- **reactor-workflow:** bound the run journal, and stop rerun redoing a lost side effect ([4b898216b9](https://github.com/powerhouse-inc/powerhouse/commit/4b898216b9))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Opus 5.5
- Wouter Kampmann

## 6.2.3-dev.49 (2026-10-08)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.48 (2026-10-07)

### 🚀 Features

- **workflow:** more room between a workflow's trigger and its first step ([73cd872a34](https://github.com/powerhouse-inc/powerhouse/commit/73cd872a34))
- **workflow:** collapsible overview rows, and workflow graphs that wrap ([6c70cc8082](https://github.com/powerhouse-inc/powerhouse/commit/6c70cc8082))
- **workflow:** name a reactor trigger by the document and action it waits for ([d286a108e4](https://github.com/powerhouse-inc/powerhouse/commit/d286a108e4))

### 🩹 Fixes

- **workflow:** a step's only way out stays on its lane ([9151bf6b95](https://github.com/powerhouse-inc/powerhouse/commit/9151bf6b95))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.47 (2026-10-07)

### 🚀 Features

- **workflow:** edit a workflow's description in the editor and show it on the overview ([77f6e625f9](https://github.com/powerhouse-inc/powerhouse/commit/77f6e625f9))
- **workflow:** back and forward walk the workflows visited in the studio ([f6bda90d6c](https://github.com/powerhouse-inc/powerhouse/commit/f6bda90d6c))
- **workflow:** horizontal workflow graph on the studio overview and workflow page ([98784e4d17](https://github.com/powerhouse-inc/powerhouse/commit/98784e4d17))
- **workflow:** drag-and-drop workflow order in the studio sidebar and overview ([763f001f9c](https://github.com/powerhouse-inc/powerhouse/commit/763f001f9c))

### 🩹 Fixes

- **workflow:** scrolling past the studio's end no longer shifts it inside Connect ([074603d4f0](https://github.com/powerhouse-inc/powerhouse/commit/074603d4f0))
- **workflow:** connection fields show names and flag documents that are not connections ([54f6c5b9df](https://github.com/powerhouse-inc/powerhouse/commit/54f6c5b9df))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.46 (2026-10-07)

### 🚀 Features

- **connect:** load local project models in the reactor worker ([6e2929ce60](https://github.com/powerhouse-inc/powerhouse/commit/6e2929ce60))

### 🩹 Fixes

- **builder-tools:** make the worker bundle survive consumer projects ([6361a66b6d](https://github.com/powerhouse-inc/powerhouse/commit/6361a66b6d))
- **builder-tools:** assert the vendor-dir mode only where modes exist ([f47c32a020](https://github.com/powerhouse-inc/powerhouse/commit/f47c32a020))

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

### ❤️ Thank You

- Benjamin Jordan
- Claude Fable 5
- Claude Opus 5 (1M context)
- Wouter Kampmann

## 6.2.3-dev.43 (2026-10-05)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.38 (2026-10-01)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.37 (2026-10-01)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.36 (2026-10-01)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.35 (2026-10-01)

### 🚀 Features

- ⚠️  **registry:** serve every replica from Postgres and S3, processing publishes in a worker ([0d25d5fe35](https://github.com/powerhouse-inc/powerhouse/commit/0d25d5fe35))
- **switchboard:** run the privacy add-on behind PH_PRIVACY_ENABLED ([38c9a43856](https://github.com/powerhouse-inc/powerhouse/commit/38c9a43856))
- **reactor-privacy:** erase requested documents on a serial schedule ([f4f31289a1](https://github.com/powerhouse-inc/powerhouse/commit/f4f31289a1))
- **reactor-privacy:** serve disclosure and erasure to supreme admins only ([7a6b5232cb](https://github.com/powerhouse-inc/powerhouse/commit/7a6b5232cb))
- **reactor-privacy:** scaffold the package and its migration ledger ([152ecff77b](https://github.com/powerhouse-inc/powerhouse/commit/152ecff77b))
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

- **workflow:** tell agents that publishing does not enable a workflow ([cbed7db121](https://github.com/powerhouse-inc/powerhouse/commit/cbed7db121))
- **workflow:** show a failed publish's error once the draft banner is gone ([f8278642aa](https://github.com/powerhouse-inc/powerhouse/commit/f8278642aa))
- **workflow:** drop the test of a block an undo removes, and settle a failed undo ([12c5073697](https://github.com/powerhouse-inc/powerhouse/commit/12c5073697))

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

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.31 (2026-09-29)

### 🚀 Features

- **workflow:** sign connections in with OAuth2 using their own app ([b03b33bf0](https://github.com/powerhouse-inc/powerhouse/commit/b03b33bf0))
- **reactor-workflow:** opt-in run retention sweep and dedupe cleanup for deleted workflows ([e2b6484aa](https://github.com/powerhouse-inc/powerhouse/commit/e2b6484aa))
- **reactor-workflow:** keyset-paginate the run listing through the subgraph and runs views ([d22a4eea5](https://github.com/powerhouse-inc/powerhouse/commit/d22a4eea5))
- **workflow:** publishing, step testing, versions, computed validity, ports and typed variables in the editors ([e2be02d2d](https://github.com/powerhouse-inc/powerhouse/commit/e2be02d2d))
- ⚠️  **workflow:** piece fields, publishing, skip, tests and typed variables in the workflow model ([60fb3777f](https://github.com/powerhouse-inc/powerhouse/commit/60fb3777f))

### 🩹 Fixes

- **workflow:** keep the field focused and the tree up while picking data ([5e93b1a38](https://github.com/powerhouse-inc/powerhouse/commit/5e93b1a38))
- **workflow:** open the panel for an added block and keep the connection field hidden until its form loads ([7edc28408](https://github.com/powerhouse-inc/powerhouse/commit/7edc28408))
- **workflow:** name canvas add buttons and retry a failed catalog load ([2d43667fc](https://github.com/powerhouse-inc/powerhouse/commit/2d43667fc))
- **workflow:** reword the variable type description so the subgraph doesn't read it as a type declaration ([030bad026](https://github.com/powerhouse-inc/powerhouse/commit/030bad026))
- ⚠️  **workflow:** read reactor piece ids, JSON and action input strictly ([1282ff102](https://github.com/powerhouse-inc/powerhouse/commit/1282ff102))

### ⚠️  Breaking Changes

- **workflow:** read reactor piece ids, JSON and action input strictly  ([1282ff102](https://github.com/powerhouse-inc/powerhouse/commit/1282ff102))
- **workflow:** piece fields, publishing, skip, tests and typed variables in the workflow model  ([60fb3777f](https://github.com/powerhouse-inc/powerhouse/commit/60fb3777f))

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

- **workflow:** split drive and folder, and give the reactor steps an action form ([b1939e431](https://github.com/powerhouse-inc/powerhouse/commit/b1939e431))
- **workflow:** render every Activepieces prop type and layout hint in the step form ([908e74733](https://github.com/powerhouse-inc/powerhouse/commit/908e74733))

### 🩹 Fixes

- **workflow:** reset source search on dismiss, keep picked labels, commit colour once, fold block descriptions ([585993cb6](https://github.com/powerhouse-inc/powerhouse/commit/585993cb6))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.27 (2026-09-28)

### 🩹 Fixes

- **workflow:** name a piece run's trigger in the runs table instead of showing its block type ([83b2956b4](https://github.com/powerhouse-inc/powerhouse/commit/83b2956b4))
- **workflow:** end long logo chains in +N instead of overflowing the next column ([8730c9407](https://github.com/powerhouse-inc/powerhouse/commit/8730c9407))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.26 (2026-09-26)

### 🩹 Fixes

- **workflow:** name a piece run's trigger in the runs table instead of showing its block type ([83b2956b4](https://github.com/powerhouse-inc/powerhouse/commit/83b2956b4))
- **workflow:** end long logo chains in +N instead of overflowing the next column ([8730c9407](https://github.com/powerhouse-inc/powerhouse/commit/8730c9407))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.25 (2026-09-25)

### 🚀 Features

- **workflow:** let a connection choose among its piece's sign-in methods ([ddd04de0d](https://github.com/powerhouse-inc/powerhouse/commit/ddd04de0d))
- **workflow:** show run data in a lazy-loaded tree with copyable references, and scope the connection picker to the drive ([1d286f4a6](https://github.com/powerhouse-inc/powerhouse/commit/1d286f4a6))
- **workflow:** one editor header, a schedule builder, run timelines and connection checks ([b11c4710e](https://github.com/powerhouse-inc/powerhouse/commit/b11c4710e))
- **reactor-workflow:** record when each step starts and ends ([6f6d8a233](https://github.com/powerhouse-inc/powerhouse/commit/6f6d8a233))
- **workflow:** show saved connection secrets as locked cards with replace, reveal and reference controls ([fc59e6829](https://github.com/powerhouse-inc/powerhouse/commit/fc59e6829))
- **workflow:** a workflow overview, run chains, plain-language triggers and a Last run tab ([39866eac5](https://github.com/powerhouse-inc/powerhouse/commit/39866eac5))
- **workflow:** restyle Studio and the editors on theme tokens, with a two-tab step panel ([52732d931](https://github.com/powerhouse-inc/powerhouse/commit/52732d931))

### 🩹 Fixes

- **ci:** let the release skip the transpiler TypeScript 7 broke ([#36306](https://github.com/powerhouse-inc/powerhouse/issues/36306))
- **workflow:** full step references, drop other sign-in methods' secrets on switch, and read older interval schedules ([b36799493](https://github.com/powerhouse-inc/powerhouse/commit/b36799493))
- **workflow:** keep the step track's rings unclipped and draw its logos with BlockLogo ([ee519671d](https://github.com/powerhouse-inc/powerhouse/commit/ee519671d))
- **workflow:** size the dark-mode logo tile's padding in pixels ([f83a63762](https://github.com/powerhouse-inc/powerhouse/commit/f83a63762))
- **workflow:** name piece actions and triggers by their catalog names ([8561f9806](https://github.com/powerhouse-inc/powerhouse/commit/8561f9806))
- **workflow:** bind field labels to their controls and keep Select keyboard-operable ([dc573eb54](https://github.com/powerhouse-inc/powerhouse/commit/dc573eb54))

### ❤️ Thank You

- acaldas
- Guillermo Puente @gpuente

## 6.2.3-dev.24 (2026-09-25)

### 🚀 Features

- **reactor:** action signature integrity ([#3088](https://github.com/powerhouse-inc/powerhouse/pull/3088), [#2894](https://github.com/powerhouse-inc/powerhouse/issues/2894), [#7](https://github.com/powerhouse-inc/powerhouse/issues/7))
- **reactor-workflow:** refuse the auth and trigger features the engine can't run ([7ce03d28f](https://github.com/powerhouse-inc/powerhouse/commit/7ce03d28f))

### 🩹 Fixes

- **workflow:** build after powerhouse-vetra-packages so their tsc --build runs never overlap ([#3101](https://github.com/powerhouse-inc/powerhouse/pull/3101))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Fable 5.1

## 6.2.3-dev.23 (2026-09-24)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.22 (2026-09-23)

### 🩹 Fixes

- **ci:** slice the duration-watch baseline in jq, not through head ([73db497e0](https://github.com/powerhouse-inc/powerhouse/commit/73db497e0))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.21 (2026-09-22)

### 🩹 Fixes

- **workflow:** fail a dispatch whose reducer rejected the action ([992976e99](https://github.com/powerhouse-inc/powerhouse/commit/992976e99))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.20 (2026-09-22)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.19 (2026-09-21)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.18 (2026-09-21)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.17 (2026-09-21)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.16 (2026-09-21)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.15 (2026-09-20)

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/workflow to align it with other projects, there were no code changes.

## 6.2.3-dev.12 (2026-09-17)

### 🚀 Features

- **switchboard:** own the workflow runtime, feed it through a read model, and take workflows out of reactor-api ([#3042](https://github.com/powerhouse-inc/powerhouse/issues/3042))
- **reactor-workflow:** the workflow engine, composed in reactor-api behind the workflows flag ([cb807bf5d](https://github.com/powerhouse-inc/powerhouse/commit/cb807bf5d))
- **workflow:** the Connect-loaded workflow package, and the workflows flag in reactor-api ([0953fc254](https://github.com/powerhouse-inc/powerhouse/commit/0953fc254))
- **pieces-framework:** vendor the Activepieces piece framework as a Powerhouse package ([3da5dbea8](https://github.com/powerhouse-inc/powerhouse/commit/3da5dbea8))

### ❤️ Thank You

- acaldas