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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.4.0-next.15 (2026-12-13)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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
- **design-system:** the access tokens settings tab and its states ([0cc8e336ac](https://github.com/powerhouse-inc/powerhouse/commit/0cc8e336ac))
- **reactor-browser:** warn once about a token provider that ignores its target ([5621e6266c](https://github.com/powerhouse-inc/powerhouse/commit/5621e6266c))
- **renown,reactor-api,switchboard:** renown's switchboard is a host; a host's other names ([9b298b71d7](https://github.com/powerhouse-inc/powerhouse/commit/9b298b71d7))

### 🩹 Fixes

- **renown,reactor-api:** the refresh withdraws a record only on its own credential's revoked row ([f8e54f0fb5](https://github.com/powerhouse-inc/powerhouse/commit/f8e54f0fb5))
- **renown,shared:** the refresh skips a pseudonym's record and backs off records held nowhere ([5638dae5d1](https://github.com/powerhouse-inc/powerhouse/commit/5638dae5d1))
- **reactor-api,renown,docs:** move the enrolment compatibility boundary to 6.4.0-next.8 ([859fd48ee0](https://github.com/powerhouse-inc/powerhouse/commit/859fd48ee0))
- **ph-run,renown,reactor-browser,ph-cli,reactor-api:** tries in flight, a signing line, the issuer ([427c566d8c](https://github.com/powerhouse-inc/powerhouse/commit/427c566d8c))
- **shared,reactor-api,design-system,connect:** a host session's label fits renown's console ([3384b6e646](https://github.com/powerhouse-inc/powerhouse/commit/3384b6e646))
- **reactor-api,shared,reactor-browser,design-system,ph-cli:** renown-app approves no session ([437adab3dd](https://github.com/powerhouse-inc/powerhouse/commit/437adab3dd))
- **design-system,connect:** the settings nav stacks above the tab on a narrow screen ([2e63c58602](https://github.com/powerhouse-inc/powerhouse/commit/2e63c58602))
- **reactor-api,reactor-browser,design-system,vetra-e2e:** a cancel that lands, a fake token, a checked signer ([5b3ab21856](https://github.com/powerhouse-inc/powerhouse/commit/5b3ab21856))
- **ph-run,renown:** __ph/approve keeps a switchboard out of the queue and passwords counted ([94969d371e](https://github.com/powerhouse-inc/powerhouse/commit/94969d371e))
- **reactor-browser,connect,design-system,ph-run:** an approved token is collected, not lost ([7cbfb1f7da](https://github.com/powerhouse-inc/powerhouse/commit/7cbfb1f7da))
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
- **design-system:** the access tokens settings tab and its states ([0cc8e336ac](https://github.com/powerhouse-inc/powerhouse/commit/0cc8e336ac))
- **reactor-browser:** warn once about a token provider that ignores its target ([5621e6266c](https://github.com/powerhouse-inc/powerhouse/commit/5621e6266c))
- **renown,reactor-api,switchboard:** renown's switchboard is a host; a host's other names ([9b298b71d7](https://github.com/powerhouse-inc/powerhouse/commit/9b298b71d7))

### 🩹 Fixes

- **renown,shared:** the refresh skips a pseudonym's record and backs off records held nowhere ([5638dae5d1](https://github.com/powerhouse-inc/powerhouse/commit/5638dae5d1))
- **reactor-api,renown,docs:** move the enrolment compatibility boundary to 6.4.0-next.8 ([859fd48ee0](https://github.com/powerhouse-inc/powerhouse/commit/859fd48ee0))
- **ph-run,renown,reactor-browser,ph-cli,reactor-api:** tries in flight, a signing line, the issuer ([427c566d8c](https://github.com/powerhouse-inc/powerhouse/commit/427c566d8c))
- **shared,reactor-api,design-system,connect:** a host session's label fits renown's console ([3384b6e646](https://github.com/powerhouse-inc/powerhouse/commit/3384b6e646))
- **reactor-api,shared,reactor-browser,design-system,ph-cli:** renown-app approves no session ([437adab3dd](https://github.com/powerhouse-inc/powerhouse/commit/437adab3dd))
- **design-system,connect:** the settings nav stacks above the tab on a narrow screen ([2e63c58602](https://github.com/powerhouse-inc/powerhouse/commit/2e63c58602))
- **reactor-api,reactor-browser,design-system,vetra-e2e:** a cancel that lands, a fake token, a checked signer ([5b3ab21856](https://github.com/powerhouse-inc/powerhouse/commit/5b3ab21856))
- **ph-run,renown:** __ph/approve keeps a switchboard out of the queue and passwords counted ([94969d371e](https://github.com/powerhouse-inc/powerhouse/commit/94969d371e))
- **reactor-browser,connect,design-system,ph-run:** an approved token is collected, not lost ([7cbfb1f7da](https://github.com/powerhouse-inc/powerhouse/commit/7cbfb1f7da))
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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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
- ⚠️  **reactor-browser:** remove dead browser-side API ([f8c0f6afea](https://github.com/powerhouse-inc/powerhouse/commit/f8c0f6afea))
- **ph-cli:** ph run connect build takes --base and --packages-registry ([894d5a7f31](https://github.com/powerhouse-inc/powerhouse/commit/894d5a7f31))
- ⚠️  **ph-cli:** a project without hosts is an error ([33b90cff3d](https://github.com/powerhouse-inc/powerhouse/commit/33b90cff3d))

### 🩹 Fixes

- **host-core,ph-run:** linux failures in the next/6.4 checks ([0fdc5a4797](https://github.com/powerhouse-inc/powerhouse/commit/0fdc5a4797))

### ⚠️  Breaking Changes

- **reactor-browser:** remove dead browser-side API  ([f8c0f6afea](https://github.com/powerhouse-inc/powerhouse/commit/f8c0f6afea))
  the names below are gone from @powerhousedao/reactor-browser and
  @powerhousedao/design-system.
  PHGlobalConfig loses the 37 fields nothing read, with their useX, setX and addXEventHandler:
  version, requiresHardRefresh, versionCheckInterval, cliVersion, fileUploadOperationsChunkSize,
  gaTrackingId, isDocumentModelSelectionSettingsEnabled, the public, cloud and local drive
  flags (isXDrivesEnabled, isAddXDrivesEnabled, isDeleteXDrivesEnabled), analyticsDatabaseName,
  isEditorDebugModeEnabled, isEditorReadModeEnabled, enabledEditors, drivesPreserveStrategy,
  isAnalyticsEnabled, isAnalyticsDatabaseWorkerEnabled, isDiffAnalyticsEnabled,
  isDriveAnalyticsEnabled, isAnalyticsExternalProcessorsEnabled, isRelationalProcessorsEnabled,
  isExternalRelationalProcessorsEnabled, isExternalProcessorsEnabled, isExternalPackagesEnabled,
  renownNetworkId, renownChainId, renownAdapters, sentryRelease, sentryDsn, sentryEnv and
  isSentryTracingEnabled. The types PHAnalyticsGlobalConfig, PHRelationalProcessorsGlobalConfig,
  PHProcessorsGlobalConfig and PHSentryGlobalConfig are empty and go with them.
  RevisionHistory takes only the scoped props: globalOperations, localOperations,
  RevisionHistoryLegacyProps and RevisionHistoryScopedProps are removed. useDocumentOperations
  keeps only the (documentId, scope, options) form; DocumentOperationsState is removed.
  Deprecated exports removed: addSetSelectedDriveOnPopStateEventHandler,
  addSetSelectedNodeOnPopStateEventHandler, makeDriveUrlComponent, extractNodeIdFromPath,
  extractDriveIdFromPath, createUrlWithPreservedParams, addRevisionHistoryVisibleEventHandler,
  initConnectCrypto and the IReactorProcessorHostModule alias. setSelectedDriveId,
  setSelectedNodeId, addSelectedDriveIdEventHandler, addSelectedNodeIdEventHandler,
  syncSelectionFromPath and addSyncSelectionOnPopStateEventHandler stay as internals and are no
  longer exported.
  Co-Authored-By: Claude <noreply@anthropic.com>
- **ph-cli:** a project without hosts is an error  ([33b90cff3d](https://github.com/powerhouse-inc/powerhouse/commit/33b90cff3d))
  the classic commands need a hosts/ folder; run ph migrate.
  Co-Authored-By: Claude <noreply@anthropic.com>

## 6.3.0-dev.39 (2026-12-29)

### 🚀 Features

- **connect:** one account menu, home at the top, and a phone row or dock ([#3563](https://github.com/powerhouse-inc/powerhouse/pull/3563))
- **connect:** rewritten settings page ([#3561](https://github.com/powerhouse-inc/powerhouse/pull/3561))
- **connect,design-system:** the account menu links to the Renown profile, not Etherscan ([#3559](https://github.com/powerhouse-inc/powerhouse/pull/3559))
- **connect,design-system,reactor-browser:** names and pictures come from Renown, no more ENS lookup ([#3557](https://github.com/powerhouse-inc/powerhouse/pull/3557))

### 🩹 Fixes

- **connect:** a phone's menu is the bar at the bottom again, and stays put ([#3564](https://github.com/powerhouse-inc/powerhouse/pull/3564))
- **connect:** settings and cookie banner on phones, false shared-dep warnings, analytics replay ([#3556](https://github.com/powerhouse-inc/powerhouse/pull/3556))

### ❤️ Thank You

- Frank @froid1911

## 6.3.0-dev.38 (2026-12-28)

### 🚀 Features

- **connect:** one account menu, home at the top, and a phone row or dock ([#3563](https://github.com/powerhouse-inc/powerhouse/pull/3563))
- **connect:** rewritten settings page ([#3561](https://github.com/powerhouse-inc/powerhouse/pull/3561))
- **connect,design-system:** the account menu links to the Renown profile, not Etherscan ([#3559](https://github.com/powerhouse-inc/powerhouse/pull/3559))
- **connect,design-system,reactor-browser:** names and pictures come from Renown, no more ENS lookup ([#3557](https://github.com/powerhouse-inc/powerhouse/pull/3557))

### 🩹 Fixes

- **connect:** a phone's menu is the bar at the bottom again, and stays put ([#3564](https://github.com/powerhouse-inc/powerhouse/pull/3564))
- **connect:** settings and cookie banner on phones, false shared-dep warnings, analytics replay ([#3556](https://github.com/powerhouse-inc/powerhouse/pull/3556))

### ❤️ Thank You

- Frank @froid1911

## 6.3.0-dev.37 (2026-12-27)

### 🩹 Fixes

- **connect,reactor,reactor-api:** a refused sync channel recovers by itself ([#3546](https://github.com/powerhouse-inc/powerhouse/pull/3546))

### ❤️ Thank You

- Frank @froid1911

## 6.3.0-dev.36 (2026-12-26)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.3.0-dev.35 (2026-12-25)

### 🚀 Features

- ⚠️  **renown:** wallet sign-in without RainbowKit, WalletConnect or the MetaMask SDK ([#3537](https://github.com/powerhouse-inc/powerhouse/pull/3537))
- ⚠️  **reactor-api:** the stitching gateway is the default; the Apollo federation gateway is removed ([#3535](https://github.com/powerhouse-inc/powerhouse/pull/3535))

### 🩹 Fixes

- **connect:** app icons keep their size on phones, and the page reaches behind the gesture bar ([#3533](https://github.com/powerhouse-inc/powerhouse/pull/3533))

### ⚠️  Breaking Changes

- **renown:** wallet sign-in without RainbowKit, WalletConnect or the MetaMask SDK  ([#3537](https://github.com/powerhouse-inc/powerhouse/pull/3537))
- **reactor-api:** the stitching gateway is the default; the Apollo federation gateway is removed  ([#3535](https://github.com/powerhouse-inc/powerhouse/pull/3535))

### ❤️ Thank You

- Frank @froid1911

## 6.3.0-dev.34 (2026-12-24)

### 🚀 Features

- ⚠️  **renown:** wallet sign-in without RainbowKit, WalletConnect or the MetaMask SDK ([#3537](https://github.com/powerhouse-inc/powerhouse/pull/3537))
- ⚠️  **reactor-api:** the stitching gateway is the default; the Apollo federation gateway is removed ([#3535](https://github.com/powerhouse-inc/powerhouse/pull/3535))

### 🩹 Fixes

- **connect:** app icons keep their size on phones, and the page reaches behind the gesture bar ([#3533](https://github.com/powerhouse-inc/powerhouse/pull/3533))

### ⚠️  Breaking Changes

- **renown:** wallet sign-in without RainbowKit, WalletConnect or the MetaMask SDK  ([#3537](https://github.com/powerhouse-inc/powerhouse/pull/3537))
- **reactor-api:** the stitching gateway is the default; the Apollo federation gateway is removed  ([#3535](https://github.com/powerhouse-inc/powerhouse/pull/3535))

### ❤️ Thank You

- Frank @froid1911

## 6.3.0-dev.33 (2026-12-23)

### 🚀 Features

- **connect:** drive apps can badge their drives on the home page and sidebar ([#3528](https://github.com/powerhouse-inc/powerhouse/pull/3528))
- **design-system:** home screen tiles take a size ([9b40f38e7e](https://github.com/powerhouse-inc/powerhouse/commit/9b40f38e7e))

### 🩹 Fixes

- **connect:** dark mode reaches a phone's bars and dropdown lists ([#3530](https://github.com/powerhouse-inc/powerhouse/pull/3530))
- **design-system:** the Create New Drive plus scales with its tile ([4118f2dd1a](https://github.com/powerhouse-inc/powerhouse/commit/4118f2dd1a))
- **design-system:** grown home tiles scale inline-sized icons and wrap long names ([23f339721d](https://github.com/powerhouse-inc/powerhouse/commit/23f339721d))

### ❤️ Thank You

- Frank @froid1911
- Frank Pfeift

## 6.3.0-dev.32 (2026-12-22)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.3.0-dev.31 (2026-12-21)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.3.0-dev.30 (2026-12-20)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.3.0-dev.29 (2026-12-19)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.3.0-dev.7 (2026-11-21)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.3.0-dev.6 (2026-11-20)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.3.0-dev.5 (2026-11-19)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.3.0-dev.4 (2026-11-18)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.3.0-dev.3 (2026-11-17)

### 🚀 Features

- **ph-cli:** ph migrate converts schema-first document models to code-first ([054952452c](https://github.com/powerhouse-inc/powerhouse/commit/054952452c))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.3.0-dev.2 (2026-11-16)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.3.0-dev.1 (2026-11-16)

### 🚀 Features

- **codegen:** new projects run their hosts from the package scripts ([801495395a](https://github.com/powerhouse-inc/powerhouse/commit/801495395a))

### ❤️ Thank You

- Claude
- Wouter Kampmann

## 6.2.3-dev.106 (2026-11-15)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.105 (2026-11-14)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.104 (2026-11-13)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.103 (2026-11-12)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.99 (2026-11-08)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.98 (2026-11-07)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.97 (2026-11-07)

### 🩹 Fixes

- **document-model,reactor-api,reactor-mcp,switchboard,workflow,ph-cli:** code-first models work on every host, and ph build and ph publish keep their guarantees ([1d7aeb5727](https://github.com/powerhouse-inc/powerhouse/commit/1d7aeb5727))

### ❤️ Thank You

- Yasiel Cabrera @YasielCabrera

## 6.2.3-dev.96 (2026-11-06)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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
- **design-system:** undo and redo of a base-reducer 3 document go through the reactor client ([e5549a7fac](https://github.com/powerhouse-inc/powerhouse/commit/e5549a7fac))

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
- **design-system:** a delegation statement is not a signature ([e11db35cbb](https://github.com/powerhouse-inc/powerhouse/commit/e11db35cbb))

### ❤️ Thank You

- Claude Opus 5.5
- Wouter Kampmann

## 6.2.3-dev.89 (2026-11-02)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.88 (2026-11-01)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.87 (2026-10-31)

### 🚀 Features

- **host-core:** warn when two compound members declare one port ([493216cf65](https://github.com/powerhouse-inc/powerhouse/commit/493216cf65))
- **document-model:** add the code-first definition kernel ([5cf4c8ec4b](https://github.com/powerhouse-inc/powerhouse/commit/5cf4c8ec4b))

### 🩹 Fixes

- **design-system:** drop the opaque band behind the home drive tiles ([57cd510de0](https://github.com/powerhouse-inc/powerhouse/commit/57cd510de0))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Opus 5.5
- Yasiel Cabrera @YasielCabrera

## 6.2.3-dev.86 (2026-10-30)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.85 (2026-10-30)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.84 (2026-10-30)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.83 (2026-10-30)

### 🚀 Features

- **design-system:** a slot for app sections in the drive settings modal ([7b6b7231a6](https://github.com/powerhouse-inc/powerhouse/commit/7b6b7231a6))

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

### ❤️ Thank You

- acaldas

## 6.2.3-dev.80 (2026-10-29)

### 🚀 Features

- **vetra-studio:** publish @powerhousedao/vetra-studio ([8bf7e24674](https://github.com/powerhouse-inc/powerhouse/commit/8bf7e24674))
- **vetra-studio:** studio sign-in, an agent logs the studio Connect in with an access token ([da56737a56](https://github.com/powerhouse-inc/powerhouse/commit/da56737a56))
- **document-model,codegen,reactor-api,ph-cli:** projects define their own GraphQL scalars ([968fa45a44](https://github.com/powerhouse-inc/powerhouse/commit/968fa45a44))

### 🩹 Fixes

- **ci:** install academy lint dependencies and restore codegen test cwd ([c99d5e4fe4](https://github.com/powerhouse-inc/powerhouse/commit/c99d5e4fe4))

### ❤️ Thank You

- Claude Opus 5.5
- Wouter Kampmann
- Yasiel Cabrera @YasielCabrera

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.76 (2026-10-25)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

- **connect,connect-core,design-system:** home page parts for a custom home, accessible sidebar items and a phone layout, a centred modal dialog, router devtools off by default ([19de3ad862](https://github.com/powerhouse-inc/powerhouse/commit/19de3ad862))
- **shared,connect,codegen:** ph init and ph migrate give a project the router as a peer at connect's version, and the host stylesheet shows light and dark tokens ([0829546eaf](https://github.com/powerhouse-inc/powerhouse/commit/0829546eaf))

### 🩹 Fixes

- **design-system:** adding a remote drive waits for the typed url's drive before it can be confirmed, so an early click isn't undone ([43b7ffdce0](https://github.com/powerhouse-inc/powerhouse/commit/43b7ffdce0))
- **connect-core,connect,design-system,reactor-browser:** the create-document modal outside a drive asks for one, preselecting the only drive, and takes a driveId ([7ae549e673](https://github.com/powerhouse-inc/powerhouse/commit/7ae549e673))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.71 (2026-10-22)

### 🚀 Features

- **shared,design-system,workflow,vetra,powerhouse-vetra-packages,connect:** bundled packages leave their dependencies to Connect's build, which includes each once ([74bf2d8b37](https://github.com/powerhouse-inc/powerhouse/commit/74bf2d8b37))
- **reactor-browser,design-system,connect-core,connect,vetra:** editor and drive contexts replace scoped PH stores; hosts pass editors and drive apps document and dispatch as props ([4596b2d037](https://github.com/powerhouse-inc/powerhouse/commit/4596b2d037))
- **design-system,connect-core,connect,shared:** theme.css holds Connect's tokens without its classes, plugins in plugins.css, one layer order with Tailwind's properties layer first ([f7ffdd1a27](https://github.com/powerhouse-inc/powerhouse/commit/f7ffdd1a27))
- **desktop:** vendor local package tarballs into the stack (PH_DESKTOP_LOCAL_PACKAGES) ([000bc39d10](https://github.com/powerhouse-inc/powerhouse/commit/000bc39d10))
- **codegen:** pure builders for generated outputs.js/.d.ts and the hosts typing files ([be3c35122f](https://github.com/powerhouse-inc/powerhouse/commit/be3c35122f))
- **connect,desktop:** layered backgrounds for the home screen and the loading page ([9ffe4915b4](https://github.com/powerhouse-inc/powerhouse/commit/9ffe4915b4))
- **connect:** the generic plugin owns the drive explorer's icons ([8e6bb1d044](https://github.com/powerhouse-inc/powerhouse/commit/8e6bb1d044))
- **connect:** project loader, branded PWA manifest and custom-shell first paint ([43465eae3b](https://github.com/powerhouse-inc/powerhouse/commit/43465eae3b))
- splash images for the desktop loading page and Connect's home hero ([45a7e316b3](https://github.com/powerhouse-inc/powerhouse/commit/45a7e316b3))
- project icon sets for Connect and Desktop hosts (proof of concept) ([b0fb21b1de](https://github.com/powerhouse-inc/powerhouse/commit/b0fb21b1de))
- **host-core,ph-cli,switchboard,connect,codegen:** workflow plugins declare the drive and the link ([ab37f30600](https://github.com/powerhouse-inc/powerhouse/commit/ab37f30600))

### 🩹 Fixes

- **design-system:** cap the home background at 1280x720 and feather its edges ([c8c2083489](https://github.com/powerhouse-inc/powerhouse/commit/c8c2083489))
- **design-system:** anchor the home background bottom-right on its own page colour ([f425fa757d](https://github.com/powerhouse-inc/powerhouse/commit/f425fa757d))
- the home screen uses the project background, not the splash ([83ae0e51e5](https://github.com/powerhouse-inc/powerhouse/commit/83ae0e51e5))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Fable 5.1
- Claude Opus 5.5
- Wouter Kampmann

## 6.2.3-dev.70 (2026-10-22)

### 🚀 Features

- **shared,design-system,workflow,vetra,powerhouse-vetra-packages,connect:** bundled packages leave their dependencies to Connect's build, which includes each once ([74bf2d8b37](https://github.com/powerhouse-inc/powerhouse/commit/74bf2d8b37))
- **reactor-browser,design-system,connect-core,connect,vetra:** editor and drive contexts replace scoped PH stores; hosts pass editors and drive apps document and dispatch as props ([4596b2d037](https://github.com/powerhouse-inc/powerhouse/commit/4596b2d037))
- **design-system,connect-core,connect,shared:** theme.css holds Connect's tokens without its classes, plugins in plugins.css, one layer order with Tailwind's properties layer first ([f7ffdd1a27](https://github.com/powerhouse-inc/powerhouse/commit/f7ffdd1a27))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.69 (2026-10-21)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.68 (2026-10-20)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.67 (2026-10-20)

### 🚀 Features

- **connect-core,connect,builder-tools,ph-cli:** plugins provide their UI; the generic plugin's UI moves to apps/connect/src/generic, and dev renders a routed project's loading shell ([e6ce70abce](https://github.com/powerhouse-inc/powerhouse/commit/e6ce70abce))
- **connect,design-system,workflow,codegen:** one Tailwind build per page; ph migrate moves style.css onto Connect's Tailwind source ([3b7d052bcd](https://github.com/powerhouse-inc/powerhouse/commit/3b7d052bcd))
- **reactor-browser,design-system:** modals and revision history as search params ([496a92af99](https://github.com/powerhouse-inc/powerhouse/commit/496a92af99))

### 🩹 Fixes

- **design-system,connect:** tailwind-scrollbar is a dependency, since a project's Tailwind build loads tailwind.css's plugin; the stylesheet test builds a fixture project's stylesheet ([8abc9b0476](https://github.com/powerhouse-inc/powerhouse/commit/8abc9b0476))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.66 (2026-10-20)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.65 (2026-10-20)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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
- **design-system:** render items as real links marked with aria-current ([42c9efc7c9](https://github.com/powerhouse-inc/powerhouse/commit/42c9efc7c9))

### 🩹 Fixes

- **ph-cli,docker,codegen:** serve connect under a base path ([fe07684e12](https://github.com/powerhouse-inc/powerhouse/commit/fe07684e12))

### 🔥 Performance

- **design-system:** load the icon map and heavy connect components on first use ([516ee720d5](https://github.com/powerhouse-inc/powerhouse/commit/516ee720d5))
- **connect:** trim connect's boot imports and break its barrel cycles ([dde9430d74](https://github.com/powerhouse-inc/powerhouse/commit/dde9430d74))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.62 (2026-10-16)

### 🚀 Features

- **connect,builder-tools:** prerendered app shell, self-hosted font and module warm-up ([cf9b61ef86](https://github.com/powerhouse-inc/powerhouse/commit/cf9b61ef86))
- **design-system:** render items as real links marked with aria-current ([42c9efc7c9](https://github.com/powerhouse-inc/powerhouse/commit/42c9efc7c9))

### 🩹 Fixes

- **ph-cli,docker,codegen:** serve connect under a base path ([fe07684e12](https://github.com/powerhouse-inc/powerhouse/commit/fe07684e12))

### 🔥 Performance

- **design-system:** load the icon map and heavy connect components on first use ([516ee720d5](https://github.com/powerhouse-inc/powerhouse/commit/516ee720d5))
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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

### 🩹 Fixes

- **ci:** read duration-watch timings from check runs and warn on API errors ([239683c51d](https://github.com/powerhouse-inc/powerhouse/commit/239683c51d))
- **tsconfig:** dedup host-core from root references now that ph-cli references it (P1.2) ([988cbc574c](https://github.com/powerhouse-inc/powerhouse/commit/988cbc574c))

### ❤️ Thank You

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

### 🩹 Fixes

- **ci:** read duration-watch timings from check runs and warn on API errors ([239683c51d](https://github.com/powerhouse-inc/powerhouse/commit/239683c51d))
- **tsconfig:** dedup host-core from root references now that ph-cli references it (P1.2) ([988cbc574c](https://github.com/powerhouse-inc/powerhouse/commit/988cbc574c))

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.53 (2026-10-11)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.48 (2026-10-07)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.47 (2026-10-07)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.38 (2026-10-01)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.37 (2026-10-01)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.36 (2026-10-01)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.33 (2026-09-30)

### 🚀 Features

- **shared:** order peer manifests by a start sequence ([76b28a0e0](https://github.com/powerhouse-inc/powerhouse/commit/76b28a0e0))
- **connect:** add a catch-up inspector tab ([f940cd5a6](https://github.com/powerhouse-inc/powerhouse/commit/f940cd5a6))
- **reactor:** add catch-up operator tools and observability ([5722d7836](https://github.com/powerhouse-inc/powerhouse/commit/5722d7836))
- **design-system:** show peer agreement and holds in the remotes inspector ([54a99412f](https://github.com/powerhouse-inc/powerhouse/commit/54a99412f))

### 🩹 Fixes

- **reactor:** claim a batch for each read model as it queues ([c09b1de2a](https://github.com/powerhouse-inc/powerhouse/commit/c09b1de2a))
- **reactor:** settle a probe on its own xid, not on an empty xip ([4e0f0dab9](https://github.com/powerhouse-inc/powerhouse/commit/4e0f0dab9))
- **reactor:** leave a stream to the next sweep while its live pass runs ([53112bad4](https://github.com/powerhouse-inc/powerhouse/commit/53112bad4))
- **reactor:** start a head registration at the sequence head ([e06581849](https://github.com/powerhouse-inc/powerhouse/commit/e06581849))

### ❤️ Thank You

- Benjamin Jordan
- Claude Opus 5.5

## 6.2.3-dev.32 (2026-09-29)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.31 (2026-09-29)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.30 (2026-09-29)

### 🩹 Fixes

- **deps:** load cmd-ts's ESM build under bun, which fails to require chalk from its CJS build ([749528c71](https://github.com/powerhouse-inc/powerhouse/commit/749528c71))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.29 (2026-09-28)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.28 (2026-09-28)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.27 (2026-09-28)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.26 (2026-09-26)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.25 (2026-09-25)

### 🚀 Features

- **workflow:** show run data in a lazy-loaded tree with copyable references, and scope the connection picker to the drive ([1d286f4a6](https://github.com/powerhouse-inc/powerhouse/commit/1d286f4a6))

### 🩹 Fixes

- **ci:** let the release skip the transpiler TypeScript 7 broke ([#36306](https://github.com/powerhouse-inc/powerhouse/issues/36306))

### ❤️ Thank You

- acaldas
- Guillermo Puente @gpuente

## 6.2.3-dev.24 (2026-09-25)

### 🚀 Features

- **reactor:** action signature integrity ([#3088](https://github.com/powerhouse-inc/powerhouse/pull/3088), [#2894](https://github.com/powerhouse-inc/powerhouse/issues/2894), [#7](https://github.com/powerhouse-inc/powerhouse/issues/7))

### 🩹 Fixes

- **workflow:** build after powerhouse-vetra-packages so their tsc --build runs never overlap ([#3101](https://github.com/powerhouse-inc/powerhouse/pull/3101))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Claude Fable 5.1

## 6.2.3-dev.23 (2026-09-24)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.22 (2026-09-23)

### 🩹 Fixes

- **ci:** slice the duration-watch baseline in jq, not through head ([73db497e0](https://github.com/powerhouse-inc/powerhouse/commit/73db497e0))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.21 (2026-09-22)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.20 (2026-09-22)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.19 (2026-09-21)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.18 (2026-09-21)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.17 (2026-09-21)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.16 (2026-09-21)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.15 (2026-09-20)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.12 (2026-09-17)

### 🚀 Features

- **switchboard:** own the workflow runtime, feed it through a read model, and take workflows out of reactor-api ([#3042](https://github.com/powerhouse-inc/powerhouse/issues/3042))
- **reactor-workflow:** the workflow engine, composed in reactor-api behind the workflows flag ([cb807bf5d](https://github.com/powerhouse-inc/powerhouse/commit/cb807bf5d))
- **workflow:** the Connect-loaded workflow package, and the workflows flag in reactor-api ([0953fc254](https://github.com/powerhouse-inc/powerhouse/commit/0953fc254))
- **pieces-framework:** vendor the Activepieces piece framework as a Powerhouse package ([3da5dbea8](https://github.com/powerhouse-inc/powerhouse/commit/3da5dbea8))

### ❤️ Thank You

- acaldas

## 6.2.3-dev.11 (2026-09-17)

### 🚀 Features

- **connect:** shared-dep version warnings in the package manager and at install ([#2359](https://github.com/powerhouse-inc/powerhouse/pull/2359))
- **reactor-browser,design-system:** keep the legacy useDocumentOperations and RevisionHistory shapes as deprecated aliases ([6de05e632](https://github.com/powerhouse-inc/powerhouse/commit/6de05e632))

### 🩹 Fixes

- **design-system:** stop the scroll container clipping the day marker ([759719e45](https://github.com/powerhouse-inc/powerhouse/commit/759719e45))
- **design-system,connect:** end the history walk on a failed page and show what loaded ([95f815b46](https://github.com/powerhouse-inc/powerhouse/commit/95f815b46))
- **design-system:** size Timeline rows from the array it counts so a shrinking operations list cannot index past the end ([3ece9fc0d](https://github.com/powerhouse-inc/powerhouse/commit/3ece9fc0d))
- clear the legacy isLoading on error and test the legacy scope toggle ([785e48b65](https://github.com/powerhouse-inc/powerhouse/commit/785e48b65))
- hold the timeline revision until the global history is loaded, default to the global scope, hide paging mid-load ([80c3b1289](https://github.com/powerhouse-inc/powerhouse/commit/80c3b1289))
- **reactor-browser:** page operations through nextCursor and invalidate alias keys ([ccb965869](https://github.com/powerhouse-inc/powerhouse/commit/ccb965869))

### 🔥 Performance

- **design-system:** let the timeline virtualizer actually virtualize ([decd256b8](https://github.com/powerhouse-inc/powerhouse/commit/decd256b8))
- **design-system,connect:** wait for the whole history before rendering the timeline, yield between pages, fetch 500 per page ([86435721c](https://github.com/powerhouse-inc/powerhouse/commit/86435721c))

### ❤️ Thank You

- Frank Pfeift
- froid1911

## 6.2.3-dev.10 (2026-09-16)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.9 (2026-09-15)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.8 (2026-09-15)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.7 (2026-09-14)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.6 (2026-09-14)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.3-dev.5 (2026-09-13)

### 🩹 Fixes

- **reactor-api:** warn at boot when auth is on but anonymous is still admitted ([84605330c](https://github.com/powerhouse-inc/powerhouse/commit/84605330c))
- **design-system:** clear the modal's deferred reset on unmount ([2cedd3d81](https://github.com/powerhouse-inc/powerhouse/commit/2cedd3d81))
- **connect:** scope the drive auth gate to the selected drive, and let it close ([30da3053c](https://github.com/powerhouse-inc/powerhouse/commit/30da3053c))

### ❤️ Thank You

- Benjamin Jordan
- Claude Opus 5

## 6.2.3-dev.4 (2026-09-12)

### 🩹 Fixes

- **reactor-api:** warn at boot when auth is on but anonymous is still admitted ([84605330c](https://github.com/powerhouse-inc/powerhouse/commit/84605330c))
- **design-system:** clear the modal's deferred reset on unmount ([2cedd3d81](https://github.com/powerhouse-inc/powerhouse/commit/2cedd3d81))
- **connect:** scope the drive auth gate to the selected drive, and let it close ([30da3053c](https://github.com/powerhouse-inc/powerhouse/commit/30da3053c))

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
- **design-system:** show fflate's error in the corrupt-archive upload story ([87559709a](https://github.com/powerhouse-inc/powerhouse/commit/87559709a))

### ❤️ Thank You

- acaldas
- froid1911

## 6.2.3-dev.1 (2026-09-10)

### 🚀 Features

- **design-system:** installed-package version picker, update indicator and Update action ([#2357](https://github.com/powerhouse-inc/powerhouse/issues/2357))
- **shared:** add install-spec parsing and update-target resolution ([#2357](https://github.com/powerhouse-inc/powerhouse/issues/2357))

### 🩹 Fixes

- **design-system:** give package row action menu an accessible name ([b7b7705b7](https://github.com/powerhouse-inc/powerhouse/commit/b7b7705b7))

### ❤️ Thank You

- froid1911

## 6.2.3-dev.0 (2026-09-10)

### 🚀 Features

- **switchboard-lb:** route the webhook and package-REST classes ([df18b32a7](https://github.com/powerhouse-inc/powerhouse/commit/df18b32a7))
- **design-system:** use PackageAnimation for the connect-loading toast ([e35a96095](https://github.com/powerhouse-inc/powerhouse/commit/e35a96095))

### 🩹 Fixes

- **docker:** make the switchboard load harness buildable again ([cb65fac68](https://github.com/powerhouse-inc/powerhouse/commit/cb65fac68))

### ❤️ Thank You

- acaldas
- froid1911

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.85 (2026-09-09)

### 🚀 Features

- **reactor-api:** prefill GraphiQL explorer from explorerURLState ([f609aaaa0](https://github.com/powerhouse-inc/powerhouse/commit/f609aaaa0))

### 🩹 Fixes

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.79 (2026-09-04)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

### 🩹 Fixes

- **connect:** make cookie banner resilient to ad-blocker filters ([#2957](https://github.com/powerhouse-inc/powerhouse/pull/2957))

### ❤️ Thank You

- Benjamin Jordan
- Claude Fable 5.1
- Frank @froid1911

## 6.2.2-dev.76 (2026-09-03)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.75 (2026-09-03)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.74 (2026-09-02)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.69 (2026-08-31)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.68 (2026-08-31)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.67 (2026-08-31)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.66 (2026-08-30)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.65 (2026-08-29)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.64 (2026-08-28)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.63 (2026-08-27)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.62 (2026-08-27)

### 🩹 Fixes

- **ci:** build before typecheck in simulate-ci-workflow ([2ecd03e81](https://github.com/powerhouse-inc/powerhouse/commit/2ecd03e81))
- **windows:** spawn package managers through cross-spawn ([ff4140072](https://github.com/powerhouse-inc/powerhouse/commit/ff4140072))
- **windows:** make package scripts runnable under cmd.exe ([987022ed9](https://github.com/powerhouse-inc/powerhouse/commit/987022ed9))

### ❤️ Thank You

- Claude Opus 5 (1M context)
- Wouter Kampmann

## 6.2.2-dev.61 (2026-08-26)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.60 (2026-08-26)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.59 (2026-08-25)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.58 (2026-08-25)

### 🚀 Features

- **docker:** per-channel compose files on cr.vetra.io with fixed ports ([7d8f51b57](https://github.com/powerhouse-inc/powerhouse/commit/7d8f51b57))

### 🩹 Fixes

- **docker:** connect image HEALTHCHECK uses 127.0.0.1 ([4c80c5759](https://github.com/powerhouse-inc/powerhouse/commit/4c80c5759))
- **docker:** healthcheck 127.0.0.1 instead of localhost in compose files ([e15bb8c9d](https://github.com/powerhouse-inc/powerhouse/commit/e15bb8c9d))

### ❤️ Thank You

- froid1911

## 6.2.2-dev.57 (2026-08-24)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.56 (2026-08-23)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.55 (2026-08-22)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.54 (2026-08-21)

### 🚀 Features

- ⚠️  **reactor-api:** type the actions mutateDocument accepts ([1b9adbe2a](https://github.com/powerhouse-inc/powerhouse/commit/1b9adbe2a))

### ⚠️  Breaking Changes

- **reactor-api:** type the actions mutateDocument accepts  ([1b9adbe2a](https://github.com/powerhouse-inc/powerhouse/commit/1b9adbe2a))

### ❤️ Thank You

- Benjamin Jordan
- Claude Fable 5

## 6.2.2-dev.53 (2026-08-20)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.52 (2026-08-19)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.51 (2026-08-19)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.50 (2026-08-18)

### 🩹 Fixes

- **ci:** install chromium from the package that owns playwright ([653349ee0](https://github.com/powerhouse-inc/powerhouse/commit/653349ee0))
- **reactor-browser:** put the enforcement flags in the worker fingerprint ([5a6d924bf](https://github.com/powerhouse-inc/powerhouse/commit/5a6d924bf))
- **connect:** stage the CSP rewrite instead of sed -i ([ab5cd1d8f](https://github.com/powerhouse-inc/powerhouse/commit/ab5cd1d8f))

### ❤️ Thank You

- Benjamin Jordan
- Claude Opus 5 (1M context)

## 6.2.2-dev.49 (2026-08-17)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.48 (2026-08-15)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.47 (2026-08-14)

### 🩹 Fixes

- **connect:** sync CSP registry origin to runtime packageRegistryUrl ([418652419](https://github.com/powerhouse-inc/powerhouse/commit/418652419))

### ❤️ Thank You

- Frank Pfeift

## 6.2.2-dev.46 (2026-08-14)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.45 (2026-08-13)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.44 (2026-08-12)

### 🚀 Features

- **reactor-group:** ship the PHGroup document model as @powerhousedao/reactor-group ([d5a323016](https://github.com/powerhouse-inc/powerhouse/commit/d5a323016))

### 🩹 Fixes

- **shared:** harden the condition evaluator per review ([eea3fb475](https://github.com/powerhouse-inc/powerhouse/commit/eea3fb475))

### ❤️ Thank You

- Benjamin Jordan
- Claude Fable 5

## 6.2.2-dev.43 (2026-08-11)

### 🚀 Features

- **design-system:** hover highlight on ConnectSelect menu items ([cb1989329](https://github.com/powerhouse-inc/powerhouse/commit/cb1989329))
- **connect,design-system:** confirmation modal with field preview before document upgrade ([bb88c0277](https://github.com/powerhouse-inc/powerhouse/commit/bb88c0277))
- **connect:** warning toast with update action when an outdated document is opened ([9d83eb202](https://github.com/powerhouse-inc/powerhouse/commit/9d83eb202))
- **design-system:** built-in Update control in DocumentToolbar ([530ccb93c](https://github.com/powerhouse-inc/powerhouse/commit/530ccb93c))

### 🩹 Fixes

- **design-system:** close ConnectSelect on outside click ([10a28e95d](https://github.com/powerhouse-inc/powerhouse/commit/10a28e95d))
- **design-system:** warning and loading toast icons use theme-stable warning color ([efb7c5308](https://github.com/powerhouse-inc/powerhouse/commit/efb7c5308))
- **connect,design-system:** toast dismiss lifecycle and upgrade error handling from final review ([6bbc737ef](https://github.com/powerhouse-inc/powerhouse/commit/6bbc737ef))

### ❤️ Thank You

- Claude Fable 5
- liberuum

## 6.2.2-dev.42 (2026-08-10)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.41 (2026-08-09)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.40 (2026-08-08)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.39 (2026-08-07)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

### 🚀 Features

- **design-system:** cap and scroll the document-type list; reset modal on dismiss ([5f79e12e5](https://github.com/powerhouse-inc/powerhouse/commit/5f79e12e5))
- **design-system:** add CreateDocumentWithTypeModal with document-type select ([7c370c917](https://github.com/powerhouse-inc/powerhouse/commit/7c370c917))

### 🩹 Fixes

- **design-system:** tailwind class order in modal content ([107af91cc](https://github.com/powerhouse-inc/powerhouse/commit/107af91cc))
- **design-system:** show only name and version in the document-type select options ([e53990e8b](https://github.com/powerhouse-inc/powerhouse/commit/e53990e8b))
- **design-system:** make the modal shadow visible in dark mode ([fe9d655e9](https://github.com/powerhouse-inc/powerhouse/commit/fe9d655e9))

### ❤️ Thank You

- Claude Fable 5
- Claude Opus 5 (1M context)
- liberuum

## 6.2.2-dev.36 (2026-08-04)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.35 (2026-08-03)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.34 (2026-08-02)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.30 (2026-07-31)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.29 (2026-07-31)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.25 (2026-07-29)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.24 (2026-07-29)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.23 (2026-07-28)

### 🩹 Fixes

- **deps:** pin qr to 0.5.5 so RainbowKit can render the WalletConnect QR ([5343f9178](https://github.com/powerhouse-inc/powerhouse/commit/5343f9178))

### ❤️ Thank You

- acaldas

## 6.2.2-dev.22 (2026-07-28)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.21 (2026-07-27)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.20 (2026-07-27)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.19 (2026-07-27)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.18 (2026-07-27)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.14 (2026-07-23)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.13 (2026-07-23)

### 🚀 Features

- **reactor-browser:** renown in-page sign-in primitives and wire Connect ([86bb6d06f](https://github.com/powerhouse-inc/powerhouse/commit/86bb6d06f))

### ❤️ Thank You

- acaldas

## 6.2.2-dev.12 (2026-07-23)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.11 (2026-07-22)

### 🚀 Features

- **connect:** optimize available packages listing in settings package manager ([9f823e59a](https://github.com/powerhouse-inc/powerhouse/commit/9f823e59a))
- **connect:** dynamic packages can contribute to the PWA configuration ([da867e21d](https://github.com/powerhouse-inc/powerhouse/commit/da867e21d))
- **connect:** implement file handling for PWA, enabling OS-level document imports ([57c4a5e57](https://github.com/powerhouse-inc/powerhouse/commit/57c4a5e57))

### 🩹 Fixes

- **design-system:** prevent theme toggle jump in settings modal ([3fe8550f7](https://github.com/powerhouse-inc/powerhouse/commit/3fe8550f7))
- remove location and drive mode from modal ([e70bd81d4](https://github.com/powerhouse-inc/powerhouse/commit/e70bd81d4))

### ❤️ Thank You

- liberuum
- Yasiel Cabrera @YasielCabrera

## 6.2.2-dev.10 (2026-07-21)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.9 (2026-07-20)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.8 (2026-07-19)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.7 (2026-07-18)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.6 (2026-07-17)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.5 (2026-07-17)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.1 (2026-07-15)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.2-dev.0 (2026-07-14)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.1-dev.6 (2026-07-14)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.1-dev.5 (2026-07-13)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.1-dev.4 (2026-07-12)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.1-dev.3 (2026-07-11)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.1-dev.2 (2026-07-10)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.1-dev.1 (2026-07-09)

### 🩹 Fixes

- remove location and drive mode from modal ([ee0341e39](https://github.com/powerhouse-inc/powerhouse/commit/ee0341e39))

### ❤️ Thank You

- liberuum

## 6.2.1-dev.0 (2026-07-08)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.52 (2026-07-08)

### 🚀 Features

- **reactor-browser:** preload editor chunks during idle and on hover ([054797d95](https://github.com/powerhouse-inc/powerhouse/commit/054797d95))
- **release:** support rc release channel in CLIs and docker pipeline ([da765dcb4](https://github.com/powerhouse-inc/powerhouse/commit/da765dcb4))
- **connect:** add PWA offline support with Workbox service worker ([d65bbd886](https://github.com/powerhouse-inc/powerhouse/commit/d65bbd886))

### 🩹 Fixes

- **design-system:** resolve modal accessibility violations ([6059b82cf](https://github.com/powerhouse-inc/powerhouse/commit/6059b82cf))
- **design-system:** add shadow to base Modal content ([cbac099ce](https://github.com/powerhouse-inc/powerhouse/commit/cbac099ce))
- **connect:** distinguish authenticated-but-unauthorized from anonymous in drive auth gate ([#2802](https://github.com/powerhouse-inc/powerhouse/pull/2802))
- install ph-cli@rc for rc-tagged connect/switchboard image builds ([987d68eeb](https://github.com/powerhouse-inc/powerhouse/commit/987d68eeb))
- fallback to global name in danger zone drive display ([e49dd2d40](https://github.com/powerhouse-inc/powerhouse/commit/e49dd2d40))

### ❤️ Thank You

- acaldas
- Guillermo Puente @gpuente
- Guillermo Puente Sandoval @gpuente
- Yasiel Cabrera @YasielCabrera

## 6.2.0-rc.7 (2026-07-07)

### 🚀 Features

- **reactor-browser:** preload editor chunks during idle and on hover ([054797d95](https://github.com/powerhouse-inc/powerhouse/commit/054797d95))

### 🩹 Fixes

- **design-system:** resolve modal accessibility violations ([6059b82cf](https://github.com/powerhouse-inc/powerhouse/commit/6059b82cf))
- **design-system:** add shadow to base Modal content ([cbac099ce](https://github.com/powerhouse-inc/powerhouse/commit/cbac099ce))

### ❤️ Thank You

- acaldas

## 6.2.0-rc.6 (2026-07-03)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-rc.5 (2026-07-02)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-rc.4 (2026-07-01)

### 🩹 Fixes

- **connect:** distinguish authenticated-but-unauthorized from anonymous in drive auth gate ([#2802](https://github.com/powerhouse-inc/powerhouse/pull/2802))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 6.2.0-rc.3 (2026-06-30)

### 🚀 Features

- **connect:** add PWA offline support with Workbox service worker ([d65bbd886](https://github.com/powerhouse-inc/powerhouse/commit/d65bbd886))

### 🩹 Fixes

- fallback to global name in danger zone drive display ([e49dd2d40](https://github.com/powerhouse-inc/powerhouse/commit/e49dd2d40))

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.50 (2026-07-06)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.49 (2026-07-05)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.48 (2026-07-04)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.47 (2026-07-03)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.46 (2026-07-02)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.45 (2026-07-02)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.44 (2026-07-02)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.43 (2026-07-01)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.42 (2026-06-30)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.41 (2026-06-29)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.40 (2026-06-28)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.39 (2026-06-27)

### 🚀 Features

- **release:** support rc release channel in CLIs and docker pipeline ([36587b045](https://github.com/powerhouse-inc/powerhouse/commit/36587b045))
- show placeholders when tabs are unavailable in inspector ([2a0075556](https://github.com/powerhouse-inc/powerhouse/commit/2a0075556))
- adding worker restart admin and inspector ([d8a999550](https://github.com/powerhouse-inc/powerhouse/commit/d8a999550))
- sharedworker entry ([7ba8a90bb](https://github.com/powerhouse-inc/powerhouse/commit/7ba8a90bb))

### 🩹 Fixes

- changed-files action is broken ([63c52e44b](https://github.com/powerhouse-inc/powerhouse/commit/63c52e44b))
- install ph-cli@rc for rc-tagged connect/switchboard image builds ([461284463](https://github.com/powerhouse-inc/powerhouse/commit/461284463))

### ❤️ Thank You

- Benjamin Jordan
- Guillermo Puente @gpuente

## 6.2.0-dev.38 (2026-06-26)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.37 (2026-06-25)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.36 (2026-06-25)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.35 (2026-06-25)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.34 (2026-06-25)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.33 (2026-06-25)

### 🩹 Fixes

- package updates never made it in ([a543795e3](https://github.com/powerhouse-inc/powerhouse/commit/a543795e3))
- test fixes ([7784d7e6b](https://github.com/powerhouse-inc/powerhouse/commit/7784d7e6b))
- **academy:** repair broken academy build and broken links ([b6de178fc](https://github.com/powerhouse-inc/powerhouse/commit/b6de178fc))

### ❤️ Thank You

- Benjamin Jordan
- CallmeT-ty @CallmeT-ty
- Claude Opus 4.8

## 6.2.0-dev.31 (2026-06-23)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.30 (2026-06-23)

### 🔥 Performance

- **codegen:** replace prettier with oxfmt for generation-time formatting ([a2faa630d](https://github.com/powerhouse-inc/powerhouse/commit/a2faa630d))

### ❤️ Thank You

- acaldas

## 6.2.0-dev.29 (2026-06-23)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.28 (2026-06-22)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.27 (2026-06-22)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.26 (2026-06-21)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.21 (2026-06-17)

### 🚀 Features

- use shadcn type theming class names ([#2720](https://github.com/powerhouse-inc/powerhouse/pull/2720))

### 🔥 Performance

- **connect:** serve Connect + heavy deps from a prebuilt vendor in dev (opt-in) ([8c530ad4a](https://github.com/powerhouse-inc/powerhouse/commit/8c530ad4a))

### ❤️ Thank You

- acaldas
- Ryan Wolhuter @ryanwolhuter

## 6.2.0-dev.20 (2026-06-17)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.19 (2026-06-16)

### 🚀 Features

- **connect:** prompt login for auth-protected drives ([#2727](https://github.com/powerhouse-inc/powerhouse/pull/2727))

### 🩹 Fixes

- allow UPPER_SNAKE_CASE ([5cd154fb7](https://github.com/powerhouse-inc/powerhouse/commit/5cd154fb7))

### ❤️ Thank You

- Benjamin Jordan
- Guillermo Puente Sandoval @gpuente

## 6.2.0-dev.18 (2026-06-16)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.17 (2026-06-16)

### 🩹 Fixes

- biuld fix ([aeeff5db9](https://github.com/powerhouse-inc/powerhouse/commit/aeeff5db9))

### ❤️ Thank You

- Benjamin Jordan

## 6.2.0-dev.16 (2026-06-15)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.15 (2026-06-15)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.14 (2026-06-14)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.13 (2026-06-13)

### 🩹 Fixes

- very simple ttl cache on renown credentials inside the reactor-api, full fix is grpc s2s call and/or shared cache ([dbf3d698c](https://github.com/powerhouse-inc/powerhouse/commit/dbf3d698c))

### ❤️ Thank You

- Benjamin Jordan

## 6.2.0-dev.12 (2026-06-12)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.11 (2026-06-12)

### 🚀 Features

- **connect:** move theme toggle into settings nav ([7622718a7](https://github.com/powerhouse-inc/powerhouse/commit/7622718a7))

### 🩹 Fixes

- build fix because of vite incompatibility ([4dc94747e](https://github.com/powerhouse-inc/powerhouse/commit/4dc94747e))
- kysely types were getting embedded in type defs and not matching later on because typescript is a broken and terrible language ([b5947709f](https://github.com/powerhouse-inc/powerhouse/commit/b5947709f))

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.7 (2026-06-11)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.6 (2026-06-10)

### 🚀 Features

- **connect:** runtime-dynamic deploy base for Connect builds ([2f4c6441f](https://github.com/powerhouse-inc/powerhouse/commit/2f4c6441f))

### ❤️ Thank You

- acaldas

## 6.2.0-dev.5 (2026-06-10)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.2 (2026-06-07)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.1 (2026-06-06)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.2.0-dev.0 (2026-06-05)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.1.0-dev.21 (2026-06-05)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.1.0-dev.20 (2026-06-05)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.1.0-dev.19 (2026-06-04)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

### ❤️ Thank You

- CallmeT-ty @CallmeT-ty
- Claude Sonnet 4.6
- Ryan Wolhuter @ryanwolhuter

## 6.1.0-dev.13 (2026-06-01)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.1.0-dev.12 (2026-06-01)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.1.0-dev.11 (2026-05-31)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.1.0-dev.10 (2026-05-30)

### 🩹 Fixes

- fix issue from refactor ([d6c728c95](https://github.com/powerhouse-inc/powerhouse/commit/d6c728c95))
- **ci:** bump playwright to 1.60.0 to fix install hang on node 24.16+ ([#2669](https://github.com/powerhouse-inc/powerhouse/pull/2669))
- **document-drive:** document drive needs to more appropriately handle unicode and control characters ([38d3fefee](https://github.com/powerhouse-inc/powerhouse/commit/38d3fefee))
- added a failing test for the set_name issue, which exposed the document-drive tests weren't running at all ([8221e66b9](https://github.com/powerhouse-inc/powerhouse/commit/8221e66b9))

### ❤️ Thank You

- Benjamin Jordan
- Guillermo Puente Sandoval @gpuente

## 6.1.0-dev.9 (2026-05-29)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.1.0-dev.8 (2026-05-28)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.1.0-dev.7 (2026-05-28)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.1.0-dev.3 (2026-05-25)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.1.0-dev.2 (2026-05-24)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.1.0-dev.1 (2026-05-23)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.1.0-dev.0 (2026-05-22)

### 🩹 Fixes

- **shared,ph-cli:** made rolldown an optional peer dependency ([13db8e511](https://github.com/powerhouse-inc/powerhouse/commit/13db8e511))
- **reactor-api:** moved fastify and mercurius to be optional peer dependencies ([f02aeec8c](https://github.com/powerhouse-inc/powerhouse/commit/f02aeec8c))
- **ph-cli,ph-cmd,shared:** make sentry/core an optional peer dependency of shared ([fc8446e18](https://github.com/powerhouse-inc/powerhouse/commit/fc8446e18))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.258 (2026-05-22)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.257 (2026-05-21)

### 🚀 Features

- **vetra:** moved schema projection to ph-rupert-cli ([49f627e7b](https://github.com/powerhouse-inc/powerhouse/commit/49f627e7b))
- **vetra,ph-cli:** add @powerhousedao/vetra/codegen subexport for agent-driven codegen ([9689be87e](https://github.com/powerhouse-inc/powerhouse/commit/9689be87e))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.256 (2026-05-21)

### 🩹 Fixes

- **reactor-browser:** hide DropZone overlay over editor opt-out regions ([725d185fd](https://github.com/powerhouse-inc/powerhouse/commit/725d185fd))
- add @tokens to logger calls across packages ([b70070ae2](https://github.com/powerhouse-inc/powerhouse/commit/b70070ae2))
- **reactor-api:** pass args to logger.error calls in reactor subgraph ([b34dcf7dc](https://github.com/powerhouse-inc/powerhouse/commit/b34dcf7dc))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.255 (2026-05-20)

### 🩹 Fixes

- **reactor-browser:** hide DropZone overlay over editor opt-out regions ([725d185fd](https://github.com/powerhouse-inc/powerhouse/commit/725d185fd))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.254 (2026-05-19)

### 🚀 Features

- **reactor-api:** main integration tests now run on both reactor-drive and document-drive, includes reshuffle fix ([4f370a63f](https://github.com/powerhouse-inc/powerhouse/commit/4f370a63f))
- add dark mode script ([#2619](https://github.com/powerhouse-inc/powerhouse/pull/2619))
- single-document contention integration tests are switchable between document-drive and reactor-drive ([68b59b492](https://github.com/powerhouse-inc/powerhouse/commit/68b59b492))
- **reactor-drive:** initial commit ([d6b7c4f8c](https://github.com/powerhouse-inc/powerhouse/commit/d6b7c4f8c))

### 🩹 Fixes

- wiring up reactor-drive dependency ([8c22b1658](https://github.com/powerhouse-inc/powerhouse/commit/8c22b1658))
- add missing bg and text styles ([#2620](https://github.com/powerhouse-inc/powerhouse/pull/2620))

### ❤️ Thank You

- Benjamin Jordan
- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.253 (2026-05-18)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.252 (2026-05-17)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.251 (2026-05-16)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.250 (2026-05-15)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.249 (2026-05-15)

### 🚀 Features

- added release script ([20454f119](https://github.com/powerhouse-inc/powerhouse/commit/20454f119))
- add tailwind eslint plugin ([#2612](https://github.com/powerhouse-inc/powerhouse/pull/2612))

### 🩹 Fixes

- **codegen:** install dependencies during migrate before regeneration ([ff107e29f](https://github.com/powerhouse-inc/powerhouse/commit/ff107e29f))

### ❤️ Thank You

- acaldas
- Guillermo Puente @gpuente
- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.248 (2026-05-14)

### 🚀 Features

- **shared:** replace jszip with fflate for tree-shakeable zip handling ([9a417aa98](https://github.com/powerhouse-inc/powerhouse/commit/9a417aa98))

### 🩹 Fixes

- declare graphql/graphql-tag as peerDependencies to prevent dup instances ([4fec9d5b6](https://github.com/powerhouse-inc/powerhouse/commit/4fec9d5b6))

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

### ❤️ Thank You

- Benjamin Jordan
- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.245 (2026-05-13)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.244 (2026-05-13)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.243 (2026-05-12)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.236 (2026-05-09)

### 🚀 Features

- add download button ([#2586](https://github.com/powerhouse-inc/powerhouse/pull/2586))
- new test-sync-queue cli app that detects sync drift for large drives ([771352e08](https://github.com/powerhouse-inc/powerhouse/commit/771352e08))
- fix drag and drop ([#2580](https://github.com/powerhouse-inc/powerhouse/pull/2580))
- new test-sync-queue cli app that detects sync drift for large drives ([ddcd53f1e](https://github.com/powerhouse-inc/powerhouse/commit/ddcd53f1e))

### ❤️ Thank You

- Benjamin Jordan
- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.235 (2026-05-08)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.234 (2026-05-08)

### 🩹 Fixes

- **ci:** pnpm 11 reads PNPM*CONFIG*_ not NPM*CONFIG*_ ([b6c05fb23](https://github.com/powerhouse-inc/powerhouse/commit/b6c05fb23))
- **ci, docker:** pnpm 11 uses pnpm-workspace.yaml for allowBuilds; env var for min-release-age ([37c04c28a](https://github.com/powerhouse-inc/powerhouse/commit/37c04c28a))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.233 (2026-05-08)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.229 (2026-05-07)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.228 (2026-05-07)

### 🚀 Features

- **connect,reactor-api:** set git hash at build time and display with url ([99b5233c7](https://github.com/powerhouse-inc/powerhouse/commit/99b5233c7))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.227 (2026-05-07)

### 🚀 Features

- adding the ability to add remotes through the inspector that do not auto-poll ([adae501de](https://github.com/powerhouse-inc/powerhouse/commit/adae501de))

### ❤️ Thank You

- Benjamin Jordan

## 6.0.0-dev.226 (2026-05-06)

### 🚀 Features

- various mixed load scenarios for the lb ([6ef3a76bf](https://github.com/powerhouse-inc/powerhouse/commit/6ef3a76bf))

### 🩹 Fixes

- bump document-engineering to 1.40.3 and align zod pin ([d50e7e42c](https://github.com/powerhouse-inc/powerhouse/commit/d50e7e42c))

### ❤️ Thank You

- Benjamin Jordan
- Guillermo Puente @gpuente

## 6.0.0-dev.225 (2026-05-06)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.224 (2026-05-06)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

### ❤️ Thank You

- Frank @froid1911

## 6.0.0-dev.220 (2026-05-06)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.219 (2026-05-06)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.218 (2026-05-06)

### 🚀 Features

- **registry:** renown JWT auth in front of verdaccio ([e5bbf93f1](https://github.com/powerhouse-inc/powerhouse/commit/e5bbf93f1))

### ❤️ Thank You

- Frank

## 6.0.0-dev.217 (2026-05-06)

### 🚀 Features

- **switchboard-lb:** rewrite to use simpler drive-id header ([a442207d1](https://github.com/powerhouse-inc/powerhouse/commit/a442207d1))
- add cursor-pointer class to breadcrumb ([#2561](https://github.com/powerhouse-inc/powerhouse/pull/2561))

### ❤️ Thank You

- Benjamin Jordan
- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.216 (2026-05-05)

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
- added drive info to settings menu ([9217c1b76](https://github.com/powerhouse-inc/powerhouse/commit/9217c1b76))

### ❤️ Thank You

- Benjamin Jordan

## 6.0.0-dev.213 (2026-05-04)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.212 (2026-05-03)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.211 (2026-05-02)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.210 (2026-05-01)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.209 (2026-04-30)

### 🚀 Features

- **reactor-api:** added system subgraph which returns version and hash information ([248fc1e92](https://github.com/powerhouse-inc/powerhouse/commit/248fc1e92))
- initial switchboard endpoints and implementation ([01b20cede](https://github.com/powerhouse-inc/powerhouse/commit/01b20cede))

### 🩹 Fixes

- so much linting that it kills my computer ([d6b6ff143](https://github.com/powerhouse-inc/powerhouse/commit/d6b6ff143))
- **connect, design-system:** fallback drive name to header.name when state name is empty ([d3266842e](https://github.com/powerhouse-inc/powerhouse/commit/d3266842e))

### ❤️ Thank You

- Benjamin Jordan
- Guillermo Puente @gpuente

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

- **reactor-attachments:** fix the tsdown config ([8485b54be](https://github.com/powerhouse-inc/powerhouse/commit/8485b54be))

### ❤️ Thank You

- Benjamin Jordan

## 6.0.0-dev.207 (2026-04-29)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.206 (2026-04-28)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.205 (2026-04-28)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.204 (2026-04-28)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.203 (2026-04-28)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.202 (2026-04-28)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.201 (2026-04-28)

### 🚀 Features

- **design-system:** add back to home button in Breadcrumbs component ([1c50e026c](https://github.com/powerhouse-inc/powerhouse/commit/1c50e026c))

### 🩹 Fixes

- **design-system:** show ENS avatar in revision history operations ([cab95c8de](https://github.com/powerhouse-inc/powerhouse/commit/cab95c8de))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 6.0.0-dev.200 (2026-04-27)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.199 (2026-04-26)

### 🚀 Features

- **ph-cli:** add ph-clint and mastra dependencies ([a389b5bdd](https://github.com/powerhouse-inc/powerhouse/commit/a389b5bdd))

### ❤️ Thank You

- Frank

## 6.0.0-dev.198 (2026-04-26)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.197 (2026-04-25)

### 🩹 Fixes

- **design-system:** import FC type explicitly in toast.tsx ([d8a64780f](https://github.com/powerhouse-inc/powerhouse/commit/d8a64780f))
- exclude pglite wasm and data files on ph build ([96eee628c](https://github.com/powerhouse-inc/powerhouse/commit/96eee628c))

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

### 🩹 Fixes

- **registry:** downgrade express to v4 to fix package details page 404 ([40cd8a5d8](https://github.com/powerhouse-inc/powerhouse/commit/40cd8a5d8))
- outdated pnpm lock ([4a1f21903](https://github.com/powerhouse-inc/powerhouse/commit/4a1f21903))
- **common:** cleanup deps ([8602d77ba](https://github.com/powerhouse-inc/powerhouse/commit/8602d77ba))
- **design-system:** exclude test and storybook-only files from bundle ([dd9a92c10](https://github.com/powerhouse-inc/powerhouse/commit/dd9a92c10))

### ❤️ Thank You

- acaldas
- Guillermo Puente @gpuente

## 6.0.0-dev.194 (2026-04-23)

### 🩹 Fixes

- **codegen:** updated dependencies list ([b4545f389](https://github.com/powerhouse-inc/powerhouse/commit/b4545f389))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.193 (2026-04-23)

### 🚀 Features

- version picker for install, preserve picked version across reloads ([3cf54c3a3](https://github.com/powerhouse-inc/powerhouse/commit/3cf54c3a3))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 6.0.0-dev.192 (2026-04-22)

### 🚀 Features

- update migrate command ([#2492](https://github.com/powerhouse-inc/powerhouse/pull/2492))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.191 (2026-04-22)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.190 (2026-04-22)

### 🚀 Features

- **connect:** scope package listing to the custom registry + npm fallback ([faf4d6e88](https://github.com/powerhouse-inc/powerhouse/commit/faf4d6e88))
- **connect:** filter available packages and accept name@tag in search ([34e34335c](https://github.com/powerhouse-inc/powerhouse/commit/34e34335c))

### 🩹 Fixes

- **connect:** only surface npm fallback when no local matches ([fe717d65d](https://github.com/powerhouse-inc/powerhouse/commit/fe717d65d))

### ❤️ Thank You

- Guillermo Puente @gpuente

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
- tsc issues ([c21c84d8e](https://github.com/powerhouse-inc/powerhouse/commit/c21c84d8e))

### ❤️ Thank You

- acaldas
- Benjamin Jordan
- Frank
- Guillermo Puente @gpuente

## 6.0.0-dev.182 (2026-04-20)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.181 (2026-04-19)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.180 (2026-04-18)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.179 (2026-04-17)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.178 (2026-04-17)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.177 (2026-04-17)

### 🚀 Features

- **connect:** show package version in settings package manager ([1886fc2fd](https://github.com/powerhouse-inc/powerhouse/commit/1886fc2fd))

### 🩹 Fixes

- **design-system:** give dropdown menu real border and shadow ([6964335ff](https://github.com/powerhouse-inc/powerhouse/commit/6964335ff))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 6.0.0-dev.176 (2026-04-16)

### 🩹 Fixes

- update lockfile ([728604c16](https://github.com/powerhouse-inc/powerhouse/commit/728604c16))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.175 (2026-04-16)

### 🚀 Features

- **design-system:** collapsible sections in package manager list ([32b60cefa](https://github.com/powerhouse-inc/powerhouse/commit/32b60cefa))

### 🩹 Fixes

- **design-system:** hide empty manifest fields in package list item ([557fd79e1](https://github.com/powerhouse-inc/powerhouse/commit/557fd79e1))
- **design-system:** show "Installed" in package search for installed packages ([8637db2d2](https://github.com/powerhouse-inc/powerhouse/commit/8637db2d2))

### ❤️ Thank You

- Guillermo Puente @gpuente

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

### 🩹 Fixes

- **design-system:** render ConnectTooltip above z-10 stacking contexts ([361cb8b60](https://github.com/powerhouse-inc/powerhouse/commit/361cb8b60))
- **design-system:** stretch Operation tooltip bg and add copy button ([13b9afe3e](https://github.com/powerhouse-inc/powerhouse/commit/13b9afe3e))

### ❤️ Thank You

- Guillermo Puente @gpuente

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.168 (2026-04-12)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.167 (2026-04-11)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.166 (2026-04-10)

### 🩹 Fixes

- **design-system,connect:** cleanup dependencies ([97466944a](https://github.com/powerhouse-inc/powerhouse/commit/97466944a))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.165 (2026-04-10)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.164 (2026-04-09)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

### 🩹 Fixes

- **design-system:** tsdown changed where icons are ([31a89ff5d](https://github.com/powerhouse-inc/powerhouse/commit/31a89ff5d))

### ❤️ Thank You

- Benjamin Jordan

## 6.0.0-dev.157 (2026-04-06)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.156 (2026-04-05)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.155 (2026-04-04)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.154 (2026-04-03)

### 🩹 Fixes

- versioned docs need build artifacts ([d20b4db62](https://github.com/powerhouse-inc/powerhouse/commit/d20b4db62))
- add typecheck to simulate workflow ([76d4e606c](https://github.com/powerhouse-inc/powerhouse/commit/76d4e606c))
- lots of feedback, and added tsdown configs for 4 packages ([d847d8748](https://github.com/powerhouse-inc/powerhouse/commit/d847d8748))
- switching versioned-documents test to tsdown ([f9ade0d54](https://github.com/powerhouse-inc/powerhouse/commit/f9ade0d54))
- a few more build fixes ([b8b395f68](https://github.com/powerhouse-inc/powerhouse/commit/b8b395f68))
- remove outdated script ([2f194d576](https://github.com/powerhouse-inc/powerhouse/commit/2f194d576))
- a few fixes on the build workflow ([b6195242c](https://github.com/powerhouse-inc/powerhouse/commit/b6195242c))

### ❤️ Thank You

- Benjamin Jordan

## 6.0.0-dev.153 (2026-04-02)

### 🩹 Fixes

- **codegen:** moved tmpl/core to devDeps to avoid jsr install issues ([c322fbe60](https://github.com/powerhouse-inc/powerhouse/commit/c322fbe60))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.152 (2026-04-02)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.151 (2026-04-01)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.150 (2026-04-01)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.149 (2026-04-01)

### 🚀 Features

- auto-discover and install packages for unknown document types ([#2401](https://github.com/powerhouse-inc/powerhouse/issues/2401), [#2415](https://github.com/powerhouse-inc/powerhouse/issues/2415))

### 🩹 Fixes

- address PR review feedback ([1a303570b](https://github.com/powerhouse-inc/powerhouse/commit/1a303570b))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.148 (2026-04-01)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.136 (2026-03-31)

### 🚀 Features

- bulk rename everything with the name drive editor ([#2457](https://github.com/powerhouse-inc/powerhouse/pull/2457))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.135 (2026-03-31)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.134 (2026-03-31)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.133 (2026-03-31)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.132 (2026-03-31)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.131 (2026-03-31)

### 🚀 Features

- add separate node and browser processor bundles ([#2451](https://github.com/powerhouse-inc/powerhouse/pull/2451))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.130 (2026-03-31)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.129 (2026-03-30)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.123 (2026-03-29)

### 🚀 Features

- **docker:** redesign Docker strategy with runtime package loading ([08207df3d](https://github.com/powerhouse-inc/powerhouse/commit/08207df3d))

### ❤️ Thank You

- Frank

## 6.0.0-dev.122 (2026-03-29)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.121 (2026-03-29)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.120 (2026-03-29)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.119 (2026-03-29)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.118 (2026-03-28)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.117 (2026-03-28)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

- **design-system:** add PackageAnimation component and use it for install indicators ([4104f7c46](https://github.com/powerhouse-inc/powerhouse/commit/4104f7c46))
- expand codegen tests to cover new cases ([#2432](https://github.com/powerhouse-inc/powerhouse/pull/2432))

### 🩹 Fixes

- exclude node_modules and dist from test runs ([44b9cd745](https://github.com/powerhouse-inc/powerhouse/commit/44b9cd745))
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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.110 (2026-03-25)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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
- differentiate between local install and registry install in package status ([5ef853a1e](https://github.com/powerhouse-inc/powerhouse/commit/5ef853a1e))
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
- **reactor-api:** resolve tsconfig path aliases in switchboard's Vite SSR loader ([dd812a933](https://github.com/powerhouse-inc/powerhouse/commit/dd812a933))
- **document-drive:** fix tsc build and prisma ESM \_\_dirname error ([f0c252d96](https://github.com/powerhouse-inc/powerhouse/commit/f0c252d96))
- stop mixing node and browser code ([9d5513533](https://github.com/powerhouse-inc/powerhouse/commit/9d5513533))
- always build css after bundle ([36dca2c95](https://github.com/powerhouse-inc/powerhouse/commit/36dca2c95))
- always build css after bundling ([565d11dca](https://github.com/powerhouse-inc/powerhouse/commit/565d11dca))
- so much, too much to even describe ([4aa9ebf54](https://github.com/powerhouse-inc/powerhouse/commit/4aa9ebf54))
- e2e tests ([d1bfe5f08](https://github.com/powerhouse-inc/powerhouse/commit/d1bfe5f08))
- **connect,vetra:** move vite plugin node polyfills to specific packages ([e3b0fa37b](https://github.com/powerhouse-inc/powerhouse/commit/e3b0fa37b))
- duplicate fields in design system ([165e9b862](https://github.com/powerhouse-inc/powerhouse/commit/165e9b862))
- strange export style in reactor browser which caused circular references ([683e17196](https://github.com/powerhouse-inc/powerhouse/commit/683e17196))
- handle both node and browser types ([90f793133](https://github.com/powerhouse-inc/powerhouse/commit/90f793133))

### ❤️ Thank You

- Frank
- Guillermo Puente @gpuente
- ryanwolhuter @ryanwolhuter

## 6.0.0-dev.107 (2026-03-23)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.104 (2026-03-22)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.103 (2026-03-21)

### 🩹 Fixes

- **reactor:** temporary fix for deleting documents and cleaning up all edges too -- very costly ([8a15a0604](https://github.com/powerhouse-inc/powerhouse/commit/8a15a0604))

### ❤️ Thank You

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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
- **common,connect:** fix ph connect build and missing assets on dev ([667c4ef4e](https://github.com/powerhouse-inc/powerhouse/commit/667c4ef4e))

### ❤️ Thank You

- acaldas @acaldas

## 6.0.0-dev.96 (2026-03-17)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.92 (2026-03-17)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.91 (2026-03-17)

### 🩹 Fixes

- adding build-bundle to simulate-ci-workflow ([ca93d1a2b](https://github.com/powerhouse-inc/powerhouse/commit/ca93d1a2b))

### ❤️ Thank You

- Benjamin Jordan

## 6.0.0-dev.90 (2026-03-14)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.89 (2026-03-13)

### 🚀 Features

- **reactor:** add a DocumentIntegrityService with keyframe/snapshot validation and rebuild, a new integrity inspector UI component, and IKeyframeStore.listKeyframes/deleteKeyframes extensions ([7baebff7f](https://github.com/powerhouse-inc/powerhouse/commit/7baebff7f))

### ❤️ Thank You

- Benjamin Jordan

## 6.0.0-dev.88 (2026-03-12)

### 🚀 Features

- reactor-hypercore example ([d5557973a](https://github.com/powerhouse-inc/powerhouse/commit/d5557973a))

### ❤️ Thank You

- Benjamin Jordan

## 6.0.0-dev.87 (2026-03-12)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.86 (2026-03-12)

### 🚀 Features

- **renown,reactor-browser:** renown integration improvements ([a65731a73](https://github.com/powerhouse-inc/powerhouse/commit/a65731a73))

### ❤️ Thank You

- acaldas @acaldas

## 6.0.0-dev.85 (2026-03-12)

### 🚀 Features

- auto-discover and install packages for unknown document types ([4e8fa145c](https://github.com/powerhouse-inc/powerhouse/commit/4e8fa145c))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 6.0.0-dev.84 (2026-03-11)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.83 (2026-03-11)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.82 (2026-03-11)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.81 (2026-03-11)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.80 (2026-03-11)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.79 (2026-03-11)

### 🚀 Features

- **ci:** add gitops action for registry image updates ([ba91d00dd](https://github.com/powerhouse-inc/powerhouse/commit/ba91d00dd))

### ❤️ Thank You

- Frank

## 6.0.0-dev.78 (2026-03-11)

### 🚀 Features

- **reactor:** migrating channel connection status to a state machine, added hooks for this, and an inspector tab ([c64755563](https://github.com/powerhouse-inc/powerhouse/commit/c64755563))
- **connect:** first pass at processor inspector in connect ([a59450bd1](https://github.com/powerhouse-inc/powerhouse/commit/a59450bd1))
- replace reactor dropdown with registry selector in package manager ([c8a944a24](https://github.com/powerhouse-inc/powerhouse/commit/c8a944a24))

### ❤️ Thank You

- Benjamin Jordan
- Guillermo Puente @gpuente

## 6.0.0-dev.77 (2026-03-10)

### 🩹 Fixes

- **renown:** moved e2e script test to reactor-browser ([3c9b41045](https://github.com/powerhouse-inc/powerhouse/commit/3c9b41045))

### ❤️ Thank You

- acaldas @acaldas

## 6.0.0-dev.76 (2026-03-10)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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
- add new bundling for connect ([#2390](https://github.com/powerhouse-inc/powerhouse/pull/2390))

### 🩹 Fixes

- eslint config ([fb20b3726](https://github.com/powerhouse-inc/powerhouse/commit/fb20b3726))

### ❤️ Thank You

- Guillermo Puente @gpuente
- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.69 (2026-03-05)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.68 (2026-03-04)

### 🩹 Fixes

- **vetra:** remove custom subgraphs from vetra ([3a1e3b9b0](https://github.com/powerhouse-inc/powerhouse/commit/3a1e3b9b0))
- resolve empty name causing silent ADD_FILE failure in drives ([b44ed0c1c](https://github.com/powerhouse-inc/powerhouse/commit/b44ed0c1c))
- **reactor-mcp:** adopt new reactor client interface for MCP server ([1b8e6fb19](https://github.com/powerhouse-inc/powerhouse/commit/1b8e6fb19))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 6.0.0-dev.67 (2026-03-03)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.66 (2026-03-03)

### 🚀 Features

- move reactor logic from connect to reactor browser ([#2385](https://github.com/powerhouse-inc/powerhouse/pull/2385))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.65 (2026-03-03)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.64 (2026-03-03)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.55 (2026-02-20)

### 🚀 Features

- test-connect and reactor gql updates to pass along more context ([ae581e8e8](https://github.com/powerhouse-inc/powerhouse/commit/ae581e8e8))
- added ordinals to the channel inspector ([dd472fab8](https://github.com/powerhouse-inc/powerhouse/commit/dd472fab8))

### ❤️ Thank You

- Benjamin Jordan

## 6.0.0-dev.54 (2026-02-19)

### 🚀 Features

- wip orchestrator for the test-client ([186d7c015](https://github.com/powerhouse-inc/powerhouse/commit/186d7c015))
- add the ability to change the poll interval in the inspector ([0d47c30f9](https://github.com/powerhouse-inc/powerhouse/commit/0d47c30f9))
- added ability to remove a remote through the inspector ([0a06fcdc1](https://github.com/powerhouse-inc/powerhouse/commit/0a06fcdc1))
- **connect:** build tweaks ([22b6bc7d5](https://github.com/powerhouse-inc/powerhouse/commit/22b6bc7d5))

### ❤️ Thank You

- acaldas @acaldas
- Benjamin Jordan

## 6.0.0-dev.53 (2026-02-18)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.52 (2026-02-17)

### 🩹 Fixes

- **reactor-api:** improved subgraph path matching and removed name parameter from reactor subgraph ([dcadf7fb3](https://github.com/powerhouse-inc/powerhouse/commit/dcadf7fb3))

### ❤️ Thank You

- acaldas @acaldas

## 6.0.0-dev.51 (2026-02-17)

### 🩹 Fixes

- **design-system:** fix static assets relative path ([ae9d936dc](https://github.com/powerhouse-inc/powerhouse/commit/ae9d936dc))

### ❤️ Thank You

- acaldas @acaldas

## 6.0.0-dev.50 (2026-02-17)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.49 (2026-02-17)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.47 (2026-02-17)

### 🩹 Fixes

- **monorepo:** make shared package publicly available ([#2348](https://github.com/powerhouse-inc/powerhouse/pull/2348))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.46 (2026-02-17)

### 🚀 Features

- **connect:** re enable processors in connect ([#2342](https://github.com/powerhouse-inc/powerhouse/pull/2342))

### 🩹 Fixes

- **design-system:** fix drive icon and link in settings danger zone ([63392731e](https://github.com/powerhouse-inc/powerhouse/commit/63392731e))

### ❤️ Thank You

- Guillermo Puente @gpuente
- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.45 (2026-02-16)

### 🚀 Features

- **monorepo:** ensure shared is only in dev deps ([#2341](https://github.com/powerhouse-inc/powerhouse/pull/2341))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.44 (2026-02-15)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.43 (2026-02-14)

### 🚀 Features

- **monorepo:** move more shared stuff to shared ([#2335](https://github.com/powerhouse-inc/powerhouse/pull/2335))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.42 (2026-02-13)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

- **monorepo:** add shared package ([#2324](https://github.com/powerhouse-inc/powerhouse/pull/2324))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.39 (2026-02-11)

### 🚀 Features

- **reactor,codegen:** handle processor apps in cli ([#2319](https://github.com/powerhouse-inc/powerhouse/pull/2319))

### 🩹 Fixes

- **design-system:** fix lint issue ([2ba774546](https://github.com/powerhouse-inc/powerhouse/commit/2ba774546))

### ❤️ Thank You

- acaldas @acaldas
- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.38 (2026-02-10)

### 🩹 Fixes

- **design-system:** import assets with runtime relative paths ([852e94754](https://github.com/powerhouse-inc/powerhouse/commit/852e94754))

### ❤️ Thank You

- acaldas @acaldas

## 6.0.0-dev.37 (2026-02-10)

### 🚀 Features

- **reactor-api:** added nested operations query on phdocument and Graphql client update ([67584e3fc](https://github.com/powerhouse-inc/powerhouse/commit/67584e3fc))

### ❤️ Thank You

- acaldas

## 6.0.0-dev.36 (2026-02-06)

### 🚀 Features

- **codegen:** use bun for the slowest tests ([#2303](https://github.com/powerhouse-inc/powerhouse/pull/2303))
- fixing scrolling and adding copy to mailbox and job inspectors ([0d2351f6f](https://github.com/powerhouse-inc/powerhouse/commit/0d2351f6f))

### ❤️ Thank You

- Benjamin Jordan
- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.35 (2026-02-06)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

### 🚀 Features

- new queue inspector ([3c0c2f9cc](https://github.com/powerhouse-inc/powerhouse/commit/3c0c2f9cc))
- fixing pause, resume, flush of mailbox processing inspector ([cd11eeba0](https://github.com/powerhouse-inc/powerhouse/commit/cd11eeba0))
- adding inspector for channel polling ([f9ff2d411](https://github.com/powerhouse-inc/powerhouse/commit/f9ff2d411))

### ❤️ Thank You

- Benjamin Jordan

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

### ❤️ Thank You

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
- **release:** move checkout action ([4ed305d57](https://github.com/powerhouse-inc/powerhouse/commit/4ed305d57))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)
- Ryan Wolhuter @ryanwolhuter
- ryanwolhuter @ryanwolhuter

## 6.0.0-dev.28 (2026-01-31)

### 🚀 Features

- add e2e tests to simulate ([6ba43d19b](https://github.com/powerhouse-inc/powerhouse/commit/6ba43d19b))

### 🩹 Fixes

- **design-system:** prevent file/folder from opening during rename ([0f6bf5875](https://github.com/powerhouse-inc/powerhouse/commit/0f6bf5875))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)
- Guillermo Puente @gpuente

## 6.0.0-dev.27 (2026-01-30)

### 🚀 Features

- renown sdk improvements ([bc1099d94](https://github.com/powerhouse-inc/powerhouse/commit/bc1099d94))
- **ph-cmd:** fix forwarding and versioning bug ([#2272](https://github.com/powerhouse-inc/powerhouse/pull/2272))

### 🩹 Fixes

- **design-system:** update dropdown icons size and add drive modal position ([a7648b05a](https://github.com/powerhouse-inc/powerhouse/commit/a7648b05a))

### ❤️ Thank You

- acaldas
- Guillermo Puente @gpuente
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

### 🩹 Fixes

- **design-system:** make package manager list fill available modal he… ([#2260](https://github.com/powerhouse-inc/powerhouse/pull/2260))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 6.0.0-dev.24 (2026-01-27)

### 🚀 Features

- add toast and padding to revision history ([#2259](https://github.com/powerhouse-inc/powerhouse/pull/2259))
- **monorepo:** ensure the same typescript version is used everywhere ([#2258](https://github.com/powerhouse-inc/powerhouse/pull/2258))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente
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

### 🩹 Fixes

- vetra e2e tests ([#2253](https://github.com/powerhouse-inc/powerhouse/pull/2253))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 6.0.0-dev.20 (2026-01-26)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.19 (2026-01-26)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.18 (2026-01-26)

### 🚀 Features

- **ph-cli, ph-cmd:** use cmd ts for remaining ph cmd commands ([#2209](https://github.com/powerhouse-inc/powerhouse/pull/2209))

### 🩹 Fixes

- trailing newline in publish-docker-images workflow ([7d2e30db4](https://github.com/powerhouse-inc/powerhouse/commit/7d2e30db4))
- **ci:** remove deploy-k8s from publish-docker-images workflow ([c5869e82f](https://github.com/powerhouse-inc/powerhouse/commit/c5869e82f))

### ❤️ Thank You

- Frank
- Ryan Wolhuter @ryanwolhuter

## 6.0.0-dev.17 (2026-01-26)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.16 (2026-01-24)

### 🩹 Fixes

- reactor backfill now respects timestamp ([6edcdeaeb](https://github.com/powerhouse-inc/powerhouse/commit/6edcdeaeb))
- revert import assets with runtime relative paths ([92f21e353](https://github.com/powerhouse-inc/powerhouse/commit/92f21e353))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)
- Guillermo Puente @gpuente

## 6.0.0-dev.15 (2026-01-23)

### 🚀 Features

- add document renaming functionality ([#2238](https://github.com/powerhouse-inc/powerhouse/pull/2238))

### 🩹 Fixes

- **design-system:** remove circular import ([2c7252d38](https://github.com/powerhouse-inc/powerhouse/commit/2c7252d38))

### ❤️ Thank You

- acaldas @acaldas
- Guillermo Puente Sandoval @gpuente

## 6.0.0-dev.14 (2026-01-22)

### 🩹 Fixes

- pnpm filtering ([3875e271c](https://github.com/powerhouse-inc/powerhouse/commit/3875e271c))
- do not run profiling tests by default ([a196a19da](https://github.com/powerhouse-inc/powerhouse/commit/a196a19da))
- **design-system:** linting issues ([c7973fc83](https://github.com/powerhouse-inc/powerhouse/commit/c7973fc83))
- build fixes across the board ([7070406ad](https://github.com/powerhouse-inc/powerhouse/commit/7070406ad))
- **profiling:** add TypeScript configuration for profiling scripts ([d0ee094c7](https://github.com/powerhouse-inc/powerhouse/commit/d0ee094c7))
- **design-system:** declare document-drive and reactor-browser as runtime dependencies ([3db4afa38](https://github.com/powerhouse-inc/powerhouse/commit/3db4afa38))
- **design-system:** avoid testing-library and reactor imports ([e85ae2fcc](https://github.com/powerhouse-inc/powerhouse/commit/e85ae2fcc))
- **design-system:** import assets with runtime relative paths ([8fe099d62](https://github.com/powerhouse-inc/powerhouse/commit/8fe099d62))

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.11 (2026-01-20)

### 🚀 Features

- **design-system:** improve sidebar UX and add document toolbar story ([#2217](https://github.com/powerhouse-inc/powerhouse/pull/2217))

### 🩹 Fixes

- **monorepo:** exclude root package from recursive build to prevent infinite loop ([099139393](https://github.com/powerhouse-inc/powerhouse/commit/099139393))
- update addDrive function to set drive name ([#2223](https://github.com/powerhouse-inc/powerhouse/pull/2223))
- **codegen:** fix failing codegen tests ([#2227](https://github.com/powerhouse-inc/powerhouse/pull/2227))

### ❤️ Thank You

- Frank
- Guillermo Puente Sandoval @gpuente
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

- **design-system:** lazy import json package ([f2a9b15f0](https://github.com/powerhouse-inc/powerhouse/commit/f2a9b15f0))
- **design-system:** clean up document-state-viewer ([12d7f3645](https://github.com/powerhouse-inc/powerhouse/commit/12d7f3645))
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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.4 (2026-01-16)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.3 (2026-01-16)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 6.0.0-dev.2 (2026-01-15)

### 🚀 Features

- adding a migration command to switchboard ([155f3da66](https://github.com/powerhouse-inc/powerhouse/commit/155f3da66))
- test-client now successfully executes scenarios ([ef9299d90](https://github.com/powerhouse-inc/powerhouse/commit/ef9299d90))
- new cicd flows ([01310e0d3](https://github.com/powerhouse-inc/powerhouse/commit/01310e0d3))
- enabled doc version in connect ([#2171](https://github.com/powerhouse-inc/powerhouse/pull/2171))

### 🩹 Fixes

- workflow permissions ([6e451590d](https://github.com/powerhouse-inc/powerhouse/commit/6e451590d))
- build + linting fixes ([1eb035161](https://github.com/powerhouse-inc/powerhouse/commit/1eb035161))
- copy all should copy all pages in the inspector ([7f6e0b393](https://github.com/powerhouse-inc/powerhouse/commit/7f6e0b393))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)
- Frank
- Guillermo Puente Sandoval @gpuente

## 6.0.0-dev.1 (2026-01-15)

### 🚀 Features

- **academy:** added k8s deployment ([5f7e27162](https://github.com/powerhouse-inc/powerhouse/commit/5f7e27162))
- dx vetra studio update ([#2206](https://github.com/powerhouse-inc/powerhouse/pull/2206))
- **monorepo:** upgrade document engineering package ([#2215](https://github.com/powerhouse-inc/powerhouse/pull/2215))

### ❤️ Thank You

- Frank
- Guillermo Puente Sandoval @gpuente
- Ryan Wolhuter @ryanwolhuter

## 5.2.0-dev.1 (2026-01-15)

### 🚀 Features

- **monorepo:** upgrade zod and use compatibility layer for errors ([#2210](https://github.com/powerhouse-inc/powerhouse/pull/2210))
- **monorepo:** use local package execution for tailwind instead of downloading it every time ([ed149558c](https://github.com/powerhouse-inc/powerhouse/commit/ed149558c))

### 🩹 Fixes

- linter ([d28e68ea7](https://github.com/powerhouse-inc/powerhouse/commit/d28e68ea7))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)
- Ryan Wolhuter @ryanwolhuter
- ryanwolhuter @ryanwolhuter

## 5.1.0-dev.42 (2026-01-14)

### 🚀 Features

- added new filter-bar in inspector ([8ca500712](https://github.com/powerhouse-inc/powerhouse/commit/8ca500712))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)

## 5.1.0-dev.41 (2026-01-13)

### 🚀 Features

- **reactor-browser:** useSelectedDocument throws error if there is no selected document ([0eb7ce1b2](https://github.com/powerhouse-inc/powerhouse/commit/0eb7ce1b2))

### ❤️ Thank You

- acaldas @acaldas

## 5.1.0-dev.40 (2026-01-10)

### 🚀 Features

- **builder-tools:** improved validation on doc model editor and unit tests ([336f5d575](https://github.com/powerhouse-inc/powerhouse/commit/336f5d575))
- **codegen:** add validation to package json test ([03d06ef57](https://github.com/powerhouse-inc/powerhouse/commit/03d06ef57))

### ❤️ Thank You

- acaldas @acaldas
- ryanwolhuter @ryanwolhuter

## 5.1.0-dev.39 (2026-01-09)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 5.1.0-dev.35 (2026-01-08)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 5.1.0-dev.34 (2026-01-07)

### 🚀 Features

- **ph-cli:** add index.html migration to migrate command ([#2186](https://github.com/powerhouse-inc/powerhouse/pull/2186))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 5.1.0-dev.33 (2026-01-06)

### 🩹 Fixes

- added configuration to debug switchboard, and cleaned up some of the subgraph code ([9ce04c899](https://github.com/powerhouse-inc/powerhouse/commit/9ce04c899))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 5.1.0-dev.29 (2025-12-30)

### 🩹 Fixes

- **connect,builder-tools,vetra:** avoid page reload on vite HMR ([1c3f5d1dd](https://github.com/powerhouse-inc/powerhouse/commit/1c3f5d1dd))

### ❤️ Thank You

- acaldas @acaldas

## 5.1.0-dev.28 (2025-12-30)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 5.1.0-dev.27 (2025-12-24)

### 🚀 Features

- **reactor-api:** datadog integration ([3c433c686](https://github.com/powerhouse-inc/powerhouse/commit/3c433c686))
- **reactor-browser:** improved document retrieval hooks ([4fed49391](https://github.com/powerhouse-inc/powerhouse/commit/4fed49391))

### ❤️ Thank You

- acaldas @acaldas
- Frank

## 5.1.0-dev.26 (2025-12-20)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 5.1.0-dev.25 (2025-12-19)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 5.1.0-dev.24 (2025-12-18)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 5.1.0-dev.23 (2025-12-17)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 5.1.0-dev.22 (2025-12-16)

### 🚀 Features

- added support for runtime document model subgraphs ([dc8248ec6](https://github.com/powerhouse-inc/powerhouse/commit/dc8248ec6))

### ❤️ Thank You

- acaldas @acaldas

## 5.1.0-dev.21 (2025-12-13)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 5.1.0-dev.20 (2025-12-12)

### 🚀 Features

- **reactor-browsers:** added onErrors callback to dispatch method ([4824a0a10](https://github.com/powerhouse-inc/powerhouse/commit/4824a0a10))

### ❤️ Thank You

- acaldas @acaldas

## 5.1.0-dev.19 (2025-12-12)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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
- **codegen:** update zod schema generation library ([#2129](https://github.com/powerhouse-inc/powerhouse/pull/2129))
- integrate visibility tools for remotes and pglite instance ([#2122](https://github.com/powerhouse-inc/powerhouse/pull/2122))

### ❤️ Thank You

- Frank
- Guillermo Puente Sandoval @gpuente
- Ryan Wolhuter @ryanwolhuter

## 5.1.0-dev.15 (2025-12-09)

### 🚀 Features

- first pass using feature flags across hooks ([ac7083067](https://github.com/powerhouse-inc/powerhouse/commit/ac7083067))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)

## 5.1.0-dev.14 (2025-12-08)

### 🚀 Features

- **connect, switchboard:** added healthcheck route ([9a0671113](https://github.com/powerhouse-inc/powerhouse/commit/9a0671113))
- **academy:** added docker build and publish workflow ([b17562994](https://github.com/powerhouse-inc/powerhouse/commit/b17562994))

### ❤️ Thank You

- Frank

## 5.1.0-dev.13 (2025-12-08)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 5.1.0-dev.12 (2025-12-08)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 5.1.0-dev.11 (2025-12-08)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 5.1.0-dev.10 (2025-12-06)

### 🚀 Features

- **design-system:** added remotes inspector and channel inspector components ([093896ebf](https://github.com/powerhouse-inc/powerhouse/commit/093896ebf))
- **design-system:** add async getTables prop and refresh functionality to db-explorer component ([85a9af1c0](https://github.com/powerhouse-inc/powerhouse/commit/85a9af1c0))
- added db explorer component ([acbe5a0a5](https://github.com/powerhouse-inc/powerhouse/commit/acbe5a0a5))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 5.1.0-dev.9 (2025-12-05)

### 🩹 Fixes

- **renown:** small ui fixes and made connectcrypto and renown id available in hooks ([c06e17226](https://github.com/powerhouse-inc/powerhouse/commit/c06e17226))

### ❤️ Thank You

- Frank

## 5.1.0-dev.8 (2025-12-05)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 5.1.0-dev.7 (2025-12-04)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 5.1.0-dev.6 (2025-12-04)

### 🩹 Fixes

- **renown:** build issues ([1893c35a0](https://github.com/powerhouse-inc/powerhouse/commit/1893c35a0))

### ❤️ Thank You

- Frank

## 5.1.0-dev.5 (2025-12-04)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 5.1.0-dev.4 (2025-12-03)

### 🚀 Features

- **codegen,ph-cli:** add tsx code generator ([#2116](https://github.com/powerhouse-inc/powerhouse/pull/2116))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 5.1.0-dev.3 (2025-12-02)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 5.1.0-dev.2 (2025-12-02)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 5.1.0-dev.1 (2025-11-26)

### 🩹 Fixes

- **design-system:** use import types for preview and ReactRenderer ([0d769a72f](https://github.com/powerhouse-inc/powerhouse/commit/0d769a72f))
- **design-system:** handle Safari empty dataTransfer.items in drag events ([c9317471c](https://github.com/powerhouse-inc/powerhouse/commit/c9317471c))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 5.1.0-dev.0 (2025-11-20)

### 🚀 Features

- first pass web-sockets in subgraphs ([41b0aff7a](https://github.com/powerhouse-inc/powerhouse/commit/41b0aff7a))
- reactor gql subscriptions ([522d502ba](https://github.com/powerhouse-inc/powerhouse/commit/522d502ba))
- first pass web-sockets in subgraphs ([cf39dd0dc](https://github.com/powerhouse-inc/powerhouse/commit/cf39dd0dc))
- reactor gql subscriptions ([cb23eb953](https://github.com/powerhouse-inc/powerhouse/commit/cb23eb953))
- spammy benchmarks ([bea3671a1](https://github.com/powerhouse-inc/powerhouse/commit/bea3671a1))
- **ph-cli:** ph migrate command ([#2099](https://github.com/powerhouse-inc/powerhouse/pull/2099))
- **connect,common,builder-tools:** optimize connect bundle chunks ([#2093](https://github.com/powerhouse-inc/powerhouse/pull/2093))
- **monorepo:** exit with error code if circular import found ([3ca6d3512](https://github.com/powerhouse-inc/powerhouse/commit/3ca6d3512))
- **connect:** do not use redundant dev deps ([2a847e944](https://github.com/powerhouse-inc/powerhouse/commit/2a847e944))
- **connect,builder-tools:** improve chunking ([c089c7678](https://github.com/powerhouse-inc/powerhouse/commit/c089c7678))
- **codegen,design-system:** update path for import connect components ([f8f387023](https://github.com/powerhouse-inc/powerhouse/commit/f8f387023))
- **design-system,connect:** fix ui import paths ([6ef0d35c9](https://github.com/powerhouse-inc/powerhouse/commit/6ef0d35c9))
- **design-system:** fix ui dir package layout ([0204418bc](https://github.com/powerhouse-inc/powerhouse/commit/0204418bc))
- **design-system:** fix rwa exports ([5d4a1fa85](https://github.com/powerhouse-inc/powerhouse/commit/5d4a1fa85))
- **connect,design-system:** fix connect component imports ([22f192c72](https://github.com/powerhouse-inc/powerhouse/commit/22f192c72))
- **design-system,connect:** fix connect component imports ([ed5b5a264](https://github.com/powerhouse-inc/powerhouse/commit/ed5b5a264))
- **design-system:** fix cn util import ([956e94779](https://github.com/powerhouse-inc/powerhouse/commit/956e94779))
- **design-system:** fix powerhouse component type imports ([87a81e18c](https://github.com/powerhouse-inc/powerhouse/commit/87a81e18c))
- **design-system:** fix icon name type imports ([8c49cc8a8](https://github.com/powerhouse-inc/powerhouse/commit/8c49cc8a8))
- **design-system:** fix icon component type imports ([2541ab67e](https://github.com/powerhouse-inc/powerhouse/commit/2541ab67e))
- **design-system:** update powerhouse type imports ([10d8a44cc](https://github.com/powerhouse-inc/powerhouse/commit/10d8a44cc))
- **monorepo:** add circular imports check in ci ([d6e46a869](https://github.com/powerhouse-inc/powerhouse/commit/d6e46a869))
- **design-system:** resolve remaining circular imports ([b82cc2e3c](https://github.com/powerhouse-inc/powerhouse/commit/b82cc2e3c))
- **design-system:** fix circular imports with ugly paths for now ([3cab4d756](https://github.com/powerhouse-inc/powerhouse/commit/3cab4d756))
- **design-system:** first pass of circular import fixes ([712fda94f](https://github.com/powerhouse-inc/powerhouse/commit/712fda94f))
- **ph-cli:** remove reactor-local command ([029e5db7d](https://github.com/powerhouse-inc/powerhouse/commit/029e5db7d))
- **document-drive:** fix circular imports ([f2db50c23](https://github.com/powerhouse-inc/powerhouse/commit/f2db50c23))
- **monorepo:** add check circular imports scripts ([d633b37c2](https://github.com/powerhouse-inc/powerhouse/commit/d633b37c2))
- **design-system:** show all powerhouse dependencies on about modal ([9947a6cbd](https://github.com/powerhouse-inc/powerhouse/commit/9947a6cbd))
- **connect:** remove circular imports ([a1632d41e](https://github.com/powerhouse-inc/powerhouse/commit/a1632d41e))
- switching to tinybench for benchmarks ([5b915e025](https://github.com/powerhouse-inc/powerhouse/commit/5b915e025))
- **codegen, vetra:** update codegen templates ([#2056](https://github.com/powerhouse-inc/powerhouse/pull/2056))
- create default vetra package document when ph vetra is started for a remote drive ([#2066](https://github.com/powerhouse-inc/powerhouse/pull/2066))
- added some broken tests that are in progress ([c92e1f057](https://github.com/powerhouse-inc/powerhouse/commit/c92e1f057))
- enabled ph init --remote-drives and ph checkout commands ([#2057](https://github.com/powerhouse-inc/powerhouse/pull/2057))

### 🩹 Fixes

- ensure version.ts is generated before TypeScript compilation in CI ([dd49fdd4f](https://github.com/powerhouse-inc/powerhouse/commit/dd49fdd4f))
- **ph-cli:** added missing runtime dependencies ([da1b66e73](https://github.com/powerhouse-inc/powerhouse/commit/da1b66e73))
- **builder-tools:** use alias for self-reference import on ts instead of loading from dist ([b23b772c0](https://github.com/powerhouse-inc/powerhouse/commit/b23b772c0))
- **reactor-api,switchboard:** load local package by default and resolve self reference import on ts files ([2b2d29ba6](https://github.com/powerhouse-inc/powerhouse/commit/2b2d29ba6))
- **design-system:** do not show sync status on folders ([60ca2c575](https://github.com/powerhouse-inc/powerhouse/commit/60ca2c575))
- **design-system:** implement form submission handling in CreateDocumentModal ([#2085](https://github.com/powerhouse-inc/powerhouse/pull/2085))
- **codegen:** move read-pkg to runtime dependency ([939f01045](https://github.com/powerhouse-inc/powerhouse/commit/939f01045))
- **codegen:** run prettier programmatically ([23f948c4d](https://github.com/powerhouse-inc/powerhouse/commit/23f948c4d))
- try again with a pnpm upgrade ([ec081f743](https://github.com/powerhouse-inc/powerhouse/commit/ec081f743))
- trying a completely fresh lockfile ([c9888939a](https://github.com/powerhouse-inc/powerhouse/commit/c9888939a))
- **monorepo:** fix lockfile and test filter ([#2069](https://github.com/powerhouse-inc/powerhouse/pull/2069))
- update atlas packages ([fa174d00e](https://github.com/powerhouse-inc/powerhouse/commit/fa174d00e))
- publish docker prod workflow ([ab7c4e6cb](https://github.com/powerhouse-inc/powerhouse/commit/ab7c4e6cb))
- **connect:** reenable undo redo buttons ([c126ea768](https://github.com/powerhouse-inc/powerhouse/commit/c126ea768))

### ❤️ Thank You

- acaldas @acaldas
- Benjamin Jordan (@thegoldenmule)
- Frank
- Guillermo Puente @gpuente
- Guillermo Puente Sandoval @gpuente
- Ryan Wolhuter @ryanwolhuter
- ryanwolhuter @ryanwolhuter

## 4.1.0-dev.128 (2025-11-20)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.127 (2025-11-19)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.126 (2025-11-19)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.125 (2025-11-19)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.124 (2025-11-18)

### 🚀 Features

- first pass web-sockets in subgraphs ([41b0aff7a](https://github.com/powerhouse-inc/powerhouse/commit/41b0aff7a))
- reactor gql subscriptions ([522d502ba](https://github.com/powerhouse-inc/powerhouse/commit/522d502ba))
- first pass web-sockets in subgraphs ([cf39dd0dc](https://github.com/powerhouse-inc/powerhouse/commit/cf39dd0dc))
- reactor gql subscriptions ([cb23eb953](https://github.com/powerhouse-inc/powerhouse/commit/cb23eb953))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)

## 4.1.0-dev.123 (2025-11-18)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.122 (2025-11-18)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.121 (2025-11-17)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.117 (2025-11-13)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.116 (2025-11-13)

### 🩹 Fixes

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.113 (2025-11-12)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.112 (2025-11-12)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.111 (2025-11-12)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.110 (2025-11-11)

### 🚀 Features

- **connect,common,builder-tools:** optimize connect bundle chunks ([#2093](https://github.com/powerhouse-inc/powerhouse/pull/2093))

### ❤️ Thank You

- Ryan Wolhuter @ryanwolhuter

## 4.1.0-dev.109 (2025-11-10)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.108 (2025-11-10)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.107 (2025-11-10)

### 🚀 Features

- **monorepo:** exit with error code if circular import found ([3ca6d3512](https://github.com/powerhouse-inc/powerhouse/commit/3ca6d3512))
- **connect:** do not use redundant dev deps ([2a847e944](https://github.com/powerhouse-inc/powerhouse/commit/2a847e944))
- **connect,builder-tools:** improve chunking ([c089c7678](https://github.com/powerhouse-inc/powerhouse/commit/c089c7678))
- **codegen,design-system:** update path for import connect components ([f8f387023](https://github.com/powerhouse-inc/powerhouse/commit/f8f387023))
- **design-system,connect:** fix ui import paths ([6ef0d35c9](https://github.com/powerhouse-inc/powerhouse/commit/6ef0d35c9))
- **design-system:** fix ui dir package layout ([0204418bc](https://github.com/powerhouse-inc/powerhouse/commit/0204418bc))
- **design-system:** fix rwa exports ([5d4a1fa85](https://github.com/powerhouse-inc/powerhouse/commit/5d4a1fa85))
- **connect,design-system:** fix connect component imports ([22f192c72](https://github.com/powerhouse-inc/powerhouse/commit/22f192c72))
- **design-system,connect:** fix connect component imports ([ed5b5a264](https://github.com/powerhouse-inc/powerhouse/commit/ed5b5a264))
- **design-system:** fix cn util import ([956e94779](https://github.com/powerhouse-inc/powerhouse/commit/956e94779))
- **design-system:** fix powerhouse component type imports ([87a81e18c](https://github.com/powerhouse-inc/powerhouse/commit/87a81e18c))
- **design-system:** fix icon name type imports ([8c49cc8a8](https://github.com/powerhouse-inc/powerhouse/commit/8c49cc8a8))
- **design-system:** fix icon component type imports ([2541ab67e](https://github.com/powerhouse-inc/powerhouse/commit/2541ab67e))
- **design-system:** update powerhouse type imports ([10d8a44cc](https://github.com/powerhouse-inc/powerhouse/commit/10d8a44cc))
- **monorepo:** add circular imports check in ci ([d6e46a869](https://github.com/powerhouse-inc/powerhouse/commit/d6e46a869))
- **design-system:** resolve remaining circular imports ([b82cc2e3c](https://github.com/powerhouse-inc/powerhouse/commit/b82cc2e3c))
- **design-system:** fix circular imports with ugly paths for now ([3cab4d756](https://github.com/powerhouse-inc/powerhouse/commit/3cab4d756))
- **design-system:** first pass of circular import fixes ([712fda94f](https://github.com/powerhouse-inc/powerhouse/commit/712fda94f))
- **document-drive:** fix circular imports ([f2db50c23](https://github.com/powerhouse-inc/powerhouse/commit/f2db50c23))
- **monorepo:** add check circular imports scripts ([d633b37c2](https://github.com/powerhouse-inc/powerhouse/commit/d633b37c2))

### 🩹 Fixes

- **design-system:** do not show sync status on folders ([60ca2c575](https://github.com/powerhouse-inc/powerhouse/commit/60ca2c575))
- publish docker prod workflow ([d701f8dc0](https://github.com/powerhouse-inc/powerhouse/commit/d701f8dc0))

### ❤️ Thank You

- acaldas @acaldas
- Frank
- ryanwolhuter @ryanwolhuter

## 4.1.0-dev.106 (2025-11-10)

### 🩹 Fixes

- **design-system:** implement form submission handling in CreateDocumentModal ([#2085](https://github.com/powerhouse-inc/powerhouse/pull/2085))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 4.1.0-dev.105 (2025-11-08)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.104 (2025-11-07)

### 🚀 Features

- **ph-cli:** remove reactor-local command ([029e5db7d](https://github.com/powerhouse-inc/powerhouse/commit/029e5db7d))

### ❤️ Thank You

- acaldas @acaldas

## 4.1.0-dev.103 (2025-11-06)

### 🚀 Features

- **design-system:** show all powerhouse dependencies on about modal ([9947a6cbd](https://github.com/powerhouse-inc/powerhouse/commit/9947a6cbd))
- **connect:** remove circular imports ([a1632d41e](https://github.com/powerhouse-inc/powerhouse/commit/a1632d41e))

### 🩹 Fixes

- **codegen:** move read-pkg to runtime dependency ([939f01045](https://github.com/powerhouse-inc/powerhouse/commit/939f01045))
- **codegen:** run prettier programmatically ([23f948c4d](https://github.com/powerhouse-inc/powerhouse/commit/23f948c4d))

### ❤️ Thank You

- acaldas @acaldas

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

### ❤️ Thank You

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

### 🩹 Fixes

- **connect:** reenable undo redo buttons ([c126ea768](https://github.com/powerhouse-inc/powerhouse/commit/c126ea768))

### ❤️ Thank You

- acaldas @acaldas

## 4.1.0-dev.98 (2025-10-31)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.97 (2025-10-30)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.96 (2025-10-30)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.95 (2025-10-30)

### 🚀 Features

- enabled ph init --remote-drives and ph checkout commands ([#2057](https://github.com/powerhouse-inc/powerhouse/pull/2057))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 4.1.0-dev.94 (2025-10-29)

### 🚀 Features

- re-enable switchboard link on document toolbar ([#2048](https://github.com/powerhouse-inc/powerhouse/pull/2048))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 4.1.0-dev.93 (2025-10-29)

### 🚀 Features

- first swing at a project to import these recorded operations ([41b139237](https://github.com/powerhouse-inc/powerhouse/commit/41b139237))

### 🩹 Fixes

- package link issues ([3415df513](https://github.com/powerhouse-inc/powerhouse/commit/3415df513))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)

## 4.1.0-dev.92 (2025-10-28)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.91 (2025-10-28)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.90 (2025-10-27)

### 🚀 Features

- **reactor-api:** updated apollo server to v5 ([66dffda7b](https://github.com/powerhouse-inc/powerhouse/commit/66dffda7b))

### ❤️ Thank You

- acaldas

## 4.1.0-dev.89 (2025-10-24)

### 🩹 Fixes

- used fixed versions for codemirror dep ([183e487db](https://github.com/powerhouse-inc/powerhouse/commit/183e487db))

### ❤️ Thank You

- Guillermo Puente

## 4.1.0-dev.88 (2025-10-24)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.87 (2025-10-24)

### 🚀 Features

- implement DocumentToolbar component ([#2017](https://github.com/powerhouse-inc/powerhouse/pull/2017))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 4.1.0-dev.86 (2025-10-23)

### 🩹 Fixes

- **vetra:** added codegen debounce test and reduced logging ([bc360b8e0](https://github.com/powerhouse-inc/powerhouse/commit/bc360b8e0))

### ❤️ Thank You

- acaldas @acaldas

## 4.1.0-dev.85 (2025-10-22)

### 🩹 Fixes

- **connect, design-system:** keep full height on dropzone wrapper ([13f7c0e87](https://github.com/powerhouse-inc/powerhouse/commit/13f7c0e87))

### ❤️ Thank You

- acaldas @acaldas

## 4.1.0-dev.84 (2025-10-22)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.83 (2025-10-22)

### 🚀 Features

- **design-system,common:** update breadcrumbs and folder views ([#2011](https://github.com/powerhouse-inc/powerhouse/pull/2011))
- add automated tests for vetra features ([#1962](https://github.com/powerhouse-inc/powerhouse/pull/1962))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente
- Ryan Wolhuter @ryanwolhuter

## 4.1.0-dev.82 (2025-10-21)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.81 (2025-10-21)

### 🚀 Features

- **reactor-browser:** remove catch all wildcard ([f09931a88](https://github.com/powerhouse-inc/powerhouse/commit/f09931a88))
- **reactor-browser,vetra,design-system:** use config hooks ([f6a62a099](https://github.com/powerhouse-inc/powerhouse/commit/f6a62a099))
- **reactor-browser,connect:** use new window function factory ([7886c284f](https://github.com/powerhouse-inc/powerhouse/commit/7886c284f))

### ❤️ Thank You

- ryanwolhuter @ryanwolhuter

## 4.1.0-dev.80 (2025-10-21)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.79 (2025-10-20)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.78 (2025-10-20)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.77 (2025-10-20)

### 🩹 Fixes

- **design-system:** avoid testing library export ([9a290c7a4](https://github.com/powerhouse-inc/powerhouse/commit/9a290c7a4))
- add missing @openfeature/core peer dependency ([2c4a904b0](https://github.com/powerhouse-inc/powerhouse/commit/2c4a904b0))

### ❤️ Thank You

- acaldas @acaldas

## 4.1.0-dev.76 (2025-10-18)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.75 (2025-10-17)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.71 (2025-10-15)

### 🩹 Fixes

- **codegen:** update analytics processor imports to use in processor templates ([#1954](https://github.com/powerhouse-inc/powerhouse/pull/1954))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 4.1.0-dev.70 (2025-10-14)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.69 (2025-10-11)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.68 (2025-10-11)

### 🚀 Features

- **vetra:** added read model to fetch vetra packages ([abb6d3742](https://github.com/powerhouse-inc/powerhouse/commit/abb6d3742))

### 🩹 Fixes

- enabled supported file ext in drop zone ([#1892](https://github.com/powerhouse-inc/powerhouse/pull/1892))

### ❤️ Thank You

- Frank
- Guillermo Puente Sandoval @gpuente

## 4.1.0-dev.67 (2025-10-10)

### 🚀 Features

- **vetra:** add open button to Package Information section ([#1930](https://github.com/powerhouse-inc/powerhouse/pull/1930))
- **vetra:** add delete functionality to vetra drive app documents ([#1927](https://github.com/powerhouse-inc/powerhouse/pull/1927))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 4.1.0-dev.66 (2025-10-09)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.65 (2025-10-09)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.64 (2025-10-09)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.63 (2025-10-09)

### 🚀 Features

- update @electric-sql/pglite version ([fa3529328](https://github.com/powerhouse-inc/powerhouse/commit/fa3529328))

### ❤️ Thank You

- acaldas @acaldas

## 4.1.0-dev.62 (2025-10-08)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.61 (2025-10-08)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.60 (2025-10-08)

### 🚀 Features

- **vetra:** added read model to fetch vetra packages ([23c55364d](https://github.com/powerhouse-inc/powerhouse/commit/23c55364d))
- **monorepo:** use latest versions of react related deps ([#1905](https://github.com/powerhouse-inc/powerhouse/pull/1905))
- **monorepo:** remove global storybook installs ([#1903](https://github.com/powerhouse-inc/powerhouse/pull/1903))
- **monorepo:** update to react 19 ([#1902](https://github.com/powerhouse-inc/powerhouse/pull/1902))
- **vetra:** enabled HMR in dev mode ([8cf19757e](https://github.com/powerhouse-inc/powerhouse/commit/8cf19757e))
- **vetra:** new connect build setup on vetra ([8dd11a849](https://github.com/powerhouse-inc/powerhouse/commit/8dd11a849))
- **monorepo:** revert package versions ([8a1a02628](https://github.com/powerhouse-inc/powerhouse/commit/8a1a02628))
- **monorepo:** update eslint config ([ac97af97d](https://github.com/powerhouse-inc/powerhouse/commit/ac97af97d))
- adding feature flags to reactor-mcp ([fe4f2f683](https://github.com/powerhouse-inc/powerhouse/commit/fe4f2f683))
- stubbing out feature flag + reactor setup in connect and deleting unused code in reactor-browser ([793bbd7af](https://github.com/powerhouse-inc/powerhouse/commit/793bbd7af))
- syncing feature flag behavior between switchboard and reactor-local ([e45dc2bf7](https://github.com/powerhouse-inc/powerhouse/commit/e45dc2bf7))
- drive boilerplate update ([aca241a83](https://github.com/powerhouse-inc/powerhouse/commit/aca241a83))
- **connect,reactor-browser:** remove drive context and use window for modals ([a9539202e](https://github.com/powerhouse-inc/powerhouse/commit/a9539202e))
- added initial pieces of the kysely operation store implementation ([3fbece162](https://github.com/powerhouse-inc/powerhouse/commit/3fbece162))
- enhance upload tracking with unsupported document type handling ([bcf784dfc](https://github.com/powerhouse-inc/powerhouse/commit/bcf784dfc))
- **connect,builder-tools:** build rework ([#1871](https://github.com/powerhouse-inc/powerhouse/pull/1871))
- **design-system:** moved default ph styles to the design system stylesheet ([5860f6cc3](https://github.com/powerhouse-inc/powerhouse/commit/5860f6cc3))
- add document state copy button with toast notification ([#1880](https://github.com/powerhouse-inc/powerhouse/pull/1880))
- **codegen:** updated editor boilerplate with document state and example setName dispatch ([3e7c51cc3](https://github.com/powerhouse-inc/powerhouse/commit/3e7c51cc3))
- restructure document model to avoid circular imports ([#1874](https://github.com/powerhouse-inc/powerhouse/pull/1874))
- handle replace and duplicate documents in drag and drop ([#1876](https://github.com/powerhouse-inc/powerhouse/pull/1876))

### 🩹 Fixes

- **connect, design-system, vetra:** import design system tailwind theme separately ([97857800d](https://github.com/powerhouse-inc/powerhouse/commit/97857800d))
- **design-system:** include all font weights for Inter ([cdf04168b](https://github.com/powerhouse-inc/powerhouse/commit/cdf04168b))

### ❤️ Thank You

- acaldas @acaldas
- Benjamin Jordan (@thegoldenmule)
- Frank
- Guillermo Puente @gpuente
- Guillermo Puente Sandoval @gpuente
- Ryan Wolhuter @ryanwolhuter
- ryanwolhuter @ryanwolhuter

## 4.1.0-dev.59 (2025-09-24)

### 🚀 Features

- **monorepo:** rename tsc to tsc:build ([c1385418b](https://github.com/powerhouse-inc/powerhouse/commit/c1385418b))

### 🩹 Fixes

- **builder-tools:** declare @storybook/preview-api dependency ([705ac8da1](https://github.com/powerhouse-inc/powerhouse/commit/705ac8da1))
- lots of type fixes for modules ([8f4cf02fe](https://github.com/powerhouse-inc/powerhouse/commit/8f4cf02fe))

### ❤️ Thank You

- acaldas @acaldas
- Benjamin Jordan (@thegoldenmule)
- ryanwolhuter @ryanwolhuter

## 4.1.0-dev.58 (2025-09-18)

### 🚀 Features

- adding feature flag to switchboard for controlling reactorv2 api ([4486c8a8d](https://github.com/powerhouse-inc/powerhouse/commit/4486c8a8d))

### 🩹 Fixes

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

### 🩹 Fixes

- auto-lint fixes ([960719d58](https://github.com/powerhouse-inc/powerhouse/commit/960719d58))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)

## 4.1.0-dev.55 (2025-09-16)

### 🚀 Features

- enable supported document types for drag and drop feature ([#1860](https://github.com/powerhouse-inc/powerhouse/pull/1860))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 4.1.0-dev.54 (2025-09-16)

### 🚀 Features

- add dynamic document type icons to upload progress ([#1857](https://github.com/powerhouse-inc/powerhouse/pull/1857))
- adding reactor client to subgraph args ([d0a8011e6](https://github.com/powerhouse-inc/powerhouse/commit/d0a8011e6))
- app module drag and drop files ([#1834](https://github.com/powerhouse-inc/powerhouse/pull/1834))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)
- Guillermo Puente Sandoval @gpuente

## 4.1.0-dev.53 (2025-09-13)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.52 (2025-09-12)

### 🩹 Fixes

- **connect-e2e:** fix failing tests ([88c3bea94](https://github.com/powerhouse-inc/powerhouse/commit/88c3bea94))

### ❤️ Thank You

- acaldas @acaldas

## 4.1.0-dev.51 (2025-09-11)

### 🚀 Features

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
- ryanwolhuter @ryanwolhuter

## 5.0.0-staging.9 (2025-09-09)

### 🩹 Fixes

- **design-system:** improve drop zone validation and event handling ([75cd1e4c6](https://github.com/powerhouse-inc/powerhouse/commit/75cd1e4c6))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 5.0.0-staging.8 (2025-09-09)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 5.0.0-staging.7 (2025-09-09)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 5.0.0-staging.6 (2025-09-08)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 5.0.0-staging.5 (2025-09-08)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 5.0.0-staging.4 (2025-09-08)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 5.0.0-staging.3 (2025-09-08)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 5.0.0-staging.2 (2025-09-05)

### 🩹 Fixes

- **reactor-browser,document-drive,design-system,common,connect:** fixed get drive sharing type logic ([134d15ded](https://github.com/powerhouse-inc/powerhouse/commit/134d15ded))
- **docs:** added zip redundancy to release notes ([3acfe1027](https://github.com/powerhouse-inc/powerhouse/commit/3acfe1027))

### ❤️ Thank You

- acaldas @acaldas
- Callme-T

## 5.0.0-staging.1 (2025-09-04)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.44 (2025-09-04)

### 🚀 Features

- **switchboard:** updated readme ([9659cf035](https://github.com/powerhouse-inc/powerhouse/commit/9659cf035))

### ❤️ Thank You

- Frank

## 4.1.0-dev.43 (2025-09-02)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.42 (2025-09-02)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.41 (2025-09-02)

### 🩹 Fixes

- **document-drive:** install openssl ([89f21529e](https://github.com/powerhouse-inc/powerhouse/commit/89f21529e))
- **document-drive:** prisma build ([7884368a2](https://github.com/powerhouse-inc/powerhouse/commit/7884368a2))
- **switchboard, connect:** fetch proper tag ([79a0bc967](https://github.com/powerhouse-inc/powerhouse/commit/79a0bc967))

### ❤️ Thank You

- Frank

## 4.1.0-dev.40 (2025-09-02)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.39 (2025-09-02)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.38 (2025-08-30)

### 🚀 Features

- gql-gen spec ([5bf2c7226](https://github.com/powerhouse-inc/powerhouse/commit/5bf2c7226))
- **reactor:** we have a reactor facade ([7a61e68ab](https://github.com/powerhouse-inc/powerhouse/commit/7a61e68ab))
- **reactor:** impstubbing out initial interface and types ([b74b194f9](https://github.com/powerhouse-inc/powerhouse/commit/b74b194f9))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)

## 4.1.0-dev.37 (2025-08-29)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.36 (2025-08-28)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.35 (2025-08-27)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.34 (2025-08-26)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.33 (2025-08-21)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.32 (2025-08-21)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.31 (2025-08-20)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

- **codegen:** add drive explorer template ([9c27219dc](https://github.com/powerhouse-inc/powerhouse/commit/9c27219dc))
- **connect,reactor-browser:** remove more old electron garbage ([5cd255568](https://github.com/powerhouse-inc/powerhouse/commit/5cd255568))
- **connect:** remove broken electron code ([3f28d6a46](https://github.com/powerhouse-inc/powerhouse/commit/3f28d6a46))
- **reactor-browser,connect:** remove wasted code ([5a628b3fb](https://github.com/powerhouse-inc/powerhouse/commit/5a628b3fb))
- **reactor-browser,connect,vetra:** move state hooks into reactor browser and eliminate redundant and dead code ([30fa16f1f](https://github.com/powerhouse-inc/powerhouse/commit/30fa16f1f))
- **connect,state,renown:** add state hook for renown ([5beb1252b](https://github.com/powerhouse-inc/powerhouse/commit/5beb1252b))
- **connect:** remove unused dep ([ef492bc7a](https://github.com/powerhouse-inc/powerhouse/commit/ef492bc7a))
- **connect,state,reactor-browser:** eliminate jotai ([53b1ab759](https://github.com/powerhouse-inc/powerhouse/commit/53b1ab759))
- **state:** rename to vetra packages ([c415b7dc2](https://github.com/powerhouse-inc/powerhouse/commit/c415b7dc2))
- **state:** use ph packages atoms ([6421fbeea](https://github.com/powerhouse-inc/powerhouse/commit/6421fbeea))

### 🩹 Fixes

- today claude taught me I could mock a package to fix circular references ([dcb83174c](https://github.com/powerhouse-inc/powerhouse/commit/dcb83174c))
- **monorepo:** numerous build issues ([04349dd25](https://github.com/powerhouse-inc/powerhouse/commit/04349dd25))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)
- ryanwolhuter @ryanwolhuter

## 4.1.0-dev.23 (2025-08-19)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.22 (2025-08-15)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.21 (2025-08-15)

### 🚀 Features

- **vetra:** update manifest when new module is added ([#1766](https://github.com/powerhouse-inc/powerhouse/pull/1766))

### 🩹 Fixes

- fixed debug launch configuration now that source maps are in the proper locations ([c75d793ed](https://github.com/powerhouse-inc/powerhouse/commit/c75d793ed))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)
- Guillermo Puente Sandoval @gpuente

## 4.1.0-dev.20 (2025-08-15)

### 🩹 Fixes

- fixing all the other projects so that they build with action / operation refactor ([c185b3552](https://github.com/powerhouse-inc/powerhouse/commit/c185b3552))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)

## 4.1.0-dev.19 (2025-08-14)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.18 (2025-08-14)

### 🩹 Fixes

- overly aggressive linter fixes ([e074de3df](https://github.com/powerhouse-inc/powerhouse/commit/e074de3df))
- **document-drive:** disallow document creation with invalid names ([1abeeb108](https://github.com/powerhouse-inc/powerhouse/commit/1abeeb108))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)

## 4.1.0-dev.17 (2025-08-12)

### 🚀 Features

- refactor vetra command and remove vetra deps in connect and reactor ([#1753](https://github.com/powerhouse-inc/powerhouse/pull/1753))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 4.1.0-dev.16 (2025-08-12)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.12 (2025-08-08)

### 🩹 Fixes

- linter fixes ([56366e88d](https://github.com/powerhouse-inc/powerhouse/commit/56366e88d))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)

## 4.1.0-dev.11 (2025-08-07)

### 🚀 Features

- **switchboard,reactor-local,reactor-api:** moved vite loader to reactor-api package ([c84f0a2a3](https://github.com/powerhouse-inc/powerhouse/commit/c84f0a2a3))
- vetra package documents and app integration ([0e4053302](https://github.com/powerhouse-inc/powerhouse/commit/0e4053302))
- **vetra:** added vetra drive editor ([4ebafd143](https://github.com/powerhouse-inc/powerhouse/commit/4ebafd143))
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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.8 (2025-08-06)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.7 (2025-08-06)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.6 (2025-08-06)

### 🚀 Features

- **reactor-mcp:** load local document models and reload when they change ([0408a017c](https://github.com/powerhouse-inc/powerhouse/commit/0408a017c))
- **reactor-local,reactor-api,document-drive:** reload local document models when they change ([5d9af3951](https://github.com/powerhouse-inc/powerhouse/commit/5d9af3951))

### ❤️ Thank You

- acaldas @acaldas

## 4.1.0-dev.5 (2025-08-05)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 4.1.0-dev.4 (2025-08-02)

### 🚀 Features

- ts morph integration ([#1729](https://github.com/powerhouse-inc/powerhouse/pull/1729))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 4.1.0-dev.3 (2025-08-01)

### 🚀 Features

- **reactor-mcp:** setup of modular reactor tools ([ceab98b08](https://github.com/powerhouse-inc/powerhouse/commit/ceab98b08))

### ❤️ Thank You

- acaldas @acaldas

## 4.1.0-dev.2 (2025-07-31)

### 🚀 Features

- **reactor-mcp,document/model:** initial implementation of reactor mcp ([4eaab9ab0](https://github.com/powerhouse-inc/powerhouse/commit/4eaab9ab0))

### 🩹 Fixes

- linter issues ([e55a16456](https://github.com/powerhouse-inc/powerhouse/commit/e55a16456))

### ❤️ Thank You

- acaldas @acaldas
- Benjamin Jordan (@thegoldenmule)

## 4.1.0-dev.1 (2025-07-29)

### 🚀 Features

- added vetra command and vetra project ([#1713](https://github.com/powerhouse-inc/powerhouse/pull/1713))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 4.0.0-staging.8 (2025-07-29)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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
- updated remaining packages with new reactor api and bug fixes ([f8045faa1](https://github.com/powerhouse-inc/powerhouse/commit/f8045faa1))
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
- updated remaining packages with new reactor api and bug fixes ([f8045faa1](https://github.com/powerhouse-inc/powerhouse/commit/f8045faa1))
- support initial strand without operations ([46698d2ff](https://github.com/powerhouse-inc/powerhouse/commit/46698d2ff))
- **document-drive:** removed drive id where possible ([adcedc4f0](https://github.com/powerhouse-inc/powerhouse/commit/adcedc4f0))

### 🩹 Fixes

- **document-drive:** added deprecation warnings and release notes ([dbc86d172](https://github.com/powerhouse-inc/powerhouse/commit/dbc86d172))
- **common:** update storybook story type ([a84550281](https://github.com/powerhouse-inc/powerhouse/commit/a84550281))

### ❤️ Thank You

- acaldas @acaldas
- ryanwolhuter @ryanwolhuter

## 3.3.0-dev.18 (2025-07-24)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 3.3.0-dev.17 (2025-07-23)

### 🩹 Fixes

- update release notes ([f1b6a8e71](https://github.com/powerhouse-inc/powerhouse/commit/f1b6a8e71))
- add release notes on correct branch ([a2d60a537](https://github.com/powerhouse-inc/powerhouse/commit/a2d60a537))

### ❤️ Thank You

- Callme-T

## 3.3.0-dev.16 (2025-07-22)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 3.3.0-dev.15 (2025-07-17)

### 🩹 Fixes

- **codegen:** updated subgraph template to deal with undefined return on getDocument ([7b2862a91](https://github.com/powerhouse-inc/powerhouse/commit/7b2862a91))

### ❤️ Thank You

- acaldas

## 3.3.0-dev.14 (2025-07-17)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 3.3.0-dev.13 (2025-07-17)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 3.3.0-dev.12 (2025-07-17)

### 🩹 Fixes

- **document-drive:** use lowercase letters when hashing relational processor namespace ([87c7944d3](https://github.com/powerhouse-inc/powerhouse/commit/87c7944d3))

### ❤️ Thank You

- acaldas @acaldas

## 3.3.0-dev.11 (2025-07-16)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 3.3.0-dev.10 (2025-07-15)

### 🩹 Fixes

- **codegen:** remove sucrase dependency and update schema gen ([9d3efd2ec](https://github.com/powerhouse-inc/powerhouse/commit/9d3efd2ec))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 3.3.0-dev.9 (2025-07-10)

### 🩹 Fixes

- force release ([8185a3b37](https://github.com/powerhouse-inc/powerhouse/commit/8185a3b37))

### ❤️ Thank You

- Guillermo Puente @gpuente

## 3.3.0-dev.8 (2025-07-10)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 3.3.0-dev.7 (2025-07-10)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 3.3.0-dev.6 (2025-07-10)

### 🚀 Features

- **codegen:** support loading migration typescript file ([d3cc1957b](https://github.com/powerhouse-inc/powerhouse/commit/d3cc1957b))

### 🩹 Fixes

- **codegen,ph-cli:** make schema-file optional and updated generate help text ([adad303a8](https://github.com/powerhouse-inc/powerhouse/commit/adad303a8))

### ❤️ Thank You

- acaldas

## 3.3.0-dev.5 (2025-07-09)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 3.3.0-dev.4 (2025-07-09)

### 🚀 Features

- **codegen,ph-cli:** added generate schema command ([9a5e921fb](https://github.com/powerhouse-inc/powerhouse/commit/9a5e921fb))
- **document-drive:** initial work on BaseOperationalProcessor ([40fe0ec2f](https://github.com/powerhouse-inc/powerhouse/commit/40fe0ec2f))

### 🩹 Fixes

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 3.3.0-dev.1 (2025-07-04)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 3.3.0-dev.0 (2025-07-02)

### 🚀 Features

- **connect:** use atom store and provider from state library ([28f646636](https://github.com/powerhouse-inc/powerhouse/commit/28f646636))
- added drive analytics processor ([#1607](https://github.com/powerhouse-inc/powerhouse/pull/1607))

### 🩹 Fixes

- fix build ([c0cd6988d](https://github.com/powerhouse-inc/powerhouse/commit/c0cd6988d))
- updated processor generator and added codegen test for it ([6af3bbcf7](https://github.com/powerhouse-inc/powerhouse/commit/6af3bbcf7))
- added test to generate and compile a generated document-model ([17bbca3bb](https://github.com/powerhouse-inc/powerhouse/commit/17bbca3bb))
- updated document-engineering ver ([3522179d6](https://github.com/powerhouse-inc/powerhouse/commit/3522179d6))
- linting issues ([e7bd4117d](https://github.com/powerhouse-inc/powerhouse/commit/e7bd4117d))
- updated atoms with header changes ([2b557197a](https://github.com/powerhouse-inc/powerhouse/commit/2b557197a))

### ❤️ Thank You

- acaldas @acaldas
- Benjamin Jordan (@thegoldenmule)
- Guillermo Puente @gpuente
- Guillermo Puente Sandoval @gpuente
- ryanwolhuter @ryanwolhuter

## 3.2.0-dev.9 (2025-07-02)

### 🩹 Fixes

- updated processor generator and added codegen test for it ([6af3bbcf7](https://github.com/powerhouse-inc/powerhouse/commit/6af3bbcf7))
- added test to generate and compile a generated document-model ([17bbca3bb](https://github.com/powerhouse-inc/powerhouse/commit/17bbca3bb))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)

## 3.2.0-dev.8 (2025-07-01)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 3.2.0-dev.7 (2025-06-28)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 3.2.0-dev.6 (2025-06-27)

### 🚀 Features

- **connect:** use atom store and provider from state library ([28f646636](https://github.com/powerhouse-inc/powerhouse/commit/28f646636))
- added drive analytics processor ([#1607](https://github.com/powerhouse-inc/powerhouse/pull/1607))

### 🩹 Fixes

- updated document-engineering ver ([3522179d6](https://github.com/powerhouse-inc/powerhouse/commit/3522179d6))
- linting issues ([e7bd4117d](https://github.com/powerhouse-inc/powerhouse/commit/e7bd4117d))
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

- **connect,codegen,common,reactor-browser:** fix analytics query subscription ([6e9729739](https://github.com/powerhouse-inc/powerhouse/commit/6e9729739))
- **common,design-system,reactor-browser:** fix drag and drop on generic drive explorer ([9b5113e74](https://github.com/powerhouse-inc/powerhouse/commit/9b5113e74))

### ❤️ Thank You

- acaldas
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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 2.5.0-dev.40 (2025-06-18)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 2.5.0-dev.39 (2025-06-18)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 2.5.0-dev.38 (2025-06-18)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 2.5.0-dev.37 (2025-06-18)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 2.5.0-dev.36 (2025-06-18)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 2.5.0-dev.35 (2025-06-18)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 2.5.0-dev.34 (2025-06-18)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 2.5.0-dev.33 (2025-06-18)

### 🩹 Fixes

- deploy not on push to main ([63eef7020](https://github.com/powerhouse-inc/powerhouse/commit/63eef7020))
- deploy powerhouse to available environments ([a45859a22](https://github.com/powerhouse-inc/powerhouse/commit/a45859a22))

### ❤️ Thank You

- Frank

## 2.5.0-dev.32 (2025-06-18)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 2.5.0-dev.31 (2025-06-18)

### 🚀 Features

- **reactor:** initial event-bus implementation with tests and benchmarks ([ef5b3c42e](https://github.com/powerhouse-inc/powerhouse/commit/ef5b3c42e))

### 🩹 Fixes

- **connect, design-system:** each list entry should have key field ([bf218c74c](https://github.com/powerhouse-inc/powerhouse/commit/bf218c74c))

### ❤️ Thank You

- Benjamin Jordan (@thegoldenmule)
- Frank

## 2.5.0-dev.30 (2025-06-17)

### 🩹 Fixes

- **connect:** set proper tag on docker build ([598c1b3fb](https://github.com/powerhouse-inc/powerhouse/commit/598c1b3fb))

### ❤️ Thank You

- Frank

## 2.5.0-dev.29 (2025-06-17)

### 🚀 Features

- removed scalars components ([#1574](https://github.com/powerhouse-inc/powerhouse/pull/1574))

### ❤️ Thank You

- Guillermo Puente Sandoval @gpuente

## 2.5.0-dev.28 (2025-06-16)

### 🚀 Features

- add app skeleton to html at build time ([1882bb820](https://github.com/powerhouse-inc/powerhouse/commit/1882bb820))

### ❤️ Thank You

- acaldas @acaldas

## 2.5.0-dev.27 (2025-06-16)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 2.5.0-dev.26 (2025-06-16)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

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

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 2.5.0-dev.22 (2025-06-13)

### 🩹 Fixes

- **ci:** set proper tags for docker images ([3cab91969](https://github.com/powerhouse-inc/powerhouse/commit/3cab91969))
- **ci:** connect deployment ([8ac8e423b](https://github.com/powerhouse-inc/powerhouse/commit/8ac8e423b))

### ❤️ Thank You

- Frank

## 2.5.0-dev.21 (2025-06-12)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 2.5.0-dev.20 (2025-06-12)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 2.5.0-dev.19 (2025-06-12)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 2.5.0-dev.18 (2025-06-12)

### 🚀 Features

- added docker publish workflow ([adf65ef8a](https://github.com/powerhouse-inc/powerhouse/commit/adf65ef8a))

### ❤️ Thank You

- Frank

## 2.5.0-dev.17 (2025-06-12)

### 🚀 Features

- show app skeleton while loading and accessibility fixes ([4f96e2472](https://github.com/powerhouse-inc/powerhouse/commit/4f96e2472))

### 🔥 Performance

- **connect:** added compressed avif for background image ([1c31889dd](https://github.com/powerhouse-inc/powerhouse/commit/1c31889dd))

### ❤️ Thank You

- acaldas @acaldas

## 2.5.0-dev.16 (2025-06-11)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 2.5.0-dev.15 (2025-06-11)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 2.5.0-dev.14 (2025-06-10)

### 🚀 Features

- improved analytics frontend integration ([269aed50c](https://github.com/powerhouse-inc/powerhouse/commit/269aed50c))

### ❤️ Thank You

- acaldas @acaldas

## 2.5.0-dev.13 (2025-06-10)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 2.5.0-dev.12 (2025-06-10)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 2.5.0-dev.11 (2025-06-07)

### 🚀 Features

- **connect:** updated diff-analyzer processor ([ce5d1219f](https://github.com/powerhouse-inc/powerhouse/commit/ce5d1219f))

### ❤️ Thank You

- acaldas @acaldas

## 2.5.0-dev.10 (2025-06-06)

### 🚀 Features

- run analytics db on web worker ([ecf79575f](https://github.com/powerhouse-inc/powerhouse/commit/ecf79575f))

### ❤️ Thank You

- acaldas @acaldas

## 2.5.0-dev.9 (2025-06-05)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 2.5.0-dev.8 (2025-06-05)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 2.5.0-dev.7 (2025-06-05)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 2.5.0-dev.6 (2025-06-05)

### 🩹 Fixes

- set node 22 in release branch workflow ([b33681938](https://github.com/powerhouse-inc/powerhouse/commit/b33681938))

### ❤️ Thank You

- Frank

## 2.5.0-dev.5 (2025-06-05)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 2.5.0-dev.4 (2025-06-05)

### 🩹 Fixes

- **builder-tools:** move esbuild dev dep to deps ([baa22be6f](https://github.com/powerhouse-inc/powerhouse/commit/baa22be6f))

### ❤️ Thank You

- ryanwolhuter @ryanwolhuter

## 2.5.0-dev.3 (2025-06-05)

### 🚀 Features

- **builder-tools:** add node polyfills esbuild plugin for connect build ([43dd16b4d](https://github.com/powerhouse-inc/powerhouse/commit/43dd16b4d))

### ❤️ Thank You

- ryanwolhuter @ryanwolhuter

## 2.5.0-dev.2 (2025-06-05)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 2.5.0-dev.1 (2025-06-05)

This was a version bump only for @powerhousedao/design-system to align it with other projects, there were no code changes.

## 2.5.0-dev.0 (2025-06-04)

### 🚀 Features

- **academy:** centralize husky & auto-update cli docs ([8c92e0bb1](https://github.com/powerhouse-inc/powerhouse/commit/8c92e0bb1))
- **ph-cli:** added setup-service command ([dfa082aa6](https://github.com/powerhouse-inc/powerhouse/commit/dfa082aa6))
- **scripts:** updated setup scripts ([9f7fa7644](https://github.com/powerhouse-inc/powerhouse/commit/9f7fa7644))
- enforce conventional commits ([faa49da40](https://github.com/powerhouse-inc/powerhouse/commit/faa49da40))
- **connect:** remove modal and debug handlers from hook ([9c6d26ef9](https://github.com/powerhouse-inc/powerhouse/commit/9c6d26ef9))
- removed scalars package ([d6f7059a7](https://github.com/powerhouse-inc/powerhouse/commit/d6f7059a7))
- enabled switchboard command ([5a9c467bf](https://github.com/powerhouse-inc/powerhouse/commit/5a9c467bf))
- removed scalars dependencies ([596aedbd5](https://github.com/powerhouse-inc/powerhouse/commit/596aedbd5))
- **builder-tools:** handle recursive objects in initial state generator ([c9eedcc43](https://github.com/powerhouse-inc/powerhouse/commit/c9eedcc43))
- **monorepo:** bump graphql lib ([ba9d5d338](https://github.com/powerhouse-inc/powerhouse/commit/ba9d5d338))
- **monorepo:** handle updating monorepo build deps ([db2ac2316](https://github.com/powerhouse-inc/powerhouse/commit/db2ac2316))
- **monorepo:** regenerate lockfile ([a6c390b4e](https://github.com/powerhouse-inc/powerhouse/commit/a6c390b4e))
- **builder-tools:** fix wrong value used for field id ([a6c6142e0](https://github.com/powerhouse-inc/powerhouse/commit/a6c6142e0))
- **reactor-api,reactor-local:** updated analytics dependencies ([cbeace573](https://github.com/powerhouse-inc/powerhouse/commit/cbeace573))
- **design-system:** remove new folder default dropdown option ([6b61d5efa](https://github.com/powerhouse-inc/powerhouse/commit/6b61d5efa))

### 🩹 Fixes

- **academy:** lockfile issue second time' ([6208fe614](https://github.com/powerhouse-inc/powerhouse/commit/6208fe614))
- **academy:** fix frozen lockfile issue' ([80f18ec73](https://github.com/powerhouse-inc/powerhouse/commit/80f18ec73))
- **pre-commit:** use bash syntax and shebang ([da00ff581](https://github.com/powerhouse-inc/powerhouse/commit/da00ff581))
- added missing dep to academy ([4ec6c8278](https://github.com/powerhouse-inc/powerhouse/commit/4ec6c8278))
- **academy:** clean up husky script ([e18e26cd8](https://github.com/powerhouse-inc/powerhouse/commit/e18e26cd8))
- **switchboard:** docker build ([7052e39e1](https://github.com/powerhouse-inc/powerhouse/commit/7052e39e1))
- docker build with PH_PACKAGES ([856ac1187](https://github.com/powerhouse-inc/powerhouse/commit/856ac1187))
- **auth:** some error handling ([1b3d6a38d](https://github.com/powerhouse-inc/powerhouse/commit/1b3d6a38d))
- **builder-tools,design-system:** removed ts references to scalars ([48af32702](https://github.com/powerhouse-inc/powerhouse/commit/48af32702))
- **document-drive:** fix type issue on browser storage ([240a78b41](https://github.com/powerhouse-inc/powerhouse/commit/240a78b41))
- **ph-cli:** ph add does not remove installed packages ([aedfbf56e](https://github.com/powerhouse-inc/powerhouse/commit/aedfbf56e))
- remove .env and add to .gitignore ([0d2d48684](https://github.com/powerhouse-inc/powerhouse/commit/0d2d48684))
- **switchboard,reactor-local:** latest version of sky atlas was not being installed ([72bf72fd4](https://github.com/powerhouse-inc/powerhouse/commit/72bf72fd4))

### ❤️ Thank You

- acaldas @acaldas
- Benjamin Jordan
- Callme-T
- Frank
- Guillermo Puente @gpuente
- ryanwolhuter @ryanwolhuter

## 1.13.1 (2024-12-09)

### 🩹 Fixes

- **config:** added build ([aaeb785f](https://github.com/powerhouse-inc/powerhouse/commit/aaeb785f))

### 🧱 Updated Dependencies

- Updated @powerhousedao/config to 1.1.1

### ❤️ Thank You

- Guillermo Puente @gpuente

## 1.11.1 (2024-12-09)

### 🚀 Features

- **monorepo:** simplify check action ([a22745f4](https://github.com/powerhouse-inc/powerhouse/commit/a22745f4))
- **monorepo:** simplify parallel task execution ([0ed8df13](https://github.com/powerhouse-inc/powerhouse/commit/0ed8df13))
- **monorepo:** handle merge conflicts ([bfa6f0a0](https://github.com/powerhouse-inc/powerhouse/commit/bfa6f0a0))
- **monorepo:** handle project references ([3b6c046f](https://github.com/powerhouse-inc/powerhouse/commit/3b6c046f))
- **document-model-libs:** move tailwind config to workspace root ([74b9869a](https://github.com/powerhouse-inc/powerhouse/commit/74b9869a))
- **document-model-libs:** remove wrong peer deps ([5fd7ef67](https://github.com/powerhouse-inc/powerhouse/commit/5fd7ef67))
- use unified deps ([38c759a9](https://github.com/powerhouse-inc/powerhouse/commit/38c759a9))
- **monorepo:** fix export declarations ([58908779](https://github.com/powerhouse-inc/powerhouse/commit/58908779))

### 🩹 Fixes

- **design-system:** add missing comma ([48a9f8c2](https://github.com/powerhouse-inc/powerhouse/commit/48a9f8c2))

### 🧱 Updated Dependencies

- Updated @powerhousedao/config to 1.1.0

### ❤️ Thank You

- ryanwolhuter @ryanwolhuter

## 1.0.0-alpha.183 (2024-10-09)

### 🚀 Features

- **monorepo:** bump versions ([3c030b94](https://github.com/powerhouse-inc/powerhouse/commit/3c030b94))
- **monorepo:** use latest version of pnpm ([5b60c6b5](https://github.com/powerhouse-inc/powerhouse/commit/5b60c6b5))
- **monorepo:** regenerate lockfile ([b4a469e5](https://github.com/powerhouse-inc/powerhouse/commit/b4a469e5))
- **monorepo:** regenerate lockfile ([0e277cec](https://github.com/powerhouse-inc/powerhouse/commit/0e277cec))
- **design-system:** update test snapshots ([cdfcb10d](https://github.com/powerhouse-inc/powerhouse/commit/cdfcb10d))
- **monorepo:** apply auto fix to updated files ([f8357f46](https://github.com/powerhouse-inc/powerhouse/commit/f8357f46))
- **monorepo:** apply lint fixes ([9803ac77](https://github.com/powerhouse-inc/powerhouse/commit/9803ac77))
- **monorepo:** update github workflows ([daec0ac6](https://github.com/powerhouse-inc/powerhouse/commit/daec0ac6))
- **monorepo:** migrate to unified configs ([693ce1a3](https://github.com/powerhouse-inc/powerhouse/commit/693ce1a3))
- **design-system:** rwa editor props and modals logic ([f0ab9f0f](https://github.com/powerhouse-inc/powerhouse/commit/f0ab9f0f))
- improved create script ([88b225f2](https://github.com/powerhouse-inc/powerhouse/commit/88b225f2))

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

- acaldas @acaldas
- Guillermo Puente @gpuente
- ryanwolhuter @ryanwolhuter

## 1.0.0-alpha.182 (2024-10-04)

### 🚀 Features

- **design-system:** remove document-drive dependency ([de1831c9](https://github.com/powerhouse-inc/powerhouse/commit/de1831c9))

### ❤️ Thank You

- Guillermo Puente @gpuente

# [1.0.0-alpha.181](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.180...v1.0.0-alpha.181) (2024-09-23)

### Bug Fixes

- updated dependencies check to check Connect dev dependencies ([4a53be0](https://github.com/powerhouse-inc/design-system/commit/4a53be0597b309eec07e2246acd56a06a2e308f0))

# [1.0.0-alpha.180](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.179...v1.0.0-alpha.180) (2024-09-23)

### Features

- migrate eslint config ([#378](https://github.com/powerhouse-inc/design-system/issues/378)) ([768e34d](https://github.com/powerhouse-inc/design-system/commit/768e34d9a3db51a7f181d9ef20f46b8a8f998b3a))

# [1.0.0-alpha.179](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.178...v1.0.0-alpha.179) (2024-09-23)

### Bug Fixes

- [#376](https://github.com/powerhouse-inc/design-system/issues/376) skipped operations on revision history ([900bc43](https://github.com/powerhouse-inc/design-system/commit/900bc434a1ade2dbc3cbd648a35c64d023d0eabe))

# [1.0.0-alpha.178](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.177...v1.0.0-alpha.178) (2024-09-19)

### Bug Fixes

- fixed read required button not being enabled when scroll ends ([deed9f4](https://github.com/powerhouse-inc/design-system/commit/deed9f41bf9e84c43af3fbea724be5a4a94b94e9))

# [1.0.0-alpha.177](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.176...v1.0.0-alpha.177) (2024-09-18)

### Features

- added pagination at the bottom and spacing fixes ([72d23e9](https://github.com/powerhouse-inc/design-system/commit/72d23e956df9e0cd5244dd09d6edffb430e5fbe3))

# [1.0.0-alpha.176](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.175...v1.0.0-alpha.176) (2024-09-17)

### Bug Fixes

- prevent revisions history scroll cutoff ([6ac1efd](https://github.com/powerhouse-inc/design-system/commit/6ac1efdcd59922c7cecc6e9ea473fc2fcc0b9244))

# [1.0.0-alpha.175](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.174...v1.0.0-alpha.175) (2024-09-16)

### Bug Fixes

- styles UTC label for RWA date input + pagination buttons ([df81efd](https://github.com/powerhouse-inc/design-system/commit/df81efd95de3481f31cd1258b36164a5e7cc160f))

# [1.0.0-alpha.174](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.173...v1.0.0-alpha.174) (2024-09-13)

### Features

- added CookieBanner component ([b309bb0](https://github.com/powerhouse-inc/design-system/commit/b309bb0a47fd19ab0005d1947084ccc2c87d5dd0))

# [1.0.0-alpha.173](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.172...v1.0.0-alpha.173) (2024-09-13)

### Bug Fixes

- modal overlay ([7a11cb3](https://github.com/powerhouse-inc/design-system/commit/7a11cb31f031ef4e36194f98516aad49047ecce1))

# [1.0.0-alpha.172](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.171...v1.0.0-alpha.172) (2024-09-13)

### Features

- added required read modal ([6931140](https://github.com/powerhouse-inc/design-system/commit/693114014015371bdb40d2e445564b2a43170ad1))

# [1.0.0-alpha.171](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.170...v1.0.0-alpha.171) (2024-09-12)

### Bug Fixes

- ph logo icon ([c8a03f1](https://github.com/powerhouse-inc/design-system/commit/c8a03f173d56705927e9d8085bcce2a2e2615600))

# [1.0.0-alpha.170](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.169...v1.0.0-alpha.170) (2024-09-12)

### Features

- added Footer component ([38a1ffd](https://github.com/powerhouse-inc/design-system/commit/38a1ffdf4b012bf3c921c744b6f6f7d1fba2e405))

# [1.0.0-alpha.169](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.168...v1.0.0-alpha.169) (2024-09-12)

### Features

- added Pagination component ([b0b45af](https://github.com/powerhouse-inc/design-system/commit/b0b45af2d29b3af76c257e218b0352735185e580))
- added usePagination hook ([99bb553](https://github.com/powerhouse-inc/design-system/commit/99bb553ed7c3ec60d480b6f5d3397670a1503e1c))

# [1.0.0-alpha.168](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.167...v1.0.0-alpha.168) (2024-09-12)

### Features

- add grid positioning to inner div ([1788267](https://github.com/powerhouse-inc/design-system/commit/1788267d595ada348377e7fd7b408d4163a8d32f))

# [1.0.0-alpha.167](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.166...v1.0.0-alpha.167) (2024-09-12)

### Bug Fixes

- don't show selected file on fileItem path ([3bdb9eb](https://github.com/powerhouse-inc/design-system/commit/3bdb9eb2d3bb752bb50bcfcd6f79007fde895537))

### Features

- added support for setting message on default editor loader ([497a697](https://github.com/powerhouse-inc/design-system/commit/497a697615202a5e5346a42133ee4e18318203e1))

# [1.0.0-alpha.166](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.165...v1.0.0-alpha.166) (2024-09-10)

### Features

- display dates in tables in UTC + UTC label for date inputs ([dab0731](https://github.com/powerhouse-inc/design-system/commit/dab0731b5a7dc61379f2b8d23535d4e399fabf03))

# [1.0.0-alpha.165](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.164...v1.0.0-alpha.165) (2024-09-10)

### Features

- added displayTime prop to columns config ([5de00fd](https://github.com/powerhouse-inc/design-system/commit/5de00fdd242428913e5491fee0b065c17b44d961))
- change maturity input to date only ([247adf5](https://github.com/powerhouse-inc/design-system/commit/247adf53361f0aa1369e96e8b1a9f909b7f2904e))

# [1.0.0-alpha.164](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.163...v1.0.0-alpha.164) (2024-09-05)

### Features

- removed notional total ([a91de25](https://github.com/powerhouse-inc/design-system/commit/a91de2506e17815e88ce52688bf04c29f119ba43))

# [1.0.0-alpha.163](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.162...v1.0.0-alpha.163) (2024-09-04)

### Features

- enabled INITIAL_SYNC status ([c963d17](https://github.com/powerhouse-inc/design-system/commit/c963d179d92dfa093ab3ba7a05b7f75a060d8c7f))

# [1.0.0-alpha.162](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.161...v1.0.0-alpha.162) (2024-08-13)

### Features

- added LoadingScreen Component ([440bb5d](https://github.com/powerhouse-inc/design-system/commit/440bb5df4b018dab7f998ddcf03ece718289e4df))

# [1.0.0-alpha.161](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.160...v1.0.0-alpha.161) (2024-08-13)

### Features

- update loader animation ([#344](https://github.com/powerhouse-inc/design-system/issues/344)) ([97293d3](https://github.com/powerhouse-inc/design-system/commit/97293d30ed22b4b8a1ad4f8ead220f14cf891cae))

# [1.0.0-alpha.160](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.159...v1.0.0-alpha.160) (2024-08-08)

### Bug Fixes

- prevent onclick event propagation when selecting an item option ([3fda8fe](https://github.com/powerhouse-inc/design-system/commit/3fda8fef5352da93a933bd88739ef13dbea0331d))

# [1.0.0-alpha.159](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.158...v1.0.0-alpha.159) (2024-08-05)

### Features

- fix add tooltip provider ([964041b](https://github.com/powerhouse-inc/design-system/commit/964041b1f905ce77d315e98911d8e8c15c5422e6))

# [1.0.0-alpha.158](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.157...v1.0.0-alpha.158) (2024-08-05)

### Features

- move current value column ([cc034cd](https://github.com/powerhouse-inc/design-system/commit/cc034cdda664bf9e74e597f210fb63dca827c4ef))

# [1.0.0-alpha.157](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.156...v1.0.0-alpha.157) (2024-08-02)

### Features

- add current value to assets table ([#339](https://github.com/powerhouse-inc/design-system/issues/339)) ([6bd7109](https://github.com/powerhouse-inc/design-system/commit/6bd7109a85a6538b320f82e22fe7a490103c2b91))

# [1.0.0-alpha.156](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.155...v1.0.0-alpha.156) (2024-08-01)

### Features

- fix loader in wrong dir ([0577590](https://github.com/powerhouse-inc/design-system/commit/0577590a839a6210df918c7cfed28780c630c221))

# [1.0.0-alpha.155](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.154...v1.0.0-alpha.155) (2024-08-01)

### Features

- add connect loader component ([#338](https://github.com/powerhouse-inc/design-system/issues/338)) ([540742b](https://github.com/powerhouse-inc/design-system/commit/540742b74e72f0f1b6b69d517fecdfcad86edb20))

# [1.0.0-alpha.154](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.153...v1.0.0-alpha.154) (2024-07-31)

### Features

- switch to inline svgs ([#337](https://github.com/powerhouse-inc/design-system/issues/337)) ([d55463a](https://github.com/powerhouse-inc/design-system/commit/d55463acfbb47919aa747f99536b1d4c4840e12f))

# [1.0.0-alpha.153](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.152...v1.0.0-alpha.153) (2024-07-30)

### Features

- remove react aria ([#336](https://github.com/powerhouse-inc/design-system/issues/336)) ([047a498](https://github.com/powerhouse-inc/design-system/commit/047a498f3e4b40bfa3d19c18d49d3a14db44d932))

# [1.0.0-alpha.152](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.151...v1.0.0-alpha.152) (2024-07-30)

### Features

- change weird lint rule to warn ([67f711d](https://github.com/powerhouse-inc/design-system/commit/67f711d90cd33737b813714d9552aa5816837b25))

# [1.0.0-alpha.151](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.150...v1.0.0-alpha.151) (2024-07-30)

### Features

- fix wrong document type names ([2dcdde7](https://github.com/powerhouse-inc/design-system/commit/2dcdde71cf5a7afe486d6d87b223ebbb0f5f31b6))

# [1.0.0-alpha.150](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.149...v1.0.0-alpha.150) (2024-07-25)

### Features

- add ml auto to folder item ([c84035e](https://github.com/powerhouse-inc/design-system/commit/c84035e5a84925a883e1e663f0154b80c3f693e4))

# [1.0.0-alpha.149](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.148...v1.0.0-alpha.149) (2024-07-25)

### Features

- simplify tree view ([#332](https://github.com/powerhouse-inc/design-system/issues/332)) ([486c7e2](https://github.com/powerhouse-inc/design-system/commit/486c7e26c51bd97c57384b8d6ae16c7185c90e98))

# [1.0.0-alpha.148](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.147...v1.0.0-alpha.148) (2024-07-23)

### Features

- use radix tooltip instead of react tooltip ([#329](https://github.com/powerhouse-inc/design-system/issues/329)) ([873b30a](https://github.com/powerhouse-inc/design-system/commit/873b30ad66700868bc8189f5a7d62257c5ea74f5))

# [1.0.0-alpha.147](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.146...v1.0.0-alpha.147) (2024-07-03)

### Features

- revision history optimization ([#327](https://github.com/powerhouse-inc/design-system/issues/327)) ([4f6ab9a](https://github.com/powerhouse-inc/design-system/commit/4f6ab9a6617ab3004eb0d5cf5c1fba71285d0f01))

# [1.0.0-alpha.146](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.145...v1.0.0-alpha.146) (2024-07-03)

### Features

- make timeline width flexible ([#326](https://github.com/powerhouse-inc/design-system/issues/326)) ([c415b65](https://github.com/powerhouse-inc/design-system/commit/c415b6535ca908321701c8b96d693fd53b035fd9))

# [1.0.0-alpha.145](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.144...v1.0.0-alpha.145) (2024-07-02)

### Features

- remove placeholder space ([#324](https://github.com/powerhouse-inc/design-system/issues/324)) ([6ab7493](https://github.com/powerhouse-inc/design-system/commit/6ab74936b72df04ab78a2811afcbe0efa8dfbbbe))

# [1.0.0-alpha.144](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.143...v1.0.0-alpha.144) (2024-07-02)

### Features

- add infinite scroll for revision history ([#323](https://github.com/powerhouse-inc/design-system/issues/323)) ([cf932bb](https://github.com/powerhouse-inc/design-system/commit/cf932bbddf077f93b9d6ddddcc6b8f81f8c1c63b))

# [1.0.0-alpha.143](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.142...v1.0.0-alpha.143) (2024-07-02)

### Features

- use wagmi for ens avatars ([#320](https://github.com/powerhouse-inc/design-system/issues/320)) ([5105d6f](https://github.com/powerhouse-inc/design-system/commit/5105d6fc8473fa25a57dcdc1bbc0b6146aae9e31))

# [1.0.0-alpha.142](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.141...v1.0.0-alpha.142) (2024-07-01)

### Features

- add rwa report file icon ([#321](https://github.com/powerhouse-inc/design-system/issues/321)) ([5a243b4](https://github.com/powerhouse-inc/design-system/commit/5a243b47d1b539925a0e8114f4d3e1fd6ec132f0))

# [1.0.0-alpha.141](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.140...v1.0.0-alpha.141) (2024-07-01)

### Features

- temp disable ens avatar in revision history ([3e18289](https://github.com/powerhouse-inc/design-system/commit/3e18289f6ac7dca939a7214ec94e81fa2acd9087))

# [1.0.0-alpha.140](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.139...v1.0.0-alpha.140) (2024-06-27)

### Features

- fix drag and drop accidental rename ([#318](https://github.com/powerhouse-inc/design-system/issues/318)) ([0e8c8e0](https://github.com/powerhouse-inc/design-system/commit/0e8c8e0ff4261956855f14cf93dad9f2f439adc2))

# [1.0.0-alpha.139](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.138...v1.0.0-alpha.139) (2024-06-27)

### Features

- fix name prop ([edd4152](https://github.com/powerhouse-inc/design-system/commit/edd4152cb287d2ed3f0d58e52fa274bb9b792431))

# [1.0.0-alpha.138](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.137...v1.0.0-alpha.138) (2024-06-27)

### Features

- qa updates 8 ([#317](https://github.com/powerhouse-inc/design-system/issues/317)) ([c2ba473](https://github.com/powerhouse-inc/design-system/commit/c2ba473566e5fe753898cc47ae9974f333534549))

# [1.0.0-alpha.137](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.136...v1.0.0-alpha.137) (2024-06-26)

### Features

- update type ([073805e](https://github.com/powerhouse-inc/design-system/commit/073805e323d755b8183681076fb53f5ef87ba3db))

# [1.0.0-alpha.136](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.135...v1.0.0-alpha.136) (2024-06-26)

### Features

- update type ([78b405e](https://github.com/powerhouse-inc/design-system/commit/78b405e1dcc0d1283ebebaad9bd8f0fa60253a8a))

# [1.0.0-alpha.135](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.134...v1.0.0-alpha.135) (2024-06-26)

### Features

- fix type ([b17f499](https://github.com/powerhouse-inc/design-system/commit/b17f4992d3afdea76385b4a11f0338eb95ba1265))

# [1.0.0-alpha.134](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.133...v1.0.0-alpha.134) (2024-06-26)

### Features

- revision history updates ([#316](https://github.com/powerhouse-inc/design-system/issues/316)) ([0e7ea5f](https://github.com/powerhouse-inc/design-system/commit/0e7ea5f20217a3c76ac62453e60882bd482c9af8))

# [1.0.0-alpha.133](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.132...v1.0.0-alpha.133) (2024-06-26)

### Features

- update signature object sahpe ([#315](https://github.com/powerhouse-inc/design-system/issues/315)) ([18b387d](https://github.com/powerhouse-inc/design-system/commit/18b387d379d311f9215ee190d0f69be1db81bea5))

# [1.0.0-alpha.132](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.131...v1.0.0-alpha.132) (2024-06-26)

### Features

- add show revision history button ([#314](https://github.com/powerhouse-inc/design-system/issues/314)) ([107a937](https://github.com/powerhouse-inc/design-system/commit/107a937957ec4021058a6466914a94c65e9e96d5))

# [1.0.0-alpha.131](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.130...v1.0.0-alpha.131) (2024-06-26)

### Features

- fix context shape ([dbf486f](https://github.com/powerhouse-inc/design-system/commit/dbf486fdd5a7ad561fedba328f29995e598a788e))

# [1.0.0-alpha.130](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.129...v1.0.0-alpha.130) (2024-06-26)

### Features

- add revision history export ([a7c6fb7](https://github.com/powerhouse-inc/design-system/commit/a7c6fb76cc3833a480988095e23586904c5efc3f))

# [1.0.0-alpha.129](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.128...v1.0.0-alpha.129) (2024-06-26)

### Features

- add revision history component ([#313](https://github.com/powerhouse-inc/design-system/issues/313)) ([20e8a2d](https://github.com/powerhouse-inc/design-system/commit/20e8a2dad16e558bbaec2eae1e381d8df6929b1d))

# [1.0.0-alpha.128](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.127...v1.0.0-alpha.128) (2024-06-25)

### Features

- add revision timeline component ([#312](https://github.com/powerhouse-inc/design-system/issues/312)) ([1e917e1](https://github.com/powerhouse-inc/design-system/commit/1e917e15904b59866bbcde82dcf69decc8fe899a))

# [1.0.0-alpha.127](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.126...v1.0.0-alpha.127) (2024-06-25)

### Features

- add skip component ([#311](https://github.com/powerhouse-inc/design-system/issues/311)) ([459efd7](https://github.com/powerhouse-inc/design-system/commit/459efd7e2458641dcdaed5e90212ab3baccb0383))

# [1.0.0-alpha.126](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.125...v1.0.0-alpha.126) (2024-06-25)

### Features

- add signature UI row component ([#310](https://github.com/powerhouse-inc/design-system/issues/310)) ([7a97647](https://github.com/powerhouse-inc/design-system/commit/7a97647376bbd569adfb0b8b697d97da155249d1))

# [1.0.0-alpha.125](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.124...v1.0.0-alpha.125) (2024-06-21)

### Features

- qa updates 7 ([#308](https://github.com/powerhouse-inc/design-system/issues/308)) ([8664c31](https://github.com/powerhouse-inc/design-system/commit/8664c316cf83a46db087f056425ca12e4a43686c))

# [1.0.0-alpha.124](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.123...v1.0.0-alpha.124) (2024-06-19)

### Features

- qa updates 6 ([#307](https://github.com/powerhouse-inc/design-system/issues/307)) ([54504fe](https://github.com/powerhouse-inc/design-system/commit/54504fefc37e077c2c4a8c9301e812bd8cc2234a))

# [1.0.0-alpha.123](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.122...v1.0.0-alpha.123) (2024-06-19)

### Features

- improve table height algorithm ([#306](https://github.com/powerhouse-inc/design-system/issues/306)) ([f25561e](https://github.com/powerhouse-inc/design-system/commit/f25561eba4dbc5cfbc6d59daa987a77d29a86ed8))

# [1.0.0-alpha.122](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.121...v1.0.0-alpha.122) (2024-06-18)

### Features

- qa updates 5 ([#305](https://github.com/powerhouse-inc/design-system/issues/305)) ([1917ed7](https://github.com/powerhouse-inc/design-system/commit/1917ed7fec0792e459928e08084cbb13b3d449f6))

# [1.0.0-alpha.121](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.120...v1.0.0-alpha.121) (2024-06-13)

### Features

- add type field and service provider input ([#304](https://github.com/powerhouse-inc/design-system/issues/304)) ([2281ddc](https://github.com/powerhouse-inc/design-system/commit/2281ddc0aab0601124672dfc3b10f809a283ab19))

# [1.0.0-alpha.120](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.119...v1.0.0-alpha.120) (2024-06-13)

### Features

- add income transaction types ([#303](https://github.com/powerhouse-inc/design-system/issues/303)) ([028c18f](https://github.com/powerhouse-inc/design-system/commit/028c18f026034459701fa4f98a28232cc9f9b972))

# [1.0.0-alpha.119](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.118...v1.0.0-alpha.119) (2024-06-11)

### Features

- use checkmark icon for success sync status in folders and files ([284977c](https://github.com/powerhouse-inc/design-system/commit/284977c22436da9e032ca08a006ca8d89baf58d3))

# [1.0.0-alpha.118](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.117...v1.0.0-alpha.118) (2024-06-10)

### Features

- enabled sync icon for files and folders ([2522389](https://github.com/powerhouse-inc/design-system/commit/2522389d3aad215c64688e524f316ec84b66aef6))
- fix sync icons styles ([aacb209](https://github.com/powerhouse-inc/design-system/commit/aacb2097d6bf0068c0ea6ea9b182a2ea6bad9fb5))

# [1.0.0-alpha.117](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.116...v1.0.0-alpha.117) (2024-06-03)

### Bug Fixes

- fix bundle error ([8169876](https://github.com/powerhouse-inc/design-system/commit/81698766eef9f6145a649aa8de5d114cff3482c0))

# [1.0.0-alpha.116](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.115...v1.0.0-alpha.116) (2024-05-30)

### Features

- fix debounce value from public drive form input ([d2c36e8](https://github.com/powerhouse-inc/design-system/commit/d2c36e8d0bf62dc1fbc20362cb8467dec461345b))

# [1.0.0-alpha.115](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.114...v1.0.0-alpha.115) (2024-05-28)

### Features

- add ids to form inputs ([6f66adb](https://github.com/powerhouse-inc/design-system/commit/6f66adb16cb1f5b305e6c47723458c7a8e81ba7c))

# [1.0.0-alpha.114](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.113...v1.0.0-alpha.114) (2024-05-28)

### Features

- fix focus highjacking ([#292](https://github.com/powerhouse-inc/design-system/issues/292)) ([d7806ff](https://github.com/powerhouse-inc/design-system/commit/d7806ff81a8de2935bb9b9d8e87ed0f6fb845680))

# [1.0.0-alpha.113](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.112...v1.0.0-alpha.113) (2024-05-20)

### Features

- allow creation of items from forms ([#291](https://github.com/powerhouse-inc/design-system/issues/291)) ([97f4491](https://github.com/powerhouse-inc/design-system/commit/97f44910f7c1be662d8b27e9f0e3d8bae5a5cf39))

# [1.0.0-alpha.112](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.111...v1.0.0-alpha.112) (2024-05-16)

### Features

- use combobox in rwa select ([#290](https://github.com/powerhouse-inc/design-system/issues/290)) ([dbdce99](https://github.com/powerhouse-inc/design-system/commit/dbdce992756f0ab3fc4e2c7e5a8d0d68c1c9ddeb))

# [1.0.0-alpha.111](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.110...v1.0.0-alpha.111) (2024-05-14)

### Features

- fix button styles ([af13939](https://github.com/powerhouse-inc/design-system/commit/af139397c154977d68ca73536317690426469b53))

# [1.0.0-alpha.110](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.109...v1.0.0-alpha.110) (2024-05-14)

### Features

- qa updates 4 ([#289](https://github.com/powerhouse-inc/design-system/issues/289)) ([1c5132e](https://github.com/powerhouse-inc/design-system/commit/1c5132ee074188da80c5f6db97d7da66354a71cf))

# [1.0.0-alpha.109](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.108...v1.0.0-alpha.109) (2024-05-13)

### Features

- handle principal lender ([#288](https://github.com/powerhouse-inc/design-system/issues/288)) ([a1f1630](https://github.com/powerhouse-inc/design-system/commit/a1f16304287cfcf9f72dcfc1f45c3bc075ac9144))

# [1.0.0-alpha.108](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.107...v1.0.0-alpha.108) (2024-05-10)

### Features

- bump react aria ([0e01efd](https://github.com/powerhouse-inc/design-system/commit/0e01efd3a0d03676c03ef2dc4e6ddc1083d70198))

# [1.0.0-alpha.107](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.106...v1.0.0-alpha.107) (2024-05-10)

### Features

- handle rwa allow list ([#287](https://github.com/powerhouse-inc/design-system/issues/287)) ([d93c914](https://github.com/powerhouse-inc/design-system/commit/d93c914db37b1a42e5eca4c583aaf10ad37d12d6))

# [1.0.0-alpha.106](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.105...v1.0.0-alpha.106) (2024-05-08)

### Features

- add filter transactions by asset ([#285](https://github.com/powerhouse-inc/design-system/issues/285)) ([31382fc](https://github.com/powerhouse-inc/design-system/commit/31382fc2d2c174956e40c235a78c78a93156ea5f))

# [1.0.0-alpha.105](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.104...v1.0.0-alpha.105) (2024-05-07)

### Features

- remove null from default value checks ([fce3de8](https://github.com/powerhouse-inc/design-system/commit/fce3de8cb5bf8fb6c45a28418ca83ceb932c4e4a))

# [1.0.0-alpha.104](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.103...v1.0.0-alpha.104) (2024-05-01)

### Features

- QA updates 2 ([#284](https://github.com/powerhouse-inc/design-system/issues/284)) ([75d6085](https://github.com/powerhouse-inc/design-system/commit/75d6085ccf9520d7cdca59c961322a515dbcc20a))

# [1.0.0-alpha.103](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.102...v1.0.0-alpha.103) (2024-04-29)

### Features

- fix collapse style ([05ed9e8](https://github.com/powerhouse-inc/design-system/commit/05ed9e88e1cf93ee1b7f01abdb4553902f159c28))

# [1.0.0-alpha.102](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.101...v1.0.0-alpha.102) (2024-04-29)

### Features

- QA updates ([#283](https://github.com/powerhouse-inc/design-system/issues/283)) ([eaa4425](https://github.com/powerhouse-inc/design-system/commit/eaa4425aa7fe3c0db4dbf98f9fadf8a78b999ed0))

# [1.0.0-alpha.101](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.100...v1.0.0-alpha.101) (2024-04-24)

### Features

- add change icon to form handler ([105d654](https://github.com/powerhouse-inc/design-system/commit/105d6541a79b26cf70d7817ea175fff595494565))
- add image input component ([8f2eafc](https://github.com/powerhouse-inc/design-system/commit/8f2eafc7cf6e20687e81b3aa5b3aef643f44afa5))
- add image input to drive settings ([10e1a02](https://github.com/powerhouse-inc/design-system/commit/10e1a023d45d681f51067de2069741db31fefca1))
- added object-fit to drive icon ([1a647ed](https://github.com/powerhouse-inc/design-system/commit/1a647edd99b0543ddfce5663a111ce6481506318))

# [1.0.0-alpha.100](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.99...v1.0.0-alpha.100) (2024-04-22)

### Features

- move libs to dependency in package json type ([b3e8d5d](https://github.com/powerhouse-inc/design-system/commit/b3e8d5d986fead392e67b17c6d98d561fa4dd047))

# [1.0.0-alpha.99](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.98...v1.0.0-alpha.99) (2024-04-19)

### Features

- add missing export ([f96f54b](https://github.com/powerhouse-inc/design-system/commit/f96f54b64c1da6d9a2a2c7448cfacb75b22d9103))

# [1.0.0-alpha.98](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.97...v1.0.0-alpha.98) (2024-04-18)

### Features

- add dependency versions component ([#275](https://github.com/powerhouse-inc/design-system/issues/275)) ([b9cded4](https://github.com/powerhouse-inc/design-system/commit/b9cded447020c74ed3cfb5f8fb83ff6de877e28a))

# [1.0.0-alpha.97](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.96...v1.0.0-alpha.97) (2024-04-17)

### Features

- add allow param to folder item ([#273](https://github.com/powerhouse-inc/design-system/issues/273)) ([1220624](https://github.com/powerhouse-inc/design-system/commit/12206247b38e87e3ddb0c436fccf11ea0421bece))

# [1.0.0-alpha.96](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.95...v1.0.0-alpha.96) (2024-04-17)

### Features

- remove buttons when not whitelisted ([#272](https://github.com/powerhouse-inc/design-system/issues/272)) ([c2549a7](https://github.com/powerhouse-inc/design-system/commit/c2549a7f2f95945729ec5a8f8cc8b0bf1a510fc9))

# [1.0.0-alpha.95](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.94...v1.0.0-alpha.95) (2024-04-16)

### Features

- show user address on top if there is no username ([c235e42](https://github.com/powerhouse-inc/design-system/commit/c235e425c0b0013184119210641b55bf2e3dae95))

# [1.0.0-alpha.94](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.93...v1.0.0-alpha.94) (2024-04-12)

### Features

- sidebar login improvements ([719cb28](https://github.com/powerhouse-inc/design-system/commit/719cb2810d746842834d678db0fb438b8597332c))

# [1.0.0-alpha.93](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.92...v1.0.0-alpha.93) (2024-04-11)

### Features

- use handle table datum in asset details ([766d1ee](https://github.com/powerhouse-inc/design-system/commit/766d1ee4bcc46e7e9172abd958ea977b14b47db4))

# [1.0.0-alpha.92](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.91...v1.0.0-alpha.92) (2024-04-11)

### Features

- fix transactions not showing when assets not yet added ([1797e1f](https://github.com/powerhouse-inc/design-system/commit/1797e1f12d2ad1fb865b6d2800defa792e0556ad))

# [1.0.0-alpha.91](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.90...v1.0.0-alpha.91) (2024-04-10)

### Features

- added sidebar login ([08a3abf](https://github.com/powerhouse-inc/design-system/commit/08a3abfdd77413a5f365ab8ef6b24764f5232a60))
- added sidebar login button ([10a02cb](https://github.com/powerhouse-inc/design-system/commit/10a02cb5f5a4b03991c9d8c3a6f9a00f6dfa4dd1))

# [1.0.0-alpha.90](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.89...v1.0.0-alpha.90) (2024-04-10)

### Features

- add cash asset row ([#266](https://github.com/powerhouse-inc/design-system/issues/266)) ([d137245](https://github.com/powerhouse-inc/design-system/commit/d1372454545634adb1cdbf435141ff788f1c6504))

# [1.0.0-alpha.89](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.88...v1.0.0-alpha.89) (2024-04-09)

### Features

- implement teep's feedback 3 ([#265](https://github.com/powerhouse-inc/design-system/issues/265)) ([b3b6b77](https://github.com/powerhouse-inc/design-system/commit/b3b6b77c99009fa92405eeae57dda1b414315bb0))

# [1.0.0-alpha.88](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.87...v1.0.0-alpha.88) (2024-04-05)

### Features

- add unit price ([14d993e](https://github.com/powerhouse-inc/design-system/commit/14d993ede3627d4fac4969aac5cb11733fc893ad))

# [1.0.0-alpha.87](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.86...v1.0.0-alpha.87) (2024-04-04)

### Features

- add remaining transaction types ([#263](https://github.com/powerhouse-inc/design-system/issues/263)) ([6f23314](https://github.com/powerhouse-inc/design-system/commit/6f233140f243c6732dfe544f82b98351a848b3fa))

# [1.0.0-alpha.86](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.85...v1.0.0-alpha.86) (2024-04-03)

### Features

- implement teep's feedback 2 ([#259](https://github.com/powerhouse-inc/design-system/issues/259)) ([f1f9064](https://github.com/powerhouse-inc/design-system/commit/f1f90640b29784bfbd4e7a7658a4d519d5648b09))

# [1.0.0-alpha.85](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.84...v1.0.0-alpha.85) (2024-03-28)

### Features

- remove sync status from icon props ([09a827b](https://github.com/powerhouse-inc/design-system/commit/09a827be8648fe1cdba6ccf42244995fe16e35f7))

# [1.0.0-alpha.84](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.83...v1.0.0-alpha.84) (2024-03-28)

### Features

- use strings for isin and cusip ([c1fdd7c](https://github.com/powerhouse-inc/design-system/commit/c1fdd7cbdc1c9f31a67dd68893a74ec05963767f))

# [1.0.0-alpha.83](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.82...v1.0.0-alpha.83) (2024-03-27)

### Features

- add option to replace input from header sidebar ([1c0f9e9](https://github.com/powerhouse-inc/design-system/commit/1c0f9e9be0deb43aae555deed360d4a1731481ff))
- hide add drive icon when disabled + disable drive settings ([7f2db8a](https://github.com/powerhouse-inc/design-system/commit/7f2db8a2a925e856a90c22a13ed61db2fdd7e4bb))

# [1.0.0-alpha.82](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.81...v1.0.0-alpha.82) (2024-03-27)

### Features

- add other tab ([#251](https://github.com/powerhouse-inc/design-system/issues/251)) ([c25ddab](https://github.com/powerhouse-inc/design-system/commit/c25ddab57a6be836282bd6cf891af978dc0c6bef))

# [1.0.0-alpha.81](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.80...v1.0.0-alpha.81) (2024-03-26)

### Features

- added selected styles for TreeViewItem ([e5bfd87](https://github.com/powerhouse-inc/design-system/commit/e5bfd87da1063b9eb012752ca81c6f1704429713))

# [1.0.0-alpha.80](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.79...v1.0.0-alpha.80) (2024-03-22)

### Features

- allow disable add drives ([d7d3d22](https://github.com/powerhouse-inc/design-system/commit/d7d3d22ac380be018761772e4a2568418914487d))

# [1.0.0-alpha.79](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.78...v1.0.0-alpha.79) (2024-03-20)

### Features

- added support for user avatar on sidebar ([e2ee542](https://github.com/powerhouse-inc/design-system/commit/e2ee54287d0901d75e240e914ffda8bb376aeff5))

# [1.0.0-alpha.78](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.77...v1.0.0-alpha.78) (2024-03-20)

### Features

- format cash balance change number ([eaf8dcc](https://github.com/powerhouse-inc/design-system/commit/eaf8dccc7774a60fb12f683468172fe21b13c543))

# [1.0.0-alpha.77](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.76...v1.0.0-alpha.77) (2024-03-20)

### Features

- implement teeps feedback ([#239](https://github.com/powerhouse-inc/design-system/issues/239)) ([45a2db1](https://github.com/powerhouse-inc/design-system/commit/45a2db11239af600a7902b26d0070f9c578a26a1))

# [1.0.0-alpha.76](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.75...v1.0.0-alpha.76) (2024-03-19)

### Features

- added drag and drop options to FileItem and FolderItem ([252ba73](https://github.com/powerhouse-inc/design-system/commit/252ba734122168faed5ba958fae4b1be37dff2e4))

# [1.0.0-alpha.75](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.74...v1.0.0-alpha.75) (2024-03-15)

### Features

- added delete drive modal + update styles for delete item modal ([933fd3d](https://github.com/powerhouse-inc/design-system/commit/933fd3d754f588b5da69eaeb29ee525a75deaf5c))

# [1.0.0-alpha.74](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.73...v1.0.0-alpha.74) (2024-03-15)

### Features

- add error messages to input ([#236](https://github.com/powerhouse-inc/design-system/issues/236)) ([7d50477](https://github.com/powerhouse-inc/design-system/commit/7d5047748852f6b0dcb9f0a2638cb5583970fdb5))

# [1.0.0-alpha.73](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.72...v1.0.0-alpha.73) (2024-03-14)

### Features

- use cash balance change as input ([#233](https://github.com/powerhouse-inc/design-system/issues/233)) ([bc769d1](https://github.com/powerhouse-inc/design-system/commit/bc769d14ef8b5a665f2bf88c14b055fc6191c8a1))

# [1.0.0-alpha.72](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.71...v1.0.0-alpha.72) (2024-03-13)

### Features

- fix wrong tx object ([#229](https://github.com/powerhouse-inc/design-system/issues/229)) ([3cf18e8](https://github.com/powerhouse-inc/design-system/commit/3cf18e80ea3b120cf5386111055b763726f5e79c))

# [1.0.0-alpha.71](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.70...v1.0.0-alpha.71) (2024-03-11)

### Bug Fixes

- use variable colors name ([b6de74b](https://github.com/powerhouse-inc/design-system/commit/b6de74b7b2acef1fc36985dc127319a69730ec3b))

### Features

- added connect toast ([5497ea7](https://github.com/powerhouse-inc/design-system/commit/5497ea7b0eff6b831ad924e34140ae54381310a8))

# [1.0.0-alpha.70](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.69...v1.0.0-alpha.70) (2024-03-11)

### Features

- update tx inputs to match schema ([#223](https://github.com/powerhouse-inc/design-system/issues/223)) ([0cd075c](https://github.com/powerhouse-inc/design-system/commit/0cd075caba045b840e0650b41ce914c303669705))

# [1.0.0-alpha.69](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.68...v1.0.0-alpha.69) (2024-03-05)

### Features

- added connect settings modal ([da94315](https://github.com/powerhouse-inc/design-system/commit/da943155443d83f0a33180d12ff963df0b463e74))

# [1.0.0-alpha.68](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.67...v1.0.0-alpha.68) (2024-03-05)

### Features

- added handler for sidebar settings click ([b891659](https://github.com/powerhouse-inc/design-system/commit/b8916592d1c5e8a1ddd4be95166ddf35174350bd))

# [1.0.0-alpha.67](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.66...v1.0.0-alpha.67) (2024-02-21)

### Features

- hide dropdown icon when is write ([#219](https://github.com/powerhouse-inc/design-system/issues/219)) ([f98b3bc](https://github.com/powerhouse-inc/design-system/commit/f98b3bcbf6be4b4e21a243e7b3d02b7fd8b8e276))

# [1.0.0-alpha.66](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.65...v1.0.0-alpha.66) (2024-02-21)

### Features

- added switchboard link button to RWATabs ([e78bca0](https://github.com/powerhouse-inc/design-system/commit/e78bca055e33ab338ac3e1a83bf58fa489c5533e))

# [1.0.0-alpha.65](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.64...v1.0.0-alpha.65) (2024-02-20)

### Features

- add chromatic ([#211](https://github.com/powerhouse-inc/design-system/issues/211)) ([99eee4f](https://github.com/powerhouse-inc/design-system/commit/99eee4f9097d149b0bc94fe3c21a7bfe88169d88))

# [1.0.0-alpha.64](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.63...v1.0.0-alpha.64) (2024-02-20)

### Features

- added rename modal + support for write mode file-item ([5e101eb](https://github.com/powerhouse-inc/design-system/commit/5e101eb68c151f14b2cb6731151787900d9ecc3d))

# [1.0.0-alpha.63](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.62...v1.0.0-alpha.63) (2024-02-20)

### Bug Fixes

- deal with Date objects on maybeStripTime util ([ff6d6f6](https://github.com/powerhouse-inc/design-system/commit/ff6d6f64cf1c151d38f97e2b67a51339437078ed))

### Features

- strict check for ISO date ([cded40d](https://github.com/powerhouse-inc/design-system/commit/cded40d13267605642f239bdc7f52f52bc16ba6e))

# [1.0.0-alpha.62](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.61...v1.0.0-alpha.62) (2024-02-20)

### Features

- update sync icons for new sync algorithm ([#212](https://github.com/powerhouse-inc/design-system/issues/212)) ([d050cef](https://github.com/powerhouse-inc/design-system/commit/d050ceff3a696e8f7a71e6a130a99dcbb613bf48))

# [1.0.0-alpha.61](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.60...v1.0.0-alpha.61) (2024-02-16)

### Features

- added rwa editor controls for undo/redo export and close ([7a4f4d2](https://github.com/powerhouse-inc/design-system/commit/7a4f4d222a88ff4ec3d46f2f6bd67d337f71be0c))

# [1.0.0-alpha.60](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.59...v1.0.0-alpha.60) (2024-02-16)

### Features

- update add asset icon ([#205](https://github.com/powerhouse-inc/design-system/issues/205)) ([a09ade2](https://github.com/powerhouse-inc/design-system/commit/a09ade20bcbc96fd77b8c4e665ce7da157500e9d))

# [1.0.0-alpha.59](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.58...v1.0.0-alpha.59) (2024-02-15)

### Features

- use public drive form for adding cloud drives ([a6e4191](https://github.com/powerhouse-inc/design-system/commit/a6e4191ec6810e2c63185abeb618950ca9bd8593))

# [1.0.0-alpha.58](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.57...v1.0.0-alpha.58) (2024-02-15)

### Features

- bump all to latest ([#197](https://github.com/powerhouse-inc/design-system/issues/197)) ([9e40519](https://github.com/powerhouse-inc/design-system/commit/9e405192943b3c9b146ef8fc4864b5b7ec748694))

# [1.0.0-alpha.57](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.56...v1.0.0-alpha.57) (2024-02-13)

### Features

- remove id field from tables ([#189](https://github.com/powerhouse-inc/design-system/issues/189)) ([47312f8](https://github.com/powerhouse-inc/design-system/commit/47312f8b15ed7590951971eea8cd266d403b5862))

# [1.0.0-alpha.56](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.55...v1.0.0-alpha.56) (2024-02-09)

### Features

- fix sorting behavior and update input types ([#186](https://github.com/powerhouse-inc/design-system/issues/186)) ([8186757](https://github.com/powerhouse-inc/design-system/commit/818675732b300d239713317968131b895d606fdb))

# [1.0.0-alpha.55](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.54...v1.0.0-alpha.55) (2024-02-08)

### Features

- update inputs to match schema ([#185](https://github.com/powerhouse-inc/design-system/issues/185)) ([ae3a3b8](https://github.com/powerhouse-inc/design-system/commit/ae3a3b815624dfe3272b9d6af1070a28be17aee7))

# [1.0.0-alpha.54](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.53...v1.0.0-alpha.54) (2024-02-08)

### Features

- updated readme ([23dfa5c](https://github.com/powerhouse-inc/design-system/commit/23dfa5c50a6943c17ca50256d293ee2053a6d769))

# [1.0.0-alpha.53](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.52...v1.0.0-alpha.53) (2024-02-08)

### Features

- added asset details to fixed-income-assets-table ([bee2322](https://github.com/powerhouse-inc/design-system/commit/bee2322b02ad87879c805f18c38b3a5606da3a34))

# [1.0.0-alpha.52](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.51...v1.0.0-alpha.52) (2024-02-07)

### Bug Fixes

- extend RWATableRowProps from ComponentPropsWithoutRef instead of ComponentPropsWithRef ([b458e3d](https://github.com/powerhouse-inc/design-system/commit/b458e3d78337efed1e49b70ca799df31328a9a14))
- remove footer from asset details ([0f1087e](https://github.com/powerhouse-inc/design-system/commit/0f1087e845bd3ea55bf84600718f950a8b2fec06))

### Features

- added RWAAssetDetails components + table inputs components ([a5c9293](https://github.com/powerhouse-inc/design-system/commit/a5c929366cb8e2e17237deccd47ac8680f74740a))
- added RWATableRow with support for expand/collapse content ([7dde240](https://github.com/powerhouse-inc/design-system/commit/7dde240ada3f078e239632ee7f88ae8f705d7785))
- added table footer ([63a7318](https://github.com/powerhouse-inc/design-system/commit/63a73185bbf69b6634a8965b34598df8adc7bb32))
- enabled sort items ([97608f9](https://github.com/powerhouse-inc/design-system/commit/97608f9ca2e4d5398a28f7d222f9371c5868275f))

# [1.0.0-alpha.51](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.50...v1.0.0-alpha.51) (2024-02-06)

### Features

- updated document drive dep ([78b8250](https://github.com/powerhouse-inc/design-system/commit/78b82507ba90bfe6d617b325bba74280e9f697f2))
- use vanilla html table ([#177](https://github.com/powerhouse-inc/design-system/issues/177)) ([dd38bf6](https://github.com/powerhouse-inc/design-system/commit/dd38bf6e842d6a5f6d4e2699040865c22389484e))

# [1.0.0-alpha.51](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.50...v1.0.0-alpha.51) (2024-02-06)

### Features

- updated document drive dep ([78b8250](https://github.com/powerhouse-inc/design-system/commit/78b82507ba90bfe6d617b325bba74280e9f697f2))
- use vanilla html table ([#177](https://github.com/powerhouse-inc/design-system/issues/177)) ([dd38bf6](https://github.com/powerhouse-inc/design-system/commit/dd38bf6e842d6a5f6d4e2699040865c22389484e))

# [1.0.0-alpha.50](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.49...v1.0.0-alpha.50) (2024-02-02)

### Features

- added RWA transaction detail component ([b87202c](https://github.com/powerhouse-inc/design-system/commit/b87202c36b003a9dd32f546c111f1d5b6399291f))

# [1.0.0-alpha.49](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.48...v1.0.0-alpha.49) (2024-01-31)

### Features

- added RWATabs component ([e79d4cf](https://github.com/powerhouse-inc/design-system/commit/e79d4cf81d5e7f6d8a7e3c236faccbf79bcacf0d))

# [1.0.0-alpha.48](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.47...v1.0.0-alpha.48) (2024-01-30)

### Features

- added RWATable component ([7a36aab](https://github.com/powerhouse-inc/design-system/commit/7a36aabdce0f599614d40b79ab4d3c1348a2f4dc))

# [1.0.0-alpha.47](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.46...v1.0.0-alpha.47) (2024-01-30)

### Features

- added create asset modal + RWA base input components ([e063398](https://github.com/powerhouse-inc/design-system/commit/e06339833ca46859d333986fe8133cb16112fedd))

# [1.0.0-alpha.46](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.45...v1.0.0-alpha.46) (2024-01-29)

### Features

- updated drive info request ([8d9f7ac](https://github.com/powerhouse-inc/design-system/commit/8d9f7ac436e77ed5a50c1d922d678883a3722b78))

# [1.0.0-alpha.45](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.44...v1.0.0-alpha.45) (2024-01-29)

### Features

- request public drive info ([a2be5b8](https://github.com/powerhouse-inc/design-system/commit/a2be5b838b48b426c9081698106491b8cf2e1757))

# [1.0.0-alpha.44](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.43...v1.0.0-alpha.44) (2024-01-26)

### Features

- add public drive accepts any url ([4d31acd](https://github.com/powerhouse-inc/design-system/commit/4d31acd3f50930404bcb5e93bffa9dde1880db99))

# [1.0.0-alpha.43](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.42...v1.0.0-alpha.43) (2024-01-22)

### Features

- add dependabot config ([#141](https://github.com/powerhouse-inc/design-system/issues/141)) ([e2d5b86](https://github.com/powerhouse-inc/design-system/commit/e2d5b86c28955292e5c9986c1fb60229fb112046))

# [1.0.0-alpha.42](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.41...v1.0.0-alpha.42) (2023-12-20)

### Features

- added write mode to FolderItem Component ([b152e28](https://github.com/powerhouse-inc/design-system/commit/b152e286cc8185667981868296745bc22cb0f899))

# [1.0.0-alpha.42](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.41...v1.0.0-alpha.42) (2023-12-20)

### Features

- added write mode to FolderItem Component ([b152e28](https://github.com/powerhouse-inc/design-system/commit/b152e286cc8185667981868296745bc22cb0f899))

# [1.0.0-alpha.42](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.41...v1.0.0-alpha.42) (2023-12-20)

### Features

- added write mode to FolderItem Component ([b152e28](https://github.com/powerhouse-inc/design-system/commit/b152e286cc8185667981868296745bc22cb0f899))

# [1.0.0-alpha.41](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.40...v1.0.0-alpha.41) (2023-12-15)

### Features

- added support for item options in FileItem and FolderItem ([b6e0d8d](https://github.com/powerhouse-inc/design-system/commit/b6e0d8de0aad9a050cd594a8ed966aadea89536a))

# [1.0.0-alpha.40](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.39...v1.0.0-alpha.40) (2023-12-12)

### Features

- added useGetItemById hook ([64e4e1b](https://github.com/powerhouse-inc/design-system/commit/64e4e1b1938a4ad5bf32dacbeaa10c8787d34619))

# [1.0.0-alpha.39](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.38...v1.0.0-alpha.39) (2023-12-12)

### Features

- added onCreateDrive prop to DriveView ([e3a77a7](https://github.com/powerhouse-inc/design-system/commit/e3a77a761c13320cc57662050ddc344396e3dd20))

# [1.0.0-alpha.38](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.37...v1.0.0-alpha.38) (2023-12-12)

### Bug Fixes

- hover styles in FolderItem ([da6d610](https://github.com/powerhouse-inc/design-system/commit/da6d610c0c8d8d5d751ce9e1e143a5d4cf19522b))

# [1.0.0-alpha.37](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.36...v1.0.0-alpha.37) (2023-12-12)

### Features

- 🚀 added FileItem and FolderItem Components ([64b8e65](https://github.com/powerhouse-inc/design-system/commit/64b8e6515ec4a3e7e5914bf1a3a274ac13ce2067))

# [1.0.0-alpha.36](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.35...v1.0.0-alpha.36) (2023-12-06)

### Bug Fixes

- removed / from icon url ([79751d1](https://github.com/powerhouse-inc/design-system/commit/79751d1492f7002e6986e990737657b410dad43d))

# [1.0.0-alpha.35](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.34...v1.0.0-alpha.35) (2023-12-04)

### Features

- add form input component ([ff5e380](https://github.com/powerhouse-inc/design-system/commit/ff5e380bfd2bf5e0848081771dfc6dd32f4020ac))
- add validation ([61e905f](https://github.com/powerhouse-inc/design-system/commit/61e905fc9cedf15a5a25635c241a79721f8da0bd))
- call props on input in handler ([5fd2266](https://github.com/powerhouse-inc/design-system/commit/5fd2266d28f02f89298ed5b3c9e0416be44852c3))
- leave space for error message so that input doesnt move ([1937f7b](https://github.com/powerhouse-inc/design-system/commit/1937f7b4e88b7186e80bca0693ceeadde1376626))
- use form input in drive settings form ([8bb6254](https://github.com/powerhouse-inc/design-system/commit/8bb62540cb6fe09f20930366d18fa4abde017348))

# [1.0.0-alpha.34](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.33...v1.0.0-alpha.34) (2023-12-01)

### Features

- added default icons for TreeViewInput ([0fc0929](https://github.com/powerhouse-inc/design-system/commit/0fc092987911357ba986df1b4cd85888069ccc93))

# [1.0.0-alpha.33](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.32...v1.0.0-alpha.33) (2023-12-01)

### Features

- capitalize string unions ([#114](https://github.com/powerhouse-inc/design-system/issues/114)) ([4f8be09](https://github.com/powerhouse-inc/design-system/commit/4f8be09eb90f5191f62c7e74a7c3f5ef85afd744))

# [1.0.0-alpha.32](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.31...v1.0.0-alpha.32) (2023-11-30)

### Features

- 🚀 added useGetPathContent and useFilterPathContent hooks ([5df94e9](https://github.com/powerhouse-inc/design-system/commit/5df94e984583763bebd8dd2305226a9f272c1e74))

# [1.0.0-alpha.31](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.30...v1.0.0-alpha.31) (2023-11-29)

### Features

- convert tw config to ts ([#108](https://github.com/powerhouse-inc/design-system/issues/108)) ([ed4a10b](https://github.com/powerhouse-inc/design-system/commit/ed4a10b8e42d5ef4b6202f1fcd94c2ff4b519e91))

# [1.0.0-alpha.30](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.29...v1.0.0-alpha.30) (2023-11-28)

### Features

- added missing export modal ([8cb96c3](https://github.com/powerhouse-inc/design-system/commit/8cb96c37d75b8fc3d3531b0a8cb9ab334d1bff70))

# [1.0.0-alpha.29](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.28...v1.0.0-alpha.29) (2023-11-28)

### Bug Fixes

- hide delete when danger zone collapsed ([a08907e](https://github.com/powerhouse-inc/design-system/commit/a08907e7fa7d71af43667347261bc4d31de2efcf))

# [1.0.0-alpha.28](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.27...v1.0.0-alpha.28) (2023-11-27)

### Features

- 101 UI drive settings component ([#104](https://github.com/powerhouse-inc/design-system/issues/104)) ([a0a9c0a](https://github.com/powerhouse-inc/design-system/commit/a0a9c0aeb889cdf5abb8700e9dc477dbad27a1d8))

# [1.0.0-alpha.27](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.26...v1.0.0-alpha.27) (2023-11-27)

### Bug Fixes

- 🎨 SidebarUser styles ([32ad83d](https://github.com/powerhouse-inc/design-system/commit/32ad83d9d2849cac7e01338fc1d354baf5a6398a))

# [1.0.0-alpha.26](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.25...v1.0.0-alpha.26) (2023-11-24)

### Features

- added missing exports + filter types + encode/decode utils ([3f87485](https://github.com/powerhouse-inc/design-system/commit/3f87485a2bdbdb3c1c96673273dfb2daebcd86ac))

# [1.0.0-alpha.25](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.24...v1.0.0-alpha.25) (2023-11-24)

### Bug Fixes

- 🚀 DriveView and Sidebar styles ([dae21c6](https://github.com/powerhouse-inc/design-system/commit/dae21c60a85b330d42e2eb87b6af9b2983129c66))

# [1.0.0-alpha.24](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.23...v1.0.0-alpha.24) (2023-11-22)

### Bug Fixes

- lint errors ([5ba59c0](https://github.com/powerhouse-inc/design-system/commit/5ba59c023b63e0664714ff302f17206dc0778191))

### Features

- **breadcrumbs:** 🚀 refactor breadcrumbs to use ItemsProvider ([8f82ee4](https://github.com/powerhouse-inc/design-system/commit/8f82ee40a17579ae9b44ebd81bdcd70d6df5a99b))
- fix PR comments ([020a7a9](https://github.com/powerhouse-inc/design-system/commit/020a7a9e1a46e941e58b9b55f169daa256de778b))
- **tree-view:** 🚀 base implementation of flat list items ([09be612](https://github.com/powerhouse-inc/design-system/commit/09be6127ac17a09540b6c6c4f7e24aa97c95ae51))

# [1.0.0-alpha.23](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.22...v1.0.0-alpha.23) (2023-11-20)

### Features

- add new configs for typescript eslint ([#93](https://github.com/powerhouse-inc/design-system/issues/93)) ([074c53b](https://github.com/powerhouse-inc/design-system/commit/074c53b5097cb33a10e36a52825d185db1132c6c))

# [1.0.0-alpha.22](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.21...v1.0.0-alpha.22) (2023-11-17)

### Features

- 75 drive status indicator local cloud available offline ([#92](https://github.com/powerhouse-inc/design-system/issues/92)) ([f0d98ad](https://github.com/powerhouse-inc/design-system/commit/f0d98ad87a2a729213e0061511e8b3318ea5acaa))

# [1.0.0-alpha.21](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.20...v1.0.0-alpha.21) (2023-11-17)

### Features

- **modal:** added upgrade drive modal ([6ac9f40](https://github.com/powerhouse-inc/design-system/commit/6ac9f406f4f1e2cfcc78d9348dabc1fa4aa6d200))

# [1.0.0-alpha.20](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.19...v1.0.0-alpha.20) (2023-11-17)

### Features

- add official tailwind prettier plugin ([#91](https://github.com/powerhouse-inc/design-system/issues/91)) ([a44956d](https://github.com/powerhouse-inc/design-system/commit/a44956d62b3c7720bc53fc5c0e53742469c26fdb))

# [1.0.0-alpha.19](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.18...v1.0.0-alpha.19) (2023-11-16)

### Features

- 79 improvement use native svgs instead of react components for icons ([#90](https://github.com/powerhouse-inc/design-system/issues/90)) ([0c5eaa4](https://github.com/powerhouse-inc/design-system/commit/0c5eaa411677f6c8afcb7b6a78c4274b13058cef))

# [1.0.0-alpha.18](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.17...v1.0.0-alpha.18) (2023-11-14)

### Features

- temp remove icon component ([0f1156c](https://github.com/powerhouse-inc/design-system/commit/0f1156c676dd18ccf26313f143ae1330a72d1f59))
- temp switch to inline svg ([3beeab9](https://github.com/powerhouse-inc/design-system/commit/3beeab9c563f862a85559c2f854f270239caec37))

# [1.0.0-alpha.17](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.16...v1.0.0-alpha.17) (2023-11-14)

### Bug Fixes

- move icons file to assets directory ([63eeef1](https://github.com/powerhouse-inc/design-system/commit/63eeef10f8aea3354b7901ffe70b1f2e2aba0477))
- update path for icons file ([5b25ea1](https://github.com/powerhouse-inc/design-system/commit/5b25ea1f9f89523cbcdef5bcda87cdf19172352e))

# [1.0.0-alpha.16](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.15...v1.0.0-alpha.16) (2023-11-13)

### Features

- export breadcrumbs component ([a9c549b](https://github.com/powerhouse-inc/design-system/commit/a9c549b57c55c02a2e8084eb63078ae1b03b7fdd))

# [1.0.0-alpha.15](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.14...v1.0.0-alpha.15) (2023-11-13)

### Features

- fixed dropItem export ([e9319cb](https://github.com/powerhouse-inc/design-system/commit/e9319cb259bdf56a0e9fa374d0f3a1fd71dc3b21))

# [1.0.0-alpha.14](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.13...v1.0.0-alpha.14) (2023-11-13)

### Bug Fixes

- remove stray console log ([a7c1f28](https://github.com/powerhouse-inc/design-system/commit/a7c1f281770482ec90332407829ed44e369c79a4))
- update prop name ([2994dd8](https://github.com/powerhouse-inc/design-system/commit/2994dd8a746f3c2c6ac22ea5cac996a77a06e520))

### Features

- add breadcrumb styles ([93b796b](https://github.com/powerhouse-inc/design-system/commit/93b796b1897e43e4001853ce1c2518d7ebb01033))
- add breadcrumbs component ([a5b1ddd](https://github.com/powerhouse-inc/design-system/commit/a5b1ddd96fd0131f752403aebf4652846b2536da))
- add breadcrumbs component ([b1c1d0b](https://github.com/powerhouse-inc/design-system/commit/b1c1d0bc685e7a6dbccd2bf962b8e4344a54574f))
- add breadcrumbs story ([8a7e593](https://github.com/powerhouse-inc/design-system/commit/8a7e593d49cde456eb5e9e6a6606c998b5e9d187))
- add comments ([a59237e](https://github.com/powerhouse-inc/design-system/commit/a59237e8ec4c04a3cd229d33effb23785791f7b1))
- add height to breadcrumbs ([416fc02](https://github.com/powerhouse-inc/design-system/commit/416fc027d1bafc61136573f1eb776d31c4147ffb))
- add icon component ([e74d306](https://github.com/powerhouse-inc/design-system/commit/e74d30612956705d138a1b6b7eb50e8f7a52d4b0))
- add new item input logic ([eb7eae7](https://github.com/powerhouse-inc/design-system/commit/eb7eae73ff5e4e5424cee782cad5bebe37ab6ed9))
- remove redundant props ([d5d181c](https://github.com/powerhouse-inc/design-system/commit/d5d181cad5046f5cef85bb8b6e7c4f093905361a))

# [1.0.0-alpha.13](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.12...v1.0.0-alpha.13) (2023-11-13)

### Features

- 🚀 Added open folder when hover in drag state ([0195eb3](https://github.com/powerhouse-inc/design-system/commit/0195eb3f64e7d2b7bfe4625fd3e6deba350dad87))
- added missing props to DriveView ([6a862ea](https://github.com/powerhouse-inc/design-system/commit/6a862ea723eea749bcfcef29ce08b0b85daad658))
- handle highlight styles when dragging an item ([d270a55](https://github.com/powerhouse-inc/design-system/commit/d270a5554572a88ca8ccbb0cf929ac244d18bcac))
- reserve icon space in tree-view-item and tree-view-input ([ddca274](https://github.com/powerhouse-inc/design-system/commit/ddca274945affb5bc104235384081ad1346701bb))

# [1.0.0-alpha.12](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.11...v1.0.0-alpha.12) (2023-11-10)

### Features

- added onSubmitInput handlers on drive-view ([9da2705](https://github.com/powerhouse-inc/design-system/commit/9da2705ca98402b9f0ac3c718ffb28313f52cee4))

# [1.0.0-alpha.11](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.10...v1.0.0-alpha.11) (2023-11-10)

### Features

- removed react-click-away-listener as peer dependency ([8ed9266](https://github.com/powerhouse-inc/design-system/commit/8ed92661e8aad1c21c6760101686f8c7ce330e8b))

# [1.0.0-alpha.10](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.9...v1.0.0-alpha.10) (2023-11-10)

### Features

- **tree-view-input:** 🚀 Added ConnectTreeViewInput component ([97a82bb](https://github.com/powerhouse-inc/design-system/commit/97a82bb8a8d52144a533fe18147d8a1b979ca3a3))
- **tree-view-input:** 🚀 Added TreeViewInput Component ([bba0d1e](https://github.com/powerhouse-inc/design-system/commit/bba0d1e1b2946474098c86ef56145e012455d43d))

# [1.0.0-alpha.9](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.8...v1.0.0-alpha.9) (2023-11-09)

### Features

- **drag-and-drop:** 🚀 Added drop between items support ([efb5ea9](https://github.com/powerhouse-inc/design-system/commit/efb5ea960c7023e84bbcd137029e70f44923ff83))
- **drag-and-drop:** avoid render top and bottom when isn't needed ([50151d1](https://github.com/powerhouse-inc/design-system/commit/50151d1397b5516192692b7e54ec7043b684dac5))

# [1.0.0-alpha.8](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.7...v1.0.0-alpha.8) (2023-11-08)

### Features

- **drag-and-drop:** 🚀 Added support for file drop events ([0d9a05f](https://github.com/powerhouse-inc/design-system/commit/0d9a05fdd12e8c919eb7c1233d67d929a51140fc))

# [1.0.0-alpha.7](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.6...v1.0.0-alpha.7) (2023-11-07)

### Features

- 🚀 Added mergeClassNameProps util ([9b4bcd2](https://github.com/powerhouse-inc/design-system/commit/9b4bcd2cbd36d8c86364cf02a76433da1848b9a7))
- **search-bar:** 🚀 Added ConnectSearchBar component ([b74507e](https://github.com/powerhouse-inc/design-system/commit/b74507eb8fefb7fe2eb3e12a6361d6faceda55a5))
- **search-bar:** 🚀 Added TextInput component ([e85f554](https://github.com/powerhouse-inc/design-system/commit/e85f5540585e8d18d3d10a23d96f42acd1abe08b))

# [1.0.0-alpha.6](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.5...v1.0.0-alpha.6) (2023-11-06)

### Features

- trigger release ([5683e8b](https://github.com/powerhouse-inc/design-system/commit/5683e8b0c44c4da038632ed3620653da771c4d7f))

# [1.0.0-alpha.5](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.4...v1.0.0-alpha.5) (2023-11-01)

### Features

- **modal:** 🚀 added base Modal component ([b660842](https://github.com/powerhouse-inc/design-system/commit/b660842f103aeb1cd9da2f4c95d7e205df601add))
- **modal:** 🚀 added ConnectDeleteItemModal component ([7a82024](https://github.com/powerhouse-inc/design-system/commit/7a820248c5efc4106c2c076587615431462e6b38))

# [1.0.0-alpha.4](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.3...v1.0.0-alpha.4) (2023-10-31)

### Features

- **dropdown-menu:** 🎨 added offset to dropdown menu ([0e711fa](https://github.com/powerhouse-inc/design-system/commit/0e711fa02946db7548e0bb1e4e63e53cc8491113))
- **dropdown-menu:** 🚀 Added ConnectDropdownMenu Component ([e2f7cb2](https://github.com/powerhouse-inc/design-system/commit/e2f7cb2d2b2741da00ec02d27772f74fde3d6590))
- **dropdown-menu:** 🚀 added DropdownMenu component ([aad28ad](https://github.com/powerhouse-inc/design-system/commit/aad28ad1869358c4ebdc1e17590a4731ed21f332))
- **dropdown-menu:** 🚀 ConnectDropdownMenu integration ([0533b13](https://github.com/powerhouse-inc/design-system/commit/0533b13c1a901975193d2c9277e08809d02c2a10))
- **dropdown-menu:** 🚀 Fix TreeViewItem size for DropdownMenu node ([2f6a4ae](https://github.com/powerhouse-inc/design-system/commit/2f6a4aef4bed9d0e75ea6fa870d0517c4d4f8098))

# [1.0.0-alpha.3](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.2...v1.0.0-alpha.3) (2023-10-27)

### Features

- added sidebar collapse animation ([9706446](https://github.com/powerhouse-inc/design-system/commit/9706446a5d830a24daebe5f31a35a9ed2e6f77d6))

# [1.0.0-alpha.2](https://github.com/powerhouse-inc/design-system/compare/v1.0.0-alpha.1...v1.0.0-alpha.2) (2023-10-26)

### Features

- **tree-view-item:** 🚀 enabled node selection ([cef1c18](https://github.com/powerhouse-inc/design-system/commit/cef1c1862114ab5e6fd38e948455b69a8f2dd4be))

# 1.0.0-alpha.1 (2023-10-25)

### Features

- **project-setup:** enabled commit lint ([0921ad4](https://github.com/powerhouse-inc/design-system/commit/0921ad4d12e5deb6908d70ddd4d655bdc9cfede5))
