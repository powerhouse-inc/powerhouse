import {
  buildPHGlobalConfig,
  connectConfig,
  phGlobalConfig,
} from "@powerhousedao/connect/config";
import { toast } from "@powerhousedao/connect/services";
import { getConnectPluginUi } from "@powerhousedao/connect-core/plugins";
import { holdConnectRoutes } from "@powerhousedao/connect-core/router";
import {
  addDefaultDrivesThroughSignIn,
  createBrowserReactor,
  getDefaultDrives,
  placementSync,
} from "@powerhousedao/connect/utils";
import {
  createRemoteAttachmentService,
  createXhrUploadTransport,
  RoutingAttachmentService,
  type IAttachmentService,
} from "@powerhousedao/reactor-attachments/client";
import { SYNC_REMOTES_CHANGED_EVENT } from "@powerhousedao/reactor-browser/rpc";
import {
  addPHEventHandlers,
  addRemoteDrive,
  bearerTargetOf,
  createAccessTokenService,
  createBrowserIdentity,
  discoverAccessTokenHosts,
  setAccessTokens,
  createLocalSignIn,
  createSwitchboardDirectory,
  credentialRefusalHandler,
  desktopShell,
  localSignInAvailable,
  setCredentialRefusalHandler,
  DocumentCache,
  fetchDriveInfo,
  DRIVE_DOCUMENT_TYPES,
  login,
  trackDriveArrival,
  untilDriveListed,
  createDriveChangeHandler,
  RegistryClient,
  setAttachmentService,
  setDefaultPHGlobalConfig,
  setDocumentCache,
  setDrives,
  setFeatures,
  setPackageDiscoveryService,
  setPHToast,
  setReactorClient,
  setReactorClientModule,
  setRenown,
  setSelectedDrive,
  setSelectedNode,
  setSwitchboards,
  setVetraPackageManager,
  type BrowserReactorClientModule,
  type IDocumentModelLoader,
  type IPackageManager,
  type PHToastFn,
  type ReactorFeatureFlags,
  type WorkerReactorClientModule,
  getPHStore,
  type PHStore,
} from "@powerhousedao/reactor-browser";
import {
  BrowserKeyStorage,
  RenownBuilder,
  RenownCryptoBuilder,
  type RenownCryptoSigner,
} from "@renown/sdk";
import { logger, type DocumentModelLib } from "document-model";
import { initFeatureFlags } from "../feature-flags.js";
import { pendingSignInFragment } from "../local-sign-in-fragment.js";

import { NoRegistryDiscoveryService } from "../no-registry-discovery.js";
import { PackageDiscoveryService } from "../package-discovery.js";
import { BrowserPackageManager } from "../package-manager.js";
import { createWorkerReactorClientModule } from "../reactor-worker-client.js";
import { closeDeletedSelection } from "../utils/deleted-selection.js";
import { closeWithin } from "../utils/close-within.js";
import { reloadForWorker } from "../utils/poisoned-store-budget.js";
import { retryRefusedRemotes } from "../utils/refused-remotes.js";
import { startupOwningStores } from "../utils/worker-startup.js";
import {
  createAppReactorClient,
  DrivePlacements,
  findServedDrive,
  getAppDrives,
  getRuntimeConfig,
  keepsLocalCopy,
  localDrivePlacements,
  planReactorClient,
  refreshAppDrives,
  relistAppDrives,
  resolveSwitchboardDrives,
  servedUrl,
  switchboardDrives,
  type PlacementStore,
  type ReactorClientPlan,
  type ResolvedSwitchboardDrive,
} from "@powerhousedao/connect-core/runtime";
import { placementIdb } from "../utils/placement-idb.js";
import { setDrivePlacements } from "./drive-placements.js";
import {
  connectConfigSwitchboards,
  switchboardOfDrive,
} from "@powerhousedao/shared/host-tokens";
import { getSharedDeps, pageSharedImports } from "../shared-deps.js";
import { isPackagedConnectDist } from "../utils/build-info.js";
import {
  resolvePackagedReactorWorker,
  selectReactorWorkerSource,
} from "../utils/reactor-worker-url.js";
import {
  resolveDevProjectSource,
  resolveLocalPackageSources,
  subscribeLocalPackageChanges,
} from "../utils/worker-package-sources.js";
import {
  REACTOR_INSTANCE_NAMESPACE,
  REACTOR_STORE_IN_MEMORY,
  RELATIONAL_PGLITE_NAME,
} from "../utils/storage-namespace.js";
import {
  registryPackageSpec,
  subscribeRegistryPackageChanges,
} from "../utils/worker-registry-packages.js";
import { createProcessorHostModule } from "./processor-host-module.js";

/**
 * Subscribe to ph-clint's `/__packages` SSE channel; each `packages-changed`
 * event sends the full live list, which we diff to add/remove packages.
 * Best-effort: no-ops when the endpoint is absent (e.g. vite dev).
 */
function subscribeToPackagesChannel(
  packageManager: IPackageManager,
  signal: AbortSignal,
): void {
  if (typeof window === "undefined" || typeof EventSource === "undefined") {
    return;
  }
  let source: EventSource;
  try {
    source = new EventSource("/__packages");
  } catch (err) {
    console.debug("[Connect] /__packages subscribe failed:", err);
    return;
  }
  signal.addEventListener("abort", () => source.close(), { once: true });
  let firstEvent = true;
  source.addEventListener("packages-changed", (event) => {
    try {
      const payload = JSON.parse((event as MessageEvent<string>).data) as {
        packages?: unknown;
      };
      if (!Array.isArray(payload.packages)) return;
      const next = payload.packages.filter(
        (p): p is string => typeof p === "string",
      );
      // Split a spec into (bareName, version). For scoped specs the leading
      // `@` is the scope, so the version `@` only counts when past index 0.
      const parseBare = (
        spec: string,
      ): { bareName: string; version?: string } => {
        const at = spec.startsWith("@")
          ? spec.lastIndexOf("@")
          : spec.indexOf("@");
        if (at > 0) {
          return { bareName: spec.slice(0, at), version: spec.slice(at + 1) };
        }
        return { bareName: spec };
      };

      // Diff against registry packages only; bundled/local packages aren't in
      // the server list and removing them would break the drive editors.
      const currentByName = new Map(
        packageManager
          .getRegistryPackages()
          .map(({ name, version }) => [name, version]),
      );
      const nextByName = new Map<string, string | undefined>();
      for (const spec of next) {
        const { bareName, version } = parseBare(spec);
        nextByName.set(bareName, version);
      }

      const isFirst = firstEvent;
      firstEvent = false;

      for (const name of currentByName.keys()) {
        if (!nextByName.has(name)) {
          packageManager.removePackage(name);
          if (!isFirst) {
            toast(`Removed package ${name}`, { type: "connect-deleted" });
          }
        }
      }
      for (const spec of next) {
        const { bareName, version } = parseBare(spec);
        const currentVersion = currentByName.get(bareName);
        const isKnown = currentByName.has(bareName);
        if (
          isKnown &&
          (!version || !currentVersion || version === currentVersion)
        ) {
          continue;
        }
        const isUpdate = isKnown;
        Promise.resolve(packageManager.addPackage(spec)).then(
          (result) => {
            if (result.type === "error") {
              console.error(
                `[Connect] /__packages addPackage(${spec}) failed:`,
                result.error,
              );
              return;
            }
            if (isFirst) return;
            const name = result.package.manifest.name;
            toast(
              isUpdate
                ? `Updated package ${name}`
                : `Installed package ${name}`,
              { type: "connect-success" },
            );
          },
          (err: unknown) => {
            console.error(
              `[Connect] /__packages addPackage(${spec}) threw:`,
              err,
            );
          },
        );
      }
    } catch (err) {
      console.error("[Connect] /__packages event parse failed:", err);
    }
  });
  source.addEventListener("error", () => {
    // EventSource auto-reconnects.
  });
}

export async function clearReactorStorage() {
  const module = getPHStore()?.reactorClientModule;
  if (module?.kind === "worker") {
    // The worker holds the PGlite handles open, so it must close + clear them.
    await module.adminClient.clearStorage();
    return;
  }
  if (module?.kind === "browser") {
    // Flushes the group commit, then closes.
    const reactorModule = module.reactorModule;
    await closeWithin(reactorModule?.groupCommitStorage ?? reactorModule?.pg);
  }
  // Its stores die with the page; IndexedDB holds none of them (as in the worker).
  if (REACTOR_STORE_IN_MEMORY) return;

  // Delete the entire store so startup reruns migrations on an empty database.
  const dbs = await indexedDB.databases();
  const targets = dbs
    .map((d) => d.name)
    .filter(
      (n): n is string =>
        !!n && !n.startsWith("ph-pglite-backup::") && /pglite|reactor/i.test(n),
    );

  await Promise.all(
    targets.map(
      (name) =>
        new Promise<void>((resolve) => {
          const req = indexedDB.deleteDatabase(name);
          req.onsuccess = req.onerror = req.onblocked = () => resolve();
        }),
    ),
  );
}

export async function createReactor(
  localPackage: DocumentModelLib | undefined,
  store: PHStore,
) {
  if (store.loading) return;

  store.loading = true;
  const failed = new AbortController();
  try {
    await startReactor(localPackage, store, failed.signal);
  } catch (error) {
    failed.abort();
    throw error;
  } finally {
    store.loading = false;
  }
}

async function startReactor(
  localPackage: DocumentModelLib | undefined,
  store: PHStore,
  failed: AbortSignal,
) {
  addPHEventHandlers();

  setPHToast(toast as PHToastFn);
  // Offered to every page, packages' included. Lazy: the AI and MCP packages
  // load only when something asks for the tools.
  store.aiTools = () =>
    import("../ai-tools.js").then((tools) => tools.getConnectReactorTools());

  const features = await initFeatureFlags();

  logger.info(
    "Features: @features",
    JSON.stringify(Object.fromEntries(features), null, 2),
  );

  // Credentials and the bearer token must be scoped to the same chain, and the
  // worker mints its own tokens, so this value is passed to it too (see below).
  const renownChainId = getRuntimeConfig().connect.renown?.chainId;

  const keyPairStorage = await BrowserKeyStorage.create();
  // A sign-in link's `#ph-sign-in=` or `#ph-sign-out`, taken at boot.
  const signInFragment = pendingSignInFragment();
  if (signInFragment?.kind === "sign-out") {
    // The tab forgets its session key too: the next one starts afresh.
    await keyPairStorage.removeKeyPair();
  }
  const cryptoBuilder = new RenownCryptoBuilder().withKeyPairStorage(
    keyPairStorage,
  );
  if (renownChainId !== undefined) {
    cryptoBuilder.withChainId(renownChainId);
  }
  const renownCrypto = await cryptoBuilder.build();

  // Renown namespace is a boot-time constant, so read it from runtime config
  // rather than the PHGlobalConfig machinery; baseUrl stays in phGlobalConfig.
  const renown = await new RenownBuilder("connect", {
    basename:
      getRuntimeConfig().connect.renown?.namespace ??
      phGlobalConfig.routerBasename,
    baseUrl: phGlobalConfig.renownUrl,
    switchboardUrl: phGlobalConfig.switchboardUrl,
    chainId: renownChainId,
  })
    .withCrypto(renownCrypto)
    .build();

  // Sign-in by link (F3d), before any client asks as the user: the link's
  // code exchanged at the server that serves this page, a credential past
  // its date dropped, a renewal that is due made.
  const signInEndpoint = { base: import.meta.env.BASE_URL };
  const localSignIn = createLocalSignIn({ renown, ...signInEndpoint });
  await localSignIn
    .start(signInFragment)
    .catch((error: unknown) =>
      logger.error("Sign-in by link failed: @error", error),
    );

  // Sync getter is safe: loadComponent() warmed the cache before createReactor,
  // and it throws loudly if a future caller violates that boot ordering.
  const runtimeConfig = getRuntimeConfig();

  const packageManager = new BrowserPackageManager(
    phGlobalConfig.routerBasename ?? "",
    runtimeConfig.packageRegistryUrl ?? null,
  );
  const packages = setVetraPackageManager(packageManager, {
    deferRegistry: true,
  });
  failed.addEventListener("abort", packages.dispose, { once: true });
  // Until the packages below are in: their routes may serve a deep link.
  const releaseRoutes = holdConnectRoutes();
  failed.addEventListener("abort", releaseRoutes, { once: true });
  const remotePackages = runtimeConfig.packages
    .filter((p) => p.provider !== "local")
    .map((p) => (p.version ? `${p.packageName}@${p.version}` : p.packageName));
  await packageManager.init(
    localPackage,
    runtimeConfig.localPackage?.version,
    connectConfig.workflowsEnabled,
    getConnectPluginUi().commonEditors,
    remotePackages,
  );
  // Register provider:"local" packages the vite plugin bundled in. The
  // specifier must stay a static string so the bundler resolves it through
  // phBundledPackagesPlugin (builder-tools), which always provides the module:
  // a register function for the bundled packages, or a no-op when there are
  // none. Connect's own vite config provides the no-op as well.
  const { default: registerBundledPackages } =
    (await import("ph-bundled-packages-virtual")) as {
      default: (pm: IPackageManager) => void;
    };
  registerBundledPackages(packageManager);
  const packagesResult = await packageManager
    .addPackages(remotePackages)
    .finally(releaseRoutes);
  packagesResult.map((r) => {
    if (r.type === "error") console.error(r.error);
  });

  // Opt-in (connect.packages.liveReload): pick up live publishes without a
  // page reload via the static-mode `/__packages` SSE channel.
  packages.signal.throwIfAborted();
  if (runtimeConfig.connect.packages?.liveReload) {
    subscribeToPackagesChannel(packageManager, packages.signal);
  }

  // auto-installs packages for unknown document types
  const discoveryService =
    packageManager.cdnUrl !== null
      ? new PackageDiscoveryService(
          packageManager,
          new RegistryClient(packageManager.cdnUrl),
          {
            mode: "immediate",
            storageKey: phGlobalConfig.routerBasename ?? "",
          },
        )
      : new NoRegistryDiscoveryService(packageManager);

  setPackageDiscoveryService(discoveryService);

  // Config alone, no per-tab override: these must match the fleet Connect syncs
  // with. The worker gets them in its construct message.
  const reactorFeatureFlags: Partial<ReactorFeatureFlags> =
    runtimeConfig.connect?.reactor?.featureFlags ?? {};
  const enabledReactorFlags = Object.entries(reactorFeatureFlags)
    .filter(([, enabled]) => enabled)
    .map(([name]) => name);
  if (enabledReactorFlags.length > 0) {
    logger.info(`Reactor feature flags: ${enabledReactorFlags.join(", ")}`);
  }
  const createSignaturePolicy =
    runtimeConfig.connect?.reactor?.createSignaturePolicy;
  const unsupportedStoredDocuments =
    runtimeConfig.connect?.reactor?.unsupportedStoredDocuments;
  // Both hosts verify signers against the endpoints the tab's Renown uses.
  const renownEndpoints = {
    renownUrl: phGlobalConfig.renownUrl,
    switchboardUrl: phGlobalConfig.switchboardUrl,
  };
  // Core's 4-way selector: `remote` builds no local reactor (no PGlite), so
  // core never calls localReactor for it.
  const plan = planReactorClient();
  const { multiReactor } = plan;
  // Placed drives keep no copy here unless this browser moved them (router mode only).
  const routesDrives = plan.mode === "router";
  const placements =
    routesDrives || plan.mode === "remote"
      ? await DrivePlacements.load(
          switchboardDrives(runtimeConfig.connect),
          routesDrives ? placementIdb : NO_MOVES,
          placementSync(),
        )
      : undefined;
  let routerReady: (router: RoutingClient | undefined) => void = () => {};
  const routerBuilt = new Promise<RoutingClient | undefined>((resolve) => {
    routerReady = resolve;
  });
  const placementsResolved = resolveSwitchboardDrives(
    placements?.drives ?? [],
    (url) =>
      fetchDriveInfo(url, async (target) =>
        renown.user
          ? renown.getBearerToken({
              expiresIn: 10,
              // It names the switchboard it goes to (F3g).
              ...(target?.aud ? { aud: target.aud } : {}),
            })
          : undefined,
      ),
    {
      findServed: async (drive) => {
        const router = await routerBuilt;
        return router ? findServedDrive(router, drive) : undefined;
      },
    },
  );
  const remoteBackends = runtimeConfig.connect.instance?.remoteBackends ?? [];
  const routerSettings = runtimeConfig.connect.instance?.router;
  const remoteDriveUrl =
    remoteBackends.at(0)?.url ?? phGlobalConfig.defaultDrivesUrl;

  // Hosted Connect without a login (F3d): the first signature with nobody
  // signed in signs this browser's pseudonym in, enrolled at the switchboards
  // the tab writes to. A page a local server serves keeps to its link.
  let localServed: Promise<boolean> | undefined;
  const browserIdentity = createBrowserIdentity({
    renown,
    store: () => Promise.resolve(keyPairStorage),
    hosts: () => tabSwitchboards(store, remoteDriveUrl),
    localSignInAvailable: () =>
      (localServed ??= localSignInAvailable(signInEndpoint)),
    chainId: renownChainId,
  });
  // The desktop shell signs its page in with its own key.
  if (!desktopShell()) {
    (renown.signer as RenownCryptoSigner).ensureUser = () =>
      browserIdentity.ensure();
  }
  setCredentialRefusalHandler(
    credentialRefusalHandler({ renown, localSignIn, browserIdentity }),
  );
  browserIdentity.start();

  // The tab's reactor v2, with all versions and upgrade manifests.
  const localReactor = async ({
    localAsWorker,
  }: ReactorClientPlan): Promise<
    BrowserReactorClientModule | WorkerReactorClientModule
  > => {
    if (!localAsWorker) {
      const boot = packages.snapshot;
      const client = await createBrowserReactor(
        boot.models,
        boot.upgradeManifests,
        renown,
        reactorFeatureFlags,
        discoveryService,
        createSignaturePolicy,
        renownEndpoints,
        unsupportedStoredDocuments,
        multiReactor,
        remoteDriveUrl,
        boot.indexes,
      );
      if (client.reactorModule)
        packages.bindRegistry(client.reactorModule.documentModelRegistry, boot);
      return client;
    }
    // Silent tab loader (no install prompt; the worker already loaded the model).
    const registryClient = new RegistryClient(packageManager.cdnUrl ?? "");
    const documentModelLoader: IDocumentModelLoader = {
      async load(documentType) {
        const names = packageManager.cdnUrl
          ? await registryClient.getPackagesByDocumentType(documentType)
          : [];
        for (const name of names) {
          const result = await packageManager.addPackage(name);
          if (result.type === "error") {
            throw new Error(
              `Failed to install package "${name}" for document model: ${documentType}`,
              { cause: result.error },
            );
          }
        }
        const module = packageManager.packages
          .flatMap((p) => p.documentModels)
          .find((m) => m.documentModel.global.id === documentType);
        if (!module) {
          throw new Error(
            names.length > 0
              ? `Installed [${names.join(", ")}] but document model not available: ${documentType}`
              : `No package found for document model: ${documentType} (cdnUrl: ${packageManager.cdnUrl ?? "none"})`,
          );
        }
        return module;
      },
    };
    // sharedDeps is null in dev / vendor-off builds; packageSources are local
    // models the registry cannot serve (prod prebuilds, or the live dev entry).
    let project = packageManager.localPackage;
    const [sharedDeps, packagedWorker, sources] = await Promise.all([
      getSharedDeps(),
      resolvePackagedReactorWorker(import.meta.env.BASE_URL),
      resolveLocalPackageSources(
        import.meta.env.BASE_URL,
        project?.manifest.name,
      ),
    ]);
    // The entry URL and its declaring package must describe the same rebuild
    // that seeds the worker and tab registries.
    let packageSources = sources;
    while (project !== packageManager.localPackage) {
      project = packageManager.localPackage;
      packageSources = await resolveLocalPackageSources(
        import.meta.env.BASE_URL,
        project?.manifest.name,
      );
    }
    const workerSource = selectReactorWorkerSource({
      packaged: isPackagedConnectDist(),
      bundle: packagedWorker,
    });
    if (workerSource.kind === "unavailable") {
      throw new Error(
        "reactorWorker is enabled but this deployment serves no reactor worker bundle (__reactor_worker__/); rebuild with ph connect build or open with ?reactorClient=in-process",
      );
    }
    packages.signal.throwIfAborted();
    const boot = packages.snapshot;
    const workerClient = createWorkerReactorClientModule({
      workerUrl: workerSource.kind === "bundle" ? workerSource.url : undefined,
      workerDigest:
        workerSource.kind === "bundle" ? workerSource.digest : undefined,
      packageSources,
      namespace: REACTOR_INSTANCE_NAMESPACE,
      relationalNamespace: RELATIONAL_PGLITE_NAME,
      cdnUrl: packageManager.cdnUrl ?? "",
      packageSpecs: packageManager
        .getRegistryPackages()
        .map(registryPackageSpec),
      sharedImports: sharedDeps?.imports ?? pageSharedImports(),
      workflowsEnabled: connectConfig.workflowsEnabled,
      renownChainId,
      featureFlags: reactorFeatureFlags,
      multiReactor,
      storeInMemory: REACTOR_STORE_IN_MEMORY,
      createSignaturePolicy,
      unsupportedStoredDocuments,
      renownEndpoints,
      ownBackend: remoteDriveUrl,
      documentModelModules: boot.models,
      indexPackages: boot.indexes,
      upgradeManifests: boot.upgradeManifests,
      documentModelLoader,
      renown,
      ensureUser: desktopShell() ? undefined : () => browserIdentity.ensure(),
      onReload: (reason) => {
        logger.warn("Reactor worker requested reload: @reason", reason);
        reloadForWorker(reason, () => window.location.reload());
      },
    });
    failed.addEventListener("abort", workerClient.dispose, { once: true });
    packages.bindRegistry(
      workerClient.reactorClientModule.reactorModule.documentModelRegistry,
      boot,
    );
    // A watch rebuild replaces the local package (updateLocalPackage); in
    // worker mode the reactor lives in the worker, so forward only that.
    const { registerPackages, unregisterPackages } =
      workerClient.reactorClientModule;
    let reload = 0;
    const stopProject = subscribeLocalPackageChanges(packageManager, () => {
      const request = ++reload;
      void (async () => {
        const source = await resolveDevProjectSource(
          import.meta.env.BASE_URL,
          packageManager.localPackage?.manifest.name,
        );
        if (!source || request !== reload || packages.signal.aborted) return;
        try {
          await registerPackages([source]);
        } catch (error) {
          logger.error(
            "Failed to re-register project models in the reactor worker: @error",
            error,
          );
        }
      })();
    });
    // The manager already reconciles the tab's registry in the same update.
    const stopRegistry = subscribeRegistryPackageChanges(
      packageManager,
      (specs) => {
        registerPackages([], specs).catch((error: unknown) => {
          logger.error(
            "Failed to load packages in the reactor worker: @error",
            error,
          );
        });
      },
      (names) => {
        unregisterPackages(names).catch((error: unknown) => {
          logger.error(
            "Failed to remove packages in the reactor worker: @error",
            error,
          );
        });
      },
    );
    packages.signal.addEventListener(
      "abort",
      () => {
        stopProject();
        stopRegistry();
      },
      { once: true },
    );
    // Block boot until the sync manager seeds remotes from the worker, so
    // list()/connection state are warm before consumers first read them.
    // The worker boots only once it owns both stores.
    try {
      await startupOwningStores(
        (options) => workerClient.syncManagerProxy.startup(options),
        [REACTOR_INSTANCE_NAMESPACE, RELATIONAL_PGLITE_NAME],
      );
    } catch (error) {
      logger.error("Reactor worker failed to start: @error", error);
      throw error;
    }
    return workerClient.reactorClientModule;
  };

  const {
    module: reactorClientModule,
    client: appReactorClient,
    router,
  } = await createAppReactorClient({
    plan,
    localReactor,
    remoteDriveUrl,
    remoteBackends,
    // Config local drives stay here when new drives go to a switchboard.
    collections: routerSettings?.newDrives
      ? localDrivePlacements(getDefaultDrives(runtimeConfig))
      : undefined,
    router: routerSettings,
    signer: renown.signer,
    documentModelModules: () => packages.snapshot.models,
  });
  routerReady(router);

  const drives = await getAppDrives(
    appReactorClient,
    reactorClientModule?.client ?? appReactorClient,
  );

  // Reads `?user=` and strips it once consumed.
  await login(undefined, renown);

  const documentCache = new DocumentCache(appReactorClient);

  const basePath = phGlobalConfig.basePath ?? "/";
  const routerBasename = phGlobalConfig.routerBasename ?? "/";
  const mergedGlobalConfig = buildPHGlobalConfig(
    basePath,
    routerBasename,
    runtimeConfig.connect ?? {},
  );
  setDefaultPHGlobalConfig(mergedGlobalConfig);

  packages.signal.throwIfAborted();
  setReactorClientModule(reactorClientModule);
  setReactorClient(appReactorClient);
  // The switchboards this tab reaches: the configured backends by name, and
  // each synced drive's switchboard, read as drives are added.
  setSwitchboards(
    createSwitchboardDirectory({
      remoteBackends,
      router,
      syncManager: () =>
        reactorClientModule?.reactorModule?.syncModule?.syncManager,
    }),
  );

  const switchboardOrigin = attachmentsOrigin(
    remoteBackends.at(0)?.url,
    phGlobalConfig.defaultDrivesUrl,
  );
  if (switchboardOrigin) {
    const attachmentJwtHandler = async (url: string) => {
      if (!renown.user) return undefined;
      // It names the switchboard it goes to (F3g), unless that one answered
      // the tab's other requests as pre-F3g.
      const aud = bearerTargetOf(url)?.aud;
      return renown.getBearerToken({ expiresIn: 10, ...(aud ? { aud } : {}) });
    };
    const attachmentServiceAt = (remoteUrl: string) =>
      createRemoteAttachmentService({
        remoteUrl,
        jwtHandler: attachmentJwtHandler,
        // XMLHttpRequest is the only browser API that reports upload byte
        // progress; everything else about the request is unchanged.
        uploadTransport: createXhrUploadTransport(),
      });
    const fallback = attachmentServiceAt(switchboardOrigin);
    setAttachmentService(
      router && remoteBackends.length > 1
        ? routeAttachments(router, remoteBackends, fallback, (base) =>
            base === switchboardOrigin ? fallback : attachmentServiceAt(base),
          )
        : fallback,
    );
  }

  setDocumentCache(documentCache);
  setRenown(renown);
  retryRefusedRemotes(
    renown,
    () => reactorClientModule?.reactorModule?.syncModule?.syncManager,
  );
  setFeatures(features);

  // Access tokens (F3e part 2): the settings tab shows once a switchboard
  // this Connect is configured for is found to issue them. In the
  // background: a switchboard that does not answer must not hold the boot.
  // The desktop shell signs its page in with its own key.
  if (!desktopShell()) {
    void discoverAccessTokenHosts(
      connectConfigSwitchboards(runtimeConfig.connect, window.location.origin),
    )
      .then((hosts) => {
        if (hosts.length === 0) return;
        setAccessTokens(
          createAccessTokenService({
            renown,
            hosts,
            localEndpoint: signInEndpoint,
            browserCredential: (grant) => browserIdentity.credentialFor(grant),
            ensureSignedIn: () => browserIdentity.ensure(),
          }),
        );
      })
      .catch((error: unknown) =>
        logger.warn(
          "Could not ask the switchboards for access tokens: @error",
          error,
        ),
      );
  }

  // Add default/remote drives in the background so the app renders immediately.
  // They are tracked before the drives are set, so a waiting route sees them pending.
  // The remote client lists the Switchboard's own drives; it has no sync to add drives to.
  const addsDrives = plan.mode !== "remote";
  const defaultDrivesConfig = getDefaultDrives(runtimeConfig).filter(
    (drive) =>
      !routesDrives ||
      (placements && "url" in drive
        ? placements.keepsCopy(drive.url)
        : keepsLocalCopy(drive)),
  );
  if (addsDrives && defaultDrivesConfig.length > 0) {
    void trackDriveArrival(
      addDefaultDrivesThroughSignIn(renown, defaultDrivesConfig),
    ).catch((error) => console.error("Failed to add default drives:", error));
  }
  if (placements && placements.drives.length > 0) {
    void placementsResolved
      .then((resolved) =>
        attachPlacements(placements, resolved, router, routesDrives),
      )
      .catch((error: unknown) =>
        logger.error("Failed to place switchboard drives: @error", error),
      );
  }
  if (routesDrives && placements) {
    setDrivePlacements(placements);
    reactorClientModule?.reactorModule?.eventBus.subscribe(
      SYNC_REMOTES_CHANGED_EVENT,
      () => {
        void placements
          .reload()
          .then((changed) => (changed ? relistAppDrives() : undefined))
          .catch((error: unknown) =>
            logger.error(
              "Failed to apply another tab's drive move: @error",
              error,
            ),
          );
      },
    );
  }

  const remoteUrl = getDriveUrl();
  if (remoteUrl && !addsDrives) {
    logger.warn("The remote reactor client ignores ?driveUrl=@url", remoteUrl);
  } else if (remoteUrl) {
    void trackDriveArrival(
      addRemoteDrive(remoteUrl, undefined).then((driveId) =>
        untilDriveListed(store, driveId),
      ),
    ).catch((error) =>
      console.error(`Failed to add remote drive from ${remoteUrl}:`, error),
    );
  }
  setDrives(drives);

  // Keep the drive list in step with drive-type changes: an updated drive is
  // re-read on its own (rate limited while it keeps changing, as a drive
  // being filled does), a created or deleted drive refreshes the membership.
  // Re-fetching the whole list carried every drive's node tree on each change.
  const reactorClient = appReactorClient;
  const onDriveChange = createDriveChangeHandler(reactorClient.read, {
    onError: (e) => logger.error("@error", e),
  });
  for (const driveType of DRIVE_DOCUMENT_TYPES) {
    reactorClient.read.subscribe({ type: driveType }, (event) => {
      logger.verbose("ReactorClient subscription event: @event", event);
      onDriveChange(event);
    });
  }

  // Redirect when a currently-viewed document or drive is deleted remotely
  reactorClient.read.subscribe({}, (event) => {
    closeDeletedSelection(event, {
      selectedDriveId: store.selectedDriveId,
      selectedNodeId: store.selectedNodeId,
      closeDrive: () => setSelectedDrive(undefined),
      closeNode: () => setSelectedNode(undefined),
      notify: (message) => toast(message),
    });
  });

  await refreshAppDrives(
    appReactorClient,
    reactorClientModule?.client ?? appReactorClient,
  );

  const packagesWithProcessorFactories = packageManager.packages.filter(
    (pkg) => pkg.processorFactory !== undefined,
  );

  // processorManager lives in the worker on the cutover path and is not yet
  // bridged, so surface the gap loudly rather than dropping factories silently.
  // In `remote` mode there is no local reactor at all — processors run on the
  // remote Switchboard, so there is nothing to register in the tab.
  const reactorModule =
    reactorClientModule?.kind === "browser"
      ? reactorClientModule.reactorModule
      : undefined;
  if (packagesWithProcessorFactories.length > 0 && !reactorClientModule) {
    logger.info(
      "Remote reactor client: @count processor factory/ies run on the Switchboard, not in the tab",
      packagesWithProcessorFactories.length,
    );
  } else if (packagesWithProcessorFactories.length > 0 && !reactorModule) {
    for (const pkg of packagesWithProcessorFactories) {
      logger.warn(
        "Skipping processor factory @name: processors are not supported on the worker reactor path yet",
        pkg.manifest.name,
      );
    }
  } else if (
    packagesWithProcessorFactories.length > 0 &&
    reactorModule &&
    reactorClientModule
  ) {
    const readModels = reactorModule.readModelCoordinator.readModels;
    const processorHostModule = await createProcessorHostModule(
      reactorClientModule,
      readModels,
      store.attachmentService,
    );
    if (processorHostModule !== undefined) {
      await Promise.all(
        packagesWithProcessorFactories.map(async (pkg) => {
          const { manifest, processorFactory } = pkg;
          const name = manifest.name;
          const id = manifest.name;
          const version = packageManager.getPackageVersion(name);
          const label = version ? `${name}@${version}` : name;
          logger.info("Loading processor factory: @label", label);
          try {
            const factory = await processorFactory?.(processorHostModule);
            if (!factory) return;
            await reactorModule.processorManager.registerFactory(id, factory);
          } catch (error) {
            logger.error(`Error registering processor: @label`, label);
            logger.error("@error", error);
          }
        }),
      );
    }
  }
}

type RoutingClient = NonNullable<
  Awaited<ReturnType<typeof createAppReactorClient>>["router"]
>;

/** Remote mode: drives open on the switchboard, and nothing is moved. */
const NO_MOVES: PlacementStore = {
  list: () => Promise.resolve([]),
  put: () => Promise.resolve(),
  delete: () => Promise.resolve(),
};

/** Runs after boot so a hung switchboard can't hold it; the relist shows placed drives from their switchboard. */
async function attachPlacements(
  placements: DrivePlacements,
  resolved: ResolvedSwitchboardDrive[],
  router: RoutingClient | undefined,
  syncsDrives: boolean,
): Promise<void> {
  const kept = await placements.start(router, resolved, syncsDrives);
  for (const drive of kept) {
    if (!drive.id) continue;
    void trackDriveArrival(addRemoteDrive(servedUrl(drive), drive.id)).catch(
      (error: unknown) =>
        logger.error(
          "Failed to keep a copy of @slug: @error",
          drive.slug,
          error,
        ),
    );
  }
  if (router) await relistAppDrives();
}

/** Each switchboard's attachments by its backend; anything else uses `fallback`. */
function routeAttachments(
  router: RoutingClient,
  remoteBackends: readonly { name: string; url: string }[],
  fallback: IAttachmentService,
  serviceAt: (base: string) => IAttachmentService,
): IAttachmentService {
  const byBackend = new Map<string, IAttachmentService>();
  for (const { name, url } of remoteBackends) {
    const base = switchboardOfDrive(url)?.base;
    if (base) byBackend.set(name, serviceAt(base));
  }
  return new RoutingAttachmentService(
    (documentId, signal) => router.locate(documentId, signal),
    byBackend,
    fallback,
  );
}

/** The switchboards this tab writes to: its directory's and the drive URL's. */
function tabSwitchboards(
  store: PHStore,
  driveUrl: string | undefined,
): string[] {
  const bases = (store.switchboards?.list() ?? []).map((entry) => entry.base);
  const drive = driveUrl ? switchboardOfDrive(driveUrl)?.base : undefined;
  if (drive) bases.push(drive);
  // A base the page proxies is a path on its own origin.
  const absolute = bases.map((base) =>
    new URL(base, window.location.origin).href.replace(/\/+$/, ""),
  );
  return [...new Set(absolute)];
}

function getDriveUrl() {
  const searchParams = new URLSearchParams(window.location.search);
  const driveUrl = searchParams.get("driveUrl");
  const url = driveUrl ? decodeURIComponent(driveUrl) : undefined;
  return url;
}

/** The first remote backend's switchboard, else the first default drive's origin. */
function attachmentsOrigin(
  remoteBackendUrl: string | undefined,
  defaultDrivesUrl: string | undefined,
): string | undefined {
  const base = remoteBackendUrl && switchboardOfDrive(remoteBackendUrl)?.base;
  if (base) return base;
  if (!defaultDrivesUrl) return undefined;
  try {
    return new URL(defaultDrivesUrl).origin;
  } catch {
    return undefined;
  }
}
