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
- **devtools:** stop the mount bundle from naming source maps it does not ship ([#3467](https://github.com/powerhouse-inc/powerhouse/pull/3467))
- **ph-cli:** accept --ignore-type-errors where the build suggests it ([#3465](https://github.com/powerhouse-inc/powerhouse/pull/3465))
- **deps:** accept the zod a 6.2 project pins ([94b2e0909b](https://github.com/powerhouse-inc/powerhouse/commit/94b2e0909b))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.4.0-next.16 (2026-12-15)

This was a version bump only for @powerhousedao/devtools to align it with other projects, there were no code changes.

## 6.4.0-next.15 (2026-12-13)

This was a version bump only for @powerhousedao/devtools to align it with other projects, there were no code changes.

## 6.4.0-next.14 (2026-12-11)

### 🚀 Features

- **document-model,codegen,devtools:** one legacy document model detector ([0a409957ed](https://github.com/powerhouse-inc/powerhouse/commit/0a409957ed))
- **devtools:** offer the right action for each kind of subgraph directory ([8f0468cfaa](https://github.com/powerhouse-inc/powerhouse/commit/8f0468cfaa))
- **devtools:** show project problems outside the module checks ([2f630482e2](https://github.com/powerhouse-inc/powerhouse/commit/2f630482e2))
- **academy:** check docs-next pages with pnpm verify in CI ([8b5acef89a](https://github.com/powerhouse-inc/powerhouse/commit/8b5acef89a))
- **academy:** add docs-next writer, verifier and gap-search agents ([c6eba159b6](https://github.com/powerhouse-inc/powerhouse/commit/c6eba159b6))
- **ph-cli,ph-cmd:** generate the command lists from the registered commands ([2e28ad1601](https://github.com/powerhouse-inc/powerhouse/commit/2e28ad1601))
- **devtools:** move agent setup into its own Agents panel ([c9b6db51ce](https://github.com/powerhouse-inc/powerhouse/commit/c9b6db51ce))
- **devtools:** show the package's manifest details in Overview ([16d20ab887](https://github.com/powerhouse-inc/powerhouse/commit/16d20ab887))
- **codegen,ph-cli,connect:** stop shipping and syncing agent skills ([287e6f3513](https://github.com/powerhouse-inc/powerhouse/commit/287e6f3513))

### 🩹 Fixes

- **ci:** fail the commit check when pnpm install rewrites a tsconfig ([a9a5dbecea](https://github.com/powerhouse-inc/powerhouse/commit/a9a5dbecea))
- **release:** push the release commit and tag atomically and rebase over local changes ([4279e7961d](https://github.com/powerhouse-inc/powerhouse/commit/4279e7961d))
- **codegen,ph-cli:** ph migrate keeps a model's exported names and converts what it refused ([2642b37e5e](https://github.com/powerhouse-inc/powerhouse/commit/2642b37e5e))
- **document-model,codegen,ph-cli:** store code-first module and operation names as legacy models do ([4b45a77e2c](https://github.com/powerhouse-inc/powerhouse/commit/4b45a77e2c))

### ❤️ Thank You

- Claude Opus 5.5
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
- **devtools:** mark legacy document models and subgraphs ([471b1ec4d9](https://github.com/powerhouse-inc/powerhouse/commit/471b1ec4d9))
- **devtools:** let a panel show a mark beside its problem count ([130df66ec6](https://github.com/powerhouse-inc/powerhouse/commit/130df66ec6))
- **reactor-api,connect:** warn in development about legacy document models and legacy subgraphs ([ca53b49cf0](https://github.com/powerhouse-inc/powerhouse/commit/ca53b49cf0))
- **shared,renown,reactor-browser:** the 6.4 line signs in at renown.id on staging ([e55675bb3e](https://github.com/powerhouse-inc/powerhouse/commit/e55675bb3e))
- **clint:** an agent's discovered reactor tools run here, signed as its session ([55576e2313](https://github.com/powerhouse-inc/powerhouse/commit/55576e2313))
- **clint:** a cli that names no identity signs as the person who runs it ([a5a91139fb](https://github.com/powerhouse-inc/powerhouse/commit/a5a91139fb))
- **document-model,reactor-api:** finalize the authoring API names and drop @experimental ([e7563fa1ca](https://github.com/powerhouse-inc/powerhouse/commit/e7563fa1ca))

### 🩹 Fixes

- **ci:** build packages/vetra in the shard that tests ph-cli ([2fd66d342e](https://github.com/powerhouse-inc/powerhouse/commit/2fd66d342e))
- **devtools:** match the legacy migration prompts to ph migrate in 6.3 ([#3422](https://github.com/powerhouse-inc/powerhouse/issues/3422))
- **ph-cli,codegen:** ph migrate handles every legacy document model layout ([6a7db5c163](https://github.com/powerhouse-inc/powerhouse/commit/6a7db5c163))
- **ph-cli,codegen:** ph migrate --subgraphs skips a defineIndexSubgraph subgraph ([6dc523f103](https://github.com/powerhouse-inc/powerhouse/commit/6dc523f103))
- **devtools:** keep the box shadow of popups in a shadow root ([6d9769ceba](https://github.com/powerhouse-inc/powerhouse/commit/6d9769ceba))
- **reactor-api,test-switchboard:** the consent pages' own buttons work in a browser ([7b698d9e62](https://github.com/powerhouse-inc/powerhouse/commit/7b698d9e62))
- **devtools:** use the official Powerhouse logo ([960ceca529](https://github.com/powerhouse-inc/powerhouse/commit/960ceca529))

### ❤️ Thank You

- Claude Opus 5.5
- Frank Pfeift
- Wouter Kampmann
- Yasiel Cabrera @YasielCabrera

## 6.4.0-next.6 (2026-11-25)

This was a version bump only for @powerhousedao/devtools to align it with other projects, there were no code changes.

## 6.4.0-next.5 (2026-11-25)

### 🚀 Features

- **devtools:** show a model's state schema as a diagram ([fba4774787](https://github.com/powerhouse-inc/powerhouse/commit/fba4774787))
- **devtools:** read a GraphQL schema as a graph of declarations ([d698bbad1c](https://github.com/powerhouse-inc/powerhouse/commit/d698bbad1c))
- **ph-cli:** generate --name creates the new authoring form, remove --code-first ([d15cb4f627](https://github.com/powerhouse-inc/powerhouse/commit/d15cb4f627))
- **ph-cli:** ph mcp signs an mcp client's writes as the client's own session ([56e89cb281](https://github.com/powerhouse-inc/powerhouse/commit/56e89cb281))
- **devtools:** title both bars "PH DevTools" ([3d7d523faa](https://github.com/powerhouse-inc/powerhouse/commit/3d7d523faa))
- **devtools:** add DevTools as a Connect dev-server plugin ([979e32758a](https://github.com/powerhouse-inc/powerhouse/commit/979e32758a))

### 🩹 Fixes

- **devtools:** indent the JSON of initial states and examples ([d1751851ee](https://github.com/powerhouse-inc/powerhouse/commit/d1751851ee))

### ❤️ Thank You

- Claude Opus 5.5
- Wouter Kampmann
- Yasiel Cabrera @YasielCabrera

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

This was a version bump only for @powerhousedao/devtools to align it with other projects, there were no code changes.

## 6.3.0-dev.36 (2026-12-26)

This was a version bump only for @powerhousedao/devtools to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/devtools to align it with other projects, there were no code changes.

## 6.3.0-dev.32 (2026-12-22)

This was a version bump only for @powerhousedao/devtools to align it with other projects, there were no code changes.

## 6.3.0-dev.31 (2026-12-21)

This was a version bump only for @powerhousedao/devtools to align it with other projects, there were no code changes.

## 6.3.0-dev.30 (2026-12-20)

This was a version bump only for @powerhousedao/devtools to align it with other projects, there were no code changes.

## 6.3.0-dev.29 (2026-12-19)

This was a version bump only for @powerhousedao/devtools to align it with other projects, there were no code changes.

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
- **devtools:** stop the mount bundle from naming source maps it does not ship ([#3467](https://github.com/powerhouse-inc/powerhouse/pull/3467))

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
- **devtools:** offer the right action for each kind of subgraph directory ([8f0468cfaa](https://github.com/powerhouse-inc/powerhouse/commit/8f0468cfaa))
- **devtools:** show project problems outside the module checks ([2f630482e2](https://github.com/powerhouse-inc/powerhouse/commit/2f630482e2))
- **academy:** check docs-next pages with pnpm verify in CI ([8b5acef89a](https://github.com/powerhouse-inc/powerhouse/commit/8b5acef89a))
- **academy:** add docs-next writer, verifier and gap-search agents ([c6eba159b6](https://github.com/powerhouse-inc/powerhouse/commit/c6eba159b6))
- **ph-cli,ph-cmd:** generate the command lists from the registered commands ([2e28ad1601](https://github.com/powerhouse-inc/powerhouse/commit/2e28ad1601))

### ❤️ Thank You

- Claude Opus 5.5
- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.19 (2026-12-08)

### 🚀 Features

- **devtools:** move agent setup into its own Agents panel ([c9b6db51ce](https://github.com/powerhouse-inc/powerhouse/commit/c9b6db51ce))
- **devtools:** show the package's manifest details in Overview ([16d20ab887](https://github.com/powerhouse-inc/powerhouse/commit/16d20ab887))
- **codegen,ph-cli,connect:** stop shipping and syncing agent skills ([287e6f3513](https://github.com/powerhouse-inc/powerhouse/commit/287e6f3513))

### 🩹 Fixes

- **release:** push the release commit and tag atomically and rebase over local changes ([4279e7961d](https://github.com/powerhouse-inc/powerhouse/commit/4279e7961d))
- **codegen,ph-cli:** ph migrate keeps a model's exported names and converts what it refused ([2642b37e5e](https://github.com/powerhouse-inc/powerhouse/commit/2642b37e5e))
- **document-model,codegen,ph-cli:** store code-first module and operation names as legacy models do ([4b45a77e2c](https://github.com/powerhouse-inc/powerhouse/commit/4b45a77e2c))
- **devtools:** match the legacy migration prompts to ph migrate in 6.3 ([#3422](https://github.com/powerhouse-inc/powerhouse/issues/3422))
- **ph-cli,codegen:** ph migrate handles every legacy document model layout ([6a7db5c163](https://github.com/powerhouse-inc/powerhouse/commit/6a7db5c163))
- **ph-cli,codegen:** ph migrate --subgraphs skips a defineIndexSubgraph subgraph ([6dc523f103](https://github.com/powerhouse-inc/powerhouse/commit/6dc523f103))

### ❤️ Thank You

- Claude Opus 5.5
- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.18 (2026-12-01)

### 🩹 Fixes

- **devtools:** match the legacy migration prompts to ph migrate in 6.3 ([#3422](https://github.com/powerhouse-inc/powerhouse/issues/3422))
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

This was a version bump only for @powerhousedao/devtools to align it with other projects, there were no code changes.

## 6.3.0-dev.15 (2026-11-29)

### 🚀 Features

- **devtools:** mark legacy document models and subgraphs ([471b1ec4d9](https://github.com/powerhouse-inc/powerhouse/commit/471b1ec4d9))
- **devtools:** let a panel show a mark beside its problem count ([130df66ec6](https://github.com/powerhouse-inc/powerhouse/commit/130df66ec6))
- **reactor-api,connect:** warn in development about legacy document models and legacy subgraphs ([ca53b49cf0](https://github.com/powerhouse-inc/powerhouse/commit/ca53b49cf0))

### 🩹 Fixes

- **devtools:** keep the box shadow of popups in a shadow root ([6d9769ceba](https://github.com/powerhouse-inc/powerhouse/commit/6d9769ceba))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.14 (2026-11-28)

### 🚀 Features

- **devtools:** mark legacy document models and subgraphs ([471b1ec4d9](https://github.com/powerhouse-inc/powerhouse/commit/471b1ec4d9))
- **devtools:** let a panel show a mark beside its problem count ([130df66ec6](https://github.com/powerhouse-inc/powerhouse/commit/130df66ec6))
- **reactor-api,connect:** warn in development about legacy document models and legacy subgraphs ([ca53b49cf0](https://github.com/powerhouse-inc/powerhouse/commit/ca53b49cf0))

### 🩹 Fixes

- **devtools:** keep the box shadow of popups in a shadow root ([6d9769ceba](https://github.com/powerhouse-inc/powerhouse/commit/6d9769ceba))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.13 (2026-11-27)

### 🚀 Features

- **document-model,reactor-api:** finalize the authoring API names and drop @experimental ([e7563fa1ca](https://github.com/powerhouse-inc/powerhouse/commit/e7563fa1ca))
- **devtools:** show a model's state schema as a diagram ([fba4774787](https://github.com/powerhouse-inc/powerhouse/commit/fba4774787))
- **devtools:** read a GraphQL schema as a graph of declarations ([d698bbad1c](https://github.com/powerhouse-inc/powerhouse/commit/d698bbad1c))
- **ph-cli:** generate --name creates the new authoring form, remove --code-first ([d15cb4f627](https://github.com/powerhouse-inc/powerhouse/commit/d15cb4f627))
- **devtools:** title both bars "PH DevTools" ([3d7d523faa](https://github.com/powerhouse-inc/powerhouse/commit/3d7d523faa))
- **devtools:** add DevTools as a Connect dev-server plugin ([979e32758a](https://github.com/powerhouse-inc/powerhouse/commit/979e32758a))

### 🩹 Fixes

- **devtools:** use the official Powerhouse logo ([960ceca529](https://github.com/powerhouse-inc/powerhouse/commit/960ceca529))
- **devtools:** indent the JSON of initial states and examples ([d1751851ee](https://github.com/powerhouse-inc/powerhouse/commit/d1751851ee))

### ❤️ Thank You

- Claude Opus 5.5
- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.12 (2026-11-26)

### 🚀 Features

- **document-model,reactor-api:** finalize the authoring API names and drop @experimental ([e7563fa1ca](https://github.com/powerhouse-inc/powerhouse/commit/e7563fa1ca))
- **devtools:** show a model's state schema as a diagram ([fba4774787](https://github.com/powerhouse-inc/powerhouse/commit/fba4774787))
- **devtools:** read a GraphQL schema as a graph of declarations ([d698bbad1c](https://github.com/powerhouse-inc/powerhouse/commit/d698bbad1c))
- **ph-cli:** generate --name creates the new authoring form, remove --code-first ([d15cb4f627](https://github.com/powerhouse-inc/powerhouse/commit/d15cb4f627))
- **devtools:** title both bars "PH DevTools" ([3d7d523faa](https://github.com/powerhouse-inc/powerhouse/commit/3d7d523faa))
- **devtools:** add DevTools as a Connect dev-server plugin ([979e32758a](https://github.com/powerhouse-inc/powerhouse/commit/979e32758a))

### 🩹 Fixes

- **devtools:** use the official Powerhouse logo ([960ceca529](https://github.com/powerhouse-inc/powerhouse/commit/960ceca529))
- **devtools:** indent the JSON of initial states and examples ([d1751851ee](https://github.com/powerhouse-inc/powerhouse/commit/d1751851ee))

### ❤️ Thank You

- Claude Opus 5.5
- Yasiel Cabrera @YasielCabrera